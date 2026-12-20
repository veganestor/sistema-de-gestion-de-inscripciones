import { Router, type Request, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getDefaultPermissionsForRole } from '../../src/lib/tucumanTemplates.ts';
import { FIELD_LIMITS } from '../../src/types/school.ts';
import { resolveDb, runInTransaction, type DatabaseSource } from '../db/database.ts';
import {
  clearSessionCookie,
  createLoginRateLimiter,
  createRequireAuthMiddleware,
  getSessionTtlSeconds,
  purgeExpiredSessions,
  resolveSessionFromRequest,
  setSessionCookie,
  type LocalAuthenticatedRequest,
  type LoginRateLimiter,
} from '../middleware/auth.ts';
import { insertAuditLog } from '../utils/audit.ts';
import {
  generateEntityId,
  generateSessionToken,
  hashPassword,
  hashToken,
  validatePasswordStrength,
  verifyPassword,
} from '../utils/crypto.ts';
import {
  ApiValidationError,
  clampString,
  mapUserRowToDTO,
  sanitizeEmail,
  sanitizeUsername,
} from '../utils/schoolValidation.ts';

export interface AuthRouterOptions {
  rateLimiter?: LoginRateLimiter;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || '127.0.0.1').slice(0, 64);
}

function createSessionForUser(
  db: DatabaseSync,
  req: Request,
  userId: string
): { rawToken: string; sessionId: string; expiresAt: string; ttlSeconds: number } {
  purgeExpiredSessions(db);
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const sessionId = generateEntityId('ses');
  const now = new Date();
  const ttlSeconds = getSessionTtlSeconds();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  const nowIso = now.toISOString();
  const ipAddress = getClientIp(req);
  const userAgent = clampString(req.headers['user-agent'], 200);

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, userId, tokenHash, ipAddress, userAgent, expiresAt, nowIso, nowIso);

  return { rawToken, sessionId, expiresAt, ttlSeconds };
}

export function createAuthRouter(dbSource: DatabaseSource, options?: AuthRouterOptions): Router {
  const router = Router();
  const requireAuth = createRequireAuthMiddleware(dbSource);
  const rateLimiter = options?.rateLimiter ?? createLoginRateLimiter();

  /**
   * GET /api/auth/status
   * Reports whether the local database already has an initial General Admin,
   * and returns the current authenticated user if a valid session cookie/token is present.
   */
  router.get('/status', (req: Request, res: Response) => {
    const db = resolveDb(dbSource);
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    const initialized = Number(countRow?.count ?? 0) > 0;
    const resolved = initialized ? resolveSessionFromRequest(db, req) : null;

    res.json({
      initialized,
      requiresSetup: !initialized,
      authenticated: Boolean(resolved),
      user: resolved?.user ?? null,
      sessionExpiresAt: resolved?.expiresAt ?? null,
    });
  });

  /**
   * POST /api/auth/setup
   * One-time atomic creation of the initial General Administrator account.
   * Permanently locked (HTTP 409) as soon as at least one user exists in SQLite.
   */
  router.post('/setup', (req: Request, res: Response) => {
    const db = resolveDb(dbSource);
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const fullName = clampString(body.fullName, FIELD_LIMITS.name);
      if (fullName.length < 2) {
        throw new ApiValidationError('Debés ingresar el nombre completo del Administrador General.');
      }
      const username = sanitizeUsername(body.username);
      const email = sanitizeEmail(body.email);
      const jobTitle = clampString(body.jobTitle, FIELD_LIMITS.jobTitle) || 'Administrador General del Sistema';
      const password = typeof body.password === 'string' ? body.password : '';

      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        throw new ApiValidationError(strength.message || 'Contraseña no válida.');
      }

      const { hash, salt } = hashPassword(password);
      const nowIso = new Date().toISOString();
      const userId = generateEntityId('usr');
      const permissions = getDefaultPermissionsForRole('ADMINISTRADOR_GENERAL');

      const created = runInTransaction(db, () => {
        const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
        if (Number(countRow?.count ?? 0) > 0) {
          throw new ApiValidationError(
            'La plataforma ya cuenta con un Administrador General configurado.',
            409,
            'ALREADY_INITIALIZED'
          );
        }

        db.prepare(
          `INSERT INTO users (
            id, uid, full_name, username, email, job_title,
            institution_id, role, status, permissions_json,
            password_hash, password_salt, must_change_password,
            last_login_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'ADMINISTRADOR_GENERAL', 'active', ?, ?, ?, 0, ?, ?, ?)`
        ).run(
          userId,
          userId,
          fullName,
          username,
          email,
          jobTitle,
          JSON.stringify(permissions),
          hash,
          salt,
          nowIso,
          nowIso,
          nowIso
        );

        const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
        const userDto = mapUserRowToDTO(userRow);

        const session = createSessionForUser(db, req, userId);

        insertAuditLog(db, {
          institutionId: 'GLOBAL',
          actionType: 'AUTENTICACION',
          entityType: 'usuario',
          entityId: userId,
          entityLabel: `${fullName} (@${username})`,
          summary: 'Creación inicial de la cuenta de Administrador General en modo local.',
          actor: {
            uid: userDto.uid,
            fullName: userDto.fullName,
            email: userDto.email || `${userDto.username}@local`,
            role: userDto.role,
          },
          createdAt: nowIso,
        });

        return { user: userDto, session };
      });

      setSessionCookie(req, res, created.session.rawToken, created.session.ttlSeconds);
      res.status(201).json({
        user: created.user,
        sessionExpiresAt: created.session.expiresAt,
      });
    } catch (error) {
      if (error instanceof ApiValidationError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
      }
      console.error('Error en /api/auth/setup:', error);
      res.status(500).json({ error: 'No se pudo inicializar el Administrador General.', code: 'INTERNAL_ERROR' });
    }
  });

  /**
   * POST /api/auth/login
   * Authenticates a local user via username (or email) + password with brute-force protection.
   */
  router.post('/login', (req: Request, res: Response) => {
    const db = resolveDb(dbSource);
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawIdentifier = clampString(body.username ?? body.identifier ?? body.email, FIELD_LIMITS.email).toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';

      if (!rawIdentifier || !password) {
        res.status(400).json({
          error: 'Debés ingresar usuario y contraseña.',
          code: 'MISSING_CREDENTIALS',
        });
        return;
      }

      const ip = getClientIp(req);
      const rateKey = `${ip}|${rawIdentifier}`;
      const limitCheck = rateLimiter.check(rateKey);
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSeconds));
        res.status(429).json({
          error: `Demasiados intentos fallidos. Intentá nuevamente en ${Math.ceil(limitCheck.retryAfterSeconds / 60)} minutos.`,
          code: 'TOO_MANY_ATTEMPTS',
          retryAfterSeconds: limitCheck.retryAfterSeconds,
        });
        return;
      }

      const row = db
        .prepare(
          `SELECT * FROM users
           WHERE lower(username) = ? OR (email <> '' AND lower(email) = ?)
           LIMIT 1`
        )
        .get(rawIdentifier, rawIdentifier) as Record<string, unknown> | undefined;

      if (!row) {
        const failInfo = rateLimiter.recordFailure(rateKey);
        if (failInfo.locked) {
          res.setHeader('Retry-After', String(failInfo.retryAfterSeconds));
          res.status(429).json({
            error: 'Cuenta bloqueada temporalmente por múltiples intentos fallidos.',
            code: 'TOO_MANY_ATTEMPTS',
            retryAfterSeconds: failInfo.retryAfterSeconds,
          });
          return;
        }
        res.status(401).json({
          error: 'Usuario o contraseña incorrectos.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      const validPassword = verifyPassword(password, String(row.password_hash), String(row.password_salt));
      if (!validPassword) {
        const failInfo = rateLimiter.recordFailure(rateKey);
        if (failInfo.locked) {
          res.setHeader('Retry-After', String(failInfo.retryAfterSeconds));
          res.status(429).json({
            error: 'Cuenta bloqueada temporalmente por múltiples intentos fallidos.',
            code: 'TOO_MANY_ATTEMPTS',
            retryAfterSeconds: failInfo.retryAfterSeconds,
          });
          return;
        }
        res.status(401).json({
          error: 'Usuario o contraseña incorrectos.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      if (String(row.status) !== 'active') {
        res.status(403).json({
          error: 'Tu cuenta se encuentra desactivada. Consultá con el administrador de la institución.',
          code: 'ACCOUNT_INACTIVE',
        });
        return;
      }

      rateLimiter.recordSuccess(rateKey);

      const nowIso = new Date().toISOString();
      const loginResult = runInTransaction(db, () => {
        db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(
          nowIso,
          nowIso,
          String(row.id)
        );
        const updatedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(String(row.id)) as Record<
          string,
          unknown
        >;
        const userDto = mapUserRowToDTO(updatedRow);
        const session = createSessionForUser(db, req, userDto.id);

        insertAuditLog(db, {
          institutionId: userDto.institutionId || 'GLOBAL',
          actionType: 'AUTENTICACION',
          entityType: 'sesion',
          entityId: session.sessionId,
          entityLabel: `${userDto.fullName} (@${userDto.username})`,
          summary: `Inicio de sesión local exitoso (${userDto.role}).`,
          actor: {
            uid: userDto.uid,
            fullName: userDto.fullName,
            email: userDto.email || `${userDto.username}@local`,
            role: userDto.role,
          },
          createdAt: nowIso,
        });

        return { user: userDto, session };
      });

      setSessionCookie(req, res, loginResult.session.rawToken, loginResult.session.ttlSeconds);
      res.json({
        user: loginResult.user,
        sessionExpiresAt: loginResult.session.expiresAt,
      });
    } catch (error) {
      console.error('Error en /api/auth/login:', error);
      res.status(500).json({ error: 'No se pudo completar el inicio de sesión.', code: 'INTERNAL_ERROR' });
    }
  });

  /**
   * GET /api/auth/me
   */
  router.get('/me', requireAuth, (req: LocalAuthenticatedRequest, res: Response) => {
    res.json({
      user: req.localUser,
      sessionExpiresAt: req.localSessionExpiresAt,
    });
  });

  /**
   * POST /api/auth/logout
   */
  router.post('/logout', requireAuth, (req: LocalAuthenticatedRequest, res: Response) => {
    const db = resolveDb(dbSource);
    const user = req.localUser!;
    const sessionId = req.localSessionId!;

    runInTransaction(db, () => {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
      insertAuditLog(db, {
        institutionId: user.institutionId || 'GLOBAL',
        actionType: 'AUTENTICACION',
        entityType: 'sesion',
        entityId: sessionId,
        entityLabel: `${user.fullName} (@${user.username})`,
        summary: 'Cierre de sesión local.',
        actor: {
          uid: user.uid,
          fullName: user.fullName,
          email: user.email || `${user.username}@local`,
          role: user.role,
        },
      });
    });

    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  /**
   * POST /api/auth/change-password
   * Verifies current password, hashes new password with a fresh unique salt,
   * clears must_change_password, and revokes all other active sessions of the user.
   */
  router.post('/change-password', requireAuth, (req: LocalAuthenticatedRequest, res: Response) => {
    const db = resolveDb(dbSource);
    try {
      const user = req.localUser!;
      const currentSessionId = req.localSessionId!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

      if (!currentPassword || !newPassword) {
        throw new ApiValidationError('Debés ingresar la contraseña actual y la nueva contraseña.');
      }

      if (currentPassword === newPassword) {
        throw new ApiValidationError('La nueva contraseña debe ser diferente de la actual.');
      }

      const strength = validatePasswordStrength(newPassword);
      if (!strength.valid) {
        throw new ApiValidationError(strength.message || 'La nueva contraseña no cumple los requisitos.');
      }

      const userRow = db.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').get(user.id) as
        | { password_hash: string; password_salt: string }
        | undefined;

      if (!userRow || !verifyPassword(currentPassword, userRow.password_hash, userRow.password_salt)) {
        res.status(401).json({
          error: 'La contraseña actual ingresada es incorrecta.',
          code: 'INVALID_CURRENT_PASSWORD',
        });
        return;
      }

      const { hash, salt } = hashPassword(newPassword);
      const nowIso = new Date().toISOString();

      runInTransaction(db, () => {
        db.prepare(
          `UPDATE users
           SET password_hash = ?, password_salt = ?, must_change_password = 0, updated_at = ?
           WHERE id = ?`
        ).run(hash, salt, nowIso, user.id);

        // Revoke any other sessions of this user while keeping the active session
        db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(user.id, currentSessionId);

        insertAuditLog(db, {
          institutionId: user.institutionId || 'GLOBAL',
          actionType: 'AUTENTICACION',
          entityType: 'usuario',
          entityId: user.id,
          entityLabel: `${user.fullName} (@${user.username})`,
          summary: 'Cambio de contraseña realizado por el usuario.',
          actor: {
            uid: user.uid,
            fullName: user.fullName,
            email: user.email || `${user.username}@local`,
            role: user.role,
          },
          createdAt: nowIso,
        });
      });

      res.json({ ok: true, message: 'Contraseña actualizada correctamente.' });
    } catch (error) {
      if (error instanceof ApiValidationError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
      }
      console.error('Error en /api/auth/change-password:', error);
      res.status(500).json({ error: 'No se pudo actualizar la contraseña.', code: 'INTERNAL_ERROR' });
    }
  });

  return router;
}

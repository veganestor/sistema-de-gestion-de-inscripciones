import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { resolveDb, type DatabaseSource } from '../db/database.ts';
import type { UserPermissions, UserRole } from '../../src/types/school.ts';
import { hashToken, parseCookies } from '../utils/crypto.ts';
import { mapUserRowToDTO, type LocalUserDTO } from '../utils/schoolValidation.ts';

export const SESSION_COOKIE_NAME = 'ges_local_session';
export const DEFAULT_SESSION_TTL_HOURS = 12;

export interface LocalAuthenticatedRequest extends Request {
  localUser?: LocalUserDTO;
  localSessionId?: string;
  localSessionExpiresAt?: string;
  localAuthSource?: 'cookie' | 'bearer';
}

export function getSessionTtlSeconds(): number {
  const configuredHours = Number(process.env.SESSION_TTL_HOURS || DEFAULT_SESSION_TTL_HOURS);
  const clampedHours = Number.isFinite(configuredHours)
    ? Math.min(Math.max(Math.round(configuredHours), 1), 168)
    : DEFAULT_SESSION_TTL_HOURS;
  return clampedHours * 3600;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

/**
 * Sets the HttpOnly session cookie.
 * Uses Secure + SameSite=None + Partitioned over HTTPS (cloud/iframe preview)
 * and HttpOnly + SameSite=Lax over plain local HTTP (127.0.0.1 / localhost).
 */
export function setSessionCookie(req: Request, res: Response, rawToken: string, maxAgeSeconds: number): void {
  const https = isHttpsRequest(req);
  const attributes = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (https) {
    attributes.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attributes.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attributes.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const attributes = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (https) {
    attributes.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attributes.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attributes.join('; '));
}

/**
 * Extracts raw session token from HttpOnly cookie or Authorization: Bearer header.
 */
export function extractSessionToken(req: Request): { token: string; source: 'cookie' | 'bearer' } | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length >= 16) {
      return { token: bearer, source: 'bearer' };
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.length >= 16) {
    return { token: cookieToken, source: 'cookie' };
  }

  return null;
}

/**
 * Validates same-origin CSRF protection on cookie-authenticated state-changing requests.
 */
function verifySameOriginForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const origin = req.headers.origin;
  if (!origin) {
    // Same-origin non-CORS or direct local API requests without Origin header
    return true;
  }

  const expectedHost = (
    (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host'].split(',')[0].trim()) ||
    req.headers.host ||
    ''
  ).toLowerCase();

  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

export interface ResolvedSessionResult {
  user: LocalUserDTO;
  sessionId: string;
  expiresAt: string;
  source: 'cookie' | 'bearer';
}

/**
 * Looks up and validates a session token against SQLite.
 * Automatically removes expired sessions and rejects inactive users.
 */
export function resolveSessionFromRequest(dbSource: DatabaseSource, req: Request): ResolvedSessionResult | null {
  const db = resolveDb(dbSource);
  const extracted = extractSessionToken(req);
  if (!extracted) return null;

  const tokenHash = hashToken(extracted.token);
  const row = db
    .prepare(
      `SELECT
        s.id AS session_id,
        s.expires_at AS session_expires_at,
        u.*
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;

  const nowIso = new Date().toISOString();
  const expiresAt = String(row.session_expires_at || '');
  const sessionId = String(row.session_id || '');

  if (!expiresAt || expiresAt <= nowIso) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return null;
  }

  const user = mapUserRowToDTO(row);
  if (user.status !== 'active') {
    return null;
  }

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(nowIso, sessionId);

  return {
    user,
    sessionId,
    expiresAt,
    source: extracted.source,
  };
}

/**
 * Express middleware enforcing valid local authentication and CSRF checks on mutations.
 */
export function createRequireAuthMiddleware(dbSource: DatabaseSource): RequestHandler {
  return (req: LocalAuthenticatedRequest, res: Response, next: NextFunction) => {
    const resolved = resolveSessionFromRequest(dbSource, req);
    if (!resolved) {
      res.status(401).json({
        error: 'Sesión no válida o expirada. Iniciá sesión nuevamente.',
        code: 'UNAUTHENTICATED',
      });
      return;
    }

    if (resolved.source === 'cookie' && !verifySameOriginForCookieMutation(req)) {
      res.status(403).json({
        error: 'Origen de solicitud no autorizado.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
      return;
    }

    req.localUser = resolved.user;
    req.localSessionId = resolved.sessionId;
    req.localSessionExpiresAt = resolved.expiresAt;
    req.localAuthSource = resolved.source;
    next();
  };
}

/**
 * Express middleware enforcing that the authenticated user holds one of the specified roles.
 */
export function requireRoles(...allowedRoles: UserRole[]): RequestHandler {
  return (req: LocalAuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = req.localUser;
    if (!user) {
      res.status(401).json({ error: 'Autenticación requerida.', code: 'UNAUTHENTICATED' });
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      res.status(403).json({
        error: 'Tu rol actual no tiene permisos suficientes para realizar esta operación.',
        code: 'FORBIDDEN_ROLE',
      });
      return;
    }
    next();
  };
}

/**
 * Express middleware enforcing a granular permission flag (or General Admin override).
 */
export function requirePermission(permission: keyof UserPermissions): RequestHandler {
  return (req: LocalAuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = req.localUser;
    if (!user) {
      res.status(401).json({ error: 'Autenticación requerida.', code: 'UNAUTHENTICATED' });
      return;
    }
    if (user.role === 'ADMINISTRADOR_GENERAL' || user.permissions[permission]) {
      next();
      return;
    }
    res.status(403).json({
      error: 'No contás con el permiso necesario para ejecutar esta acción.',
      code: 'FORBIDDEN_PERMISSION',
      requiredPermission: permission,
    });
  };
}

/**
 * Verifies strict institutional isolation for non-General-Admin users.
 */
export function canUserAccessInstitution(user: LocalUserDTO, targetInstitutionId: string): boolean {
  if (!targetInstitutionId) return false;
  if (user.role === 'ADMINISTRADOR_GENERAL') return true;
  return user.institutionId === targetInstitutionId;
}

export function assertInstitutionAccess(user: LocalUserDTO, targetInstitutionId: string, res: Response): boolean {
  if (canUserAccessInstitution(user, targetInstitutionId)) {
    return true;
  }
  res.status(403).json({
    error: 'Acceso denegado: el registro pertenece a otra institución educativa.',
    code: 'INSTITUTION_ISOLATION_DENIED',
  });
  return false;
}

// ============================================================================
// BRUTE-FORCE / REPEATED LOGIN ATTEMPT PROTECTION
// ============================================================================

interface AttemptWindow {
  failedCount: number;
  firstAttemptAt: number;
  lockedUntil: number;
}

export interface LoginRateLimiter {
  check: (key: string) => { allowed: boolean; retryAfterSeconds: number };
  recordFailure: (key: string) => { locked: boolean; remainingAttempts: number; retryAfterSeconds: number };
  recordSuccess: (key: string) => void;
  clear: () => void;
}

export function createLoginRateLimiter(options?: {
  maxAttempts?: number;
  windowMs?: number;
  lockoutMs?: number;
}): LoginRateLimiter {
  const maxAttempts = options?.maxAttempts ?? 5;
  const windowMs = options?.windowMs ?? 15 * 60 * 1000;
  const lockoutMs = options?.lockoutMs ?? 15 * 60 * 1000;
  const store = new Map<string, AttemptWindow>();

  function pruneIfExpired(key: string, now: number): AttemptWindow | undefined {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (entry.lockedUntil > 0 && now >= entry.lockedUntil) {
      store.delete(key);
      return undefined;
    }
    if (entry.lockedUntil === 0 && now - entry.firstAttemptAt > windowMs) {
      store.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    check(key: string) {
      const now = Date.now();
      const entry = pruneIfExpired(key, now);
      if (entry && entry.lockedUntil > now) {
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000),
        };
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },

    recordFailure(key: string) {
      const now = Date.now();
      const current = pruneIfExpired(key, now) ?? {
        failedCount: 0,
        firstAttemptAt: now,
        lockedUntil: 0,
      };
      current.failedCount += 1;

      if (current.failedCount >= maxAttempts) {
        current.lockedUntil = now + lockoutMs;
        store.set(key, current);
        return {
          locked: true,
          remainingAttempts: 0,
          retryAfterSeconds: Math.ceil(lockoutMs / 1000),
        };
      }

      store.set(key, current);
      return {
        locked: false,
        remainingAttempts: Math.max(0, maxAttempts - current.failedCount),
        retryAfterSeconds: 0,
      };
    },

    recordSuccess(key: string) {
      store.delete(key);
    },

    clear() {
      store.clear();
    },
  };
}

/**
 * Deletes expired sessions from SQLite to keep the sessions table tidy.
 */
export function purgeExpiredSessions(dbSource: DatabaseSource): number {
  const db = resolveDb(dbSource);
  const nowIso = new Date().toISOString();
  const result = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
  return Number(result.changes ?? 0);
}

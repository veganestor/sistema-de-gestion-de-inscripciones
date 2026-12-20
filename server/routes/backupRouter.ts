import { Router, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateSqliteBackupFile,
  type LocalDatabaseHandle,
} from '../db/database.ts';
import {
  createRequireAuthMiddleware,
  requirePermission,
  requireRoles,
  type LocalAuthenticatedRequest,
} from '../middleware/auth.ts';
import { insertAuditLog } from '../utils/audit.ts';
import { generateEntityId, sha256Buffer } from '../utils/crypto.ts';
import { ApiValidationError, clampInt, clampString, type LocalUserDTO } from '../utils/schoolValidation.ts';

export interface BackupPolicyConfig {
  autoBackupEnabled: boolean;
  autoBackupIntervalHours: number;
  autoBackupRetentionCount: number;
  updatedAt: string | null;
}

export interface BackupRecordDTO {
  id: string;
  fileName: string;
  backupType: 'manual' | 'automatic' | 'pre_restore' | 'restore';
  sizeBytes: number;
  sha256: string;
  integrityStatus: string;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
  fileExists: boolean;
}

export interface BackupSchedulerHandle {
  stop: () => void;
  reschedule: () => void;
  runAutomaticBackupNow: () => BackupRecordDTO | null;
}

const MAX_UPLOAD_RESTORE_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

function toActor(user: LocalUserDTO) {
  return {
    uid: user.uid,
    fullName: user.fullName,
    email: user.email || `${user.username}@local`,
    role: user.role,
  };
}

export function resolveBackupsDirectory(customDir?: string): string {
  const configured = (customDir || process.env.SQLITE_BACKUPS_DIR || '').trim();
  const dir = configured ? path.resolve(configured) : path.resolve(process.cwd(), 'backups');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function assertPathWithinBackupsDir(backupsDir: string, candidatePath: string): string {
  const normalizedBase = path.resolve(backupsDir);
  const resolvedCandidate = path.resolve(candidatePath);
  if (resolvedCandidate !== normalizedBase && !resolvedCandidate.startsWith(normalizedBase + path.sep)) {
    throw new ApiValidationError('Ruta de archivo de respaldo fuera del directorio permitido.', 400, 'INVALID_PATH');
  }
  return resolvedCandidate;
}

function formatBackupTimestampForFile(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}`;
}

export function readBackupPolicyConfig(handle: LocalDatabaseHandle): BackupPolicyConfig {
  const db = handle.getDb();
  const row = db.prepare(`SELECT * FROM platform_config WHERE id = 'global'`).get() as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    return {
      autoBackupEnabled: true,
      autoBackupIntervalHours: 24,
      autoBackupRetentionCount: 15,
      updatedAt: null,
    };
  }
  return {
    autoBackupEnabled: Number(row.auto_backup_enabled ?? 1) === 1,
    autoBackupIntervalHours: clampInt(row.auto_backup_interval_hours, 1, 720, 24),
    autoBackupRetentionCount: clampInt(row.auto_backup_retention_count, 1, 100, 15),
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapBackupRow(row: Record<string, unknown>, backupsDir: string): BackupRecordDTO {
  const filePath = String(row.file_path || '');
  let fileExists = false;
  if (filePath) {
    try {
      const safe = assertPathWithinBackupsDir(backupsDir, filePath);
      fileExists = fs.existsSync(safe) && fs.statSync(safe).isFile();
    } catch {
      fileExists = false;
    }
  }
  return {
    id: String(row.id),
    fileName: String(row.file_name || ''),
    backupType: String(row.backup_type || 'manual') as BackupRecordDTO['backupType'],
    sizeBytes: Number(row.size_bytes ?? 0),
    sha256: String(row.sha256 || ''),
    integrityStatus: String(row.integrity_status || 'ok'),
    notes: String(row.notes || ''),
    createdByUid: String(row.created_by_uid || ''),
    createdByName: String(row.created_by_name || ''),
    createdAt: String(row.created_at || ''),
    fileExists,
  };
}

function pruneOldAutomaticBackups(handle: LocalDatabaseHandle, backupsDir: string, retentionCount: number): void {
  const db = handle.getDb();
  const autoRows = db
    .prepare(
      `SELECT id, file_path FROM backup_history
       WHERE backup_type = 'automatic'
       ORDER BY created_at DESC`
    )
    .all() as Array<{ id: string; file_path: string }>;

  const excess = autoRows.slice(Math.max(1, retentionCount));
  for (const old of excess) {
    try {
      const safe = assertPathWithinBackupsDir(backupsDir, old.file_path);
      if (fs.existsSync(safe)) {
        fs.unlinkSync(safe);
      }
    } catch {
      // Ignore already missing or outside files
    }
  }
}

export function performVerifiedBackup(params: {
  handle: LocalDatabaseHandle;
  backupsDir: string;
  backupType: 'manual' | 'automatic' | 'pre_restore';
  notes: string;
  actor: { uid: string; fullName: string; email: string; role: LocalUserDTO['role']; institutionId?: string };
  recordInDb?: boolean;
}): { record: BackupRecordDTO; filePath: string } {
  const { handle, backupsDir, backupType, notes, actor, recordInDb = true } = params;
  const now = new Date();
  const nowIso = now.toISOString();
  const backupId = generateEntityId('bkp');
  const suffix = backupId.slice(-6);
  const fileName = `gestion_escolar_${backupType}_${formatBackupTimestampForFile(now)}_${suffix}.sqlite`;
  const filePath = assertPathWithinBackupsDir(backupsDir, path.join(backupsDir, fileName));

  // WAL-safe snapshot via VACUUM INTO
  handle.createBackupSnapshot(filePath);

  // Verify SQLite magic header, PRAGMA integrity_check, and required tables
  const validation = validateSqliteBackupFile(filePath);
  if (!validation.ok) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Ignore cleanup error
    }
    throw new Error(`El respaldo generado no superó la verificación de integridad: ${validation.integrityMessage}`);
  }

  const fileBuf = fs.readFileSync(filePath);
  const sha256 = sha256Buffer(fileBuf);
  const sizeBytes = fileBuf.length;

  const record: BackupRecordDTO = {
    id: backupId,
    fileName,
    backupType,
    sizeBytes,
    sha256,
    integrityStatus: validation.integrityMessage,
    notes,
    createdByUid: actor.uid,
    createdByName: actor.fullName,
    createdAt: nowIso,
    fileExists: true,
  };

  if (recordInDb) {
    const db = handle.getDb();
    db.prepare(
      `INSERT INTO backup_history (
        id, file_name, file_path, backup_type, size_bytes, sha256,
        integrity_status, notes, created_by_uid, created_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      backupId,
      fileName,
      filePath,
      backupType,
      sizeBytes,
      sha256,
      validation.integrityMessage,
      notes,
      actor.uid,
      actor.fullName,
      nowIso
    );

    insertAuditLog(db, {
      institutionId: actor.institutionId || 'GLOBAL',
      actionType: 'RESPALDO',
      entityType: 'respaldo',
      entityId: backupId,
      entityLabel: fileName,
      summary: `Copia de seguridad (${backupType}) creada y verificada (${Math.round(sizeBytes / 1024)} KB, SHA-256: ${sha256.slice(0, 12)}...).`,
      actor: {
        uid: actor.uid,
        fullName: actor.fullName,
        email: actor.email,
        role: actor.role,
      },
      createdAt: nowIso,
    });

    if (backupType === 'automatic') {
      const policy = readBackupPolicyConfig(handle);
      pruneOldAutomaticBackups(handle, backupsDir, policy.autoBackupRetentionCount);
    }
  }

  return { record, filePath };
}

export function startAutoBackupScheduler(
  handle: LocalDatabaseHandle,
  backupsDir?: string
): BackupSchedulerHandle {
  const resolvedDir = resolveBackupsDirectory(backupsDir);
  let timer: NodeJS.Timeout | null = null;

  const runAutomaticBackupNow = (): BackupRecordDTO | null => {
    try {
      const db = handle.getDb();
      const usersCount = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
      if (Number(usersCount?.count ?? 0) === 0) {
        // Do not fill backups directory before the app is initialized
        return null;
      }

      const { record } = performVerifiedBackup({
        handle,
        backupsDir: resolvedDir,
        backupType: 'automatic',
        notes: 'Respaldo automático programado por el servidor local.',
        actor: {
          uid: 'system_scheduler',
          fullName: 'Planificador Automático Local',
          email: 'sistema@local',
          role: 'ADMINISTRADOR_GENERAL',
          institutionId: 'GLOBAL',
        },
        recordInDb: true,
      });
      return record;
    } catch (err) {
      console.error('Error en respaldo automático SQLite:', err);
      return null;
    }
  };

  const scheduleNext = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    const policy = readBackupPolicyConfig(handle);
    if (!policy.autoBackupEnabled) return;

    const intervalMs = Math.max(1, policy.autoBackupIntervalHours) * 3600 * 1000;
    // Cap timer at 24h chunks safely within 32-bit signed setInterval limit
    const safeMs = Math.min(intervalMs, 24 * 3600 * 1000);
    timer = setInterval(() => {
      try {
        const currentPolicy = readBackupPolicyConfig(handle);
        if (!currentPolicy.autoBackupEnabled) return;
        const db = handle.getDb();
        const lastAuto = db
          .prepare(
            `SELECT created_at FROM backup_history
             WHERE backup_type = 'automatic'
             ORDER BY created_at DESC LIMIT 1`
          )
          .get() as { created_at?: string } | undefined;

        const minElapsedMs = currentPolicy.autoBackupIntervalHours * 3600 * 1000;
        const lastMs = lastAuto?.created_at ? Date.parse(lastAuto.created_at) : 0;
        if (!lastMs || Date.now() - lastMs >= minElapsedMs) {
          runAutomaticBackupNow();
        }
      } catch (err) {
        console.error('Error verificando programación de respaldo automático:', err);
      }
    }, safeMs);
    timer.unref();
  };

  scheduleNext();

  return {
    stop: () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    reschedule: () => {
      scheduleNext();
    },
    runAutomaticBackupNow,
  };
}

export interface BackupRouterOptions {
  backupsDir?: string;
  onPolicyChanged?: () => void;
}

export function createBackupRouter(
  handle: LocalDatabaseHandle,
  options?: BackupRouterOptions
): Router {
  const router = Router();
  const backupsDir = resolveBackupsDirectory(options?.backupsDir);
  const requireAuth = createRequireAuthMiddleware(() => handle.getDb());

  router.use(requireAuth);

  // GET /api/local/backups — List backup history, policy config, and live DB diagnostics
  router.get('/', requirePermission('canConfigureAcademic'), (_req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const db = handle.getDb();
      const rows = db
        .prepare('SELECT * FROM backup_history ORDER BY created_at DESC LIMIT 100')
        .all() as Array<Record<string, unknown>>;
      const config = readBackupPolicyConfig(handle);
      const dbSizeBytes = fs.existsSync(handle.dbPath) ? fs.statSync(handle.dbPath).size : 0;

      res.json({
        backups: rows.map((r) => mapBackupRow(r, backupsDir)),
        config,
        dbInfo: {
          sqliteVersion: handle.sqliteVersion,
          schemaVersion: handle.schemaVersion,
          journalMode: handle.journalMode,
          sizeBytes: dbSizeBytes,
          backupsDirName: path.basename(backupsDir),
        },
      });
    } catch (error) {
      console.error('Error al listar respaldos:', error);
      res.status(500).json({ error: 'No se pudo obtener el historial de copias de seguridad.' });
    }
  });

  // PUT /api/local/backups/config — Update automatic backup schedule (General Admin only)
  router.put(
    '/config',
    requireRoles('ADMINISTRADOR_GENERAL'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const db = handle.getDb();
        const actor = req.localUser!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const autoBackupEnabled =
          body.autoBackupEnabled === undefined ? true : Boolean(body.autoBackupEnabled);
        const autoBackupIntervalHours = clampInt(body.autoBackupIntervalHours, 1, 720, 24);
        const autoBackupRetentionCount = clampInt(body.autoBackupRetentionCount, 1, 100, 15);
        const nowIso = new Date().toISOString();

        const existing = db.prepare(`SELECT id FROM platform_config WHERE id = 'global'`).get();
        if (existing) {
          db.prepare(
            `UPDATE platform_config SET
              auto_backup_enabled = ?,
              auto_backup_interval_hours = ?,
              auto_backup_retention_count = ?,
              updated_by_uid = ?,
              updated_by_name = ?,
              updated_at = ?
             WHERE id = 'global'`
          ).run(
            autoBackupEnabled ? 1 : 0,
            autoBackupIntervalHours,
            autoBackupRetentionCount,
            actor.uid,
            actor.fullName,
            nowIso
          );
        } else {
          db.prepare(
            `INSERT INTO platform_config (
              id, assistant_name, welcome_message, default_experience_level,
              show_floating_button, enable_contextual_help,
              auto_backup_enabled, auto_backup_interval_hours, auto_backup_retention_count,
              updated_by_uid, updated_by_name, updated_at
            ) VALUES ('global', 'Asistente Virtual', '', 'principiante', 1, 1, ?, ?, ?, ?, ?, ?)`
          ).run(
            autoBackupEnabled ? 1 : 0,
            autoBackupIntervalHours,
            autoBackupRetentionCount,
            actor.uid,
            actor.fullName,
            nowIso
          );
        }

        insertAuditLog(db, {
          institutionId: actor.institutionId || 'GLOBAL',
          actionType: 'RESPALDO',
          entityType: 'respaldo_config',
          entityId: 'global',
          entityLabel: 'Política de Respaldos Automáticos',
          summary: `Configuración de respaldos automáticos: ${autoBackupEnabled ? `Activo cada ${autoBackupIntervalHours} h (retención ${autoBackupRetentionCount})` : 'Desactivado'}.`,
          actor: toActor(actor),
          createdAt: nowIso,
        });

        options?.onPolicyChanged?.();
        res.json({ config: readBackupPolicyConfig(handle) });
      } catch (error) {
        console.error('Error al guardar configuración de respaldos:', error);
        res.status(500).json({ error: 'No se pudo actualizar la configuración de respaldos automáticos.' });
      }
    }
  );

  // POST /api/local/backups — Create a WAL-safe verified manual backup
  router.post(
    '/',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const notes = clampString(body.notes, 300) || 'Copia de seguridad manual solicitada desde Configuración.';

        const { record } = performVerifiedBackup({
          handle,
          backupsDir,
          backupType: 'manual',
          notes,
          actor: {
            uid: actor.uid,
            fullName: actor.fullName,
            email: actor.email || `${actor.username}@local`,
            role: actor.role,
            institutionId: actor.institutionId || 'GLOBAL',
          },
          recordInDb: true,
        });

        res.status(201).json({ backup: record });
      } catch (error) {
        console.error('Error al generar respaldo manual:', error);
        res.status(500).json({
          error: error instanceof Error ? error.message : 'No se pudo crear la copia de seguridad.',
        });
      }
    }
  );

  // GET /api/local/backups/:backupId/download — Download verified .sqlite backup file
  router.get(
    '/:backupId/download',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const db = handle.getDb();
        const backupId = clampString(req.params.backupId, 128);
        const row = db.prepare('SELECT * FROM backup_history WHERE id = ?').get(backupId) as
          | Record<string, unknown>
          | undefined;
        if (!row) {
          res.status(404).json({ error: 'El respaldo solicitado no existe en el historial.' });
          return;
        }

        const safePath = assertPathWithinBackupsDir(backupsDir, String(row.file_path || ''));
        if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
          res.status(404).json({ error: 'El archivo físico de este respaldo ya no se encuentra disponible en disco.' });
          return;
        }

        const safeFileName = path.basename(String(row.file_name || 'respaldo.sqlite')).replace(/[^a-zA-Z0-9._-]/g, '_');
        res.setHeader('Content-Type', 'application/vnd.sqlite3');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
        res.sendFile(safePath);
      } catch (error) {
        if (error instanceof ApiValidationError) {
          res.status(error.statusCode).json({ error: error.message, code: error.code });
          return;
        }
        console.error('Error al descargar respaldo:', error);
        res.status(500).json({ error: 'No se pudo descargar el archivo de respaldo.' });
      }
    }
  );

  // POST /api/local/backups/restore — Verified safe restore (General Admin only)
  router.post(
    '/restore',
    requireRoles('ADMINISTRADOR_GENERAL'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      let tempUploadedPath: string | null = null;
      try {
        const actor = req.localUser!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const confirmText = clampString(body.confirmText, 40).toUpperCase();
        if (confirmText !== 'RESTAURAR') {
          throw new ApiValidationError(
            'Para prevenir restauraciones accidentales, debés confirmar escribiendo exactamente RESTAURAR.',
            400,
            'CONFIRMATION_REQUIRED'
          );
        }

        const backupId = clampString(body.backupId, 128);
        const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
        const uploadedFileName = clampString(body.fileName, 160).replace(/[^a-zA-Z0-9._-]/g, '_') || 'subido.sqlite';

        let sourcePathToRestore = '';
        let restoreLabel = '';

        if (backupId) {
          const db = handle.getDb();
          const row = db.prepare('SELECT * FROM backup_history WHERE id = ?').get(backupId) as
            | Record<string, unknown>
            | undefined;
          if (!row) {
            throw new ApiValidationError('El respaldo seleccionado no existe en el historial.', 404, 'NOT_FOUND');
          }
          sourcePathToRestore = assertPathWithinBackupsDir(backupsDir, String(row.file_path || ''));
          if (!fs.existsSync(sourcePathToRestore)) {
            throw new ApiValidationError('El archivo físico de este respaldo no existe en disco.', 404, 'FILE_MISSING');
          }
          restoreLabel = String(row.file_name || backupId);
        } else if (fileBase64) {
          const cleanedBase64 = fileBase64.includes(',') ? fileBase64.split(',').pop() || '' : fileBase64;
          const decoded = Buffer.from(cleanedBase64, 'base64');
          if (decoded.length < 100 || decoded.length > MAX_UPLOAD_RESTORE_BYTES) {
            throw new ApiValidationError(
              'El archivo subido está vacío, corrupto o excede el tamaño máximo permitido (50 MB).',
              400,
              'INVALID_BACKUP_SIZE'
            );
          }

          const tmpDir = assertPathWithinBackupsDir(backupsDir, path.join(backupsDir, '.restore_tmp'));
          if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
          }
          tempUploadedPath = assertPathWithinBackupsDir(
            backupsDir,
            path.join(tmpDir, `upload_${Date.now()}_${generateEntityId('tmp')}.sqlite`)
          );
          fs.writeFileSync(tempUploadedPath, decoded);
          sourcePathToRestore = tempUploadedPath;
          restoreLabel = uploadedFileName;
        } else {
          throw new ApiValidationError(
            'Debés seleccionar un respaldo existente o cargar un archivo .sqlite válido.',
            400,
            'MISSING_SOURCE'
          );
        }

        // 1. Validate integrity & schema of candidate restore file BEFORE touching live DB
        const validation = validateSqliteBackupFile(sourcePathToRestore);
        if (!validation.ok) {
          throw new ApiValidationError(
            `Archivo de respaldo rechazado: ${validation.integrityMessage}`,
            400,
            'INVALID_SQLITE_BACKUP'
          );
        }

        // 2. Mandatory automatic safety backup of the current live DB BEFORE replacing it
        const preRestore = performVerifiedBackup({
          handle,
          backupsDir,
          backupType: 'pre_restore',
          notes: `Respaldo automático de seguridad previo a restaurar «${restoreLabel}».`,
          actor: {
            uid: actor.uid,
            fullName: actor.fullName,
            email: actor.email || `${actor.username}@local`,
            role: actor.role,
            institutionId: actor.institutionId || 'GLOBAL',
          },
          recordInDb: true,
        });

        // 3. Replace live database atomically & reopen fresh SQLite handle
        handle.replaceFromFile(sourcePathToRestore);

        // 4. Record both the pre_restore safety backup and the restore event inside the restored DB
        const restoredDb = handle.getDb();
        const nowIso = new Date().toISOString();
        const restoreRecordId = generateEntityId('rst');
        const restoredBuf = fs.readFileSync(sourcePathToRestore);
        const restoredSha = sha256Buffer(restoredBuf);

        restoredDb
          .prepare(
            `INSERT OR IGNORE INTO backup_history (
              id, file_name, file_path, backup_type, size_bytes, sha256,
              integrity_status, notes, created_by_uid, created_by_name, created_at
            ) VALUES (?, ?, ?, 'pre_restore', ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            preRestore.record.id,
            preRestore.record.fileName,
            preRestore.filePath,
            preRestore.record.sizeBytes,
            preRestore.record.sha256,
            preRestore.record.integrityStatus,
            preRestore.record.notes,
            preRestore.record.createdByUid,
            preRestore.record.createdByName,
            preRestore.record.createdAt
          );

        restoredDb
          .prepare(
            `INSERT INTO backup_history (
              id, file_name, file_path, backup_type, size_bytes, sha256,
              integrity_status, notes, created_by_uid, created_by_name, created_at
            ) VALUES (?, ?, ?, 'restore', ?, ?, 'ok', ?, ?, ?, ?)`
          )
          .run(
            restoreRecordId,
            restoreLabel,
            backupId ? sourcePathToRestore : preRestore.filePath,
            restoredBuf.length,
            restoredSha,
            `Restauración completada desde «${restoreLabel}». Respaldo previo guardado como «${preRestore.record.fileName}».`,
            actor.uid,
            actor.fullName,
            nowIso
          );

        insertAuditLog(restoredDb, {
          institutionId: actor.institutionId || 'GLOBAL',
          actionType: 'RESPALDO',
          entityType: 'restauracion',
          entityId: restoreRecordId,
          entityLabel: restoreLabel,
          summary: `Restauración de base de datos SQLite desde «${restoreLabel}». Respaldo previo de seguridad: ${preRestore.record.fileName}.`,
          actor: toActor(actor),
          createdAt: nowIso,
        });

        res.json({
          ok: true,
          restoredFrom: restoreLabel,
          preRestoreBackup: preRestore.record,
          message:
            'Base de datos restaurada correctamente. Se generó un respaldo previo de seguridad antes de reemplazar los datos.',
        });
      } catch (error) {
        if (error instanceof ApiValidationError) {
          res.status(error.statusCode).json({ error: error.message, code: error.code });
          return;
        }
        console.error('Error al restaurar base SQLite:', error);
        res.status(500).json({
          error: error instanceof Error ? error.message : 'No se pudo restaurar la copia de seguridad.',
        });
      } finally {
        if (tempUploadedPath && fs.existsSync(tempUploadedPath)) {
          try {
            fs.unlinkSync(tempUploadedPath);
          } catch {
            // Ignore cleanup failure
          }
        }
      }
    }
  );

  return router;
}

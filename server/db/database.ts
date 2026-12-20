import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrations.ts';

const LIVE_DB_SYMBOL = Symbol.for('gestion_escolar.live_db_getter');

export type DatabaseSource = DatabaseSync | (() => DatabaseSync);

export function resolveDb(source: DatabaseSource): DatabaseSync {
  if (typeof source === 'function') {
    return source();
  }
  const getter = (source as unknown as Record<symbol, (() => DatabaseSync) | undefined>)?.[LIVE_DB_SYMBOL];
  if (typeof getter === 'function') {
    return getter();
  }
  return source;
}

/**
 * Wraps a DatabaseSource in a transparent DatabaseSync proxy so long-lived routers
 * automatically target the reopened SQLite handle after a live database restore.
 */
export function createLiveDbProxy(source: DatabaseSource): DatabaseSync {
  return new Proxy({} as DatabaseSync, {
    get(_target, prop) {
      if (prop === LIVE_DB_SYMBOL) {
        return () => resolveDb(source);
      }
      const active = resolveDb(source);
      const value = Reflect.get(active, prop, active);
      return typeof value === 'function' ? value.bind(active) : value;
    },
  });
}

export const REQUIRED_CORE_TABLES = [
  'institutions',
  'users',
  'sessions',
  'academic_years',
  'course_offerings',
  'students',
  'enrollments',
  'audit_logs',
  'platform_config',
  'help_content',
  'tutorial_progress',
  'backup_history',
] as const;

export interface BackupIntegrityResult {
  ok: boolean;
  integrityMessage: string;
  tables: string[];
  missingTables: string[];
  sizeBytes: number;
}

export interface LocalDatabaseHandle {
  readonly db: DatabaseSync;
  readonly dbPath: string;
  readonly sqliteVersion: string;
  readonly schemaVersion: number;
  readonly journalMode: string;
  readonly foreignKeysEnabled: boolean;
  readonly synchronousMode: number;
  getDb: () => DatabaseSync;
  createBackupSnapshot: (destinationPath: string) => void;
  replaceFromFile: (verifiedSourcePath: string) => void;
  close: () => void;
}

const DEFAULT_DB_RELATIVE_PATH = path.join('data', 'gestion_escolar.sqlite');
const SQLITE_HEADER_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');

let singletonHandle: LocalDatabaseHandle | null = null;

/**
 * Resolves the persistent SQLite file path on disk.
 * Never defaults to ':memory:' to guarantee permanent local persistence.
 */
export function resolveDatabasePath(customPath?: string): string {
  const configured = (customPath || process.env.SQLITE_DB_PATH || '').trim();
  if (configured === ':memory:') {
    throw new Error('No se permite inicializar la base de datos de producción en memoria (:memory:).');
  }
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), DEFAULT_DB_RELATIVE_PATH);
}

function configureConnection(dbPath: string): {
  db: DatabaseSync;
  sqliteVersion: string;
  schemaVersion: number;
  journalMode: string;
  foreignKeysEnabled: boolean;
  synchronousMode: number;
} {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);

  // Critical durability & integrity PRAGMAs
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = FULL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA temp_store = MEMORY;');

  const { currentVersion } = runMigrations(db);

  const versionRow = db.prepare('SELECT sqlite_version() AS version').get() as { version: string };
  const journalRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode: string };
  const fkRow = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
  const syncRow = db.prepare('PRAGMA synchronous').get() as { synchronous: number };

  return {
    db,
    sqliteVersion: String(versionRow?.version ?? ''),
    schemaVersion: currentVersion,
    journalMode: String(journalRow?.journal_mode ?? ''),
    foreignKeysEnabled: Number(fkRow?.foreign_keys ?? 0) === 1,
    synchronousMode: Number(syncRow?.synchronous ?? -1),
  };
}

/**
 * Creates a WAL-safe, self-contained, transactionally consistent SQLite snapshot
 * using SQLite's native VACUUM INTO statement (safe while WAL mode is active).
 */
export function createSafeBackupSnapshot(db: DatabaseSync, destinationPath: string): void {
  const resolvedDest = path.resolve(destinationPath);
  const destDir = path.dirname(resolvedDest);
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }
  if (fs.existsSync(resolvedDest)) {
    fs.unlinkSync(resolvedDest);
  }

  // Flush committed WAL frames best-effort before taking the standalone snapshot
  try {
    db.exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // PASSIVE checkpoint is non-blocking; VACUUM INTO still produces a consistent snapshot
  }

  db.prepare('VACUUM INTO ?').run(resolvedDest);
}

/**
 * Verifies that a file on disk is a valid, uncorrupted SQLite 3 database
 * containing all required core domain tables before allowing restore or marking OK.
 */
export function validateSqliteBackupFile(filePath: string): BackupIntegrityResult {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    return {
      ok: false,
      integrityMessage: 'El archivo de respaldo no existe en disco.',
      tables: [],
      missingTables: [...REQUIRED_CORE_TABLES],
      sizeBytes: 0,
    };
  }

  const stats = fs.statSync(resolved);
  if (!stats.isFile() || stats.size < 100) {
    return {
      ok: false,
      integrityMessage: 'El archivo es demasiado pequeño o no es un archivo regular válido.',
      tables: [],
      missingTables: [...REQUIRED_CORE_TABLES],
      sizeBytes: stats.size,
    };
  }

  // Check exact 16-byte SQLite 3 magic header before opening
  const fd = fs.openSync(resolved, 'r');
  try {
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    if (!header.equals(SQLITE_HEADER_MAGIC)) {
      return {
        ok: false,
        integrityMessage: 'El archivo no posee una cabecera SQLite 3 válida.',
        tables: [],
        missingTables: [...REQUIRED_CORE_TABLES],
        sizeBytes: stats.size,
      };
    }
  } finally {
    fs.closeSync(fd);
  }

  let checkDb: DatabaseSync | null = null;
  try {
    checkDb = new DatabaseSync(resolved, { readOnly: true });
    const integrityRows = checkDb.prepare('PRAGMA integrity_check').all() as Array<{
      integrity_check?: string;
    }>;
    const integrityMessages = integrityRows
      .map((r) => String(r.integrity_check ?? '').trim())
      .filter(Boolean);
    const integrityOk = integrityMessages.length === 1 && integrityMessages[0].toLowerCase() === 'ok';

    const tableRows = checkDb
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
         ORDER BY name ASC`
      )
      .all() as Array<{ name: string }>;
    const tables = tableRows.map((t) => String(t.name));
    const tableSet = new Set(tables);
    const missingTables = REQUIRED_CORE_TABLES.filter((t) => !tableSet.has(t));

    if (!integrityOk) {
      return {
        ok: false,
        integrityMessage: `Falló PRAGMA integrity_check: ${integrityMessages.join('; ') || 'error desconocido'}`,
        tables,
        missingTables,
        sizeBytes: stats.size,
      };
    }

    if (missingTables.length > 0) {
      return {
        ok: false,
        integrityMessage: `La base de datos no contiene las tablas requeridas del sistema: ${missingTables.join(', ')}`,
        tables,
        missingTables,
        sizeBytes: stats.size,
      };
    }

    return {
      ok: true,
      integrityMessage: 'ok',
      tables,
      missingTables: [],
      sizeBytes: stats.size,
    };
  } catch (err) {
    return {
      ok: false,
      integrityMessage: `No se pudo abrir o validar la base SQLite: ${err instanceof Error ? err.message : String(err)}`,
      tables: [],
      missingTables: [...REQUIRED_CORE_TABLES],
      sizeBytes: stats.size,
    };
  } finally {
    if (checkDb) {
      try {
        checkDb.close();
      } catch {
        // Ignore close errors on corrupt handle
      }
    }
  }
}

/**
 * Opens and configures a persistent SQLite database using Node.js 22+ native node:sqlite.
 * Supports safe online WAL-aware snapshots and atomic live replacement during restore.
 */
export function openLocalDatabase(customPath?: string): LocalDatabaseHandle {
  const dbPath = resolveDatabasePath(customPath);
  let state = configureConnection(dbPath);
  let isClosed = false;

  const handle: LocalDatabaseHandle = {
    get db() {
      return state.db;
    },
    get dbPath() {
      return dbPath;
    },
    get sqliteVersion() {
      return state.sqliteVersion;
    },
    get schemaVersion() {
      return state.schemaVersion;
    },
    get journalMode() {
      return state.journalMode;
    },
    get foreignKeysEnabled() {
      return state.foreignKeysEnabled;
    },
    get synchronousMode() {
      return state.synchronousMode;
    },
    getDb: () => state.db,
    createBackupSnapshot: (destinationPath: string) => {
      createSafeBackupSnapshot(state.db, destinationPath);
    },
    replaceFromFile: (verifiedSourcePath: string) => {
      const resolvedSource = path.resolve(verifiedSourcePath);
      const check = validateSqliteBackupFile(resolvedSource);
      if (!check.ok) {
        throw new Error(`El archivo de respaldo no superó la validación de integridad: ${check.integrityMessage}`);
      }

      // Close active connection cleanly before swapping files
      if (!isClosed) {
        try {
          state.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // Proceed to close
        }
        state.db.close();
        isClosed = true;
      }

      // Remove stale WAL/SHM sidecar files before replacing the main SQLite file
      for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      }

      const stagingPath = `${dbPath}.restore_staging_${Date.now()}`;
      fs.copyFileSync(resolvedSource, stagingPath);
      fs.renameSync(stagingPath, dbPath);

      // Reopen fresh connection with full PRAGMAs & migrations
      state = configureConnection(dbPath);
      isClosed = false;
    },
    close: () => {
      if (!isClosed) {
        isClosed = true;
        state.db.close();
      }
    },
  };

  return handle;
}

/**
 * Returns the shared application SQLite instance, initializing it lazily on first access.
 */
export function getLocalDatabase(): LocalDatabaseHandle {
  if (!singletonHandle) {
    singletonHandle = openLocalDatabase();
  }
  return singletonHandle;
}

/**
 * Closes the shared singleton connection cleanly (used on graceful shutdown or tests).
 */
export function closeLocalDatabase(): void {
  if (singletonHandle) {
    singletonHandle.close();
    singletonHandle = null;
  }
}

/**
 * Executes a synchronous callback inside an atomic SQLite transaction (BEGIN IMMEDIATE ... COMMIT/ROLLBACK).
 * Supports nested calls cleanly via SAVEPOINT.
 */
const transactionDepthMap = new WeakMap<DatabaseSync, number>();

export function runInTransaction<T>(dbSource: DatabaseSource, fn: () => T): T {
  const db = resolveDb(dbSource);
  const currentDepth = transactionDepthMap.get(db) ?? 0;
  const isNested = currentDepth > 0;
  const savepointName = `sp_tx_${currentDepth + 1}`;

  if (isNested) {
    db.exec(`SAVEPOINT ${savepointName}`);
  } else {
    db.exec('BEGIN IMMEDIATE');
  }
  transactionDepthMap.set(db, currentDepth + 1);

  try {
    const result = fn();
    if (isNested) {
      db.exec(`RELEASE SAVEPOINT ${savepointName}`);
    } else {
      db.exec('COMMIT');
    }
    return result;
  } catch (error) {
    try {
      if (isNested) {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepointName}`);
        db.exec(`RELEASE SAVEPOINT ${savepointName}`);
      } else {
        db.exec('ROLLBACK');
      }
    } catch {
      // Ignore secondary rollback error
    }
    throw error;
  } finally {
    const updated = Math.max(0, (transactionDepthMap.get(db) ?? 1) - 1);
    transactionDepthMap.set(db, updated);
  }
}

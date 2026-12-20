import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createAssistantRouter } from './server/assistantRouter.ts';
import { closeLocalDatabase, getLocalDatabase } from './server/db/database.ts';
import { createAuthRouter } from './server/routes/authRouter.ts';
import { createBackupRouter, startAutoBackupScheduler } from './server/routes/backupRouter.ts';
import { createHelpRouter } from './server/routes/helpRouter.ts';
import { createSchoolRouter } from './server/routes/schoolRouter.ts';

function resolvePidFilePath(dbPath: string): string {
  return path.join(path.dirname(dbPath), 'server.pid');
}

function writeServerPidFile(pidFilePath: string): void {
  try {
    fs.mkdirSync(path.dirname(pidFilePath), { recursive: true });
    fs.writeFileSync(pidFilePath, String(process.pid), 'utf8');
  } catch (err) {
    console.warn('No se pudo escribir el archivo PID local:', err);
  }
}

function removeServerPidFile(pidFilePath: string): void {
  try {
    if (fs.existsSync(pidFilePath)) {
      const stored = fs.readFileSync(pidFilePath, 'utf8').trim();
      if (stored === String(process.pid)) {
        fs.unlinkSync(pidFilePath);
      }
    }
  } catch {
    // Ignore cleanup errors on exit
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT || 3000);
  // Default strictly to 127.0.0.1 for local desktop execution; allow Cloud Run proxy via K_SERVICE or explicit HOST.
  const defaultHost = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
  const host = (process.env.HOST || defaultHost).trim() || '127.0.0.1';
  const isProd = process.env.NODE_ENV === 'production';

  // Initialize persistent local SQLite database (data/gestion_escolar.sqlite)
  const localDb = getLocalDatabase();
  const getLiveDb = () => localDb.getDb();
  const pidFilePath = resolvePidFilePath(localDb.dbPath);

  // Start configurable automatic backup scheduler
  const backupScheduler = startAutoBackupScheduler(localDb);

  app.set('trust proxy', 1);

  // Defense-in-depth: block direct HTTP access to SQLite files, backups folder, PID file, or environment files
  app.use((req, res, next) => {
    const normalizedPath = decodeURIComponent(req.path || '').toLowerCase();
    const isProtectedStoragePath =
      normalizedPath === '/data' ||
      normalizedPath.startsWith('/data/') ||
      normalizedPath === '/backups' ||
      normalizedPath.startsWith('/backups/') ||
      normalizedPath.startsWith('/.env') ||
      normalizedPath.endsWith('.sqlite') ||
      normalizedPath.endsWith('.sqlite-wal') ||
      normalizedPath.endsWith('.sqlite-shm') ||
      normalizedPath.endsWith('.pid');

    if (isProtectedStoragePath) {
      res.status(403).json({ error: 'Acceso denegado a archivos internos del servidor.' });
      return;
    }
    next();
  });

  // Higher payload cap exclusively for SQLite backup file upload restore
  app.use('/api/local/backups', express.json({ limit: '64mb' }));
  app.use(express.json({ limit: '2mb' }));

  // Lightweight local health check used by Windows launcher (no sensitive data exposed)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'local_sqlite',
      port,
      host,
      pid: process.pid,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  // Local SQLite API routes (Single source of truth)
  app.use('/api/auth', createAuthRouter(getLiveDb));
  app.use('/api/local/help', createHelpRouter(getLiveDb));
  app.use(
    '/api/local/backups',
    createBackupRouter(localDb, {
      onPolicyChanged: () => backupScheduler.reschedule(),
    })
  );
  app.use('/api/local', createSchoolRouter(getLiveDb));

  // Optional Virtual Assistant (local session auth + automatic offline KB fallback)
  app.use('/api/assistant', createAssistantRouter(getLiveDb));

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
      },
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-vite-client-ws-when-hmr-off',
              enforce: 'post',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs') || id === '/@vite/client') {
                  return code.replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* WebSocket disabled when DISABLE_HMR=true */'
                  );
                }
                return null;
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Aplicación no compilada. Ejecutá npm run build.');
      }
    });
  }

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    backupScheduler.stop();
    removeServerPidFile(pidFilePath);
    closeLocalDatabase();
    httpServer.close(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    backupScheduler.stop();
    removeServerPidFile(pidFilePath);
    closeLocalDatabase();
    if (err.code === 'EADDRINUSE') {
      console.error(
        `El puerto ${port} en ${host} ya está en uso. Es posible que la plataforma ya se encuentre iniciada.`
      );
    } else {
      console.error('Error al iniciar el servidor HTTP:', err);
    }
    process.exit(1);
  });

  httpServer.listen(port, host, () => {
    writeServerPidFile(pidFilePath);
    console.log(
      `Servidor Local de Gestión Escolar escuchando en http://${host}:${port} | SQLite ${localDb.sqliteVersion} (esquema v${localDb.schemaVersion}, modo ${localDb.journalMode})`
    );
  });
}

startServer().catch((err) => {
  closeLocalDatabase();
  console.error('Error al iniciar el servidor:', err);
  process.exit(1);
});

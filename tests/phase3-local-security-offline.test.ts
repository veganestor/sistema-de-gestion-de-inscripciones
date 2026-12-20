import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

async function getFreeLocalPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr !== 'object') {
        srv.close(() => reject(new Error('Could not resolve ephemeral port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<Record<string, unknown>> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        return (await res.json()) as Record<string, unknown>;
      }
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`El servidor local no respondió en ${baseUrl}/api/health dentro de ${timeoutMs}ms`);
}

function spawnLocalProductionServer(opts: {
  port: number;
  dbPath: string;
}): { child: ChildProcess; logs: string[] } {
  const logs: string[] = [];
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Simulate a clean Windows/desktop local computer: no Cloud Run K_SERVICE, no HOST override, no Gemini key
  delete env.K_SERVICE;
  delete env.HOST;
  env.NODE_ENV = 'production';
  env.PORT = String(opts.port);
  env.SQLITE_DB_PATH = opts.dbPath;
  env.GEMINI_API_KEY = '';

  const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
  const child = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => logs.push(String(chunk)));
  child.stderr?.on('data', (chunk) => logs.push(String(chunk)));
  return { child, logs };
}

async function stopChildCleanly(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore
      }
    }, 5000);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    child.kill('SIGTERM');
  });
}

describe('Fase 3 — Arranque local 127.0.0.1, seguridad de almacenamiento, modo sin conexión y reinicio', () => {
  let tmpRoot = '';
  let dbPath = '';
  let pidFile = '';
  let port = 0;
  let baseUrl = '';
  let activeChild: ChildProcess | null = null;
  let sessionCookie = '';

  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tucuman-phase3-prod-'));
    dbPath = path.join(tmpRoot, 'gestion_escolar.sqlite');
    pidFile = path.join(tmpRoot, 'server.pid');
    port = await getFreeLocalPort();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (activeChild) {
      await stopChildCleanly(activeChild);
      activeChild = null;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('1. Arranca en producción local escuchando por defecto en 127.0.0.1, escribe PID y sirve SPA sin enlaces externos', async () => {
    const spawned = spawnLocalProductionServer({ port, dbPath });
    activeChild = spawned.child;

    const health = await waitForHealth(baseUrl);
    assert.equal(health.ok, true);
    assert.equal(health.mode, 'local_sqlite');
    assert.equal(health.host, '127.0.0.1');
    assert.equal(health.port, port);

    assert.ok(fs.existsSync(pidFile), 'Debe crearse server.pid en el directorio de datos');
    assert.equal(fs.readFileSync(pidFile, 'utf8').trim(), String(health.pid));

    // Verify built SPA HTML loads locally and contains ZERO external https:// links (Google Fonts / Firebase CDNs)
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('<div id="root"></div>'));
    assert.equal(html.includes('fonts.googleapis.com'), false);
    assert.equal(html.includes('firebase'), false);
  });

  it('2. Bloquea acceso directo HTTP a archivos SQLite, backups, PID y .env (HTTP 403) y exige sesión en API (HTTP 401)', async () => {
    for (const protectedUrl of [
      '/data/gestion_escolar.sqlite',
      '/data/server.pid',
      '/backups/cualquier_respaldo.sqlite',
      '/.env',
      '/gestion_escolar.sqlite',
    ]) {
      const r = await fetch(`${baseUrl}${protectedUrl}`);
      assert.equal(r.status, 403, `La ruta interna ${protectedUrl} debe devolver 403`);
    }

    for (const authProtected of [
      '/api/local/institutions',
      '/api/local/backups',
      '/api/local/backups/fake_id/download',
    ]) {
      const r = await fetch(`${baseUrl}${authProtected}`);
      assert.equal(r.status, 401, `La ruta protegida ${authProtected} debe devolver 401 sin sesión`);
    }
  });

  it('3. Opera en modo 100 % sin conexión (sin GEMINI_API_KEY): alta de admin, institución, asistente offline y cierre limpio', async () => {
    const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Administrador Local Windows',
        username: 'admin_win',
        email: 'admin@escuela.local',
        jobTitle: 'Administrador General',
        password: 'LocalWinPassword2027',
      }),
    });
    assert.equal(setupRes.status, 201);
    const rawCookie = setupRes.headers.get('set-cookie') || '';
    sessionCookie = rawCookie.split(';')[0];
    assert.ok(sessionCookie.includes('='));
    assert.ok(rawCookie.toLowerCase().includes('httponly'));

    // Verify Assistant responds in offline_kb mode with GEMINI_API_KEY=''
    const assistantHealth = await (await fetch(`${baseUrl}/api/assistant/health`)).json() as {
      configured: boolean;
      offlineKbReady: boolean;
    };
    assert.equal(assistantHealth.configured, false);
    assert.equal(assistantHealth.offlineKbReady, true);

    const chatRes = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        message: '¿Cómo realizo una copia de seguridad local?',
        experienceLevel: 'principiante',
        context: {
          institutionId: 'GLOBAL',
          institutionName: 'Escuela Local',
          educationLevel: 'Educación Secundaria',
          currentSection: 'settings',
          selectedYear: 2027,
          enabledModules: ['dashboard', 'settings'],
        },
        history: [],
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatJson = (await chatRes.json()) as { responseMode: string; reply: string };
    assert.equal(chatJson.responseMode, 'offline_kb');
    assert.ok(chatJson.reply.length > 20);

    // Graceful shutdown with SIGTERM must exit cleanly and delete server.pid
    const exitCode = await stopChildCleanly(activeChild!);
    activeChild = null;
    assert.equal(exitCode, 0);
    assert.equal(fs.existsSync(pidFile), false, 'server.pid debe eliminarse al detener el servidor');
  });

  it('4. Persistencia real tras reiniciar el proceso servidor completo desde cero', async () => {
    const spawned = spawnLocalProductionServer({ port, dbPath });
    activeChild = spawned.child;
    await waitForHealth(baseUrl);

    const statusRes = await (await fetch(`${baseUrl}/api/auth/status`)).json() as {
      requiresSetup: boolean;
      initialized: boolean;
    };
    assert.equal(statusRes.requiresSetup, false);
    assert.equal(statusRes.initialized, true);

    // Previous HttpOnly session persisted in SQLite sessions table across process restart!
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as { user: { username: string } };
    assert.equal(meJson.user.username, 'admin_win');

    const exitCode = await stopChildCleanly(activeChild);
    activeChild = null;
    assert.equal(exitCode, 0);
  });
});

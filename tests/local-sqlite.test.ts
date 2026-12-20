import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import express from 'express';
import { openLocalDatabase, type LocalDatabaseHandle } from '../server/db/database.ts';
import { createLoginRateLimiter } from '../server/middleware/auth.ts';
import { createAuthRouter } from '../server/routes/authRouter.ts';
import { createSchoolRouter } from '../server/routes/schoolRouter.ts';

interface HttpResult {
  status: number;
  body: Record<string, unknown>;
  setCookie: string | null;
}

async function startTestServer(handle: LocalDatabaseHandle, customRateLimiter = createLoginRateLimiter()) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/auth', createAuthRouter(handle.db, { rateLimiter: customRateLimiter }));
  app.use('/api/local', createSchoolRouter(handle.db));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral test port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function extractCookiePair(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0].trim();
}

async function apiRequest(
  baseUrl: string,
  method: string,
  routePath: string,
  options?: { body?: unknown; cookie?: string }
): Promise<HttpResult> {
  const headers: Record<string, string> = {};
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options?.cookie) {
    headers.Cookie = options.cookie;
  }

  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { raw: text };
  }

  return {
    status: res.status,
    body: parsed,
    setCookie: res.headers.get('set-cookie'),
  };
}

describe('Fase 1 — Infraestructura Local SQLite, Seguridad RBAC y Persistencia', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tucuman-school-sqlite-'));
  const dbPath = path.join(tempDir, 'gestion_escolar_test.sqlite');

  let handle: LocalDatabaseHandle;
  let serverObj: { baseUrl: string; close: () => Promise<void> };
  let adminCookie = '';
  let instAId = '';
  let instBId = '';
  let yearA2027Id = '';
  let yearA2028Id = '';
  let offeringMorningId = '';
  let offeringAfternoonId = '';
  let offering2028Id = '';
  let studentId = '';
  let enrollment2027Id = '';

  after(async () => {
    try {
      if (serverObj) await serverObj.close();
    } catch {
      // ignore
    }
    try {
      if (handle) handle.close();
    } catch {
      // ignore
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('1. Inicializa SQLite persistente en disco con WAL, foreign_keys=ON, synchronous=FULL y las 12 tablas', () => {
    assert.throws(() => openLocalDatabase(':memory:'), /en memoria/i);

    handle = openLocalDatabase(dbPath);
    assert.equal(fs.existsSync(dbPath), true, 'El archivo SQLite debe existir en disco');
    assert.equal(handle.foreignKeysEnabled, true, 'PRAGMA foreign_keys debe ser ON');
    assert.equal(handle.journalMode.toLowerCase(), 'wal', 'journal_mode debe ser WAL');
    assert.equal(handle.synchronousMode, 2, 'PRAGMA synchronous debe ser FULL (2)');
    assert.equal(handle.schemaVersion, 1, 'La versión de esquema inicial debe ser 1');

    const tables = (
      handle.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>
    ).map((t) => t.name);

    const expectedTables = [
      'academic_years',
      'audit_logs',
      'backup_history',
      'course_offerings',
      'enrollments',
      'help_content',
      'institutions',
      'platform_config',
      'schema_migrations',
      'sessions',
      'students',
      'tutorial_progress',
      'users',
    ];

    for (const table of expectedTables) {
      assert.equal(tables.includes(table), true, `Falta la tabla requerida: ${table}`);
    }
  });

  it('2. Crea y autentica al Administrador General inicial con scrypt + salt único, cookie HttpOnly y bloqueo ante fuerza bruta', async () => {
    const rateLimiter = createLoginRateLimiter({ maxAttempts: 5, windowMs: 60_000, lockoutMs: 60_000 });
    serverObj = await startTestServer(handle, rateLimiter);

    const statusBefore = await apiRequest(serverObj.baseUrl, 'GET', '/api/auth/status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.body.initialized, false);
    assert.equal(statusBefore.body.requiresSetup, true);

    // Reject weak password
    const weakSetup = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/setup', {
      body: { fullName: 'Director General', username: 'admin', password: '123' },
    });
    assert.equal(weakSetup.status, 400);

    // Valid initial setup
    const setupRes = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/setup', {
      body: {
        fullName: 'Néstor Dirección General',
        username: 'admin_general',
        email: 'admin@escuela.local',
        password: 'ClaveSegura2027',
      },
    });
    assert.equal(setupRes.status, 201);
    assert.ok(setupRes.setCookie?.includes('HttpOnly'), 'La cookie de sesión debe ser HttpOnly');
    const setupUser = setupRes.body.user as Record<string, unknown>;
    assert.equal(setupUser.role, 'ADMINISTRADOR_GENERAL');
    assert.equal(setupUser.passwordHash, undefined, 'Nunca debe exponer passwordHash');
    assert.equal(setupUser.passwordSalt, undefined, 'Nunca debe exponer passwordSalt');

    // Verify DB does not store plaintext password
    const rawUser = handle.db
      .prepare('SELECT password_hash, password_salt FROM users WHERE username = ?')
      .get('admin_general') as { password_hash: string; password_salt: string };
    assert.notEqual(rawUser.password_hash, 'ClaveSegura2027');
    assert.equal(rawUser.password_hash.length, 128, 'scrypt keylen=64 hex debe medir 128 caracteres');
    assert.equal(rawUser.password_salt.length, 32, 'salt de 16 bytes hex debe medir 32 caracteres');

    // Second setup attempt must be permanently blocked (409)
    const secondSetup = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/setup', {
      body: { fullName: 'Intruso', username: 'otro', password: 'ClaveSegura2027' },
    });
    assert.equal(secondSetup.status, 409);

    adminCookie = extractCookiePair(setupRes.setCookie);
    const meRes = await apiRequest(serverObj.baseUrl, 'GET', '/api/auth/me', { cookie: adminCookie });
    assert.equal(meRes.status, 200);
    assert.equal((meRes.body.user as Record<string, unknown>).username, 'admin_general');

    // Brute-force lockout after 5 wrong passwords on a test username
    for (let i = 1; i <= 4; i++) {
      const fail = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/login', {
        body: { username: 'admin_general', password: `WrongPass${i}` },
      });
      assert.equal(fail.status, 401);
    }
    const fifthFail = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'admin_general', password: 'WrongPass5' },
    });
    assert.equal(fifthFail.status, 429, 'El 5.º intento fallido debe activar bloqueo 429');

    // Clear rate limiter and test logout + password change + re-login
    rateLimiter.clear();
    const changePw = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/change-password', {
      cookie: adminCookie,
      body: { currentPassword: 'ClaveSegura2027', newPassword: 'NuevaClave2028' },
    });
    assert.equal(changePw.status, 200);

    const logoutRes = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/logout', { cookie: adminCookie });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await apiRequest(serverObj.baseUrl, 'GET', '/api/auth/me', { cookie: adminCookie });
    assert.equal(afterLogout.status, 401, 'La sesión cerrada no debe seguir autenticando');

    const oldPwLogin = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'admin_general', password: 'ClaveSegura2027' },
    });
    assert.equal(oldPwLogin.status, 401);

    const newPwLogin = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/login', {
      body: { username: 'admin_general', password: 'NuevaClave2028' },
    });
    assert.equal(newPwLogin.status, 200);
    adminCookie = extractCookiePair(newPwLogin.setCookie);
  });

  it('3. Respeta relaciones, turno independiente, historial multi-año del alumno y restricciones de integridad', async () => {
    // Create Institution A (Secundaria) and Institution B (Primaria)
    const createA = await apiRequest(serverObj.baseUrl, 'POST', '/api/local/institutions', {
      cookie: adminCookie,
      body: {
        officialName: 'Escuela Secundaria de Los Bulacio',
        shortName: 'ESLB',
        educationLevel: 'Educación Secundaria',
        modality: 'Educación Común',
        province: 'Tucumán',
        department: 'Cruz Alta',
        locality: 'Los Bulacio',
        currentYear: 2027,
      },
    });
    assert.equal(createA.status, 201);
    instAId = String((createA.body.institution as Record<string, unknown>).id);
    yearA2027Id = String(createA.body.initialAcademicYearId);

    const createB = await apiRequest(serverObj.baseUrl, 'POST', '/api/local/institutions', {
      cookie: adminCookie,
      body: {
        officialName: 'Escuela Primaria San Martín',
        shortName: 'EPSM',
        educationLevel: 'Educación Primaria',
        modality: 'Educación Común',
        province: 'Tucumán',
        department: 'Capital',
        locality: 'San Miguel de Tucumán',
        currentYear: 2027,
      },
    });
    assert.equal(createB.status, 201);
    instBId = String((createB.body.institution as Record<string, unknown>).id);

    // Create two distinct offerings for 1.º Año "A": one Mañana and one Tarde (independent shift!)
    const offM = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/offerings`, {
      cookie: adminCookie,
      body: {
        academicYearDocId: yearA2027Id,
        courseOrder: 1,
        courseName: '1.º Año',
        division: 'B',
        cycle: 'Ciclo Básico',
        orientation: 'Ciclo Básico',
        shift: 'Mañana',
        capacity: 30,
      },
    });
    assert.equal(offM.status, 201);
    offeringMorningId = String((offM.body.offering as Record<string, unknown>).id);

    const offT = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/offerings`, {
      cookie: adminCookie,
      body: {
        academicYearDocId: yearA2027Id,
        courseOrder: 1,
        courseName: '1.º Año',
        division: 'B',
        cycle: 'Ciclo Básico',
        orientation: 'Ciclo Básico',
        shift: 'Tarde',
        capacity: 30,
      },
    });
    assert.equal(offT.status, 201);
    offeringAfternoonId = String((offT.body.offering as Record<string, unknown>).id);
    assert.equal((offT.body.offering as Record<string, unknown>).courseName, '1.º Año');
    assert.equal((offT.body.offering as Record<string, unknown>).shift, 'Tarde');

    // Attempt enrollment with mismatched shift -> must fail with 400
    const badShift = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/enrollments`, {
      cookie: adminCookie,
      body: {
        student: { dni: '45123456', lastName: 'Pérez', firstName: 'Lucía' },
        enrollment: { offeringId: offeringMorningId, shift: 'Tarde', enrollmentType: 'Ingresante', status: 'Confirmada' },
      },
    });
    assert.equal(badShift.status, 400);

    // Register student + 2027 enrollment (with full mother/father extended info for 2-page PDF)
    const enr2027 = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/enrollments`, {
      cookie: adminCookie,
      body: {
        student: {
          dni: '45123456',
          lastName: 'Pérez',
          firstName: 'Lucía',
          birthDate: '2014-05-12',
          address: 'Ruta 321 Km 5',
          locality: 'Los Bulacio',
          guardianName: 'María González',
          guardianRelation: 'Madre',
          guardianDni: '28111222',
          guardianPhone: '3815551234',
          extendedInfo: {
            birthPlace: 'San Miguel de Tucumán',
            hasHealthInsurance: 'si',
            distanceToSchool: '2 km',
            transportMode: 'Colectivo',
            hasSiblingsInSchool: 'no',
            siblingsDetail: '',
            guardianEmail: 'maria@familia.local',
            mother: {
              fullName: 'María González',
              dni: '28111222',
              birthDate: '1985-03-10',
              phone: '3815551234',
              address: 'Ruta 321 Km 5',
              education: 'Secundario completo',
              occupation: 'Comerciante',
              employmentStatus: 'Independiente',
              socialPlan: 'no',
              socialPlanDetail: '',
              auh: 'si',
            },
            father: {
              fullName: 'Carlos Pérez',
              dni: '27999888',
              birthDate: '1983-07-22',
              phone: '3815559999',
              address: 'Ruta 321 Km 5',
              education: 'Secundario completo',
              occupation: 'Técnico',
              employmentStatus: 'Relación de dependencia',
              socialPlan: 'no',
              socialPlanDetail: '',
              auh: 'no',
            },
            customValues: { observaciones_salud: 'Sin alergias' },
          },
        },
        enrollment: {
          offeringId: offeringMorningId,
          shift: 'Mañana',
          enrollmentType: 'Ingresante',
          status: 'Confirmada',
          enrollmentDate: '2027-02-20',
          docDni: true,
          docBirthCert: true,
          docSchoolCert: true,
          docMedical: false,
          docCuil: true,
          docPhoto: true,
          isRepeater: false,
        },
      },
    });
    assert.equal(enr2027.status, 201);
    studentId = String((enr2027.body.student as Record<string, unknown>).id);
    enrollment2027Id = String((enr2027.body.enrollment as Record<string, unknown>).id);
    assert.equal((enr2027.body.enrollment as Record<string, unknown>).shift, 'Mañana');
    assert.equal((enr2027.body.enrollment as Record<string, unknown>).courseName, '1.º Año');

    // Duplicate enrollment for same student & same academic year must fail (409)
    const dupEnr = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/enrollments`, {
      cookie: adminCookie,
      body: {
        studentId,
        enrollment: {
          offeringId: offeringAfternoonId,
          shift: 'Tarde',
          enrollmentType: 'Ingresante',
          status: 'Confirmada',
        },
      },
    });
    assert.equal(dupEnr.status, 409);

    // Deleting an offering with enrollments must fail (409)
    const delUsedOffering = await apiRequest(serverObj.baseUrl, 'DELETE', `/api/local/offerings/${offeringMorningId}`, {
      cookie: adminCookie,
    });
    assert.equal(delUsedOffering.status, 409);

    // Create Academic Year 2028 and re-enroll the SAME permanent student into 2028 (2.º Año, Tarde)
    const create2028 = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/academic-years`, {
      cookie: adminCookie,
      body: { year: 2028, status: 'abierto', notes: 'Ciclo 2028' },
    });
    assert.equal(create2028.status, 201);
    yearA2028Id = String((create2028.body.academicYear as Record<string, unknown>).id);

    const off2028 = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/offerings`, {
      cookie: adminCookie,
      body: {
        academicYearDocId: yearA2028Id,
        courseOrder: 2,
        courseName: '2.º Año',
        division: 'A',
        cycle: 'Ciclo Básico',
        orientation: 'Ciclo Básico',
        shift: 'Tarde',
        capacity: 30,
      },
    });
    assert.equal(off2028.status, 201);
    offering2028Id = String((off2028.body.offering as Record<string, unknown>).id);

    const enr2028 = await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/enrollments`, {
      cookie: adminCookie,
      body: {
        studentId,
        enrollment: {
          offeringId: offering2028Id,
          shift: 'Tarde',
          enrollmentType: 'Reinscripción',
          status: 'Confirmada',
          enrollmentDate: '2028-02-18',
          docDni: true,
        },
      },
    });
    assert.equal(enr2028.status, 201);

    // Verify permanent student has 2 distinct annual enrollments (2027 Mañana + 2028 Tarde)
    const stuHistory = await apiRequest(serverObj.baseUrl, 'GET', `/api/local/students/${studentId}`, {
      cookie: adminCookie,
    });
    assert.equal(stuHistory.status, 200);
    const historyEnrollments = stuHistory.body.enrollments as Array<Record<string, unknown>>;
    assert.equal(historyEnrollments.length, 2);
    assert.equal(historyEnrollments[0].year, 2028);
    assert.equal(historyEnrollments[0].shift, 'Tarde');
    assert.equal(historyEnrollments[1].year, 2027);
    assert.equal(historyEnrollments[1].shift, 'Mañana');

    // Direct SQLite trigger check: cross-institution enrollment must be aborted at DB level
    const instBOfferings = (
      handle.db.prepare('SELECT id, academic_year_id FROM course_offerings WHERE institution_id = ? LIMIT 1').get(instBId)
    ) as { id: string; academic_year_id: string };
    assert.throws(
      () => {
        handle.db
          .prepare(
            `INSERT INTO enrollments (
              id, institution_id, owner_id, enrollment_number, student_id, student_permanent_code,
              academic_year_id, year, offering_id, course_order, course_name, division,
              cycle, orientation, shift, enrollment_type, status, enrollment_date,
              student_dni, student_last_name, student_first_name,
              created_by_uid, created_by_name, updated_by_uid, updated_by_name,
              last_modification_type, created_at, updated_at
            ) VALUES (
              'bad_cross_inst', ?, 'sys', 'INS-BAD', ?, 'ALU-0001',
              ?, 2027, ?, 1, '1.º Grado', 'A',
              'Primer Ciclo', 'Común', 'Mañana', 'Ingresante', 'Confirmada', '2027-02-01',
              '45123456', 'Pérez', 'Lucía',
              'sys', 'sys', 'sys', 'sys', 'Creación', '2027-02-01T00:00:00Z', '2027-02-01T00:00:00Z'
            )`
          )
          .run(instBId, studentId, instBOfferings.academic_year_id, instBOfferings.id);
      },
      /Inconsistencia institucional|FOREIGN KEY/i
    );
  });

  it('4. Hace cumplir aislamiento institucional y permisos por rol (los 4 roles)', async () => {
    // Create 3 role-specific users in Institution A
    const createRoleUser = async (
      username: string,
      role: string,
      institutionId: string,
      password: string
    ) => {
      const res = await apiRequest(serverObj.baseUrl, 'POST', '/api/local/users', {
        cookie: adminCookie,
        body: {
          fullName: `Usuario ${role}`,
          username,
          email: `${username}@escuela.local`,
          role,
          institutionId,
          password,
          mustChangePassword: false,
        },
      });
      assert.equal(res.status, 201, `Falló alta de ${username}: ${JSON.stringify(res.body)}`);
      const login = await apiRequest(serverObj.baseUrl, 'POST', '/api/auth/login', {
        body: { username, password },
      });
      assert.equal(login.status, 200);
      return extractCookiePair(login.setCookie);
    };

    const instAdminACookie = await createRoleUser('admin_inst_a', 'ADMINISTRADOR_INSTITUCIONAL', instAId, 'ClaveInstA1');
    const staffACookie = await createRoleUser('personal_a', 'PERSONAL_ADMINISTRATIVO', instAId, 'ClaveStaffA1');
    const consultaACookie = await createRoleUser('consulta_a', 'CONSULTA', instAId, 'ClaveConsA1');

    // A) ADMINISTRADOR_INSTITUCIONAL (Inst A)
    const instListA = await apiRequest(serverObj.baseUrl, 'GET', '/api/local/institutions', {
      cookie: instAdminACookie,
    });
    assert.equal(instListA.status, 200);
    assert.equal((instListA.body.institutions as Array<Record<string, unknown>>).length, 1);
    assert.equal((instListA.body.institutions as Array<Record<string, unknown>>)[0].id, instAId);

    // Must be denied access to Institution B workspace, students, and audit logs
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'GET', `/api/local/institutions/${instBId}/workspace`, { cookie: instAdminACookie })).status,
      403
    );
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'GET', `/api/local/audit-logs?institutionId=${instBId}`, { cookie: instAdminACookie })).status,
      403
    );
    // Must be denied creating a General Admin user (role escalation blocked)
    assert.equal(
      (
        await apiRequest(serverObj.baseUrl, 'POST', '/api/local/users', {
          cookie: instAdminACookie,
          body: {
            fullName: 'Escalada',
            username: 'fake_super',
            role: 'ADMINISTRADOR_GENERAL',
            password: 'Password123',
          },
        })
      ).status,
      403
    );

    // B) PERSONAL_ADMINISTRATIVO (Inst A)
    // Can edit enrollment in Inst A
    const staffEdit = await apiRequest(serverObj.baseUrl, 'PUT', `/api/local/enrollments/${enrollment2027Id}`, {
      cookie: staffACookie,
      body: { enrollment: { observations: 'Documentación verificada en secretaría' } },
    });
    assert.equal(staffEdit.status, 200);
    // Cannot deactivate (canDeleteEnrollments=false), cannot view audit, cannot manage users, cannot read Inst B
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'POST', `/api/local/enrollments/${enrollment2027Id}/deactivate`, { cookie: staffACookie })).status,
      403
    );
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'GET', '/api/local/audit-logs', { cookie: staffACookie })).status,
      403
    );
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'GET', '/api/local/users', { cookie: staffACookie })).status,
      403
    );
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'GET', `/api/local/institutions/${instBId}/students`, { cookie: staffACookie })).status,
      403
    );

    // C) CONSULTA (Inst A)
    // Can read workspace in Inst A
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'GET', `/api/local/institutions/${instAId}/workspace`, { cookie: consultaACookie })).status,
      200
    );
    // Cannot create or edit enrollments, nor access Inst B
    assert.equal(
      (
        await apiRequest(serverObj.baseUrl, 'POST', `/api/local/institutions/${instAId}/enrollments`, {
          cookie: consultaACookie,
          body: { student: { dni: '49000111', lastName: 'No', firstName: 'Permitido' }, enrollment: { offeringId: offeringMorningId, shift: 'Mañana' } },
        })
      ).status,
      403
    );
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'PUT', `/api/local/enrollments/${enrollment2027Id}`, {
        cookie: consultaACookie,
        body: { enrollment: { observations: 'Intento consulta' } },
      })).status,
      403
    );
    assert.equal(
      (await apiRequest(serverObj.baseUrl, 'GET', `/api/local/institutions/${instBId}/workspace`, { cookie: consultaACookie })).status,
      403
    );
  });

  it('5. Garantiza auditoría inmutable mediante triggers SQLite (bloquea UPDATE y DELETE)', async () => {
    const logsRes = await apiRequest(serverObj.baseUrl, 'GET', `/api/local/audit-logs?institutionId=${instAId}`, {
      cookie: adminCookie,
    });
    assert.equal(logsRes.status, 200);
    const logs = logsRes.body.auditLogs as Array<Record<string, unknown>>;
    assert.ok(logs.length >= 5, 'Debe haber registros de auditoría para las operaciones realizadas');

    const sampleId = String(logs[0].id);

    assert.throws(
      () => {
        handle.db.prepare("UPDATE audit_logs SET summary = 'Alterado' WHERE id = ?").run(sampleId);
      },
      /inmutables/i,
      'El trigger debe impedir UPDATE en audit_logs'
    );

    assert.throws(
      () => {
        handle.db.prepare('DELETE FROM audit_logs WHERE id = ?').run(sampleId);
      },
      /inmutables/i,
      'El trigger debe impedir DELETE en audit_logs'
    );

    // Also verify immutable creator trigger on enrollments
    assert.throws(
      () => {
        handle.db.prepare("UPDATE enrollments SET created_by_uid = 'otro_uid' WHERE id = ?").run(enrollment2027Id);
      },
      /inmutables/i,
      'El trigger debe impedir alterar created_by_uid en enrollments'
    );
  });

  it('6. Persiste todos los datos y sesiones activas después de cerrar y reiniciar el servidor', async () => {
    // Simulate full server shutdown & database close
    await serverObj.close();
    handle.close();

    // Cold reopen from the same SQLite file on disk
    handle = openLocalDatabase(dbPath);
    serverObj = await startTestServer(handle);

    // Existing admin session cookie must still be valid after restart
    const meAfterRestart = await apiRequest(serverObj.baseUrl, 'GET', '/api/auth/me', { cookie: adminCookie });
    assert.equal(meAfterRestart.status, 200);
    assert.equal((meAfterRestart.body.user as Record<string, unknown>).username, 'admin_general');

    // Verify institutions, student extended info (mother/father), multi-year enrollments, and audit logs survived restart
    const wsAfterRestart = await apiRequest(serverObj.baseUrl, 'GET', `/api/local/institutions/${instAId}/workspace`, {
      cookie: adminCookie,
    });
    assert.equal(wsAfterRestart.status, 200);

    const students = wsAfterRestart.body.students as Array<Record<string, unknown>>;
    const enrollments = wsAfterRestart.body.enrollments as Array<Record<string, unknown>>;
    const auditLogs = wsAfterRestart.body.auditLogs as Array<Record<string, unknown>>;

    assert.equal(students.length, 1);
    const ext = students[0].extendedInfo as Record<string, Record<string, string>>;
    assert.equal(ext.mother.fullName, 'María González');
    assert.equal(ext.father.fullName, 'Carlos Pérez');
    assert.equal(enrollments.length, 2);
    assert.ok(auditLogs.length >= 5);

    const integrityRow = handle.db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    assert.equal(integrityRow.integrity_check, 'ok');
  });
});

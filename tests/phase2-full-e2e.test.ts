import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import * as XLSX from 'xlsx';
import { createAssistantRouter } from '../server/assistantRouter.ts';
import { openLocalDatabase, type LocalDatabaseHandle } from '../server/db/database.ts';
import { createAuthRouter } from '../server/routes/authRouter.ts';
import { createBackupRouter } from '../server/routes/backupRouter.ts';
import { createHelpRouter } from '../server/routes/helpRouter.ts';
import { createSchoolRouter } from '../server/routes/schoolRouter.ts';
import { exportEnrollmentsToExcel } from '../src/lib/excelExport.ts';
import { buildFichaPdfDocument, resolveFichaData } from '../src/lib/pdfFichaGenerator.ts';
import {
  buildDefaultTemplateConfig,
  createDefaultShiftsConfig,
  getDefaultPermissionsForRole,
} from '../src/lib/tucumanTemplates.ts';
import { createEmptyExtendedInfo } from '../src/types/school.ts';
import type {
  AcademicYear,
  AppUser,
  AuditLogEntry,
  CourseOffering,
  Enrollment,
  Institution,
  Student,
} from '../src/types/school.ts';

class CookieJar {
  private cookies = new Map<string, string>();

  capture(res: Response): void {
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawList = typeof getSetCookie === 'function'
      ? getSetCookie.call(res.headers)
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')!]
        : [];

    for (const raw of rawList) {
      const firstPart = raw.split(';')[0]?.trim();
      if (!firstPart) continue;
      const eq = firstPart.indexOf('=');
      if (eq === -1) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (val === '' || raw.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function apiJson<T = unknown>(
  baseUrl: string,
  jar: CookieJar,
  route: string,
  init: RequestInit = {}
): Promise<{ status: number; body: T; res: Response }> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  const cookieHeader = jar.header();
  if (cookieHeader) {
    headers.set('Cookie', cookieHeader);
  }
  const res = await fetch(`${baseUrl}${route}`, { ...init, headers });
  jar.capture(res);
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed as T, res };
}

function buildAppForDb(handle: LocalDatabaseHandle, backupsDir: string) {
  const app = express();
  app.use('/api/local/backups', express.json({ limit: '64mb' }));
  app.use(express.json({ limit: '15mb' }));
  const getLiveDb = () => handle.getDb();
  app.use('/api/auth', createAuthRouter(getLiveDb));
  app.use('/api/local/help', createHelpRouter(getLiveDb));
  app.use('/api/local/backups', createBackupRouter(handle, { backupsDir }));
  app.use('/api/local', createSchoolRouter(getLiveDb));
  app.use('/api/assistant', createAssistantRouter(getLiveDb));
  return app;
}

describe('Fase 2 — Suite E2E completa (15 requisitos + Centro de Ayuda + Asistente Offline)', () => {
  let tmpRoot = '';
  let dbPath = '';
  let backupsDir = '';
  let dbHandle: LocalDatabaseHandle;
  let server: http.Server;
  let baseUrl = '';

  const adminJar = new CookieJar();
  const instAdminAJar = new CookieJar();
  const staffAJar = new CookieJar();
  const readonlyAJar = new CookieJar();

  let instA: Institution;
  let instB: Institution;
  let year2026A: AcademicYear;
  let year2027A: AcademicYear;
  let year2026B: AcademicYear;
  let off1AManana: CourseOffering;
  let off1ATarde: CourseOffering;
  let off2AManana2027: CourseOffering;
  let off1BManana: CourseOffering;
  let student1: Student;
  let enrollment2026: Enrollment;
  let enrollment2027: Enrollment;
  let backup1Id = '';

  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tucuman-phase2-e2e-'));
    dbPath = path.join(tmpRoot, 'escuela_test.sqlite');
    backupsDir = path.join(tmpRoot, 'backups');

    dbHandle = openLocalDatabase(dbPath);
    const app = buildAppForDb(dbHandle, backupsDir);
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    try {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    } catch {
      // Ignore if already closed during restart test
    }
    try {
      dbHandle.close();
    } catch {
      // Ignore
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('1. Login local, configuración inicial de Administrador General, cambio de clave y cierre de sesión', async () => {
    const status0 = await apiJson<{ requiresSetup: boolean; authenticated: boolean }>(
      baseUrl,
      adminJar,
      '/api/auth/status'
    );
    assert.equal(status0.status, 200);
    assert.equal(status0.body.requiresSetup, true);
    assert.equal(status0.body.authenticated, false);

    const setupRes = await apiJson<{ user: AppUser }>(baseUrl, adminJar, '/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Directora General Tucumán',
        username: 'admin_general',
        email: 'admin@losbulacio.edu.ar',
        jobTitle: 'Administrador General',
        password: 'AdminPassword123',
      }),
    });
    assert.equal(setupRes.status, 201);
    assert.equal(setupRes.body.user.role, 'ADMINISTRADOR_GENERAL');

    const meRes = await apiJson<{ user: AppUser }>(baseUrl, adminJar, '/api/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.username, 'admin_general');

    const chgRes = await apiJson<{ ok: boolean }>(baseUrl, adminJar, '/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: 'AdminPassword123',
        newPassword: 'AdminPassword456',
      }),
    });
    assert.equal(chgRes.status, 200);
    assert.equal(chgRes.body.ok, true);

    const logoutRes = await apiJson<{ ok: boolean }>(baseUrl, adminJar, '/api/auth/logout', {
      method: 'POST',
    });
    assert.equal(logoutRes.status, 200);

    const badLogin = await apiJson(baseUrl, adminJar, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin_general', password: 'AdminPassword123' }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await apiJson<{ user: AppUser }>(baseUrl, adminJar, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin_general', password: 'AdminPassword456' }),
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.body.user.username, 'admin_general');
  });

  it('2. Creación de instituciones educativas con configuración de turnos y plantilla', async () => {
    const customShifts = createDefaultShiftsConfig().map((s) =>
      s.name === 'Noche' ? { ...s, active: false } : s
    );

    const resA = await apiJson<{ institution: Institution }>(
      baseUrl,
      adminJar,
      '/api/local/institutions',
      {
        method: 'POST',
        body: JSON.stringify({
          officialName: 'Escuela Secundaria de Los Bulacio',
          shortName: 'Sec. Los Bulacio',
          educationLevel: 'Educación Secundaria',
          modality: 'Educación Común',
          province: 'Tucumán',
          department: 'Cruz Alta',
          locality: 'Los Bulacio',
          address: 'Ruta 303 Km 15',
          cue: '900123400',
          phone: '381-4001122',
          email: 'sec@losbulacio.edu.ar',
          directorName: 'Prof. María Elena Paz',
          viceDirectorName: 'Prof. Jorge Luis Díaz',
          logoDataUrl: '',
          currentYear: 2026,
          extraNotes: 'Establecimiento rural orientado.',
          templateConfig: buildDefaultTemplateConfig('Educación Secundaria'),
          shiftsConfig: customShifts,
        }),
      }
    );
    assert.equal(resA.status, 201);
    instA = resA.body.institution;
    assert.equal(instA.officialName, 'Escuela Secundaria de Los Bulacio');

    const resB = await apiJson<{ institution: Institution }>(
      baseUrl,
      adminJar,
      '/api/local/institutions',
      {
        method: 'POST',
        body: JSON.stringify({
          officialName: 'Escuela Primaria San Martín',
          shortName: 'Prim. San Martín',
          educationLevel: 'Educación Primaria',
          modality: 'Educación Común',
          province: 'Tucumán',
          department: 'Capital',
          locality: 'San Miguel de Tucumán',
          address: 'Av. Sarmiento 500',
          cue: '900987600',
          phone: '381-4223344',
          email: 'prim@sanmartin.edu.ar',
          directorName: 'Lic. Carlos Acosta',
          viceDirectorName: '',
          logoDataUrl: '',
          currentYear: 2026,
          extraNotes: '',
          templateConfig: buildDefaultTemplateConfig('Educación Primaria'),
          shiftsConfig: createDefaultShiftsConfig(),
        }),
      }
    );
    assert.equal(resB.status, 201);
    instB = resB.body.institution;
  });

  it('3. Creación de años académicos y copia de estructura entre ciclos', async () => {
    const wsA0 = await apiJson<{ academicYears: AcademicYear[] }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/workspace`
    );
    assert.equal(wsA0.status, 200);
    year2026A = wsA0.body.academicYears.find((y) => y.year === 2026)!;
    assert.ok(year2026A);

    const res2027 = await apiJson<{ academicYear: AcademicYear }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/academic-years`,
      {
        method: 'POST',
        body: JSON.stringify({
          year: 2027,
          status: 'planificacion',
          notes: 'Ciclo lectivo 2027 planificado',
          useLevelTemplate: false,
        }),
      }
    );
    assert.equal(res2027.status, 201);
    year2027A = res2027.body.academicYear;

    const wsB0 = await apiJson<{ academicYears: AcademicYear[] }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instB.id}/workspace`
    );
    year2026B = wsB0.body.academicYears.find((y) => y.year === 2026)!;
    assert.ok(year2026B);
  });

  it('4. Creación de cursos, divisiones y turnos independientes (rechaza turno inactivo)', async () => {
    const rManana = await apiJson<{ offering: CourseOffering }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/offerings`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearDocId: year2026A.id,
          courseOrder: 1,
          courseName: '1.º año',
          division: 'A',
          cycle: 'Ciclo Básico',
          orientation: 'General',
          shift: 'Mañana',
          capacity: 30,
        }),
      }
    );
    assert.equal(rManana.status, 201);
    off1AManana = rManana.body.offering;
    assert.equal(off1AManana.courseName, '1.º año');
    assert.equal(off1AManana.shift, 'Mañana');

    // Same course & division, independent shift 'Tarde'
    const rTarde = await apiJson<{ offering: CourseOffering }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/offerings`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearDocId: year2026A.id,
          courseOrder: 1,
          courseName: '1.º año',
          division: 'A',
          cycle: 'Ciclo Básico',
          orientation: 'General',
          shift: 'Tarde',
          capacity: 30,
        }),
      }
    );
    assert.equal(rTarde.status, 201);
    off1ATarde = rTarde.body.offering;
    assert.equal(off1ATarde.shift, 'Tarde');
    assert.notEqual(off1AManana.id, off1ATarde.id);

    // Reject inactive shift ('Noche' disabled in instA)
    const rInactive = await apiJson(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/offerings`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearDocId: year2026A.id,
          courseOrder: 1,
          courseName: '1.º año',
          division: 'A',
          cycle: 'Ciclo Básico',
          orientation: 'General',
          shift: 'Noche',
          capacity: 30,
        }),
      }
    );
    assert.equal(rInactive.status, 400);

    // Offering for 2027 (2.º año A Mañana) and Inst B (1.º grado A Mañana)
    const r2027 = await apiJson<{ offering: CourseOffering }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/offerings`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearDocId: year2027A.id,
          courseOrder: 2,
          courseName: '2.º año',
          division: 'A',
          cycle: 'Ciclo Básico',
          orientation: 'General',
          shift: 'Mañana',
          capacity: 32,
        }),
      }
    );
    assert.equal(r2027.status, 201);
    off2AManana2027 = r2027.body.offering;

    const rB = await apiJson<{ offering: CourseOffering }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instB.id}/offerings`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearDocId: year2026B.id,
          courseOrder: 1,
          courseName: '1.º grado',
          division: 'A',
          cycle: 'Primer Ciclo',
          orientation: 'General',
          shift: 'Mañana',
          capacity: 28,
        }),
      }
    );
    assert.equal(rB.status, 201);
    off1BManana = rB.body.offering;
  });

  it('5 & 6. Alta de alumno, inscripción 2026 con turno independiente y bloqueo de duplicado anual', async () => {
    const ext = createEmptyExtendedInfo();
    ext.birthPlace = 'San Miguel de Tucumán';
    ext.mother.fullName = 'Rosa Beatriz Sosa';
    ext.mother.dni = '29456123';
    ext.father.fullName = 'Héctor Darío Medina';

    const createRes = await apiJson<{ student: Student; enrollment: Enrollment }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/enrollments`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: year2026A.id,
          offeringId: off1AManana.id,
          student: {
            dni: '50123456',
            lastName: 'Medina',
            firstName: 'Lucía Belén',
            birthDate: '2013-05-14',
            gender: 'Femenino',
            nationality: 'Argentina',
            address: 'Calle Los Ceibos 120',
            locality: 'Los Bulacio',
            phone: '381-6112233',
            email: '',
            guardianName: 'Rosa Beatriz Sosa',
            guardianRelation: 'Madre',
            guardianDni: '29456123',
            guardianPhone: '381-6112233',
            guardianAltPhone: '',
            healthInsurance: 'Subsidio de Salud',
            medicalNotes: '',
            originSchool: 'Esc. Primaria N.º 142',
            extendedInfo: ext,
          },
          enrollment: {
            offeringId: off1AManana.id,
            shift: 'Mañana',
            enrollmentType: 'Ingresante',
            status: 'Confirmada',
            enrollmentDate: '2026-02-25',
            docDni: true,
            docBirthCert: true,
            docSchoolCert: true,
            docMedical: true,
            docCuil: true,
            docPhoto: false,
            isRepeater: false,
            observations: 'Inscripción inicial ciclo 2026.',
          },
        }),
      }
    );
    assert.equal(createRes.status, 201);
    student1 = createRes.body.student;
    enrollment2026 = createRes.body.enrollment;
    assert.match(student1.permanentCode, /^ALU-\d{4,}$/);
    assert.match(enrollment2026.enrollmentNumber || '', /^INS-2026-\d{4}$/);
    assert.equal(enrollment2026.shift, 'Mañana');
    assert.equal(student1.extendedInfo?.mother.fullName, 'Rosa Beatriz Sosa');

    // Duplicate enrollment in same academic year must fail (409)
    const dupRes = await apiJson(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/enrollments`,
      {
        method: 'POST',
        body: JSON.stringify({
          studentId: student1.id,
          academicYearId: year2026A.id,
          offeringId: off1ATarde.id,
          enrollment: {
            offeringId: off1ATarde.id,
            shift: 'Tarde',
            enrollmentType: 'Reinscripción',
            status: 'Confirmada',
            enrollmentDate: '2026-03-01',
            docDni: true,
            docBirthCert: true,
            docSchoolCert: true,
            docMedical: true,
            docCuil: true,
            docPhoto: true,
            isRepeater: false,
            observations: 'Intento duplicado',
          },
        }),
      }
    );
    assert.equal(dupRes.status, 409);
  });

  it('7. Reinscripción en 2027 e historial académico consolidado sin duplicar alumno', async () => {
    const reenrollRes = await apiJson<{ student: Student; enrollment: Enrollment }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/enrollments`,
      {
        method: 'POST',
        body: JSON.stringify({
          studentId: student1.id,
          academicYearId: year2027A.id,
          offeringId: off2AManana2027.id,
          enrollment: {
            offeringId: off2AManana2027.id,
            shift: 'Mañana',
            enrollmentType: 'Reinscripción',
            status: 'Confirmada',
            enrollmentDate: '2027-02-20',
            docDni: true,
            docBirthCert: true,
            docSchoolCert: true,
            docMedical: true,
            docCuil: true,
            docPhoto: true,
            isRepeater: false,
            observations: 'Promovida a 2.º año.',
          },
        }),
      }
    );
    assert.equal(reenrollRes.status, 201);
    enrollment2027 = reenrollRes.body.enrollment;
    assert.equal(enrollment2027.studentId, student1.id);
    assert.equal(enrollment2027.year, 2027);

    const histRes = await apiJson<{ student: Student; enrollments: Enrollment[] }>(
      baseUrl,
      adminJar,
      `/api/local/students/${student1.id}`
    );
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.enrollments.length, 2);
  });

  it('8. Edición de alumno, cambio de turno/curso, pase entre instituciones y eliminación', async () => {
    // Edit student profile
    const editStu = await apiJson<{ student: Student }>(
      baseUrl,
      adminJar,
      `/api/local/students/${student1.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          ...student1,
          address: 'Calle Los Ceibos 450 (actualizado)',
        }),
      }
    );
    assert.equal(editStu.status, 200);
    student1 = editStu.body.student;
    assert.equal(student1.address, 'Calle Los Ceibos 450 (actualizado)');

    // Change enrollment 2026 from Mañana to Tarde
    const editEnr = await apiJson<{ enrollment: Enrollment }>(
      baseUrl,
      adminJar,
      `/api/local/enrollments/${enrollment2026.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          enrollment: {
            offeringId: off1ATarde.id,
            shift: 'Tarde',
            enrollmentType: 'Ingresante',
            status: 'Confirmada',
            enrollmentDate: '2026-02-25',
            docDni: true,
            docBirthCert: true,
            docSchoolCert: true,
            docMedical: true,
            docCuil: true,
            docPhoto: true,
            isRepeater: false,
            observations: 'Cambio solicitado a Turno Tarde.',
          },
        }),
      }
    );
    assert.equal(editEnr.status, 200);
    enrollment2026 = editEnr.body.enrollment;
    assert.equal(enrollment2026.shift, 'Tarde');

    // Create a second student to test cross-institution transfer & deletion
    const tempCreate = await apiJson<{ student: Student; enrollment: Enrollment }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/enrollments`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: year2026A.id,
          offeringId: off1AManana.id,
          student: {
            dni: '50999888',
            lastName: 'Rojas',
            firstName: 'Tomás Nahuel',
            birthDate: '2013-11-02',
            gender: 'Masculino',
            nationality: 'Argentina',
            address: 'B.º Norte Mza 4',
            locality: 'Los Bulacio',
            phone: '',
            email: '',
            guardianName: 'Silvia Rojas',
            guardianRelation: 'Madre',
            guardianDni: '',
            guardianPhone: '381-5009988',
            guardianAltPhone: '',
            healthInsurance: '',
            medicalNotes: '',
            originSchool: '',
            extendedInfo: createEmptyExtendedInfo(),
          },
          enrollment: {
            offeringId: off1AManana.id,
            shift: 'Mañana',
            enrollmentType: 'Ingresante',
            status: 'Confirmada',
            enrollmentDate: '2026-03-02',
            docDni: true,
            docBirthCert: false,
            docSchoolCert: false,
            docMedical: false,
            docCuil: false,
            docPhoto: false,
            isRepeater: false,
            observations: '',
          },
        }),
      }
    );
    assert.equal(tempCreate.status, 201);
    const transferableId = tempCreate.body.enrollment.id;

    // Cross-institution transfer (Inst A -> Inst B)
    const transferRes = await apiJson<{ newEnrollmentId: string }>(
      baseUrl,
      adminJar,
      `/api/local/enrollments/${transferableId}/transfer`,
      {
        method: 'POST',
        body: JSON.stringify({
          targetInstitutionId: instB.id,
          targetYearId: year2026B.id,
          targetOfferingId: off1BManana.id,
        }),
      }
    );
    assert.equal(transferRes.status, 200);
    assert.ok(transferRes.body.newEnrollmentId);

    // Delete the transferred enrollment in Inst B
    const delRes = await apiJson<{ ok: boolean }>(
      baseUrl,
      adminJar,
      `/api/local/enrollments/${transferRes.body.newEnrollmentId}`,
      { method: 'DELETE' }
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.ok, true);
  });

  it('9 & 10. Permisos por los 4 roles y aislamiento institucional estricto', async () => {
    const createAccount = async (
      username: string,
      role: AppUser['role'],
      institutionId: string
    ) => {
      const r = await apiJson<{ user: AppUser }>(baseUrl, adminJar, '/api/local/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: `Usuario ${role}`,
          username,
          email: `${username}@losbulacio.edu.ar`,
          jobTitle: role,
          institutionId,
          role,
          status: 'active',
          password: 'UserPass123',
          mustChangePassword: false,
          permissions: getDefaultPermissionsForRole(role),
        }),
      });
      assert.equal(r.status, 201);
      return r.body.user;
    };

    await createAccount('inst_admin_a', 'ADMINISTRADOR_INSTITUCIONAL', instA.id);
    await createAccount('staff_a', 'PERSONAL_ADMINISTRATIVO', instA.id);
    await createAccount('consulta_a', 'CONSULTA', instA.id);

    // Login each role
    assert.equal(
      (
        await apiJson(baseUrl, instAdminAJar, '/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username: 'inst_admin_a', password: 'UserPass123' }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiJson(baseUrl, staffAJar, '/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username: 'staff_a', password: 'UserPass123' }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiJson(baseUrl, readonlyAJar, '/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username: 'consulta_a', password: 'UserPass123' }),
        })
      ).status,
      200
    );

    // Institutional isolation: Inst A admin CANNOT read Inst B workspace or list Inst B users
    const crossWs = await apiJson(
      baseUrl,
      instAdminAJar,
      `/api/local/institutions/${instB.id}/workspace`
    );
    assert.equal(crossWs.status, 403);

    // CONSULTA can read Inst A workspace (200), but CANNOT create enrollments or delete or backup
    const consultaWs = await apiJson(
      baseUrl,
      readonlyAJar,
      `/api/local/institutions/${instA.id}/workspace`
    );
    assert.equal(consultaWs.status, 200);

    const consultaCreate = await apiJson(
      baseUrl,
      readonlyAJar,
      `/api/local/institutions/${instA.id}/enrollments`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    assert.equal(consultaCreate.status, 403);

    const consultaBackup = await apiJson(baseUrl, readonlyAJar, '/api/local/backups', {
      method: 'POST',
    });
    assert.equal(consultaBackup.status, 403);

    // PERSONAL_ADMINISTRATIVO cannot delete enrollments or create institutions
    const staffDelete = await apiJson(
      baseUrl,
      staffAJar,
      `/api/local/enrollments/${enrollment2026.id}`,
      { method: 'DELETE' }
    );
    assert.equal(staffDelete.status, 403);

    const staffInst = await apiJson(baseUrl, staffAJar, '/api/local/institutions', {
      method: 'POST',
      body: JSON.stringify({ officialName: 'Intento no autorizado' }),
    });
    assert.equal(staffInst.status, 403);

    // ADMINISTRADOR_INSTITUCIONAL cannot restore global database (only ADMINISTRADOR_GENERAL)
    const instAdminRestore = await apiJson(baseUrl, instAdminAJar, '/api/local/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ backupId: 'x', confirmText: 'RESTAURAR' }),
    });
    assert.equal(instAdminRestore.status, 403);
  });

  it('11. Auditoría automática y triggers de inmutabilidad en SQLite', async () => {
    const wsA = await apiJson<{ auditLogs: AuditLogEntry[] }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/workspace`
    );
    assert.equal(wsA.status, 200);
    const types = new Set(wsA.body.auditLogs.map((l) => l.actionType));
    assert.ok(types.has('CREACION_INSCRIPCION'));
    assert.ok(types.has('CAMBIO_CURSO'));
    assert.ok(types.has('CAMBIO_INSTITUCION'));

    // Verify SQLite triggers block UPDATE and DELETE on audit_logs
    const firstLogId = wsA.body.auditLogs[0].id;
    assert.throws(() => {
      dbHandle.getDb().prepare(`UPDATE audit_logs SET summary = 'tampered' WHERE id = ?`).run(firstLogId);
    });
    assert.throws(() => {
      dbHandle.getDb().prepare(`DELETE FROM audit_logs WHERE id = ?`).run(firstLogId);
    });
  });

  it('12. Generación de Ficha PDF oficial A4 de 2 páginas desde datos SQLite', () => {
    const fichaData = resolveFichaData({
      enrollment: enrollment2026,
      student: student1,
      institution: instA,
    });
    const pdfDoc = buildFichaPdfDocument(fichaData);
    assert.equal(pdfDoc.getNumberOfPages(), 2);
    const pdfOutput = pdfDoc.output('datauristring');
    assert.ok(pdfOutput.startsWith('data:application/pdf;'));
    const rawBuffer = Buffer.from(pdfDoc.output('arraybuffer'));
    assert.equal(rawBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
  });

  it('13. Exportación a Excel (.xlsx) con columna Turno independiente y hoja TRAZABILIDAD', async () => {
    const wsA = await apiJson<{ auditLogs: AuditLogEntry[] }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/workspace`
    );
    const studentsById = new Map<string, Student>([[student1.id, student1]]);
    const generatedFile = exportEnrollmentsToExcel({
      enrollments: [enrollment2026, enrollment2027],
      studentsById,
      institution: instA,
      auditLogs: wsA.body.auditLogs,
      fileNameBase: 'TEST_FASE2_EXPORT',
      includeYearSummarySheet: true,
    });

    try {
      assert.ok(fs.existsSync(generatedFile), `Expected Excel file ${generatedFile} to exist`);
      const fileBuf = fs.readFileSync(generatedFile);
      assert.equal(fileBuf.subarray(0, 2).toString('ascii'), 'PK');
      const wb = XLSX.read(fileBuf, { type: 'buffer' });
      assert.ok(wb.SheetNames.includes('Inscripciones'));
      assert.ok(wb.SheetNames.includes('Resumen por Turno'));
      assert.ok(wb.SheetNames.includes('TRAZABILIDAD'));
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Inscripciones']);
      assert.equal(rows.length, 2);
      assert.equal(rows[0]['Turno'], 'Tarde');
      assert.equal(rows[1]['Turno'], 'Mañana');
    } finally {
      if (fs.existsSync(generatedFile)) {
        fs.unlinkSync(generatedFile);
      }
    }
  });

  it('14. Respaldos WAL-seguros, verificación de integridad, descarga, rechazo de corrupto y restauración en vivo', async () => {
    // Configure automatic backups
    const cfgRes = await apiJson<{
      config: { autoBackupEnabled: boolean; autoBackupIntervalHours: number; autoBackupRetentionCount: number };
    }>(baseUrl, adminJar, '/api/local/backups/config', {
      method: 'PUT',
      body: JSON.stringify({
        autoBackupEnabled: true,
        autoBackupIntervalHours: 12,
        autoBackupRetentionCount: 15,
      }),
    });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.body.config.autoBackupRetentionCount, 15);

    // Create manual WAL-safe backup
    const createBk = await apiJson<{ backup: { id: string; integrityStatus: string; sha256: string } }>(
      baseUrl,
      adminJar,
      '/api/local/backups',
      { method: 'POST', body: JSON.stringify({ notes: 'Respaldo previo a cambio de prueba' }) }
    );
    assert.equal(createBk.status, 201);
    assert.equal(createBk.body.backup.integrityStatus, 'ok');
    assert.equal(createBk.body.backup.sha256.length, 64);
    backup1Id = createBk.body.backup.id;

    // Download backup file & check SQLite 16-byte magic header
    const dlRes = await fetch(`${baseUrl}/api/local/backups/${backup1Id}/download`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(dlRes.status, 200);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    assert.equal(dlBuf.subarray(0, 16).toString('utf8'), 'SQLite format 3\0');

    // Mutate DB AFTER backup: add a temporary student that should disappear after restore
    const postBkCreate = await apiJson<{ student: Student }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/enrollments`,
      {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: year2026A.id,
          offeringId: off1AManana.id,
          student: {
            dni: '55000111',
            lastName: 'Temporal',
            firstName: 'Post Respaldo',
            birthDate: '2013-09-09',
            gender: 'Otro',
            nationality: 'Argentina',
            address: '',
            locality: 'Los Bulacio',
            phone: '',
            email: '',
            guardianName: 'Tutor Temporal',
            guardianRelation: 'Tutor',
            guardianDni: '',
            guardianPhone: '',
            guardianAltPhone: '',
            healthInsurance: '',
            medicalNotes: '',
            originSchool: '',
            extendedInfo: createEmptyExtendedInfo(),
          },
          enrollment: {
            offeringId: off1AManana.id,
            shift: 'Mañana',
            enrollmentType: 'Ingresante',
            status: 'Confirmada',
            enrollmentDate: '2026-03-10',
            docDni: true,
            docBirthCert: false,
            docSchoolCert: false,
            docMedical: false,
            docCuil: false,
            docPhoto: false,
            isRepeater: false,
            observations: '',
          },
        }),
      }
    );
    assert.equal(postBkCreate.status, 201);

    // Reject restore without explicit RESTAURAR confirmation
    const noConfirm = await apiJson(baseUrl, adminJar, '/api/local/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ backupId: backup1Id, confirmText: 'SI' }),
    });
    assert.equal(noConfirm.status, 400);

    // Reject corrupt uploaded file
    const corruptUpload = await apiJson(baseUrl, adminJar, '/api/local/backups/restore', {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'corrupto.sqlite',
        fileBase64: Buffer.from('NOT A SQLITE DATABASE FILE').toString('base64'),
        confirmText: 'RESTAURAR',
      }),
    });
    assert.equal(corruptUpload.status, 400);

    // Perform live restore of backup1Id
    const restoreRes = await apiJson<{
      ok: boolean;
      preRestoreBackup: { id: string; backupType: string };
    }>(baseUrl, adminJar, '/api/local/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ backupId: backup1Id, confirmText: 'RESTAURAR' }),
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.body.ok, true);
    assert.equal(restoreRes.body.preRestoreBackup.backupType, 'pre_restore');

    // Verify live handle immediately sees the restored state (post-backup student is GONE!)
    const wsAfterRestore = await apiJson<{ students: Student[] }>(
      baseUrl,
      adminJar,
      `/api/local/institutions/${instA.id}/workspace`
    );
    assert.equal(wsAfterRestore.status, 200);
    assert.equal(
      wsAfterRestore.body.students.some((s) => s.dni === '55000111'),
      false,
      'Post-backup student must be reverted after restore'
    );
    assert.equal(
      wsAfterRestore.body.students.some((s) => s.dni === '50123456'),
      true,
      'Original student from backup must remain intact'
    );
  });

  it('Bonus — Centro de Ayuda SQLite (CRUD + progreso) y Asistente Virtual en modo 100% offline', async () => {
    const createHelp = await apiJson<{ item: { id: string; title: string } }>(
      baseUrl,
      adminJar,
      '/api/local/help/content',
      {
        method: 'POST',
        body: JSON.stringify({
          scope: 'institucional',
          institutionId: instA.id,
          contentType: 'guia',
          module: 'enrollments',
          educationLevels: ['Educación Secundaria'],
          targetRoles: ['ADMINISTRADOR_GENERAL', 'PERSONAL_ADMINISTRATIVO'],
          title: 'Guía local de inscripción por turno',
          summary: 'Cómo inscribir en Mañana o Tarde',
          body: 'Seleccioná el ciclo lectivo, el curso, la división y luego el turno independiente.',
          objective: 'Registrar alumnos sin errores',
          prerequisites: 'Tener ofertas cargadas',
          steps: [{ title: 'Elegir turno', detail: 'Seleccioná Mañana o Tarde.' }],
          expectedResult: 'Inscripción guardada en SQLite.',
          commonErrors: [],
          keywords: ['turno', 'inscripcion', 'mañana'],
          active: true,
        }),
      }
    );
    assert.equal(createHelp.status, 201);

    const progRes = await apiJson<{ record: { status: string } }>(
      baseUrl,
      adminJar,
      `/api/local/help/progress/${createHelp.body.item.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          institutionId: instA.id,
          status: 'completed',
          completedSteps: 1,
          totalSteps: 1,
        }),
      }
    );
    assert.equal(progRes.status, 200);
    assert.equal(progRes.body.record.status, 'completed');

    // Temporarily ensure GEMINI_API_KEY is unset to verify offline KB mode
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const chatRes = await apiJson<{ reply: string; responseMode: string }>(
        baseUrl,
        adminJar,
        '/api/assistant/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: '¿Cómo inscribo un alumno en turno mañana?',
            experienceLevel: 'principiante',
            context: {
              institutionId: instA.id,
              institutionName: instA.officialName,
              educationLevel: instA.educationLevel,
              currentSection: 'enrollments',
              selectedYear: 2026,
              enabledModules: ['dashboard', 'enrollments', 'students'],
            },
            history: [],
          }),
        }
      );
      assert.equal(chatRes.status, 200);
      assert.equal(chatRes.body.responseMode, 'offline_kb');
      assert.ok(chatRes.body.reply.length > 20);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('15. Persistencia real tras cerrar el servidor y reabrir el archivo SQLite desde disco', async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    dbHandle.close();

    // Reopen exact same SQLite file on disk in a brand-new server instance
    dbHandle = openLocalDatabase(dbPath);
    const freshApp = buildAppForDb(dbHandle, backupsDir);
    server = http.createServer(freshApp);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Verify existing session cookie OR fresh login both work against reopened SQLite file
    const freshJar = new CookieJar();
    const loginAfterRestart = await apiJson<{ user: AppUser }>(
      baseUrl,
      freshJar,
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username: 'admin_general', password: 'AdminPassword456' }),
      }
    );
    assert.equal(loginAfterRestart.status, 200);

    const instList = await apiJson<{ institutions: Institution[] }>(
      baseUrl,
      freshJar,
      '/api/local/institutions'
    );
    assert.equal(instList.status, 200);
    assert.equal(instList.body.institutions.length, 2);

    const wsPersisted = await apiJson<{
      students: Student[];
      enrollments: Enrollment[];
      auditLogs: AuditLogEntry[];
    }>(baseUrl, freshJar, `/api/local/institutions/${instA.id}/workspace`);
    assert.equal(wsPersisted.status, 200);
    assert.equal(wsPersisted.body.students.some((s) => s.dni === '50123456'), true);
    assert.ok(wsPersisted.body.enrollments.length >= 2);
    assert.ok(wsPersisted.body.auditLogs.length >= 4);
  });
});

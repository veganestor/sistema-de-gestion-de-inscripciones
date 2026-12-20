import { apiFetch } from '../lib/apiClient';
import {
  formatShiftLabel,
  getActiveInstitutionShifts,
  type OfferingTemplateItem,
} from '../lib/tucumanTemplates';
import {
  createEmptyExtendedInfo,
  createEmptyParentInfo,
  FIELD_LIMITS,
  type AcademicYear,
  type AccountStatus,
  type AppUser,
  type AuditActionType,
  type AuditLogEntry,
  type CourseOffering,
  type EducationLevel,
  type Enrollment,
  type EnrollmentFormInput,
  type EnrollmentStatus,
  type EnrollmentType,
  type Institution,
  type InstitutionShiftOption,
  type InstitutionTemplateConfig,
  type ParentInfo,
  type SchoolShift,
  type Student,
  type StudentExtendedInfo,
  type StudentFormInput,
  type UserPermissions,
  type UserRole,
  type YearStatus,
  type YesNoUnknown,
} from '../types/school';

// ============================================================================
// PURE SANITIZATION & FORMATTING HELPERS
// ============================================================================

function clampString(value: string | undefined | null, maxLen: number): string {
  if (!value) return '';
  return String(value).trim().slice(0, maxLen);
}

function sanitizeYesNo(value: string | undefined | null): YesNoUnknown {
  if (value === 'si' || value === 'no') return value;
  return '';
}

function sanitizeDni(raw: string | undefined | null): string {
  const cleaned = (raw ?? '').replace(/[^0-9A-Za-z.-]/g, '').trim();
  return clampString(cleaned, FIELD_LIMITS.dni);
}

function sanitizeParentInfo(input?: Partial<ParentInfo> | null): ParentInfo {
  const base = createEmptyParentInfo();
  if (!input) return base;
  return {
    fullName: clampString(input.fullName, FIELD_LIMITS.name),
    dni: sanitizeDni(input.dni),
    birthDate: clampString(input.birthDate, FIELD_LIMITS.date),
    phone: clampString(input.phone, FIELD_LIMITS.phone),
    address: clampString(input.address, FIELD_LIMITS.address),
    education: clampString(input.education, FIELD_LIMITS.education),
    occupation: clampString(input.occupation, FIELD_LIMITS.occupation),
    employmentStatus: clampString(input.employmentStatus, FIELD_LIMITS.employmentStatus),
    socialPlan: sanitizeYesNo(input.socialPlan),
    socialPlanDetail: clampString(input.socialPlanDetail, FIELD_LIMITS.socialPlanDetail),
    auh: sanitizeYesNo(input.auh),
  };
}

function sanitizeExtendedInfo(input?: Partial<StudentExtendedInfo> | null): StudentExtendedInfo {
  const base = createEmptyExtendedInfo();
  if (!input) return base;
  const cleanCustom: Record<string, string> = {};
  if (input.customValues && typeof input.customValues === 'object') {
    for (const [k, v] of Object.entries(input.customValues)) {
      const cleanKey = clampString(k, 40).replace(/[^a-zA-Z0-9_-]/g, '');
      if (cleanKey) {
        cleanCustom[cleanKey] = clampString(String(v ?? ''), FIELD_LIMITS.customFieldValue);
      }
    }
  }
  return {
    birthPlace: clampString(input.birthPlace, FIELD_LIMITS.birthPlace),
    hasHealthInsurance: sanitizeYesNo(input.hasHealthInsurance),
    distanceToSchool: clampString(input.distanceToSchool, FIELD_LIMITS.distanceToSchool),
    transportMode: clampString(input.transportMode, FIELD_LIMITS.transportMode),
    hasSiblingsInSchool: sanitizeYesNo(input.hasSiblingsInSchool),
    siblingsDetail: clampString(input.siblingsDetail, FIELD_LIMITS.siblingsDetail),
    guardianEmail: clampString(input.guardianEmail, FIELD_LIMITS.email),
    mother: sanitizeParentInfo(input.mother),
    father: sanitizeParentInfo(input.father),
    customValues: cleanCustom,
  };
}

export function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function buildAcademicYearDocId(institutionId: string, year: number): string {
  return `${institutionId}_y_${year}`;
}

export function buildEnrollmentDocId(studentId: string, year: number): string {
  return `${studentId}_${year}`;
}

export function formatPermanentCode(num: number): string {
  return `ALU-${String(num).padStart(5, '0')}`;
}

export function formatEnrollmentNumber(year: number, seq: number): string {
  return `INS-${year}-${String(seq).padStart(4, '0')}`;
}

export function validateAndResolveEnrollmentShift(params: {
  requestedShift: string | undefined | null;
  offering: CourseOffering;
  institution?: Institution | null;
  allowInactiveIfUnchanged?: string | null;
}): SchoolShift {
  const { requestedShift, offering, institution, allowInactiveIfUnchanged } = params;
  const cleanedRequested = clampString(requestedShift, FIELD_LIMITS.shift);
  if (!cleanedRequested) {
    throw new Error('Debés seleccionar un turno obligatorio antes de guardar la inscripción.');
  }

  const offeringShift = clampString(offering.shift, FIELD_LIMITS.shift);
  if (!offeringShift || offeringShift.toLowerCase() !== cleanedRequested.toLowerCase()) {
    throw new Error(
      `El turno seleccionado («${cleanedRequested}») no coincide con la oferta educativa elegida (${offering.courseName} "${offering.division}", ${formatShiftLabel(offeringShift)}).`
    );
  }

  const activeShifts = getActiveInstitutionShifts(institution);
  const isEnabled = activeShifts.some(
    (s) => s.name.trim().toLowerCase() === cleanedRequested.toLowerCase()
  );
  const unchangedLegacy =
    Boolean(allowInactiveIfUnchanged) &&
    allowInactiveIfUnchanged!.trim().toLowerCase() === cleanedRequested.toLowerCase();

  if (!isEnabled && !unchangedLegacy) {
    throw new Error(
      `El turno «${cleanedRequested}» no está habilitado actualmente en la configuración institucional.`
    );
  }

  const canonical = activeShifts.find(
    (s) => s.name.trim().toLowerCase() === cleanedRequested.toLowerCase()
  );
  return canonical ? canonical.name : cleanedRequested;
}

export function sanitizeOfferingSnapshot(offering: CourseOffering, validatedShift: SchoolShift) {
  return {
    offeringId: offering.id,
    courseOrder: Number(offering.courseOrder) || 1,
    courseName: clampString(offering.courseName, FIELD_LIMITS.courseName) || 'Curso',
    division: clampString(offering.division, FIELD_LIMITS.division) || 'A',
    cycle: clampString(offering.cycle, FIELD_LIMITS.cycle) || 'General',
    orientation: clampString(offering.orientation, FIELD_LIMITS.orientation) || 'General',
    shift: clampString(validatedShift, FIELD_LIMITS.shift),
  };
}

export function sanitizeEnrollmentType(raw: string | undefined | null): EnrollmentType {
  const valid: EnrollmentType[] = ['Ingresante', 'Reinscripción', 'Pase', 'Repitente'];
  return valid.includes(raw as EnrollmentType) ? (raw as EnrollmentType) : 'Ingresante';
}

export function sanitizeEnrollmentStatus(raw: string | undefined | null): EnrollmentStatus {
  const valid: EnrollmentStatus[] = ['Confirmada', 'Pendiente', 'Baja', 'Egresado'];
  return valid.includes(raw as EnrollmentStatus) ? (raw as EnrollmentStatus) : 'Confirmada';
}

export function getActorDisplayName(actor: AppUser): string {
  return clampString(actor.fullName || actor.username || actor.email || 'Secretaría', FIELD_LIMITS.name);
}

export function sanitizeStudentFields(input: StudentFormInput) {
  return {
    dni: sanitizeDni(input.dni),
    lastName: clampString(input.lastName, FIELD_LIMITS.name),
    firstName: clampString(input.firstName, FIELD_LIMITS.name),
    birthDate: clampString(input.birthDate, FIELD_LIMITS.date),
    gender: clampString(input.gender, FIELD_LIMITS.gender),
    nationality: clampString(input.nationality, FIELD_LIMITS.nationality) || 'Argentina',
    address: clampString(input.address, FIELD_LIMITS.address),
    locality: clampString(input.locality, FIELD_LIMITS.locality),
    phone: clampString(input.phone, FIELD_LIMITS.phone),
    email: clampString(input.email, FIELD_LIMITS.email),
    guardianName: clampString(input.guardianName, FIELD_LIMITS.guardianName),
    guardianRelation: clampString(input.guardianRelation, FIELD_LIMITS.guardianRelation),
    guardianDni: sanitizeDni(input.guardianDni),
    guardianPhone: clampString(input.guardianPhone, FIELD_LIMITS.phone),
    guardianAltPhone: clampString(input.guardianAltPhone, FIELD_LIMITS.phone),
    healthInsurance: clampString(input.healthInsurance, FIELD_LIMITS.healthInsurance),
    medicalNotes: clampString(input.medicalNotes, FIELD_LIMITS.medicalNotes),
    originSchool: clampString(input.originSchool, FIELD_LIMITS.originSchool),
    extendedInfo: sanitizeExtendedInfo(input.extendedInfo),
  };
}

// ============================================================================
// AUDIT LOGGING (Handled server-side; export events recorded via /api/local)
// ============================================================================

export async function recordAuditLog(params: {
  institutionId: string;
  actionType: AuditActionType;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  actor: AppUser;
}): Promise<void> {
  if (params.actionType === 'GENERACION_PDF' || params.actionType === 'EXPORTACION_EXCEL') {
    await logDocumentActivity({
      institutionId: params.institutionId,
      actionType: params.actionType,
      entityLabel: params.entityLabel,
      summary: params.summary,
      actor: params.actor,
      entityId: params.entityId,
    });
  }
}

export async function logDocumentActivity(params: {
  institutionId: string;
  actionType: 'GENERACION_PDF' | 'EXPORTACION_EXCEL';
  entityLabel: string;
  summary: string;
  actor: AppUser;
  entityId?: string;
}): Promise<void> {
  try {
    await apiFetch('/api/local/audit-logs/export-event', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: params.institutionId,
        actionType: params.actionType,
        entityType: params.actionType === 'GENERACION_PDF' ? 'ficha_pdf' : 'exportacion_excel',
        entityId: params.entityId || 'export',
        entityLabel: params.entityLabel,
        summary: params.summary,
      }),
    });
  } catch (err) {
    console.warn('No se pudo registrar auditoría de exportación:', err);
  }
}

// ============================================================================
// INSTITUTIONS
// ============================================================================

export async function loadInstitutionsForUser(_user: AppUser): Promise<Institution[]> {
  const res = await apiFetch<{ institutions: Institution[] }>('/api/local/institutions', {
    method: 'GET',
    cache: 'no-store',
  });
  return res.institutions || [];
}

export interface CreateInstitutionInput {
  officialName: string;
  shortName?: string;
  educationLevel: EducationLevel;
  modality: string;
  province: string;
  department: string;
  locality: string;
  address: string;
  cue: string;
  phone: string;
  email: string;
  directorName: string;
  viceDirectorName: string;
  logoDataUrl: string;
  currentYear: number;
  extraNotes: string;
  templateConfig: InstitutionTemplateConfig;
  shiftsConfig?: InstitutionShiftOption[];
  initialOfferings?: OfferingTemplateItem[];
  orientedTrack?: string;
  updateAdminProfile?: {
    fullName: string;
    jobTitle: string;
  };
}

export async function createInstitutionWithSetup(
  input: CreateInstitutionInput,
  _actor: AppUser
): Promise<Institution> {
  const res = await apiFetch<{ institution: Institution }>('/api/local/institutions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.institution;
}

export async function updateInstitution(
  institutionId: string,
  patch: Partial<Institution>,
  _actor: AppUser
): Promise<Institution> {
  const res = await apiFetch<{ institution: Institution }>(
    `/api/local/institutions/${encodeURIComponent(institutionId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
  return res.institution;
}

// ============================================================================
// INSTITUTION WORKSPACE
// ============================================================================

export interface WorkspaceSnapshot {
  academicYears: AcademicYear[];
  offerings: CourseOffering[];
  students: Student[];
  enrollments: Enrollment[];
  auditLogs: AuditLogEntry[];
}

export async function loadInstitutionWorkspace(
  institutionId: string,
  _actorOrIncludeAudit?: AppUser | boolean
): Promise<WorkspaceSnapshot> {
  return apiFetch<WorkspaceSnapshot>(
    `/api/local/institutions/${encodeURIComponent(institutionId)}/workspace`,
    { method: 'GET', cache: 'no-store' }
  );
}

// ============================================================================
// ACADEMIC YEARS & COURSE OFFERINGS
// ============================================================================

export async function createAcademicYear(params: {
  institution: Institution;
  actor: AppUser;
  year: number;
  label?: string;
  status: YearStatus;
  notes?: string;
  copyFromYearId?: string;
  useLevelTemplate?: boolean;
  templateOrientation?: string;
}): Promise<AcademicYear> {
  const res = await apiFetch<{ academicYear: AcademicYear }>(
    `/api/local/institutions/${encodeURIComponent(params.institution.id)}/academic-years`,
    {
      method: 'POST',
      body: JSON.stringify({
        year: params.year,
        label: params.label,
        status: params.status,
        notes: params.notes,
        copyFromYearId: params.copyFromYearId,
        useLevelTemplate: params.useLevelTemplate,
        templateOrientation: params.templateOrientation,
      }),
    }
  );
  return res.academicYear;
}

export async function updateAcademicYear(params: {
  academicYear: AcademicYear;
  actor: AppUser;
  label: string;
  status: YearStatus;
  notes: string;
}): Promise<AcademicYear> {
  const res = await apiFetch<{ academicYear: AcademicYear }>(
    `/api/local/academic-years/${encodeURIComponent(params.academicYear.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        label: params.label,
        status: params.status,
        notes: params.notes,
      }),
    }
  );
  return res.academicYear;
}

export async function createCourseOffering(params: {
  institutionId: string;
  actor: AppUser;
  academicYear: AcademicYear;
  courseOrder: number;
  courseName: string;
  division: string;
  cycle: string;
  orientation: string;
  shift: SchoolShift;
  capacity: number;
}): Promise<CourseOffering> {
  const res = await apiFetch<{ offering: CourseOffering }>(
    `/api/local/institutions/${encodeURIComponent(params.institutionId)}/offerings`,
    {
      method: 'POST',
      body: JSON.stringify({
        academicYearDocId: params.academicYear.id,
        courseOrder: params.courseOrder,
        courseName: params.courseName,
        division: params.division,
        cycle: params.cycle,
        orientation: params.orientation,
        shift: params.shift,
        capacity: params.capacity,
      }),
    }
  );
  return res.offering;
}

export async function updateCourseOffering(params: {
  offering: CourseOffering;
  actor: AppUser;
  courseOrder: number;
  courseName: string;
  division: string;
  cycle: string;
  orientation: string;
  shift: SchoolShift;
  capacity: number;
  active: boolean;
}): Promise<CourseOffering> {
  const res = await apiFetch<{ offering: CourseOffering }>(
    `/api/local/offerings/${encodeURIComponent(params.offering.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        courseOrder: params.courseOrder,
        courseName: params.courseName,
        division: params.division,
        cycle: params.cycle,
        orientation: params.orientation,
        shift: params.shift,
        capacity: params.capacity,
        active: params.active,
      }),
    }
  );
  return res.offering;
}

export async function deleteCourseOffering(offering: CourseOffering, _actor: AppUser): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/local/offerings/${encodeURIComponent(offering.id)}`, {
    method: 'DELETE',
  });
}

export async function copyOfferingsToYear(params: {
  institutionId: string;
  actor: AppUser;
  sourceYearId: string;
  targetYear: AcademicYear;
}): Promise<number> {
  const res = await apiFetch<{ copiedCount: number }>(
    `/api/local/institutions/${encodeURIComponent(params.institutionId)}/offerings/copy`,
    {
      method: 'POST',
      body: JSON.stringify({
        sourceYearId: params.sourceYearId,
        targetYearId: params.targetYear.id,
      }),
    }
  );
  return res.copiedCount;
}

// ============================================================================
// STUDENTS & ENROLLMENTS
// ============================================================================

export async function createNewStudentAndEnrollment(params: {
  institution: Institution;
  actor: AppUser;
  academicYear: AcademicYear;
  offering: CourseOffering;
  studentInput: StudentFormInput;
  enrollmentInput: EnrollmentFormInput;
}): Promise<{ studentId: string; enrollmentId: string; permanentCode: string; enrollmentNumber: string }> {
  const res = await apiFetch<{ student: Student; enrollment: Enrollment }>(
    `/api/local/institutions/${encodeURIComponent(params.institution.id)}/enrollments`,
    {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: params.academicYear.id,
        offeringId: params.offering.id,
        student: sanitizeStudentFields(params.studentInput),
        enrollment: params.enrollmentInput,
      }),
    }
  );

  return {
    studentId: res.student.id,
    enrollmentId: res.enrollment.id,
    permanentCode: res.student.permanentCode,
    enrollmentNumber: res.enrollment.enrollmentNumber || '',
  };
}

export async function reenrollExistingStudent(params: {
  institution: Institution;
  actor: AppUser;
  student: Student;
  updatedStudentInput: StudentFormInput;
  academicYear: AcademicYear;
  offering: CourseOffering;
  enrollmentInput: EnrollmentFormInput;
}): Promise<{ enrollmentId: string; enrollmentNumber: string }> {
  const res = await apiFetch<{ student: Student; enrollment: Enrollment }>(
    `/api/local/institutions/${encodeURIComponent(params.institution.id)}/enrollments`,
    {
      method: 'POST',
      body: JSON.stringify({
        studentId: params.student.id,
        academicYearId: params.academicYear.id,
        offeringId: params.offering.id,
        student: sanitizeStudentFields(params.updatedStudentInput),
        enrollment: params.enrollmentInput,
      }),
    }
  );

  return {
    enrollmentId: res.enrollment.id,
    enrollmentNumber: res.enrollment.enrollmentNumber || '',
  };
}

export async function updateStudentProfile(params: {
  student: Student;
  actor: AppUser;
  input: StudentFormInput;
}): Promise<Student> {
  const res = await apiFetch<{ student: Student }>(
    `/api/local/students/${encodeURIComponent(params.student.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(sanitizeStudentFields(params.input)),
    }
  );
  return res.student;
}

export async function updateEnrollmentPlacement(params: {
  existing: Enrollment;
  institution?: Institution | null;
  actor: AppUser;
  offering: CourseOffering;
  enrollmentInput: EnrollmentFormInput;
  studentInput?: StudentFormInput;
  student?: Student;
}): Promise<void> {
  await apiFetch<{ student: Student; enrollment: Enrollment }>(
    `/api/local/enrollments/${encodeURIComponent(params.existing.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        enrollment: {
          ...params.enrollmentInput,
          offeringId: params.offering.id,
        },
        student: params.studentInput ? sanitizeStudentFields(params.studentInput) : undefined,
      }),
    }
  );
}

export async function deactivateEnrollment(enrollmentId: string, reason?: string): Promise<Enrollment> {
  const res = await apiFetch<{ enrollment: Enrollment }>(
    `/api/local/enrollments/${encodeURIComponent(enrollmentId)}/deactivate`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: reason || '' }),
    }
  );
  return res.enrollment;
}

export async function transferEnrollmentToInstitution(params: {
  enrollment: Enrollment;
  student: Student;
  sourceInstitution: Institution;
  targetInstitution: Institution;
  targetYear: AcademicYear;
  targetOffering: CourseOffering;
  actor: AppUser;
}): Promise<{ newEnrollmentId: string }> {
  const res = await apiFetch<{ newEnrollmentId: string }>(
    `/api/local/enrollments/${encodeURIComponent(params.enrollment.id)}/transfer`,
    {
      method: 'POST',
      body: JSON.stringify({
        targetInstitutionId: params.targetInstitution.id,
        targetYearId: params.targetYear.id,
        targetOfferingId: params.targetOffering.id,
      }),
    }
  );
  return { newEnrollmentId: res.newEnrollmentId };
}

export async function deleteEnrollment(enrollment: Enrollment, _actor: AppUser): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/local/enrollments/${encodeURIComponent(enrollment.id)}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// USERS MANAGEMENT (Local SQLite accounts)
// ============================================================================

export async function loadLocalUsers(institutionId?: string): Promise<AppUser[]> {
  const query = institutionId ? `?institutionId=${encodeURIComponent(institutionId)}` : '';
  const res = await apiFetch<{ users: AppUser[] }>(`/api/local/users${query}`, {
    method: 'GET',
    cache: 'no-store',
  });
  return res.users || [];
}

export interface CreateLocalUserInput {
  fullName: string;
  username: string;
  email?: string;
  jobTitle?: string;
  institutionId: string;
  role: UserRole;
  status?: AccountStatus;
  password: string;
  mustChangePassword?: boolean;
  permissions: UserPermissions;
}

export async function createLocalUser(input: CreateLocalUserInput): Promise<AppUser> {
  const res = await apiFetch<{ user: AppUser }>('/api/local/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.user;
}

export interface UpdateLocalUserInput {
  fullName: string;
  email?: string;
  jobTitle?: string;
  institutionId: string;
  role: UserRole;
  status: AccountStatus;
  permissions: UserPermissions;
  newPassword?: string;
  mustChangePassword?: boolean;
}

export async function updateLocalUser(userId: string, input: UpdateLocalUserInput): Promise<AppUser> {
  const res = await apiFetch<{ user: AppUser }>(`/api/local/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  return res.user;
}

// ============================================================================
// OPTIONAL MULTI-YEAR DEMO SEEDER (User-triggered only, never auto-run)
// ============================================================================

export async function loadSampleMultiYearDemo(params: {
  institution: Institution;
  actor: AppUser;
  existingYears: AcademicYear[];
  existingOfferings: CourseOffering[];
}): Promise<void> {
  const { institution, actor } = params;
  let years = [...params.existingYears];
  let offerings = [...params.existingOfferings];

  const targetYears = [2026, 2027, 2028];
  for (const yr of targetYears) {
    let yearDoc = years.find((y) => y.year === yr);
    if (!yearDoc) {
      const prevYear = years.find((y) => y.year === yr - 1);
      yearDoc = await createAcademicYear({
        institution,
        actor,
        year: yr,
        status: yr === 2026 ? 'cerrado' : yr === 2027 ? 'abierto' : 'planificacion',
        notes: `Ciclo lectivo ${yr} de demostración.`,
        copyFromYearId: prevYear?.id,
        useLevelTemplate: !prevYear,
      });
      years.push(yearDoc);
    }
  }

  const ws = await loadInstitutionWorkspace(institution.id, actor);
  years = ws.academicYears;
  offerings = ws.offerings;

  const year2026 = years.find((y) => y.year === 2026);
  const year2027 = years.find((y) => y.year === 2027);
  const off2026 = offerings.find((o) => o.year === 2026 && o.active);
  const off2027 = offerings.find((o) => o.year === 2027 && o.courseOrder >= 2 && o.active) || offerings.find((o) => o.year === 2027 && o.active);

  if (!year2026 || !off2026) return;

  const sampleStudents = [
    { dni: '48120345', lastName: 'Fernández', firstName: 'Valentina Sofía', birthDate: '2013-04-12', gender: 'Femenino', guardianName: 'Laura Díaz', guardianPhone: '381-5123456' },
    { dni: '48234901', lastName: 'Gómez', firstName: 'Mateo Benjamín', birthDate: '2013-08-22', gender: 'Masculino', guardianName: 'Carlos Gómez', guardianPhone: '381-5987654' },
    { dni: '48390112', lastName: 'Ledesma', firstName: 'Camila Agostina', birthDate: '2013-01-30', gender: 'Femenino', guardianName: 'Silvia Ledesma', guardianPhone: '381-5345678' },
  ];

  for (const s of sampleStudents) {
    const existing = ws.students.find((st) => st.dni === s.dni);
    if (existing) continue;
    const studentInput: StudentFormInput = {
      dni: s.dni,
      lastName: s.lastName,
      firstName: s.firstName,
      birthDate: s.birthDate,
      gender: s.gender,
      nationality: 'Argentina',
      address: 'Av. Principal s/n',
      locality: institution.locality || 'Los Bulacio',
      phone: '',
      email: '',
      guardianName: s.guardianName,
      guardianRelation: 'Madre / Padre',
      guardianDni: '',
      guardianPhone: s.guardianPhone,
      guardianAltPhone: '',
      healthInsurance: 'Subsidio de Salud',
      medicalNotes: '',
      originSchool: 'Escuela Primaria Provincial',
      extendedInfo: createEmptyExtendedInfo(),
    };

    const created = await createNewStudentAndEnrollment({
      institution,
      actor,
      academicYear: year2026,
      offering: off2026,
      studentInput,
      enrollmentInput: {
        offeringId: off2026.id,
        shift: off2026.shift,
        enrollmentType: 'Ingresante',
        status: 'Confirmada',
        enrollmentDate: '2026-02-20',
        docDni: true,
        docBirthCert: true,
        docSchoolCert: true,
        docMedical: true,
        docCuil: true,
        docPhoto: true,
        isRepeater: false,
        observations: 'Registro demostrativo ciclo 2026.',
      },
    });

    if (year2027 && off2027) {
      await reenrollExistingStudent({
        institution,
        actor,
        student: {
          id: created.studentId,
          institutionId: institution.id,
          ownerId: actor.uid,
          permanentCode: created.permanentCode,
          ...studentInput,
        },
        updatedStudentInput: studentInput,
        academicYear: year2027,
        offering: off2027,
        enrollmentInput: {
          offeringId: off2027.id,
          shift: off2027.shift,
          enrollmentType: 'Reinscripción',
          status: 'Confirmada',
          enrollmentDate: '2027-02-18',
          docDni: true,
          docBirthCert: true,
          docSchoolCert: true,
          docMedical: true,
          docCuil: true,
          docPhoto: true,
          isRepeater: false,
          observations: 'Reinscripción demostrativa ciclo 2027.',
        },
      });
    }
  }
}

import {
  buildDefaultTemplateConfig,
  createDefaultShiftsConfig,
  EDUCATION_LEVELS,
  getDefaultPermissionsForRole,
  INITIAL_BOOTSTRAP_YEAR,
} from '../../src/lib/tucumanTemplates.ts';
import {
  createEmptyExtendedInfo,
  FIELD_LIMITS,
  REGEX_PATTERNS,
  type AccountStatus,
  type EducationLevel,
  type EnrollmentStatus,
  type EnrollmentType,
  type InstitutionShiftOption,
  type InstitutionTemplateConfig,
  type ModificationType,
  type ParentInfo,
  type StudentExtendedInfo,
  type UserPermissions,
  type UserRole,
  type YearStatus,
  type YesNoUnknown,
} from '../../src/types/school.ts';

export const VALID_USER_ROLES: readonly UserRole[] = [
  'ADMINISTRADOR_GENERAL',
  'ADMINISTRADOR_INSTITUCIONAL',
  'PERSONAL_ADMINISTRATIVO',
  'CONSULTA',
] as const;

export const VALID_ACCOUNT_STATUSES: readonly AccountStatus[] = ['active', 'inactive'] as const;
export const VALID_YEAR_STATUSES: readonly YearStatus[] = ['planificacion', 'abierto', 'cerrado'] as const;
export const VALID_ENROLLMENT_TYPES: readonly EnrollmentType[] = [
  'Ingresante',
  'Reinscripción',
  'Pase',
  'Repitente',
] as const;
export const VALID_ENROLLMENT_STATUSES: readonly EnrollmentStatus[] = [
  'Confirmada',
  'Pendiente',
  'Baja',
  'Egresado',
] as const;

export class ApiValidationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 400, code = 'VALIDATION_ERROR') {
    super(message);
    this.name = 'ApiValidationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function clampString(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

export function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

export function clampYesNo(val: unknown): YesNoUnknown {
  if (val === 'si' || val === 'no') return val;
  return '';
}

export function sanitizeUsername(raw: unknown): string {
  const clean = clampString(raw, FIELD_LIMITS.username).toLowerCase();
  if (clean.length < 3 || !REGEX_PATTERNS.username.test(clean)) {
    throw new ApiValidationError(
      'El nombre de usuario debe tener entre 3 y 60 caracteres (letras, números, punto, guion o guion bajo).'
    );
  }
  return clean;
}

export function sanitizeEmail(raw: unknown): string {
  const clean = clampString(raw, FIELD_LIMITS.email).toLowerCase();
  if (!clean) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    throw new ApiValidationError('El correo electrónico ingresado no tiene un formato válido.');
  }
  return clean;
}

export function sanitizeDniStrict(raw: unknown): string {
  const cleaned = clampString(raw, FIELD_LIMITS.dni).replace(/[^0-9A-Za-z.-]/g, '');
  if (cleaned.length < 5) {
    throw new ApiValidationError('El DNI debe contener al menos 5 caracteres válidos.');
  }
  return cleaned;
}

export function sanitizeEducationLevel(raw: unknown): EducationLevel {
  if (typeof raw === 'string' && (EDUCATION_LEVELS as readonly string[]).includes(raw)) {
    return raw as EducationLevel;
  }
  throw new ApiValidationError('Nivel educativo no válido.');
}

export function sanitizeUserRole(raw: unknown): UserRole {
  if (typeof raw === 'string' && (VALID_USER_ROLES as readonly string[]).includes(raw)) {
    return raw as UserRole;
  }
  throw new ApiValidationError('Rol de usuario no válido.');
}

export function sanitizeAccountStatus(raw: unknown, fallback: AccountStatus = 'active'): AccountStatus {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'string' && (VALID_ACCOUNT_STATUSES as readonly string[]).includes(raw)) {
    return raw as AccountStatus;
  }
  throw new ApiValidationError('Estado de cuenta no válido.');
}

export function sanitizeYearStatus(raw: unknown, fallback: YearStatus = 'abierto'): YearStatus {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'string' && (VALID_YEAR_STATUSES as readonly string[]).includes(raw)) {
    return raw as YearStatus;
  }
  throw new ApiValidationError('Estado de ciclo lectivo no válido.');
}

export function sanitizeEnrollmentType(raw: unknown): EnrollmentType {
  if (typeof raw === 'string' && (VALID_ENROLLMENT_TYPES as readonly string[]).includes(raw)) {
    return raw as EnrollmentType;
  }
  throw new ApiValidationError('Tipo de inscripción no válido.');
}

export function sanitizeEnrollmentStatus(raw: unknown): EnrollmentStatus {
  if (typeof raw === 'string' && (VALID_ENROLLMENT_STATUSES as readonly string[]).includes(raw)) {
    return raw as EnrollmentStatus;
  }
  throw new ApiValidationError('Estado de inscripción no válido.');
}

export function sanitizeLogoDataUrl(raw: unknown): string {
  const val = clampString(raw, FIELD_LIMITS.logoDataUrl);
  if (!val) return '';
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(val)) {
    throw new ApiValidationError('El formato del escudo institucional debe ser una imagen PNG o JPEG válida.');
  }
  return val;
}

export function sanitizePermissions(
  p: Partial<UserPermissions> | undefined | null,
  fallbackRole: UserRole = 'CONSULTA'
): UserPermissions {
  const base = getDefaultPermissionsForRole(fallbackRole);
  return {
    canManageInstitutions: Boolean(p?.canManageInstitutions ?? base.canManageInstitutions),
    canManageUsers: Boolean(p?.canManageUsers ?? base.canManageUsers),
    canConfigureAcademic: Boolean(p?.canConfigureAcademic ?? base.canConfigureAcademic),
    canCreateEnrollments: Boolean(p?.canCreateEnrollments ?? base.canCreateEnrollments),
    canEditEnrollments: Boolean(p?.canEditEnrollments ?? base.canEditEnrollments),
    canDeleteEnrollments: Boolean(p?.canDeleteEnrollments ?? base.canDeleteEnrollments),
    canGeneratePdf: Boolean(p?.canGeneratePdf ?? base.canGeneratePdf),
    canExportExcel: Boolean(p?.canExportExcel ?? base.canExportExcel),
    canViewAudit: Boolean(p?.canViewAudit ?? base.canViewAudit),
  };
}

export function sanitizeTemplateConfig(
  tc: Partial<InstitutionTemplateConfig> | undefined | null,
  level: EducationLevel
): InstitutionTemplateConfig {
  const fallback = buildDefaultTemplateConfig(level, tc?.templateKey);
  const requiredDocs = Array.isArray(tc?.requiredDocs)
    ? tc.requiredDocs
        .map((d) => clampString(String(d ?? ''), 80))
        .filter((d) => d.length > 0)
        .slice(0, 12)
    : fallback.requiredDocs;

  const customFields = Array.isArray(tc?.customFields)
    ? tc.customFields
        .map((f, idx) => ({
          key:
            clampString(f?.key || `campo_${idx + 1}`, 40).replace(/[^a-zA-Z0-9_-]/g, '_') ||
            `campo_${idx + 1}`,
          label: clampString(f?.label, FIELD_LIMITS.customFieldLabel),
          type: (f?.type === 'yesno' ? 'yesno' : 'text') as 'text' | 'yesno',
        }))
        .filter((f) => f.label.length > 0)
        .slice(0, 10)
    : fallback.customFields;

  return {
    templateKey: tc?.templateKey ?? fallback.templateKey,
    formTitle: clampString(tc?.formTitle, 140) || fallback.formTitle,
    headerSubtitle: clampString(tc?.headerSubtitle, 180),
    showParentBlocks: typeof tc?.showParentBlocks === 'boolean' ? tc.showParentBlocks : fallback.showParentBlocks,
    showTransportBlock:
      typeof tc?.showTransportBlock === 'boolean' ? tc.showTransportBlock : fallback.showTransportBlock,
    showRepeaterField: typeof tc?.showRepeaterField === 'boolean' ? tc.showRepeaterField : fallback.showRepeaterField,
    requiredDocs,
    customFields,
  };
}

export function sanitizeShiftsConfig(raw?: InstitutionShiftOption[] | null): InstitutionShiftOption[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return createDefaultShiftsConfig();
  }
  const seenNames = new Set<string>();
  const cleaned: InstitutionShiftOption[] = [];

  for (let i = 0; i < raw.length && cleaned.length < 12; i++) {
    const item = raw[i];
    const name = clampString(item?.name, FIELD_LIMITS.shift);
    if (!name) continue;
    const lower = name.toLowerCase();
    if (seenNames.has(lower)) continue;
    seenNames.add(lower);

    const rawId = (item?.id || name)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 40);

    cleaned.push({
      id: rawId || `turno_${i + 1}`,
      name,
      active: Boolean(item?.active),
    });
  }

  if (cleaned.length === 0) {
    return createDefaultShiftsConfig();
  }
  if (!cleaned.some((s) => s.active)) {
    cleaned[0] = { ...cleaned[0], active: true };
  }
  return cleaned;
}

export function sanitizeParentInfo(p?: Partial<ParentInfo> | null): ParentInfo {
  return {
    fullName: clampString(p?.fullName, FIELD_LIMITS.guardianName),
    dni: clampString(p?.dni, FIELD_LIMITS.dni),
    birthDate: clampString(p?.birthDate, FIELD_LIMITS.date),
    phone: clampString(p?.phone, FIELD_LIMITS.phone),
    address: clampString(p?.address, FIELD_LIMITS.address),
    education: clampString(p?.education, FIELD_LIMITS.education),
    occupation: clampString(p?.occupation, FIELD_LIMITS.occupation),
    employmentStatus: clampString(p?.employmentStatus, FIELD_LIMITS.employmentStatus),
    socialPlan: clampYesNo(p?.socialPlan),
    socialPlanDetail: clampString(p?.socialPlanDetail, FIELD_LIMITS.socialPlanDetail),
    auh: clampYesNo(p?.auh),
  };
}

export function sanitizeExtendedInfo(ext?: Partial<StudentExtendedInfo> | null): StudentExtendedInfo {
  if (!ext || typeof ext !== 'object') {
    return createEmptyExtendedInfo();
  }
  const cleanCustom: Record<string, string> = {};
  if (ext.customValues && typeof ext.customValues === 'object') {
    const entries = Object.entries(ext.customValues).slice(0, 15);
    for (const [k, v] of entries) {
      const cleanKey = k.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
      if (cleanKey) {
        cleanCustom[cleanKey] = clampString(String(v ?? ''), FIELD_LIMITS.customFieldValue);
      }
    }
  }
  return {
    birthPlace: clampString(ext.birthPlace, FIELD_LIMITS.birthPlace),
    hasHealthInsurance: clampYesNo(ext.hasHealthInsurance),
    distanceToSchool: clampString(ext.distanceToSchool, FIELD_LIMITS.distanceToSchool),
    transportMode: clampString(ext.transportMode, FIELD_LIMITS.transportMode),
    hasSiblingsInSchool: clampYesNo(ext.hasSiblingsInSchool),
    siblingsDetail: clampString(ext.siblingsDetail, FIELD_LIMITS.siblingsDetail),
    guardianEmail: clampString(ext.guardianEmail, FIELD_LIMITS.email),
    mother: sanitizeParentInfo(ext.mother),
    father: sanitizeParentInfo(ext.father),
    customValues: cleanCustom,
  };
}

export function deriveShortName(officialName: string): string {
  const words = officialName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['del', 'los', 'las', 'por', 'para', 'con'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return words
      .slice(0, 4)
      .map((w) => w[0].toUpperCase())
      .join('');
  }
  return officialName.trim().slice(0, 10).toUpperCase() || 'INST';
}

export function formatPermanentCode(num: number): string {
  return `ALU-${String(Math.max(1, num)).padStart(4, '0')}`;
}

export function formatEnrollmentNumber(year: number, seq: number): string {
  return `INS-${year}-${String(Math.max(1, seq)).padStart(4, '0')}`;
}

export function buildAcademicYearId(institutionId: string, year: number): string {
  return `${institutionId}_${year}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, FIELD_LIMITS.id);
}

export function buildEnrollmentId(studentId: string, year: number): string {
  return `${studentId}_${year}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, FIELD_LIMITS.id);
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface LocalUserDTO {
  id: string;
  uid: string;
  fullName: string;
  username: string;
  email: string;
  jobTitle: string;
  institutionId: string;
  role: UserRole;
  status: AccountStatus;
  permissions: UserPermissions;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function mapUserRowToDTO(row: Record<string, unknown>): LocalUserDTO {
  const role = String(row.role) as UserRole;
  const parsedPermissions = safeJsonParse<Partial<UserPermissions>>(row.permissions_json, {});
  return {
    id: String(row.id),
    uid: String(row.uid),
    fullName: String(row.full_name),
    username: String(row.username),
    email: String(row.email ?? ''),
    jobTitle: String(row.job_title ?? ''),
    institutionId: row.institution_id ? String(row.institution_id) : '',
    role,
    status: String(row.status) as AccountStatus,
    permissions: sanitizePermissions(parsedPermissions, role),
    mustChangePassword: Number(row.must_change_password) === 1,
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface LocalInstitutionDTO {
  id: string;
  officialName: string;
  shortName: string;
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
  nextStudentNumber: number;
  nextEnrollmentSeq: number;
  extraNotes: string;
  active: boolean;
  templateConfig: InstitutionTemplateConfig;
  shiftsConfig: InstitutionShiftOption[];
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export function mapInstitutionRowToDTO(row: Record<string, unknown>): LocalInstitutionDTO {
  const level = String(row.education_level) as EducationLevel;
  const templateConfig = sanitizeTemplateConfig(
    safeJsonParse<Partial<InstitutionTemplateConfig>>(row.template_config_json, {}),
    level
  );
  const shiftsConfig = sanitizeShiftsConfig(
    safeJsonParse<InstitutionShiftOption[]>(row.shifts_config_json, [])
  );
  return {
    id: String(row.id),
    officialName: String(row.official_name),
    shortName: String(row.short_name),
    educationLevel: level,
    modality: String(row.modality ?? 'Educación Común'),
    province: String(row.province ?? 'Tucumán'),
    department: String(row.department ?? ''),
    locality: String(row.locality ?? ''),
    address: String(row.address ?? ''),
    cue: String(row.cue ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    directorName: String(row.director_name ?? ''),
    viceDirectorName: String(row.vice_director_name ?? ''),
    logoDataUrl: String(row.logo_data_url ?? ''),
    currentYear: Number(row.current_year ?? INITIAL_BOOTSTRAP_YEAR),
    nextStudentNumber: Number(row.next_student_number ?? 1),
    nextEnrollmentSeq: Number(row.next_enrollment_seq ?? 1),
    extraNotes: String(row.extra_notes ?? ''),
    active: Number(row.active) === 1,
    templateConfig,
    shiftsConfig,
    createdByUid: String(row.created_by_uid ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface LocalAcademicYearDTO {
  id: string;
  institutionId: string;
  ownerId: string;
  year: number;
  label: string;
  status: YearStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export function mapAcademicYearRowToDTO(row: Record<string, unknown>): LocalAcademicYearDTO {
  return {
    id: String(row.id),
    institutionId: String(row.institution_id),
    ownerId: String(row.owner_id),
    year: Number(row.year),
    label: String(row.label),
    status: String(row.status) as YearStatus,
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface LocalCourseOfferingDTO {
  id: string;
  institutionId: string;
  ownerId: string;
  academicYearDocId: string;
  year: number;
  courseOrder: number;
  courseName: string;
  division: string;
  cycle: string;
  orientation: string;
  shift: string;
  capacity: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export function mapCourseOfferingRowToDTO(row: Record<string, unknown>): LocalCourseOfferingDTO {
  return {
    id: String(row.id),
    institutionId: String(row.institution_id),
    ownerId: String(row.owner_id),
    academicYearDocId: String(row.academic_year_id),
    year: Number(row.year),
    courseOrder: Number(row.course_order),
    courseName: String(row.course_name),
    division: String(row.division),
    cycle: String(row.cycle ?? ''),
    orientation: String(row.orientation ?? ''),
    shift: String(row.shift),
    capacity: Number(row.capacity),
    active: Number(row.active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface LocalStudentDTO {
  id: string;
  institutionId: string;
  ownerId: string;
  permanentCode: string;
  dni: string;
  lastName: string;
  firstName: string;
  birthDate: string;
  gender: string;
  nationality: string;
  address: string;
  locality: string;
  phone: string;
  email: string;
  guardianName: string;
  guardianRelation: string;
  guardianDni: string;
  guardianPhone: string;
  guardianAltPhone: string;
  healthInsurance: string;
  medicalNotes: string;
  originSchool: string;
  extendedInfo: StudentExtendedInfo;
  createdByUid: string;
  createdByName: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export function mapStudentRowToDTO(row: Record<string, unknown>): LocalStudentDTO {
  return {
    id: String(row.id),
    institutionId: String(row.institution_id),
    ownerId: String(row.owner_id),
    permanentCode: String(row.permanent_code),
    dni: String(row.dni),
    lastName: String(row.last_name),
    firstName: String(row.first_name),
    birthDate: String(row.birth_date ?? ''),
    gender: String(row.gender ?? ''),
    nationality: String(row.nationality ?? 'Argentina'),
    address: String(row.address ?? ''),
    locality: String(row.locality ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    guardianName: String(row.guardian_name ?? ''),
    guardianRelation: String(row.guardian_relation ?? ''),
    guardianDni: String(row.guardian_dni ?? ''),
    guardianPhone: String(row.guardian_phone ?? ''),
    guardianAltPhone: String(row.guardian_alt_phone ?? ''),
    healthInsurance: String(row.health_insurance ?? ''),
    medicalNotes: String(row.medical_notes ?? ''),
    originSchool: String(row.origin_school ?? ''),
    extendedInfo: sanitizeExtendedInfo(
      safeJsonParse<Partial<StudentExtendedInfo>>(row.extended_info_json, createEmptyExtendedInfo())
    ),
    createdByUid: String(row.created_by_uid ?? ''),
    createdByName: String(row.created_by_name ?? ''),
    updatedByUid: String(row.updated_by_uid ?? ''),
    updatedByName: String(row.updated_by_name ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface LocalEnrollmentDTO {
  id: string;
  institutionId: string;
  ownerId: string;
  enrollmentNumber: string;
  studentId: string;
  studentPermanentCode: string;
  academicYearDocId: string;
  year: number;
  offeringId: string;
  courseOrder: number;
  courseName: string;
  division: string;
  cycle: string;
  orientation: string;
  shift: string;
  enrollmentType: EnrollmentType;
  status: EnrollmentStatus;
  enrollmentDate: string;
  docDni: boolean;
  docBirthCert: boolean;
  docSchoolCert: boolean;
  docMedical: boolean;
  docCuil: boolean;
  docPhoto: boolean;
  isRepeater: boolean;
  observations: string;
  studentDni: string;
  studentLastName: string;
  studentFirstName: string;
  snapshotAddress: string;
  snapshotLocality: string;
  snapshotPhone: string;
  snapshotGuardianName: string;
  snapshotGuardianRelation: string;
  snapshotGuardianDni: string;
  snapshotGuardianPhone: string;
  createdByUid: string;
  createdByName: string;
  updatedByUid: string;
  updatedByName: string;
  lastModificationType: ModificationType;
  createdAt: string;
  updatedAt: string;
}

export function mapEnrollmentRowToDTO(row: Record<string, unknown>): LocalEnrollmentDTO {
  return {
    id: String(row.id),
    institutionId: String(row.institution_id),
    ownerId: String(row.owner_id),
    enrollmentNumber: String(row.enrollment_number ?? ''),
    studentId: String(row.student_id),
    studentPermanentCode: String(row.student_permanent_code),
    academicYearDocId: String(row.academic_year_id),
    year: Number(row.year),
    offeringId: String(row.offering_id),
    courseOrder: Number(row.course_order),
    courseName: String(row.course_name),
    division: String(row.division),
    cycle: String(row.cycle ?? ''),
    orientation: String(row.orientation ?? ''),
    shift: String(row.shift),
    enrollmentType: String(row.enrollment_type) as EnrollmentType,
    status: String(row.status) as EnrollmentStatus,
    enrollmentDate: String(row.enrollment_date),
    docDni: Number(row.doc_dni) === 1,
    docBirthCert: Number(row.doc_birth_cert) === 1,
    docSchoolCert: Number(row.doc_school_cert) === 1,
    docMedical: Number(row.doc_medical) === 1,
    docCuil: Number(row.doc_cuil) === 1,
    docPhoto: Number(row.doc_photo) === 1,
    isRepeater: Number(row.is_repeater) === 1,
    observations: String(row.observations ?? ''),
    studentDni: String(row.student_dni),
    studentLastName: String(row.student_last_name),
    studentFirstName: String(row.student_first_name),
    snapshotAddress: String(row.snapshot_address ?? ''),
    snapshotLocality: String(row.snapshot_locality ?? ''),
    snapshotPhone: String(row.snapshot_phone ?? ''),
    snapshotGuardianName: String(row.snapshot_guardian_name ?? ''),
    snapshotGuardianRelation: String(row.snapshot_guardian_relation ?? ''),
    snapshotGuardianDni: String(row.snapshot_guardian_dni ?? ''),
    snapshotGuardianPhone: String(row.snapshot_guardian_phone ?? ''),
    createdByUid: String(row.created_by_uid ?? ''),
    createdByName: String(row.created_by_name ?? ''),
    updatedByUid: String(row.updated_by_uid ?? ''),
    updatedByName: String(row.updated_by_name ?? ''),
    lastModificationType: String(row.last_modification_type || 'Creación') as ModificationType,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

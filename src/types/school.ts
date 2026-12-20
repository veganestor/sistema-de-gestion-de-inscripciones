export type TimestampLike = string | null;

export type YearStatus = 'planificacion' | 'abierto' | 'cerrado';
export type SchoolShift = string;
export type EnrollmentType = 'Ingresante' | 'Reinscripción' | 'Pase' | 'Repitente';
export type EnrollmentStatus = 'Confirmada' | 'Pendiente' | 'Baja' | 'Egresado';
export type YesNoUnknown = 'si' | 'no' | '';

export type EducationLevel =
  | 'Educación Inicial'
  | 'Educación Primaria'
  | 'Educación Secundaria'
  | 'Educación Superior'
  | 'Educación Técnico Profesional'
  | 'Educación Especial'
  | 'Educación Permanente de Jóvenes y Adultos'
  | 'Otras modalidades';

export type TemplateKey =
  | 'los_bulacio_secundaria'
  | 'inicial'
  | 'primaria'
  | 'secundaria'
  | 'superior'
  | 'tecnica'
  | 'especial'
  | 'adultos'
  | 'personalizada';

export type UserRole =
  | 'ADMINISTRADOR_GENERAL'
  | 'ADMINISTRADOR_INSTITUCIONAL'
  | 'PERSONAL_ADMINISTRATIVO'
  | 'CONSULTA';

export type AccountStatus = 'active' | 'inactive';

export type AuditActionType =
  | 'CREACION_INSCRIPCION'
  | 'MODIFICACION_INSCRIPCION'
  | 'BAJA_INSCRIPCION'
  | 'CAMBIO_CURSO'
  | 'CAMBIO_INSTITUCION'
  | 'GENERACION_PDF'
  | 'EXPORTACION_EXCEL'
  | 'CONFIGURACION'
  | 'GESTION_USUARIOS'
  | 'GESTION_INSTITUCION'
  | 'GESTION_CONTENIDOS'
  | 'AUTENTICACION'
  | 'RESPALDO';

export type ModificationType =
  | 'Creación'
  | 'Modificación de datos'
  | 'Cambio de curso'
  | 'Cambio de estado'
  | 'Baja lógica'
  | 'Cambio de institución';

/**
 * Validation boundaries synchronized with the local SQLite database schema and Express API.
 */
export const FIELD_LIMITS = {
  id: 128,
  schoolName: 160,
  shortName: 40,
  educationLevel: 80,
  modality: 80,
  cue: 30,
  province: 80,
  department: 80,
  locality: 100,
  schoolAddress: 200,
  directorName: 120,
  logoDataUrl: 220000,
  yearMin: 2000,
  yearMax: 2100,
  yearLabel: 60,
  notes: 500,
  courseName: 80,
  division: 30,
  cycle: 80,
  orientation: 140,
  shift: 50,
  permanentCode: 32,
  enrollmentNumber: 40,
  dni: 20,
  name: 100,
  username: 60,
  jobTitle: 80,
  date: 20,
  gender: 30,
  nationality: 60,
  address: 200,
  phone: 40,
  email: 120,
  guardianName: 120,
  guardianRelation: 50,
  healthInsurance: 100,
  medicalNotes: 400,
  originSchool: 150,
  observations: 500,
  birthPlace: 120,
  distanceToSchool: 60,
  transportMode: 60,
  siblingsDetail: 200,
  education: 60,
  occupation: 100,
  employmentStatus: 60,
  socialPlanDetail: 120,
  customFieldLabel: 80,
  customFieldValue: 200,
  auditSummary: 500,
  auditLabel: 180,
} as const;

export const REGEX_PATTERNS = {
  docId: /^[a-zA-Z0-9_-]+$/,
  permanentCode: /^[A-Z0-9-]+$/,
  dni: /^[0-9A-Za-z.-]+$/,
  username: /^[a-zA-Z0-9._-]+$/,
} as const;

export interface UserPermissions {
  canManageInstitutions: boolean;
  canManageUsers: boolean;
  canConfigureAcademic: boolean;
  canCreateEnrollments: boolean;
  canEditEnrollments: boolean;
  canDeleteEnrollments: boolean;
  canGeneratePdf: boolean;
  canExportExcel: boolean;
  canViewAudit: boolean;
}

export interface AppUser {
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
  mustChangePassword?: boolean;
  lastLoginAt?: string | null;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface UserInvite {
  id: string;
  email: string;
  fullName: string;
  username: string;
  jobTitle: string;
  institutionId: string;
  role: UserRole;
  status: AccountStatus;
  permissions: UserPermissions;
  invitedByUid: string;
  invitedByName: string;
  claimedByUid?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface TemplateCustomField {
  key: string;
  label: string;
  type: 'text' | 'yesno';
}

export interface InstitutionTemplateConfig {
  templateKey: TemplateKey;
  formTitle: string;
  headerSubtitle: string;
  showParentBlocks: boolean;
  showTransportBlock: boolean;
  showRepeaterField: boolean;
  requiredDocs: string[];
  customFields: TemplateCustomField[];
}

export interface InstitutionShiftOption {
  id: string;
  name: string;
  active: boolean;
}

export interface Institution {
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
  shiftsConfig?: InstitutionShiftOption[];
  createdByUid: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface ParentInfo {
  fullName: string;
  dni: string;
  birthDate: string;
  phone: string;
  address: string;
  education: string;
  occupation: string;
  employmentStatus: string;
  socialPlan: YesNoUnknown;
  socialPlanDetail: string;
  auh: YesNoUnknown;
}

export interface StudentExtendedInfo {
  birthPlace: string;
  hasHealthInsurance: YesNoUnknown;
  distanceToSchool: string;
  transportMode: string;
  hasSiblingsInSchool: YesNoUnknown;
  siblingsDetail: string;
  guardianEmail: string;
  mother: ParentInfo;
  father: ParentInfo;
  customValues?: Record<string, string>;
}

export function createEmptyParentInfo(): ParentInfo {
  return {
    fullName: '',
    dni: '',
    birthDate: '',
    phone: '',
    address: '',
    education: '',
    occupation: '',
    employmentStatus: '',
    socialPlan: '',
    socialPlanDetail: '',
    auh: '',
  };
}

export function createEmptyExtendedInfo(): StudentExtendedInfo {
  return {
    birthPlace: '',
    hasHealthInsurance: '',
    distanceToSchool: '',
    transportMode: '',
    hasSiblingsInSchool: '',
    siblingsDetail: '',
    guardianEmail: '',
    mother: createEmptyParentInfo(),
    father: createEmptyParentInfo(),
    customValues: {},
  };
}

export interface AcademicYear {
  id: string;
  institutionId: string;
  ownerId: string;
  year: number;
  label: string;
  status: YearStatus;
  notes: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface CourseOffering {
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
  shift: SchoolShift;
  capacity: number;
  active: boolean;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface Student {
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
  extendedInfo?: StudentExtendedInfo;
  createdByUid?: string;
  createdByName?: string;
  updatedByUid?: string;
  updatedByName?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface Enrollment {
  id: string;
  institutionId: string;
  ownerId: string;
  enrollmentNumber?: string;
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
  shift: SchoolShift;
  enrollmentType: EnrollmentType;
  status: EnrollmentStatus;
  enrollmentDate: string;
  docDni: boolean;
  docBirthCert: boolean;
  docSchoolCert: boolean;
  docMedical: boolean;
  docCuil?: boolean;
  docPhoto?: boolean;
  isRepeater?: boolean;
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
  // Mandatory automatic audit fields (immutable creator)
  createdByUid?: string;
  createdByName?: string;
  updatedByUid?: string;
  updatedByName?: string;
  lastModificationType?: ModificationType;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface AuditLogEntry {
  id: string;
  institutionId: string;
  actionType: AuditActionType;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  createdAt?: TimestampLike;
}

export type StudentFormInput = Omit<
  Student,
  | 'id'
  | 'institutionId'
  | 'ownerId'
  | 'permanentCode'
  | 'createdByUid'
  | 'createdByName'
  | 'updatedByUid'
  | 'updatedByName'
  | 'createdAt'
  | 'updatedAt'
> & {
  extendedInfo: StudentExtendedInfo;
};

export interface EnrollmentFormInput {
  offeringId: string;
  shift: SchoolShift;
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
}

export type AppSection =
  | 'dashboard'
  | 'enrollments'
  | 'students'
  | 'pdf'
  | 'comparison'
  | 'export'
  | 'institutions'
  | 'users'
  | 'audit'
  | 'settings'
  | 'help';

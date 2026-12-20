import type {
  EducationLevel,
  Institution,
  InstitutionShiftOption,
  InstitutionTemplateConfig,
  SchoolShift,
  TemplateKey,
  UserPermissions,
  UserRole,
} from '../types/school';

/**
 * Initial bootstrap year used ONLY when creating a brand-new institution record for the first time.
 * The system never hardcodes 2027 in runtime logic.
 */
export const INITIAL_BOOTSTRAP_YEAR = 2027;

export const UNSPECIFIED_SHIFT_LABEL = 'Sin especificar' as const;
export const UNSPECIFIED_SHIFT_FILTER_VALUE = '__UNSPECIFIED__' as const;
export const DEFAULT_SHIFT_NAMES = ['Mañana', 'Tarde', 'Vespertino', 'Noche'] as const;

export function createDefaultShiftsConfig(): InstitutionShiftOption[] {
  return [
    { id: 'manana', name: 'Mañana', active: true },
    { id: 'tarde', name: 'Tarde', active: true },
    { id: 'vespertino', name: 'Vespertino', active: true },
    { id: 'noche', name: 'Noche', active: true },
  ];
}

export function getInstitutionShifts(
  institution?: Pick<Institution, 'shiftsConfig'> | null
): InstitutionShiftOption[] {
  if (Array.isArray(institution?.shiftsConfig) && institution.shiftsConfig.length > 0) {
    return institution.shiftsConfig;
  }
  return createDefaultShiftsConfig();
}

export function getActiveInstitutionShifts(
  institution?: Pick<Institution, 'shiftsConfig'> | null
): InstitutionShiftOption[] {
  const all = getInstitutionShifts(institution);
  const active = all.filter((s) => s.active && s.name.trim().length > 0);
  return active.length > 0 ? active : createDefaultShiftsConfig();
}

/**
 * Formats a shift for display without ever inferring or assigning a shift automatically.
 * Legacy records with empty or missing shift always show "Sin especificar".
 */
export function formatShiftLabel(shift?: string | null): string {
  const clean = (shift ?? '').trim();
  return clean.length > 0 ? clean : UNSPECIFIED_SHIFT_LABEL;
}

/**
 * Collects shift filter options from the institution's configured shifts plus any
 * distinct historical shifts present in records, while flagging records with empty shift.
 */
export function collectDistinctShifts(
  institution: Pick<Institution, 'shiftsConfig'> | null | undefined,
  records: Array<{ shift?: string | null }>
): { options: string[]; hasUnspecified: boolean } {
  const seen = new Map<string, string>();
  let hasUnspecified = false;

  for (const opt of getInstitutionShifts(institution)) {
    const clean = opt.name.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), clean);
    }
  }

  for (const rec of records) {
    const clean = (rec.shift ?? '').trim();
    if (!clean) {
      hasUnspecified = true;
    } else if (!seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), clean);
    }
  }

  return {
    options: Array.from(seen.values()),
    hasUnspecified,
  };
}

export const EDUCATION_LEVELS: EducationLevel[] = [
  'Educación Inicial',
  'Educación Primaria',
  'Educación Secundaria',
  'Educación Superior',
  'Educación Técnico Profesional',
  'Educación Especial',
  'Educación Permanente de Jóvenes y Adultos',
  'Otras modalidades',
];

export const TUCUMAN_DEPARTMENTS: string[] = [
  'Burruyacú',
  'Capital',
  'Chicligasta',
  'Cruz Alta',
  'Famaillá',
  'Graneros',
  'Juan Bautista Alberdi',
  'La Cocha',
  'Leales',
  'Lules',
  'Monteros',
  'Río Chico',
  'Simoca',
  'Tafí del Valle',
  'Tafí Viejo',
  'Trancas',
  'Yerba Buena',
];

export const MODALITIES_LIST: string[] = [
  'Educación Común',
  'Educación Rural',
  'Educación Técnico Profesional',
  'Educación Artística',
  'Educación Especial',
  'Educación Permanente de Jóvenes y Adultos',
  'Educación Intercultural Bilingüe',
  'Educación Domiciliaria y Hospitalaria',
  'Formación Docente / Tecnicatura Superior',
];

export const TUCUMAN_ORIENTATIONS: string[] = [
  'Ciclo Básico',
  'Ciencias Sociales y Humanidades',
  'Economía y Administración',
  'Ciencias Naturales',
  'Agro y Ambiente',
  'Informática',
  'Arte',
  'Turismo',
  'Educación Física',
  'Comunicación',
  'Electromecánica',
  'Maestro Mayor de Obras',
];

export interface OfferingTemplateItem {
  courseOrder: number;
  courseName: string;
  division: string;
  cycle: string;
  orientation: string;
  shift: SchoolShift;
  capacity: number;
}

export interface LevelStructureMeta {
  unitSingular: string;
  unitPlural: string;
  divisionLabel: string;
  originSchoolLabel: string;
  cycleOptions: string[];
  orientationLabel: string;
  defaultTemplateKey: TemplateKey;
}

export const LEVEL_METADATA: Record<EducationLevel, LevelStructureMeta> = {
  'Educación Inicial': {
    unitSingular: 'Sala',
    unitPlural: 'Salas',
    divisionLabel: 'Sección',
    originSchoolLabel: 'Jardín / Institución anterior (si corresponde)',
    cycleOptions: ['Jardín Maternal', 'Jardín de Infantes'],
    orientationLabel: 'Propuesta / Trayecto',
    defaultTemplateKey: 'inicial',
  },
  'Educación Primaria': {
    unitSingular: 'Grado',
    unitPlural: 'Grados',
    divisionLabel: 'Sección / División',
    originSchoolLabel: 'Jardín de Infantes / Escuela de Procedencia',
    cycleOptions: ['Primer Ciclo', 'Segundo Ciclo'],
    orientationLabel: 'Modalidad / Trayecto',
    defaultTemplateKey: 'primaria',
  },
  'Educación Secundaria': {
    unitSingular: 'Año',
    unitPlural: 'Cursos / Años',
    divisionLabel: 'División',
    originSchoolLabel: 'Escuela Primaria / Establecimiento de Procedencia',
    cycleOptions: ['Ciclo Básico', 'Ciclo Orientado'],
    orientationLabel: 'Orientación',
    defaultTemplateKey: 'secundaria',
  },
  'Educación Superior': {
    unitSingular: 'Año / Período',
    unitPlural: 'Carreras y Años',
    divisionLabel: 'Comisión',
    originSchoolLabel: 'Escuela Secundaria de Egreso / Título Obtenido',
    cycleOptions: ['Tecnicatura Superior', 'Profesorado', 'Formación Continua'],
    orientationLabel: 'Carrera / Plan de Estudios',
    defaultTemplateKey: 'superior',
  },
  'Educación Técnico Profesional': {
    unitSingular: 'Año',
    unitPlural: 'Años Técnicos',
    divisionLabel: 'División',
    originSchoolLabel: 'Escuela Primaria / Técnica de Procedencia',
    cycleOptions: ['Ciclo Básico Técnico', 'Ciclo Superior Técnico'],
    orientationLabel: 'Especialidad Técnica',
    defaultTemplateKey: 'tecnica',
  },
  'Educación Especial': {
    unitSingular: 'Trayecto / Grupo',
    unitPlural: 'Propuestas y Trayectos',
    divisionLabel: 'Grupo / Sede',
    originSchoolLabel: 'Institución / Nivel de Procedencia',
    cycleOptions: ['Atención Temprana', 'Nivel Inicial Especial', 'Primaria Especial', 'Formación Integral', 'Apoyo a la Inclusión'],
    orientationLabel: 'Propuesta Pedagógica',
    defaultTemplateKey: 'especial',
  },
  'Educación Permanente de Jóvenes y Adultos': {
    unitSingular: 'Año / Módulo',
    unitPlural: 'Módulos y Años',
    divisionLabel: 'División / Comisión',
    originSchoolLabel: 'Establecimiento o Estudios Previos Acreditados',
    cycleOptions: ['Alfabetización', 'Formación Integral', 'Ciclo Básico Adultos', 'Ciclo Orientado Adultos'],
    orientationLabel: 'Orientación / Certificación',
    defaultTemplateKey: 'adultos',
  },
  'Otras modalidades': {
    unitSingular: 'Curso / Trayecto',
    unitPlural: 'Cursos y Trayectos',
    divisionLabel: 'División / Grupo',
    originSchoolLabel: 'Establecimiento de Procedencia',
    cycleOptions: ['Ciclo Inicial', 'Ciclo Intermedio', 'Ciclo Superior', 'Trayecto Único'],
    orientationLabel: 'Especialidad / Propuesta',
    defaultTemplateKey: 'personalizada',
  },
};

export function buildDefaultTemplateConfig(
  level: EducationLevel,
  overrideKey?: TemplateKey
): InstitutionTemplateConfig {
  const key = overrideKey ?? LEVEL_METADATA[level].defaultTemplateKey;

  if (key === 'los_bulacio_secundaria') {
    return {
      templateKey: 'los_bulacio_secundaria',
      formTitle: 'FICHA DE INSCRIPCIÓN — NIVEL SECUNDARIO',
      headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación',
      showParentBlocks: true,
      showTransportBlock: true,
      showRepeaterField: true,
      requiredDocs: [
        'Fotocopia de DNI',
        'Partida / Acta de Nacimiento',
        'Cert. de Primaria / Pase',
        'Ficha Médica / Vacunas',
        'Constancia de CUIL',
        'Foto Carnet 4×4',
      ],
      customFields: [],
    };
  }

  switch (key) {
    case 'inicial':
      return {
        templateKey: 'inicial',
        formTitle: 'FICHA DE INSCRIPCIÓN — EDUCACIÓN INICIAL',
        headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación · Dirección de Nivel Inicial',
        showParentBlocks: true,
        showTransportBlock: true,
        showRepeaterField: false,
        requiredDocs: [
          'Fotocopia de DNI del Niño/a',
          'Partida de Nacimiento',
          'Carnet de Vacunación al día',
          'Certificado de Salud / Bucodental',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ],
        customFields: [
          { key: 'personas_retiro', label: 'Personas autorizadas a retirar al niño/a (Nombre y DNI)', type: 'text' },
          { key: 'control_esfinteres', label: '¿Controla esfínteres?', type: 'yesno' },
          { key: 'pediatra_contacto', label: 'Pediatra / Centro de salud de referencia', type: 'text' },
        ],
      };
    case 'primaria':
      return {
        templateKey: 'primaria',
        formTitle: 'FICHA DE INSCRIPCIÓN — EDUCACIÓN PRIMARIA',
        headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación · Dirección de Nivel Primario',
        showParentBlocks: true,
        showTransportBlock: true,
        showRepeaterField: true,
        requiredDocs: [
          'Fotocopia de DNI',
          'Partida de Nacimiento',
          'Cert. Nivel Inicial / Pase Escolar',
          'Ficha Médica y Vacunas',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ],
        customFields: [
          { key: 'personas_retiro', label: 'Autorizados para retiro escolar', type: 'text' },
          { key: 'comedor_escolar', label: '¿Solicita copa de leche / comedor escolar?', type: 'yesno' },
        ],
      };
    case 'superior':
      return {
        templateKey: 'superior',
        formTitle: 'FICHA DE INSCRIPCIÓN — EDUCACIÓN SUPERIOR',
        headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación · Dirección de Educación Superior',
        showParentBlocks: false,
        showTransportBlock: false,
        showRepeaterField: false,
        requiredDocs: [
          'Fotocopia de DNI',
          'Partida de Nacimiento legalizada',
          'Título Secundario / Constancia en trámite',
          'Certificado de Aptitud Psicofísica',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ],
        customFields: [
          { key: 'titulo_secundario', label: 'Título secundario / Año de egreso', type: 'text' },
          { key: 'trabaja_actualmente', label: '¿Trabaja actualmente?', type: 'yesno' },
          { key: 'ocupacion_estudiante', label: 'Ocupación y horario laboral del estudiante', type: 'text' },
          { key: 'beca_progresar', label: '¿Percibe beca estudiantil (Progresar u otra)?', type: 'yesno' },
        ],
      };
    case 'tecnica':
      return {
        templateKey: 'tecnica',
        formTitle: 'FICHA DE INSCRIPCIÓN — EDUCACIÓN TÉCNICO PROFESIONAL',
        headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación · Educación Técnico Profesional',
        showParentBlocks: true,
        showTransportBlock: true,
        showRepeaterField: true,
        requiredDocs: [
          'Fotocopia de DNI',
          'Partida de Nacimiento',
          'Cert. Primaria / Analítico Parcial',
          'Ficha Médica / Aptitud Taller',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ],
        customFields: [
          { key: 'turno_taller', label: 'Contraturno de Taller / Prácticas', type: 'text' },
          { key: 'seguro_escolar', label: '¿Cobertura de seguro escolar al día?', type: 'yesno' },
        ],
      };
    case 'especial':
      return {
        templateKey: 'especial',
        formTitle: 'FICHA DE INSCRIPCIÓN — EDUCACIÓN ESPECIAL',
        headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación · Modalidad Educación Especial',
        showParentBlocks: true,
        showTransportBlock: true,
        showRepeaterField: false,
        requiredDocs: [
          'Fotocopia de DNI',
          'Partida de Nacimiento',
          'Informe Pedagógico / Pase',
          'Certificado Médico / CUD (si posee)',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ],
        customFields: [
          { key: 'posee_cud', label: '¿Posee Certificado Único de Discapacidad (CUD)?', type: 'yesno' },
          { key: 'apoyos_requeridos', label: 'Configuraciones de apoyo / Equipo terapéutico', type: 'text' },
          { key: 'escuela_inclusion', label: 'Escuela de nivel en proyecto de inclusión (si aplica)', type: 'text' },
        ],
      };
    case 'adultos':
      return {
        templateKey: 'adultos',
        formTitle: 'FICHA DE INSCRIPCIÓN — JÓVENES Y ADULTOS (EPJA)',
        headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación · Modalidad Jóvenes y Adultos',
        showParentBlocks: false,
        showTransportBlock: false,
        showRepeaterField: false,
        requiredDocs: [
          'Fotocopia de DNI',
          'Partida de Nacimiento',
          'Certificado de Estudios Previos / Pase',
          'Certificado de Salud',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ],
        customFields: [
          { key: 'trabaja_actualmente', label: '¿Trabaja actualmente?', type: 'yesno' },
          { key: 'ocupacion_estudiante', label: 'Actividad laboral / Rubro', type: 'text' },
          { key: 'ultimo_grado_aprobado', label: 'Último grado o año aprobado', type: 'text' },
        ],
      };
    case 'secundaria':
    case 'personalizada':
    default:
      return {
        templateKey: key,
        formTitle: `FICHA DE INSCRIPCIÓN — ${level.toUpperCase()}`,
        headerSubtitle: 'Gobierno de Tucumán — Ministerio de Educación',
        showParentBlocks: true,
        showTransportBlock: true,
        showRepeaterField: true,
        requiredDocs: [
          'Fotocopia de DNI',
          'Partida / Acta de Nacimiento',
          'Certificado de Estudios / Pase',
          'Ficha Médica / Vacunas',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ],
        customFields: [],
      };
  }
}

export function buildOfferingsTemplateForLevel(
  level: EducationLevel,
  orientedTrack: string = 'Ciencias Sociales y Humanidades',
  defaultShift: SchoolShift = 'Mañana',
  defaultCapacity: number = 30
): OfferingTemplateItem[] {
  switch (level) {
    case 'Educación Inicial':
      return [
        { courseOrder: 1, courseName: 'Sala de 3 años', division: 'A', cycle: 'Jardín de Infantes', orientation: 'Educación Inicial', shift: defaultShift, capacity: 22 },
        { courseOrder: 2, courseName: 'Sala de 4 años', division: 'A', cycle: 'Jardín de Infantes', orientation: 'Educación Inicial', shift: defaultShift, capacity: 25 },
        { courseOrder: 3, courseName: 'Sala de 5 años', division: 'A', cycle: 'Jardín de Infantes', orientation: 'Educación Inicial', shift: defaultShift, capacity: 25 },
      ];
    case 'Educación Primaria':
      return [1, 2, 3, 4, 5, 6].map((n) => ({
        courseOrder: n,
        courseName: `${n}.º Grado`,
        division: 'A',
        cycle: n <= 3 ? 'Primer Ciclo' : 'Segundo Ciclo',
        orientation: 'Educación Primaria Común',
        shift: defaultShift,
        capacity: defaultCapacity,
      }));
    case 'Educación Secundaria':
      return [1, 2, 3, 4, 5, 6].map((n) => ({
        courseOrder: n,
        courseName: `${n}.º Año`,
        division: 'A',
        cycle: n <= 3 ? 'Ciclo Básico' : 'Ciclo Orientado',
        orientation: n <= 3 ? 'Ciclo Básico' : orientedTrack,
        shift: defaultShift,
        capacity: defaultCapacity,
      }));
    case 'Educación Técnico Profesional':
      return [1, 2, 3, 4, 5, 6, 7].map((n) => ({
        courseOrder: n,
        courseName: `${n}.º Año`,
        division: 'A',
        cycle: n <= 3 ? 'Ciclo Básico Técnico' : 'Ciclo Superior Técnico',
        orientation: n <= 3 ? 'Ciclo Básico Técnico' : orientedTrack || 'Electromecánica',
        shift: defaultShift,
        capacity: defaultCapacity,
      }));
    case 'Educación Superior':
      return [1, 2, 3].map((n) => ({
        courseOrder: n,
        courseName: `${n}.º Año`,
        division: 'Com. 1',
        cycle: 'Tecnicatura Superior',
        orientation: orientedTrack || 'Tecnicatura Superior en Desarrollo de Software',
        shift: defaultShift === 'Mañana' ? 'Vespertino' : defaultShift,
        capacity: 40,
      }));
    case 'Educación Especial':
      return [
        { courseOrder: 1, courseName: 'Atención Temprana', division: 'Grupo A', cycle: 'Atención Temprana', orientation: 'Estimulación Temprana', shift: defaultShift, capacity: 12 },
        { courseOrder: 2, courseName: 'Trayecto Primario', division: 'Grupo A', cycle: 'Primaria Especial', orientation: 'Trayecto Integral', shift: defaultShift, capacity: 12 },
        { courseOrder: 3, courseName: 'Formación Integral', division: 'Grupo A', cycle: 'Formación Integral', orientation: 'Talleres Laborales', shift: defaultShift, capacity: 14 },
        { courseOrder: 4, courseName: 'Apoyo a la Inclusión', division: 'Sede', cycle: 'Apoyo a la Inclusión', orientation: 'Acompañamiento Escolar', shift: defaultShift, capacity: 20 },
      ];
    case 'Educación Permanente de Jóvenes y Adultos':
      return [
        { courseOrder: 1, courseName: '1.º Año EPJA', division: 'A', cycle: 'Ciclo Básico Adultos', orientation: 'Educación de Jóvenes y Adultos', shift: 'Noche', capacity: 30 },
        { courseOrder: 2, courseName: '2.º Año EPJA', division: 'A', cycle: 'Ciclo Orientado Adultos', orientation: orientedTrack || 'Economía y Administración', shift: 'Noche', capacity: 30 },
        { courseOrder: 3, courseName: '3.º Año EPJA', division: 'A', cycle: 'Ciclo Orientado Adultos', orientation: orientedTrack || 'Economía y Administración', shift: 'Noche', capacity: 30 },
      ];
    default:
      return [
        { courseOrder: 1, courseName: 'Trayecto 1', division: 'A', cycle: 'Trayecto Único', orientation: orientedTrack || 'Propuesta Institucional', shift: defaultShift, capacity: defaultCapacity },
      ];
  }
}

export function buildTucumanReferenceTemplate(
  orientedTrack: string = 'Ciencias Sociales y Humanidades',
  defaultShift: SchoolShift = 'Mañana',
  defaultCapacity: number = 35
): OfferingTemplateItem[] {
  return buildOfferingsTemplateForLevel('Educación Secundaria', orientedTrack, defaultShift, defaultCapacity);
}

export function getDefaultPermissionsForRole(role: UserRole): UserPermissions {
  switch (role) {
    case 'ADMINISTRADOR_GENERAL':
      return {
        canManageInstitutions: true,
        canManageUsers: true,
        canConfigureAcademic: true,
        canCreateEnrollments: true,
        canEditEnrollments: true,
        canDeleteEnrollments: true,
        canGeneratePdf: true,
        canExportExcel: true,
        canViewAudit: true,
      };
    case 'ADMINISTRADOR_INSTITUCIONAL':
      return {
        canManageInstitutions: false,
        canManageUsers: true,
        canConfigureAcademic: true,
        canCreateEnrollments: true,
        canEditEnrollments: true,
        canDeleteEnrollments: true,
        canGeneratePdf: true,
        canExportExcel: true,
        canViewAudit: true,
      };
    case 'PERSONAL_ADMINISTRATIVO':
      return {
        canManageInstitutions: false,
        canManageUsers: false,
        canConfigureAcademic: false,
        canCreateEnrollments: true,
        canEditEnrollments: true,
        canDeleteEnrollments: false,
        canGeneratePdf: true,
        canExportExcel: true,
        canViewAudit: false,
      };
    case 'CONSULTA':
    default:
      return {
        canManageInstitutions: false,
        canManageUsers: false,
        canConfigureAcademic: false,
        canCreateEnrollments: false,
        canEditEnrollments: false,
        canDeleteEnrollments: false,
        canGeneratePdf: true,
        canExportExcel: false,
        canViewAudit: false,
      };
  }
}

export function formatRoleLabel(role: UserRole): string {
  switch (role) {
    case 'ADMINISTRADOR_GENERAL':
      return 'Administrador General';
    case 'ADMINISTRADOR_INSTITUCIONAL':
      return 'Administrador Institucional';
    case 'PERSONAL_ADMINISTRATIVO':
      return 'Personal Administrativo';
    case 'CONSULTA':
      return 'Consulta (Solo lectura)';
    default:
      return role;
  }
}

export function formatYearStatus(status: string): string {
  switch (status) {
    case 'abierto':
      return 'Abierto';
    case 'planificacion':
      return 'En planificación';
    case 'cerrado':
      return 'Cerrado';
    default:
      return status;
  }
}

export function formatCourseLabel(courseName: string, division: string): string {
  return `${courseName} "${division}"`;
}

/**
 * Safely validates and normalizes an uploaded PNG, JPG, or SVG institutional logo
 * into a compact, XSS-free PNG data URL (max 256x256, <= 180KB) suitable for
 * SQLite persistence, HTML <img>, and jsPDF addImage().
 */
export async function processUploadedLogoFile(file: File): Promise<string> {
  const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml'];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const allowedExts = ['png', 'jpg', 'jpeg', 'svg'];

  if (!allowedMimes.includes(file.type) && !allowedExts.includes(ext)) {
    throw new Error('Formato no admitido. Cargá una imagen en formato PNG, JPG o SVG.');
  }

  if (file.size > 2 * 1024 * 1024) {
    throw new Error('El archivo supera el tamaño máximo permitido (2 MB).');
  }

  let objectUrl: string;

  if (file.type === 'image/svg+xml' || ext === 'svg') {
    const rawSvg = await file.text();
    // Strip active script content and event handlers from SVG before rasterizing
    const cleanedSvg = rawSvg
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '');
    if (!/<svg[\s>]/i.test(cleanedSvg)) {
      throw new Error('El archivo SVG no tiene una estructura válida.');
    }
    const safeBlob = new Blob([cleanedSvg], { type: 'image/svg+xml;charset=utf-8' });
    objectUrl = URL.createObjectURL(safeBlob);
  } else {
    objectUrl = URL.createObjectURL(file);
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const maxDim = 240;
    const ratio = Math.min(maxDim / (img.width || maxDim), maxDim / (img.height || maxDim), 1);
    const w = Math.max(1, Math.round((img.width || maxDim) * ratio));
    const h = Math.max(1, Math.round((img.height || maxDim) * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo procesar el logotipo en el navegador.');

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 180000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    }
    if (dataUrl.length > 210000) {
      throw new Error('La imagen resultante es demasiado pesada. Probá con un archivo más liviano.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

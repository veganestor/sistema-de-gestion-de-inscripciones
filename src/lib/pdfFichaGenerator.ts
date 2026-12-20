import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import {
  buildDefaultTemplateConfig,
  formatShiftLabel,
  LEVEL_METADATA,
  type LevelStructureMeta,
} from './tucumanTemplates';
import {
  createEmptyExtendedInfo,
  type EducationLevel,
  type Enrollment,
  type Institution,
  type InstitutionTemplateConfig,
  type ParentInfo,
  type Student,
  type TimestampLike,
  type YesNoUnknown,
} from '../types/school';

export interface ResolvedCustomField {
  key: string;
  label: string;
  type: 'text' | 'yesno';
  value: string;
}

export interface ResolvedFichaData {
  // Institution identity
  schoolName: string;
  institutionShortName: string;
  educationLevel: EducationLevel;
  modality: string;
  schoolAddress: string;
  schoolLocality: string;
  schoolDepartment: string;
  schoolProvince: string;
  schoolCue: string;
  schoolPhone: string;
  schoolEmail: string;
  directorName: string;
  viceDirectorName: string;
  logoDataUrl: string;
  templateConfig: InstitutionTemplateConfig;
  levelMeta: LevelStructureMeta;

  // Enrollment metadata & traceability
  year: number;
  enrollmentNumber: string;
  permanentCode: string;
  enrollmentDateFormatted: string;
  createdByName: string;
  createdAtFormatted: string;
  updatedByName: string;
  updatedAtFormatted: string;

  // Academic placement
  courseOrder: number;
  courseName: string;
  division: string;
  cycle: string;
  orientation: string;
  shift: string;
  enrollmentType: string;
  status: string;
  originSchool: string;
  isRepeater: YesNoUnknown;
  observations: string;

  // Student personal
  lastName: string;
  firstName: string;
  dni: string;
  birthDateFormatted: string;
  ageText: string;
  gender: string;
  birthPlace: string;
  nationality: string;
  address: string;
  locality: string;
  phone: string;
  email: string;
  hasHealthInsurance: YesNoUnknown;
  healthInsurance: string;
  medicalNotes: string;

  // Transport & siblings
  distanceToSchool: string;
  transportMode: string;
  hasSiblingsInSchool: YesNoUnknown;
  siblingsDetail: string;

  // Docs (Presentado vs Pendiente)
  docs: {
    label: string;
    presented: boolean;
  }[];

  // Level-specific custom fields
  customFields: ResolvedCustomField[];

  // Guardian / Emergency contact
  guardianName: string;
  guardianRelation: string;
  guardianDni: string;
  guardianPhone: string;
  guardianAltPhone: string;
  guardianEmail: string;

  // Mother & Father
  mother: ParentInfo;
  father: ParentInfo;
}

export function formatIsoDateAr(iso?: string): string {
  if (!iso) return '';
  const trimmed = iso.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return trimmed;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatTimestampAr(ts?: TimestampLike | Date): string {
  if (!ts) return '';
  let d: Date | null = null;
  if (ts instanceof Date) {
    d = ts;
  } else if (typeof ts === 'string') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  } else if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    d = (ts as { toDate: () => Date }).toDate();
  }
  if (!d || Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

export function calculateAge(birthDateIso?: string, referenceYear?: number): string {
  if (!birthDateIso) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDateIso.trim());
  if (!match) return '';
  const bYear = Number(match[1]);
  const bMonth = Number(match[2]);
  const bDay = Number(match[3]);
  const now = new Date();
  const refYear = referenceYear && referenceYear > now.getFullYear() ? referenceYear : now.getFullYear();
  const refMonth = referenceYear && referenceYear > now.getFullYear() ? 3 : now.getMonth() + 1;
  const refDay = referenceYear && referenceYear > now.getFullYear() ? 1 : now.getDate();

  let age = refYear - bYear;
  if (refMonth < bMonth || (refMonth === bMonth && refDay < bDay)) {
    age -= 1;
  }
  if (age < 0 || age > 99) return '';
  return `${age} años`;
}

function sanitizeFilenamePart(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

/**
 * Generates an organized filename WITHOUT exposing DNI or CUIL.
 * Example: 2027_1A_APELLIDO_NOMBRE.pdf
 */
export function buildFichaFileName(enrollment: Enrollment, student?: Student): string {
  const courseCode = `${enrollment.courseOrder}${sanitizeFilenamePart(enrollment.division || 'U')}`;
  const last = sanitizeFilenamePart(student?.lastName || enrollment.studentLastName || 'ALUMNO');
  const first = sanitizeFilenamePart(student?.firstName || enrollment.studentFirstName || 'SIN_NOMBRE');
  return `${enrollment.year}_${courseCode}_${last}_${first}.pdf`;
}

/**
 * Always resolves live data directly from SQLite Student + Enrollment + Institution
 * so any update immediately reflects in the next generated PDF. Never invents data.
 */
export function resolveFichaData(params: {
  enrollment: Enrollment;
  student?: Student | null;
  institution: Institution | null;
}): ResolvedFichaData {
  const { enrollment, student, institution } = params;
  const ext = student?.extendedInfo ?? createEmptyExtendedInfo();
  const educationLevel: EducationLevel = institution?.educationLevel || 'Educación Secundaria';
  const templateConfig =
    institution?.templateConfig || buildDefaultTemplateConfig(educationLevel);
  const levelMeta = LEVEL_METADATA[educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const lastName = (student?.lastName || enrollment.studentLastName || '').trim();
  const firstName = (student?.firstName || enrollment.studentFirstName || '').trim();
  const dni = (student?.dni || enrollment.studentDni || '').trim();
  const address = (student?.address || enrollment.snapshotAddress || '').trim();
  const locality = (student?.locality || enrollment.snapshotLocality || '').trim();
  const phone = (student?.phone || enrollment.snapshotPhone || '').trim();
  const guardianName = (student?.guardianName || enrollment.snapshotGuardianName || '').trim();
  const guardianRelation = (
    student?.guardianRelation ||
    enrollment.snapshotGuardianRelation ||
    ''
  ).trim();
  const guardianDni = (student?.guardianDni || enrollment.snapshotGuardianDni || '').trim();
  const guardianPhone = (student?.guardianPhone || enrollment.snapshotGuardianPhone || '').trim();

  const healthInsurance = (student?.healthInsurance || '').trim();
  const hasHealthInsurance: YesNoUnknown =
    ext.hasHealthInsurance === 'si' || ext.hasHealthInsurance === 'no'
      ? ext.hasHealthInsurance
      : healthInsurance
        ? 'si'
        : '';

  const isRepeater: YesNoUnknown =
    enrollment.isRepeater === true || enrollment.enrollmentType === 'Repitente'
      ? 'si'
      : enrollment.isRepeater === false ||
          enrollment.enrollmentType === 'Ingresante' ||
          enrollment.enrollmentType === 'Reinscripción' ||
          enrollment.enrollmentType === 'Pase'
        ? 'no'
        : '';

  const docLabels =
    templateConfig.requiredDocs && templateConfig.requiredDocs.length >= 6
      ? templateConfig.requiredDocs
      : [
          'Fotocopia de DNI',
          'Partida / Acta de Nacimiento',
          'Certificado de Estudios / Pase',
          'Ficha Médica / Vacunas',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ];

  const docFlags = [
    Boolean(enrollment.docDni),
    Boolean(enrollment.docBirthCert),
    Boolean(enrollment.docSchoolCert),
    Boolean(enrollment.docMedical),
    Boolean(enrollment.docCuil),
    Boolean(enrollment.docPhoto),
  ];

  const docs = docLabels.slice(0, 6).map((label, idx) => ({
    label,
    presented: docFlags[idx] ?? false,
  }));

  const customValues = ext.customValues || {};
  const customFields: ResolvedCustomField[] = (templateConfig.customFields || []).map((cf) => ({
    key: cf.key,
    label: cf.label,
    type: cf.type,
    value: (customValues[cf.key] || '').trim(),
  }));

  const enrollmentNumber =
    enrollment.enrollmentNumber || `INS-${enrollment.year}-${enrollment.studentPermanentCode}`;

  return {
    schoolName: (institution?.officialName || 'Institución Educativa').trim(),
    institutionShortName: (institution?.shortName || 'INST').trim(),
    educationLevel,
    modality: (institution?.modality || '').trim(),
    schoolAddress: (institution?.address || '').trim(),
    schoolLocality: (institution?.locality || '').trim(),
    schoolDepartment: (institution?.department || '').trim(),
    schoolProvince: (institution?.province || 'Tucumán').trim(),
    schoolCue: (institution?.cue || '').trim(),
    schoolPhone: (institution?.phone || '').trim(),
    schoolEmail: (institution?.email || '').trim(),
    directorName: (institution?.directorName || '').trim(),
    viceDirectorName: (institution?.viceDirectorName || '').trim(),
    logoDataUrl: (institution?.logoDataUrl || '').trim(),
    templateConfig,
    levelMeta,
    year: enrollment.year,
    enrollmentNumber,
    permanentCode: enrollment.studentPermanentCode,
    enrollmentDateFormatted: formatIsoDateAr(enrollment.enrollmentDate),
    createdByName: (enrollment.createdByName || '').trim(),
    createdAtFormatted: formatTimestampAr(enrollment.createdAt),
    updatedByName: (enrollment.updatedByName || '').trim(),
    updatedAtFormatted: formatTimestampAr(enrollment.updatedAt),
    courseOrder: enrollment.courseOrder,
    courseName: enrollment.courseName,
    division: enrollment.division,
    cycle: enrollment.cycle,
    orientation: enrollment.orientation,
    shift: formatShiftLabel(enrollment.shift),
    enrollmentType: enrollment.enrollmentType,
    status: enrollment.status,
    originSchool: (student?.originSchool || '').trim(),
    isRepeater,
    observations: (enrollment.observations || '').trim(),
    lastName,
    firstName,
    dni,
    birthDateFormatted: formatIsoDateAr(student?.birthDate),
    ageText: calculateAge(student?.birthDate, enrollment.year),
    gender: (student?.gender || '').trim(),
    birthPlace: (ext.birthPlace || '').trim(),
    nationality: (student?.nationality || '').trim(),
    address,
    locality,
    phone,
    email: (student?.email || '').trim(),
    hasHealthInsurance,
    healthInsurance,
    medicalNotes: (student?.medicalNotes || '').trim(),
    distanceToSchool: (ext.distanceToSchool || '').trim(),
    transportMode: (ext.transportMode || '').trim(),
    hasSiblingsInSchool: ext.hasSiblingsInSchool || '',
    siblingsDetail: (ext.siblingsDetail || '').trim(),
    docs,
    customFields,
    guardianName,
    guardianRelation,
    guardianDni,
    guardianPhone,
    guardianAltPhone: (student?.guardianAltPhone || '').trim(),
    guardianEmail: (ext.guardianEmail || student?.email || '').trim(),
    mother: ext.mother,
    father: ext.father,
  };
}

// ============================================================================
// VECTOR PDF RENDERING HELPERS (A4: 210mm x 297mm)
// ============================================================================
const PAGE_W = 210;
const MARGIN = 12;
const CONTENT_W = PAGE_W - MARGIN * 2; // 186mm

const NAVY: [number, number, number] = [15, 61, 110];
const CELESTE: [number, number, number] = [116, 172, 223];
const INK: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [71, 85, 105];
const BORDER: [number, number, number] = [100, 116, 139];
const LIGHT_BG: [number, number, number] = [241, 245, 249];

function drawInstitutionLogoOrCrest(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  logoDataUrl: string,
  shortName: string
) {
  if (logoDataUrl && /^data:image\/(png|jpeg);base64,/.test(logoDataUrl)) {
    try {
      const format = logoDataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
      const props = doc.getImageProperties(logoDataUrl);
      const ratio = Math.min(w / (props.width || w), h / (props.height || h));
      const drawW = (props.width || w) * ratio;
      const drawH = (props.height || h) * ratio;
      const offsetX = x + (w - drawW) / 2;
      const offsetY = y + (h - drawH) / 2;
      doc.addImage(logoDataUrl, format, offsetX, offsetY, drawW, drawH);
      return;
    } catch {
      // Fallback to heraldic crest if image fails
    }
  }

  // Fallback heraldic vector shield with institutional monogram
  const cx = x + w / 2;
  const topY = y;
  const midY = y + h * 0.62;
  const botY = y + h;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.55);

  doc.lines(
    [
      [w, 0],
      [0, midY - topY],
      [-w / 2, botY - midY],
      [-w / 2, -(botY - midY)],
      [0, -(midY - topY)],
    ],
    x,
    topY,
    [1, 1],
    'FD',
    true
  );

  doc.setFillColor(...CELESTE);
  doc.rect(x + 0.5, topY + 0.5, w - 1, h * 0.24, 'F');
  doc.setFillColor(...NAVY);
  doc.rect(x + 0.5, topY + h * 0.24, w - 1, 0.7, 'F');

  const bookY = topY + h * 0.42;
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.35);
  doc.line(cx, bookY, cx, bookY + 4.2);
  doc.line(cx, bookY + 0.4, cx - 4.4, bookY - 0.3);
  doc.line(cx, bookY + 0.4, cx + 4.4, bookY - 0.3);
  doc.line(cx - 4.4, bookY - 0.3, cx - 4.4, bookY + 3.6);
  doc.line(cx + 4.4, bookY - 0.3, cx + 4.4, bookY + 3.6);
  doc.line(cx, bookY + 4.2, cx - 4.4, bookY + 3.6);
  doc.line(cx, bookY + 4.2, cx + 4.4, bookY + 3.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.2);
  doc.setTextColor(...NAVY);
  const monogram = (shortName || 'INST').slice(0, 7).toUpperCase();
  doc.text(monogram, cx, topY + h * 0.82, { align: 'center' });

  doc.setFillColor(255, 255, 255);
  doc.circle(cx, topY + h * 0.125, 1.4, 'F');
}

function drawSectionHeader(doc: jsPDF, y: number, title: string): number {
  doc.setFillColor(...NAVY);
  doc.rect(MARGIN, y, CONTENT_W, 5.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(255, 255, 255);
  doc.text(title.toUpperCase(), MARGIN + 2.5, y + 3.8);
  return y + 5.4;
}

function drawFieldBox(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  opts?: { multiLine?: boolean; mono?: boolean }
) {
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  doc.rect(x, y, w, h, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(...MUTED);
  doc.text(label.toUpperCase(), x + 1.8, y + 3.0);

  if (value && value.trim().length > 0) {
    doc.setFont(opts?.mono ? 'courier' : 'helvetica', 'normal');
    doc.setFontSize(8.1);
    doc.setTextColor(...INK);
    const maxW = w - 3.6;
    const lines = doc.splitTextToSize(value.trim(), maxW) as string[];
    const maxLines = opts?.multiLine ? Math.max(1, Math.floor((h - 4.0) / 3.4)) : 1;
    const clipped = lines.slice(0, maxLines);
    doc.text(clipped, x + 1.8, y + 6.7);
  }
}

function drawCheckbox(doc: jsPDF, x: number, y: number, checked: boolean, label: string) {
  const size = 3.0;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.28);
  doc.rect(x, y - size + 0.5, size, size, 'S');
  if (checked) {
    doc.setLineWidth(0.45);
    doc.line(x + 0.5, y - size + 1.0, x + size - 0.5, y);
    doc.line(x + size - 0.5, y - size + 1.0, x + 0.5, y);
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...INK);
  doc.text(label, x + size + 1.3, y + 0.1);
}

function drawYesNoBox(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  val: YesNoUnknown
) {
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  doc.rect(x, y, w, h, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(...MUTED);
  doc.text(label.toUpperCase(), x + 1.8, y + 3.0);

  drawCheckbox(doc, x + 2.2, y + 7.0, val === 'si', 'Sí');
  drawCheckbox(doc, x + 15.5, y + 7.0, val === 'no', 'No');
}

function drawParentSection(doc: jsPDF, startY: number, title: string, parent: ParentInfo): number {
  let y = drawSectionHeader(doc, startY, title);
  const rowH = 9.0;

  drawFieldBox(doc, MARGIN, y, 134, rowH, 'Apellido y Nombre', parent.fullName);
  drawFieldBox(doc, MARGIN + 134, y, 52, rowH, 'D.N.I.', parent.dni, { mono: true });
  y += rowH;

  drawFieldBox(doc, MARGIN, y, 42, rowH, 'Fecha de Nacimiento', formatIsoDateAr(parent.birthDate), {
    mono: true,
  });
  drawFieldBox(doc, MARGIN + 42, y, 48, rowH, 'Teléfono / Celular', parent.phone, { mono: true });
  drawFieldBox(doc, MARGIN + 90, y, 96, rowH, 'Domicilio', parent.address);
  y += rowH;

  const eduH = 11.6;
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  doc.rect(MARGIN, y, CONTENT_W, eduH, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(...MUTED);
  doc.text('ESCOLARIDAD ALCANZADA', MARGIN + 1.8, y + 3.0);

  const eduVal = parent.education.toLowerCase();
  const eduOptions = [
    { label: 'Primaria Inc.', match: 'primaria incompleta' },
    { label: 'Primaria Comp.', match: 'primaria completa' },
    { label: 'Secundaria Inc.', match: 'secundaria incompleta' },
    { label: 'Secundaria Comp.', match: 'secundaria completa' },
    { label: 'Terciario / Univ.', match: 'terciario' },
  ];
  let cx = MARGIN + 2.2;
  for (const opt of eduOptions) {
    const isChecked =
      eduVal !== '' &&
      (eduVal.includes(opt.match) || (opt.match === 'terciario' && eduVal.includes('universit')));
    drawCheckbox(doc, cx, y + 8.8, isChecked, opt.label);
    cx += 36.2;
  }
  y += eduH;

  drawFieldBox(doc, MARGIN, y, 93, rowH, 'Ocupación / Oficio / Profesión', parent.occupation);
  drawFieldBox(doc, MARGIN + 93, y, 93, rowH, 'Situación Laboral', parent.employmentStatus);
  y += rowH;

  drawYesNoBox(doc, MARGIN, y, 46, rowH, '¿Percibe Planes Sociales?', parent.socialPlan);
  drawFieldBox(doc, MARGIN + 46, y, 86, rowH, '¿Cuál plan social?', parent.socialPlanDetail);
  drawYesNoBox(doc, MARGIN + 132, y, 54, rowH, 'Asignación Univ. por Hijo (AUH)', parent.auh);
  y += rowH;

  return y;
}

function drawCustomFieldsSection(
  doc: jsPDF,
  startY: number,
  title: string,
  customFields: ResolvedCustomField[]
): number {
  if (customFields.length === 0) return startY;
  let y = drawSectionHeader(doc, startY, title);
  const rowH = 9.0;
  for (let i = 0; i < customFields.length; i += 2) {
    const left = customFields[i];
    const right = customFields[i + 1];
    const leftW = right ? CONTENT_W / 2 : CONTENT_W;
    if (left.type === 'yesno') {
      drawYesNoBox(doc, MARGIN, y, leftW, rowH, left.label, (left.value as YesNoUnknown) || '');
    } else {
      drawFieldBox(doc, MARGIN, y, leftW, rowH, left.label, left.value);
    }
    if (right) {
      if (right.type === 'yesno') {
        drawYesNoBox(doc, MARGIN + leftW, y, leftW, rowH, right.label, (right.value as YesNoUnknown) || '');
      } else {
        drawFieldBox(doc, MARGIN + leftW, y, leftW, rowH, right.label, right.value);
      }
    }
    y += rowH;
  }
  return y;
}

function drawTraceabilityFooter(doc: jsPDF, data: ResolvedFichaData, pageNum: number, totalPages: number) {
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.2);
  doc.line(MARGIN, 282, PAGE_W - MARGIN, 282);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...MUTED);

  const registradoPor = data.createdByName || 'Secretaría Institucional';
  const fechaCarga = data.createdAtFormatted || data.enrollmentDateFormatted || '—';
  const leftLine1 = `Registrado por: ${registradoPor}  |  Fecha y hora: ${fechaCarga}  |  N.º de Inscripción: ${data.enrollmentNumber}`;
  doc.text(leftLine1, MARGIN, 286);

  const instMeta = [
    data.schoolName,
    data.educationLevel,
    data.schoolCue ? `CUE ${data.schoolCue}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  doc.setFontSize(6.2);
  doc.text(instMeta, MARGIN, 289.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text(`Página ${pageNum} de ${totalPages}`, PAGE_W - MARGIN, 286, { align: 'right' });
}

/**
 * Generates an official 2-page A4 institutional PDF document adapted to the institution's
 * configured educational level and template, preserving the Escuela Secundaria de Los Bulacio
 * reference form when templateKey === 'los_bulacio_secundaria'.
 */
export function buildFichaPdfDocument(data: ResolvedFichaData): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const tc = data.templateConfig;
  const meta = data.levelMeta;

  // ===========================================================================
  // PAGE 1 — IDENTIDAD INSTITUCIONAL, DATOS DEL ALUMNO, DOCUMENTACIÓN Y TUTOR
  // ===========================================================================
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.5);
  doc.rect(MARGIN, 9.5, CONTENT_W, 27, 'S');

  // Uploaded Logo or Vector Shield on left
  drawInstitutionLogoOrCrest(
    doc,
    MARGIN + 3,
    12,
    18,
    22,
    data.logoDataUrl,
    data.institutionShortName
  );

  // Ministry & Institution identification center
  const centerX = MARGIN + 24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...NAVY);
  const subtitle = (tc.headerSubtitle || 'GOBIERNO DE TUCUMÁN — MINISTERIO DE EDUCACIÓN').toUpperCase();
  const subLines = doc.splitTextToSize(subtitle, 108) as string[];
  doc.text(subLines[0] || '', centerX, 14.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...INK);
  const schoolLines = doc.splitTextToSize(data.schoolName.toUpperCase(), 108) as string[];
  doc.text(schoolLines.slice(0, 2), centerX, 19.2);

  const infoY = schoolLines.length > 1 ? 26.8 : 24.4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...NAVY);
  const levelLine = [data.educationLevel, data.modality].filter(Boolean).join(' · ');
  doc.text(levelLine, centerX, infoY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...MUTED);
  const locParts = [data.schoolAddress, data.schoolLocality, data.schoolDepartment, data.schoolProvince].filter(Boolean);
  const addrWrapped = doc.splitTextToSize(locParts.join(' · '), 108) as string[];
  doc.text(addrWrapped[0] || '', centerX, infoY + 3.6);

  const contactParts = [
    data.schoolCue ? `C.U.E.: ${data.schoolCue}` : '',
    data.schoolPhone ? `Tel.: ${data.schoolPhone}` : '',
    data.directorName ? `Dir.: ${data.directorName}` : '',
  ].filter(Boolean);
  if (contactParts.length > 0) {
    const contactWrapped = doc.splitTextToSize(contactParts.join('  |  '), 108) as string[];
    doc.text(contactWrapped[0] || '', centerX, infoY + 7.0);
  }

  // Right framed official Ficha & Year box
  const rightBoxX = MARGIN + 134;
  doc.setFillColor(...LIGHT_BG);
  doc.rect(rightBoxX, 9.5, 52, 27, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...NAVY);
  doc.text('FICHA DE INSCRIPCIÓN', rightBoxX + 26, 14.5, { align: 'center' });
  doc.setFontSize(11.5);
  doc.text(`CICLO ${data.year}`, rightBoxX + 26, 20.5, { align: 'center' });
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...INK);
  doc.text(data.enrollmentNumber, rightBoxX + 26, 25.5, { align: 'center' });
  doc.setFontSize(6.8);
  doc.text(`Legajo: ${data.permanentCode}`, rightBoxX + 26, 29.8, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...MUTED);
  doc.text(`Fecha: ${data.enrollmentDateFormatted || '____/____/______'}`, rightBoxX + 26, 33.8, {
    align: 'center',
  });

  // SECTION 1: DATOS ACADÉMICOS
  let y = 39.5;
  let secNum = 1;
  y = drawSectionHeader(doc, y, `${secNum++}. Datos Académicos de la Inscripción — ${data.educationLevel}`);
  const rowH = 8.8;

  drawFieldBox(doc, MARGIN, y, 42, rowH, meta.unitSingular, data.courseName);
  drawFieldBox(doc, MARGIN + 42, y, 26, rowH, meta.divisionLabel, data.division);
  drawFieldBox(doc, MARGIN + 68, y, 36, rowH, 'Turno', data.shift);
  drawFieldBox(doc, MARGIN + 104, y, 82, rowH, `Ciclo y ${meta.orientationLabel}`, `${data.cycle} — ${data.orientation}`);
  y += rowH;

  if (tc.showRepeaterField) {
    drawFieldBox(doc, MARGIN, y, 104, rowH, meta.originSchoolLabel, data.originSchool);
    drawFieldBox(doc, MARGIN + 104, y, 40, rowH, 'Condición', data.enrollmentType);
    drawYesNoBox(doc, MARGIN + 144, y, 42, rowH, '¿Es Repitente?', data.isRepeater);
  } else {
    drawFieldBox(doc, MARGIN, y, 126, rowH, meta.originSchoolLabel, data.originSchool);
    drawFieldBox(doc, MARGIN + 126, y, 60, rowH, 'Condición de Inscripción', data.enrollmentType);
  }
  y += rowH + 2.8;

  // SECTION 2: DATOS PERSONALES
  y = drawSectionHeader(doc, y, `${secNum++}. Datos Personales y de Nacimiento del Estudiante`);

  drawFieldBox(doc, MARGIN, y, 93, rowH, 'Apellido/s', data.lastName.toUpperCase());
  drawFieldBox(doc, MARGIN + 93, y, 93, rowH, 'Nombre/s', data.firstName);
  y += rowH;

  drawFieldBox(doc, MARGIN, y, 48, rowH, 'D.N.I.', data.dni, { mono: true });
  drawFieldBox(doc, MARGIN + 48, y, 48, rowH, 'Fecha de Nacimiento', data.birthDateFormatted, {
    mono: true,
  });
  drawFieldBox(doc, MARGIN + 96, y, 36, rowH, 'Edad', data.ageText);
  drawFieldBox(doc, MARGIN + 132, y, 54, rowH, 'Género / Sexo', data.gender);
  y += rowH;

  drawFieldBox(doc, MARGIN, y, 120, rowH, 'Lugar de Nacimiento (Localidad / Provincia)', data.birthPlace);
  drawFieldBox(doc, MARGIN + 120, y, 66, rowH, 'Nacionalidad', data.nationality);
  y += rowH;

  drawFieldBox(doc, MARGIN, y, 120, 10.2, 'Domicilio Actual (Calle, N.º / Barrio / Ruta)', data.address, {
    multiLine: true,
  });
  drawFieldBox(doc, MARGIN + 120, y, 66, 10.2, 'Localidad', data.locality);
  y += 10.2;

  drawYesNoBox(doc, MARGIN, y, 44, rowH, '¿Tiene Obra Social?', data.hasHealthInsurance);
  drawFieldBox(doc, MARGIN + 44, y, 68, rowH, 'Nombre de Obra Social', data.healthInsurance);
  drawFieldBox(doc, MARGIN + 112, y, 74, rowH, 'Observaciones Médicas / Alergias', data.medicalNotes);
  y += rowH + 2.8;

  // SECTION 3 (OPTIONAL): TRASLADO Y HERMANOS
  if (tc.showTransportBlock) {
    y = drawSectionHeader(doc, y, `${secNum++}. Traslado y Hermanos en la Institución`);
    drawFieldBox(doc, MARGIN, y, 62, rowH, 'Distancia del Domicilio a la Institución', data.distanceToSchool);
    drawFieldBox(doc, MARGIN + 62, y, 62, rowH, 'Medio de Transporte Habitual', data.transportMode);
    drawYesNoBox(doc, MARGIN + 124, y, 62, rowH, '¿Hermanos en esta Institución?', data.hasSiblingsInSchool);
    y += rowH;
    drawFieldBox(
      doc,
      MARGIN,
      y,
      CONTENT_W,
      9.0,
      `Detalle de Hermanos en la Institución (Apellido, Nombre y ${meta.unitSingular})`,
      data.siblingsDetail
    );
    y += 9.0 + 2.8;
  }

  // SECTION: DOCUMENTACIÓN PRESENTADA
  y = drawSectionHeader(doc, y, `${secNum++}. Control de Documentación Presentada`);

  const docRowH = 7.2;
  const colW = CONTENT_W / 2;
  for (let i = 0; i < data.docs.length; i += 2) {
    const leftDoc = data.docs[i];
    const rightDoc = data.docs[i + 1];

    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.22);
    doc.rect(MARGIN, y, colW, docRowH, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(...INK);
    doc.text(leftDoc.label.slice(0, 34), MARGIN + 2, y + 4.7);
    drawCheckbox(doc, MARGIN + 47, y + 4.7, leftDoc.presented, 'Presentado');
    drawCheckbox(doc, MARGIN + 71, y + 4.7, !leftDoc.presented, 'Pendiente');

    if (rightDoc) {
      doc.rect(MARGIN + colW, y, colW, docRowH, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...INK);
      doc.text(rightDoc.label.slice(0, 34), MARGIN + colW + 2, y + 4.7);
      drawCheckbox(doc, MARGIN + colW + 47, y + 4.7, rightDoc.presented, 'Presentado');
      drawCheckbox(doc, MARGIN + colW + 71, y + 4.7, !rightDoc.presented, 'Pendiente');
    }
    y += docRowH;
  }

  drawFieldBox(doc, MARGIN, y, CONTENT_W, 10.5, 'Observaciones de Secretaría / Documentación Adeudada', data.observations, {
    multiLine: true,
  });
  y += 10.5 + 2.8;

  // SECTION: TUTOR / CONTACTO RESPONSABLE
  const guardianTitle = tc.showParentBlocks
    ? `${secNum++}. Datos del Tutor / Adulto Responsable`
    : `${secNum++}. Datos de Contacto y Referente de Emergencia`;
  y = drawSectionHeader(doc, y, guardianTitle);

  drawFieldBox(doc, MARGIN, y, 126, rowH, tc.showParentBlocks ? 'Apellido y Nombre del Tutor Responsable' : 'Nombre del Contacto de Emergencia', data.guardianName);
  drawFieldBox(doc, MARGIN + 126, y, 60, rowH, 'Vínculo / Parentesco', data.guardianRelation);
  y += rowH;

  drawFieldBox(doc, MARGIN, y, 52, rowH, 'D.N.I.', data.guardianDni, { mono: true });
  drawFieldBox(doc, MARGIN + 52, y, 67, rowH, 'Teléfono Principal', data.guardianPhone, { mono: true });
  drawFieldBox(doc, MARGIN + 119, y, 67, rowH, 'Teléfono Alternativo', data.guardianAltPhone || data.phone, {
    mono: true,
  });
  y += rowH;

  drawFieldBox(doc, MARGIN, y, 108, rowH, 'Correo Electrónico de Contacto', data.guardianEmail);
  drawFieldBox(doc, MARGIN + 108, y, 78, rowH, 'Teléfono del Estudiante', data.phone, { mono: true });

  drawTraceabilityFooter(doc, data, 1, 2);

  // ===========================================================================
  // PAGE 2 — GRUPO FAMILIAR / CAMPOS DEL NIVEL Y FIRMAS MANUSCRITAS
  // ===========================================================================
  doc.addPage('a4', 'portrait');

  // Compact institutional top bar on Page 2
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.45);
  doc.rect(MARGIN, 10, CONTENT_W, 14.5, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.3);
  doc.setTextColor(...NAVY);
  doc.text(
    `${(tc.headerSubtitle || 'GOBIERNO DE TUCUMÁN — MINISTERIO DE EDUCACIÓN').toUpperCase()} · ${data.schoolName.toUpperCase()}`,
    MARGIN + 3,
    14.8
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...INK);
  doc.text(
    `ESTUDIANTE: ${data.lastName.toUpperCase()}, ${data.firstName}  |  ${data.courseName} "${data.division}"  |  CICLO ${data.year}  |  ${data.enrollmentNumber}`,
    MARGIN + 3,
    20.8
  );

  let y2 = 27.5;

  if (tc.showParentBlocks) {
    y2 = drawParentSection(doc, y2, `${secNum++}. Datos Completos de la Madre`, data.mother);
    y2 += 4.5;
    y2 = drawParentSection(doc, y2, `${secNum++}. Datos Completos del Padre`, data.father);
    y2 += 4.5;
    if (data.customFields.length > 0 && y2 < 185) {
      y2 = drawCustomFieldsSection(
        doc,
        y2,
        `${secNum++}. Datos Específicos — ${data.educationLevel}`,
        data.customFields.slice(0, 4)
      );
      y2 += 4.5;
    }
  } else {
    // Non-parent levels (Superior / EPJA / etc.): render full level-specific custom fields + summary
    if (data.customFields.length > 0) {
      y2 = drawCustomFieldsSection(
        doc,
        y2,
        `${secNum++}. Información Específica — ${data.educationLevel}`,
        data.customFields
      );
      y2 += 6;
    }
    y2 = drawSectionHeader(doc, y2, `${secNum++}. Compromiso Administrativo y Observaciones Adicionales`);
    drawFieldBox(
      doc,
      MARGIN,
      y2,
      CONTENT_W,
      36,
      'Anotaciones institucionales / Equivalencias / Documentación pendiente',
      data.observations,
      { multiLine: true }
    );
    y2 += 42;
  }

  // DECLARACIÓN JURADA Y FIRMAS MANUSCRITAS (Untouched handwritten signature spaces)
  y2 = drawSectionHeader(doc, y2, `${secNum++}. Declaración Jurada y Conformidad de Inscripción`);

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.25);
  const sigBoxH = Math.min(72, Math.max(60, 278 - y2));
  doc.rect(MARGIN, y2, CONTENT_W, sigBoxH, 'S');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...INK);
  const decl =
    'Declaro bajo juramento que los datos consignados en la presente ficha de inscripción son verídicos y completos, comprometiéndome a notificar a las autoridades institucionales ante cualquier cambio de domicilio, teléfonos de contacto o situación personal/familiar durante el ciclo lectivo vigente.';
  const declLines = doc.splitTextToSize(decl, CONTENT_W - 8) as string[];
  doc.text(declLines, MARGIN + 4, y2 + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const locText = data.schoolLocality || 'Tucumán';
  doc.text(
    `${locText}, ${data.schoolProvince}, _______ de __________________________ de ${data.year}`,
    MARGIN + 4,
    y2 + 21
  );

  const leftSigX = MARGIN + 8;
  const rightSigX = MARGIN + 102;
  const lineW = 76;
  const sigLineY = y2 + sigBoxH - 25;

  // Left signature: Tutor or Student
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.line(leftSigX, sigLineY, leftSigX + lineW, sigLineY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.3);
  doc.text(
    tc.showParentBlocks ? 'Firma del Tutor / Responsable' : 'Firma del Estudiante / Responsable',
    leftSigX + lineW / 2,
    sigLineY + 4,
    { align: 'center' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.text('Aclaración: ____________________________________', leftSigX, sigLineY + 11.5);
  doc.text('D.N.I.: ________________________________________', leftSigX, sigLineY + 18);

  // Right signature: School Authority
  doc.line(rightSigX, sigLineY, rightSigX + lineW, sigLineY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.3);
  doc.text('Firma y Sello — Secretaría / Dirección', rightSigX + lineW / 2, sigLineY + 4, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.text(
    data.directorName ? `Dirección: ${data.directorName.slice(0, 32)}` : 'Recepcionado por: ______________________________',
    rightSigX,
    sigLineY + 11.5
  );
  doc.text('Fecha de archivo: _______ / _______ / __________', rightSigX, sigLineY + 18);

  drawTraceabilityFooter(doc, data, 2, 2);

  return doc;
}

export function downloadSingleFichaPdf(params: {
  enrollment: Enrollment;
  student?: Student | null;
  institution: Institution | null;
}): string {
  const data = resolveFichaData(params);
  const doc = buildFichaPdfDocument(data);
  const fileName = buildFichaFileName(params.enrollment, params.student ?? undefined);
  doc.save(fileName);
  return fileName;
}

/**
 * Generates an independent 2-page A4 PDF per enrollment and packages them into a single ZIP file.
 */
export async function downloadBulkFichasZip(params: {
  enrollments: Enrollment[];
  studentsById: Map<string, Student>;
  institution: Institution | null;
  zipFileNameBase: string;
  onProgress?: (current: number, total: number) => void;
}): Promise<{ count: number; zipName: string }> {
  const { enrollments, studentsById, institution, zipFileNameBase, onProgress } = params;

  const sorted = [...enrollments].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
    if (a.division !== b.division) return a.division.localeCompare(b.division, 'es');
    return `${a.studentLastName} ${a.studentFirstName}`.localeCompare(
      `${b.studentLastName} ${b.studentFirstName}`,
      'es'
    );
  });

  if (sorted.length === 1) {
    const enr = sorted[0];
    const stu = studentsById.get(enr.studentId);
    const pdfName = downloadSingleFichaPdf({ enrollment: enr, student: stu, institution });
    onProgress?.(1, 1);
    return { count: 1, zipName: pdfName };
  }

  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (let i = 0; i < sorted.length; i++) {
    const enr = sorted[i];
    const stu = studentsById.get(enr.studentId);
    const data = resolveFichaData({ enrollment: enr, student: stu, institution });
    const doc = buildFichaPdfDocument(data);
    const pdfBytes = doc.output('arraybuffer');

    const baseFileName = buildFichaFileName(enr, stu);
    const seen = usedNames.get(baseFileName) || 0;
    usedNames.set(baseFileName, seen + 1);
    const finalName =
      seen === 0 ? baseFileName : baseFileName.replace(/\.pdf$/i, `_${seen + 1}.pdf`);

    zip.file(finalName, pdfBytes);
    onProgress?.(i + 1, sorted.length);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const today = new Date().toISOString().slice(0, 10);
  const safeBase = sanitizeFilenamePart(zipFileNameBase) || 'FICHAS_PDF';
  const zipName = `${safeBase}_${today}.zip`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);

  return { count: sorted.length, zipName };
}

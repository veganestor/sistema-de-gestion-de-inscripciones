import * as XLSX from 'xlsx';
import { formatRoleLabel, formatShiftLabel } from './tucumanTemplates';
import type { AuditLogEntry, Enrollment, Institution, Student, TimestampLike } from '../types/school';

export type ExportScope =
  | 'all_years'
  | 'single_year'
  | 'multiple_years'
  | 'course_of_year'
  | 'division_of_year'
  | 'student_history';

function formatTimestampExcel(ts?: TimestampLike | Date): string {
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

function formatDocSummary(e: Enrollment, institution: Institution | null): string {
  const labels = institution?.templateConfig?.requiredDocs || [
    'DNI',
    'Partida Nac.',
    'Cert. Estudios',
    'Ficha Médica',
    'CUIL',
    'Foto Carnet',
  ];
  const flags = [e.docDni, e.docBirthCert, e.docSchoolCert, e.docMedical, e.docCuil, e.docPhoto];
  const present: string[] = [];
  flags.forEach((f, idx) => {
    if (f) present.push(labels[idx] || `Doc ${idx + 1}`);
  });
  return present.length > 0 ? present.join(', ') : 'Sin documentación';
}

function formatYesNo(val?: string): string {
  if (val === 'si') return 'Sí';
  if (val === 'no') return 'No';
  return '';
}

function buildEnrollmentRow(e: Enrollment, institution: Institution | null, student?: Student) {
  const ext = student?.extendedInfo;
  const row: Record<string, string | number> = {
    Institución: institution?.officialName || 'Institución Educativa',
    CUE: institution?.cue || '',
    'Nivel Educativo': institution?.educationLevel || '',
    Modalidad: institution?.modality || '',
    Año: e.year,
    'N.º Inscripción': e.enrollmentNumber || `INS-${e.year}-${e.studentPermanentCode}`,
    'Legajo Permanente': e.studentPermanentCode,
    DNI: e.studentDni,
    Apellido: e.studentLastName,
    Nombre: e.studentFirstName,
    'Fecha de Nacimiento': student?.birthDate || '',
    'Lugar de Nacimiento': ext?.birthPlace || '',
    Nacionalidad: student?.nationality || '',
    'Obra Social': student?.healthInsurance || formatYesNo(ext?.hasHealthInsurance),
    'Curso / Sala / Grado': e.courseName,
    'División / Sección': e.division,
    Ciclo: e.cycle,
    'Orientación / Carrera': e.orientation,
    Turno: formatShiftLabel(e.shift),
    Condición: e.enrollmentType,
    Repitente: e.isRepeater || e.enrollmentType === 'Repitente' ? 'Sí' : 'No',
    Estado: e.status,
    'Fecha de Inscripción': e.enrollmentDate,
    'Establecimiento de Procedencia': student?.originSchool || '',
    'Domicilio (Registro del Año)': e.snapshotAddress,
    'Localidad (Registro del Año)': e.snapshotLocality,
    'Distancia a la Institución': ext?.distanceToSchool || '',
    'Medio de Transporte': ext?.transportMode || '',
    'Hermanos en la Institución': formatYesNo(ext?.hasSiblingsInSchool),
    'Detalle Hermanos': ext?.siblingsDetail || '',
    'Teléfono Estudiante (Registro del Año)': e.snapshotPhone,
    'Tutor / Referente (Registro del Año)': e.snapshotGuardianName,
    'Vínculo': e.snapshotGuardianRelation,
    'DNI Tutor': e.snapshotGuardianDni,
    'Teléfono Tutor (Registro del Año)': e.snapshotGuardianPhone,
    'Correo Electrónico': ext?.guardianEmail || student?.email || '',
    'Madre - Nombre': ext?.mother?.fullName || '',
    'Madre - DNI': ext?.mother?.dni || '',
    'Madre - Escolaridad': ext?.mother?.education || '',
    'Madre - Ocupación': ext?.mother?.occupation || '',
    'Madre - Situación Laboral': ext?.mother?.employmentStatus || '',
    'Madre - Plan Social': formatYesNo(ext?.mother?.socialPlan),
    'Madre - AUH': formatYesNo(ext?.mother?.auh),
    'Padre - Nombre': ext?.father?.fullName || '',
    'Padre - DNI': ext?.father?.dni || '',
    'Padre - Escolaridad': ext?.father?.education || '',
    'Padre - Ocupación': ext?.father?.occupation || '',
    'Padre - Situación Laboral': ext?.father?.employmentStatus || '',
    'Padre - Plan Social': formatYesNo(ext?.father?.socialPlan),
    'Padre - AUH': formatYesNo(ext?.father?.auh),
    'Documentación Entregada': formatDocSummary(e, institution),
    Observaciones: e.observations,
    // Mandatory Administrative Traceability Columns
    'Usuario que Realizó la Carga': e.createdByName || 'Secretaría',
    'Fecha y Hora de Carga': formatTimestampExcel(e.createdAt) || e.enrollmentDate,
    'Usuario Última Modificación': e.updatedByName || e.createdByName || 'Secretaría',
    'Fecha Última Modificación': formatTimestampExcel(e.updatedAt) || e.enrollmentDate,
    'Tipo de Última Modificación': e.lastModificationType || 'Creación',
  };

  // Append institution-specific custom fields if configured
  const customFields = institution?.templateConfig?.customFields || [];
  for (const cf of customFields) {
    const rawVal = ext?.customValues?.[cf.key] || '';
    row[cf.label] = cf.type === 'yesno' ? formatYesNo(rawVal) : rawVal;
  }

  return row;
}

function buildTraceabilityRows(
  auditLogs: AuditLogEntry[],
  institution: Institution | null,
  enrollmentIds?: Set<string>
) {
  const filtered = enrollmentIds
    ? auditLogs.filter(
        (log) =>
          enrollmentIds.has(log.entityId) ||
          log.actionType === 'EXPORTACION_EXCEL' ||
          log.actionType === 'GENERACION_PDF' ||
          log.actionType === 'CAMBIO_INSTITUCION'
      )
    : auditLogs;

  if (filtered.length === 0) {
    return [
      {
        'Fecha y Hora': '',
        Institución: institution?.officialName || '',
        Acción: 'SIN REGISTROS',
        Entidad: '',
        Referencia: '',
        Detalle: 'No existen eventos de auditoría asociados al filtro seleccionado.',
        'Usuario Responsable': '',
        Correo: '',
        Rol: '',
      },
    ];
  }

  return filtered.map((log) => ({
    'Fecha y Hora': formatTimestampExcel(log.createdAt),
    Institución: institution?.officialName || log.institutionId,
    Acción: log.actionType,
    Entidad: log.entityType,
    Referencia: log.entityLabel,
    Detalle: log.summary,
    'Usuario Responsable': log.actorName,
    Correo: log.actorEmail,
    Rol: formatRoleLabel(log.actorRole),
  }));
}

function autoFitColumns(rows: Record<string, unknown>[]): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    const maxLen = rows.reduce((acc, row) => {
      const val = row[key] == null ? '' : String(row[key]);
      return Math.max(acc, val.length);
    }, key.length);
    return { wch: Math.min(Math.max(maxLen + 3, 10), 44) };
  });
}

function sanitizeFileSegment(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function exportEnrollmentsToExcel(params: {
  enrollments: Enrollment[];
  studentsById: Map<string, Student>;
  institution: Institution | null;
  auditLogs?: AuditLogEntry[];
  fileNameBase: string;
  includeYearSummarySheet?: boolean;
}): string {
  const {
    enrollments,
    studentsById,
    institution,
    auditLogs = [],
    fileNameBase,
    includeYearSummarySheet = false,
  } = params;

  const sorted = [...enrollments].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
    if (a.division !== b.division) return a.division.localeCompare(b.division, 'es');
    const shiftCmp = formatShiftLabel(a.shift).localeCompare(formatShiftLabel(b.shift), 'es');
    if (shiftCmp !== 0) return shiftCmp;
    return `${a.studentLastName} ${a.studentFirstName}`.localeCompare(
      `${b.studentLastName} ${b.studentFirstName}`,
      'es'
    );
  });

  const rows = sorted.map((e) => buildEnrollmentRow(e, institution, studentsById.get(e.studentId)));
  const wb = XLSX.utils.book_new();

  const sheetData =
    rows.length > 0
      ? rows
      : [
          {
            Institución: institution?.officialName || '',
            Año: '',
            Mensaje: 'No existen inscripciones registradas para el filtro seleccionado.',
          },
        ];

  const wsMain = XLSX.utils.json_to_sheet(sheetData);
  wsMain['!cols'] = autoFitColumns(sheetData);
  XLSX.utils.book_append_sheet(wb, wsMain, 'Inscripciones');

  if (includeYearSummarySheet && sorted.length > 0) {
    const byYear = new Map<
      number,
      {
        total: number;
        confirmadas: number;
        pendientes: number;
        ingresantes: number;
        reinscripciones: number;
        bajas: number;
      }
    >();

    for (const e of sorted) {
      const curr = byYear.get(e.year) || {
        total: 0,
        confirmadas: 0,
        pendientes: 0,
        ingresantes: 0,
        reinscripciones: 0,
        bajas: 0,
      };
      curr.total += 1;
      if (e.status === 'Confirmada') curr.confirmadas += 1;
      if (e.status === 'Pendiente') curr.pendientes += 1;
      if (e.status === 'Baja') curr.bajas += 1;
      if (e.enrollmentType === 'Ingresante') curr.ingresantes += 1;
      if (e.enrollmentType === 'Reinscripción') curr.reinscripciones += 1;
      byYear.set(e.year, curr);
    }

    const summaryRows = Array.from(byYear.entries())
      .sort(([yA], [yB]) => yA - yB)
      .map(([year, stats]) => ({
        Institución: institution?.officialName || 'Institución Educativa',
        CUE: institution?.cue || '',
        'Nivel Educativo': institution?.educationLevel || '',
        Año: year,
        'Total Inscriptos': stats.total,
        Confirmadas: stats.confirmadas,
        Pendientes: stats.pendientes,
        Ingresantes: stats.ingresantes,
        Reinscripciones: stats.reinscripciones,
        Bajas: stats.bajas,
      }));

    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary['!cols'] = autoFitColumns(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen por Año');
  }

  if (sorted.length > 0) {
    const byYearShift = new Map<
      string,
      {
        year: number;
        shift: string;
        total: number;
        confirmadas: number;
        pendientes: number;
        ingresantes: number;
        reinscripciones: number;
        bajas: number;
      }
    >();

    for (const e of sorted) {
      const shiftLabel = formatShiftLabel(e.shift);
      const key = `${e.year}__${shiftLabel}`;
      const curr = byYearShift.get(key) || {
        year: e.year,
        shift: shiftLabel,
        total: 0,
        confirmadas: 0,
        pendientes: 0,
        ingresantes: 0,
        reinscripciones: 0,
        bajas: 0,
      };
      curr.total += 1;
      if (e.status === 'Confirmada') curr.confirmadas += 1;
      if (e.status === 'Pendiente') curr.pendientes += 1;
      if (e.status === 'Baja') curr.bajas += 1;
      if (e.enrollmentType === 'Ingresante') curr.ingresantes += 1;
      if (e.enrollmentType === 'Reinscripción') curr.reinscripciones += 1;
      byYearShift.set(key, curr);
    }

    const shiftSummaryRows = Array.from(byYearShift.values())
      .sort((a, b) =>
        a.year !== b.year ? a.year - b.year : a.shift.localeCompare(b.shift, 'es')
      )
      .map((stats) => ({
        Institución: institution?.officialName || 'Institución Educativa',
        CUE: institution?.cue || '',
        'Nivel Educativo': institution?.educationLevel || '',
        Año: stats.year,
        Turno: stats.shift,
        'Total Inscriptos': stats.total,
        Confirmadas: stats.confirmadas,
        Pendientes: stats.pendientes,
        Ingresantes: stats.ingresantes,
        Reinscripciones: stats.reinscripciones,
        Bajas: stats.bajas,
      }));

    const wsShiftSummary = XLSX.utils.json_to_sheet(shiftSummaryRows);
    wsShiftSummary['!cols'] = autoFitColumns(shiftSummaryRows);
    XLSX.utils.book_append_sheet(wb, wsShiftSummary, 'Resumen por Turno');
  }

  // Mandatory TRAZABILIDAD worksheet
  const enrIds = new Set(sorted.map((e) => e.id));
  const traceRows = buildTraceabilityRows(auditLogs, institution, sorted.length > 0 ? enrIds : undefined);
  const wsTrace = XLSX.utils.json_to_sheet(traceRows);
  wsTrace['!cols'] = autoFitColumns(traceRows);
  XLSX.utils.book_append_sheet(wb, wsTrace, 'TRAZABILIDAD');

  const today = new Date().toISOString().slice(0, 10);
  const instSegment = sanitizeFileSegment(institution?.shortName || 'INST');
  const safeName = `${instSegment}_${sanitizeFileSegment(fileNameBase)}_${today}.xlsx`;
  XLSX.writeFile(wb, safeName);
  return safeName;
}

export function exportStudentHistoryToExcel(params: {
  student: Student;
  enrollments: Enrollment[];
  institution: Institution | null;
  auditLogs?: AuditLogEntry[];
}): string {
  const { student, enrollments, institution, auditLogs = [] } = params;
  const wb = XLSX.utils.book_new();

  const profileRows = [
    { Campo: 'Institución', Valor: institution?.officialName || 'Institución Educativa' },
    { Campo: 'CUE', Valor: institution?.cue || '' },
    { Campo: 'Nivel Educativo', Valor: institution?.educationLevel || '' },
    { Campo: 'Legajo Permanente', Valor: student.permanentCode },
    { Campo: 'DNI', Valor: student.dni },
    { Campo: 'Apellido', Valor: student.lastName },
    { Campo: 'Nombre', Valor: student.firstName },
    { Campo: 'Fecha de Nacimiento', Valor: student.birthDate },
    { Campo: 'Género', Valor: student.gender },
    { Campo: 'Nacionalidad', Valor: student.nationality },
    { Campo: 'Domicilio Actual', Valor: student.address },
    { Campo: 'Localidad Actual', Valor: student.locality },
    { Campo: 'Teléfono Actual', Valor: student.phone },
    { Campo: 'Correo Electrónico', Valor: student.email },
    { Campo: 'Tutor / Referente Actual', Valor: student.guardianName },
    { Campo: 'Vínculo', Valor: student.guardianRelation },
    { Campo: 'DNI Tutor', Valor: student.guardianDni },
    { Campo: 'Teléfono Tutor', Valor: student.guardianPhone },
    { Campo: 'Teléfono Alternativo', Valor: student.guardianAltPhone },
    { Campo: 'Obra Social', Valor: student.healthInsurance },
    { Campo: 'Observaciones Médicas', Valor: student.medicalNotes },
    { Campo: 'Establecimiento de Procedencia', Valor: student.originSchool },
    { Campo: 'Cantidad de Ciclos Inscripto', Valor: enrollments.length },
    { Campo: 'Creado por', Valor: student.createdByName || 'Secretaría' },
    { Campo: 'Última actualización por', Valor: student.updatedByName || student.createdByName || 'Secretaría' },
  ];

  const wsProfile = XLSX.utils.json_to_sheet(profileRows);
  wsProfile['!cols'] = [{ wch: 28 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsProfile, 'Legajo Permanente');

  const sortedHistory = [...enrollments].sort((a, b) => a.year - b.year);
  const historyRows =
    sortedHistory.length > 0
      ? sortedHistory.map((e) => buildEnrollmentRow(e, institution, student))
      : [{ Año: '', Mensaje: 'El estudiante aún no posee inscripciones registradas.' }];

  const wsHistory = XLSX.utils.json_to_sheet(historyRows);
  wsHistory['!cols'] = autoFitColumns(historyRows);
  XLSX.utils.book_append_sheet(wb, wsHistory, 'Historial Multianual');

  const relatedIds = new Set([student.id, ...sortedHistory.map((e) => e.id)]);
  const traceRows = buildTraceabilityRows(auditLogs, institution, relatedIds);
  const wsTrace = XLSX.utils.json_to_sheet(traceRows);
  wsTrace['!cols'] = autoFitColumns(traceRows);
  XLSX.utils.book_append_sheet(wb, wsTrace, 'TRAZABILIDAD');

  const today = new Date().toISOString().slice(0, 10);
  const safeName = `Historial_${sanitizeFileSegment(student.permanentCode)}_${sanitizeFileSegment(student.lastName)}_${today}.xlsx`;
  XLSX.writeFile(wb, safeName);
  return safeName;
}

export function exportAuditLogsToExcel(params: {
  auditLogs: AuditLogEntry[];
  institution: Institution | null;
}): string {
  const { auditLogs, institution } = params;
  const wb = XLSX.utils.book_new();
  const rows = buildTraceabilityRows(auditLogs, institution);
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = autoFitColumns(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'TRAZABILIDAD');

  const today = new Date().toISOString().slice(0, 10);
  const instSegment = sanitizeFileSegment(institution?.shortName || 'INST');
  const safeName = `${instSegment}_AUDITORIA_${today}.xlsx`;
  XLSX.writeFile(wb, safeName);
  return safeName;
}

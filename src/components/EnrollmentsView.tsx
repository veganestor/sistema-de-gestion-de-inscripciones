import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  Edit3,
  FileArchive,
  FileText,
  History,
  Search,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { exportEnrollmentsToExcel } from '../lib/excelExport';
import { downloadBulkFichasZip } from '../lib/pdfFichaGenerator';
import {
  collectDistinctShifts,
  formatShiftLabel,
  LEVEL_METADATA,
  UNSPECIFIED_SHIFT_FILTER_VALUE,
  UNSPECIFIED_SHIFT_LABEL,
} from '../lib/tucumanTemplates';
import type {
  AuditLogEntry,
  CourseOffering,
  Enrollment,
  EnrollmentStatus,
  EnrollmentType,
  Institution,
  Student,
  UserPermissions,
} from '../types/school';

interface EnrollmentsViewProps {
  selectedYear: number;
  offerings: CourseOffering[];
  enrollments: Enrollment[];
  students: Student[];
  institution: Institution;
  auditLogs: AuditLogEntry[];
  permissions: UserPermissions;
  onNewEnrollment: () => void;
  onEditEnrollment: (enrollment: Enrollment) => void;
  onViewStudentHistory: (studentId: string) => void;
  onDeleteEnrollment: (enrollment: Enrollment) => Promise<void>;
  onPreviewFichaPdf: (enrollment: Enrollment) => void;
  onLogDocumentActivity: (params: {
    actionType: 'GENERACION_PDF' | 'EXPORTACION_EXCEL';
    entityLabel: string;
    summary: string;
  }) => Promise<void>;
}

function statusTextStyle(status: EnrollmentStatus): string {
  switch (status) {
    case 'Confirmada':
      return 'text-emerald-700 dark:text-emerald-400 font-medium';
    case 'Pendiente':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'Baja':
      return 'text-red-700 dark:text-red-400 font-medium';
    case 'Egresado':
      return 'text-[#0F3D6E] dark:text-sky-400 font-medium';
    default:
      return 'text-slate-700 dark:text-slate-300';
  }
}

export function EnrollmentsView({
  selectedYear,
  offerings,
  enrollments,
  students,
  institution,
  auditLogs,
  permissions,
  onNewEnrollment,
  onEditEnrollment,
  onViewStudentHistory,
  onDeleteEnrollment,
  onPreviewFichaPdf,
  onLogDocumentActivity,
}: EnrollmentsViewProps) {
  const levelMeta =
    LEVEL_METADATA[institution.educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const [searchTerm, setSearchTerm] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');
  const [divisionFilter, setDivisionFilter] = useState('all');
  const [orientationFilter, setOrientationFilter] = useState('all');
  const [shiftFilter, setShiftFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | EnrollmentStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | EnrollmentType>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [generatingZip, setGeneratingZip] = useState(false);

  const yearEnrollments = useMemo(
    () => enrollments.filter((e) => e.year === selectedYear),
    [enrollments, selectedYear]
  );

  const yearOfferings = useMemo(
    () => offerings.filter((o) => o.year === selectedYear),
    [offerings, selectedYear]
  );

  const courseOptions = useMemo(() => {
    const names = new Map<number, string>();
    for (const o of yearOfferings) names.set(o.courseOrder, o.courseName);
    for (const e of yearEnrollments) names.set(e.courseOrder, e.courseName);
    return Array.from(names.entries()).sort(([a], [b]) => a - b);
  }, [yearOfferings, yearEnrollments]);

  const divisionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const o of yearOfferings) {
      if (courseFilter === 'all' || String(o.courseOrder) === courseFilter) {
        set.add(o.division);
      }
    }
    for (const e of yearEnrollments) {
      if (courseFilter === 'all' || String(e.courseOrder) === courseFilter) {
        set.add(e.division);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [yearOfferings, yearEnrollments, courseFilter]);

  const orientationOptions = useMemo(() => {
    const set = new Set<string>();
    for (const o of yearOfferings) set.add(o.orientation);
    for (const e of yearEnrollments) set.add(e.orientation);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [yearOfferings, yearEnrollments]);

  const shiftFilterData = useMemo(
    () => collectDistinctShifts(institution, yearEnrollments),
    [institution, yearEnrollments]
  );

  const filteredEnrollments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return yearEnrollments
      .filter((e) => {
        if (courseFilter !== 'all' && String(e.courseOrder) !== courseFilter) return false;
        if (divisionFilter !== 'all' && e.division !== divisionFilter) return false;
        if (orientationFilter !== 'all' && e.orientation !== orientationFilter) return false;
        if (shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE) {
          if ((e.shift ?? '').trim() !== '') return false;
        } else if (shiftFilter !== 'all') {
          if ((e.shift ?? '').trim().toLowerCase() !== shiftFilter.toLowerCase()) return false;
        }
        if (statusFilter !== 'all' && e.status !== statusFilter) return false;
        if (typeFilter !== 'all' && e.enrollmentType !== typeFilter) return false;
        if (q) {
          const hay =
            `${e.enrollmentNumber || ''} ${e.studentPermanentCode} ${e.studentDni} ${e.studentLastName} ${e.studentFirstName} ${e.snapshotGuardianName} ${e.createdByName || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
        if (a.division !== b.division) return a.division.localeCompare(b.division, 'es');
        return `${a.studentLastName} ${a.studentFirstName}`.localeCompare(
          `${b.studentLastName} ${b.studentFirstName}`,
          'es'
        );
      });
  }, [
    yearEnrollments,
    searchTerm,
    courseFilter,
    divisionFilter,
    orientationFilter,
    shiftFilter,
    statusFilter,
    typeFilter,
  ]);

  const selectedInView = useMemo(
    () => filteredEnrollments.filter((e) => selectedIds.has(e.id)),
    [filteredEnrollments, selectedIds]
  );

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected =
    filteredEnrollments.length > 0 && selectedInView.length === filteredEnrollments.length;

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredEnrollments.map((e) => e.id)));
    }
  };

  const handleExportFiltered = () => {
    const studentsById = new Map(students.map((s) => [s.id, s]));
    const fileName = exportEnrollmentsToExcel({
      enrollments: filteredEnrollments,
      studentsById,
      institution,
      auditLogs,
      fileNameBase: `Inscripciones_${selectedYear}`,
      includeYearSummarySheet: false,
    });
    void onLogDocumentActivity({
      actionType: 'EXPORTACION_EXCEL',
      entityLabel: fileName,
      summary: `Exportación Excel filtrada del ciclo ${selectedYear} (${filteredEnrollments.length} inscripciones).`,
    });
  };

  const handleGenerateBulkPdfs = async () => {
    const targetList = selectedInView.length > 0 ? selectedInView : filteredEnrollments;
    if (targetList.length === 0) return;
    setGeneratingZip(true);
    try {
      const studentsById = new Map(students.map((s) => [s.id, s]));
      const suffix =
        selectedInView.length > 0
          ? `SELECCION_${selectedYear}`
          : courseFilter !== 'all'
            ? `${selectedYear}_${courseFilter}${divisionFilter !== 'all' ? divisionFilter : ''}`
            : `${selectedYear}`;
      const res = await downloadBulkFichasZip({
        enrollments: targetList,
        studentsById,
        institution,
        zipFileNameBase: `FICHAS_${suffix}`,
      });
      await onLogDocumentActivity({
        actionType: 'GENERACION_PDF',
        entityLabel: res.zipName,
        summary: `Generación masiva de ${res.count} fichas PDF del ciclo ${selectedYear}.`,
      });
    } finally {
      setGeneratingZip(false);
    }
  };

  const handleConfirmDelete = async (enr: Enrollment) => {
    setDeletingId(enr.id);
    try {
      await onDeleteEnrollment(enr);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const countDocs = (e: Enrollment) => {
    let n = 0;
    if (e.docDni) n += 1;
    if (e.docBirthCert) n += 1;
    if (e.docSchoolCert) n += 1;
    if (e.docMedical) n += 1;
    if (e.docCuil) n += 1;
    if (e.docPhoto) n += 1;
    return n;
  };

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    courseFilter !== 'all' ||
    divisionFilter !== 'all' ||
    orientationFilter !== 'all' ||
    shiftFilter !== 'all' ||
    statusFilter !== 'all' ||
    typeFilter !== 'all';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Inscripciones — Ciclo Lectivo{' '}
            <span className="font-mono tabular-nums text-[#0F3D6E] dark:text-sky-400">
              {selectedYear}
            </span>
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {institution.officialName} ({institution.educationLevel}). Mostrando{' '}
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
              {filteredEnrollments.length}
            </span>{' '}
            de{' '}
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
              {yearEnrollments.length}
            </span>{' '}
            inscripciones.
          </p>
        </div>

        <div data-tour="enrollments-actions" className="flex flex-wrap items-center gap-2">
          {permissions.canGeneratePdf && (
            <button
              type="button"
              onClick={handleGenerateBulkPdfs}
              disabled={generatingZip || filteredEnrollments.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DCE8F5] dark:hover:bg-sky-900/60 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <FileArchive className="w-3.5 h-3.5" />
              {generatingZip
                ? 'Generando ZIP...'
                : selectedInView.length > 0
                  ? `GENERAR FICHAS PDF (${selectedInView.length} sel.)`
                  : `GENERAR TODAS LAS FICHAS PDF (${filteredEnrollments.length})`}
            </button>
          )}
          {permissions.canExportExcel && (
            <button
              type="button"
              onClick={handleExportFiltered}
              disabled={filteredEnrollments.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Excel (.xlsx)
            </button>
          )}
          {permissions.canCreateEnrollments && (
            <button
              type="button"
              onClick={onNewEnrollment}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Nueva inscripción
            </button>
          )}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div data-tour="enrollments-filters" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por apellido, DNI, N.º inscr., legajo o responsable..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F3D6E]/20 focus:border-[#0F3D6E]"
            />
          </div>

          <select
            value={courseFilter}
            onChange={(e) => {
              setCourseFilter(e.target.value);
              setDivisionFilter('all');
            }}
            aria-label={`Filtrar por ${levelMeta.unitSingular}`}
            className="md:col-span-2 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
          >
            <option value="all">Todos ({levelMeta.unitPlural})</option>
            {courseOptions.map(([order, name]) => (
              <option key={order} value={String(order)}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={divisionFilter}
            onChange={(e) => setDivisionFilter(e.target.value)}
            aria-label={`Filtrar por ${levelMeta.divisionLabel}`}
            className="md:col-span-2 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
          >
            <option value="all">Todas ({levelMeta.divisionLabel})</option>
            {divisionOptions.map((div) => (
              <option key={div} value={div}>
                {levelMeta.divisionLabel} {div}
              </option>
            ))}
          </select>

          <select
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value)}
            aria-label="Filtrar por turno"
            className="md:col-span-2 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
          >
            <option value="all">Todos los turnos</option>
            {shiftFilterData.options.map((shiftName) => (
              <option key={shiftName} value={shiftName}>
                Turno {shiftName}
              </option>
            ))}
            {shiftFilterData.hasUnspecified && (
              <option value={UNSPECIFIED_SHIFT_FILTER_VALUE}>{UNSPECIFIED_SHIFT_LABEL}</option>
            )}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | EnrollmentStatus)}
            aria-label="Filtrar por estado"
            className="md:col-span-2 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
          >
            <option value="all">Todos los estados</option>
            <option value="Confirmada">Confirmada</option>
            <option value="Pendiente">Pendiente</option>
            <option value="Baja">Baja</option>
            <option value="Egresado">Egresado</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select
              value={orientationFilter}
              onChange={(e) => setOrientationFilter(e.target.value)}
              aria-label={`Filtrar por ${levelMeta.orientationLabel}`}
              className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200"
            >
              <option value="all">{levelMeta.orientationLabel}: Todas</option>
              {orientationOptions.map((ori) => (
                <option key={ori} value={ori}>
                  {ori}
                </option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | EnrollmentType)}
              aria-label="Filtrar por condición"
              className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200"
            >
              <option value="all">Condición: Todas</option>
              <option value="Ingresante">Ingresante</option>
              <option value="Reinscripción">Reinscripción</option>
              <option value="Pase">Pase</option>
              <option value="Repitente">Repitente</option>
            </select>

            {selectedInView.length > 0 && (
              <span className="text-[#0F3D6E] dark:text-sky-400 font-medium">
                {selectedInView.length} seleccionados para PDF ZIP
              </span>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setCourseFilter('all');
                setDivisionFilter('all');
                setOrientationFilter('all');
                setShiftFilter('all');
                setStatusFilter('all');
                setTypeFilter('all');
              }}
              className="text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {/* Enrollments Table */}
      <div data-tour="enrollments-table" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {filteredEnrollments.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {yearEnrollments.length === 0
                ? `Todavía no hay inscripciones registradas para el año ${selectedYear}.`
                : 'Ninguna inscripción coincide con los filtros aplicados.'}
            </p>
            {yearEnrollments.length === 0 && permissions.canCreateEnrollments && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onNewEnrollment}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Registrar inscripción en {selectedYear}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  {permissions.canGeneratePdf && (
                    <th className="py-2.5 pl-4 pr-2 w-9">
                      <button
                        type="button"
                        onClick={toggleAll}
                        className="text-[#0F3D6E] dark:text-sky-400 align-middle"
                        aria-label="Seleccionar todos"
                      >
                        {allSelected ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400" />
                        )}
                      </button>
                    </th>
                  )}
                  <th className="py-2.5 px-3">N.º Inscr. / DNI</th>
                  <th className="py-2.5 px-3">Estudiante</th>
                  <th className="py-2.5 px-3">
                    {levelMeta.unitSingular} y {levelMeta.divisionLabel}
                  </th>
                  <th className="py-2.5 px-3">Turno</th>
                  <th className="py-2.5 px-3">Estado / Responsable</th>
                  <th className="py-2.5 px-3 text-right">Doc.</th>
                  <th className="py-2.5 px-4 text-right">Ficha PDF y Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredEnrollments.map((enr) => {
                  const isConfirming = confirmDeleteId === enr.id;
                  const checked = selectedIds.has(enr.id);
                  return (
                    <tr
                      key={enr.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      {permissions.canGeneratePdf && (
                        <td className="py-3 pl-4 pr-2">
                          <button
                            type="button"
                            onClick={() => toggleRow(enr.id)}
                            className="text-[#0F3D6E] dark:text-sky-400 align-middle"
                            aria-label={`Seleccionar a ${enr.studentLastName}`}
                          >
                            {checked ? (
                              <CheckSquare className="w-4 h-4" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-300 dark:text-slate-600 hover:text-slate-500" />
                            )}
                          </button>
                        </td>
                      )}
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="text-xs font-semibold text-[#0F3D6E] dark:text-sky-400">
                          {enr.enrollmentNumber || enr.studentPermanentCode}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {enr.studentPermanentCode} · DNI {enr.studentDni}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => onViewStudentHistory(enr.studentId)}
                          className="text-left font-medium text-slate-900 dark:text-slate-100 hover:text-[#0F3D6E] dark:hover:text-sky-400 hover:underline"
                        >
                          {enr.studentLastName}, {enr.studentFirstName}
                        </button>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[210px]">
                          {enr.snapshotGuardianName || 'Sin referente'} · {enr.snapshotGuardianPhone || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {enr.courseName} "{enr.division}"
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {enr.orientation}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={
                            (enr.shift ?? '').trim()
                              ? 'text-xs font-medium text-slate-800 dark:text-slate-200'
                              : 'text-xs italic text-slate-400 dark:text-slate-500'
                          }
                        >
                          {formatShiftLabel(enr.shift)}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className={statusTextStyle(enr.status)}>{enr.status}</span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {enr.enrollmentType}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[190px]">
                          Carga: {enr.createdByName || 'Secretaría'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {countDocs(enr)}/6
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={deletingId === enr.id}
                              onClick={() => handleConfirmDelete(enr)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800 disabled:opacity-50"
                            >
                              {deletingId === enr.id ? 'Eliminando...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs text-slate-600 dark:text-slate-300"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            {permissions.canGeneratePdf && (
                              <button
                                type="button"
                                onClick={() => onPreviewFichaPdf(enr)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DCE8F5] dark:hover:bg-sky-900/60 rounded transition-colors whitespace-nowrap"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                GENERAR FICHA PDF
                              </button>
                            )}
                            <button
                              type="button"
                              title="Ver historial multianual"
                              onClick={() => onViewStudentHistory(enr.studentId)}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#0F3D6E] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                            >
                              <History className="w-4 h-4" />
                            </button>
                            {permissions.canEditEnrollments && (
                              <button
                                type="button"
                                title="Editar inscripción"
                                onClick={() => onEditEnrollment(enr)}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#0F3D6E] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            {permissions.canDeleteEnrollments && (
                              <button
                                type="button"
                                title="Eliminar inscripción"
                                onClick={() => setConfirmDeleteId(enr.id)}
                                className="p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Search } from 'lucide-react';
import {
  exportEnrollmentsToExcel,
  exportStudentHistoryToExcel,
  type ExportScope,
} from '../lib/excelExport';
import {
  collectDistinctShifts,
  formatShiftLabel,
  LEVEL_METADATA,
  UNSPECIFIED_SHIFT_FILTER_VALUE,
  UNSPECIFIED_SHIFT_LABEL,
} from '../lib/tucumanTemplates';
import type {
  AcademicYear,
  AuditLogEntry,
  CourseOffering,
  Enrollment,
  Institution,
  Student,
} from '../types/school';

interface ExcelExportViewProps {
  selectedYear: number;
  academicYears: AcademicYear[];
  offerings: CourseOffering[];
  students: Student[];
  enrollments: Enrollment[];
  institution: Institution;
  auditLogs: AuditLogEntry[];
  onLogDocumentActivity: (params: {
    actionType: 'GENERACION_PDF' | 'EXPORTACION_EXCEL';
    entityLabel: string;
    summary: string;
  }) => Promise<void>;
}

export function ExcelExportView({
  selectedYear,
  academicYears,
  offerings,
  students,
  enrollments,
  institution,
  auditLogs,
  onLogDocumentActivity,
}: ExcelExportViewProps) {
  const levelMeta =
    LEVEL_METADATA[institution.educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const exportModes: { id: ExportScope; title: string; description: string }[] = [
    {
      id: 'all_years',
      title: 'Todos los años',
      description: 'Padrón histórico completo con hoja de resumen anual y hoja TRAZABILIDAD.',
    },
    {
      id: 'single_year',
      title: 'Un año determinado',
      description: 'Todas las inscripciones correspondientes a un ciclo lectivo específico.',
    },
    {
      id: 'multiple_years',
      title: 'Varios años seleccionados',
      description: 'Combiná dos o más ciclos lectivos con resumen interanual y trazabilidad.',
    },
    {
      id: 'course_of_year',
      title: `Un ${levelMeta.unitSingular.toLowerCase()} específico de un año`,
      description: `Todas las ${levelMeta.divisionLabel.toLowerCase()}es de un ${levelMeta.unitSingular.toLowerCase()} en un ciclo puntual.`,
    },
    {
      id: 'division_of_year',
      title: `Una ${levelMeta.divisionLabel.toLowerCase()} específica`,
      description: `Nómina exacta de un ${levelMeta.unitSingular.toLowerCase()} y ${levelMeta.divisionLabel.toLowerCase()} de un año.`,
    },
    {
      id: 'student_history',
      title: 'Historial completo de un estudiante',
      description: 'Legajo permanente, trayectoria completa y hoja TRAZABILIDAD.',
    },
  ];

  const sortedYears = useMemo(
    () => [...academicYears].sort((a, b) => a.year - b.year),
    [academicYears]
  );

  const [scope, setScope] = useState<ExportScope>('single_year');
  const [singleYear, setSingleYear] = useState<number>(selectedYear);
  const [multiYears, setMultiYears] = useState<number[]>(() =>
    sortedYears.map((y) => y.year)
  );
  const [courseOrder, setCourseOrder] = useState<number>(1);
  const [offeringId, setOfferingId] = useState<string>('');
  const [shiftFilter, setShiftFilter] = useState<string>('all');
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');

  const shiftFilterData = useMemo(
    () => collectDistinctShifts(institution, enrollments),
    [institution, enrollments]
  );

  const yearOfferings = useMemo(
    () =>
      offerings
        .filter((o) => o.year === singleYear)
        .sort((a, b) => {
          if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
          const divCmp = a.division.localeCompare(b.division, 'es');
          if (divCmp !== 0) return divCmp;
          return formatShiftLabel(a.shift).localeCompare(formatShiftLabel(b.shift), 'es');
        }),
    [offerings, singleYear]
  );

  const courseOptionsForYear = useMemo(() => {
    const map = new Map<number, string>();
    for (const o of yearOfferings) map.set(o.courseOrder, o.courseName);
    for (const e of enrollments) {
      if (e.year === singleYear) map.set(e.courseOrder, e.courseName);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a - b);
  }, [yearOfferings, enrollments, singleYear]);

  const effectiveOfferingId = useMemo(() => {
    if (yearOfferings.some((o) => o.id === offeringId)) return offeringId;
    return yearOfferings[0]?.id || '';
  }, [yearOfferings, offeringId]);

  const effectiveCourseOrder = useMemo(() => {
    if (courseOptionsForYear.some(([order]) => order === courseOrder)) return courseOrder;
    return courseOptionsForYear[0]?.[0] ?? 1;
  }, [courseOptionsForYear, courseOrder]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (!q) return true;
      return `${s.permanentCode} ${s.dni} ${s.lastName} ${s.firstName}`.toLowerCase().includes(q);
    });
  }, [students, studentSearch]);

  const activeStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || filteredStudents[0] || null,
    [students, selectedStudentId, filteredStudents]
  );

  const previewEnrollments = useMemo(() => {
    let base: Enrollment[];
    switch (scope) {
      case 'all_years':
        base = enrollments;
        break;
      case 'single_year':
        base = enrollments.filter((e) => e.year === singleYear);
        break;
      case 'multiple_years':
        base = enrollments.filter((e) => multiYears.includes(e.year));
        break;
      case 'course_of_year':
        base = enrollments.filter(
          (e) => e.year === singleYear && e.courseOrder === effectiveCourseOrder
        );
        break;
      case 'division_of_year':
        base = enrollments.filter(
          (e) => e.year === singleYear && e.offeringId === effectiveOfferingId
        );
        break;
      case 'student_history':
        return activeStudent
          ? enrollments.filter((e) => e.studentId === activeStudent.id)
          : [];
    }

    if (shiftFilter === 'all') return base;
    if (shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE) {
      return base.filter((e) => !e.shift || !e.shift.trim());
    }
    return base.filter(
      (e) => (e.shift || '').trim().toLowerCase() === shiftFilter.toLowerCase()
    );
  }, [
    scope,
    enrollments,
    singleYear,
    multiYears,
    effectiveCourseOrder,
    effectiveOfferingId,
    activeStudent,
    shiftFilter,
  ]);

  const toggleMultiYear = (yr: number) => {
    setMultiYears((prev) =>
      prev.includes(yr)
        ? prev.length > 1
          ? prev.filter((y) => y !== yr)
          : prev
        : [...prev, yr].sort((a, b) => a - b)
    );
  };

  const handleDownload = () => {
    const studentsById = new Map(students.map((s) => [s.id, s]));

    if (scope === 'student_history') {
      if (!activeStudent) return;
      const fileName = exportStudentHistoryToExcel({
        student: activeStudent,
        enrollments: previewEnrollments,
        institution,
        auditLogs,
      });
      void onLogDocumentActivity({
        actionType: 'EXPORTACION_EXCEL',
        entityLabel: fileName,
        summary: `Exportación Excel del historial de ${activeStudent.lastName}, ${activeStudent.firstName} (${activeStudent.permanentCode}).`,
      });
      return;
    }

    let fileNameBase = 'Inscripciones';
    let includeSummary = false;

    if (scope === 'all_years') {
      fileNameBase = 'Inscripciones_Todos_los_Anios';
      includeSummary = true;
    } else if (scope === 'single_year') {
      fileNameBase = `Inscripciones_${singleYear}`;
    } else if (scope === 'multiple_years') {
      fileNameBase = `Inscripciones_${multiYears.join('_')}`;
      includeSummary = true;
    } else if (scope === 'course_of_year') {
      const courseLabel =
        courseOptionsForYear.find(([o]) => o === effectiveCourseOrder)?.[1] ||
        `Orden_${effectiveCourseOrder}`;
      fileNameBase = `Inscripciones_${singleYear}_${courseLabel}`;
    } else if (scope === 'division_of_year') {
      const off = yearOfferings.find((o) => o.id === effectiveOfferingId);
      fileNameBase = off
        ? `Inscripciones_${singleYear}_${off.courseName}_${off.division}_Turno_${formatShiftLabel(off.shift)}`
        : `Inscripciones_${singleYear}_Division`;
    }

    if (shiftFilter !== 'all' && scope !== 'division_of_year') {
      const shiftSegment =
        shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE ? 'Sin_Especificar' : shiftFilter;
      fileNameBase = `${fileNameBase}_Turno_${shiftSegment}`;
    }

    const fileName = exportEnrollmentsToExcel({
      enrollments: previewEnrollments,
      studentsById,
      institution,
      auditLogs,
      fileNameBase,
      includeYearSummarySheet: includeSummary,
    });
    const shiftSummaryNote =
      shiftFilter === 'all'
        ? ''
        : ` — Turno ${shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE ? UNSPECIFIED_SHIFT_LABEL : shiftFilter}`;
    void onLogDocumentActivity({
      actionType: 'EXPORTACION_EXCEL',
      entityLabel: fileName,
      summary: `Exportación Excel (${scope}${shiftSummaryNote}) de ${previewEnrollments.length} inscripciones de ${institution.officialName}.`,
    });
  };

  return (
    <div className="space-y-8">
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Exportación Multianual a Excel (.xlsx)
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Todas las planillas incluyen identificación de{' '}
          <strong className="font-medium text-slate-800 dark:text-slate-200">
            {institution.officialName}
          </strong>
          , CUE, Nivel Educativo, Año calendario, usuario responsable de carga/modificación y hoja{' '}
          <span className="font-mono font-semibold">TRAZABILIDAD</span>.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Elegir tipo de exportación
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {exportModes.map((m) => {
              const active = scope === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setScope(m.id)}
                  className={`w-full text-left px-5 py-3.5 transition-colors ${
                    active
                      ? 'bg-[#EEF4FA] dark:bg-sky-950/50'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div
                    className={`text-sm font-semibold ${
                      active
                        ? 'text-[#0F3D6E] dark:text-sky-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {m.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {m.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. Configurar parámetros
            </h2>

            {scope === 'all_years' && (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Se exportarán todas las inscripciones registradas en los{' '}
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {sortedYears.length}
                </span>{' '}
                ciclos lectivos configurados, ordenadas cronológicamente, junto con la hoja de
                resumen interanual y la hoja TRAZABILIDAD.
              </p>
            )}

            {(scope === 'single_year' ||
              scope === 'course_of_year' ||
              scope === 'division_of_year') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Año calendario
                  </label>
                  <select
                    value={singleYear}
                    onChange={(e) => setSingleYear(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                  >
                    {sortedYears.map((ay) => (
                      <option key={ay.id} value={ay.year}>
                        {ay.year} — {ay.label}
                      </option>
                    ))}
                  </select>
                </div>

                {scope === 'course_of_year' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      {levelMeta.unitSingular} del año {singleYear}
                    </label>
                    <select
                      value={effectiveCourseOrder}
                      onChange={(e) => setCourseOrder(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                    >
                      {courseOptionsForYear.length === 0 ? (
                        <option value={1}>Sin oferta configurada</option>
                      ) : (
                        courseOptionsForYear.map(([order, name]) => (
                          <option key={order} value={order}>
                            {name}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}

                {scope === 'division_of_year' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      {levelMeta.divisionLabel} del año {singleYear}
                    </label>
                    <select
                      value={effectiveOfferingId}
                      onChange={(e) => setOfferingId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                    >
                      {yearOfferings.length === 0 ? (
                        <option value="">Sin oferta en {singleYear}</option>
                      ) : (
                        yearOfferings.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.courseName} "{o.division}" — Turno {formatShiftLabel(o.shift)} ({o.orientation})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}
              </div>
            )}

            {scope === 'multiple_years' && (
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Seleccioná los años calendario a incluir:
                </label>
                <div className="flex flex-wrap gap-2">
                  {sortedYears.map((ay) => {
                    const checked = multiYears.includes(ay.year);
                    return (
                      <button
                        key={ay.id}
                        type="button"
                        onClick={() => toggleMultiYear(ay.year)}
                        className={`px-3.5 py-2 text-xs font-mono tabular-nums font-medium rounded-md border transition-colors ${
                          checked
                            ? 'bg-[#0F3D6E] dark:bg-sky-600 text-white border-[#0F3D6E] dark:border-sky-600'
                            : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {ay.year}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {scope === 'student_history' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Buscar estudiante por apellido, DNI o legajo..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                  />
                </div>
                <select
                  value={activeStudent?.id || ''}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                >
                  {filteredStudents.length === 0 ? (
                    <option value="">No hay estudiantes que coincidan</option>
                  ) : (
                    filteredStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.lastName}, {s.firstName} — {s.permanentCode} (DNI {s.dni})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {scope !== 'student_history' && (
              <div className="max-w-xs">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Filtrar por turno
                </label>
                <select
                  value={shiftFilter}
                  onChange={(e) => setShiftFilter(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                >
                  <option value="all">Todos los turnos</option>
                  {shiftFilterData.options.map((sh) => (
                    <option key={sh} value={sh}>
                      Turno {sh}
                    </option>
                  ))}
                  {shiftFilterData.hasUnspecified && (
                    <option value={UNSPECIFIED_SHIFT_FILTER_VALUE}>
                      {UNSPECIFIED_SHIFT_LABEL}
                    </option>
                  )}
                </select>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {previewEnrollments.length}
                  </strong>{' '}
                  {previewEnrollments.length === 1 ? 'registro listo' : 'registros listos'} para
                  exportar
                </span>
              </div>

              <button
                type="button"
                onClick={handleDownload}
                disabled={
                  scope === 'student_history'
                    ? !activeStudent
                    : previewEnrollments.length === 0
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                Descargar archivo Excel (.xlsx)
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Vista previa de filas a exportar (primeras 10)
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Incluye responsable y hoja TRAZABILIDAD
              </span>
            </div>
            {previewEnrollments.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No hay registros para el criterio seleccionado.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-medium">
                      <th className="py-2 px-3">Año</th>
                      <th className="py-2 px-3">N.º Inscr.</th>
                      <th className="py-2 px-3">Estudiante</th>
                      <th className="py-2 px-3">{levelMeta.unitSingular} / Div.</th>
                      <th className="py-2 px-3">Turno</th>
                      <th className="py-2 px-3">Responsable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {previewEnrollments.slice(0, 10).map((e) => (
                      <tr key={e.id}>
                        <td className="py-2 px-3 font-mono tabular-nums font-semibold text-[#0F3D6E] dark:text-sky-400">
                          {e.year}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {e.enrollmentNumber || e.studentPermanentCode}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {e.studentLastName}, {e.studentFirstName}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {e.courseName} "{e.division}"
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatShiftLabel(e.shift)}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400 truncate max-w-[140px]">
                          {e.createdByName || 'Secretaría'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  CheckSquare,
  FileArchive,
  FileText,
  Search,
  Square,
} from 'lucide-react';
import {
  buildFichaFileName,
  downloadBulkFichasZip,
} from '../lib/pdfFichaGenerator';
import {
  collectDistinctShifts,
  formatShiftLabel,
  LEVEL_METADATA,
  UNSPECIFIED_SHIFT_FILTER_VALUE,
  UNSPECIFIED_SHIFT_LABEL,
} from '../lib/tucumanTemplates';
import type {
  AcademicYear,
  CourseOffering,
  Enrollment,
  Institution,
  Student,
} from '../types/school';

interface BulkPdfViewProps {
  selectedYear: number;
  academicYears: AcademicYear[];
  offerings: CourseOffering[];
  students: Student[];
  enrollments: Enrollment[];
  institution: Institution;
  onPreviewSinglePdf: (enrollment: Enrollment) => void;
  onLogDocumentActivity: (params: {
    actionType: 'GENERACION_PDF' | 'EXPORTACION_EXCEL';
    entityLabel: string;
    summary: string;
  }) => Promise<void>;
}

type BulkScope =
  | 'all_students'
  | 'single_year'
  | 'course_of_year'
  | 'division_of_year'
  | 'selected_students';

export function BulkPdfView({
  selectedYear,
  academicYears,
  offerings,
  students,
  enrollments,
  institution,
  onPreviewSinglePdf,
  onLogDocumentActivity,
}: BulkPdfViewProps) {
  const levelMeta =
    LEVEL_METADATA[institution.educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const bulkModes: { id: BulkScope; title: string; description: string }[] = [
    {
      id: 'single_year',
      title: 'Un año determinado',
      description: 'Todas las fichas A4 correspondientes a un ciclo lectivo completo.',
    },
    {
      id: 'course_of_year',
      title: `Un ${levelMeta.unitSingular.toLowerCase()} específico`,
      description: `Todas las ${levelMeta.divisionLabel.toLowerCase()}es de un mismo ${levelMeta.unitSingular.toLowerCase()} de un año.`,
    },
    {
      id: 'division_of_year',
      title: `Una ${levelMeta.divisionLabel.toLowerCase()} específica`,
      description: `Fichas de una ${levelMeta.divisionLabel.toLowerCase()} puntual de un ciclo lectivo.`,
    },
    {
      id: 'selected_students',
      title: 'Estudiantes seleccionados',
      description: 'Marcá manualmente los legajos exactos que querés incluir en el paquete ZIP.',
    },
    {
      id: 'all_students',
      title: 'Todos los registros (todos los años)',
      description: 'Genera una ficha PDF independiente por cada inscripción de todos los ciclos.',
    },
  ];

  const sortedYears = useMemo(
    () => [...academicYears].sort((a, b) => a.year - b.year),
    [academicYears]
  );

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const [scope, setScope] = useState<BulkScope>('single_year');
  const [targetYear, setTargetYear] = useState<number>(selectedYear);
  const [courseOrder, setCourseOrder] = useState<number>(1);
  const [offeringId, setOfferingId] = useState<string>('');
  const [shiftFilter, setShiftFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const shiftFilterData = useMemo(
    () => collectDistinctShifts(institution, enrollments),
    [institution, enrollments]
  );

  const yearOfferings = useMemo(
    () =>
      offerings
        .filter((o) => o.year === targetYear)
        .sort((a, b) =>
          a.courseOrder !== b.courseOrder
            ? a.courseOrder - b.courseOrder
            : a.division.localeCompare(b.division, 'es')
        ),
    [offerings, targetYear]
  );

  const courseOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const o of yearOfferings) map.set(o.courseOrder, o.courseName);
    for (const e of enrollments) {
      if (e.year === targetYear) map.set(e.courseOrder, e.courseName);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a - b);
  }, [yearOfferings, enrollments, targetYear]);

  const effectiveCourseOrder = useMemo(() => {
    if (courseOptions.some(([o]) => o === courseOrder)) return courseOrder;
    return courseOptions[0]?.[0] ?? 1;
  }, [courseOptions, courseOrder]);

  const effectiveOfferingId = useMemo(() => {
    if (yearOfferings.some((o) => o.id === offeringId)) return offeringId;
    return yearOfferings[0]?.id || '';
  }, [yearOfferings, offeringId]);

  const candidateList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let base: Enrollment[];
    switch (scope) {
      case 'all_students':
        base = enrollments;
        break;
      case 'single_year':
        base = enrollments.filter((e) => e.year === targetYear);
        break;
      case 'course_of_year':
        base = enrollments.filter(
          (e) => e.year === targetYear && e.courseOrder === effectiveCourseOrder
        );
        break;
      case 'division_of_year':
        base = enrollments.filter(
          (e) => e.year === targetYear && e.offeringId === effectiveOfferingId
        );
        break;
      case 'selected_students':
        base = enrollments.filter((e) => e.year === targetYear);
        break;
    }

    return base
      .filter((e) => {
        if (shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE) {
          if ((e.shift ?? '').trim() !== '') return false;
        } else if (shiftFilter !== 'all') {
          if ((e.shift ?? '').trim().toLowerCase() !== shiftFilter.toLowerCase()) return false;
        }
        if (!q) return true;
        return `${e.year} ${e.enrollmentNumber || ''} ${e.studentPermanentCode} ${e.studentLastName} ${e.studentFirstName} ${e.courseName} ${e.division} ${formatShiftLabel(e.shift)}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
        if (a.division !== b.division) return a.division.localeCompare(b.division, 'es');
        return `${a.studentLastName} ${a.studentFirstName}`.localeCompare(
          `${b.studentLastName} ${b.studentFirstName}`,
          'es'
        );
      });
  }, [scope, enrollments, targetYear, effectiveCourseOrder, effectiveOfferingId, shiftFilter, searchTerm]);

  const finalToGenerate = useMemo(() => {
    if (scope === 'selected_students') {
      return candidateList.filter((e) => selectedIds.has(e.id));
    }
    return candidateList;
  }, [scope, candidateList, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkGenerate = async () => {
    if (finalToGenerate.length === 0) return;
    setGenerating(true);
    setLastResult(null);
    setProgress({ current: 0, total: finalToGenerate.length });

    let zipBase = `${institution.shortName || 'INST'}_FICHAS`;
    if (scope === 'all_students') {
      zipBase = `${institution.shortName || 'INST'}_FICHAS_TODOS_LOS_ANIOS`;
    } else if (scope === 'single_year') {
      zipBase = `${institution.shortName || 'INST'}_FICHAS_${targetYear}`;
    } else if (scope === 'course_of_year') {
      zipBase = `${institution.shortName || 'INST'}_FICHAS_${targetYear}_ORD${effectiveCourseOrder}`;
    } else if (scope === 'division_of_year') {
      const off = yearOfferings.find((o) => o.id === effectiveOfferingId);
      zipBase = off
        ? `${institution.shortName || 'INST'}_FICHAS_${targetYear}_${off.courseOrder}${off.division}`
        : `${institution.shortName || 'INST'}_FICHAS_${targetYear}_DIVISION`;
    } else {
      zipBase = `${institution.shortName || 'INST'}_FICHAS_${targetYear}_SELECCION`;
    }

    try {
      const res = await downloadBulkFichasZip({
        enrollments: finalToGenerate,
        studentsById,
        institution,
        zipFileNameBase: zipBase,
        onProgress: (current, total) => setProgress({ current, total }),
      });
      setLastResult(
        res.count === 1
          ? `Se descargó el PDF individual ${res.zipName}.`
          : `Se generó el paquete ZIP ${res.zipName} con ${res.count} fichas PDF individuales (2 páginas A4 cada una).`
      );
      await onLogDocumentActivity({
        actionType: 'GENERACION_PDF',
        entityLabel: res.zipName,
        summary: `Generación masiva desde módulo PDF: ${res.count} fichas (${scope}, ${institution.officialName}).`,
      });
    } finally {
      setGenerating(false);
      setProgress(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Fichas Individuales de Inscripción en PDF
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Generá fichas institucionales A4 con el escudo, plantilla de{' '}
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {institution.officialName}
            </strong>{' '}
            y pie de trazabilidad administrativa.
          </p>
        </div>

        <button
          type="button"
          onClick={handleBulkGenerate}
          disabled={generating || finalToGenerate.length === 0}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <FileArchive className="w-4 h-4" />
          {generating && progress
            ? `Generando ${progress.current}/${progress.total}...`
            : `GENERAR TODAS LAS FICHAS PDF (${finalToGenerate.length})`}
        </button>
      </div>

      {lastResult && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs rounded-md px-4 py-3">
          {lastResult}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Alcance de generación
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {bulkModes.map((m) => {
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

        <div className="lg:col-span-8 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {scope !== 'all_students' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Año calendario
                  </label>
                  <select
                    value={targetYear}
                    onChange={(e) => setTargetYear(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                  >
                    {sortedYears.map((ay) => (
                      <option key={ay.id} value={ay.year}>
                        {ay.year}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {scope === 'course_of_year' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {levelMeta.unitSingular}
                  </label>
                  <select
                    value={effectiveCourseOrder}
                    onChange={(e) => setCourseOrder(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                  >
                    {courseOptions.map(([order, name]) => (
                      <option key={order} value={order}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {scope === 'division_of_year' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {levelMeta.divisionLabel}
                  </label>
                  <select
                    value={effectiveOfferingId}
                    onChange={(e) => setOfferingId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                  >
                    {yearOfferings.length === 0 ? (
                      <option value="">Sin oferta configurada</option>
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

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Turno
                </label>
                <select
                  value={shiftFilter}
                  onChange={(e) => setShiftFilter(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="all">Todos los turnos</option>
                  {shiftFilterData.options.map((shiftName) => (
                    <option key={shiftName} value={shiftName}>
                      {shiftName}
                    </option>
                  ))}
                  {shiftFilterData.hasUnspecified && (
                    <option value={UNSPECIFIED_SHIFT_FILTER_VALUE}>
                      {UNSPECIFIED_SHIFT_LABEL}
                    </option>
                  )}
                </select>
              </div>

              <div className={scope === 'all_students' ? 'sm:col-span-2' : 'sm:col-span-1'}>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Filtrar listado
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Apellido, nombre o legajo..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                </div>
              </div>
            </div>

            {scope === 'selected_students' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  Marcados para el archivo ZIP:{' '}
                  <strong className="font-mono tabular-nums text-[#0F3D6E] dark:text-sky-400">
                    {finalToGenerate.length}
                  </strong>{' '}
                  de {candidateList.length}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(candidateList.map((e) => e.id)))}
                    className="font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline"
                  >
                    Seleccionar todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Limpiar selección
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Fichas individuales ({candidateList.length})
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Nomenclatura sin DNI/CUIL: AÑO_CURSODIV_APELLIDO_NOMBRE.pdf
              </span>
            </div>

            {candidateList.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No hay inscripciones que coincidan con el filtro seleccionado.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 font-medium sticky top-0">
                      {scope === 'selected_students' && <th className="py-2.5 px-3 w-10">Sel.</th>}
                      <th className="py-2.5 px-4">Estudiante</th>
                      <th className="py-2.5 px-4">Año / {levelMeta.unitSingular}</th>
                      <th className="py-2.5 px-4">Turno</th>
                      <th className="py-2.5 px-4">Archivo PDF</th>
                      <th className="py-2.5 px-4 text-right">Ficha individual</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {candidateList.map((enr) => {
                      const stu = studentsById.get(enr.studentId);
                      const fileName = buildFichaFileName(enr, stu);
                      const checked = selectedIds.has(enr.id);
                      return (
                        <tr
                          key={enr.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          {scope === 'selected_students' && (
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                onClick={() => toggleSelect(enr.id)}
                                className="text-[#0F3D6E] dark:text-sky-400"
                                aria-label={`Seleccionar a ${enr.studentLastName}`}
                              >
                                {checked ? (
                                  <CheckSquare className="w-4 h-4" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400" />
                                )}
                              </button>
                            </td>
                          )}
                          <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                            {stu
                              ? `${stu.lastName}, ${stu.firstName}`
                              : `${enr.studentLastName}, ${enr.studentFirstName}`}
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {enr.enrollmentNumber || enr.studentPermanentCode}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300">
                            <span className="font-mono font-semibold text-[#0F3D6E] dark:text-sky-400">
                              {enr.year}
                            </span>
                            <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                            <span>
                              {enr.courseName} "{enr.division}"
                            </span>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {formatShiftLabel(enr.shift)}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            {fileName}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onPreviewSinglePdf(enr)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DCE8F5] dark:hover:bg-sky-900/60 rounded transition-colors whitespace-nowrap shrink-0"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              GENERAR FICHA PDF
                            </button>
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
      </div>
    </div>
  );
}

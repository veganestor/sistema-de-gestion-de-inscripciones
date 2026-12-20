import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { exportEnrollmentsToExcel } from '../lib/excelExport';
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

interface ComparisonViewProps {
  academicYears: AcademicYear[];
  offerings: CourseOffering[];
  enrollments: Enrollment[];
  students: Student[];
  institution: Institution;
  auditLogs: AuditLogEntry[];
  canExportExcel: boolean;
  onLogDocumentActivity: (params: {
    actionType: 'GENERACION_PDF' | 'EXPORTACION_EXCEL';
    entityLabel: string;
    summary: string;
  }) => Promise<void>;
}

const CHART_COLORS = ['#0F3D6E', '#2563EB', '#0D9488', '#D97706', '#64748B', '#7C3AED'];

export function ComparisonView({
  academicYears,
  offerings,
  enrollments,
  students,
  institution,
  auditLogs,
  canExportExcel,
  onLogDocumentActivity,
}: ComparisonViewProps) {
  const levelMeta =
    LEVEL_METADATA[institution.educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const sortedYears = useMemo(
    () => [...academicYears].sort((a, b) => a.year - b.year),
    [academicYears]
  );

  const [selectedYears, setSelectedYears] = useState<number[]>(() =>
    sortedYears.map((y) => y.year)
  );
  const [shiftFilter, setShiftFilter] = useState<string>('all');

  const shiftFilterData = useMemo(
    () => collectDistinctShifts(institution, enrollments),
    [institution, enrollments]
  );

  const matchesShiftFilter = (rawShift?: string | null) => {
    if (shiftFilter === 'all') return true;
    if (shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE) {
      return !rawShift || !rawShift.trim();
    }
    return (rawShift || '').trim().toLowerCase() === shiftFilter.toLowerCase();
  };

  const scopedEnrollments = useMemo(
    () => enrollments.filter((e) => matchesShiftFilter(e.shift)),
    [enrollments, shiftFilter]
  );

  const scopedOfferings = useMemo(
    () => offerings.filter((o) => matchesShiftFilter(o.shift)),
    [offerings, shiftFilter]
  );

  const activeYears = useMemo(() => {
    const valid = selectedYears.filter((y) => sortedYears.some((sy) => sy.year === y));
    return valid.length > 0 ? valid.sort((a, b) => a - b) : sortedYears.map((y) => y.year);
  }, [selectedYears, sortedYears]);

  const toggleYear = (year: number) => {
    setSelectedYears((prev) => {
      const base = prev.length > 0 ? prev : sortedYears.map((y) => y.year);
      if (base.includes(year)) {
        if (base.length === 1) return base;
        return base.filter((y) => y !== year);
      }
      return [...base, year].sort((a, b) => a - b);
    });
  };

  // Dynamically discover cycles present in the institution's offerings or enrollments
  const dynamicCycles = useMemo(() => {
    const set = new Set<string>();
    for (const o of scopedOfferings) {
      if (activeYears.includes(o.year) && o.cycle) set.add(o.cycle);
    }
    for (const e of scopedEnrollments) {
      if (activeYears.includes(e.year) && e.cycle) set.add(e.cycle);
    }
    const list = Array.from(set);
    if (list.length === 0) return levelMeta.cycleOptions.slice(0, 2);
    return list.slice(0, 4);
  }, [scopedOfferings, scopedEnrollments, activeYears, levelMeta.cycleOptions]);

  const yearSummaryTable = useMemo(() => {
    return activeYears.map((year, idx) => {
      const list = scopedEnrollments.filter((e) => e.year === year);
      const yearOffs = scopedOfferings.filter((o) => o.year === year && o.active);
      const total = list.length;
      const confirmed = list.filter((e) => e.status === 'Confirmada').length;
      const pending = list.filter((e) => e.status === 'Pendiente').length;
      const newcomers = list.filter((e) => e.enrollmentType === 'Ingresante').length;
      const reinscriptions = list.filter((e) => e.enrollmentType === 'Reinscripción').length;
      const capacity = yearOffs.reduce((acc, o) => acc + o.capacity, 0);

      const cycleCounts: Record<string, number> = {};
      for (const cyc of dynamicCycles) {
        cycleCounts[cyc] = list.filter((e) => e.cycle === cyc).length;
      }

      const prevYear = idx > 0 ? activeYears[idx - 1] : null;
      const prevCount =
        prevYear !== null ? scopedEnrollments.filter((e) => e.year === prevYear).length : null;
      const delta = prevCount !== null ? total - prevCount : null;
      const deltaPct =
        prevCount !== null && prevCount > 0
          ? Math.round(((total - prevCount) / prevCount) * 100)
          : null;

      return {
        year,
        divisionsCount: yearOffs.length,
        capacity,
        total,
        confirmed,
        pending,
        newcomers,
        reinscriptions,
        cycleCounts,
        delta,
        deltaPct,
      };
    });
  }, [activeYears, scopedEnrollments, scopedOfferings, dynamicCycles]);

  // Dynamically discover courses/salas/grados instead of hardcoding 1..6 Año
  const byCourseComparison = useMemo(() => {
    const courseNamesByOrder = new Map<number, string>();
    for (const o of scopedOfferings) {
      if (activeYears.includes(o.year) && !courseNamesByOrder.has(o.courseOrder)) {
        courseNamesByOrder.set(o.courseOrder, o.courseName);
      }
    }
    for (const e of scopedEnrollments) {
      if (activeYears.includes(e.year) && !courseNamesByOrder.has(e.courseOrder)) {
        courseNamesByOrder.set(e.courseOrder, e.courseName);
      }
    }

    const sortedOrders = Array.from(courseNamesByOrder.entries()).sort(([a], [b]) => a - b);

    return sortedOrders.map(([order, name]) => {
      const row: Record<string, string | number> = {
        curso: name,
      };
      for (const yr of activeYears) {
        row[String(yr)] = scopedEnrollments.filter(
          (e) => e.year === yr && e.courseOrder === order
        ).length;
      }
      return row;
    });
  }, [activeYears, scopedOfferings, scopedEnrollments]);

  const byShiftComparison = useMemo(() => {
    const labels: string[] = [...shiftFilterData.options];
    if (shiftFilterData.hasUnspecified) labels.push(UNSPECIFIED_SHIFT_LABEL);

    return labels
      .map((shiftLabel) => {
        const perYear = activeYears.map((yr) => ({
          year: yr,
          count: enrollments.filter(
            (e) => e.year === yr && formatShiftLabel(e.shift) === shiftLabel
          ).length,
        }));
        const total = perYear.reduce((acc, cell) => acc + cell.count, 0);
        return { shiftLabel, perYear, total };
      })
      .filter((row) => row.total > 0 || shiftFilterData.options.includes(row.shiftLabel));
  }, [activeYears, enrollments, shiftFilterData]);

  const byOrientationComparison = useMemo(() => {
    const orientations = Array.from(
      new Set(
        scopedEnrollments
          .filter((e) => activeYears.includes(e.year))
          .map((e) => e.orientation)
      )
    ).sort((a, b) => a.localeCompare(b, 'es'));

    return orientations.map((orientation) => {
      const perYear = activeYears.map((yr) => ({
        year: yr,
        count: scopedEnrollments.filter(
          (e) => e.year === yr && e.orientation === orientation
        ).length,
      }));
      return { orientation, perYear };
    });
  }, [activeYears, scopedEnrollments]);

  const handleExportComparison = () => {
    const studentsById = new Map(students.map((s) => [s.id, s]));
    const filtered = scopedEnrollments.filter((e) => activeYears.includes(e.year));
    const shiftSuffix =
      shiftFilter === 'all'
        ? ''
        : `_Turno_${shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE ? 'Sin_Especificar' : shiftFilter}`;
    const fileName = exportEnrollmentsToExcel({
      enrollments: filtered,
      studentsById,
      institution,
      auditLogs,
      fileNameBase: `Comparativa_${activeYears.join('_')}${shiftSuffix}`,
      includeYearSummarySheet: true,
    });
    void onLogDocumentActivity({
      actionType: 'EXPORTACION_EXCEL',
      entityLabel: fileName,
      summary: `Exportación comparativa multianual (${activeYears.join(', ')}${
        shiftFilter === 'all'
          ? ''
          : ` — Turno ${shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE ? UNSPECIFIED_SHIFT_LABEL : shiftFilter}`
      }) con ${filtered.length} inscripciones.`,
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Comparativa Multianual — {institution.shortName || institution.officialName}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Evolución de matrícula, {levelMeta.unitPlural.toLowerCase()} y{' '}
            {levelMeta.orientationLabel.toLowerCase()} ({institution.educationLevel}).
          </p>
        </div>
        {canExportExcel && (
          <button
            type="button"
            onClick={handleExportComparison}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar años seleccionados (.xlsx)
          </button>
        )}
      </div>

      {/* Year & Shift Filter Selection */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
            Años incluidos:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {sortedYears.map((ay) => {
              const checked = activeYears.includes(ay.year);
              return (
                <button
                  key={ay.id}
                  type="button"
                  onClick={() => toggleYear(ay.year)}
                  className={`px-3 py-1.5 text-xs font-mono tabular-nums font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    checked
                      ? 'bg-[#0F3D6E] dark:bg-sky-600 text-white border-[#0F3D6E] dark:border-sky-600'
                      : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {ay.year}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setSelectedYears(sortedYears.map((y) => y.year))}
            className="text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 ml-1"
          >
            Todos
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="comparison-shift-filter"
            className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            Turno:
          </label>
          <select
            id="comparison-shift-filter"
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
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
      </div>

      {/* Inter-annual Summary Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Resumen comparativo por ciclo lectivo
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Año</th>
                <th className="py-2.5 px-4 text-right">{levelMeta.divisionLabel}es</th>
                <th className="py-2.5 px-4 text-right">Total Inscriptos</th>
                <th className="py-2.5 px-4 text-right">Variación</th>
                {dynamicCycles.slice(0, 2).map((cyc) => (
                  <th key={cyc} className="py-2.5 px-4 text-right">
                    {cyc}
                  </th>
                ))}
                <th className="py-2.5 px-4 text-right">Ingresantes</th>
                <th className="py-2.5 px-4 text-right">Reinscripciones</th>
                <th className="py-2.5 px-4 text-right">Confirmadas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm font-mono tabular-nums">
              {yearSummaryTable.map((row) => (
                <tr
                  key={row.year}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-2.5 px-4 font-semibold text-[#0F3D6E] dark:text-sky-400">
                    {row.year}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                    {row.divisionsCount}
                  </td>
                  <td className="py-2.5 px-4 text-right font-semibold text-slate-900 dark:text-slate-100">
                    {row.total}
                  </td>
                  <td className="py-2.5 px-4 text-right text-xs">
                    {row.delta === null ? (
                      <span className="text-slate-400">Base</span>
                    ) : (
                      <span
                        className={
                          row.delta > 0
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : row.delta < 0
                              ? 'text-red-700 dark:text-red-400 font-medium'
                              : 'text-slate-500'
                        }
                      >
                        {row.delta > 0 ? `+${row.delta}` : row.delta}
                        {row.deltaPct !== null
                          ? ` (${row.deltaPct > 0 ? '+' : ''}${row.deltaPct}%)`
                          : ''}
                      </span>
                    )}
                  </td>
                  {dynamicCycles.slice(0, 2).map((cyc) => (
                    <td
                      key={cyc}
                      className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300"
                    >
                      {row.cycleCounts[cyc] ?? 0}
                    </td>
                  ))}
                  <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                    {row.newcomers}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-300">
                    {row.reinscriptions}
                  </td>
                  <td className="py-2.5 px-4 text-right text-emerald-700 dark:text-emerald-400">
                    {row.confirmed}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Inscriptos por {levelMeta.unitSingular.toLowerCase()} comparados entre años
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Distribución comparativa de {levelMeta.unitPlural.toLowerCase()} configurados
            </p>
          </div>
          {byCourseComparison.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Sin oferta o inscripciones registradas para comparar.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={byCourseComparison}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.25} vertical={false} />
                  <XAxis
                    dataKey="curso"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={{ stroke: '#94A3B8', strokeOpacity: 0.4 }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      color: '#F8FAFC',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {activeYears.map((yr, idx) => (
                    <Bar
                      key={yr}
                      dataKey={String(yr)}
                      name={`Año ${yr}`}
                      fill={CHART_COLORS[idx % CHART_COLORS.length]}
                      radius={[3, 3, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tendencia de matrícula por ciclo educativo
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Evolución histórica total y desglose por ciclo configurado
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={yearSummaryTable.map((r) => ({
                  year: String(r.year),
                  Total: r.total,
                  ...r.cycleCounts,
                }))}
                margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.25} vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 12, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                  axisLine={{ stroke: '#94A3B8', strokeOpacity: 0.4 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 12, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    color: '#F8FAFC',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line
                  type="monotone"
                  dataKey="Total"
                  stroke="#0F3D6E"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                />
                {dynamicCycles.map((cyc, idx) => (
                  <Line
                    key={cyc}
                    type="monotone"
                    dataKey={cyc}
                    stroke={CHART_COLORS[(idx + 2) % CHART_COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {byShiftComparison.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Comparativa por turno
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Distribución independiente de inscripciones por turno a través de los ciclos lectivos
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Turno</th>
                  {activeYears.map((yr) => (
                    <th key={yr} className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {yr}
                    </th>
                  ))}
                  <th className="py-2.5 px-4 text-right font-mono tabular-nums">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {byShiftComparison.map((row) => {
                  const isHighlighted =
                    shiftFilter !== 'all' &&
                    ((shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE &&
                      row.shiftLabel === UNSPECIFIED_SHIFT_LABEL) ||
                      row.shiftLabel.toLowerCase() === shiftFilter.toLowerCase());
                  return (
                    <tr
                      key={row.shiftLabel}
                      className={
                        isHighlighted
                          ? 'bg-[#EEF4FA]/70 dark:bg-sky-950/30'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                        {row.shiftLabel === UNSPECIFIED_SHIFT_LABEL
                          ? row.shiftLabel
                          : `Turno ${row.shiftLabel}`}
                      </td>
                      {row.perYear.map((cell) => (
                        <td
                          key={cell.year}
                          className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300"
                        >
                          {cell.count}
                        </td>
                      ))}
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {row.total}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {byOrientationComparison.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Comparativa por {levelMeta.orientationLabel.toLowerCase()}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">{levelMeta.orientationLabel}</th>
                  {activeYears.map((yr) => (
                    <th key={yr} className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {yr}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {byOrientationComparison.map((row) => (
                  <tr
                    key={row.orientation}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                      {row.orientation}
                    </td>
                    {row.perYear.map((cell) => (
                      <td
                        key={cell.year}
                        className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300"
                      >
                        {cell.count}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

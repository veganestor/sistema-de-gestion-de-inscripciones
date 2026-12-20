import { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  Database,
  Download,
  FileText,
  Plus,
  Settings,
  UserPlus,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatShiftLabel,
  formatYearStatus,
  getInstitutionShifts,
  LEVEL_METADATA,
  UNSPECIFIED_SHIFT_LABEL,
} from '../lib/tucumanTemplates';
import type {
  AcademicYear,
  AppSection,
  CourseOffering,
  Enrollment,
  Institution,
  Student,
  UserPermissions,
} from '../types/school';

interface DashboardViewProps {
  institution: Institution;
  permissions: UserPermissions;
  selectedYear: number;
  academicYears: AcademicYear[];
  offerings: CourseOffering[];
  students: Student[];
  enrollments: Enrollment[];
  onSelectYear: (year: number) => void;
  onNavigate: (section: AppSection) => void;
  onOpenNewEnrollment: () => void;
  onLoadSampleDemo: () => Promise<void>;
  loadingDemo: boolean;
}

export function DashboardView({
  institution,
  permissions,
  selectedYear,
  academicYears,
  offerings,
  students,
  enrollments,
  onSelectYear,
  onNavigate,
  onOpenNewEnrollment,
  onLoadSampleDemo,
  loadingDemo,
}: DashboardViewProps) {
  const levelMeta =
    LEVEL_METADATA[institution.educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const activeYearDoc = useMemo(
    () => academicYears.find((y) => y.year === selectedYear) || null,
    [academicYears, selectedYear]
  );

  const yearEnrollments = useMemo(
    () => enrollments.filter((e) => e.year === selectedYear),
    [enrollments, selectedYear]
  );

  const prevYearEnrollments = useMemo(
    () => enrollments.filter((e) => e.year === selectedYear - 1),
    [enrollments, selectedYear]
  );

  const yearOfferings = useMemo(
    () =>
      offerings
        .filter((o) => o.year === selectedYear && o.active)
        .sort((a, b) => {
          if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
          const divCmp = a.division.localeCompare(b.division, 'es');
          if (divCmp !== 0) return divCmp;
          return formatShiftLabel(a.shift).localeCompare(formatShiftLabel(b.shift), 'es');
        }),
    [offerings, selectedYear]
  );

  const kpis = useMemo(() => {
    const total = yearEnrollments.length;
    const confirmed = yearEnrollments.filter((e) => e.status === 'Confirmada').length;
    const pending = yearEnrollments.filter((e) => e.status === 'Pendiente').length;
    const reinscriptions = yearEnrollments.filter((e) => e.enrollmentType === 'Reinscripción').length;
    const newcomers = yearEnrollments.filter((e) => e.enrollmentType === 'Ingresante').length;
    const totalCapacity = yearOfferings.reduce((acc, o) => acc + o.capacity, 0);
    const occupancyPct = totalCapacity > 0 ? Math.round((total / totalCapacity) * 100) : 0;
    const prevTotal = prevYearEnrollments.length;
    const deltaPrev = prevTotal > 0 ? total - prevTotal : null;

    return {
      total,
      confirmed,
      pending,
      reinscriptions,
      newcomers,
      totalCapacity,
      occupancyPct,
      deltaPrev,
    };
  }, [yearEnrollments, prevYearEnrollments, yearOfferings]);

  const divisionBreakdown = useMemo(() => {
    const countsByOffering = new Map<string, { total: number; confirmed: number; pending: number }>();
    for (const e of yearEnrollments) {
      const curr = countsByOffering.get(e.offeringId) || { total: 0, confirmed: 0, pending: 0 };
      curr.total += 1;
      if (e.status === 'Confirmada') curr.confirmed += 1;
      if (e.status === 'Pendiente') curr.pending += 1;
      countsByOffering.set(e.offeringId, curr);
    }

    return yearOfferings.map((o) => {
      const stats = countsByOffering.get(o.id) || { total: 0, confirmed: 0, pending: 0 };
      const pct = o.capacity > 0 ? Math.round((stats.total / o.capacity) * 100) : 0;
      return {
        offering: o,
        ...stats,
        pct,
      };
    });
  }, [yearOfferings, yearEnrollments]);

  const shiftBreakdown = useMemo(() => {
    const counts = new Map<string, { total: number; confirmed: number }>();
    const configured = getInstitutionShifts(institution);
    for (const s of configured) {
      if (s.active) {
        counts.set(s.name, { total: 0, confirmed: 0 });
      }
    }
    for (const e of yearEnrollments) {
      const label = formatShiftLabel(e.shift);
      const curr = counts.get(label) || { total: 0, confirmed: 0 };
      curr.total += 1;
      if (e.status === 'Confirmada') curr.confirmed += 1;
      counts.set(label, curr);
    }

    const totalYear = yearEnrollments.length;
    const entries = Array.from(counts.entries()).map(([shift, stats]) => ({
      shift,
      total: stats.total,
      confirmed: stats.confirmed,
      pct: totalYear > 0 ? Math.round((stats.total / totalYear) * 100) : 0,
    }));

    return entries.sort((a, b) => {
      if (a.shift === UNSPECIFIED_SHIFT_LABEL) return 1;
      if (b.shift === UNSPECIFIED_SHIFT_LABEL) return -1;
      const idxA = configured.findIndex((c) => c.name.toLowerCase() === a.shift.toLowerCase());
      const idxB = configured.findIndex((c) => c.name.toLowerCase() === b.shift.toLowerCase());
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.shift.localeCompare(b.shift, 'es');
    });
  }, [institution, yearEnrollments]);

  const multiYearChartData = useMemo(() => {
    const sortedYears = [...academicYears].sort((a, b) => a.year - b.year);
    return sortedYears.map((ay) => {
      const list = enrollments.filter((e) => e.year === ay.year);
      return {
        year: String(ay.year),
        yearNum: ay.year,
        Total: list.length,
        Confirmadas: list.filter((e) => e.status === 'Confirmada').length,
        Pendientes: list.filter((e) => e.status === 'Pendiente').length,
      };
    });
  }, [academicYears, enrollments]);

  return (
    <div className="space-y-8">
      {/* Contextual Institutional & Year Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start gap-4 min-w-0">
          {institution.logoDataUrl && (
            <img
              src={institution.logoDataUrl}
              alt={`Escudo de ${institution.officialName}`}
              className="w-12 h-12 object-contain rounded-md border border-slate-200 dark:border-slate-700 bg-white p-1 shrink-0"
            />
          )}
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {institution.officialName}
              </span>
              <span aria-hidden="true">·</span>
              <span>{institution.educationLevel}</span>
              {institution.cue && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">CUE {institution.cue}</span>
                </>
              )}
              {institution.locality && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {institution.locality}
                    {institution.department ? `, ${institution.department}` : ''}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Panel de Inscripciones — Ciclo Lectivo{' '}
              <span className="font-mono tabular-nums text-[#0F3D6E] dark:text-sky-400">
                {selectedYear}
              </span>
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Estado del ciclo:{' '}
                <strong className="font-medium text-slate-800 dark:text-slate-200">
                  {activeYearDoc ? formatYearStatus(activeYearDoc.status) : 'Sin configurar'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {yearOfferings.length} {levelMeta.unitPlural.toLowerCase()} / divisiones habilitadas
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{students.length} legajos permanentes</span>
              {institution.directorName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Dirección: {institution.directorName}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('comparison')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Comparar años
          </button>
          {permissions.canGeneratePdf && (
            <button
              type="button"
              onClick={() => onNavigate('pdf')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              Fichas PDF
            </button>
          )}
          {permissions.canExportExcel && (
            <button
              type="button"
              onClick={() => onNavigate('export')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar Excel
            </button>
          )}
          {permissions.canCreateEnrollments && (
            <button
              type="button"
              onClick={onOpenNewEnrollment}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Nueva inscripción {selectedYear}
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Calendar Year Switcher Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1 whitespace-nowrap">
            Año calendario:
          </span>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            {academicYears.map((ay) => {
              const active = ay.year === selectedYear;
              return (
                <button
                  key={ay.id}
                  type="button"
                  onClick={() => onSelectYear(ay.year)}
                  className={`px-3 py-1.5 text-xs font-mono tabular-nums font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0F3D6E] dark:bg-sky-600 text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-700'
                  }`}
                >
                  {ay.year}
                </button>
              );
            })}
          </div>
        </div>
        {permissions.canConfigureAcademic && (
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Administrar años y oferta
          </button>
        )}
      </div>

      {/* KPI Strip — Single-elevation, hairline divided */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Inscriptos en {selectedYear}
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.total}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis.deltaPrev !== null ? (
              <span>
                {kpis.deltaPrev >= 0 ? `+${kpis.deltaPrev}` : kpis.deltaPrev} respecto a{' '}
                {selectedYear - 1}
              </span>
            ) : (
              <span>Sin registros en {selectedYear - 1}</span>
            )}
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Confirmadas / Pendientes
          </div>
          <div className="flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-3xl font-bold text-emerald-700 dark:text-emerald-400">
              {kpis.confirmed}
            </span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="text-xl font-semibold text-amber-700 dark:text-amber-400">
              {kpis.pending}
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Confirmadas · Pendientes de doc.
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Reinscripciones / Ingresantes
          </div>
          <div className="flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-3xl font-bold text-slate-900 dark:text-slate-100">
              {kpis.reinscriptions}
            </span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="text-xl font-semibold text-[#0F3D6E] dark:text-sky-400">
              {kpis.newcomers}
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Continuidad institucional · Nuevos ingresos
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Ocupación de oferta {selectedYear}
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.occupancyPct}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis.total} de {kpis.totalCapacity} vacantes configuradas
          </div>
        </div>
      </div>

      {/* Shift Distribution Strip */}
      {shiftBreakdown.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Distribución por turno — Ciclo {selectedYear}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {yearEnrollments.length} inscripciones totales
            </span>
          </div>
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              shiftBreakdown.length === 3
                ? 'lg:grid-cols-3'
                : shiftBreakdown.length >= 4
                  ? 'lg:grid-cols-4'
                  : ''
            } divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800`}
          >
            {shiftBreakdown.map((item) => (
              <div key={item.shift} className="px-5 py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
                    {item.shift === UNSPECIFIED_SHIFT_LABEL ? item.shift : `Turno ${item.shift}`}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {item.pct}%
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {item.total}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {item.confirmed} conf.
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty-State Action Banner */}
      {enrollments.length === 0 && permissions.canCreateEnrollments && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {institution.officialName} lista para comenzar a inscribir en {selectedYear}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Podés cargar la primera inscripción manualmente ahora mismo o generar un lote de
              ejemplo multianual ({selectedYear} y {selectedYear + 1}) adaptado a{' '}
              {institution.educationLevel} para probar legajos, PDF A4 y planillas Excel.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onLoadSampleDemo}
              disabled={loadingDemo}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              {loadingDemo
                ? 'Cargando ejemplo...'
                : `Cargar ejemplo (${selectedYear}–${selectedYear + 1})`}
            </button>
            <button
              type="button"
              onClick={onOpenNewEnrollment}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] dark:hover:bg-sky-500 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Registrar primera inscripción
            </button>
          </div>
        </div>
      )}

      {/* Main Content Split: Distribution + Multi-Year Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Matrícula por {levelMeta.unitSingular.toLowerCase()} y{' '}
                {levelMeta.divisionLabel.toLowerCase()} ({selectedYear})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Oferta educativa independiente configurada para el ciclo {selectedYear}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('enrollments')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              Ver padrón
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {divisionBreakdown.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No hay {levelMeta.unitPlural.toLowerCase()} configurados para el año {selectedYear}.
              </p>
              {permissions.canConfigureAcademic && (
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors"
                >
                  <Settings className="w-3.5 h-3.5" />
                  Configurar oferta para {selectedYear}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">
                      {levelMeta.unitSingular} / {levelMeta.divisionLabel}
                    </th>
                    <th className="py-2.5 px-4">Ciclo y {levelMeta.orientationLabel}</th>
                    <th className="py-2.5 px-4">Turno</th>
                    <th className="py-2.5 px-4 text-right">Inscriptos</th>
                    <th className="py-2.5 px-4 text-right">Cupo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {divisionBreakdown.map(({ offering, total, confirmed, pending, pct }) => (
                    <tr
                      key={offering.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {offering.courseName} "{offering.division}"
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="text-xs text-slate-800 dark:text-slate-200">
                          {offering.orientation}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {offering.cycle}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatShiftLabel(offering.shift)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {total}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1.5">
                          ({confirmed} conf. / {pending} pend.)
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {offering.capacity} ({pct}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Evolución interanual de matrícula
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Comparativa rápida entre los ciclos lectivos registrados
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('comparison')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              Ver detalle
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5">
            {multiYearChartData.length === 0 ? (
              <div className="h-60 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Agregá años lectivos desde Oferta y Años para visualizar la evolución.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={multiYearChartData}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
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
                    <Bar dataKey="Confirmadas" stackId="a" fill="#0F3D6E" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="Pendientes" stackId="a" fill="#D97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 bg-[#0F3D6E] inline-block rounded-xs" />
                  Confirmadas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 bg-amber-600 inline-block rounded-xs" />
                  Pendientes
                </span>
              </div>
              <span className="font-mono tabular-nums">
                Total histórico: {enrollments.length}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

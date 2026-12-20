import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Edit3,
  Plus,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import {
  formatShiftLabel,
  formatYearStatus,
  getActiveInstitutionShifts,
  LEVEL_METADATA,
  TUCUMAN_ORIENTATIONS,
} from '../lib/tucumanTemplates';
import { BackupSettingsPanel } from './BackupSettingsPanel';
import {
  FIELD_LIMITS,
  type AcademicYear,
  type AppUser,
  type CourseOffering,
  type Enrollment,
  type Institution,
  type SchoolShift,
  type YearStatus,
} from '../types/school';

interface SettingsViewProps {
  actor: AppUser;
  institution: Institution;
  selectedYear: number;
  academicYears: AcademicYear[];
  offerings: CourseOffering[];
  enrollments: Enrollment[];
  canManageInstitutions: boolean;
  initialTab?: 'years' | 'offerings' | 'backups';
  onOpenInstitutionsConfig: () => void;
  onDatabaseRestored?: () => Promise<void>;
  onCreateYear: (params: {
    year: number;
    status: YearStatus;
    notes: string;
    sourceYearToCopy: number | null;
    useLevelTemplate: boolean;
    templateOrientation: string;
  }) => Promise<void>;
  onUpdateYear: (
    academicYearDocId: string,
    updates: { label: string; status: YearStatus; notes: string }
  ) => Promise<void>;
  onSetDefaultYear: (year: number) => Promise<void>;
  onCreateOffering: (params: {
    academicYear: AcademicYear;
    courseOrder: number;
    courseName: string;
    division: string;
    cycle: string;
    orientation: string;
    shift: SchoolShift;
    capacity: number;
  }) => Promise<void>;
  onUpdateOffering: (
    offeringId: string,
    updates: {
      courseOrder: number;
      courseName: string;
      division: string;
      cycle: string;
      orientation: string;
      shift: SchoolShift;
      capacity: number;
      active: boolean;
    }
  ) => Promise<void>;
  onDeleteOffering: (offering: CourseOffering) => Promise<void>;
  onCopyOfferingsBetweenYears: (sourceYear: number, targetYear: AcademicYear) => Promise<number>;
}

type SettingsTab = 'years' | 'offerings' | 'backups';

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400';

export function SettingsView({
  actor,
  institution,
  selectedYear,
  academicYears,
  offerings,
  enrollments,
  canManageInstitutions,
  initialTab = 'years',
  onOpenInstitutionsConfig,
  onDatabaseRestored,
  onCreateYear,
  onUpdateYear,
  onSetDefaultYear,
  onCreateOffering,
  onUpdateOffering,
  onDeleteOffering,
  onCopyOfferingsBetweenYears,
}: SettingsViewProps) {
  const levelMeta =
    LEVEL_METADATA[institution.educationLevel] || LEVEL_METADATA['Educación Secundaria'];

  const [tab, setTab] = useState<SettingsTab>(initialTab);

  const sortedYears = useMemo(
    () => [...academicYears].sort((a, b) => a.year - b.year),
    [academicYears]
  );

  // Add Year Form State
  const nextSuggestedYear = useMemo(() => {
    const maxY = sortedYears.reduce((acc, y) => Math.max(acc, y.year), selectedYear);
    return maxY + 1;
  }, [sortedYears, selectedYear]);

  const [newYearNum, setNewYearNum] = useState<string>(String(nextSuggestedYear));
  const [newYearStatus, setNewYearStatus] = useState<YearStatus>('planificacion');
  const [newYearNotes, setNewYearNotes] = useState('');
  const [newYearSeedMode, setNewYearSeedMode] = useState<'copy' | 'template' | 'empty'>(
    sortedYears.length > 0 ? 'copy' : 'template'
  );
  const [copySourceYear, setCopySourceYear] = useState<number>(selectedYear);
  const [templateOrientation, setTemplateOrientation] = useState<string>(
    'Ciencias Sociales y Humanidades'
  );
  const [creatingYear, setCreatingYear] = useState(false);
  const [yearError, setYearError] = useState<string | null>(null);

  // Offerings Tab State
  const [configYearNum, setConfigYearNum] = useState<number>(selectedYear);
  const activeConfigYear = useMemo(
    () => sortedYears.find((y) => y.year === configYearNum) || sortedYears[0] || null,
    [sortedYears, configYearNum]
  );

  const activeInstitutionShifts = useMemo(
    () => getActiveInstitutionShifts(institution),
    [institution]
  );

  const offeringsForConfigYear = useMemo(
    () =>
      offerings
        .filter((o) => activeConfigYear && o.year === activeConfigYear.year)
        .sort((a, b) => {
          if (a.courseOrder !== b.courseOrder) return a.courseOrder - b.courseOrder;
          const divCmp = a.division.localeCompare(b.division, 'es');
          if (divCmp !== 0) return divCmp;
          return formatShiftLabel(a.shift).localeCompare(formatShiftLabel(b.shift), 'es');
        }),
    [offerings, activeConfigYear]
  );

  const defaultCourseName = useMemo(() => {
    switch (institution.educationLevel) {
      case 'Educación Inicial':
        return 'Sala de 4 años';
      case 'Educación Primaria':
        return '1.º Grado';
      case 'Educación Especial':
        return 'Trayecto Integral';
      case 'Educación Permanente de Jóvenes y Adultos':
        return '1.º Año EPJA';
      default:
        return '1.º Año';
    }
  }, [institution.educationLevel]);

  const [editingOfferingId, setEditingOfferingId] = useState<string | null>(null);
  const [offCourseOrder, setOffCourseOrder] = useState<number>(1);
  const [offCourseName, setOffCourseName] = useState<string>(defaultCourseName);
  const [offDivision, setOffDivision] = useState<string>('A');
  const [offCycle, setOffCycle] = useState<string>(levelMeta.cycleOptions[0] || 'General');
  const [offOrientation, setOffOrientation] = useState<string>(
    institution.modality || 'Educación Común'
  );
  const [offShift, setOffShift] = useState<SchoolShift>('Mañana');
  const [offCapacity, setOffCapacity] = useState<number>(30);
  const [offActive, setOffActive] = useState<boolean>(true);
  const [savingOffering, setSavingOffering] = useState(false);
  const [copyFromYearInOfferings, setCopyFromYearInOfferings] = useState<number>(
    sortedYears[0]?.year ?? selectedYear
  );
  const [copyingOfferings, setCopyingOfferings] = useState(false);
  const [offeringFeedback, setOfferingFeedback] = useState<string | null>(null);

  const handleAddYearSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setYearError(null);
    const parsed = Number(newYearNum);
    if (
      !Number.isInteger(parsed) ||
      parsed < FIELD_LIMITS.yearMin ||
      parsed > FIELD_LIMITS.yearMax
    ) {
      setYearError(
        `Ingresá un año calendario válido entre ${FIELD_LIMITS.yearMin} y ${FIELD_LIMITS.yearMax}.`
      );
      return;
    }
    if (sortedYears.some((y) => y.year === parsed)) {
      setYearError(`El ciclo lectivo ${parsed} ya se encuentra configurado.`);
      return;
    }

    setCreatingYear(true);
    try {
      await onCreateYear({
        year: parsed,
        status: newYearStatus,
        notes: newYearNotes,
        sourceYearToCopy: newYearSeedMode === 'copy' ? copySourceYear : null,
        useLevelTemplate: newYearSeedMode === 'template',
        templateOrientation,
      });
      setNewYearNum(String(parsed + 1));
      setNewYearNotes('');
      setConfigYearNum(parsed);
    } catch (err) {
      setYearError(err instanceof Error ? err.message : 'No se pudo agregar el año.');
    } finally {
      setCreatingYear(false);
    }
  };

  const resetOfferingForm = () => {
    setEditingOfferingId(null);
    setOffCourseOrder(1);
    setOffCourseName(defaultCourseName);
    setOffDivision('A');
    setOffCycle(levelMeta.cycleOptions[0] || 'General');
    setOffOrientation(institution.modality || 'Educación Común');
    setOffShift('Mañana');
    setOffCapacity(30);
    setOffActive(true);
  };

  const handleEditOfferingClick = (o: CourseOffering) => {
    setEditingOfferingId(o.id);
    setOffCourseOrder(o.courseOrder);
    setOffCourseName(o.courseName);
    setOffDivision(o.division);
    setOffCycle(o.cycle);
    setOffOrientation(o.orientation);
    setOffShift(o.shift);
    setOffCapacity(o.capacity);
    setOffActive(o.active);
    setOfferingFeedback(null);
  };

  const handleSaveOffering = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConfigYear) return;
    setOfferingFeedback(null);
    setSavingOffering(true);
    try {
      if (editingOfferingId) {
        await onUpdateOffering(editingOfferingId, {
          courseOrder: offCourseOrder,
          courseName: offCourseName,
          division: offDivision,
          cycle: offCycle,
          orientation: offOrientation,
          shift: offShift,
          capacity: offCapacity,
          active: offActive,
        });
        setOfferingFeedback('Oferta actualizada correctamente.');
      } else {
        await onCreateOffering({
          academicYear: activeConfigYear,
          courseOrder: offCourseOrder,
          courseName: offCourseName,
          division: offDivision,
          cycle: offCycle,
          orientation: offOrientation,
          shift: offShift,
          capacity: offCapacity,
        });
        setOfferingFeedback(
          `Se agregó ${offCourseName} "${offDivision}" al ciclo lectivo ${activeConfigYear.year}.`
        );
      }
      resetOfferingForm();
    } finally {
      setSavingOffering(false);
    }
  };

  const handleCopyOfferings = async () => {
    if (!activeConfigYear || copyFromYearInOfferings === activeConfigYear.year) return;
    setCopyingOfferings(true);
    setOfferingFeedback(null);
    try {
      const added = await onCopyOfferingsBetweenYears(copyFromYearInOfferings, activeConfigYear);
      setOfferingFeedback(
        added > 0
          ? `Se copiaron ${added} divisiones desde ${copyFromYearInOfferings} hacia ${activeConfigYear.year}.`
          : `Toda la oferta de ${copyFromYearInOfferings} ya existía en ${activeConfigYear.year}.`
      );
    } finally {
      setCopyingOfferings(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Ciclos Lectivos y Oferta Académica
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {institution.officialName} ({institution.educationLevel}) — Administrá años calendario
            y {levelMeta.unitPlural.toLowerCase()} de cada año de manera independiente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageInstitutions && (
            <button
              type="button"
              onClick={onOpenInstitutionsConfig}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DCE8F5] dark:hover:bg-sky-900/60 rounded-md transition-colors whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5" />
              Identidad, Escudo y Plantilla PDF
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-fit">
            {[
              { id: 'years' as const, label: 'Ciclos lectivos (Años)' },
              { id: 'offerings' as const, label: `Oferta (${levelMeta.unitPlural})` },
              { id: 'backups' as const, label: 'Copias de seguridad' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* TAB 1: ACADEMIC YEARS MANAGEMENT */}
      {tab === 'years' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddYearSubmit}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Agregar nuevo año calendario
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Habilitá años pasados (carga histórica) o futuros (2028, 2029, 2030...) sin modificar registros existentes.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Año calendario *
                </label>
                <input
                  type="number"
                  min={FIELD_LIMITS.yearMin}
                  max={FIELD_LIMITS.yearMax}
                  required
                  value={newYearNum}
                  onChange={(e) => setNewYearNum(e.target.value)}
                  placeholder="Ej. 2028"
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Estado
                </label>
                <select
                  value={newYearStatus}
                  onChange={(e) => setNewYearStatus(e.target.value as YearStatus)}
                  className={INPUT_CLASS}
                >
                  <option value="planificacion">En planificación</option>
                  <option value="abierto">Abierto</option>
                  <option value="cerrado">Cerrado</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Oferta educativa inicial para este año
              </label>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                {sortedYears.length > 0 && (
                  <>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="seedMode"
                        checked={newYearSeedMode === 'copy'}
                        onChange={() => setNewYearSeedMode('copy')}
                        className="mt-0.5"
                      />
                      <span>Copiar {levelMeta.unitPlural.toLowerCase()} desde otro año existente</span>
                    </label>
                    {newYearSeedMode === 'copy' && (
                      <div className="pl-5">
                        <select
                          value={copySourceYear}
                          onChange={(e) => setCopySourceYear(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                        >
                          {sortedYears.map((y) => (
                            <option key={y.id} value={y.year}>
                              Copiar oferta de {y.year} (
                              {offerings.filter((o) => o.year === y.year).length} divisiones)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}

                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="seedMode"
                    checked={newYearSeedMode === 'template'}
                    onChange={() => setNewYearSeedMode('template')}
                    className="mt-0.5"
                  />
                  <span>Crear plantilla sugerida para {institution.educationLevel}</span>
                </label>
                {newYearSeedMode === 'template' &&
                  (institution.educationLevel === 'Educación Secundaria' ||
                    institution.educationLevel === 'Educación Técnico Profesional' ||
                    institution.educationLevel === 'Educación Permanente de Jóvenes y Adultos') && (
                    <div className="pl-5">
                      <select
                        value={templateOrientation}
                        onChange={(e) => setTemplateOrientation(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                      >
                        {TUCUMAN_ORIENTATIONS.filter((o) => o !== 'Ciclo Básico').map((ori) => (
                          <option key={ori} value={ori}>
                            {levelMeta.orientationLabel}: {ori}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="seedMode"
                    checked={newYearSeedMode === 'empty'}
                    onChange={() => setNewYearSeedMode('empty')}
                    className="mt-0.5"
                  />
                  <span>Crear año vacío y configurar oferta manualmente</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Notas del ciclo (opcional)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.notes}
                value={newYearNotes}
                onChange={(e) => setNewYearNotes(e.target.value)}
                placeholder="Ej. Apertura de nueva sección turno tarde"
                className={INPUT_CLASS}
              />
            </div>

            {yearError && (
              <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">
                {yearError}
              </p>
            )}

            <button
              type="submit"
              disabled={creatingYear}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-50 transition-colors"
            >
              <Plus className="w-4 h-4" />
              {creatingYear ? 'Creando ciclo...' : 'Agregar año calendario'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Años calendario configurados ({sortedYears.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Los registros de años anteriores se conservan intactos al agregar nuevos ciclos.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">Año</th>
                    <th className="py-2.5 px-4">Estado</th>
                    <th className="py-2.5 px-4 text-right">Oferta</th>
                    <th className="py-2.5 px-4 text-right">Inscriptos</th>
                    <th className="py-2.5 px-4 text-right">Predeterminado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {sortedYears.map((ay) => {
                    const isDefault = institution.currentYear === ay.year;
                    const divCount = offerings.filter((o) => o.year === ay.year && o.active).length;
                    const enrCount = enrollments.filter((e) => e.year === ay.year).length;
                    return (
                      <tr
                        key={ay.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-3 px-4">
                          <div className="font-mono tabular-nums font-bold text-[#0F3D6E] dark:text-sky-400">
                            {ay.year}
                          </div>
                          {ay.notes && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                              {ay.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={ay.status}
                            aria-label={`Estado del año ${ay.year}`}
                            onChange={(e) =>
                              onUpdateYear(ay.id, {
                                label: ay.label,
                                status: e.target.value as YearStatus,
                                notes: ay.notes,
                              })
                            }
                            className="px-2 py-1 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                          >
                            <option value="planificacion">{formatYearStatus('planificacion')}</option>
                            <option value="abierto">{formatYearStatus('abierto')}</option>
                            <option value="cerrado">{formatYearStatus('cerrado')}</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setConfigYearNum(ay.year);
                              setTab('offerings');
                            }}
                            className="text-[#0F3D6E] dark:text-sky-400 hover:underline font-medium"
                          >
                            {divCount} unid.
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {enrCount}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isDefault ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <Star className="w-3.5 h-3.5 fill-current" />
                              Inicial
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSetDefaultYear(ay.year)}
                              className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-[#0F3D6E] dark:hover:text-sky-400 hover:underline"
                            >
                              Definir inicial
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LEVEL-AGNOSTIC EDUCATIONAL OFFERINGS PER YEAR */}
      {tab === 'offerings' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Editando oferta del año:
              </span>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
                {sortedYears.map((ay) => (
                  <button
                    key={ay.id}
                    type="button"
                    onClick={() => {
                      setConfigYearNum(ay.year);
                      resetOfferingForm();
                      setOfferingFeedback(null);
                    }}
                    className={`px-3 py-1 text-xs font-mono tabular-nums font-medium rounded transition-colors ${
                      activeConfigYear?.year === ay.year
                        ? 'bg-[#0F3D6E] dark:bg-sky-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                    }`}
                  >
                    {ay.year}
                  </button>
                ))}
              </div>
            </div>

            {sortedYears.length > 1 && activeConfigYear && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={copyFromYearInOfferings}
                  onChange={(e) => setCopyFromYearInOfferings(Number(e.target.value))}
                  aria-label="Copiar oferta desde año"
                  className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  {sortedYears
                    .filter((y) => y.year !== activeConfigYear.year)
                    .map((y) => (
                      <option key={y.id} value={y.year}>
                        Desde {y.year}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={copyingOfferings || copyFromYearInOfferings === activeConfigYear.year}
                  onClick={handleCopyOfferings}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copyingOfferings ? 'Copiando...' : `Copiar a ${activeConfigYear.year}`}
                </button>
              </div>
            )}
          </div>

          {offeringFeedback && (
            <div className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-md px-4 py-2.5 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{offeringFeedback}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleSaveOffering}
              className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {editingOfferingId
                    ? `Editar ${levelMeta.unitSingular.toLowerCase()} (${activeConfigYear?.year})`
                    : `Agregar ${levelMeta.unitSingular.toLowerCase()} / ${levelMeta.divisionLabel.toLowerCase()} (${activeConfigYear?.year})`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configurable libremente según {institution.educationLevel} sin afectar años anteriores.
                </p>
              </div>

              <div className="grid grid-cols-12 gap-3">
                <div className="col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Orden *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={offCourseOrder}
                    onChange={(e) => setOffCourseOrder(Number(e.target.value))}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>

                <div className="col-span-6">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {levelMeta.unitSingular} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.courseName}
                    value={offCourseName}
                    onChange={(e) => setOffCourseName(e.target.value)}
                    placeholder={defaultCourseName}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {levelMeta.divisionLabel} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.division}
                    value={offDivision}
                    onChange={(e) => setOffDivision(e.target.value)}
                    placeholder="A, B..."
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Ciclo / Etapa *
                </label>
                <input
                  type="text"
                  list="level-cycle-options"
                  required
                  maxLength={FIELD_LIMITS.cycle}
                  value={offCycle}
                  onChange={(e) => setOffCycle(e.target.value)}
                  className={INPUT_CLASS}
                />
                <datalist id="level-cycle-options">
                  {levelMeta.cycleOptions.map((cyc) => (
                    <option key={cyc} value={cyc} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {levelMeta.orientationLabel} *
                </label>
                <input
                  type="text"
                  list="tucuman-orientations"
                  required
                  maxLength={FIELD_LIMITS.orientation}
                  value={offOrientation}
                  onChange={(e) => setOffOrientation(e.target.value)}
                  className={INPUT_CLASS}
                />
                <datalist id="tucuman-orientations">
                  {TUCUMAN_ORIENTATIONS.map((ori) => (
                    <option key={ori} value={ori} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Turno *
                  </label>
                  <select
                    value={offShift}
                    onChange={(e) => setOffShift(e.target.value as SchoolShift)}
                    className={INPUT_CLASS}
                  >
                    {activeInstitutionShifts.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                    {offShift &&
                      !activeInstitutionShifts.some(
                        (s) => s.name.toLowerCase() === offShift.trim().toLowerCase()
                      ) && (
                        <option value={offShift}>{offShift} (desactivado)</option>
                      )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Cupo estimado
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    required
                    value={offCapacity}
                    onChange={(e) => setOffCapacity(Number(e.target.value))}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {editingOfferingId && (
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={offActive}
                    onChange={(e) => setOffActive(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600"
                  />
                  <span>Habilitada para nuevas inscripciones en {activeConfigYear?.year}</span>
                </label>
              )}

              <div className="flex items-center gap-2 pt-1">
                {editingOfferingId && (
                  <button
                    type="button"
                    onClick={resetOfferingForm}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingOffering || !activeConfigYear}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-50"
                >
                  {editingOfferingId ? (
                    <Save className="w-3.5 h-3.5" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  {savingOffering
                    ? 'Guardando...'
                    : editingOfferingId
                      ? 'Guardar cambios'
                      : `Agregar a ${activeConfigYear?.year}`}
                </button>
              </div>
            </form>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Oferta configurada para {activeConfigYear?.year} ({offeringsForConfigYear.length})
                </h2>
              </div>

              {offeringsForConfigYear.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Este ciclo lectivo todavía no tiene oferta configurada. Agregá unidades desde el
                  formulario o copiá la estructura de otro año.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4">
                          {levelMeta.unitSingular} / {levelMeta.divisionLabel}
                        </th>
                        <th className="py-2.5 px-4">Turno</th>
                        <th className="py-2.5 px-4">
                          {levelMeta.orientationLabel}
                        </th>
                        <th className="py-2.5 px-4 text-right">Inscriptos / Cupo</th>
                        <th className="py-2.5 px-4 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {offeringsForConfigYear.map((o) => {
                        const usedCount = enrollments.filter((e) => e.offeringId === o.id).length;
                        return (
                          <tr
                            key={o.id}
                            className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                              !o.active ? 'opacity-60' : ''
                            }`}
                          >
                            <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {o.courseName} "{o.division}"
                              {!o.active && (
                                <span className="ml-2 text-[11px] text-slate-500">(Inactiva)</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatShiftLabel(o.shift)}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="text-xs text-slate-800 dark:text-slate-200">
                                {o.orientation}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {o.cycle}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {usedCount} / {o.capacity}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Editar"
                                  onClick={() => handleEditOfferingClick(o)}
                                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-[#0F3D6E] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={usedCount > 0}
                                  title={
                                    usedCount > 0
                                      ? 'Tiene inscripciones registradas: desactivala en lugar de eliminarla'
                                      : 'Eliminar'
                                  }
                                  onClick={() => onDeleteOffering(o)}
                                  className="p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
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
      )}

      {/* TAB 3: LOCAL SQLITE BACKUPS & RECOVERY */}
      {tab === 'backups' && (
        <BackupSettingsPanel actor={actor} onDatabaseRestored={onDatabaseRestored} />
      )}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  Download,
  Edit3,
  FileArchive,
  FileText,
  Save,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { exportStudentHistoryToExcel } from '../lib/excelExport';
import {
  buildDefaultTemplateConfig,
  collectDistinctShifts,
  formatShiftLabel,
  UNSPECIFIED_SHIFT_FILTER_VALUE,
  UNSPECIFIED_SHIFT_LABEL,
} from '../lib/tucumanTemplates';
import {
  createEmptyExtendedInfo,
  FIELD_LIMITS,
  type AuditLogEntry,
  type Enrollment,
  type Institution,
  type Student,
  type StudentFormInput,
  type UserPermissions,
  type YesNoUnknown,
} from '../types/school';

interface StudentsViewProps {
  students: Student[];
  enrollments: Enrollment[];
  institution: Institution;
  auditLogs: AuditLogEntry[];
  permissions: UserPermissions;
  focusedStudentId: string | null;
  onFocusStudent: (studentId: string | null) => void;
  onReenrollStudent: (student: Student) => void;
  onUpdateStudentProfile: (studentId: string, input: StudentFormInput) => Promise<void>;
  onOpenNewEnrollment: () => void;
  onPreviewFichaPdf: (enrollment: Enrollment) => void;
  onOpenBulkPdf: () => void;
  onLogDocumentActivity: (params: {
    actionType: 'GENERACION_PDF' | 'EXPORTACION_EXCEL';
    entityLabel: string;
    summary: string;
  }) => Promise<void>;
}

function yesNoText(val?: string): string {
  if (val === 'si') return 'Sí';
  if (val === 'no') return 'No';
  return '—';
}

const INPUT_CLASS =
  'w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400';

export function StudentsView({
  students,
  enrollments,
  institution,
  auditLogs,
  permissions,
  focusedStudentId,
  onFocusStudent,
  onReenrollStudent,
  onUpdateStudentProfile,
  onOpenNewEnrollment,
  onPreviewFichaPdf,
  onOpenBulkPdf,
  onLogDocumentActivity,
}: StudentsViewProps) {
  const templateConfig = useMemo(
    () => institution.templateConfig || buildDefaultTemplateConfig(institution.educationLevel),
    [institution]
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [shiftFilter, setShiftFilter] = useState('all');
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState<StudentFormInput | null>(null);

  const shiftFilterData = useMemo(
    () => collectDistinctShifts(institution, enrollments),
    [institution, enrollments]
  );

  const enrollmentsByStudent = useMemo(() => {
    const map = new Map<string, Enrollment[]>();
    for (const e of enrollments) {
      const list = map.get(e.studentId) || [];
      list.push(e);
      map.set(e.studentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.year - b.year);
    }
    return map;
  }, [enrollments]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return students.filter((s) => {
      if (shiftFilter !== 'all') {
        const hist = enrollmentsByStudent.get(s.id) || [];
        const matchesShift =
          shiftFilter === UNSPECIFIED_SHIFT_FILTER_VALUE
            ? hist.some((e) => (e.shift ?? '').trim() === '')
            : hist.some((e) => (e.shift ?? '').trim().toLowerCase() === shiftFilter.toLowerCase());
        if (!matchesShift) return false;
      }
      if (!q) return true;
      const hay =
        `${s.permanentCode} ${s.dni} ${s.lastName} ${s.firstName} ${s.guardianName} ${s.locality}`.toLowerCase();
      return hay.includes(q);
    });
  }, [students, searchTerm, shiftFilter, enrollmentsByStudent]);

  const activeStudent = useMemo(
    () => students.find((s) => s.id === focusedStudentId) || filteredStudents[0] || null,
    [students, focusedStudentId, filteredStudents]
  );

  const activeHistory = useMemo(
    () => (activeStudent ? enrollmentsByStudent.get(activeStudent.id) || [] : []),
    [activeStudent, enrollmentsByStudent]
  );

  const latestActiveEnrollment = activeHistory[activeHistory.length - 1] || null;

  const startEditingProfile = (stu: Student) => {
    const baseExt = createEmptyExtendedInfo();
    const ext = stu.extendedInfo;
    setProfileForm({
      dni: stu.dni,
      lastName: stu.lastName,
      firstName: stu.firstName,
      birthDate: stu.birthDate,
      gender: stu.gender,
      nationality: stu.nationality,
      address: stu.address,
      locality: stu.locality,
      phone: stu.phone,
      email: stu.email,
      guardianName: stu.guardianName,
      guardianRelation: stu.guardianRelation,
      guardianDni: stu.guardianDni,
      guardianPhone: stu.guardianPhone,
      guardianAltPhone: stu.guardianAltPhone,
      healthInsurance: stu.healthInsurance,
      medicalNotes: stu.medicalNotes,
      originSchool: stu.originSchool,
      extendedInfo: ext
        ? {
            ...baseExt,
            ...ext,
            mother: { ...baseExt.mother, ...(ext.mother || {}) },
            father: { ...baseExt.father, ...(ext.father || {}) },
            customValues: { ...(ext.customValues || {}) },
          }
        : baseExt,
    });
    setEditingProfile(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent || !profileForm) return;
    setSavingProfile(true);
    try {
      await onUpdateStudentProfile(activeStudent.id, profileForm);
      setEditingProfile(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleExportStudentHistory = () => {
    if (!activeStudent) return;
    const fileName = exportStudentHistoryToExcel({
      student: activeStudent,
      enrollments: activeHistory,
      institution,
      auditLogs,
    });
    void onLogDocumentActivity({
      actionType: 'EXPORTACION_EXCEL',
      entityLabel: fileName,
      summary: `Exportación Excel del historial multianual de ${activeStudent.lastName}, ${activeStudent.firstName} (${activeStudent.permanentCode}).`,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Padrón Permanente e Historial del Estudiante
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Legajo permanente, trayectoria multianual en {institution.officialName} y generación instantánea de Fichas PDF A4.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {permissions.canGeneratePdf && (
            <button
              type="button"
              onClick={onOpenBulkPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DCE8F5] dark:hover:bg-sky-900/60 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileArchive className="w-3.5 h-3.5" />
              GENERAR TODAS LAS FICHAS PDF
            </button>
          )}
          {permissions.canCreateEnrollments && (
            <button
              type="button"
              onClick={onOpenNewEnrollment}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Nueva inscripción
            </button>
          )}
        </div>
      </div>

      {students.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Todavía no hay legajos registrados en {institution.officialName}.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Cuando registres la primera inscripción, el sistema generará automáticamente su legajo
            permanente (ALU-0001) para reutilizarlo en los próximos años.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: Searchable Permanent Student Directory */}
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div data-tour="students-search" className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por apellido, DNI o legajo..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <select
                  value={shiftFilter}
                  onChange={(e) => setShiftFilter(e.target.value)}
                  aria-label="Filtrar legajos por turno"
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  <option value="all">Turno: Todos</option>
                  {shiftFilterData.options.map((shiftName) => (
                    <option key={shiftName} value={shiftName}>
                      Turno {shiftName}
                    </option>
                  ))}
                  {shiftFilterData.hasUnspecified && (
                    <option value={UNSPECIFIED_SHIFT_FILTER_VALUE}>
                      {UNSPECIFIED_SHIFT_LABEL}
                    </option>
                  )}
                </select>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {filteredStudents.length} de {students.length} legajos
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
              {filteredStudents.map((stu) => {
                const hist = enrollmentsByStudent.get(stu.id) || [];
                const latest = hist[hist.length - 1];
                const isSelected = activeStudent?.id === stu.id;
                return (
                  <div
                    key={stu.id}
                    className={`px-4 py-3 transition-colors flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#EEF4FA] dark:bg-sky-950/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onFocusStudent(stu.id);
                        setEditingProfile(false);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {stu.lastName}, {stu.firstName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        {stu.permanentCode} · DNI {stu.dni}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 mt-1 truncate">
                        {latest
                          ? `Último: ${latest.year} — ${latest.courseName} "${latest.division}" · Turno ${formatShiftLabel(latest.shift)}`
                          : 'Sin inscripciones registradas'}
                      </div>
                    </button>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono tabular-nums font-medium text-slate-500 dark:text-slate-400">
                        {hist.length} {hist.length === 1 ? 'año' : 'años'}
                      </span>
                      {latest && permissions.canGeneratePdf && (
                        <button
                          type="button"
                          onClick={() => onPreviewFichaPdf(latest)}
                          title="Generar Ficha PDF"
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0F3D6E] dark:text-sky-300 bg-white dark:bg-slate-800 border border-[#0F3D6E]/25 dark:border-sky-500/30 hover:bg-[#0F3D6E] hover:text-white rounded transition-colors whitespace-nowrap"
                        >
                          <FileText className="w-3 h-3" />
                          PDF
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Permanent Dossier + Multi-Year History */}
          <div data-tour="students-detail" className="xl:col-span-7 space-y-6">
            {activeStudent && (
              <>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#0F3D6E] dark:text-sky-400 font-semibold">
                        <span>{activeStudent.permanentCode}</span>
                        <span className="text-slate-300 dark:text-slate-600">/</span>
                        <span className="text-slate-600 dark:text-slate-400">
                          DNI {activeStudent.dni}
                        </span>
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5 flex flex-wrap items-center gap-2">
                        <span>
                          {activeStudent.lastName}, {activeStudent.firstName}
                        </span>
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {latestActiveEnrollment && permissions.canGeneratePdf && (
                        <button
                          type="button"
                          onClick={() => onPreviewFichaPdf(latestActiveEnrollment)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          GENERAR FICHA PDF
                        </button>
                      )}
                      {permissions.canCreateEnrollments && (
                        <button
                          type="button"
                          onClick={() => onReenrollStudent(activeStudent)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                          Reinscribir
                        </button>
                      )}
                      {permissions.canExportExcel && (
                        <button
                          type="button"
                          onClick={handleExportStudentHistory}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Excel
                        </button>
                      )}
                      {!editingProfile && permissions.canEditEnrollments && (
                        <button
                          type="button"
                          onClick={() => startEditingProfile(activeStudent)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Editar ficha
                        </button>
                      )}
                    </div>
                  </div>

                  {editingProfile && profileForm ? (
                    <form onSubmit={handleSaveProfile} className="p-5 space-y-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Los cambios guardados aquí se reflejan de inmediato en la próxima generación
                        de la Ficha PDF sin sobrescribir los registros históricos de años anteriores.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            DNI
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={FIELD_LIMITS.dni}
                            value={profileForm.dni}
                            onChange={(e) => setProfileForm({ ...profileForm, dni: e.target.value })}
                            className={`${INPUT_CLASS} font-mono`}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Apellido
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={FIELD_LIMITS.name}
                            value={profileForm.lastName}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, lastName: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Nombre
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={FIELD_LIMITS.name}
                            value={profileForm.firstName}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, firstName: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Domicilio
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.address}
                            value={profileForm.address}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, address: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Localidad
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.locality}
                            value={profileForm.locality}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, locality: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Lugar de nac.
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.birthPlace}
                            value={profileForm.extendedInfo.birthPlace}
                            onChange={(e) =>
                              setProfileForm({
                                ...profileForm,
                                extendedInfo: {
                                  ...profileForm.extendedInfo,
                                  birthPlace: e.target.value,
                                },
                              })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        {templateConfig.showTransportBlock && (
                          <>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Distancia
                              </label>
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.distanceToSchool}
                                value={profileForm.extendedInfo.distanceToSchool}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      distanceToSchool: e.target.value,
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Transporte
                              </label>
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.transportMode}
                                value={profileForm.extendedInfo.transportMode}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      transportMode: e.target.value,
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                          </>
                        )}
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Tutor / Referente
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.guardianName}
                            value={profileForm.guardianName}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, guardianName: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Teléfono referente
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.phone}
                            value={profileForm.guardianPhone}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, guardianPhone: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Correo electrónico
                          </label>
                          <input
                            type="email"
                            maxLength={FIELD_LIMITS.email}
                            value={profileForm.extendedInfo.guardianEmail}
                            onChange={(e) =>
                              setProfileForm({
                                ...profileForm,
                                email: e.target.value,
                                extendedInfo: {
                                  ...profileForm.extendedInfo,
                                  guardianEmail: e.target.value,
                                },
                              })
                            }
                            className={INPUT_CLASS}
                          />
                        </div>

                        {templateConfig.showParentBlocks && (
                          <div className="sm:col-span-3 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Madre — Nombre
                              </label>
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.guardianName}
                                value={profileForm.extendedInfo.mother.fullName}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      mother: {
                                        ...profileForm.extendedInfo.mother,
                                        fullName: e.target.value,
                                      },
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Madre — Ocupación
                              </label>
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.occupation}
                                value={profileForm.extendedInfo.mother.occupation}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      mother: {
                                        ...profileForm.extendedInfo.mother,
                                        occupation: e.target.value,
                                      },
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Madre — AUH
                              </label>
                              <select
                                value={profileForm.extendedInfo.mother.auh}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      mother: {
                                        ...profileForm.extendedInfo.mother,
                                        auh: e.target.value as YesNoUnknown,
                                      },
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              >
                                <option value="">—</option>
                                <option value="si">Sí</option>
                                <option value="no">No</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Padre — Nombre
                              </label>
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.guardianName}
                                value={profileForm.extendedInfo.father.fullName}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      father: {
                                        ...profileForm.extendedInfo.father,
                                        fullName: e.target.value,
                                      },
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Padre — Ocupación
                              </label>
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.occupation}
                                value={profileForm.extendedInfo.father.occupation}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      father: {
                                        ...profileForm.extendedInfo.father,
                                        occupation: e.target.value,
                                      },
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Padre — AUH
                              </label>
                              <select
                                value={profileForm.extendedInfo.father.auh}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    extendedInfo: {
                                      ...profileForm.extendedInfo,
                                      father: {
                                        ...profileForm.extendedInfo.father,
                                        auh: e.target.value as YesNoUnknown,
                                      },
                                    },
                                  })
                                }
                                className={INPUT_CLASS}
                              >
                                <option value="">—</option>
                                <option value="si">Sí</option>
                                <option value="no">No</option>
                              </select>
                            </div>
                          </div>
                        )}

                        {templateConfig.customFields.length > 0 && (
                          <div className="sm:col-span-3 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {templateConfig.customFields.map((cf) => {
                              const currVal = profileForm.extendedInfo.customValues?.[cf.key] || '';
                              const setVal = (val: string) =>
                                setProfileForm({
                                  ...profileForm,
                                  extendedInfo: {
                                    ...profileForm.extendedInfo,
                                    customValues: {
                                      ...(profileForm.extendedInfo.customValues || {}),
                                      [cf.key]: val,
                                    },
                                  },
                                });
                              return (
                                <div key={cf.key}>
                                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                    {cf.label}
                                  </label>
                                  {cf.type === 'yesno' ? (
                                    <select
                                      value={currVal}
                                      onChange={(e) => setVal(e.target.value)}
                                      className={INPUT_CLASS}
                                    >
                                      <option value="">—</option>
                                      <option value="si">Sí</option>
                                      <option value="no">No</option>
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      maxLength={FIELD_LIMITS.customFieldValue}
                                      value={currVal}
                                      onChange={(e) => setVal(e.target.value)}
                                      className={INPUT_CLASS}
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setEditingProfile(false)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={savingProfile}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {savingProfile ? 'Guardando...' : 'Guardar ficha vigente'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="p-5 space-y-4 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-y-3.5 gap-x-6">
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Nacimiento</div>
                          <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                            <span className="font-mono tabular-nums">
                              {activeStudent.birthDate || '—'}
                            </span>
                            {activeStudent.extendedInfo?.birthPlace
                              ? ` · ${activeStudent.extendedInfo.birthPlace}`
                              : ''}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Domicilio vigente</div>
                          <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                            {activeStudent.address || '—'}
                            {activeStudent.locality ? `, ${activeStudent.locality}` : ''}
                          </div>
                        </div>
                        {templateConfig.showTransportBlock && (
                          <div>
                            <div className="text-slate-500 dark:text-slate-400">Traslado</div>
                            <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                              {activeStudent.extendedInfo?.distanceToSchool || '—'}
                              {activeStudent.extendedInfo?.transportMode
                                ? ` · ${activeStudent.extendedInfo.transportMode}`
                                : ''}
                            </div>
                          </div>
                        )}
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {templateConfig.showParentBlocks ? 'Tutor / Responsable' : 'Contacto de emergencia'}
                          </div>
                          <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                            {activeStudent.guardianName || '—'}
                            {activeStudent.guardianRelation
                              ? ` (${activeStudent.guardianRelation})`
                              : ''}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Teléfonos / Correo</div>
                          <div className="font-medium text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">
                            {activeStudent.guardianPhone || activeStudent.phone || '—'}
                          </div>
                        </div>
                        {templateConfig.showTransportBlock && (
                          <div>
                            <div className="text-slate-500 dark:text-slate-400">
                              Hermanos en la institución
                            </div>
                            <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                              {yesNoText(activeStudent.extendedInfo?.hasSiblingsInSchool)}
                              {activeStudent.extendedInfo?.siblingsDetail
                                ? ` · ${activeStudent.extendedInfo.siblingsDetail}`
                                : ''}
                            </div>
                          </div>
                        )}
                      </div>

                      {templateConfig.showParentBlocks &&
                        (activeStudent.extendedInfo?.mother?.fullName ||
                          activeStudent.extendedInfo?.father?.fullName) && (
                          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <div className="text-slate-500 dark:text-slate-400 font-medium">Madre</div>
                              <div className="text-slate-900 dark:text-slate-100 font-medium mt-0.5">
                                {activeStudent.extendedInfo?.mother?.fullName || 'Sin cargar'}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                {activeStudent.extendedInfo?.mother?.occupation || '—'} · AUH:{' '}
                                {yesNoText(activeStudent.extendedInfo?.mother?.auh)}
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-500 dark:text-slate-400 font-medium">Padre</div>
                              <div className="text-slate-900 dark:text-slate-100 font-medium mt-0.5">
                                {activeStudent.extendedInfo?.father?.fullName || 'Sin cargar'}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                {activeStudent.extendedInfo?.father?.occupation || '—'} · AUH:{' '}
                                {yesNoText(activeStudent.extendedInfo?.father?.auh)}
                              </div>
                            </div>
                          </div>
                        )}

                      {templateConfig.customFields.length > 0 && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {templateConfig.customFields.map((cf) => {
                            const raw = activeStudent.extendedInfo?.customValues?.[cf.key] || '';
                            const disp = cf.type === 'yesno' ? yesNoText(raw) : raw || '—';
                            return (
                              <div key={cf.key}>
                                <div className="text-slate-500 dark:text-slate-400">{cf.label}</div>
                                <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                                  {disp}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Multi-Year Chronological Trajectory */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Trayectoria e historial multianual ({activeHistory.length}{' '}
                      {activeHistory.length === 1 ? 'ciclo' : 'ciclos'})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Podés generar la Ficha PDF individual de cualquier año registrado y revisar el usuario responsable de cada carga.
                    </p>
                  </div>

                  {activeHistory.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                      Este estudiante no tiene inscripciones registradas todavía.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {activeHistory.map((item) => (
                        <div key={item.id} className="p-5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-2.5">
                              <span className="font-mono tabular-nums text-base font-bold text-[#0F3D6E] dark:text-sky-400">
                                {item.year}
                              </span>
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {item.courseName} "{item.division}"
                              </span>
                              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                Turno: {formatShiftLabel(item.shift)}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                · {item.orientation}
                              </span>
                            </div>

                            {permissions.canGeneratePdf && (
                              <button
                                type="button"
                                onClick={() => onPreviewFichaPdf(item)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DCE8F5] dark:hover:bg-sky-900/60 rounded transition-colors whitespace-nowrap"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                GENERAR FICHA PDF ({item.year})
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {item.status}
                            </span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span>{item.enrollmentType}</span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="font-mono tabular-nums">{item.enrollmentDate}</span>
                            {item.enrollmentNumber && (
                              <>
                                <span className="text-slate-300 dark:text-slate-600">·</span>
                                <span className="font-mono text-[#0F3D6E] dark:text-sky-400">
                                  {item.enrollmentNumber}
                                </span>
                              </>
                            )}
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span>
                              Carga: <strong className="font-medium">{item.createdByName || 'Secretaría'}</strong>
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400 pt-0.5">
                            <div>
                              <span className="text-slate-400 dark:text-slate-500">
                                Domicilio en {item.year}:{' '}
                              </span>
                              <span>
                                {item.snapshotAddress || 'Sin dato'}
                                {item.snapshotLocality ? ` (${item.snapshotLocality})` : ''}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 dark:text-slate-500">
                                Referente en {item.year}:{' '}
                              </span>
                              <span>
                                {item.snapshotGuardianName || 'Sin dato'}
                                {item.snapshotGuardianPhone ? ` · ${item.snapshotGuardianPhone}` : ''}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

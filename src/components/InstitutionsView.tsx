import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Building2,
  Check,
  Clock,
  FileText,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildDefaultTemplateConfig,
  EDUCATION_LEVELS,
  getInstitutionShifts,
  MODALITIES_LIST,
  processUploadedLogoFile,
  TUCUMAN_DEPARTMENTS,
} from '../lib/tucumanTemplates';
import { updateInstitution } from '../services/schoolService';
import {
  FIELD_LIMITS,
  type AppUser,
  type EducationLevel,
  type Institution,
  type InstitutionShiftOption,
  type InstitutionTemplateConfig,
  type TemplateCustomField,
  type TemplateKey,
} from '../types/school';

interface InstitutionsViewProps {
  institutions: Institution[];
  activeInstitution: Institution;
  actor: AppUser;
  onSelectInstitution: (institutionId: string) => void;
  onOpenNewInstitutionWizard: () => void;
  onRefresh: () => Promise<void>;
}

export function InstitutionsView({
  institutions,
  activeInstitution,
  actor,
  onSelectInstitution,
  onOpenNewInstitutionWizard,
  onRefresh,
}: InstitutionsViewProps) {
  const isGeneralAdmin = actor.role === 'ADMINISTRADOR_GENERAL';
  const canEdit =
    isGeneralAdmin ||
    actor.role === 'ADMINISTRADOR_INSTITUCIONAL' ||
    actor.permissions.canManageInstitutions;

  const [editingId, setEditingId] = useState(activeInstitution.id);
  const target = institutions.find((i) => i.id === editingId) || activeInstitution;

  // Profile form state
  const [officialName, setOfficialName] = useState(target.officialName);
  const [shortName, setShortName] = useState(target.shortName);
  const [educationLevel, setEducationLevel] = useState<EducationLevel>(target.educationLevel);
  const [modality, setModality] = useState(target.modality);
  const [province, setProvince] = useState(target.province);
  const [department, setDepartment] = useState(target.department);
  const [locality, setLocality] = useState(target.locality);
  const [address, setAddress] = useState(target.address);
  const [cue, setCue] = useState(target.cue);
  const [phone, setPhone] = useState(target.phone);
  const [email, setEmail] = useState(target.email);
  const [directorName, setDirectorName] = useState(target.directorName);
  const [viceDirectorName, setViceDirectorName] = useState(target.viceDirectorName);
  const [logoDataUrl, setLogoDataUrl] = useState(target.logoDataUrl);
  const [currentYear, setCurrentYear] = useState(target.currentYear);
  const [extraNotes, setExtraNotes] = useState(target.extraNotes);
  const [active, setActive] = useState(target.active);
  const [templateConfig, setTemplateConfig] = useState<InstitutionTemplateConfig>(
    target.templateConfig || buildDefaultTemplateConfig(target.educationLevel)
  );
  const [shiftsConfig, setShiftsConfig] = useState<InstitutionShiftOption[]>(() =>
    getInstitutionShifts(target)
  );
  const [newShiftName, setNewShiftName] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const inst = institutions.find((i) => i.id === editingId) || activeInstitution;
    setOfficialName(inst.officialName);
    setShortName(inst.shortName);
    setEducationLevel(inst.educationLevel);
    setModality(inst.modality);
    setProvince(inst.province);
    setDepartment(inst.department);
    setLocality(inst.locality);
    setAddress(inst.address);
    setCue(inst.cue);
    setPhone(inst.phone);
    setEmail(inst.email);
    setDirectorName(inst.directorName);
    setViceDirectorName(inst.viceDirectorName);
    setLogoDataUrl(inst.logoDataUrl);
    setCurrentYear(inst.currentYear);
    setExtraNotes(inst.extraNotes);
    setActive(inst.active);
    setTemplateConfig(inst.templateConfig || buildDefaultTemplateConfig(inst.educationLevel));
    setShiftsConfig(getInstitutionShifts(inst));
    setNewShiftName('');
  }, [editingId, institutions, activeInstitution]);

  const handleLogoFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const processed = await processUploadedLogoFile(file);
      setLogoDataUrl(processed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la imagen.');
    } finally {
      e.target.value = '';
    }
  };

  const handleTemplatePreset = (key: TemplateKey) => {
    setTemplateConfig(buildDefaultTemplateConfig(educationLevel, key));
  };

  const handleDocLabelChange = (idx: number, val: string) => {
    setTemplateConfig((prev) => {
      const docs = [...(prev.requiredDocs || [])];
      while (docs.length < 6) docs.push(`Documento ${docs.length + 1}`);
      docs[idx] = val;
      return { ...prev, requiredDocs: docs };
    });
  };

  const handleAddCustomField = () => {
    setTemplateConfig((prev) => {
      if ((prev.customFields || []).length >= 10) return prev;
      const next: TemplateCustomField = {
        key: `campo_${Date.now().toString(36)}`,
        label: 'Nuevo campo institucional',
        type: 'text',
      };
      return { ...prev, customFields: [...(prev.customFields || []), next] };
    });
  };

  const handleUpdateCustomField = (idx: number, patch: Partial<TemplateCustomField>) => {
    setTemplateConfig((prev) => ({
      ...prev,
      customFields: prev.customFields.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    }));
  };

  const handleRemoveCustomField = (idx: number) => {
    setTemplateConfig((prev) => ({
      ...prev,
      customFields: prev.customFields.filter((_, i) => i !== idx),
    }));
  };

  const handleAddShift = () => {
    const clean = newShiftName.trim().slice(0, FIELD_LIMITS.shift);
    if (!clean) return;
    if (shiftsConfig.length >= 12) {
      setError('Se admite un máximo de 12 turnos configurados por institución.');
      return;
    }
    if (shiftsConfig.some((s) => s.name.trim().toLowerCase() === clean.toLowerCase())) {
      setError(`Ya existe un turno denominado «${clean}».`);
      return;
    }
    const id =
      clean
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .slice(0, 32) || `turno_${Date.now().toString(36)}`;
    setError(null);
    setShiftsConfig((prev) => [...prev, { id: `${id}_${Date.now().toString(36).slice(-3)}`, name: clean, active: true }]);
    setNewShiftName('');
  };

  const handleRenameShift = (idx: number, nextName: string) => {
    setShiftsConfig((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, name: nextName.slice(0, FIELD_LIMITS.shift) } : s))
    );
  };

  const handleToggleShiftActive = (idx: number) => {
    setShiftsConfig((prev) => {
      const targetShift = prev[idx];
      if (!targetShift) return prev;
      const activeCount = prev.filter((s) => s.active).length;
      if (targetShift.active && activeCount <= 1) {
        setError('Debe permanecer al menos un turno activo en la institución.');
        return prev;
      }
      setError(null);
      return prev.map((s, i) => (i === idx ? { ...s, active: !s.active } : s));
    });
  };

  const handleRemoveShift = (idx: number) => {
    setShiftsConfig((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, i) => i !== idx);
      if (!next.some((s) => s.active)) {
        next[0] = { ...next[0], active: true };
      }
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const validShifts = shiftsConfig
      .map((s) => ({ ...s, name: s.name.trim() }))
      .filter((s) => s.name.length > 0);
    if (validShifts.length === 0 || !validShifts.some((s) => s.active)) {
      setError('Configurá al menos un turno activo antes de guardar.');
      return;
    }
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await updateInstitution(
        target.id,
        {
          officialName,
          shortName,
          educationLevel,
          modality,
          province,
          department,
          locality,
          address,
          cue,
          phone,
          email,
          directorName,
          viceDirectorName,
          logoDataUrl,
          currentYear,
          extraNotes,
          active,
          templateConfig,
          shiftsConfig: validShifts,
        },
        actor
      );
      await onRefresh();
      setFeedback('Perfil institucional, turnos y plantilla guardados correctamente.');
      window.setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSaving(false);
    }
  };

  const docLabels =
    templateConfig.requiredDocs && templateConfig.requiredDocs.length >= 6
      ? templateConfig.requiredDocs.slice(0, 6)
      : [
          'Fotocopia de DNI',
          'Partida / Acta de Nacimiento',
          'Certificado de Estudios / Pase',
          'Ficha Médica / Vacunas',
          'Constancia de CUIL',
          'Foto Carnet 4×4',
        ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Configuración de Instituciones
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Perfil independiente, escudo oficial, nivel educativo y plantilla de ficha por establecimiento.
          </p>
        </div>
        {isGeneralAdmin && (
          <button
            type="button"
            onClick={onOpenNewInstitutionWizard}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] hover:bg-[#0B2F56] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Nueva Institución
          </button>
        )}
      </div>

      {/* Multi-institution directory for General Admin */}
      {isGeneralAdmin && institutions.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-3">
            Establecimientos registrados ({institutions.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {institutions.map((inst) => {
              const isSelected = inst.id === editingId;
              const isActiveCtx = inst.id === activeInstitution.id;
              return (
                <div
                  key={inst.id}
                  className={`p-3.5 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-[#0F3D6E] dark:border-sky-500 bg-sky-50/40 dark:bg-sky-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-md border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center p-1 shrink-0">
                      {inst.logoDataUrl ? (
                        <img
                          src={inst.logoDataUrl}
                          alt={inst.shortName}
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <Building2 className="w-5 h-5 text-[#0F3D6E]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {inst.officialName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {inst.educationLevel}
                        {inst.cue ? ` · CUE ${inst.cue}` : ''}
                      </div>
                      <div className="flex items-center gap-3 mt-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setEditingId(inst.id)}
                          className="font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline"
                        >
                          {isSelected ? 'Editando' : 'Configurar'}
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        {isActiveCtx ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                            <Check className="w-3 h-3" /> Activa en panel
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectInstitution(inst.id)}
                            className="text-slate-600 dark:text-slate-300 hover:underline"
                          >
                            Trabajar en esta
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-md text-xs text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Identity & Logo Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center p-1.5 shrink-0">
                {logoDataUrl ? (
                  <img
                    src={logoDataUrl}
                    alt={shortName}
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <Building2 className="w-7 h-7 text-[#0F3D6E]" />
                )}
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Identidad y Escudo Institucional
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPG o SVG (máx. 2 MB). Se aplica al panel, formularios, fichas PDF y Excel.
                </p>
              </div>
            </div>
            {canEdit && (
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Cargar escudo
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
                    onChange={handleLogoFile}
                    className="sr-only"
                  />
                </label>
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl('')}
                    className="text-xs text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    Quitar
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nombre oficial *
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                value={officialName}
                onChange={(e) => setOfficialName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nombre abreviado / Sigla
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nivel educativo *
              </label>
              <select
                disabled={!canEdit}
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value as EducationLevel)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                {EDUCATION_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Modalidad educativa
              </label>
              <select
                disabled={!canEdit}
                value={modality}
                onChange={(e) => setModality(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                {MODALITIES_LIST.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                C.U.E.
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={cue}
                onChange={(e) => setCue(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Provincia
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Departamento
              </label>
              <select
                disabled={!canEdit}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="">Seleccionar...</option>
                {TUCUMAN_DEPARTMENTS.map((dep) => (
                  <option key={dep} value={dep}>
                    {dep}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Localidad
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Dirección completa
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Ciclo lectivo actual
              </label>
              <input
                type="number"
                min={2000}
                max={2100}
                disabled={!canEdit}
                value={currentYear}
                onChange={(e) => setCurrentYear(Number(e.target.value) || 2027)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Teléfono institucional
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Correo electrónico institucional
              </label>
              <input
                type="email"
                disabled={!canEdit}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Director/a
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={directorName}
                onChange={(e) => setDirectorName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Vicedirector/a
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={viceDirectorName}
                onChange={(e) => setViceDirectorName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
            {isGeneralAdmin && (
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Institución activa en el sistema
                </label>
              </div>
            )}

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Datos adicionales configurables
              </label>
              <textarea
                rows={2}
                disabled={!canEdit}
                value={extraNotes}
                onChange={(e) => setExtraNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        {/* Institutional Shifts Configuration */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <Clock className="w-5 h-5 text-[#0F3D6E] dark:text-sky-400" />
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Turnos de la Institución ({shiftsConfig.filter((s) => s.active).length} activos)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Administrá los turnos disponibles para la oferta educativa y la selección independiente en las inscripciones.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {shiftsConfig.map((shiftOpt, idx) => {
              const activeCount = shiftsConfig.filter((s) => s.active).length;
              const isOnlyActive = shiftOpt.active && activeCount <= 1;
              return (
                <div
                  key={shiftOpt.id}
                  className="flex flex-wrap items-center gap-2.5 p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30"
                >
                  <input
                    type="text"
                    disabled={!canEdit}
                    maxLength={FIELD_LIMITS.shift}
                    value={shiftOpt.name}
                    onChange={(e) => handleRenameShift(idx, e.target.value)}
                    placeholder="Nombre del turno"
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none px-2">
                    <input
                      type="checkbox"
                      disabled={!canEdit || isOnlyActive}
                      checked={shiftOpt.active}
                      onChange={() => handleToggleShiftActive(idx)}
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    <span className={shiftOpt.active ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>
                      {shiftOpt.active ? 'Activo' : 'Desactivado'}
                    </span>
                  </label>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={shiftsConfig.length <= 1}
                      onClick={() => handleRemoveShift(idx)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30 disabled:cursor-not-allowed"
                      title={
                        shiftsConfig.length <= 1
                          ? 'Debe existir al menos un turno configurado'
                          : 'Quitar turno de la lista'
                      }
                      aria-label={`Eliminar turno ${shiftOpt.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={FIELD_LIMITS.shift}
                value={newShiftName}
                onChange={(e) => setNewShiftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddShift();
                  }
                }}
                placeholder="Agregar nuevo turno (ej. Jornada Completa, Contraturno...)"
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleAddShift}
                disabled={!newShiftName.trim() || shiftsConfig.length >= 12}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D6E] dark:text-sky-400 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar turno
              </button>
            </div>
          )}
        </div>

        {/* Per-Institution Form & PDF Template Configurator */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
            <FileText className="w-5 h-5 text-[#0F3D6E] dark:text-sky-400" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Plantilla de Formulario y Ficha PDF Independiente
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Personalizá los apartados, documentación exigida y campos específicos de esta institución sin afectar a otros establecimientos.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Plantilla base del nivel
              </label>
              <select
                disabled={!canEdit}
                value={templateConfig.templateKey}
                onChange={(e) => handleTemplatePreset(e.target.value as TemplateKey)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value="los_bulacio_secundaria">
                  Escuela Secundaria de Los Bulacio (Referencia Secundaria)
                </option>
                <option value="inicial">Educación Inicial</option>
                <option value="primaria">Educación Primaria</option>
                <option value="secundaria">Educación Secundaria</option>
                <option value="superior">Educación Superior</option>
                <option value="tecnica">Educación Técnico Profesional</option>
                <option value="especial">Educación Especial</option>
                <option value="adultos">Jóvenes y Adultos (EPJA)</option>
                <option value="personalizada">Personalizada</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Título del documento / ficha
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={templateConfig.formTitle}
                onChange={(e) =>
                  setTemplateConfig((prev) => ({ ...prev, formTitle: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Encabezado ministerial / jurisdiccional
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={templateConfig.headerSubtitle}
                onChange={(e) =>
                  setTemplateConfig((prev) => ({ ...prev, headerSubtitle: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={templateConfig.showParentBlocks}
                onChange={(e) =>
                  setTemplateConfig((prev) => ({ ...prev, showParentBlocks: e.target.checked }))
                }
                className="rounded border-slate-300"
              />
              Incluir bloques completos de Madre y Padre (Página 2)
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={templateConfig.showTransportBlock}
                onChange={(e) =>
                  setTemplateConfig((prev) => ({ ...prev, showTransportBlock: e.target.checked }))
                }
                className="rounded border-slate-300"
              />
              Incluir traslado y hermanos en la institución
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={templateConfig.showRepeaterField}
                onChange={(e) =>
                  setTemplateConfig((prev) => ({ ...prev, showRepeaterField: e.target.checked }))
                }
                className="rounded border-slate-300"
              />
              Mostrar condición de repitente
            </label>
          </div>

          {/* Required Docs customization */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Etiquetas de documentación requerida (6 casilleros de control)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {docLabels.map((lbl, idx) => (
                <input
                  key={idx}
                  type="text"
                  disabled={!canEdit}
                  value={lbl}
                  onChange={(e) => handleDocLabelChange(idx, e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              ))}
            </div>
          </div>

          {/* Custom fields */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Campos adicionales específicos del nivel ({templateConfig.customFields.length}/10)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Aparecen en el formulario de inscripción, en la ficha PDF y en las planillas Excel.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleAddCustomField}
                  disabled={templateConfig.customFields.length >= 10}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F3D6E] dark:text-sky-400 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agregar campo
                </button>
              )}
            </div>

            {templateConfig.customFields.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 italic">
                Sin campos adicionales configurados (se utiliza la estructura estándar de la plantilla).
              </p>
            ) : (
              <div className="space-y-2">
                {templateConfig.customFields.map((cf, idx) => (
                  <div key={cf.key} className="flex items-center gap-2">
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={cf.label}
                      onChange={(e) => handleUpdateCustomField(idx, { label: e.target.value })}
                      className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                    />
                    <select
                      disabled={!canEdit}
                      value={cf.type}
                      onChange={(e) =>
                        handleUpdateCustomField(idx, {
                          type: e.target.value === 'yesno' ? 'yesno' : 'text',
                        })
                      }
                      className="w-36 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                    >
                      <option value="text">Texto libre</option>
                      <option value="yesno">Casillero Sí / No</option>
                    </select>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomField(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                        aria-label="Eliminar campo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {canEdit && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0F3D6E] hover:bg-[#0B2F56] rounded-md disabled:opacity-50 transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar configuración institucional'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

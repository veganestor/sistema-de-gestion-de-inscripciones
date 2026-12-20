import { useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  GraduationCap,
  Image as ImageIcon,
  MapPin,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  buildDefaultTemplateConfig,
  buildOfferingsTemplateForLevel,
  EDUCATION_LEVELS,
  INITIAL_BOOTSTRAP_YEAR,
  LEVEL_METADATA,
  MODALITIES_LIST,
  processUploadedLogoFile,
  TUCUMAN_DEPARTMENTS,
  TUCUMAN_ORIENTATIONS,
  type OfferingTemplateItem,
} from '../lib/tucumanTemplates';
import {
  createInstitutionWithSetup,
  type CreateInstitutionInput,
} from '../services/schoolService';
import type {
  AppUser,
  EducationLevel,
  Institution,
  SchoolShift,
  TemplateKey,
} from '../types/school';

interface SetupWizardProps {
  actor: AppUser;
  isFirstRun?: boolean;
  onCompleted: (institution: Institution) => void;
  onCancel?: () => void;
}

const STEPS = [
  { id: 1, label: 'Identidad', icon: Building2 },
  { id: 2, label: 'Escudo / Logo', icon: ImageIcon },
  { id: 3, label: 'Ubicación y Autoridades', icon: MapPin },
  { id: 4, label: 'Nivel y Plantilla', icon: GraduationCap },
  { id: 5, label: 'Oferta Inicial', icon: ShieldCheck },
  { id: 6, label: 'Administrador', icon: UserCheck },
  { id: 7, label: 'Ciclo Inicial', icon: Calendar },
];

const SHIFTS: SchoolShift[] = ['Mañana', 'Tarde', 'Vespertino', 'Noche'];

export function SetupWizard({
  actor,
  isFirstRun = false,
  onCompleted,
  onCancel,
}: SetupWizardProps) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  // Step 1: Identity
  const [officialName, setOfficialName] = useState(
    isFirstRun ? 'Escuela Secundaria de Los Bulacio' : ''
  );
  const [shortName, setShortName] = useState(isFirstRun ? 'ESLB' : '');
  const [cue, setCue] = useState('');
  const [extraNotes, setExtraNotes] = useState('');

  // Step 2: Logo
  const [logoDataUrl, setLogoDataUrl] = useState('');

  // Step 3: Location, Contact & Authorities
  const [province, setProvince] = useState('Tucumán');
  const [department, setDepartment] = useState('Cruz Alta');
  const [locality, setLocality] = useState(isFirstRun ? 'Los Bulacio' : '');
  const [address, setAddress] = useState(
    isFirstRun ? 'Ruta Provincial N.º 321 — Los Bulacio' : ''
  );
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(actor.email || '');
  const [directorName, setDirectorName] = useState('');
  const [viceDirectorName, setViceDirectorName] = useState('');

  // Step 4: Education level, modality & template
  const [educationLevel, setEducationLevel] = useState<EducationLevel>('Educación Secundaria');
  const [modality, setModality] = useState('Educación Común');
  const [templateKey, setTemplateKey] = useState<TemplateKey>(
    isFirstRun ? 'los_bulacio_secundaria' : 'secundaria'
  );
  const [orientedTrack, setOrientedTrack] = useState('Ciencias Sociales y Humanidades');

  // Step 5: Initial offerings
  const [offerings, setOfferings] = useState<OfferingTemplateItem[]>(() =>
    buildOfferingsTemplateForLevel('Educación Secundaria', 'Ciencias Sociales y Humanidades')
  );

  // Step 6: Admin profile
  const [adminFullName, setAdminFullName] = useState(actor.fullName || '');
  const [adminJobTitle, setAdminJobTitle] = useState(
    actor.jobTitle || 'Director/a — Administrador General'
  );

  // Step 7: Initial year
  const [initialYear, setInitialYear] = useState<number>(INITIAL_BOOTSTRAP_YEAR);

  const levelMeta = LEVEL_METADATA[educationLevel];

  const handleLevelChange = (newLevel: EducationLevel) => {
    setEducationLevel(newLevel);
    const meta = LEVEL_METADATA[newLevel];
    setTemplateKey(meta.defaultTemplateKey);
    setOfferings(buildOfferingsTemplateForLevel(newLevel, orientedTrack));
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError(null);
    try {
      const processed = await processUploadedLogoFile(file);
      setLogoDataUrl(processed);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'No se pudo procesar el archivo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAddOfferingRow = () => {
    const nextOrder = offerings.length + 1;
    setOfferings((prev) => [
      ...prev,
      {
        courseOrder: nextOrder,
        courseName: `${nextOrder}.º ${levelMeta.unitSingular}`,
        division: 'A',
        cycle: levelMeta.cycleOptions[0] || educationLevel,
        orientation: orientedTrack || modality,
        shift: 'Mañana',
        capacity: 30,
      },
    ]);
  };

  const handleUpdateOffering = (idx: number, patch: Partial<OfferingTemplateItem>) => {
    setOfferings((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRemoveOffering = (idx: number) => {
    setOfferings((prev) => prev.filter((_, i) => i !== idx));
  };

  const validateStep = (s: number): string | null => {
    if (s === 1 && officialName.trim().length < 2) {
      return 'Ingresá el nombre oficial de la institución educativa.';
    }
    if (s === 5 && offerings.length === 0) {
      return 'Agregá al menos una sala, grado, curso o carrera inicial.';
    }
    if (s === 6 && adminFullName.trim().length < 2) {
      return 'Ingresá el nombre completo del responsable administrador.';
    }
    if (s === 7 && (!Number.isFinite(initialYear) || initialYear < 2000 || initialYear > 2100)) {
      return 'Ingresá un año calendario válido entre 2000 y 2100.';
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setStep((prev) => Math.min(7, prev + 1));
  };

  const goPrev = () => {
    setError(null);
    setStep((prev) => Math.max(1, prev - 1));
  };

  const handleFinish = async () => {
    const err = validateStep(7);
    if (err) {
      setError(err);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const tpl = buildDefaultTemplateConfig(educationLevel, templateKey);
      const payload: CreateInstitutionInput = {
        officialName: officialName.trim(),
        shortName: shortName.trim(),
        educationLevel,
        modality,
        province: province.trim() || 'Tucumán',
        department,
        locality: locality.trim(),
        address: address.trim(),
        cue: cue.trim(),
        phone: phone.trim(),
        email: email.trim(),
        directorName: directorName.trim(),
        viceDirectorName: viceDirectorName.trim(),
        logoDataUrl,
        currentYear: initialYear,
        extraNotes: extraNotes.trim(),
        templateConfig: tpl,
        initialOfferings: offerings,
        orientedTrack,
        updateAdminProfile: isFirstRun
          ? { fullName: adminFullName.trim(), jobTitle: adminJobTitle.trim() }
          : undefined,
      };
      const created = await createInstitutionWithSetup(payload, actor);
      onCompleted(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo finalizar la configuración inicial.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9FB] dark:bg-slate-950 flex flex-col justify-center py-8 px-4">
      <div className="max-w-4xl w-full mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Header */}
        <div className="bg-[#0F3D6E] text-white px-6 py-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-sky-200">
              Provincia de Tucumán · Plataforma Multinivel de Gestión Escolar
            </p>
            <h1 className="text-xl font-bold tracking-tight mt-0.5">
              {isFirstRun
                ? 'Asistente de Configuración Inicial'
                : 'Alta de Nueva Institución Educativa'}
            </h1>
          </div>
          {onCancel && !isFirstRun && (
            <button
              type="button"
              onClick={onCancel}
              className="p-2 text-sky-200 hover:text-white rounded-md"
              aria-label="Cancelar"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Stepper */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-6 py-3 overflow-x-auto">
          <div className="flex items-center justify-between gap-2 min-w-[640px]">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const isActive = step === s.id;
              const isDone = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (s.id < step) setStep(s.id);
                  }}
                  className={`flex items-center gap-2 text-xs py-1 transition-colors ${
                    isActive
                      ? 'text-[#0F3D6E] dark:text-sky-400 font-semibold'
                      : isDone
                        ? 'text-emerald-700 dark:text-emerald-400 font-medium cursor-pointer'
                        : 'text-slate-400 dark:text-slate-500 cursor-default'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-mono ${
                      isActive
                        ? 'bg-[#0F3D6E] text-white'
                        : isDone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {isDone ? <Check className="w-3.5 h-3.5" /> : s.id}
                  </span>
                  <Icon className="w-3.5 h-3.5 hidden md:block" />
                  <span className="whitespace-nowrap">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8 space-y-6">
          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* STEP 1: IDENTIDAD */}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  1. Datos institucionales básicos
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Esta identidad aparecerá automáticamente en encabezados, formularios, fichas PDF y planillas Excel.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nombre oficial de la institución *
                  </label>
                  <input
                    type="text"
                    value={officialName}
                    onChange={(e) => setOfficialName(e.target.value)}
                    placeholder="Ej.: Escuela Primaria N.º 142 / Jardín de Infantes / IES..."
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nombre abreviado / Sigla
                  </label>
                  <input
                    type="text"
                    value={shortName}
                    onChange={(e) => setShortName(e.target.value)}
                    placeholder="Ej.: ESLB, EP142, IES-TUC"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Código Único de Establecimiento (C.U.E.)
                  </label>
                  <input
                    type="text"
                    value={cue}
                    onChange={(e) => setCue(e.target.value)}
                    placeholder="Ej.: 9001234-00"
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Información institucional adicional (opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={extraNotes}
                    onChange={(e) => setExtraNotes(e.target.value)}
                    placeholder="Anexo, resolución ministerial, supervisión de zona u observaciones..."
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: ESCUDO / LOGO */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  2. Escudo o logotipo institucional
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Formatos admitidos: PNG, JPG o SVG (hasta 2 MB). Si no cargás un escudo ahora, el sistema utilizará el emblema provincial predeterminado y podrás cambiarlo en cualquier momento.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center gap-6 p-6 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50/60 dark:bg-slate-950/40">
                <div className="w-28 h-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center p-2 shrink-0">
                  {logoDataUrl ? (
                    <img
                      src={logoDataUrl}
                      alt="Vista previa del escudo"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <div className="text-center text-slate-400">
                      <Building2 className="w-8 h-8 mx-auto mb-1" />
                      <span className="text-[10px] font-mono">{shortName || 'ESCUDO'}</span>
                    </div>
                  )}
                </div>
                <div className="space-y-2.5">
                  <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] hover:bg-[#0B2F56] rounded-md cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    Seleccionar archivo (PNG, JPG, SVG)
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
                      onChange={handleLogoUpload}
                      className="sr-only"
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl('')}
                      className="ml-3 text-xs text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Quitar imagen
                    </button>
                  )}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    La imagen se valida y optimiza automáticamente para impresiones A4 en alta claridad.
                  </p>
                  {logoError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{logoError}</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: UBICACIÓN Y AUTORIDADES */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  3. Ubicación, contacto y autoridades
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Datos de radicación y autoridades directivas para documentación oficial.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Provincia
                  </label>
                  <input
                    type="text"
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Departamento
                  </label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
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
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    placeholder="Ej.: Los Bulacio, San Miguel de Tucumán..."
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Dirección completa
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Calle, número, ruta o barrio..."
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Teléfono institucional
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ej.: 381-4XXXXXX"
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Correo electrónico institucional
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nombre y apellido del Director/a
                  </label>
                  <input
                    type="text"
                    value={directorName}
                    onChange={(e) => setDirectorName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nombre y apellido del Vicedirector/a (si corresponde)
                  </label>
                  <input
                    type="text"
                    value={viceDirectorName}
                    onChange={(e) => setViceDirectorName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: NIVEL EDUCATIVO Y PLANTILLA */}
          {step === 4 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  4. Nivel educativo, modalidad y plantilla de ficha
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Cada nivel educativo adapta automáticamente su estructura de cursos, campos de inscripción y diseño de ficha PDF.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nivel educativo *
                  </label>
                  <select
                    value={educationLevel}
                    onChange={(e) => handleLevelChange(e.target.value as EducationLevel)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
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
                    value={modality}
                    onChange={(e) => setModality(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  >
                    {MODALITIES_LIST.map((mod) => (
                      <option key={mod} value={mod}>
                        {mod}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Plantilla de ficha PDF / formulario
                  </label>
                  <select
                    value={templateKey}
                    onChange={(e) => setTemplateKey(e.target.value as TemplateKey)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  >
                    <option value="los_bulacio_secundaria">
                      Referencia Secundaria — Escuela Secundaria de Los Bulacio
                    </option>
                    <option value="inicial">Plantilla Educación Inicial (Salas 3/4/5)</option>
                    <option value="primaria">Plantilla Educación Primaria (1.º a 6.º Grado)</option>
                    <option value="secundaria">Plantilla Educación Secundaria Tucumán</option>
                    <option value="superior">Plantilla Educación Superior (Carreras / Comisiones)</option>
                    <option value="tecnica">Plantilla Educación Técnico Profesional</option>
                    <option value="especial">Plantilla Educación Especial</option>
                    <option value="adultos">Plantilla Jóvenes y Adultos (EPJA)</option>
                    <option value="personalizada">Plantilla Personalizada</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {levelMeta.orientationLabel} principal (para generar la oferta)
                  </label>
                  <input
                    type="text"
                    list="tucuman-orientations-wizard"
                    value={orientedTrack}
                    onChange={(e) => {
                      setOrientedTrack(e.target.value);
                      setOfferings(buildOfferingsTemplateForLevel(educationLevel, e.target.value));
                    }}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                  <datalist id="tucuman-orientations-wizard">
                    {TUCUMAN_ORIENTATIONS.map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: OFERTA INICIAL */}
          {step === 5 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    5. Estructura inicial de {levelMeta.unitPlural.toLowerCase()}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Revisá o editá los cursos, salas, grados o carreras iniciales para el primer ciclo lectivo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddOfferingRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F3D6E] dark:text-sky-400 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agregar {levelMeta.unitSingular}
                </button>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-left text-[11px] uppercase text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3">{levelMeta.unitSingular}</th>
                      <th className="py-2 px-2 w-24">{levelMeta.divisionLabel}</th>
                      <th className="py-2 px-2">Ciclo / Trayecto</th>
                      <th className="py-2 px-2">{levelMeta.orientationLabel}</th>
                      <th className="py-2 px-2 w-32">Turno</th>
                      <th className="py-2 px-2 w-20 text-right">Cupo</th>
                      <th className="py-2 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {offerings.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={item.courseName}
                            onChange={(e) => handleUpdateOffering(idx, { courseName: e.target.value })}
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={item.division}
                            onChange={(e) => handleUpdateOffering(idx, { division: e.target.value })}
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={item.cycle}
                            onChange={(e) => handleUpdateOffering(idx, { cycle: e.target.value })}
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={item.orientation}
                            onChange={(e) => handleUpdateOffering(idx, { orientation: e.target.value })}
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={item.shift}
                            onChange={(e) =>
                              handleUpdateOffering(idx, { shift: e.target.value as SchoolShift })
                            }
                            className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          >
                            {SHIFTS.map((sh) => (
                              <option key={sh} value={sh}>
                                {sh}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            min={1}
                            max={300}
                            value={item.capacity}
                            onChange={(e) =>
                              handleUpdateOffering(idx, { capacity: Number(e.target.value) || 30 })
                            }
                            className="w-full px-2 py-1 text-xs text-right font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveOffering(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            aria-label="Eliminar fila"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* STEP 6: USUARIO ADMINISTRADOR */}
          {step === 6 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  6. Usuario administrador responsable
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Este nombre quedará registrado automáticamente como responsable de auditoría en cada carga y exportación que realices. Luego podrás habilitar usuarios adicionales desde Gestión de Usuarios.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nombre y apellido completo *
                  </label>
                  <input
                    type="text"
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cargo / Función institucional
                  </label>
                  <input
                    type="text"
                    value={adminJobTitle}
                    onChange={(e) => setAdminJobTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2 p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-600 dark:text-slate-400 space-y-1">
                  <div>
                    Correo autenticado: <strong className="font-mono text-slate-900 dark:text-slate-100">{actor.email}</strong>
                  </div>
                  <div>
                    Rol asignado: <strong className="text-[#0F3D6E] dark:text-sky-400">Administrador General</strong> (acceso total a configuración, instituciones, usuarios y auditoría).
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 7: AÑO CALENDARIO INICIAL Y CONFIRMACIÓN */}
          {step === 7 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  7. Ciclo lectivo inicial y confirmación
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Definí el año calendario con el que comenzará a operar la institución. El sistema es multianual y podrás sumar años pasados o futuros en cualquier momento.
                </p>
              </div>
              <div className="max-w-xs">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Año calendario inicial *
                </label>
                <input
                  type="number"
                  min={2000}
                  max={2100}
                  value={initialYear}
                  onChange={(e) => setInitialYear(Number(e.target.value) || INITIAL_BOOTSTRAP_YEAR)}
                  className="w-full px-3 py-2 text-base font-mono font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-950/50 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Institución:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{officialName}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Nivel y modalidad:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {educationLevel} · {modality}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Ubicación:</span>{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {[locality, department, province].filter(Boolean).join(', ')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Oferta inicial:</span>{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {offerings.length} {levelMeta.unitPlural.toLowerCase()} · Ciclo {initialYear}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-slate-200 dark:border-slate-800 px-6 py-4 bg-slate-50/50 dark:bg-slate-900 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={step === 1 && onCancel ? onCancel : goPrev}
            disabled={step === 1 && !onCancel}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {step === 1 ? 'Cancelar' : 'Anterior'}
          </button>

          {step < 7 ? (
            <button
              type="button"
              onClick={goNext}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#0F3D6E] hover:bg-[#0B2F56] rounded-md transition-colors"
            >
              Siguiente
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Creando institución...' : 'Finalizar y abrir plataforma'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

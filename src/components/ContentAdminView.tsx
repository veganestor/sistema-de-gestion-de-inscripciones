import React, { useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Save,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  HELP_CONTENT_TYPE_LABELS,
  HELP_MODULE_LABELS,
} from '../data/knowledgeBase';
import { EDUCATION_LEVELS, formatRoleLabel } from '../lib/tucumanTemplates';
import {
  createHelpContentItem,
  deleteHelpContentItem,
  savePlatformAssistantConfig,
  updateHelpContentItem,
  type HelpContentFormInput,
} from '../services/assistantService';
import {
  ASSISTANT_AVATAR_PATH,
  DEFAULT_ASSISTANT_NAME,
  type ExperienceLevel,
  type HelpContentItem,
  type HelpContentScope,
  type HelpContentType,
  type HelpModuleId,
  type PlatformAssistantConfig,
  type TutorialCommonError,
  type TutorialStepItem,
} from '../types/assistant';
import type { AppUser, EducationLevel, Institution, UserRole } from '../types/school';

interface ContentAdminViewProps {
  actor: AppUser;
  institution: Institution;
  assistantConfig: PlatformAssistantConfig;
  customItems: HelpContentItem[];
  onConfigUpdated: (nextConfig: PlatformAssistantConfig) => void;
  onItemsChanged: () => Promise<void>;
  onToast: (message: string) => void;
}

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400';

const ALL_ROLES: UserRole[] = [
  'ADMINISTRADOR_GENERAL',
  'ADMINISTRADOR_INSTITUCIONAL',
  'PERSONAL_ADMINISTRATIVO',
  'CONSULTA',
];

const CONTENT_TYPES: HelpContentType[] = [
  'tutorial',
  'articulo',
  'faq',
  'manual',
  'guia_rapida',
  'solucion_problemas',
];

const ALL_MODULES: HelpModuleId[] = [
  'general',
  'dashboard',
  'enrollments',
  'students',
  'pdf',
  'comparison',
  'export',
  'settings',
  'institutions',
  'users',
  'audit',
  'help',
];

function formatDateLabel(item: HelpContentItem): string {
  const raw = item.updatedAt;
  if (raw) {
    let dateObj: Date | null = null;
    if (typeof raw === 'string') {
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) dateObj = parsed;
    } else if (typeof (raw as { toDate?: () => Date }).toDate === 'function') {
      dateObj = (raw as { toDate: () => Date }).toDate();
    }
    if (dateObj) {
      return dateObj.toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    }
  }
  return item.updatedAtIso || 'Reciente';
}

function createEmptyForm(
  isGeneralAdmin: boolean,
  institutionId: string
): HelpContentFormInput {
  return {
    scope: isGeneralAdmin ? 'general' : 'institucional',
    institutionId: isGeneralAdmin ? 'GLOBAL' : institutionId,
    contentType: 'articulo',
    module: 'enrollments',
    educationLevels: [],
    targetRoles: [],
    title: '',
    summary: '',
    body: '',
    objective: '',
    prerequisites: '',
    steps: [],
    expectedResult: '',
    commonErrors: [],
    keywords: [],
    active: true,
    tourId: '',
  };
}

export function ContentAdminView({
  actor,
  institution,
  assistantConfig,
  customItems,
  onConfigUpdated,
  onItemsChanged,
  onToast,
}: ContentAdminViewProps) {
  const isGeneralAdmin = actor.role === 'ADMINISTRADOR_GENERAL';

  // Assistant config state (General Admin)
  const [assistantName, setAssistantName] = useState(
    assistantConfig.assistantName || DEFAULT_ASSISTANT_NAME
  );
  const [welcomeMessage, setWelcomeMessage] = useState(assistantConfig.welcomeMessage || '');
  const [defaultExp, setDefaultExp] = useState<ExperienceLevel>(
    assistantConfig.defaultExperienceLevel || 'intermedio'
  );
  const [showFloatingButton, setShowFloatingButton] = useState(
    assistantConfig.showFloatingButton !== false
  );
  const [enableContextualHelp, setEnableContextualHelp] = useState(
    assistantConfig.enableContextualHelp !== false
  );
  const [savingConfig, setSavingConfig] = useState(false);

  // Content CRUD state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<HelpContentFormInput>(() =>
    createEmptyForm(isGeneralAdmin, institution.id)
  );
  const [keywordsText, setKeywordsText] = useState('');
  const [savingItem, setSavingItem] = useState(false);
  const [filterScope, setFilterScope] = useState<'all' | HelpContentScope>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const visibleManagedItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return customItems.filter((item) => {
      if (!isGeneralAdmin && item.scope === 'institucional' && item.institutionId !== institution.id) {
        return false;
      }
      if (filterScope !== 'all' && item.scope !== filterScope) return false;
      if (q) {
        const hay = `${item.title} ${item.summary} ${item.keywords.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [customItems, isGeneralAdmin, institution.id, filterScope, searchTerm]);

  const handleSaveAssistantConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGeneralAdmin) return;
    setSavingConfig(true);
    try {
      const updated = await savePlatformAssistantConfig({
        assistantName: assistantName.trim() || DEFAULT_ASSISTANT_NAME,
        welcomeMessage,
        defaultExperienceLevel: defaultExp,
        showFloatingButton,
        enableContextualHelp,
        actor,
        institutionIdForAudit: institution.id,
      });
      onConfigUpdated(updated);
      onToast(`Configuración del asistente «${updated.assistantName}» guardada.`);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleOpenCreate = () => {
    setEditingId(null);
    setForm(createEmptyForm(isGeneralAdmin, institution.id));
    setKeywordsText('');
    setEditorOpen(true);
  };

  const handleOpenEdit = (item: HelpContentItem) => {
    setEditingId(item.id);
    setForm({
      scope: item.scope,
      institutionId: item.institutionId,
      contentType: item.contentType,
      module: item.module,
      educationLevels: [...(item.educationLevels || [])],
      targetRoles: [...(item.targetRoles || [])],
      title: item.title,
      summary: item.summary,
      body: item.body,
      objective: item.objective,
      prerequisites: item.prerequisites,
      steps: (item.steps || []).map((s) => ({ ...s })),
      expectedResult: item.expectedResult,
      commonErrors: (item.commonErrors || []).map((e) => ({ ...e })),
      keywords: [...(item.keywords || [])],
      active: item.active,
      tourId: item.tourId || '',
    });
    setKeywordsText((item.keywords || []).join(', '));
    setEditorOpen(true);
  };

  const handleSaveContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSavingItem(true);
    try {
      const keywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      const finalScope: HelpContentScope = isGeneralAdmin ? form.scope : 'institucional';
      const payload: HelpContentFormInput = {
        ...form,
        scope: finalScope,
        institutionId: finalScope === 'general' ? 'GLOBAL' : institution.id,
        keywords,
      };

      if (editingId) {
        await updateHelpContentItem({
          id: editingId,
          input: payload,
          actor,
          activeInstitutionId: institution.id,
        });
        onToast(`Contenido «${payload.title}» actualizado.`);
      } else {
        await createHelpContentItem({
          input: payload,
          actor,
          activeInstitutionId: institution.id,
        });
        onToast(`Nuevo contenido «${payload.title}» publicado en la base de conocimientos.`);
      }
      setEditorOpen(false);
      setEditingId(null);
      await onItemsChanged();
    } finally {
      setSavingItem(false);
    }
  };

  const handleToggleActive = async (item: HelpContentItem) => {
    await updateHelpContentItem({
      id: item.id,
      input: {
        scope: item.scope,
        institutionId: item.institutionId,
        contentType: item.contentType,
        module: item.module,
        educationLevels: item.educationLevels || [],
        targetRoles: item.targetRoles || [],
        title: item.title,
        summary: item.summary,
        body: item.body,
        objective: item.objective,
        prerequisites: item.prerequisites,
        steps: item.steps || [],
        expectedResult: item.expectedResult,
        commonErrors: item.commonErrors || [],
        keywords: item.keywords || [],
        active: !item.active,
        tourId: item.tourId || '',
      },
      actor,
      activeInstitutionId: institution.id,
    });
    await onItemsChanged();
    onToast(
      `Contenido «${item.title}» ${!item.active ? 'activado' : 'desactivado'}.`
    );
  };

  const handleDelete = async (item: HelpContentItem) => {
    await deleteHelpContentItem({
      item,
      actor,
      activeInstitutionId: institution.id,
    });
    await onItemsChanged();
    onToast(`Contenido «${item.title}» eliminado.`);
  };

  const toggleLevel = (lvl: EducationLevel) => {
    setForm((prev) => ({
      ...prev,
      educationLevels: prev.educationLevels.includes(lvl)
        ? prev.educationLevels.filter((x) => x !== lvl)
        : [...prev.educationLevels, lvl],
    }));
  };

  const toggleRole = (role: UserRole) => {
    setForm((prev) => ({
      ...prev,
      targetRoles: prev.targetRoles.includes(role)
        ? prev.targetRoles.filter((x) => x !== role)
        : [...prev.targetRoles, role],
    }));
  };

  const addStep = () => {
    setForm((prev) => ({
      ...prev,
      steps: [...prev.steps, { title: '', detail: '' }],
    }));
  };

  const updateStep = (idx: number, field: keyof TutorialStepItem, val: string) => {
    setForm((prev) => ({
      ...prev,
      steps: prev.steps.map((s, i) => (i === idx ? { ...s, [field]: val } : s)),
    }));
  };

  const removeStep = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      steps: prev.steps.filter((_, i) => i !== idx),
    }));
  };

  const addError = () => {
    setForm((prev) => ({
      ...prev,
      commonErrors: [...prev.commonErrors, { problem: '', solution: '' }],
    }));
  };

  const updateError = (idx: number, field: keyof TutorialCommonError, val: string) => {
    setForm((prev) => ({
      ...prev,
      commonErrors: prev.commonErrors.map((err, i) => (i === idx ? { ...err, [field]: val } : err)),
    }));
  };

  const removeError = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      commonErrors: prev.commonErrors.filter((_, i) => i !== idx),
    }));
  };

  return (
    <div className="space-y-6">
      {/* General Admin: Virtual Assistant Identity & Defaults */}
      {isGeneralAdmin && (
        <form
          onSubmit={handleSaveAssistantConfig}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-[#0F3D6E]/30 dark:border-sky-500/40 bg-slate-100 shrink-0">
                <img
                  src={ASSISTANT_AVATAR_PATH}
                  alt={assistantName || DEFAULT_ASSISTANT_NAME}
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400" />
                  Configuración general del Asistente Virtual
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  El avatar oficial se conserva intacto en toda la plataforma. Podés configurar su
                  nombre visible, mensaje de bienvenida y opciones generales.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Nombre del asistente (por defecto «Asistente Virtual»)
              </label>
              <input
                type="text"
                maxLength={60}
                value={assistantName}
                onChange={(e) => setAssistantName(e.target.value)}
                placeholder={DEFAULT_ASSISTANT_NAME}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Nivel de explicación predeterminado
              </label>
              <select
                value={defaultExp}
                onChange={(e) => setDefaultExp(e.target.value as ExperienceLevel)}
                className={INPUT_CLASS}
              >
                <option value="principiante">Principiante (paso a paso muy guiado)</option>
                <option value="intermedio">Intermedio (equilibrado y práctico)</option>
                <option value="avanzado">Avanzado (directo y técnico)</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Mensaje de bienvenida en la ventana de chat
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showFloatingButton}
                onChange={(e) => setShowFloatingButton(e.target.checked)}
                className="rounded border-slate-300"
              />
              Mostrar botón flotante del asistente en todas las pantallas
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={enableContextualHelp}
                onChange={(e) => setEnableContextualHelp(e.target.checked)}
                className="rounded border-slate-300"
              />
              Habilitar ayuda contextual automática por pantalla
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] dark:hover:bg-sky-500 rounded-md disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingConfig ? 'Guardando...' : 'Guardar configuración del asistente'}
            </button>
          </div>
        </form>
      )}

      {/* Knowledge Base & Custom Tutorials Administration */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Base de conocimientos y tutoriales administrables
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Los contenidos activos alimentan automáticamente tanto al Centro de ayuda como a las
              respuestas del Asistente Virtual.{' '}
              {isGeneralAdmin
                ? 'Como Administrador General podés publicar contenidos generales (compartidos) o institucionales.'
                : `Los contenidos que crees quedan aislados exclusivamente para ${institution.officialName}.`}
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] dark:hover:bg-sky-500 rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo contenido
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar artículos, manuales o FAQs administrados..."
            className={`${INPUT_CLASS} sm:max-w-sm`}
          />
          {isGeneralAdmin && (
            <select
              value={filterScope}
              onChange={(e) => setFilterScope(e.target.value as 'all' | HelpContentScope)}
              className={`${INPUT_CLASS} sm:w-52`}
            >
              <option value="all">Todos los alcances</option>
              <option value="general">Generales (todas las escuelas)</option>
              <option value="institucional">Institucionales</option>
            </select>
          )}
        </div>

        {/* List of Managed Items */}
        {visibleManagedItems.length === 0 ? (
          <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Todavía no hay contenidos personalizados cargados
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Los 16 tutoriales oficiales y preguntas frecuentes base ya están activos. Podés agregar
              instructivos internos, reglamentos o FAQs propios de tu institución con «Nuevo contenido».
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {visibleManagedItems.map((item) => {
              const canEditThis =
                isGeneralAdmin ||
                (item.scope === 'institucional' && item.institutionId === institution.id);

              return (
                <div
                  key={item.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                          item.active
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.active ? 'Activo' : 'Inactivo'}
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {HELP_CONTENT_TYPE_LABELS[item.contentType]}
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#EEF4FA] dark:bg-sky-950/60 text-[#0F3D6E] dark:text-sky-300">
                        {item.scope === 'general' ? 'General' : 'Institucional'} ·{' '}
                        {HELP_MODULE_LABELS[item.module]}
                      </span>
                    </div>
                    {item.summary && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {item.summary}
                      </p>
                    )}
                    <div className="text-[11px] text-slate-400 dark:text-slate-500">
                      Última actualización: {formatDateLabel(item)} · Por {item.updatedByName}
                    </div>
                  </div>

                  {canEditThis && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(item)}
                        title={item.active ? 'Desactivar contenido' : 'Activar contenido'}
                        className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                      >
                        {item.active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item)}
                        title="Editar contenido"
                        className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        title="Eliminar contenido"
                        className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Content Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 overflow-y-auto p-4 sm:p-6 flex items-start justify-center">
          <form
            onSubmit={handleSaveContent}
            className="w-full max-w-3xl my-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingId ? 'Editar contenido de ayuda' : 'Nuevo contenido para Base de conocimientos'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Tipo de contenido *
                  </label>
                  <select
                    value={form.contentType}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, contentType: e.target.value as HelpContentType }))
                    }
                    className={INPUT_CLASS}
                  >
                    {CONTENT_TYPES.map((ct) => (
                      <option key={ct} value={ct}>
                        {HELP_CONTENT_TYPE_LABELS[ct]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Módulo asociado *
                  </label>
                  <select
                    value={form.module}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, module: e.target.value as HelpModuleId }))
                    }
                    className={INPUT_CLASS}
                  >
                    {ALL_MODULES.map((m) => (
                      <option key={m} value={m}>
                        {HELP_MODULE_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Alcance
                  </label>
                  <select
                    disabled={!isGeneralAdmin}
                    value={isGeneralAdmin ? form.scope : 'institucional'}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, scope: e.target.value as HelpContentScope }))
                    }
                    className={`${INPUT_CLASS} disabled:opacity-60`}
                  >
                    {isGeneralAdmin && <option value="general">General (todas las instituciones)</option>}
                    <option value="institucional">
                      Institucional ({institution.shortName || institution.officialName})
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Título / Pregunta / Nombre del procedimiento *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Ej. Instructivo interno para recepción de fichas médicas"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Resumen breve
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={form.summary}
                  onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Contenido principal / Manual / Respuesta
                </label>
                <textarea
                  rows={4}
                  maxLength={6000}
                  value={form.body}
                  onChange={(e) => setForm((p) => ({ ...p, body: e.target.value }))}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Objetivo (para tutoriales/procedimientos)
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={form.objective}
                    onChange={(e) => setForm((p) => ({ ...p, objective: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Requisitos previos
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={form.prerequisites}
                    onChange={(e) => setForm((p) => ({ ...p, prerequisites: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Resultado esperado
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={form.expectedResult}
                  onChange={(e) => setForm((p) => ({ ...p, expectedResult: e.target.value }))}
                  className={INPUT_CLASS}
                />
              </div>

              {/* Numbered Steps */}
              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Pasos numerados ({form.steps.length})
                  </span>
                  <button
                    type="button"
                    onClick={addStep}
                    className="text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline"
                  >
                    + Agregar paso
                  </button>
                </div>
                {form.steps.map((st, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start bg-slate-50 dark:bg-slate-950 p-2.5 rounded-md border border-slate-200 dark:border-slate-800"
                  >
                    <input
                      type="text"
                      placeholder={`Título del paso ${idx + 1}`}
                      value={st.title}
                      onChange={(e) => updateStep(idx, 'title', e.target.value)}
                      className={`${INPUT_CLASS} sm:col-span-4`}
                    />
                    <input
                      type="text"
                      placeholder="Explicación detallada del paso"
                      value={st.detail}
                      onChange={(e) => updateStep(idx, 'detail', e.target.value)}
                      className={`${INPUT_CLASS} sm:col-span-7`}
                    />
                    <button
                      type="button"
                      onClick={() => removeStep(idx)}
                      className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded sm:col-span-1 justify-self-end"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Common Errors */}
              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Errores frecuentes y soluciones ({form.commonErrors.length})
                  </span>
                  <button
                    type="button"
                    onClick={addError}
                    className="text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline"
                  >
                    + Agregar error frecuente
                  </button>
                </div>
                {form.commonErrors.map((ce, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start bg-slate-50 dark:bg-slate-950 p-2.5 rounded-md border border-slate-200 dark:border-slate-800"
                  >
                    <input
                      type="text"
                      placeholder="Problema o error frecuente"
                      value={ce.problem}
                      onChange={(e) => updateError(idx, 'problem', e.target.value)}
                      className={`${INPUT_CLASS} sm:col-span-5`}
                    />
                    <input
                      type="text"
                      placeholder="Cómo resolverlo"
                      value={ce.solution}
                      onChange={(e) => updateError(idx, 'solution', e.target.value)}
                      className={`${INPUT_CLASS} sm:col-span-6`}
                    />
                    <button
                      type="button"
                      onClick={() => removeError(idx)}
                      className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded sm:col-span-1 justify-self-end"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Target Levels & Roles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div>
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Niveles educativos (vacío = todos)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {EDUCATION_LEVELS.map((lvl) => {
                      const selected = form.educationLevels.includes(lvl);
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => toggleLevel(lvl)}
                          className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                            selected
                              ? 'bg-[#0F3D6E] text-white border-[#0F3D6E]'
                              : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {lvl}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Roles destinatarios (vacío = todos)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_ROLES.map((r) => {
                      const selected = form.targetRoles.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => toggleRole(r)}
                          className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                            selected
                              ? 'bg-[#0F3D6E] text-white border-[#0F3D6E]'
                              : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {formatRoleLabel(r)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Palabras clave (separadas por coma)
                  </label>
                  <input
                    type="text"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="ficha medica, plazo, documentacion, tutor"
                    className={INPUT_CLASS}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm((p) => ({ ...p, active: e.target.checked }))}
                    className="rounded border-slate-300"
                  />
                  Contenido activo (visible en Centro de ayuda y usado por el Asistente)
                </label>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingItem}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] rounded-md disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                {savingItem ? 'Guardando...' : 'Guardar contenido'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

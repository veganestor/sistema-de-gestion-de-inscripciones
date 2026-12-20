import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  HelpCircle,
  LayoutGrid,
  MessageCircle,
  Search,
  Settings2,
  Sparkles,
} from 'lucide-react';
import {
  HELP_CONTENT_TYPE_LABELS,
  HELP_MODULE_LABELS,
} from '../data/knowledgeBase';
import {
  ASSISTANT_AVATAR_PATH,
  DEFAULT_ASSISTANT_NAME,
  type HelpContentItem,
  type HelpContentType,
  type HelpModuleId,
  type PlatformAssistantConfig,
  type TutorialProgressRecord,
} from '../types/assistant';
import type { AppSection, AppUser, Institution } from '../types/school';
import { ContentAdminView } from './ContentAdminView';

interface HelpCenterViewProps {
  actor: AppUser;
  institution: Institution;
  assistantConfig: PlatformAssistantConfig;
  enabledModules: AppSection[];
  authorizedItems: HelpContentItem[];
  customItemsRaw: HelpContentItem[];
  progressRecords: TutorialProgressRecord[];
  focusedItemId?: string | null;
  onClearFocusedItem?: () => void;
  onToggleTutorialComplete: (item: HelpContentItem, nextCompleted: boolean) => Promise<void>;
  onStartTourForModule: (targetSection: AppSection) => void;
  onAskAssistant: (prompt?: string) => void;
  onConfigUpdated: (nextConfig: PlatformAssistantConfig) => void;
  onRefreshKnowledgeBase: () => Promise<void>;
  onToast: (message: string) => void;
}

type HelpFilterTab =
  | 'all'
  | 'tutorial'
  | 'guia_rapida'
  | 'faq'
  | 'solucion_problemas'
  | 'pending'
  | 'completed';

export function HelpCenterView({
  actor,
  institution,
  assistantConfig,
  enabledModules,
  authorizedItems,
  customItemsRaw,
  progressRecords,
  focusedItemId,
  onClearFocusedItem,
  onToggleTutorialComplete,
  onStartTourForModule,
  onAskAssistant,
  onConfigUpdated,
  onRefreshKnowledgeBase,
  onToast,
}: HelpCenterViewProps) {
  const canManageContent =
    actor.role === 'ADMINISTRADOR_GENERAL' || actor.role === 'ADMINISTRADOR_INSTITUCIONAL';

  const assistantName = assistantConfig.assistantName?.trim() || DEFAULT_ASSISTANT_NAME;

  const [mainTab, setMainTab] = useState<'library' | 'admin'>('library');
  const [filterTab, setFilterTab] = useState<HelpFilterTab>('all');
  const [moduleFilter, setModuleFilter] = useState<'all' | HelpModuleId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [savingProgressId, setSavingProgressId] = useState<string | null>(null);

  const progressMap = useMemo(() => {
    const map = new Map<string, TutorialProgressRecord>();
    for (const rec of progressRecords) {
      map.set(rec.tutorialId, rec);
    }
    return map;
  }, [progressRecords]);

  // Tutorial completion metrics
  const allTutorials = useMemo(
    () => authorizedItems.filter((i) => i.contentType === 'tutorial'),
    [authorizedItems]
  );

  const completedTutorialsCount = useMemo(
    () => allTutorials.filter((t) => progressMap.get(t.id)?.status === 'completed').length,
    [allTutorials, progressMap]
  );

  const completionPct =
    allTutorials.length > 0
      ? Math.round((completedTutorialsCount / allTutorials.length) * 100)
      : 0;

  // Focus a specific tutorial when linked from the assistant chat
  useEffect(() => {
    if (focusedItemId) {
      setMainTab('library');
      setFilterTab('all');
      setModuleFilter('all');
      setSearchQuery('');
      setSelectedItemId(focusedItemId);
      onClearFocusedItem?.();
    }
  }, [focusedItemId, onClearFocusedItem]);

  const availableModuleOptions = useMemo(() => {
    const set = new Set<HelpModuleId>(['general']);
    for (const m of enabledModules) set.add(m);
    for (const item of authorizedItems) set.add(item.module);
    return Array.from(set);
  }, [enabledModules, authorizedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return authorizedItems.filter((item) => {
      if (moduleFilter !== 'all' && item.module !== moduleFilter) return false;

      const isCompleted = progressMap.get(item.id)?.status === 'completed';
      if (filterTab === 'completed' && !isCompleted) return false;
      if (filterTab === 'pending' && (item.contentType !== 'tutorial' || isCompleted)) return false;
      if (
        filterTab !== 'all' &&
        filterTab !== 'pending' &&
        filterTab !== 'completed' &&
        item.contentType !== (filterTab as HelpContentType)
      ) {
        return false;
      }

      if (q) {
        const hay = `${item.title} ${item.summary} ${item.body} ${item.objective} ${item.keywords.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [authorizedItems, moduleFilter, filterTab, searchQuery, progressMap]);

  const selectedItem = useMemo(() => {
    if (selectedItemId) {
      const exact = authorizedItems.find((i) => i.id === selectedItemId);
      if (exact) return exact;
    }
    return filteredItems[0] || authorizedItems[0] || null;
  }, [selectedItemId, authorizedItems, filteredItems]);

  const handleToggleCompleted = async (item: HelpContentItem) => {
    const currentlyCompleted = progressMap.get(item.id)?.status === 'completed';
    setSavingProgressId(item.id);
    try {
      await onToggleTutorialComplete(item, !currentlyCompleted);
    } finally {
      setSavingProgressId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Card with Official Avatar & Progress */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden border-2 border-[#0F3D6E]/30 dark:border-sky-500/40 bg-slate-100 shrink-0 shadow-sm">
              <img
                src={ASSISTANT_AVATAR_PATH}
                alt={assistantName}
                className="w-full h-full object-cover object-top"
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#0F3D6E] dark:text-sky-400">
                Capacitación interactiva y documentación oficial
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                Centro de ayuda
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
                Tutoriales paso a paso, guías rápidas, preguntas frecuentes y recorridos
                interactivos adaptados a <strong>{institution.officialName}</strong> (
                {institution.educationLevel}) y a tus permisos actuales.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onAskAssistant()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] dark:hover:bg-sky-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              Consultar a {assistantName}
            </button>

            <div className="w-full sm:w-56 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 mb-1">
                <span>Progreso de tutoriales</span>
                <span className="font-mono tabular-nums font-semibold">
                  {completedTutorialsCount}/{allTutorials.length} ({completionPct}%)
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Main View Switcher (Library vs Content Admin) */}
        {canManageContent && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMainTab('library')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                mainTab === 'library'
                  ? 'bg-[#EEF4FA] dark:bg-sky-950/70 text-[#0F3D6E] dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              Tutoriales, guías y FAQs
            </button>
            <button
              type="button"
              onClick={() => setMainTab('admin')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                mainTab === 'admin'
                  ? 'bg-[#EEF4FA] dark:bg-sky-950/70 text-[#0F3D6E] dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Settings2 className="w-4 h-4" />
              Administración de contenidos y asistente
            </button>
          </div>
        )}
      </div>

      {mainTab === 'admin' && canManageContent ? (
        <ContentAdminView
          actor={actor}
          institution={institution}
          assistantConfig={assistantConfig}
          customItems={customItemsRaw}
          onConfigUpdated={onConfigUpdated}
          onItemsChanged={onRefreshKnowledgeBase}
          onToast={onToast}
        />
      ) : (
        <>
          {/* Interactive Tours Quick Launcher Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Compass className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400" />
                <span>Recorridos interactivos «Aprender a usar esta sección»</span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                Guiados sobre los controles reales sin modificar datos
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {enabledModules
                .filter((m) => m !== 'help')
                .map((mod) => (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => onStartTourForModule(mod)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/50 hover:bg-[#DFECF8] dark:hover:bg-sky-950 border border-[#0F3D6E]/15 dark:border-sky-800 rounded-md transition-colors"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>{HELP_MODULE_LABELS[mod]}</span>
                  </button>
                ))}
            </div>
          </div>

          {/* Search & Filters */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar tutoriales, procedimientos, PDF, Excel, reinscripción, auditoría..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400"
                />
              </div>

              <div className="flex items-center gap-2 sm:w-64">
                <LayoutGrid className="w-4 h-4 text-slate-400 shrink-0" />
                <select
                  value={moduleFilter}
                  onChange={(e) => setModuleFilter(e.target.value as 'all' | HelpModuleId)}
                  aria-label="Filtrar por módulo"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E]"
                >
                  <option value="all">Todos los módulos</option>
                  {availableModuleOptions.map((m) => (
                    <option key={m} value={m}>
                      {HELP_MODULE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'Todos'],
                  ['tutorial', 'Tutoriales paso a paso'],
                  ['guia_rapida', 'Guías rápidas'],
                  ['faq', 'Preguntas frecuentes'],
                  ['solucion_problemas', 'Solución de problemas'],
                  ['pending', 'Pendientes'],
                  ['completed', 'Completados'],
                ] as Array<[HelpFilterTab, string]>
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setFilterTab(tabId)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    filterTab === tabId
                      ? 'bg-[#0F3D6E] dark:bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Two-Column Tutorial List & Detailed Reader */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Tutorial & Content Catalog */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Contenidos disponibles</span>
                <span className="font-mono tabular-nums">{filteredItems.length}</span>
              </div>

              {filteredItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No se encontraron tutoriales o artículos con el filtro aplicado.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
                  {filteredItems.map((item) => {
                    const isSelected = selectedItem?.id === item.id;
                    const isCompleted = progressMap.get(item.id)?.status === 'completed';

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedItemId(item.id)}
                        className={`w-full text-left p-4 transition-colors ${
                          isSelected
                            ? 'bg-[#EEF4FA] dark:bg-sky-950/50 border-l-4 border-[#0F3D6E] dark:border-sky-400'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                            {item.title}
                          </div>
                          {item.contentType === 'tutorial' && (
                            <span
                              title={isCompleted ? 'Tutorial completado' : 'Tutorial pendiente'}
                              className="shrink-0 mt-0.5"
                            >
                              {isCompleted ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                              )}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                          {item.summary}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                            {HELP_MODULE_LABELS[item.module]}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {HELP_CONTENT_TYPE_LABELS[item.contentType]}
                          </span>
                          {!item.isBuiltIn && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-medium">
                              {item.scope === 'general' ? 'General' : 'Institucional'}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column: Full Structured Tutorial Reader */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6">
              {!selectedItem ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  Seleccioná un tutorial o artículo de la lista para ver sus instrucciones completas.
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Title & Action Toolbar */}
                  <div className="border-b border-slate-200 dark:border-slate-800 pb-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-semibold text-[#0F3D6E] dark:text-sky-400">
                        {HELP_MODULE_LABELS[selectedItem.module]}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {HELP_CONTENT_TYPE_LABELS[selectedItem.contentType]}
                      </span>
                    </div>

                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                      {selectedItem.title}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      {selectedItem.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingProgressId === selectedItem.id}
                        onClick={() => void handleToggleCompleted(selectedItem)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                          progressMap.get(selectedItem.id)?.status === 'completed'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {progressMap.get(selectedItem.id)?.status === 'completed'
                          ? 'Completado (marcar pendiente)'
                          : 'Marcar como completado'}
                      </button>

                      {selectedItem.module !== 'general' &&
                        enabledModules.includes(selectedItem.module as AppSection) && (
                          <button
                            type="button"
                            onClick={() =>
                              onStartTourForModule(selectedItem.module as AppSection)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] dark:hover:bg-sky-500 rounded-md transition-colors"
                          >
                            <Compass className="w-3.5 h-3.5" />
                            Aprender en la pantalla real
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() =>
                          onAskAssistant(
                            `Necesito ayuda con el procedimiento «${selectedItem.title}». ¿Podés explicármelo con ejemplos prácticos?`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/50 hover:bg-[#DFECF8] dark:hover:bg-sky-950 rounded-md transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Preguntar a {assistantName}
                      </button>
                    </div>
                  </div>

                  {/* Objective & Prerequisites */}
                  {(selectedItem.objective || selectedItem.prerequisites) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {selectedItem.objective && (
                        <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F3D6E] dark:text-sky-400">
                            Objetivo
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            {selectedItem.objective}
                          </p>
                        </div>
                      )}
                      {selectedItem.prerequisites && (
                        <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                            Requisitos previos
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            {selectedItem.prerequisites}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Main Body */}
                  {selectedItem.body && (
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {selectedItem.body}
                    </p>
                  )}

                  {/* Reference Visual Map (Screen Controls Preview) */}
                  {selectedItem.referencePreview && (
                    <div className="p-4 rounded-lg border border-[#0F3D6E]/20 dark:border-sky-800/70 bg-[#F4F8FC] dark:bg-sky-950/30 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#0F3D6E] dark:text-sky-300">
                          Referencia visual de pantalla: {selectedItem.referencePreview.screenLabel}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {selectedItem.referencePreview.routeHint}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {selectedItem.referencePreview.highlightedControls.map((ctrl) => (
                          <span
                            key={ctrl}
                            className="px-2.5 py-1 text-[11px] font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200"
                          >
                            {ctrl}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Numbered Steps */}
                  {selectedItem.steps.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Instrucciones paso a paso
                      </h3>
                      <ol className="space-y-2.5">
                        {selectedItem.steps.map((step, index) => (
                          <li
                            key={index}
                            className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60"
                          >
                            <span className="w-6 h-6 rounded-full bg-[#0F3D6E] dark:bg-sky-600 text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                              {index + 1}
                            </span>
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {step.title}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {step.detail}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* Expected Result */}
                  {selectedItem.expectedResult && (
                    <div className="p-3.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-1">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Resultado esperado
                      </div>
                      <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                        {selectedItem.expectedResult}
                      </p>
                    </div>
                  )}

                  {/* Common Errors & Solutions */}
                  {selectedItem.commonErrors.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Errores frecuentes y cómo resolverlos
                      </h3>
                      <div className="space-y-2">
                        {selectedItem.commonErrors.map((err, i) => (
                          <div
                            key={i}
                            className="p-3 rounded-lg bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 space-y-1"
                          >
                            <div className="text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                              <HelpCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{err.problem}</span>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300 pl-5 leading-relaxed">
                              {err.solution}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

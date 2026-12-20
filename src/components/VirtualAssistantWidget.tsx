import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Compass,
  HelpCircle,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  HELP_MODULE_LABELS,
  SECTION_CONTEXT_HELP,
} from '../data/knowledgeBase';
import { sendAssistantChatMessage } from '../services/assistantService';
import {
  ASSISTANT_AVATAR_PATH,
  DEFAULT_ASSISTANT_NAME,
  type AssistantChatMessage,
  type ExperienceLevel,
  type HelpContentItem,
  type HelpModuleId,
  type PlatformAssistantConfig,
} from '../types/assistant';
import type { AppSection, AppUser, Institution } from '../types/school';

export interface VirtualAssistantWidgetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: PlatformAssistantConfig;
  actor: AppUser;
  institution: Institution;
  section: AppSection;
  selectedYear: number;
  enabledModules: AppSection[];
  authorizedCustomKnowledge: HelpContentItem[];
  hideLauncher?: boolean;
  pendingPrompt?: { id: number; prompt: string; isContextualGuide?: boolean } | null;
  onConsumePendingPrompt?: () => void;
  onOpenHelpCenter: (tutorialId?: string) => void;
  onStartSectionTour: (section: AppSection) => void;
}

const EXPERIENCE_LABELS: Record<ExperienceLevel, string> = {
  principiante: 'Básico',
  intermedio: 'Intermedio',
  avanzado: 'Detallado',
};

function createMessageId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildContextualGuideText(
  section: AppSection,
  institution: Institution,
  assistantName: string
): string {
  const ctx = SECTION_CONTEXT_HELP[section] || SECTION_CONTEXT_HELP.dashboard;
  const lines: string[] = [
    `Guía contextual de **${ctx.moduleTitle}** (${institution.shortName || institution.officialName} · ${institution.educationLevel}):`,
    '',
    `**¿Para qué sirve esta pantalla?**`,
    ctx.purpose,
    '',
    `**Información y controles principales:**`,
    ...ctx.fieldMeanings.map((f) => `- **${f.field}:** ${f.meaning}`),
    '',
    `**Acciones que podés realizar:**`,
    ...ctx.availableActions.map((a) => `- ${a}`),
    '',
    `**Permisos necesarios:**`,
    ctx.requiredPermissions,
    '',
    `**Pasos habituales:**`,
    ...ctx.typicalSteps.map((s, idx) => `${idx + 1}. ${s}`),
    '',
    `Si tenés alguna consulta puntual sobre esta pantalla, escribime abajo y te respondo sin perder el contexto. — ${assistantName}`,
  ];
  return lines.join('\n');
}

/**
 * Safe inline formatter supporting **bold** and line breaks/lists without dangerouslySetInnerHTML.
 */
function FormattedAssistantText({ text }: { text: string }) {
  const paragraphs = text.split('\n');

  const renderInlineBold = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed break-words">
      {paragraphs.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1" />;
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#0F3D6E] dark:bg-sky-400 shrink-0" />
              <span>{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        const numberedMatch = /^(\d+)\.\s+(.*)$/.exec(trimmed);
        if (numberedMatch) {
          return (
            <div key={i} className="flex items-start gap-2 pl-0.5">
              <span className="font-mono text-[11px] font-semibold text-[#0F3D6E] dark:text-sky-400 mt-0.5 shrink-0">
                {numberedMatch[1]}.
              </span>
              <span>{renderInlineBold(numberedMatch[2])}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
}

export function VirtualAssistantWidget({
  open,
  onOpenChange,
  config,
  actor,
  institution,
  section,
  selectedYear,
  enabledModules,
  authorizedCustomKnowledge,
  hideLauncher = false,
  pendingPrompt,
  onConsumePendingPrompt,
  onOpenHelpCenter,
  onStartSectionTour,
}: VirtualAssistantWidgetProps) {
  const assistantName = config.assistantName?.trim() || DEFAULT_ASSISTANT_NAME;
  const currentContextHelp = SECTION_CONTEXT_HELP[section] || SECTION_CONTEXT_HELP.dashboard;

  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>(
    config.defaultExperienceLevel || 'intermedio'
  );
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [lastHandledPromptId, setLastHandledPromptId] = useState<number>(0);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setExperienceLevel(config.defaultExperienceLevel || 'intermedio');
  }, [config.defaultExperienceLevel]);

  // Reset conversation cleanly when switching institution so there is zero cross-institution bleed
  useEffect(() => {
    setMessages([]);
  }, [institution.id, actor.uid]);

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      window.setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [open, messages.length, sending]);

  const customKnowledgePayload = useMemo(
    () =>
      authorizedCustomKnowledge
        .filter((item) => !item.isBuiltIn && item.active)
        .slice(0, 30)
        .map((item) => ({
          id: item.id,
          title: item.title,
          contentType: item.contentType,
          module: item.module,
          summary: item.summary,
          body: item.body,
          objective: item.objective,
          steps: item.steps,
          commonErrors: item.commonErrors,
          keywords: item.keywords,
        })),
    [authorizedCustomKnowledge]
  );

  const handleSendQuery = async (rawText: string) => {
    const cleanText = rawText.trim();
    if (!cleanText || sending) return;

    const userMsg: AssistantChatMessage = {
      id: createMessageId('usr'),
      role: 'user',
      text: cleanText,
      createdAt: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg]
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');
    setSending(true);

    try {
      const res = await sendAssistantChatMessage({
        message: cleanText,
        history: nextHistory.slice(0, -1),
        experienceLevel,
        assistantName,
        context: {
          section,
          selectedYear,
          institutionId: institution.id,
          institutionName: institution.officialName,
          educationLevel: institution.educationLevel,
          modality: institution.modality,
          userRole: actor.role,
          userName: actor.fullName,
          permissions: actor.permissions,
          enabledModules,
        },
        customKnowledgeItems: customKnowledgePayload,
      });

      const assistantMsg: AssistantChatMessage = {
        id: createMessageId('ast'),
        role: 'assistant',
        text: res.reply,
        createdAt: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
        suggestedQuestions: res.suggestedQuestions,
        relatedTutorials: res.relatedTutorials,
        sources: res.matchedSources,
        responseMode: res.responseMode,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const errorText =
        err instanceof Error
          ? err.message
          : 'No se pudo conectar con el servicio de asistencia. Intentá nuevamente.';
      setMessages((prev) => [
        ...prev,
        {
          id: createMessageId('err'),
          role: 'assistant',
          text: errorText,
          createdAt: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
          error: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  // Handle external triggers (Contextual Help button or "Ask assistant about this tutorial")
  useEffect(() => {
    if (!pendingPrompt || pendingPrompt.id === lastHandledPromptId) return;
    setLastHandledPromptId(pendingPrompt.id);
    onConsumePendingPrompt?.();

    if (pendingPrompt.isContextualGuide) {
      const guideMsg: AssistantChatMessage = {
        id: createMessageId('ctx'),
        role: 'assistant',
        isContextualGuide: true,
        text: buildContextualGuideText(section, institution, assistantName),
        createdAt: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
        suggestedQuestions: currentContextHelp.suggestedQuestions,
        relatedTutorials: [
          {
            id: `tour_link_${section}`,
            title: `Iniciar recorrido interactivo: ${currentContextHelp.moduleTitle}`,
            module: section,
            tourId: currentContextHelp.tourId,
          },
        ],
      };
      setMessages((prev) => [...prev, guideMsg]);
      return;
    }

    if (pendingPrompt.prompt.trim()) {
      void handleSendQuery(pendingPrompt.prompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt?.id]);

  const handleResetConversation = () => {
    setMessages([]);
    setInputValue('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendQuery(inputValue);
    }
  };

  const handleTutorialChipClick = (tut: {
    id: string;
    title: string;
    module: HelpModuleId;
    tourId?: string;
  }) => {
    if (tut.id.startsWith('tour_link_') && tut.module !== 'general') {
      onOpenChange(false);
      onStartSectionTour(tut.module as AppSection);
      return;
    }
    onOpenChange(false);
    onOpenHelpCenter(tut.id);
  };

  const showFloatingLauncher = config.showFloatingButton && !open && !hideLauncher;

  return (
    <>
      {/* Non-obstructive Floating Assistant Button with Official Avatar */}
      {showFloatingLauncher && (
        <button
          type="button"
          data-tour="assistant-launcher"
          onClick={() => onOpenChange(true)}
          aria-label={`Abrir ${assistantName}`}
          className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 print:hidden group flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full bg-white dark:bg-slate-900 border-2 border-[#0F3D6E] dark:border-sky-500 shadow-lg hover:shadow-xl hover:-translate-y-0.5 transition-all"
        >
          <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 shrink-0">
            <img
              src={ASSISTANT_AVATAR_PATH}
              alt={assistantName}
              className="w-full h-full object-cover object-top"
            />
          </div>
          <div className="text-left hidden sm:block pr-0.5">
            <div className="text-xs font-bold text-[#0F3D6E] dark:text-sky-300 leading-tight">
              {assistantName}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
              Ayuda en {currentContextHelp.moduleTitle}
            </div>
          </div>
        </button>
      )}

      {/* Conversational Assistant Window */}
      {open && (
        <div
          role="dialog"
          aria-label={assistantName}
          className="fixed inset-x-2 bottom-2 sm:inset-x-auto sm:bottom-5 sm:right-5 z-50 print:hidden w-auto sm:w-[430px] max-w-[calc(100vw-1rem)] h-[82vh] sm:h-[640px] max-h-[calc(100vh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#0F3D6E] dark:bg-slate-950 text-white px-4 py-3 border-b border-[#0B2F56] dark:border-slate-800 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full overflow-hidden border-2 border-white/80 bg-white shrink-0 shadow-sm">
                  <img
                    src={ASSISTANT_AVATAR_PATH}
                    alt={assistantName}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold leading-tight truncate">{assistantName}</h2>
                  <p className="text-[11px] text-sky-100/90 truncate mt-0.5">
                    {currentContextHelp.moduleTitle} · {institution.shortName || institution.officialName}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleResetConversation}
                  title="Iniciar nueva conversación"
                  aria-label="Iniciar nueva conversación"
                  className="p-1.5 text-sky-100 hover:text-white hover:bg-white/10 rounded-md transition-colors"
                >
                  <MessageSquarePlus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  title="Cerrar asistente"
                  aria-label="Cerrar asistente"
                  className="p-1.5 text-sky-100 hover:text-white hover:bg-white/10 rounded-md transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Experience Level & Quick Actions Bar */}
            <div className="mt-2.5 pt-2 border-t border-white/15 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1">
                <span className="text-sky-100/80 hidden sm:inline">Nivel:</span>
                {(['principiante', 'intermedio', 'avanzado'] as ExperienceLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setExperienceLevel(lvl)}
                    className={`px-2 py-0.5 rounded font-medium transition-colors ${
                      experienceLevel === lvl
                        ? 'bg-white text-[#0F3D6E]'
                        : 'text-sky-100/90 hover:bg-white/15'
                    }`}
                  >
                    {EXPERIENCE_LABELS[lvl]}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onStartSectionTour(section);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white font-medium transition-colors"
                  title="Iniciar recorrido interactivo en esta pantalla"
                >
                  <Compass className="w-3 h-3" />
                  <span>Recorrido</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenHelpCenter();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white font-medium transition-colors"
                  title="Ir al Centro de ayuda"
                >
                  <BookOpen className="w-3 h-3" />
                  <span>Ayuda</span>
                </button>
              </div>
            </div>
          </div>

          {/* Messages Body */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#F8FAFC] dark:bg-slate-950/60">
            {/* Welcome Screen when conversation is empty */}
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center space-y-3">
                  <div className="w-24 h-24 mx-auto rounded-full overflow-hidden border-2 border-[#0F3D6E]/25 dark:border-sky-500/40 bg-slate-100 shadow-sm">
                    <img
                      src={ASSISTANT_AVATAR_PATH}
                      alt={assistantName}
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Hola, {actor.fullName.split(' ')[0]} — soy {assistantName}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {config.welcomeMessage ||
                        'Estoy acá para ayudarte a usar la plataforma paso a paso según tu institución y tus permisos.'}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      Pantalla actual:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {currentContextHelp.moduleTitle}
                      </strong>
                    </span>
                    <span>·</span>
                    <span>Ciclo {selectedYear}</span>
                  </div>
                </div>

                {/* Contextual Help Quick Action */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const guideMsg: AssistantChatMessage = {
                        id: createMessageId('ctx'),
                        role: 'assistant',
                        isContextualGuide: true,
                        text: buildContextualGuideText(section, institution, assistantName),
                        createdAt: new Date().toLocaleTimeString('es-AR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                        suggestedQuestions: currentContextHelp.suggestedQuestions,
                        relatedTutorials: [
                          {
                            id: `tour_link_${section}`,
                            title: `Iniciar recorrido interactivo: ${currentContextHelp.moduleTitle}`,
                            module: section,
                            tourId: currentContextHelp.tourId,
                          },
                        ],
                      };
                      setMessages([guideMsg]);
                    }}
                    className="flex items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/50 border border-[#0F3D6E]/15 dark:border-sky-800 rounded-lg hover:bg-[#E1ECF7] dark:hover:bg-sky-950/80 transition-colors"
                  >
                    <HelpCircle className="w-4 h-4 shrink-0" />
                    <span>Explicar esta pantalla</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onStartSectionTour(section);
                    }}
                    className="flex items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Compass className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
                    <span>Aprender a usar esta sección</span>
                  </button>
                </div>

                {/* Suggested Context Questions */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Consultas sugeridas para {currentContextHelp.moduleTitle}
                  </div>
                  <div className="space-y-1.5">
                    {currentContextHelp.suggestedQuestions.map((question) => (
                      <button
                        key={question}
                        type="button"
                        onClick={() => void handleSendQuery(question)}
                        className="w-full text-left px-3 py-2 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:border-[#0F3D6E] dark:hover:border-sky-500 hover:text-[#0F3D6E] dark:hover:text-sky-300 transition-colors"
                      >
                        {question}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-8 h-8 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-white shrink-0 mt-0.5">
                      <img
                        src={ASSISTANT_AVATAR_PATH}
                        alt={assistantName}
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2.5 ${
                      msg.role === 'user'
                        ? 'bg-[#0F3D6E] dark:bg-sky-700 text-white rounded-tr-sm'
                        : msg.error
                          ? 'bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 rounded-tl-sm'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 rounded-tl-sm shadow-xs'
                    }`}
                  >
                    {msg.error ? (
                      <div className="flex items-start gap-2 text-xs">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{msg.text}</span>
                      </div>
                    ) : msg.role === 'user' ? (
                      <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>
                    ) : (
                      <FormattedAssistantText text={msg.text} />
                    )}

                    {/* Related Tutorials & Tour shortcuts */}
                    {msg.relatedTutorials && msg.relatedTutorials.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Tutoriales y recorridos relacionados
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.relatedTutorials.map((tut) => (
                            <button
                              key={tut.id}
                              type="button"
                              onClick={() => handleTutorialChipClick(tut)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/60 hover:bg-[#DFEBF7] dark:hover:bg-sky-950 rounded-md transition-colors text-left"
                            >
                              {tut.id.startsWith('tour_link_') ? (
                                <Compass className="w-3 h-3 shrink-0" />
                              ) : (
                                <BookOpen className="w-3 h-3 shrink-0" />
                              )}
                              <span>{tut.title}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Follow-up suggestions */}
                    {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Podés continuar preguntando
                        </div>
                        <div className="flex flex-col gap-1">
                          {msg.suggestedQuestions.map((sq) => (
                            <button
                              key={sq}
                              type="button"
                              disabled={sending}
                              onClick={() => void handleSendQuery(sq)}
                              className="text-left text-[11px] text-[#0F3D6E] dark:text-sky-300 hover:underline disabled:opacity-50"
                            >
                              → {sq}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Matched KB Sources & Timestamp */}
                    <div
                      className={`mt-1.5 flex items-center justify-between gap-2 text-[10px] ${
                        msg.role === 'user'
                          ? 'text-sky-100/80 justify-end'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {msg.sources && msg.sources.length > 0 && (
                        <span className="truncate" title={msg.sources.join(' · ')}>
                          Base: {msg.sources[0]}
                        </span>
                      )}
                      <span className="font-mono tabular-nums shrink-0">{msg.createdAt}</span>
                    </div>
                  </div>
                </div>
              ))
            )}

            {/* Thinking / Response in Progress Indicator */}
            {sending && (
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-white shrink-0">
                  <img
                    src={ASSISTANT_AVATAR_PATH}
                    alt={assistantName}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl rounded-tl-sm px-3.5 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#0F3D6E] dark:text-sky-400 animate-pulse" />
                  <span>Consultando documentación de {HELP_MODULE_LABELS[section]}...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Footer */}
          <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={`Consultá sobre ${currentContextHelp.moduleTitle}...`}
                disabled={sending}
                maxLength={2000}
                className="flex-1 resize-none px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400 max-h-28"
              />
              <button
                type="button"
                disabled={sending || !inputValue.trim()}
                onClick={() => void handleSendQuery(inputValue)}
                aria-label="Enviar consulta"
                className="inline-flex items-center justify-center p-2.5 text-white bg-[#0F3D6E] dark:bg-sky-600 hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-40 rounded-lg transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 dark:text-slate-500">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                Modo informativo seguro · No modifica registros ni lee DNI
              </span>
              <span className="font-mono">Enter para enviar</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

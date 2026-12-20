import { apiFetch } from '../lib/apiClient';
import {
  DEFAULT_ASSISTANT_NAME,
  type AssistantChatRequest,
  type AssistantChatResponse,
  type ExperienceLevel,
  type HelpContentItem,
  type HelpContentScope,
  type HelpContentType,
  type HelpModuleId,
  type PlatformAssistantConfig,
  type TutorialCommonError,
  type TutorialProgressRecord,
  type TutorialProgressStatus,
  type TutorialStepItem,
} from '../types/assistant';
import type { AppUser, EducationLevel, UserRole } from '../types/school';

export function buildDefaultAssistantConfig(): PlatformAssistantConfig {
  return {
    id: 'global',
    assistantName: DEFAULT_ASSISTANT_NAME,
    welcomeMessage:
      '¡Hola! Soy el Asistente Virtual de la plataforma. Podés preguntarme cómo usar cualquier módulo, cómo inscribir alumnos, configurar cursos, emitir fichas PDF o exportar planillas Excel.',
    defaultExperienceLevel: 'principiante',
    showFloatingButton: true,
    enableContextualHelp: true,
    updatedByUid: 'system',
    updatedByName: 'Sistema Local',
    updatedAt: null,
  };
}

/**
 * Calls the local Express /api/assistant/chat endpoint using the HttpOnly local session cookie.
 * Works both with Gemini API (if configured online) and 100% offline via the local knowledge base.
 */
export async function sendAssistantChatMessage(
  payload: AssistantChatRequest
): Promise<AssistantChatResponse> {
  return apiFetch<AssistantChatResponse>('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ============================================================================
// PLATFORM ASSISTANT CONFIG (SQLite: platform_config)
// ============================================================================

export async function loadPlatformAssistantConfig(): Promise<PlatformAssistantConfig> {
  try {
    const res = await apiFetch<{ config: PlatformAssistantConfig }>('/api/local/help/config', {
      method: 'GET',
      cache: 'no-store',
    });
    return res.config || buildDefaultAssistantConfig();
  } catch (err) {
    console.warn('No se pudo cargar platform_config, usando valores predeterminados:', err);
    return buildDefaultAssistantConfig();
  }
}

export async function savePlatformAssistantConfig(params: {
  actor: AppUser;
  assistantName: string;
  welcomeMessage: string;
  defaultExperienceLevel: ExperienceLevel;
  showFloatingButton: boolean;
  enableContextualHelp: boolean;
  institutionIdForAudit?: string;
}): Promise<PlatformAssistantConfig> {
  const res = await apiFetch<{ config: PlatformAssistantConfig }>('/api/local/help/config', {
    method: 'PUT',
    body: JSON.stringify({
      assistantName: params.assistantName,
      welcomeMessage: params.welcomeMessage,
      defaultExperienceLevel: params.defaultExperienceLevel,
      showFloatingButton: params.showFloatingButton,
      enableContextualHelp: params.enableContextualHelp,
    }),
  });
  return res.config;
}

// ============================================================================
// HELP CONTENT ITEMS (SQLite: help_content)
// ============================================================================

export async function loadHelpContentItems(
  actor: AppUser,
  activeInstitutionId: string
): Promise<HelpContentItem[]> {
  const query =
    actor.role === 'ADMINISTRADOR_GENERAL' && activeInstitutionId
      ? `?institutionId=${encodeURIComponent(activeInstitutionId)}`
      : '';
  const res = await apiFetch<{ items: HelpContentItem[] }>(`/api/local/help/content${query}`, {
    method: 'GET',
    cache: 'no-store',
  });
  return res.items || [];
}

export interface HelpContentFormInput {
  scope: HelpContentScope;
  institutionId: string;
  contentType: HelpContentType;
  module: HelpModuleId;
  educationLevels: EducationLevel[];
  targetRoles: UserRole[];
  title: string;
  summary: string;
  body: string;
  objective: string;
  prerequisites: string;
  steps: TutorialStepItem[];
  expectedResult: string;
  commonErrors: TutorialCommonError[];
  keywords: string[];
  active: boolean;
  tourId?: string;
}

export async function createHelpContentItem(params: {
  actor: AppUser;
  input: HelpContentFormInput;
  activeInstitutionId?: string;
}): Promise<HelpContentItem> {
  const res = await apiFetch<{ item: HelpContentItem }>('/api/local/help/content', {
    method: 'POST',
    body: JSON.stringify(params.input),
  });
  return res.item;
}

export async function updateHelpContentItem(params: {
  actor: AppUser;
  existing?: HelpContentItem;
  id?: string;
  input: HelpContentFormInput;
  activeInstitutionId?: string;
}): Promise<HelpContentItem> {
  const targetId = params.existing?.id || params.id;
  if (!targetId) {
    throw new Error('Identificador de contenido inválido.');
  }
  const res = await apiFetch<{ item: HelpContentItem }>(
    `/api/local/help/content/${encodeURIComponent(targetId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(params.input),
    }
  );
  return res.item;
}

export async function deleteHelpContentItem(params: {
  actor: AppUser;
  item: HelpContentItem;
  activeInstitutionId?: string;
}): Promise<void> {
  await apiFetch<{ ok: boolean }>(
    `/api/local/help/content/${encodeURIComponent(params.item.id)}`,
    { method: 'DELETE' }
  );
}

// ============================================================================
// TUTORIAL PROGRESS PER USER (SQLite: tutorial_progress)
// ============================================================================

export function buildTutorialProgressDocId(uid: string, tutorialId: string): string {
  return `${uid}_${tutorialId}`;
}

export async function loadUserTutorialProgress(_uid: string): Promise<TutorialProgressRecord[]> {
  try {
    const res = await apiFetch<{ records: TutorialProgressRecord[] }>('/api/local/help/progress', {
      method: 'GET',
      cache: 'no-store',
    });
    return res.records || [];
  } catch (err) {
    console.warn('No se pudo cargar progreso de tutoriales:', err);
    return [];
  }
}

export async function saveTutorialProgress(params: {
  actor: AppUser;
  institutionId: string;
  tutorialId: string;
  status: TutorialProgressStatus;
  completedSteps: number;
  totalSteps: number;
}): Promise<TutorialProgressRecord> {
  const res = await apiFetch<{ record: TutorialProgressRecord }>(
    `/api/local/help/progress/${encodeURIComponent(params.tutorialId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        institutionId: params.institutionId,
        status: params.status,
        completedSteps: params.completedSteps,
        totalSteps: params.totalSteps,
      }),
    }
  );
  return res.record;
}

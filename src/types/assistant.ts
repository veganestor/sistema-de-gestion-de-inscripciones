import type { AppSection, EducationLevel, TimestampLike, UserPermissions, UserRole } from './school';

export const ASSISTANT_AVATAR_PATH = '/assets/aistudio/funko_pop_Nestor_ff5ac440.jpeg';
export const DEFAULT_ASSISTANT_NAME = 'Asistente Virtual';

export type ExperienceLevel = 'principiante' | 'intermedio' | 'avanzado';

export type HelpContentScope = 'general' | 'institucional';

export type HelpContentType =
  | 'articulo'
  | 'faq'
  | 'manual'
  | 'guia_rapida'
  | 'solucion_problemas'
  | 'tutorial';

export type HelpModuleId = AppSection | 'general';

export interface TutorialStepItem {
  title: string;
  detail: string;
}

export interface TutorialCommonError {
  problem: string;
  solution: string;
}

export interface PlatformAssistantConfig {
  id: string;
  assistantName: string;
  welcomeMessage: string;
  defaultExperienceLevel: ExperienceLevel;
  showFloatingButton: boolean;
  enableContextualHelp: boolean;
  updatedByUid: string;
  updatedByName: string;
  updatedAt?: TimestampLike;
}

export interface HelpContentItem {
  id: string;
  scope: HelpContentScope;
  institutionId: string; // 'GLOBAL' when scope === 'general'
  contentType: HelpContentType;
  module: HelpModuleId;
  educationLevels: EducationLevel[]; // empty = all levels
  targetRoles: UserRole[]; // empty = all roles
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
  isBuiltIn?: boolean;
  tourId?: string;
  referencePreview?: {
    screenLabel: string;
    highlightedControls: string[];
    routeHint: string;
  };
  requiredPermission?: keyof UserPermissions;
  updatedByUid: string;
  updatedByName: string;
  updatedAtIso?: string;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export type TutorialProgressStatus = 'pending' | 'in_progress' | 'completed';

export interface TutorialProgressRecord {
  id: string; // `${uid}_${tutorialId}`
  uid: string;
  institutionId: string;
  tutorialId: string;
  status: TutorialProgressStatus;
  completedSteps: number;
  totalSteps: number;
  completedAt?: TimestampLike;
  updatedAt?: TimestampLike;
}

export interface SectionContextHelp {
  section: AppSection;
  moduleTitle: string;
  purpose: string;
  dataToComplete: string[];
  fieldMeanings: Array<{ field: string; meaning: string }>;
  availableActions: string[];
  requiredPermissions: string;
  typicalSteps: string[];
  suggestedQuestions: string[];
  tourId: string;
}

export interface InteractiveTourStep {
  id: string;
  selector: string;
  title: string;
  description: string;
  tip?: string;
  fallbackExplanation: string;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center';
}

export interface InteractiveTourDefinition {
  id: string;
  section: AppSection;
  tutorialId: string;
  title: string;
  description: string;
  steps: InteractiveTourStep[];
}

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  isContextualGuide?: boolean;
  suggestedQuestions?: string[];
  relatedTutorials?: Array<{
    id: string;
    title: string;
    module: HelpModuleId;
    tourId?: string;
  }>;
  sources?: string[];
  responseMode?: 'gemini_ai' | 'offline_kb';
  error?: boolean;
}

export interface AssistantActionSlot {
  actionId: string;
  label: string;
  enabled: boolean; // Always false in v1 (informational-only architecture)
  requiredPermission: keyof UserPermissions;
}

export interface AssistantChatRequest {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  experienceLevel: ExperienceLevel;
  assistantName: string;
  context: {
    section: AppSection;
    selectedYear: number;
    institutionId: string;
    institutionName: string;
    educationLevel: EducationLevel;
    modality: string;
    userRole: UserRole;
    userName: string;
    permissions: UserPermissions;
    enabledModules: AppSection[];
  };
  customKnowledgeItems: Array<{
    id: string;
    title: string;
    contentType: HelpContentType;
    module: HelpModuleId;
    summary: string;
    body: string;
    objective: string;
    steps: TutorialStepItem[];
    commonErrors: TutorialCommonError[];
    keywords: string[];
  }>;
}

export interface AssistantChatResponse {
  reply: string;
  suggestedQuestions: string[];
  relatedTutorials: Array<{
    id: string;
    title: string;
    module: HelpModuleId;
    tourId?: string;
  }>;
  matchedSources: string[];
  actionCapabilityMode: 'informational_only';
  responseMode?: 'gemini_ai' | 'offline_kb';
}

export const ASSISTANT_FIELD_LIMITS = {
  assistantName: 60,
  welcomeMessage: 500,
  title: 160,
  summary: 400,
  body: 6000,
  objective: 400,
  prerequisites: 400,
  expectedResult: 400,
  stepTitle: 140,
  stepDetail: 600,
  errorProblem: 200,
  errorSolution: 400,
  keyword: 50,
} as const;

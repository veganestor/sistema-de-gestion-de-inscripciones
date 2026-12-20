import express from 'express';
import {
  BUILT_IN_KNOWLEDGE_BASE,
  canUserAccessHelpItem,
  HELP_MODULE_LABELS,
  retrieveRelevantKnowledge,
  SECTION_CONTEXT_HELP,
} from '../src/data/knowledgeBase.ts';
import type {
  AssistantActionSlot,
  AssistantChatRequest,
  AssistantChatResponse,
  ExperienceLevel,
  HelpContentItem,
} from '../src/types/assistant.ts';
import type { AppSection, EducationLevel, UserPermissions, UserRole } from '../src/types/school.ts';
import { type DatabaseSource } from './db/database.ts';
import {
  createRequireAuthMiddleware,
  type LocalAuthenticatedRequest,
} from './middleware/auth.ts';
import {
  generateAssistantInteraction,
  GEMINI_ASSISTANT_MODEL,
  isGeminiConfigured,
} from './geminiClient.ts';

/**
 * Future-ready administrative action registry.
 * Strictly disabled in v1 (informational-only assistant).
 */
export const ASSISTANT_ACTION_CAPABILITIES: readonly AssistantActionSlot[] = [
  { actionId: 'create_enrollment', label: 'Registrar inscripción', enabled: false, requiredPermission: 'canCreateEnrollments' },
  { actionId: 'update_enrollment', label: 'Modificar inscripción', enabled: false, requiredPermission: 'canEditEnrollments' },
  { actionId: 'generate_pdf', label: 'Generar ficha PDF', enabled: false, requiredPermission: 'canGeneratePdf' },
  { actionId: 'export_excel', label: 'Exportar Excel', enabled: false, requiredPermission: 'canExportExcel' },
];

const VALID_SECTIONS: AppSection[] = [
  'dashboard',
  'enrollments',
  'students',
  'pdf',
  'comparison',
  'export',
  'institutions',
  'users',
  'audit',
  'settings',
  'help',
];

const VALID_EXPERIENCE: ExperienceLevel[] = ['principiante', 'intermedio', 'avanzado'];

function sanitizeRoleLabel(role: UserRole): string {
  switch (role) {
    case 'ADMINISTRADOR_GENERAL':
      return 'Administrador General';
    case 'ADMINISTRADOR_INSTITUCIONAL':
      return 'Administrador Institucional';
    case 'PERSONAL_ADMINISTRATIVO':
      return 'Personal Administrativo';
    case 'CONSULTA':
      return 'Solo Consulta';
  }
}

function buildExperienceInstruction(level: ExperienceLevel): string {
  switch (level) {
    case 'principiante':
      return 'Adaptá tu explicación para un usuario PRINCIPIANTE: usá lenguaje muy claro, cotidiano, paso a paso numerado, indicando dónde está cada botón sin tecnicismos.';
    case 'avanzado':
      return 'Adaptá tu explicación para un usuario AVANZADO: sé directo, estructurado y preciso, destacando atajos, reglas de validación, permisos y trazabilidad.';
    default:
      return 'Adaptá tu explicación para un usuario INTERMEDIO: sé claro, ordenado y práctico con pasos numerados y recomendaciones puntuales.';
  }
}

function buildSystemInstruction(params: {
  assistantName: string;
  experienceLevel: ExperienceLevel;
  context: AssistantChatRequest['context'];
  retrievedDocs: HelpContentItem[];
}): string {
  const { assistantName, experienceLevel, context, retrievedDocs } = params;
  const currentHelp = SECTION_CONTEXT_HELP[context.section] || SECTION_CONTEXT_HELP.dashboard;
  const enabledModuleLabels = context.enabledModules
    .map((m) => HELP_MODULE_LABELS[m] || m)
    .join(', ');

  const allowedPermissionsList = (
    Object.entries(context.permissions) as Array<[keyof UserPermissions, boolean]>
  )
    .filter(([, allowed]) => allowed)
    .map(([key]) => key)
    .join(', ');

  const kbContext = retrievedDocs
    .map((docItem, idx) => {
      const stepsText =
        docItem.steps.length > 0
          ? docItem.steps.map((s, i) => `  ${i + 1}. ${s.title}: ${s.detail}`).join('\n')
          : '';
      const errorsText =
        docItem.commonErrors.length > 0
          ? docItem.commonErrors
              .map((e) => `  - Error: ${e.problem} | Solución: ${e.solution}`)
              .join('\n')
          : '';
      return [
        `[DOC ${idx + 1}] ${docItem.title} (Módulo: ${HELP_MODULE_LABELS[docItem.module] || docItem.module} | Tipo: ${docItem.contentType})`,
        `Resumen: ${docItem.summary}`,
        docItem.objective ? `Objetivo: ${docItem.objective}` : '',
        docItem.prerequisites ? `Requisitos: ${docItem.prerequisites}` : '',
        docItem.body ? `Detalle: ${docItem.body}` : '',
        stepsText ? `Pasos:\n${stepsText}` : '',
        docItem.expectedResult ? `Resultado esperado: ${docItem.expectedResult}` : '',
        errorsText ? `Errores frecuentes:\n${errorsText}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n---\n\n');

  return `Sos «${assistantName}», el asistente virtual institucional oficial de la Plataforma Multinivel y Multiinstitucional de Gestión Escolar de la Provincia de Tucumán, Argentina (funcionando en modo local con SQLite).

IDIOMA Y TONO:
- Respondé siempre en español rioplatense/argentino cordial, profesional y cercano (tratando de «vos»).
- ${buildExperienceInstruction(experienceLevel)}
- Mantené las respuestas bien estructuradas, claras, con pasos numerados cuando expliques un procedimiento y fáciles de leer en pantalla.

CONTEXTO ACTUAL DEL USUARIO (NO le pidas que te repita en qué pantalla está):
- Nombre del usuario: ${context.userName}
- Rol: ${sanitizeRoleLabel(context.userRole)}
- Institución activa: ${context.institutionName}
- Nivel educativo: ${context.educationLevel} | Modalidad: ${context.modality}
- Ciclo lectivo activo en pantalla: ${context.selectedYear}
- Pantalla actual desde donde consulta: ${currentHelp.moduleTitle} (${context.section})
- Módulos habilitados para este usuario: ${enabledModuleLabels}
- Permisos activos: ${allowedPermissionsList || 'Solo lectura'}

RESUMEN REAL DE LA PANTALLA ACTUAL (${currentHelp.moduleTitle}):
- Para qué sirve: ${currentHelp.purpose}
- Acciones posibles: ${currentHelp.availableActions.join(' | ')}
- Permisos requeridos: ${currentHelp.requiredPermissions}

REGLAS ESTRICTAS DE VERACIDAD, PERMISOS Y SEGURIDAD:
1. Basá tus respuestas ÚNICAMENTE en la documentación real provista en la BASE DE CONOCIMIENTOS abajo y en el contexto real de esta plataforma.
2. NUNCA inventes botones, menús, pantallas, integraciones ni procedimientos que no figuren en la documentación real.
3. Si el usuario pregunta por una función no habilitada para su rol o institución (que no figura entre sus módulos habilitados o permisos), explicale amablemente que su perfil actual no cuenta con ese permiso y que debe solicitarlo al Administrador Institucional o Administrador General.
4. Esta versión es EXCLUSIVAMENTE INFORMATIVA: podés explicar, guiar y orientar, pero NUNCA afirmes que creaste, modificaste, eliminaste ni enviaste registros por el usuario.
5. NUNCA solicites ni reveles contraseñas, credenciales, claves API, datos de otras instituciones ni datos personales/DNI de alumnos.
6. Si una consulta excede lo documentado en la plataforma o no tenés la certeza de la respuesta, reconocelo honestamente y orientá al usuario a consultar con la Dirección / Administración Institucional o el Administrador General.

BASE DE CONOCIMIENTOS AUTORIZADA PARA ESTA CONSULTA:
${kbContext || 'Sin artículos específicos adicionales; usá el resumen de la pantalla actual y orientá con claridad.'}`;
}

/**
 * Generates an accurate, structured local offline response strictly from the authorized
 * institutional & built-in knowledge base when operating without Internet or without GEMINI_API_KEY.
 */
function buildOfflineKnowledgeReply(params: {
  context: AssistantChatRequest['context'];
  retrievedDocs: HelpContentItem[];
}): string {
  const { context, retrievedDocs } = params;
  const currentHelp = SECTION_CONTEXT_HELP[context.section] || SECTION_CONTEXT_HELP.dashboard;
  const topDoc = retrievedDocs[0];

  const lines: string[] = [];
  lines.push('📘 Respuesta desde la Base de Conocimientos Local (sin conexión a IA externa):');
  lines.push('');

  if (topDoc) {
    lines.push(`**${topDoc.title}**`);
    if (topDoc.summary) {
      lines.push(topDoc.summary);
    }
    if (topDoc.body) {
      lines.push('');
      lines.push(topDoc.body.slice(0, 700));
    }
    if (topDoc.steps.length > 0) {
      lines.push('');
      lines.push('Pasos recomendados:');
      topDoc.steps.slice(0, 6).forEach((s, idx) => {
        lines.push(`${idx + 1}. ${s.title}: ${s.detail}`);
      });
    }
    if (topDoc.commonErrors.length > 0) {
      lines.push('');
      lines.push('Solución de problemas frecuentes:');
      topDoc.commonErrors.slice(0, 3).forEach((e) => {
        lines.push(`• ${e.problem} → ${e.solution}`);
      });
    }
    if (retrievedDocs.length > 1) {
      lines.push('');
      lines.push(
        `También podés consultar en el Centro de Ayuda: ${retrievedDocs
          .slice(1, 3)
          .map((d) => `«${d.title}»`)
          .join(', ')}.`
      );
    }
  } else {
    lines.push(`Estás en el módulo **${currentHelp.moduleTitle}** (${context.institutionName}, ciclo ${context.selectedYear}).`);
    lines.push(currentHelp.purpose);
    lines.push('');
    lines.push('Pasos habituales en esta pantalla:');
    currentHelp.typicalSteps.slice(0, 5).forEach((step, idx) => {
      lines.push(`${idx + 1}. ${step}`);
    });
    lines.push('');
    lines.push(`Permisos requeridos: ${currentHelp.requiredPermissions}`);
  }

  return lines.join('\n');
}

export function createAssistantRouter(dbSource: DatabaseSource): express.Router {
  const router = express.Router();
  const requireAuth = createRequireAuthMiddleware(dbSource);

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      configured: isGeminiConfigured(),
      offlineKbReady: true,
      model: GEMINI_ASSISTANT_MODEL,
      actionCapabilityMode: 'informational_only',
    });
  });

  router.post('/chat', requireAuth, async (req: LocalAuthenticatedRequest, res) => {
    const authUser = req.localUser!;

    // 1. Validate payload structure
    const body = req.body as Partial<AssistantChatRequest> | undefined;
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 2000) {
      res.status(400).json({
        error: 'Ingresá una consulta válida (máximo 2000 caracteres).',
      });
      return;
    }

    const ctx = body?.context;
    if (!ctx || typeof ctx !== 'object') {
      res.status(400).json({ error: 'Falta el contexto institucional de la consulta.' });
      return;
    }

    const section: AppSection = VALID_SECTIONS.includes(ctx.section as AppSection)
      ? (ctx.section as AppSection)
      : 'dashboard';
    const experienceLevel: ExperienceLevel = VALID_EXPERIENCE.includes(
      body?.experienceLevel as ExperienceLevel
    )
      ? (body?.experienceLevel as ExperienceLevel)
      : 'intermedio';

    const assistantName =
      typeof body?.assistantName === 'string' && body.assistantName.trim().length > 0
        ? body.assistantName.trim().slice(0, 60)
        : 'Asistente Virtual';

    const enabledModules: AppSection[] = Array.isArray(ctx.enabledModules)
      ? (ctx.enabledModules.filter((m): m is AppSection =>
          VALID_SECTIONS.includes(m as AppSection)
        ) as AppSection[])
      : ['dashboard', 'enrollments', 'students', 'comparison', 'help'];

    // Always derive authoritative role, permissions, user name, and institution scope from server session
    const effectiveInstitutionId =
      authUser.role === 'ADMINISTRADOR_GENERAL'
        ? String(ctx.institutionId || authUser.institutionId || '').slice(0, 128)
        : authUser.institutionId;

    const sanitizedContext: AssistantChatRequest['context'] = {
      section,
      selectedYear: Number.isFinite(Number(ctx.selectedYear)) ? Number(ctx.selectedYear) : 2027,
      institutionId: effectiveInstitutionId,
      institutionName: String(ctx.institutionName || 'Institución Educativa').slice(0, 160),
      educationLevel: (ctx.educationLevel || 'Educación Secundaria') as EducationLevel,
      modality: String(ctx.modality || 'Educación Común').slice(0, 80),
      userRole: authUser.role,
      userName: authUser.fullName || 'Usuario institucional',
      permissions: authUser.permissions,
      enabledModules,
    };

    // 2. Build authorized Knowledge Base strictly filtered by role, permissions, level & institution
    const authorizedBuiltIn = BUILT_IN_KNOWLEDGE_BASE.filter((item) =>
      canUserAccessHelpItem(item, {
        userRole: sanitizedContext.userRole,
        permissions: sanitizedContext.permissions,
        educationLevel: sanitizedContext.educationLevel,
        institutionId: sanitizedContext.institutionId,
        enabledModules: sanitizedContext.enabledModules,
      })
    );

    const customItems: HelpContentItem[] = Array.isArray(body?.customKnowledgeItems)
      ? body.customKnowledgeItems.slice(0, 30).map((raw, i) => ({
          id: String(raw?.id || `custom_${i}`).slice(0, 128),
          scope: 'institucional',
          institutionId: sanitizedContext.institutionId,
          contentType: raw?.contentType || 'articulo',
          module: raw?.module || 'general',
          educationLevels: [],
          targetRoles: [],
          title: String(raw?.title || '').slice(0, 160),
          summary: String(raw?.summary || '').slice(0, 400),
          body: String(raw?.body || '').slice(0, 3000),
          objective: String(raw?.objective || '').slice(0, 400),
          prerequisites: '',
          steps: Array.isArray(raw?.steps)
            ? raw.steps.slice(0, 12).map((s) => ({
                title: String(s?.title || '').slice(0, 140),
                detail: String(s?.detail || '').slice(0, 500),
              }))
            : [],
          expectedResult: '',
          commonErrors: Array.isArray(raw?.commonErrors)
            ? raw.commonErrors.slice(0, 8).map((e) => ({
                problem: String(e?.problem || '').slice(0, 200),
                solution: String(e?.solution || '').slice(0, 400),
              }))
            : [],
          keywords: Array.isArray(raw?.keywords)
            ? raw.keywords.slice(0, 12).map((k) => String(k).slice(0, 50))
            : [],
          active: true,
          isBuiltIn: false,
          updatedByUid: 'admin',
          updatedByName: 'Administración',
        }))
      : [];

    const combinedAuthorizedKB = [...customItems, ...authorizedBuiltIn];
    const relevantDocs = retrieveRelevantKnowledge({
      query: message,
      section,
      items: combinedAuthorizedKB,
      maxResults: 6,
    });

    const currentSectionHelp = SECTION_CONTEXT_HELP[section] || SECTION_CONTEXT_HELP.dashboard;
    const relatedTutorials = relevantDocs
      .filter((d) => d.contentType === 'tutorial' || d.tourId)
      .slice(0, 3)
      .map((d) => ({
        id: d.id,
        title: d.title,
        module: d.module,
        tourId: d.tourId,
      }));

    const suggestedQuestions = currentSectionHelp.suggestedQuestions
      .filter((q) => q.toLowerCase() !== message.toLowerCase())
      .slice(0, 3);

    // 3. Use Gemini API when configured and reachable; degrade gracefully to local offline KB otherwise
    let reply = '';
    let responseMode: 'gemini_ai' | 'offline_kb' = 'offline_kb';

    if (isGeminiConfigured()) {
      const systemInstruction = buildSystemInstruction({
        assistantName,
        experienceLevel,
        context: sanitizedContext,
        retrievedDocs: relevantDocs,
      });

      const sanitizedHistory = Array.isArray(body?.history)
        ? body.history
            .filter(
              (h): h is { role: 'user' | 'assistant'; text: string } =>
                (h?.role === 'user' || h?.role === 'assistant') && typeof h?.text === 'string'
            )
            .slice(-10)
            .map((h) => ({ role: h.role, text: h.text.slice(0, 2000) }))
        : [];

      try {
        reply = await generateAssistantInteraction({
          systemInstruction,
          history: sanitizedHistory,
          userMessage: message,
        });
        responseMode = 'gemini_ai';
      } catch (err) {
        console.warn('Gemini no disponible o sin conexión; usando base de conocimientos local:', err);
        reply = buildOfflineKnowledgeReply({
          context: sanitizedContext,
          retrievedDocs: relevantDocs,
        });
        responseMode = 'offline_kb';
      }
    } else {
      reply = buildOfflineKnowledgeReply({
        context: sanitizedContext,
        retrievedDocs: relevantDocs,
      });
      responseMode = 'offline_kb';
    }

    const responsePayload: AssistantChatResponse & { responseMode: 'gemini_ai' | 'offline_kb' } = {
      reply,
      suggestedQuestions,
      relatedTutorials,
      matchedSources: relevantDocs.slice(0, 4).map((d) => d.title),
      actionCapabilityMode: 'informational_only',
      responseMode,
    };

    res.json(responsePayload);
  });

  return router;
}

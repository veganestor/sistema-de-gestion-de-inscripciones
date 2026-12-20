import { Router, type Response } from 'express';
import {
  ASSISTANT_FIELD_LIMITS,
  DEFAULT_ASSISTANT_NAME,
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
} from '../../src/types/assistant.ts';
import {
  FIELD_LIMITS,
  type EducationLevel,
  type UserRole,
} from '../../src/types/school.ts';
import { resolveDb, runInTransaction, type DatabaseSource } from '../db/database.ts';
import {
  createRequireAuthMiddleware,
  requireRoles,
  type LocalAuthenticatedRequest,
} from '../middleware/auth.ts';
import { insertAuditLog } from '../utils/audit.ts';
import { generateEntityId } from '../utils/crypto.ts';
import { ApiValidationError, clampInt, clampString, type LocalUserDTO } from '../utils/schoolValidation.ts';

const VALID_EXPERIENCE: ExperienceLevel[] = ['principiante', 'intermedio', 'avanzado'];
const VALID_SCOPES: HelpContentScope[] = ['general', 'institucional'];
const VALID_CONTENT_TYPES: HelpContentType[] = [
  'articulo',
  'faq',
  'manual',
  'guia_rapida',
  'solucion_problemas',
  'tutorial',
];
const VALID_MODULES: HelpModuleId[] = [
  'general',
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
const VALID_PROGRESS_STATUS: TutorialProgressStatus[] = ['pending', 'in_progress', 'completed'];

function toActor(user: LocalUserDTO) {
  return {
    uid: user.uid,
    fullName: user.fullName,
    email: user.email || `${user.username}@local`,
    role: user.role,
  };
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function buildDefaultPlatformConfig(): PlatformAssistantConfig {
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

function mapPlatformConfigRow(row?: Record<string, unknown>): PlatformAssistantConfig {
  if (!row) return buildDefaultPlatformConfig();
  const level = String(row.default_experience_level || 'principiante') as ExperienceLevel;
  return {
    id: String(row.id || 'global'),
    assistantName: clampString(row.assistant_name, ASSISTANT_FIELD_LIMITS.assistantName) || DEFAULT_ASSISTANT_NAME,
    welcomeMessage:
      clampString(row.welcome_message, ASSISTANT_FIELD_LIMITS.welcomeMessage) ||
      buildDefaultPlatformConfig().welcomeMessage,
    defaultExperienceLevel: VALID_EXPERIENCE.includes(level) ? level : 'principiante',
    showFloatingButton: Number(row.show_floating_button ?? 1) === 1,
    enableContextualHelp: Number(row.enable_contextual_help ?? 1) === 1,
    updatedByUid: String(row.updated_by_uid || 'system'),
    updatedByName: String(row.updated_by_name || 'Sistema Local'),
    updatedAt: row.updated_at ? (String(row.updated_at) as unknown as PlatformAssistantConfig['updatedAt']) : null,
  };
}

function mapHelpContentRow(row: Record<string, unknown>): HelpContentItem {
  const updatedAtStr = String(row.updated_at || '');
  const createdAtStr = String(row.created_at || '');
  return {
    id: String(row.id),
    scope: (String(row.scope) === 'institucional' ? 'institucional' : 'general') as HelpContentScope,
    institutionId: String(row.institution_id || 'GLOBAL'),
    contentType: (VALID_CONTENT_TYPES.includes(String(row.content_type) as HelpContentType)
      ? String(row.content_type)
      : 'articulo') as HelpContentType,
    module: (VALID_MODULES.includes(String(row.module) as HelpModuleId)
      ? String(row.module)
      : 'general') as HelpModuleId,
    educationLevels: safeParseJson<EducationLevel[]>(row.education_levels_json, []),
    targetRoles: safeParseJson<UserRole[]>(row.target_roles_json, []),
    title: String(row.title || ''),
    summary: String(row.summary || ''),
    body: String(row.body || ''),
    objective: String(row.objective || ''),
    prerequisites: String(row.prerequisites || ''),
    steps: safeParseJson<TutorialStepItem[]>(row.steps_json, []),
    expectedResult: String(row.expected_result || ''),
    commonErrors: safeParseJson<TutorialCommonError[]>(row.common_errors_json, []),
    keywords: safeParseJson<string[]>(row.keywords_json, []),
    active: Number(row.active ?? 1) === 1,
    isBuiltIn: Number(row.is_built_in ?? 0) === 1,
    tourId: row.tour_id ? String(row.tour_id) : undefined,
    referencePreview: safeParseJson(row.reference_preview_json, undefined),
    requiredPermission: row.required_permission
      ? (String(row.required_permission) as HelpContentItem['requiredPermission'])
      : undefined,
    updatedByUid: String(row.updated_by_uid || ''),
    updatedByName: String(row.updated_by_name || ''),
    updatedAtIso: updatedAtStr || undefined,
    createdAt: createdAtStr ? (createdAtStr as unknown as HelpContentItem['createdAt']) : null,
    updatedAt: updatedAtStr ? (updatedAtStr as unknown as HelpContentItem['updatedAt']) : null,
  };
}

function mapTutorialProgressRow(row: Record<string, unknown>): TutorialProgressRecord {
  const statusRaw = String(row.status || 'pending') as TutorialProgressStatus;
  return {
    id: String(row.id),
    uid: String(row.user_id),
    institutionId: String(row.institution_id || 'GLOBAL'),
    tutorialId: String(row.tutorial_id),
    status: VALID_PROGRESS_STATUS.includes(statusRaw) ? statusRaw : 'pending',
    completedSteps: Number(row.completed_steps ?? 0),
    totalSteps: Number(row.total_steps ?? 0),
    completedAt: row.completed_at
      ? (String(row.completed_at) as unknown as TutorialProgressRecord['completedAt'])
      : null,
    updatedAt: row.updated_at ? (String(row.updated_at) as unknown as TutorialProgressRecord['updatedAt']) : null,
  };
}

function sanitizeHelpInput(body: Record<string, unknown>, actor: LocalUserDTO) {
  const scopeRaw = String(body.scope || 'institucional') as HelpContentScope;
  const scope: HelpContentScope = VALID_SCOPES.includes(scopeRaw) ? scopeRaw : 'institucional';

  if (scope === 'general' && actor.role !== 'ADMINISTRADOR_GENERAL') {
    throw new ApiValidationError(
      'Solo el Administrador General puede gestionar contenidos generales de la plataforma.',
      403,
      'FORBIDDEN_SCOPE'
    );
  }

  let institutionId = 'GLOBAL';
  if (scope === 'institucional') {
    const requestedInst = clampString(body.institutionId, FIELD_LIMITS.id);
    if (actor.role === 'ADMINISTRADOR_GENERAL') {
      institutionId = requestedInst;
    } else if (actor.role === 'ADMINISTRADOR_INSTITUCIONAL') {
      if (requestedInst && requestedInst !== actor.institutionId) {
        throw new ApiValidationError(
          'Solo podés gestionar contenidos de tu propia institución educativa.',
          403,
          'INSTITUTION_ISOLATION_DENIED'
        );
      }
      institutionId = actor.institutionId;
    } else {
      throw new ApiValidationError(
        'No tenés permisos para administrar contenidos de ayuda.',
        403,
        'FORBIDDEN_ROLE'
      );
    }

    if (!institutionId || institutionId === 'GLOBAL') {
      throw new ApiValidationError('Los contenidos institucionales deben asociarse a una institución válida.');
    }
  }

  const contentTypeRaw = String(body.contentType || 'articulo') as HelpContentType;
  const contentType: HelpContentType = VALID_CONTENT_TYPES.includes(contentTypeRaw) ? contentTypeRaw : 'articulo';

  const moduleRaw = String(body.module || 'general') as HelpModuleId;
  const module: HelpModuleId = VALID_MODULES.includes(moduleRaw) ? moduleRaw : 'general';

  const title = clampString(body.title, ASSISTANT_FIELD_LIMITS.title);
  if (title.length < 3) {
    throw new ApiValidationError('El título del contenido debe tener al menos 3 caracteres.');
  }

  const summary = clampString(body.summary, ASSISTANT_FIELD_LIMITS.summary);
  const bodyText = clampString(body.body, ASSISTANT_FIELD_LIMITS.body);
  const objective = clampString(body.objective, ASSISTANT_FIELD_LIMITS.objective);
  const prerequisites = clampString(body.prerequisites, ASSISTANT_FIELD_LIMITS.prerequisites);
  const expectedResult = clampString(body.expectedResult, ASSISTANT_FIELD_LIMITS.expectedResult);

  const educationLevels = Array.isArray(body.educationLevels)
    ? body.educationLevels.map((l) => clampString(l, FIELD_LIMITS.educationLevel)).filter(Boolean).slice(0, 12)
    : [];

  const targetRoles = Array.isArray(body.targetRoles)
    ? body.targetRoles.map((r) => clampString(r, 40)).filter(Boolean).slice(0, 6)
    : [];

  const steps: TutorialStepItem[] = Array.isArray(body.steps)
    ? body.steps
        .map((s) => ({
          title: clampString((s as Record<string, unknown>)?.title, ASSISTANT_FIELD_LIMITS.stepTitle),
          detail: clampString((s as Record<string, unknown>)?.detail, ASSISTANT_FIELD_LIMITS.stepDetail),
        }))
        .filter((s) => s.title.length > 0)
        .slice(0, 20)
    : [];

  const commonErrors: TutorialCommonError[] = Array.isArray(body.commonErrors)
    ? body.commonErrors
        .map((e) => ({
          problem: clampString((e as Record<string, unknown>)?.problem, ASSISTANT_FIELD_LIMITS.errorProblem),
          solution: clampString((e as Record<string, unknown>)?.solution, ASSISTANT_FIELD_LIMITS.errorSolution),
        }))
        .filter((e) => e.problem.length > 0)
        .slice(0, 15)
    : [];

  const keywords = Array.isArray(body.keywords)
    ? body.keywords.map((k) => clampString(k, ASSISTANT_FIELD_LIMITS.keyword).toLowerCase()).filter(Boolean).slice(0, 20)
    : [];

  const active = body.active === undefined ? true : Boolean(body.active);
  const tourId = clampString(body.tourId, 60) || null;

  return {
    scope,
    institutionId,
    contentType,
    module,
    educationLevels,
    targetRoles,
    title,
    summary,
    body: bodyText,
    objective,
    prerequisites,
    steps,
    expectedResult,
    commonErrors,
    keywords,
    active,
    tourId,
  };
}

export function createHelpRouter(dbSource: DatabaseSource): Router {
  const router = Router();
  const requireAuth = createRequireAuthMiddleware(dbSource);
  router.use(requireAuth);

  // GET /api/local/help/config
  router.get('/config', (_req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const db = resolveDb(dbSource);
      const row = db.prepare(`SELECT * FROM platform_config WHERE id = 'global'`).get() as
        | Record<string, unknown>
        | undefined;
      res.json({ config: mapPlatformConfigRow(row) });
    } catch (error) {
      console.error('Error al leer platform_config:', error);
      res.status(500).json({ error: 'No se pudo cargar la configuración del asistente.' });
    }
  });

  // PUT /api/local/help/config (General Admin only)
  router.put(
    '/config',
    requireRoles('ADMINISTRADOR_GENERAL'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const db = resolveDb(dbSource);
        const actor = req.localUser!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const existing = db.prepare(`SELECT * FROM platform_config WHERE id = 'global'`).get() as
          | Record<string, unknown>
          | undefined;

        const assistantName =
          clampString(body.assistantName, ASSISTANT_FIELD_LIMITS.assistantName) || DEFAULT_ASSISTANT_NAME;
        const welcomeMessage =
          clampString(body.welcomeMessage, ASSISTANT_FIELD_LIMITS.welcomeMessage) ||
          buildDefaultPlatformConfig().welcomeMessage;
        const levelRaw = String(body.defaultExperienceLevel || 'principiante') as ExperienceLevel;
        const defaultExperienceLevel: ExperienceLevel = VALID_EXPERIENCE.includes(levelRaw)
          ? levelRaw
          : 'principiante';
        const showFloatingButton = body.showFloatingButton === undefined ? true : Boolean(body.showFloatingButton);
        const enableContextualHelp = body.enableContextualHelp === undefined ? true : Boolean(body.enableContextualHelp);
        const nowIso = new Date().toISOString();

        const saved = runInTransaction(db, () => {
          if (existing) {
            db.prepare(
              `UPDATE platform_config SET
                assistant_name = ?,
                welcome_message = ?,
                default_experience_level = ?,
                show_floating_button = ?,
                enable_contextual_help = ?,
                updated_by_uid = ?,
                updated_by_name = ?,
                updated_at = ?
               WHERE id = 'global'`
            ).run(
              assistantName,
              welcomeMessage,
              defaultExperienceLevel,
              showFloatingButton ? 1 : 0,
              enableContextualHelp ? 1 : 0,
              actor.uid,
              actor.fullName,
              nowIso
            );
          } else {
            db.prepare(
              `INSERT INTO platform_config (
                id, assistant_name, welcome_message, default_experience_level,
                show_floating_button, enable_contextual_help,
                auto_backup_enabled, auto_backup_interval_hours, auto_backup_retention_count,
                updated_by_uid, updated_by_name, updated_at
              ) VALUES ('global', ?, ?, ?, ?, ?, 1, 24, 15, ?, ?, ?)`
            ).run(
              assistantName,
              welcomeMessage,
              defaultExperienceLevel,
              showFloatingButton ? 1 : 0,
              enableContextualHelp ? 1 : 0,
              actor.uid,
              actor.fullName,
              nowIso
            );
          }

          insertAuditLog(db, {
            institutionId: actor.institutionId || 'GLOBAL',
            actionType: 'GESTION_CONTENIDOS',
            entityType: 'asistente_config',
            entityId: 'global',
            entityLabel: assistantName,
            summary: `Actualización de configuración global del Asistente Virtual (${assistantName}, nivel ${defaultExperienceLevel}).`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare(`SELECT * FROM platform_config WHERE id = 'global'`).get() as Record<
            string,
            unknown
          >;
          return mapPlatformConfigRow(row);
        });

        res.json({ config: saved });
      } catch (error) {
        if (error instanceof ApiValidationError) {
          res.status(error.statusCode).json({ error: error.message, code: error.code });
          return;
        }
        console.error('Error al actualizar platform_config:', error);
        res.status(500).json({ error: 'No se pudo guardar la configuración del asistente.' });
      }
    }
  );

  // GET /api/local/help/content
  router.get('/content', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const db = resolveDb(dbSource);
      const user = req.localUser!;
      const requestedInst = clampString(req.query.institutionId, FIELD_LIMITS.id);

      let rows: Array<Record<string, unknown>>;
      if (user.role === 'ADMINISTRADOR_GENERAL') {
        if (requestedInst && requestedInst !== 'GLOBAL') {
          rows = db
            .prepare(
              `SELECT * FROM help_content
               WHERE scope = 'general' OR institution_id = ?
               ORDER BY updated_at DESC`
            )
            .all(requestedInst) as Array<Record<string, unknown>>;
        } else {
          rows = db.prepare(`SELECT * FROM help_content ORDER BY updated_at DESC`).all() as Array<
            Record<string, unknown>
          >;
        }
      } else {
        rows = db
          .prepare(
            `SELECT * FROM help_content
             WHERE scope = 'general' OR (scope = 'institucional' AND institution_id = ?)
             ORDER BY updated_at DESC`
          )
          .all(user.institutionId) as Array<Record<string, unknown>>;
      }

      res.json({ items: rows.map(mapHelpContentRow) });
    } catch (error) {
      console.error('Error al consultar help_content:', error);
      res.status(500).json({ error: 'No se pudieron obtener los contenidos de ayuda.' });
    }
  });

  // POST /api/local/help/content
  router.post(
    '/content',
    requireRoles('ADMINISTRADOR_GENERAL', 'ADMINISTRADOR_INSTITUCIONAL'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const db = resolveDb(dbSource);
        const actor = req.localUser!;
        const data = sanitizeHelpInput((req.body ?? {}) as Record<string, unknown>, actor);
        const id = generateEntityId('help');
        const nowIso = new Date().toISOString();

        const created = runInTransaction(db, () => {
          db.prepare(
            `INSERT INTO help_content (
              id, scope, institution_id, content_type, module,
              education_levels_json, target_roles_json, title, summary, body,
              objective, prerequisites, steps_json, expected_result,
              common_errors_json, keywords_json, active, is_built_in, tour_id,
              updated_by_uid, updated_by_name, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
          ).run(
            id,
            data.scope,
            data.institutionId,
            data.contentType,
            data.module,
            JSON.stringify(data.educationLevels),
            JSON.stringify(data.targetRoles),
            data.title,
            data.summary,
            data.body,
            data.objective,
            data.prerequisites,
            JSON.stringify(data.steps),
            data.expectedResult,
            JSON.stringify(data.commonErrors),
            JSON.stringify(data.keywords),
            data.active ? 1 : 0,
            data.tourId,
            actor.uid,
            actor.fullName,
            nowIso,
            nowIso
          );

          insertAuditLog(db, {
            institutionId: data.institutionId === 'GLOBAL' ? actor.institutionId || 'GLOBAL' : data.institutionId,
            actionType: 'GESTION_CONTENIDOS',
            entityType: 'ayuda',
            entityId: id,
            entityLabel: data.title,
            summary: `Alta de contenido de ayuda (${data.scope} · ${data.contentType}): «${data.title}».`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM help_content WHERE id = ?').get(id) as Record<string, unknown>;
          return mapHelpContentRow(row);
        });

        res.status(201).json({ item: created });
      } catch (error) {
        if (error instanceof ApiValidationError) {
          res.status(error.statusCode).json({ error: error.message, code: error.code });
          return;
        }
        console.error('Error al crear help_content:', error);
        res.status(500).json({ error: 'No se pudo crear el contenido de ayuda.' });
      }
    }
  );

  // PUT /api/local/help/content/:id
  router.put(
    '/content/:id',
    requireRoles('ADMINISTRADOR_GENERAL', 'ADMINISTRADOR_INSTITUCIONAL'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const db = resolveDb(dbSource);
        const actor = req.localUser!;
        const id = String(req.params.id || '');
        const existingRow = db.prepare('SELECT * FROM help_content WHERE id = ?').get(id) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('El contenido de ayuda solicitado no existe.', 404, 'NOT_FOUND');
        }

        const existingScope = String(existingRow.scope);
        const existingInst = String(existingRow.institution_id);
        if (actor.role !== 'ADMINISTRADOR_GENERAL') {
          if (existingScope !== 'institucional' || existingInst !== actor.institutionId) {
            res.status(403).json({
              error: 'No tenés permisos para editar este contenido de ayuda.',
              code: 'FORBIDDEN_SCOPE',
            });
            return;
          }
        }

        const data = sanitizeHelpInput((req.body ?? {}) as Record<string, unknown>, actor);
        const nowIso = new Date().toISOString();

        const updated = runInTransaction(db, () => {
          db.prepare(
            `UPDATE help_content SET
              scope = ?, institution_id = ?, content_type = ?, module = ?,
              education_levels_json = ?, target_roles_json = ?, title = ?, summary = ?, body = ?,
              objective = ?, prerequisites = ?, steps_json = ?, expected_result = ?,
              common_errors_json = ?, keywords_json = ?, active = ?, tour_id = ?,
              updated_by_uid = ?, updated_by_name = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            data.scope,
            data.institutionId,
            data.contentType,
            data.module,
            JSON.stringify(data.educationLevels),
            JSON.stringify(data.targetRoles),
            data.title,
            data.summary,
            data.body,
            data.objective,
            data.prerequisites,
            JSON.stringify(data.steps),
            data.expectedResult,
            JSON.stringify(data.commonErrors),
            JSON.stringify(data.keywords),
            data.active ? 1 : 0,
            data.tourId,
            actor.uid,
            actor.fullName,
            nowIso,
            id
          );

          insertAuditLog(db, {
            institutionId: data.institutionId === 'GLOBAL' ? actor.institutionId || 'GLOBAL' : data.institutionId,
            actionType: 'GESTION_CONTENIDOS',
            entityType: 'ayuda',
            entityId: id,
            entityLabel: data.title,
            summary: `Actualización de contenido de ayuda (${data.scope} · ${data.active ? 'activo' : 'inactivo'}): «${data.title}».`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM help_content WHERE id = ?').get(id) as Record<string, unknown>;
          return mapHelpContentRow(row);
        });

        res.json({ item: updated });
      } catch (error) {
        if (error instanceof ApiValidationError) {
          res.status(error.statusCode).json({ error: error.message, code: error.code });
          return;
        }
        console.error('Error al actualizar help_content:', error);
        res.status(500).json({ error: 'No se pudo actualizar el contenido de ayuda.' });
      }
    }
  );

  // DELETE /api/local/help/content/:id
  router.delete(
    '/content/:id',
    requireRoles('ADMINISTRADOR_GENERAL', 'ADMINISTRADOR_INSTITUCIONAL'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const db = resolveDb(dbSource);
        const actor = req.localUser!;
        const id = String(req.params.id || '');
        const existingRow = db.prepare('SELECT * FROM help_content WHERE id = ?').get(id) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('El contenido de ayuda solicitado no existe.', 404, 'NOT_FOUND');
        }

        const existingScope = String(existingRow.scope);
        const existingInst = String(existingRow.institution_id);
        if (actor.role !== 'ADMINISTRADOR_GENERAL') {
          if (existingScope !== 'institucional' || existingInst !== actor.institutionId) {
            res.status(403).json({
              error: 'No tenés permisos para eliminar este contenido de ayuda.',
              code: 'FORBIDDEN_SCOPE',
            });
            return;
          }
        }

        const title = String(existingRow.title || id);
        runInTransaction(db, () => {
          db.prepare('DELETE FROM help_content WHERE id = ?').run(id);
          insertAuditLog(db, {
            institutionId: existingInst === 'GLOBAL' ? actor.institutionId || 'GLOBAL' : existingInst,
            actionType: 'GESTION_CONTENIDOS',
            entityType: 'ayuda',
            entityId: id,
            entityLabel: title,
            summary: `Eliminación de contenido de ayuda (${existingScope}): «${title}».`,
            actor: toActor(actor),
          });
        });

        res.json({ ok: true });
      } catch (error) {
        if (error instanceof ApiValidationError) {
          res.status(error.statusCode).json({ error: error.message, code: error.code });
          return;
        }
        console.error('Error al eliminar help_content:', error);
        res.status(500).json({ error: 'No se pudo eliminar el contenido de ayuda.' });
      }
    }
  );

  // GET /api/local/help/progress
  router.get('/progress', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const db = resolveDb(dbSource);
      const user = req.localUser!;
      const rows = db
        .prepare('SELECT * FROM tutorial_progress WHERE user_id = ? ORDER BY updated_at DESC')
        .all(user.id) as Array<Record<string, unknown>>;
      res.json({ records: rows.map(mapTutorialProgressRow) });
    } catch (error) {
      console.error('Error al consultar tutorial_progress:', error);
      res.status(500).json({ error: 'No se pudo cargar el progreso de tutoriales.' });
    }
  });

  // PUT /api/local/help/progress/:tutorialId
  router.put('/progress/:tutorialId', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const db = resolveDb(dbSource);
      const user = req.localUser!;
      const tutorialId = clampString(req.params.tutorialId, 100);
      if (!tutorialId) {
        throw new ApiValidationError('Identificador de tutorial inválido.');
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const statusRaw = String(body.status || 'in_progress') as TutorialProgressStatus;
      const status: TutorialProgressStatus = VALID_PROGRESS_STATUS.includes(statusRaw) ? statusRaw : 'in_progress';
      const totalSteps = clampInt(body.totalSteps, 0, 100, 1);
      const completedSteps = clampInt(body.completedSteps, 0, Math.max(totalSteps, 100), 0);
      const institutionId = clampString(body.institutionId, FIELD_LIMITS.id) || user.institutionId || 'GLOBAL';
      const recordId = `${user.id}_${tutorialId}`;
      const nowIso = new Date().toISOString();
      const completedAt = status === 'completed' ? nowIso : null;

      db.prepare(
        `INSERT INTO tutorial_progress (
          id, user_id, institution_id, tutorial_id, status,
          completed_steps, total_steps, completed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, tutorial_id) DO UPDATE SET
          institution_id = excluded.institution_id,
          status = excluded.status,
          completed_steps = excluded.completed_steps,
          total_steps = excluded.total_steps,
          completed_at = COALESCE(excluded.completed_at, tutorial_progress.completed_at),
          updated_at = excluded.updated_at`
      ).run(recordId, user.id, institutionId, tutorialId, status, completedSteps, totalSteps, completedAt, nowIso);

      const row = db
        .prepare('SELECT * FROM tutorial_progress WHERE user_id = ? AND tutorial_id = ?')
        .get(user.id, tutorialId) as Record<string, unknown>;

      res.json({ record: mapTutorialProgressRow(row) });
    } catch (error) {
      if (error instanceof ApiValidationError) {
        res.status(error.statusCode).json({ error: error.message, code: error.code });
        return;
      }
      console.error('Error al guardar tutorial_progress:', error);
      res.status(500).json({ error: 'No se pudo guardar el progreso del tutorial.' });
    }
  });

  return router;
}

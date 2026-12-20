import { Router, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  buildOfferingsTemplateForLevel,
  formatShiftLabel,
  getActiveInstitutionShifts,
  getDefaultPermissionsForRole,
  INITIAL_BOOTSTRAP_YEAR,
  type OfferingTemplateItem,
} from '../../src/lib/tucumanTemplates.ts';
import {
  FIELD_LIMITS,
  type ModificationType,
  type StudentExtendedInfo,
  type UserPermissions,
  type UserRole,
} from '../../src/types/school.ts';
import { createLiveDbProxy, runInTransaction, type DatabaseSource } from '../db/database.ts';
import {
  assertInstitutionAccess,
  createRequireAuthMiddleware,
  requirePermission,
  requireRoles,
  type LocalAuthenticatedRequest,
} from '../middleware/auth.ts';
import { insertAuditLog, mapAuditLogRow, type LocalAuditActionType } from '../utils/audit.ts';
import { generateEntityId, hashPassword, validatePasswordStrength } from '../utils/crypto.ts';
import {
  ApiValidationError,
  buildAcademicYearId,
  buildEnrollmentId,
  clampInt,
  clampString,
  deriveShortName,
  formatEnrollmentNumber,
  formatPermanentCode,
  mapAcademicYearRowToDTO,
  mapCourseOfferingRowToDTO,
  mapEnrollmentRowToDTO,
  mapInstitutionRowToDTO,
  mapStudentRowToDTO,
  mapUserRowToDTO,
  sanitizeAccountStatus,
  sanitizeDniStrict,
  sanitizeEducationLevel,
  sanitizeEmail,
  sanitizeEnrollmentStatus,
  sanitizeEnrollmentType,
  sanitizeExtendedInfo,
  sanitizeLogoDataUrl,
  sanitizePermissions,
  sanitizeShiftsConfig,
  sanitizeTemplateConfig,
  sanitizeUsername,
  sanitizeUserRole,
  sanitizeYearStatus,
  type LocalInstitutionDTO,
  type LocalUserDTO,
} from '../utils/schoolValidation.ts';

function toActor(user: LocalUserDTO) {
  return {
    uid: user.uid,
    fullName: user.fullName,
    email: user.email || `${user.username}@local`,
    role: user.role,
  };
}

function handleRouteError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof ApiValidationError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }

  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('UNIQUE constraint failed')) {
    if (msg.includes('students.institution_id, students.dni')) {
      res.status(409).json({
        error: 'Ya existe un alumno registrado con ese DNI en esta institución.',
        code: 'DUPLICATE_STUDENT_DNI',
      });
      return;
    }
    if (msg.includes('enrollments.student_id, enrollments.academic_year_id')) {
      res.status(409).json({
        error: 'El alumno ya posee una inscripción registrada en este ciclo lectivo.',
        code: 'DUPLICATE_ENROLLMENT',
      });
      return;
    }
    if (msg.includes('academic_years.institution_id, academic_years.year')) {
      res.status(409).json({
        error: 'Ese ciclo lectivo ya existe para esta institución.',
        code: 'DUPLICATE_ACADEMIC_YEAR',
      });
      return;
    }
    if (msg.includes('users.username')) {
      res.status(409).json({
        error: 'El nombre de usuario ya está en uso.',
        code: 'DUPLICATE_USERNAME',
      });
      return;
    }
    res.status(409).json({ error: 'Ya existe un registro duplicado con esos datos.', code: 'UNIQUE_CONFLICT' });
    return;
  }

  if (msg.includes('FOREIGN KEY constraint failed')) {
    res.status(409).json({
      error: 'No se puede completar la operación porque existen registros relacionados.',
      code: 'FOREIGN_KEY_CONFLICT',
    });
    return;
  }

  if (msg.includes('CHECK constraint failed')) {
    res.status(400).json({ error: 'Uno o más valores no cumplen las reglas de integridad.', code: 'CHECK_FAILED' });
    return;
  }

  console.error(fallbackMessage, error);
  res.status(500).json({ error: fallbackMessage, code: 'INTERNAL_ERROR' });
}

function getInstitutionOrThrow(db: DatabaseSync, institutionId: string): LocalInstitutionDTO {
  const row = db.prepare('SELECT * FROM institutions WHERE id = ?').get(institutionId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new ApiValidationError('La institución educativa solicitada no existe.', 404, 'NOT_FOUND');
  }
  return mapInstitutionRowToDTO(row);
}

function validateEnrollmentShift(params: {
  requestedShift: unknown;
  offeringShift: string;
  courseLabel: string;
  institution: LocalInstitutionDTO;
  allowInactiveIfUnchanged?: string | null;
}): string {
  const requested = clampString(params.requestedShift, FIELD_LIMITS.shift);
  if (!requested) {
    throw new ApiValidationError('Debés seleccionar un turno obligatorio antes de guardar la inscripción.');
  }

  const offeringShift = clampString(params.offeringShift, FIELD_LIMITS.shift);
  if (!offeringShift || offeringShift.toLowerCase() !== requested.toLowerCase()) {
    throw new ApiValidationError(
      `El turno seleccionado («${requested}») no coincide con la oferta educativa configurada para ${params.courseLabel} (${formatShiftLabel(offeringShift)}).`
    );
  }

  const activeShifts = getActiveInstitutionShifts(params.institution);
  const isEnabled = activeShifts.some((s) => s.name.trim().toLowerCase() === requested.toLowerCase());
  const unchangedLegacy =
    Boolean(params.allowInactiveIfUnchanged) &&
    params.allowInactiveIfUnchanged!.trim().toLowerCase() === requested.toLowerCase();

  if (!isEnabled && !unchangedLegacy) {
    throw new ApiValidationError(
      `El turno «${requested}» no está habilitado actualmente en la configuración institucional.`
    );
  }

  const canonical = activeShifts.find((s) => s.name.trim().toLowerCase() === requested.toLowerCase());
  return canonical ? canonical.name : requested;
}

export function createSchoolRouter(dbSource: DatabaseSource): Router {
  const router = Router();
  const db = createLiveDbProxy(dbSource);
  const requireAuth = createRequireAuthMiddleware(dbSource);

  // All school endpoints require valid local authentication
  router.use(requireAuth);

  // ==========================================================================
  // 1. INSTITUTIONS
  // ==========================================================================

  router.get('/institutions', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      if (user.role === 'ADMINISTRADOR_GENERAL') {
        const rows = db.prepare('SELECT * FROM institutions ORDER BY official_name COLLATE NOCASE ASC').all() as Array<
          Record<string, unknown>
        >;
        res.json({ institutions: rows.map(mapInstitutionRowToDTO) });
        return;
      }

      if (!user.institutionId) {
        res.json({ institutions: [] });
        return;
      }

      const row = db.prepare('SELECT * FROM institutions WHERE id = ?').get(user.institutionId) as
        | Record<string, unknown>
        | undefined;
      res.json({ institutions: row ? [mapInstitutionRowToDTO(row)] : [] });
    } catch (error) {
      handleRouteError(res, error, 'No se pudieron obtener las instituciones educativas.');
    }
  });

  router.get('/institutions/:institutionId', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const institutionId = String(req.params.institutionId || '');
      if (!assertInstitutionAccess(user, institutionId, res)) return;
      const institution = getInstitutionOrThrow(db, institutionId);
      res.json({ institution });
    } catch (error) {
      handleRouteError(res, error, 'No se pudo obtener la institución educativa.');
    }
  });

  router.post(
    '/institutions',
    requirePermission('canManageInstitutions'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        if (actor.role !== 'ADMINISTRADOR_GENERAL') {
          res.status(403).json({
            error: 'Solo un Administrador General puede dar de alta nuevas instituciones.',
            code: 'FORBIDDEN_ROLE',
          });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const officialName = clampString(body.officialName, FIELD_LIMITS.schoolName);
        if (officialName.length < 2) {
          throw new ApiValidationError('El nombre oficial de la institución es obligatorio.');
        }

        const educationLevel = sanitizeEducationLevel(body.educationLevel);
        const shortName = clampString(body.shortName, FIELD_LIMITS.shortName) || deriveShortName(officialName);
        const modality = clampString(body.modality, FIELD_LIMITS.modality) || 'Educación Común';
        const province = clampString(body.province, FIELD_LIMITS.province) || 'Tucumán';
        const department = clampString(body.department, FIELD_LIMITS.department);
        const locality = clampString(body.locality, FIELD_LIMITS.locality);
        const address = clampString(body.address, FIELD_LIMITS.schoolAddress);
        const cue = clampString(body.cue, FIELD_LIMITS.cue);
        const phone = clampString(body.phone, FIELD_LIMITS.phone);
        const email = sanitizeEmail(body.email);
        const directorName = clampString(body.directorName, FIELD_LIMITS.directorName);
        const viceDirectorName = clampString(body.viceDirectorName, FIELD_LIMITS.directorName);
        const logoDataUrl = sanitizeLogoDataUrl(body.logoDataUrl);
        const currentYear = clampInt(
          body.currentYear,
          FIELD_LIMITS.yearMin,
          FIELD_LIMITS.yearMax,
          INITIAL_BOOTSTRAP_YEAR
        );
        const extraNotes = clampString(body.extraNotes, FIELD_LIMITS.notes);
        const templateConfig = sanitizeTemplateConfig(
          body.templateConfig as Record<string, unknown> | undefined,
          educationLevel
        );
        const shiftsConfig = sanitizeShiftsConfig(body.shiftsConfig as Array<{ id: string; name: string; active: boolean }> | undefined);
        const orientedTrack = clampString(body.orientedTrack, FIELD_LIMITS.orientation) || 'Ciencias Sociales y Humanidades';

        const instId = generateEntityId('inst');
        const yearId = buildAcademicYearId(instId, currentYear);
        const nowIso = new Date().toISOString();

        const rawOfferings = Array.isArray(body.initialOfferings)
          ? (body.initialOfferings as OfferingTemplateItem[])
          : null;
        const offeringsToSeed =
          rawOfferings && rawOfferings.length > 0
            ? rawOfferings
            : buildOfferingsTemplateForLevel(educationLevel, orientedTrack);

        const result = runInTransaction(db, () => {
          db.prepare(
            `INSERT INTO institutions (
              id, official_name, short_name, education_level, modality,
              province, department, locality, address, cue, phone, email,
              director_name, vice_director_name, logo_data_url,
              current_year, next_student_number, next_enrollment_seq,
              extra_notes, active, template_config_json, shifts_config_json,
              created_by_uid, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 1, ?, ?, ?, ?, ?)`
          ).run(
            instId,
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
            JSON.stringify(templateConfig),
            JSON.stringify(shiftsConfig),
            actor.uid,
            nowIso,
            nowIso
          );

          db.prepare(
            `INSERT INTO academic_years (
              id, institution_id, owner_id, year, label, status, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'abierto', ?, ?, ?)`
          ).run(
            yearId,
            instId,
            actor.uid,
            currentYear,
            `Ciclo Lectivo ${currentYear}`,
            `Ciclo lectivo inicial configurado para ${educationLevel}.`,
            nowIso,
            nowIso
          );

          const insertOfferingStmt = db.prepare(
            `INSERT INTO course_offerings (
              id, institution_id, owner_id, academic_year_id, year,
              course_order, course_name, division, cycle, orientation,
              shift, capacity, active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          );

          for (const item of offeringsToSeed) {
            const offeringId = generateEntityId(`off_${currentYear}_${item.courseOrder}`);
            insertOfferingStmt.run(
              offeringId,
              instId,
              actor.uid,
              yearId,
              currentYear,
              clampInt(item.courseOrder, 1, 20, 1),
              clampString(item.courseName, FIELD_LIMITS.courseName) || 'Curso 1',
              clampString(item.division, FIELD_LIMITS.division) || 'A',
              clampString(item.cycle, FIELD_LIMITS.cycle) || educationLevel,
              clampString(item.orientation, FIELD_LIMITS.orientation) || modality || 'General',
              clampString(item.shift, FIELD_LIMITS.shift) || 'Mañana',
              clampInt(item.capacity, 1, 300, 30),
              nowIso,
              nowIso
            );
          }

          if (body.updateAdminProfile && typeof body.updateAdminProfile === 'object') {
            const prof = body.updateAdminProfile as Record<string, unknown>;
            const nextFullName = clampString(prof.fullName, FIELD_LIMITS.name) || actor.fullName;
            const nextJobTitle = clampString(prof.jobTitle, FIELD_LIMITS.jobTitle) || actor.jobTitle;
            db.prepare(
              `UPDATE users SET full_name = ?, job_title = ?, institution_id = ?, updated_at = ? WHERE id = ?`
            ).run(nextFullName, nextJobTitle, instId, nowIso, actor.id);
          }

          insertAuditLog(db, {
            institutionId: instId,
            actionType: 'GESTION_INSTITUCION',
            entityType: 'institucion',
            entityId: instId,
            entityLabel: officialName,
            summary: `Alta de institución (${educationLevel}, CUE: ${cue || 'sin especificar'}) y ciclo lectivo ${currentYear}.`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          return {
            institution: getInstitutionOrThrow(db, instId),
            initialAcademicYearId: yearId,
            seededOfferingsCount: offeringsToSeed.length,
          };
        });

        res.status(201).json(result);
      } catch (error) {
        handleRouteError(res, error, 'No se pudo crear la institución educativa.');
      }
    }
  );

  router.put(
    '/institutions/:institutionId',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const institutionId = String(req.params.institutionId || '');
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const existing = getInstitutionOrThrow(db, institutionId);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const officialName = clampString(body.officialName ?? existing.officialName, FIELD_LIMITS.schoolName);
        if (officialName.length < 2) {
          throw new ApiValidationError('El nombre oficial de la institución es obligatorio.');
        }

        const educationLevel =
          body.educationLevel !== undefined ? sanitizeEducationLevel(body.educationLevel) : existing.educationLevel;
        const shortName =
          clampString(body.shortName ?? existing.shortName, FIELD_LIMITS.shortName) || deriveShortName(officialName);
        const modality = clampString(body.modality ?? existing.modality, FIELD_LIMITS.modality) || 'Educación Común';
        const province = clampString(body.province ?? existing.province, FIELD_LIMITS.province) || 'Tucumán';
        const department = clampString(body.department ?? existing.department, FIELD_LIMITS.department);
        const locality = clampString(body.locality ?? existing.locality, FIELD_LIMITS.locality);
        const address = clampString(body.address ?? existing.address, FIELD_LIMITS.schoolAddress);
        const cue = clampString(body.cue ?? existing.cue, FIELD_LIMITS.cue);
        const phone = clampString(body.phone ?? existing.phone, FIELD_LIMITS.phone);
        const email = body.email !== undefined ? sanitizeEmail(body.email) : existing.email;
        const directorName = clampString(body.directorName ?? existing.directorName, FIELD_LIMITS.directorName);
        const viceDirectorName = clampString(
          body.viceDirectorName ?? existing.viceDirectorName,
          FIELD_LIMITS.directorName
        );
        const logoDataUrl =
          body.logoDataUrl !== undefined ? sanitizeLogoDataUrl(body.logoDataUrl) : existing.logoDataUrl;
        const currentYear = clampInt(
          body.currentYear ?? existing.currentYear,
          FIELD_LIMITS.yearMin,
          FIELD_LIMITS.yearMax,
          existing.currentYear
        );
        const extraNotes = clampString(body.extraNotes ?? existing.extraNotes, FIELD_LIMITS.notes);
        const templateConfig =
          body.templateConfig !== undefined
            ? sanitizeTemplateConfig(body.templateConfig as Record<string, unknown>, educationLevel)
            : existing.templateConfig;
        const shiftsConfig =
          Array.isArray(body.shiftsConfig) && body.shiftsConfig.length > 0
            ? sanitizeShiftsConfig(body.shiftsConfig as Array<{ id: string; name: string; active: boolean }>)
            : existing.shiftsConfig;
        const active =
          actor.role === 'ADMINISTRADOR_GENERAL' && typeof body.active === 'boolean' ? body.active : existing.active;

        const nowIso = new Date().toISOString();

        const updated = runInTransaction(db, () => {
          db.prepare(
            `UPDATE institutions SET
              official_name = ?, short_name = ?, education_level = ?, modality = ?,
              province = ?, department = ?, locality = ?, address = ?, cue = ?,
              phone = ?, email = ?, director_name = ?, vice_director_name = ?,
              logo_data_url = ?, current_year = ?, extra_notes = ?, active = ?,
              template_config_json = ?, shifts_config_json = ?, updated_at = ?
             WHERE id = ?`
          ).run(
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
            active ? 1 : 0,
            JSON.stringify(templateConfig),
            JSON.stringify(shiftsConfig),
            nowIso,
            institutionId
          );

          insertAuditLog(db, {
            institutionId,
            actionType: 'GESTION_INSTITUCION',
            entityType: 'institucion',
            entityId: institutionId,
            entityLabel: officialName,
            summary: `Actualización de datos institucionales, turnos y plantilla (${educationLevel}).`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          return getInstitutionOrThrow(db, institutionId);
        });

        res.json({ institution: updated });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo actualizar la institución.');
      }
    }
  );

  router.get('/institutions/:institutionId/workspace', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const institutionId = String(req.params.institutionId || '');
      if (!assertInstitutionAccess(user, institutionId, res)) return;
      getInstitutionOrThrow(db, institutionId);

      const academicYears = (
        db
          .prepare('SELECT * FROM academic_years WHERE institution_id = ? ORDER BY year ASC')
          .all(institutionId) as Array<Record<string, unknown>>
      ).map(mapAcademicYearRowToDTO);

      const offerings = (
        db
          .prepare(
            `SELECT * FROM course_offerings
             WHERE institution_id = ?
             ORDER BY year ASC, course_order ASC, division COLLATE NOCASE ASC`
          )
          .all(institutionId) as Array<Record<string, unknown>>
      ).map(mapCourseOfferingRowToDTO);

      const students = (
        db
          .prepare(
            `SELECT * FROM students
             WHERE institution_id = ?
             ORDER BY last_name COLLATE NOCASE ASC, first_name COLLATE NOCASE ASC`
          )
          .all(institutionId) as Array<Record<string, unknown>>
      ).map(mapStudentRowToDTO);

      const enrollments = (
        db
          .prepare(
            `SELECT * FROM enrollments
             WHERE institution_id = ?
             ORDER BY year DESC, course_order ASC, division COLLATE NOCASE ASC`
          )
          .all(institutionId) as Array<Record<string, unknown>>
      ).map(mapEnrollmentRowToDTO);

      const canViewAudit = user.role === 'ADMINISTRADOR_GENERAL' || user.permissions.canViewAudit;
      const auditLogs = canViewAudit
        ? (
            db
              .prepare(
                `SELECT * FROM audit_logs
                 WHERE institution_id = ?
                 ORDER BY created_at DESC
                 LIMIT 500`
              )
              .all(institutionId) as Array<Record<string, unknown>>
          ).map(mapAuditLogRow)
        : [];

      res.json({
        academicYears,
        offerings,
        students,
        enrollments,
        auditLogs,
      });
    } catch (error) {
      handleRouteError(res, error, 'No se pudieron cargar los datos de la institución.');
    }
  });

  // ==========================================================================
  // 2. ACADEMIC YEARS
  // ==========================================================================

  router.get('/institutions/:institutionId/academic-years', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const institutionId = String(req.params.institutionId || '');
      if (!assertInstitutionAccess(user, institutionId, res)) return;

      const rows = db
        .prepare('SELECT * FROM academic_years WHERE institution_id = ? ORDER BY year ASC')
        .all(institutionId) as Array<Record<string, unknown>>;
      res.json({ academicYears: rows.map(mapAcademicYearRowToDTO) });
    } catch (error) {
      handleRouteError(res, error, 'No se pudieron consultar los ciclos lectivos.');
    }
  });

  router.post(
    '/institutions/:institutionId/academic-years',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const institutionId = String(req.params.institutionId || '');
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const institution = getInstitutionOrThrow(db, institutionId);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const year = clampInt(body.year, FIELD_LIMITS.yearMin, FIELD_LIMITS.yearMax, INITIAL_BOOTSTRAP_YEAR);
        const status = sanitizeYearStatus(body.status, 'abierto');
        const label = clampString(body.label, FIELD_LIMITS.yearLabel) || `Ciclo Lectivo ${year}`;
        const notes = clampString(body.notes, FIELD_LIMITS.notes);
        const copyFromYearId = clampString(body.copyFromYearId, FIELD_LIMITS.id);
        const useLevelTemplate = Boolean(body.useLevelTemplate);
        const templateOrientation =
          clampString(body.templateOrientation, FIELD_LIMITS.orientation) || 'Ciencias Sociales y Humanidades';

        const yearId = buildAcademicYearId(institutionId, year);
        const nowIso = new Date().toISOString();

        const created = runInTransaction(db, () => {
          db.prepare(
            `INSERT INTO academic_years (
              id, institution_id, owner_id, year, label, status, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(yearId, institutionId, actor.uid, year, label, status, notes, nowIso, nowIso);

          let offeringsToSeed: OfferingTemplateItem[] = [];
          if (copyFromYearId) {
            const sourceRows = db
              .prepare(
                `SELECT * FROM course_offerings
                 WHERE institution_id = ? AND academic_year_id = ?
                 ORDER BY course_order ASC, division ASC`
              )
              .all(institutionId, copyFromYearId) as Array<Record<string, unknown>>;
            offeringsToSeed = sourceRows.map((r) => ({
              courseOrder: Number(r.course_order),
              courseName: String(r.course_name),
              division: String(r.division),
              cycle: String(r.cycle),
              orientation: String(r.orientation),
              shift: String(r.shift),
              capacity: Number(r.capacity),
            }));
          } else if (useLevelTemplate) {
            offeringsToSeed = buildOfferingsTemplateForLevel(institution.educationLevel, templateOrientation);
          }

          const insertOfferingStmt = db.prepare(
            `INSERT INTO course_offerings (
              id, institution_id, owner_id, academic_year_id, year,
              course_order, course_name, division, cycle, orientation,
              shift, capacity, active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          );

          for (const item of offeringsToSeed) {
            const offeringId = generateEntityId(`off_${year}_${item.courseOrder}`);
            insertOfferingStmt.run(
              offeringId,
              institutionId,
              actor.uid,
              yearId,
              year,
              clampInt(item.courseOrder, 1, 20, 1),
              clampString(item.courseName, FIELD_LIMITS.courseName) || 'Curso 1',
              clampString(item.division, FIELD_LIMITS.division) || 'A',
              clampString(item.cycle, FIELD_LIMITS.cycle) || institution.educationLevel,
              clampString(item.orientation, FIELD_LIMITS.orientation) || 'General',
              clampString(item.shift, FIELD_LIMITS.shift) || 'Mañana',
              clampInt(item.capacity, 1, 300, 30),
              nowIso,
              nowIso
            );
          }

          insertAuditLog(db, {
            institutionId,
            actionType: 'CONFIGURACION',
            entityType: 'ciclo_lectivo',
            entityId: yearId,
            entityLabel: label,
            summary: `Creación del ciclo lectivo ${year} con ${offeringsToSeed.length} cursos/divisiones iniciales.`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM academic_years WHERE id = ?').get(yearId) as Record<string, unknown>;
          return {
            academicYear: mapAcademicYearRowToDTO(row),
            seededOfferingsCount: offeringsToSeed.length,
          };
        });

        res.status(201).json(created);
      } catch (error) {
        handleRouteError(res, error, 'No se pudo crear el ciclo lectivo.');
      }
    }
  );

  router.put(
    '/academic-years/:yearId',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const yearId = String(req.params.yearId || '');
        const existingRow = db.prepare('SELECT * FROM academic_years WHERE id = ?').get(yearId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('El ciclo lectivo solicitado no existe.', 404, 'NOT_FOUND');
        }

        const institutionId = String(existingRow.institution_id);
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const body = (req.body ?? {}) as Record<string, unknown>;
        const label = clampString(body.label ?? existingRow.label, FIELD_LIMITS.yearLabel) || 'Ciclo Lectivo';
        const status = sanitizeYearStatus(body.status, String(existingRow.status) as 'planificacion' | 'abierto' | 'cerrado');
        const notes = clampString(body.notes ?? existingRow.notes, FIELD_LIMITS.notes);
        const nowIso = new Date().toISOString();

        const updated = runInTransaction(db, () => {
          db.prepare('UPDATE academic_years SET label = ?, status = ?, notes = ?, updated_at = ? WHERE id = ?').run(
            label,
            status,
            notes,
            nowIso,
            yearId
          );

          insertAuditLog(db, {
            institutionId,
            actionType: 'CONFIGURACION',
            entityType: 'ciclo_lectivo',
            entityId: yearId,
            entityLabel: label,
            summary: `Actualización del ciclo lectivo (${status}).`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM academic_years WHERE id = ?').get(yearId) as Record<string, unknown>;
          return mapAcademicYearRowToDTO(row);
        });

        res.json({ academicYear: updated });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo actualizar el ciclo lectivo.');
      }
    }
  );

  // ==========================================================================
  // 3. COURSE OFFERINGS
  // ==========================================================================

  router.get('/institutions/:institutionId/offerings', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const institutionId = String(req.params.institutionId || '');
      if (!assertInstitutionAccess(user, institutionId, res)) return;

      const academicYearId = clampString(req.query.academicYearId, FIELD_LIMITS.id);
      const yearFilter = req.query.year !== undefined ? Number(req.query.year) : null;

      let rows: Array<Record<string, unknown>>;
      if (academicYearId) {
        rows = db
          .prepare(
            `SELECT * FROM course_offerings
             WHERE institution_id = ? AND academic_year_id = ?
             ORDER BY course_order ASC, division COLLATE NOCASE ASC`
          )
          .all(institutionId, academicYearId) as Array<Record<string, unknown>>;
      } else if (yearFilter && Number.isFinite(yearFilter)) {
        rows = db
          .prepare(
            `SELECT * FROM course_offerings
             WHERE institution_id = ? AND year = ?
             ORDER BY course_order ASC, division COLLATE NOCASE ASC`
          )
          .all(institutionId, yearFilter) as Array<Record<string, unknown>>;
      } else {
        rows = db
          .prepare(
            `SELECT * FROM course_offerings
             WHERE institution_id = ?
             ORDER BY year ASC, course_order ASC, division COLLATE NOCASE ASC`
          )
          .all(institutionId) as Array<Record<string, unknown>>;
      }

      res.json({ offerings: rows.map(mapCourseOfferingRowToDTO) });
    } catch (error) {
      handleRouteError(res, error, 'No se pudo consultar la oferta educativa.');
    }
  });

  router.post(
    '/institutions/:institutionId/offerings',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const institutionId = String(req.params.institutionId || '');
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const institution = getInstitutionOrThrow(db, institutionId);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const academicYearId = clampString(body.academicYearDocId ?? body.academicYearId, FIELD_LIMITS.id);
        const yearRow = db
          .prepare('SELECT * FROM academic_years WHERE id = ? AND institution_id = ?')
          .get(academicYearId, institutionId) as Record<string, unknown> | undefined;
        if (!yearRow) {
          throw new ApiValidationError('El ciclo lectivo especificado no pertenece a esta institución.', 404, 'NOT_FOUND');
        }

        const year = Number(yearRow.year);
        const courseOrder = clampInt(body.courseOrder, 1, 20, 1);
        const courseName = clampString(body.courseName, FIELD_LIMITS.courseName);
        if (!courseName) {
          throw new ApiValidationError('El nombre del curso, grado, sala o carrera es obligatorio.');
        }
        const division = clampString(body.division, FIELD_LIMITS.division) || 'A';
        const cycle = clampString(body.cycle, FIELD_LIMITS.cycle) || 'General';
        const orientation = clampString(body.orientation, FIELD_LIMITS.orientation) || 'General';
        const shift = clampString(body.shift, FIELD_LIMITS.shift);
        if (!shift) {
          throw new ApiValidationError('Debés indicar un turno obligatorio e independiente para la oferta educativa.');
        }

        const activeShifts = getActiveInstitutionShifts(institution);
        const matchedShift = activeShifts.find((s) => s.name.trim().toLowerCase() === shift.toLowerCase());
        if (!matchedShift) {
          throw new ApiValidationError(`El turno «${shift}» no está activo en la configuración institucional.`);
        }

        const capacity = clampInt(body.capacity, 1, 300, 30);
        const offeringId = generateEntityId(`off_${year}`);
        const nowIso = new Date().toISOString();

        const created = runInTransaction(db, () => {
          db.prepare(
            `INSERT INTO course_offerings (
              id, institution_id, owner_id, academic_year_id, year,
              course_order, course_name, division, cycle, orientation,
              shift, capacity, active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          ).run(
            offeringId,
            institutionId,
            actor.uid,
            academicYearId,
            year,
            courseOrder,
            courseName,
            division,
            cycle,
            orientation,
            matchedShift.name,
            capacity,
            nowIso,
            nowIso
          );

          insertAuditLog(db, {
            institutionId,
            actionType: 'CONFIGURACION',
            entityType: 'oferta_educativa',
            entityId: offeringId,
            entityLabel: `${courseName} "${division}" (${year})`,
            summary: `Alta de oferta educativa ${courseName} "${division}" · ${cycle} · Turno ${matchedShift.name}.`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM course_offerings WHERE id = ?').get(offeringId) as Record<
            string,
            unknown
          >;
          return mapCourseOfferingRowToDTO(row);
        });

        res.status(201).json({ offering: created });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo crear la oferta educativa.');
      }
    }
  );

  router.put(
    '/offerings/:offeringId',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const offeringId = String(req.params.offeringId || '');
        const existingRow = db.prepare('SELECT * FROM course_offerings WHERE id = ?').get(offeringId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('La oferta educativa solicitada no existe.', 404, 'NOT_FOUND');
        }

        const institutionId = String(existingRow.institution_id);
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const body = (req.body ?? {}) as Record<string, unknown>;
        const courseOrder = clampInt(body.courseOrder ?? existingRow.course_order, 1, 20, Number(existingRow.course_order));
        const courseName = clampString(body.courseName ?? existingRow.course_name, FIELD_LIMITS.courseName);
        if (!courseName) {
          throw new ApiValidationError('El nombre del curso es obligatorio.');
        }
        const division = clampString(body.division ?? existingRow.division, FIELD_LIMITS.division) || 'A';
        const cycle = clampString(body.cycle ?? existingRow.cycle, FIELD_LIMITS.cycle) || 'General';
        const orientation = clampString(body.orientation ?? existingRow.orientation, FIELD_LIMITS.orientation) || 'General';
        const shift = clampString(body.shift ?? existingRow.shift, FIELD_LIMITS.shift);
        if (!shift) {
          throw new ApiValidationError('Debés indicar un turno válido para la oferta educativa.');
        }
        const capacity = clampInt(body.capacity ?? existingRow.capacity, 1, 300, Number(existingRow.capacity));
        const active = typeof body.active === 'boolean' ? body.active : Number(existingRow.active) === 1;
        const nowIso = new Date().toISOString();

        const updated = runInTransaction(db, () => {
          db.prepare(
            `UPDATE course_offerings SET
              course_order = ?, course_name = ?, division = ?, cycle = ?,
              orientation = ?, shift = ?, capacity = ?, active = ?, updated_at = ?
             WHERE id = ?`
          ).run(courseOrder, courseName, division, cycle, orientation, shift, capacity, active ? 1 : 0, nowIso, offeringId);

          insertAuditLog(db, {
            institutionId,
            actionType: 'CONFIGURACION',
            entityType: 'oferta_educativa',
            entityId: offeringId,
            entityLabel: `${courseName} "${division}"`,
            summary: `Modificación de oferta educativa (Turno ${shift}, cupo ${capacity}, ${active ? 'activa' : 'inactiva'}).`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM course_offerings WHERE id = ?').get(offeringId) as Record<
            string,
            unknown
          >;
          return mapCourseOfferingRowToDTO(row);
        });

        res.json({ offering: updated });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo actualizar la oferta educativa.');
      }
    }
  );

  router.delete(
    '/offerings/:offeringId',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const offeringId = String(req.params.offeringId || '');
        const existingRow = db.prepare('SELECT * FROM course_offerings WHERE id = ?').get(offeringId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('La oferta educativa solicitada no existe.', 404, 'NOT_FOUND');
        }

        const institutionId = String(existingRow.institution_id);
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const linked = db
          .prepare('SELECT COUNT(*) AS count FROM enrollments WHERE offering_id = ?')
          .get(offeringId) as { count: number };
        if (Number(linked?.count ?? 0) > 0) {
          res.status(409).json({
            error: 'No se puede eliminar la oferta educativa porque ya tiene inscripciones asociadas.',
            code: 'OFFERING_HAS_ENROLLMENTS',
          });
          return;
        }

        const label = `${String(existingRow.course_name)} "${String(existingRow.division)}"`;
        runInTransaction(db, () => {
          db.prepare('DELETE FROM course_offerings WHERE id = ?').run(offeringId);
          insertAuditLog(db, {
            institutionId,
            actionType: 'CONFIGURACION',
            entityType: 'oferta_educativa',
            entityId: offeringId,
            entityLabel: label,
            summary: `Eliminación de oferta educativa sin alumnos asociados (${label}).`,
            actor: toActor(actor),
          });
        });

        res.json({ ok: true });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo eliminar la oferta educativa.');
      }
    }
  );

  router.post(
    '/institutions/:institutionId/offerings/copy',
    requirePermission('canConfigureAcademic'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const institutionId = String(req.params.institutionId || '');
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const body = (req.body ?? {}) as Record<string, unknown>;
        const sourceYearId = clampString(body.sourceYearId, FIELD_LIMITS.id);
        const targetYearId = clampString(body.targetYearId, FIELD_LIMITS.id);

        const targetYearRow = db
          .prepare('SELECT * FROM academic_years WHERE id = ? AND institution_id = ?')
          .get(targetYearId, institutionId) as Record<string, unknown> | undefined;
        if (!targetYearRow) {
          throw new ApiValidationError('El ciclo lectivo destino no existe en esta institución.', 404, 'NOT_FOUND');
        }

        const sourceRows = db
          .prepare('SELECT * FROM course_offerings WHERE institution_id = ? AND academic_year_id = ?')
          .all(institutionId, sourceYearId) as Array<Record<string, unknown>>;

        const existingTargetRows = db
          .prepare('SELECT * FROM course_offerings WHERE institution_id = ? AND academic_year_id = ?')
          .all(institutionId, targetYearId) as Array<Record<string, unknown>>;

        const existingKeys = new Set(
          existingTargetRows.map(
            (o) =>
              `${Number(o.course_order)}|${String(o.course_name)}|${String(o.division).toUpperCase()}|${String(o.shift)}`
          )
        );

        const toCreate = sourceRows.filter(
          (o) =>
            !existingKeys.has(
              `${Number(o.course_order)}|${String(o.course_name)}|${String(o.division).toUpperCase()}|${String(o.shift)}`
            )
        );

        const targetYear = Number(targetYearRow.year);
        const nowIso = new Date().toISOString();

        const copiedCount = runInTransaction(db, () => {
          const stmt = db.prepare(
            `INSERT INTO course_offerings (
              id, institution_id, owner_id, academic_year_id, year,
              course_order, course_name, division, cycle, orientation,
              shift, capacity, active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          );

          for (const item of toCreate) {
            const offeringId = generateEntityId(`off_${targetYear}_${Number(item.course_order)}`);
            stmt.run(
              offeringId,
              institutionId,
              actor.uid,
              targetYearId,
              targetYear,
              Number(item.course_order),
              String(item.course_name),
              String(item.division),
              String(item.cycle),
              String(item.orientation),
              String(item.shift),
              Number(item.capacity),
              nowIso,
              nowIso
            );
          }

          if (toCreate.length > 0) {
            insertAuditLog(db, {
              institutionId,
              actionType: 'CONFIGURACION',
              entityType: 'oferta_educativa',
              entityId: targetYearId,
              entityLabel: `Ciclo Lectivo ${targetYear}`,
              summary: `Se copiaron ${toCreate.length} cursos/divisiones al ciclo lectivo ${targetYear}.`,
              actor: toActor(actor),
              createdAt: nowIso,
            });
          }

          return toCreate.length;
        });

        res.json({ copiedCount });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo copiar la oferta educativa.');
      }
    }
  );

  // ==========================================================================
  // 4. STUDENTS (Permanent Dossier)
  // ==========================================================================

  router.get('/institutions/:institutionId/students', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const institutionId = String(req.params.institutionId || '');
      if (!assertInstitutionAccess(user, institutionId, res)) return;

      const q = clampString(req.query.q, 80);
      let rows: Array<Record<string, unknown>>;
      if (q) {
        const pattern = `%${q}%`;
        rows = db
          .prepare(
            `SELECT * FROM students
             WHERE institution_id = ?
               AND (dni LIKE ? OR last_name LIKE ? OR first_name LIKE ? OR permanent_code LIKE ?)
             ORDER BY last_name COLLATE NOCASE ASC, first_name COLLATE NOCASE ASC`
          )
          .all(institutionId, pattern, pattern, pattern, pattern) as Array<Record<string, unknown>>;
      } else {
        rows = db
          .prepare(
            `SELECT * FROM students
             WHERE institution_id = ?
             ORDER BY last_name COLLATE NOCASE ASC, first_name COLLATE NOCASE ASC`
          )
          .all(institutionId) as Array<Record<string, unknown>>;
      }

      res.json({ students: rows.map(mapStudentRowToDTO) });
    } catch (error) {
      handleRouteError(res, error, 'No se pudieron consultar los legajos de alumnos.');
    }
  });

  router.get('/students/:studentId', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const studentId = String(req.params.studentId || '');
      const row = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        throw new ApiValidationError('El alumno solicitado no existe.', 404, 'NOT_FOUND');
      }

      const institutionId = String(row.institution_id);
      if (!assertInstitutionAccess(user, institutionId, res)) return;

      const enrollmentRows = db
        .prepare('SELECT * FROM enrollments WHERE student_id = ? ORDER BY year DESC, created_at DESC')
        .all(studentId) as Array<Record<string, unknown>>;

      res.json({
        student: mapStudentRowToDTO(row),
        enrollments: enrollmentRows.map(mapEnrollmentRowToDTO),
      });
    } catch (error) {
      handleRouteError(res, error, 'No se pudo obtener el legajo del alumno.');
    }
  });

  router.post(
    '/institutions/:institutionId/students',
    requirePermission('canCreateEnrollments'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const institutionId = String(req.params.institutionId || '');
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        getInstitutionOrThrow(db, institutionId);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const dni = sanitizeDniStrict(body.dni);
        const lastName = clampString(body.lastName, FIELD_LIMITS.name);
        const firstName = clampString(body.firstName, FIELD_LIMITS.name);
        if (!lastName || !firstName) {
          throw new ApiValidationError('El apellido y nombre del alumno son obligatorios.');
        }

        const extendedInfo = sanitizeExtendedInfo(body.extendedInfo as Partial<StudentExtendedInfo> | undefined);
        const nowIso = new Date().toISOString();
        const studentId = generateEntityId('stu');

        const created = runInTransaction(db, () => {
          const instRow = db
            .prepare('SELECT next_student_number FROM institutions WHERE id = ?')
            .get(institutionId) as { next_student_number: number };
          const nextNum = Math.max(1, Number(instRow?.next_student_number ?? 1));
          const permanentCode = formatPermanentCode(nextNum);

          db.prepare('UPDATE institutions SET next_student_number = ?, updated_at = ? WHERE id = ?').run(
            nextNum + 1,
            nowIso,
            institutionId
          );

          db.prepare(
            `INSERT INTO students (
              id, institution_id, owner_id, permanent_code, dni, last_name, first_name,
              birth_date, gender, nationality, address, locality, phone, email,
              guardian_name, guardian_relation, guardian_dni, guardian_phone, guardian_alt_phone,
              health_insurance, medical_notes, origin_school, extended_info_json,
              created_by_uid, created_by_name, updated_by_uid, updated_by_name,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            studentId,
            institutionId,
            actor.uid,
            permanentCode,
            dni,
            lastName,
            firstName,
            clampString(body.birthDate, FIELD_LIMITS.date),
            clampString(body.gender, FIELD_LIMITS.gender),
            clampString(body.nationality, FIELD_LIMITS.nationality) || 'Argentina',
            clampString(body.address, FIELD_LIMITS.address),
            clampString(body.locality, FIELD_LIMITS.locality),
            clampString(body.phone, FIELD_LIMITS.phone),
            sanitizeEmail(body.email),
            clampString(body.guardianName, FIELD_LIMITS.guardianName),
            clampString(body.guardianRelation, FIELD_LIMITS.guardianRelation),
            clampString(body.guardianDni, FIELD_LIMITS.dni),
            clampString(body.guardianPhone, FIELD_LIMITS.phone),
            clampString(body.guardianAltPhone, FIELD_LIMITS.phone),
            clampString(body.healthInsurance, FIELD_LIMITS.healthInsurance),
            clampString(body.medicalNotes, FIELD_LIMITS.medicalNotes),
            clampString(body.originSchool, FIELD_LIMITS.originSchool),
            JSON.stringify(extendedInfo),
            actor.uid,
            actor.fullName,
            actor.uid,
            actor.fullName,
            nowIso,
            nowIso
          );

          insertAuditLog(db, {
            institutionId,
            actionType: 'CREACION_INSCRIPCION',
            entityType: 'alumno',
            entityId: studentId,
            entityLabel: `${lastName}, ${firstName} (DNI ${dni})`,
            summary: `Alta de legajo permanente ${permanentCode}.`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId) as Record<string, unknown>;
          return mapStudentRowToDTO(row);
        });

        res.status(201).json({ student: created });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo registrar el legajo del alumno.');
      }
    }
  );

  router.put(
    '/students/:studentId',
    requirePermission('canEditEnrollments'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const studentId = String(req.params.studentId || '');
        const existingRow = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('El alumno solicitado no existe.', 404, 'NOT_FOUND');
        }

        const institutionId = String(existingRow.institution_id);
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const existing = mapStudentRowToDTO(existingRow);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const dni = body.dni !== undefined ? sanitizeDniStrict(body.dni) : existing.dni;
        const lastName = clampString(body.lastName ?? existing.lastName, FIELD_LIMITS.name);
        const firstName = clampString(body.firstName ?? existing.firstName, FIELD_LIMITS.name);
        if (!lastName || !firstName) {
          throw new ApiValidationError('El apellido y nombre del alumno son obligatorios.');
        }

        const extendedInfo =
          body.extendedInfo !== undefined
            ? sanitizeExtendedInfo(body.extendedInfo as Partial<StudentExtendedInfo>)
            : existing.extendedInfo;
        const nowIso = new Date().toISOString();

        const updated = runInTransaction(db, () => {
          db.prepare(
            `UPDATE students SET
              dni = ?, last_name = ?, first_name = ?, birth_date = ?, gender = ?,
              nationality = ?, address = ?, locality = ?, phone = ?, email = ?,
              guardian_name = ?, guardian_relation = ?, guardian_dni = ?,
              guardian_phone = ?, guardian_alt_phone = ?, health_insurance = ?,
              medical_notes = ?, origin_school = ?, extended_info_json = ?,
              updated_by_uid = ?, updated_by_name = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            dni,
            lastName,
            firstName,
            clampString(body.birthDate ?? existing.birthDate, FIELD_LIMITS.date),
            clampString(body.gender ?? existing.gender, FIELD_LIMITS.gender),
            clampString(body.nationality ?? existing.nationality, FIELD_LIMITS.nationality) || 'Argentina',
            clampString(body.address ?? existing.address, FIELD_LIMITS.address),
            clampString(body.locality ?? existing.locality, FIELD_LIMITS.locality),
            clampString(body.phone ?? existing.phone, FIELD_LIMITS.phone),
            body.email !== undefined ? sanitizeEmail(body.email) : existing.email,
            clampString(body.guardianName ?? existing.guardianName, FIELD_LIMITS.guardianName),
            clampString(body.guardianRelation ?? existing.guardianRelation, FIELD_LIMITS.guardianRelation),
            clampString(body.guardianDni ?? existing.guardianDni, FIELD_LIMITS.dni),
            clampString(body.guardianPhone ?? existing.guardianPhone, FIELD_LIMITS.phone),
            clampString(body.guardianAltPhone ?? existing.guardianAltPhone, FIELD_LIMITS.phone),
            clampString(body.healthInsurance ?? existing.healthInsurance, FIELD_LIMITS.healthInsurance),
            clampString(body.medicalNotes ?? existing.medicalNotes, FIELD_LIMITS.medicalNotes),
            clampString(body.originSchool ?? existing.originSchool, FIELD_LIMITS.originSchool),
            JSON.stringify(extendedInfo),
            actor.uid,
            actor.fullName,
            nowIso,
            studentId
          );

          insertAuditLog(db, {
            institutionId,
            actionType: 'MODIFICACION_INSCRIPCION',
            entityType: 'alumno',
            entityId: studentId,
            entityLabel: `${lastName}, ${firstName} (${existing.permanentCode})`,
            summary: 'Actualización de datos personales, familiares o de tutores del alumno.',
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId) as Record<string, unknown>;
          return mapStudentRowToDTO(row);
        });

        res.json({ student: updated });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo actualizar el legajo del alumno.');
      }
    }
  );

  // ==========================================================================
  // 5. ENROLLMENTS (Multi-Year, Independent Shift, Atomic Transactions)
  // ==========================================================================

  router.get('/institutions/:institutionId/enrollments', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const institutionId = String(req.params.institutionId || '');
      if (!assertInstitutionAccess(user, institutionId, res)) return;

      const conditions = ['institution_id = ?'];
      const params: Array<string | number> = [institutionId];

      if (req.query.year !== undefined && String(req.query.year).trim() !== '') {
        const y = Number(req.query.year);
        if (Number.isFinite(y)) {
          conditions.push('year = ?');
          params.push(y);
        }
      }
      if (typeof req.query.shift === 'string' && req.query.shift.trim()) {
        conditions.push('lower(shift) = lower(?)');
        params.push(req.query.shift.trim());
      }
      if (typeof req.query.status === 'string' && req.query.status.trim()) {
        conditions.push('status = ?');
        params.push(req.query.status.trim());
      }
      if (typeof req.query.offeringId === 'string' && req.query.offeringId.trim()) {
        conditions.push('offering_id = ?');
        params.push(req.query.offeringId.trim());
      }
      if (typeof req.query.studentId === 'string' && req.query.studentId.trim()) {
        conditions.push('student_id = ?');
        params.push(req.query.studentId.trim());
      }

      const sql = `SELECT * FROM enrollments
                   WHERE ${conditions.join(' AND ')}
                   ORDER BY year DESC, course_order ASC, division COLLATE NOCASE ASC, student_last_name COLLATE NOCASE ASC`;
      const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

      res.json({ enrollments: rows.map(mapEnrollmentRowToDTO) });
    } catch (error) {
      handleRouteError(res, error, 'No se pudieron consultar las inscripciones.');
    }
  });

  /**
   * POST /api/local/institutions/:institutionId/enrollments
   * Supports atomic creation of (new student + enrollment) OR (existing student + new year enrollment).
   */
  router.post(
    '/institutions/:institutionId/enrollments',
    requirePermission('canCreateEnrollments'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const institutionId = String(req.params.institutionId || '');
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const institution = getInstitutionOrThrow(db, institutionId);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const enrollmentInput = (body.enrollment ?? body) as Record<string, unknown>;
        const studentInput = body.student as Record<string, unknown> | undefined;
        const existingStudentId = clampString(body.studentId, FIELD_LIMITS.id);

        if (!existingStudentId && !studentInput) {
          throw new ApiValidationError('Debés indicar un alumno existente (studentId) o los datos del nuevo alumno.');
        }

        const offeringId = clampString(enrollmentInput.offeringId, FIELD_LIMITS.id);
        const offeringRow = db
          .prepare('SELECT * FROM course_offerings WHERE id = ? AND institution_id = ?')
          .get(offeringId, institutionId) as Record<string, unknown> | undefined;
        if (!offeringRow) {
          throw new ApiValidationError('La oferta educativa seleccionada no existe en esta institución.', 404, 'NOT_FOUND');
        }

        const offering = mapCourseOfferingRowToDTO(offeringRow);
        const academicYearRow = db
          .prepare('SELECT * FROM academic_years WHERE id = ? AND institution_id = ?')
          .get(offering.academicYearDocId, institutionId) as Record<string, unknown> | undefined;
        if (!academicYearRow) {
          throw new ApiValidationError('El ciclo lectivo asociado a la oferta no existe.', 404, 'NOT_FOUND');
        }
        if (String(academicYearRow.status) === 'cerrado') {
          throw new ApiValidationError(
            'El ciclo lectivo se encuentra cerrado y no admite nuevas inscripciones.',
            409,
            'ACADEMIC_YEAR_CLOSED'
          );
        }

        const resolvedShift = validateEnrollmentShift({
          requestedShift: enrollmentInput.shift,
          offeringShift: offering.shift,
          courseLabel: `${offering.courseName} "${offering.division}"`,
          institution,
        });

        const enrollmentType = sanitizeEnrollmentType(enrollmentInput.enrollmentType ?? 'Ingresante');
        const status = sanitizeEnrollmentStatus(enrollmentInput.status ?? 'Confirmada');
        const enrollmentDate =
          clampString(enrollmentInput.enrollmentDate, FIELD_LIMITS.date) || new Date().toISOString().slice(0, 10);
        const observations = clampString(enrollmentInput.observations, FIELD_LIMITS.observations);
        const nowIso = new Date().toISOString();

        const created = runInTransaction(db, () => {
          let studentRow: Record<string, unknown> | undefined;
          let studentId = existingStudentId;

          if (studentId) {
            studentRow = db
              .prepare('SELECT * FROM students WHERE id = ? AND institution_id = ?')
              .get(studentId, institutionId) as Record<string, unknown> | undefined;
            if (!studentRow) {
              throw new ApiValidationError('El alumno especificado no pertenece a esta institución.', 404, 'NOT_FOUND');
            }

            if (studentInput) {
              const current = mapStudentRowToDTO(studentRow);
              const nextDni = studentInput.dni !== undefined ? sanitizeDniStrict(studentInput.dni) : current.dni;
              const nextLastName = clampString(studentInput.lastName ?? current.lastName, FIELD_LIMITS.name);
              const nextFirstName = clampString(studentInput.firstName ?? current.firstName, FIELD_LIMITS.name);
              const nextExt =
                studentInput.extendedInfo !== undefined
                  ? sanitizeExtendedInfo(studentInput.extendedInfo as Partial<StudentExtendedInfo>)
                  : current.extendedInfo;

              db.prepare(
                `UPDATE students SET
                  dni = ?, last_name = ?, first_name = ?, birth_date = ?, gender = ?,
                  nationality = ?, address = ?, locality = ?, phone = ?, email = ?,
                  guardian_name = ?, guardian_relation = ?, guardian_dni = ?,
                  guardian_phone = ?, guardian_alt_phone = ?, health_insurance = ?,
                  medical_notes = ?, origin_school = ?, extended_info_json = ?,
                  updated_by_uid = ?, updated_by_name = ?, updated_at = ?
                 WHERE id = ?`
              ).run(
                nextDni,
                nextLastName || current.lastName,
                nextFirstName || current.firstName,
                clampString(studentInput.birthDate ?? current.birthDate, FIELD_LIMITS.date),
                clampString(studentInput.gender ?? current.gender, FIELD_LIMITS.gender),
                clampString(studentInput.nationality ?? current.nationality, FIELD_LIMITS.nationality) || 'Argentina',
                clampString(studentInput.address ?? current.address, FIELD_LIMITS.address),
                clampString(studentInput.locality ?? current.locality, FIELD_LIMITS.locality),
                clampString(studentInput.phone ?? current.phone, FIELD_LIMITS.phone),
                studentInput.email !== undefined ? sanitizeEmail(studentInput.email) : current.email,
                clampString(studentInput.guardianName ?? current.guardianName, FIELD_LIMITS.guardianName),
                clampString(studentInput.guardianRelation ?? current.guardianRelation, FIELD_LIMITS.guardianRelation),
                clampString(studentInput.guardianDni ?? current.guardianDni, FIELD_LIMITS.dni),
                clampString(studentInput.guardianPhone ?? current.guardianPhone, FIELD_LIMITS.phone),
                clampString(studentInput.guardianAltPhone ?? current.guardianAltPhone, FIELD_LIMITS.phone),
                clampString(studentInput.healthInsurance ?? current.healthInsurance, FIELD_LIMITS.healthInsurance),
                clampString(studentInput.medicalNotes ?? current.medicalNotes, FIELD_LIMITS.medicalNotes),
                clampString(studentInput.originSchool ?? current.originSchool, FIELD_LIMITS.originSchool),
                JSON.stringify(nextExt),
                actor.uid,
                actor.fullName,
                nowIso,
                studentId
              );
              studentRow = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId) as Record<string, unknown>;
            }
          } else {
            const dni = sanitizeDniStrict(studentInput?.dni);
            const lastName = clampString(studentInput?.lastName, FIELD_LIMITS.name);
            const firstName = clampString(studentInput?.firstName, FIELD_LIMITS.name);
            if (!lastName || !firstName) {
              throw new ApiValidationError('El apellido y nombre del alumno son obligatorios.');
            }

            const instSeq = db
              .prepare('SELECT next_student_number FROM institutions WHERE id = ?')
              .get(institutionId) as { next_student_number: number };
            const nextStuNum = Math.max(1, Number(instSeq?.next_student_number ?? 1));
            const permanentCode = formatPermanentCode(nextStuNum);
            studentId = generateEntityId('stu');

            db.prepare('UPDATE institutions SET next_student_number = ?, updated_at = ? WHERE id = ?').run(
              nextStuNum + 1,
              nowIso,
              institutionId
            );

            const extendedInfo = sanitizeExtendedInfo(
              studentInput?.extendedInfo as Partial<StudentExtendedInfo> | undefined
            );

            db.prepare(
              `INSERT INTO students (
                id, institution_id, owner_id, permanent_code, dni, last_name, first_name,
                birth_date, gender, nationality, address, locality, phone, email,
                guardian_name, guardian_relation, guardian_dni, guardian_phone, guardian_alt_phone,
                health_insurance, medical_notes, origin_school, extended_info_json,
                created_by_uid, created_by_name, updated_by_uid, updated_by_name,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              studentId,
              institutionId,
              actor.uid,
              permanentCode,
              dni,
              lastName,
              firstName,
              clampString(studentInput?.birthDate, FIELD_LIMITS.date),
              clampString(studentInput?.gender, FIELD_LIMITS.gender),
              clampString(studentInput?.nationality, FIELD_LIMITS.nationality) || 'Argentina',
              clampString(studentInput?.address, FIELD_LIMITS.address),
              clampString(studentInput?.locality, FIELD_LIMITS.locality),
              clampString(studentInput?.phone, FIELD_LIMITS.phone),
              sanitizeEmail(studentInput?.email),
              clampString(studentInput?.guardianName, FIELD_LIMITS.guardianName),
              clampString(studentInput?.guardianRelation, FIELD_LIMITS.guardianRelation),
              clampString(studentInput?.guardianDni, FIELD_LIMITS.dni),
              clampString(studentInput?.guardianPhone, FIELD_LIMITS.phone),
              clampString(studentInput?.guardianAltPhone, FIELD_LIMITS.phone),
              clampString(studentInput?.healthInsurance, FIELD_LIMITS.healthInsurance),
              clampString(studentInput?.medicalNotes, FIELD_LIMITS.medicalNotes),
              clampString(studentInput?.originSchool, FIELD_LIMITS.originSchool),
              JSON.stringify(extendedInfo),
              actor.uid,
              actor.fullName,
              actor.uid,
              actor.fullName,
              nowIso,
              nowIso
            );

            studentRow = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId) as Record<string, unknown>;
          }

          const studentDto = mapStudentRowToDTO(studentRow!);
          const enrSeqRow = db
            .prepare('SELECT next_enrollment_seq FROM institutions WHERE id = ?')
            .get(institutionId) as { next_enrollment_seq: number };
          const nextEnrSeq = Math.max(1, Number(enrSeqRow?.next_enrollment_seq ?? 1));
          const enrollmentNumber = formatEnrollmentNumber(offering.year, nextEnrSeq);
          const enrollmentId = buildEnrollmentId(studentDto.id, offering.year);

          db.prepare('UPDATE institutions SET next_enrollment_seq = ?, updated_at = ? WHERE id = ?').run(
            nextEnrSeq + 1,
            nowIso,
            institutionId
          );

          db.prepare(
            `INSERT INTO enrollments (
              id, institution_id, owner_id, enrollment_number, student_id, student_permanent_code,
              academic_year_id, year, offering_id, course_order, course_name, division,
              cycle, orientation, shift, enrollment_type, status, enrollment_date,
              doc_dni, doc_birth_cert, doc_school_cert, doc_medical, doc_cuil, doc_photo,
              is_repeater, observations,
              student_dni, student_last_name, student_first_name,
              snapshot_address, snapshot_locality, snapshot_phone,
              snapshot_guardian_name, snapshot_guardian_relation, snapshot_guardian_dni, snapshot_guardian_phone,
              created_by_uid, created_by_name, updated_by_uid, updated_by_name,
              last_modification_type, created_at, updated_at
            ) VALUES (
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?,
              ?, ?, ?,
              ?, ?, ?,
              ?, ?, ?, ?,
              ?, ?, ?, ?,
              'Creación', ?, ?
            )`
          ).run(
            enrollmentId,
            institutionId,
            actor.uid,
            enrollmentNumber,
            studentDto.id,
            studentDto.permanentCode,
            offering.academicYearDocId,
            offering.year,
            offering.id,
            offering.courseOrder,
            offering.courseName,
            offering.division,
            offering.cycle,
            offering.orientation,
            resolvedShift,
            enrollmentType,
            status,
            enrollmentDate,
            enrollmentInput.docDni ? 1 : 0,
            enrollmentInput.docBirthCert ? 1 : 0,
            enrollmentInput.docSchoolCert ? 1 : 0,
            enrollmentInput.docMedical ? 1 : 0,
            enrollmentInput.docCuil ? 1 : 0,
            enrollmentInput.docPhoto ? 1 : 0,
            enrollmentInput.isRepeater ? 1 : 0,
            observations,
            studentDto.dni,
            studentDto.lastName,
            studentDto.firstName,
            studentDto.address,
            studentDto.locality,
            studentDto.phone,
            studentDto.guardianName,
            studentDto.guardianRelation,
            studentDto.guardianDni,
            studentDto.guardianPhone,
            actor.uid,
            actor.fullName,
            actor.uid,
            actor.fullName,
            nowIso,
            nowIso
          );

          insertAuditLog(db, {
            institutionId,
            actionType: 'CREACION_INSCRIPCION',
            entityType: 'inscripcion',
            entityId: enrollmentId,
            entityLabel: `${studentDto.lastName}, ${studentDto.firstName} — ${offering.courseName} "${offering.division}" (${offering.year})`,
            summary: `Registro de inscripción ${enrollmentNumber} (${enrollmentType}, Turno ${resolvedShift}, estado ${status}).`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const enrRow = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(enrollmentId) as Record<
            string,
            unknown
          >;
          return {
            student: studentDto,
            enrollment: mapEnrollmentRowToDTO(enrRow),
          };
        });

        res.status(201).json(created);
      } catch (error) {
        handleRouteError(res, error, 'No se pudo registrar la inscripción.');
      }
    }
  );

  router.put(
    '/enrollments/:enrollmentId',
    requirePermission('canEditEnrollments'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const enrollmentId = String(req.params.enrollmentId || '');
        const existingRow = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(enrollmentId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('La inscripción solicitada no existe.', 404, 'NOT_FOUND');
        }

        const institutionId = String(existingRow.institution_id);
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const existing = mapEnrollmentRowToDTO(existingRow);
        const institution = getInstitutionOrThrow(db, institutionId);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const enrollmentInput = (body.enrollment ?? body) as Record<string, unknown>;
        const studentInput = body.student as Record<string, unknown> | undefined;

        const targetOfferingId = clampString(enrollmentInput.offeringId ?? existing.offeringId, FIELD_LIMITS.id);
        const offeringRow = db
          .prepare('SELECT * FROM course_offerings WHERE id = ? AND institution_id = ?')
          .get(targetOfferingId, institutionId) as Record<string, unknown> | undefined;
        if (!offeringRow) {
          throw new ApiValidationError('La oferta educativa seleccionada no existe en esta institución.', 404, 'NOT_FOUND');
        }
        const offering = mapCourseOfferingRowToDTO(offeringRow);
        if (offering.academicYearDocId !== existing.academicYearDocId) {
          throw new ApiValidationError('La oferta educativa debe corresponder al mismo ciclo lectivo de la inscripción.');
        }

        const resolvedShift = validateEnrollmentShift({
          requestedShift: enrollmentInput.shift ?? existing.shift,
          offeringShift: offering.shift,
          courseLabel: `${offering.courseName} "${offering.division}"`,
          institution,
          allowInactiveIfUnchanged: existing.shift,
        });

        const enrollmentType =
          enrollmentInput.enrollmentType !== undefined
            ? sanitizeEnrollmentType(enrollmentInput.enrollmentType)
            : existing.enrollmentType;
        const status =
          enrollmentInput.status !== undefined
            ? sanitizeEnrollmentStatus(enrollmentInput.status)
            : existing.status;
        const enrollmentDate =
          clampString(enrollmentInput.enrollmentDate ?? existing.enrollmentDate, FIELD_LIMITS.date) ||
          existing.enrollmentDate;
        const observations = clampString(enrollmentInput.observations ?? existing.observations, FIELD_LIMITS.observations);

        let modType: ModificationType = 'Modificación de datos';
        let auditAction: LocalAuditActionType = 'MODIFICACION_INSCRIPCION';
        if (status === 'Baja' && existing.status !== 'Baja') {
          modType = 'Baja lógica';
          auditAction = 'BAJA_INSCRIPCION';
        } else if (offering.id !== existing.offeringId || resolvedShift !== existing.shift) {
          modType = 'Cambio de curso';
          auditAction = 'CAMBIO_CURSO';
        } else if (status !== existing.status) {
          modType = 'Cambio de estado';
        }

        const nowIso = new Date().toISOString();

        const result = runInTransaction(db, () => {
          let studentRow = db.prepare('SELECT * FROM students WHERE id = ?').get(existing.studentId) as Record<
            string,
            unknown
          >;

          if (studentInput) {
            const currentStudent = mapStudentRowToDTO(studentRow);
            const nextDni = studentInput.dni !== undefined ? sanitizeDniStrict(studentInput.dni) : currentStudent.dni;
            const nextLastName = clampString(studentInput.lastName ?? currentStudent.lastName, FIELD_LIMITS.name);
            const nextFirstName = clampString(studentInput.firstName ?? currentStudent.firstName, FIELD_LIMITS.name);
            const nextExt =
              studentInput.extendedInfo !== undefined
                ? sanitizeExtendedInfo(studentInput.extendedInfo as Partial<StudentExtendedInfo>)
                : currentStudent.extendedInfo;

            db.prepare(
              `UPDATE students SET
                dni = ?, last_name = ?, first_name = ?, birth_date = ?, gender = ?,
                nationality = ?, address = ?, locality = ?, phone = ?, email = ?,
                guardian_name = ?, guardian_relation = ?, guardian_dni = ?,
                guardian_phone = ?, guardian_alt_phone = ?, health_insurance = ?,
                medical_notes = ?, origin_school = ?, extended_info_json = ?,
                updated_by_uid = ?, updated_by_name = ?, updated_at = ?
               WHERE id = ?`
            ).run(
              nextDni,
              nextLastName || currentStudent.lastName,
              nextFirstName || currentStudent.firstName,
              clampString(studentInput.birthDate ?? currentStudent.birthDate, FIELD_LIMITS.date),
              clampString(studentInput.gender ?? currentStudent.gender, FIELD_LIMITS.gender),
              clampString(studentInput.nationality ?? currentStudent.nationality, FIELD_LIMITS.nationality) ||
                'Argentina',
              clampString(studentInput.address ?? currentStudent.address, FIELD_LIMITS.address),
              clampString(studentInput.locality ?? currentStudent.locality, FIELD_LIMITS.locality),
              clampString(studentInput.phone ?? currentStudent.phone, FIELD_LIMITS.phone),
              studentInput.email !== undefined ? sanitizeEmail(studentInput.email) : currentStudent.email,
              clampString(studentInput.guardianName ?? currentStudent.guardianName, FIELD_LIMITS.guardianName),
              clampString(studentInput.guardianRelation ?? currentStudent.guardianRelation, FIELD_LIMITS.guardianRelation),
              clampString(studentInput.guardianDni ?? currentStudent.guardianDni, FIELD_LIMITS.dni),
              clampString(studentInput.guardianPhone ?? currentStudent.guardianPhone, FIELD_LIMITS.phone),
              clampString(studentInput.guardianAltPhone ?? currentStudent.guardianAltPhone, FIELD_LIMITS.phone),
              clampString(studentInput.healthInsurance ?? currentStudent.healthInsurance, FIELD_LIMITS.healthInsurance),
              clampString(studentInput.medicalNotes ?? currentStudent.medicalNotes, FIELD_LIMITS.medicalNotes),
              clampString(studentInput.originSchool ?? currentStudent.originSchool, FIELD_LIMITS.originSchool),
              JSON.stringify(nextExt),
              actor.uid,
              actor.fullName,
              nowIso,
              existing.studentId
            );
            studentRow = db.prepare('SELECT * FROM students WHERE id = ?').get(existing.studentId) as Record<
              string,
              unknown
            >;
          }

          const studentDto = mapStudentRowToDTO(studentRow);

          db.prepare(
            `UPDATE enrollments SET
              offering_id = ?, course_order = ?, course_name = ?, division = ?,
              cycle = ?, orientation = ?, shift = ?, enrollment_type = ?, status = ?,
              enrollment_date = ?, doc_dni = ?, doc_birth_cert = ?, doc_school_cert = ?,
              doc_medical = ?, doc_cuil = ?, doc_photo = ?, is_repeater = ?, observations = ?,
              student_dni = ?, student_last_name = ?, student_first_name = ?,
              snapshot_address = ?, snapshot_locality = ?, snapshot_phone = ?,
              snapshot_guardian_name = ?, snapshot_guardian_relation = ?,
              snapshot_guardian_dni = ?, snapshot_guardian_phone = ?,
              updated_by_uid = ?, updated_by_name = ?, last_modification_type = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            offering.id,
            offering.courseOrder,
            offering.courseName,
            offering.division,
            offering.cycle,
            offering.orientation,
            resolvedShift,
            enrollmentType,
            status,
            enrollmentDate,
            (enrollmentInput.docDni ?? existing.docDni) ? 1 : 0,
            (enrollmentInput.docBirthCert ?? existing.docBirthCert) ? 1 : 0,
            (enrollmentInput.docSchoolCert ?? existing.docSchoolCert) ? 1 : 0,
            (enrollmentInput.docMedical ?? existing.docMedical) ? 1 : 0,
            (enrollmentInput.docCuil ?? existing.docCuil) ? 1 : 0,
            (enrollmentInput.docPhoto ?? existing.docPhoto) ? 1 : 0,
            (enrollmentInput.isRepeater ?? existing.isRepeater) ? 1 : 0,
            observations,
            studentDto.dni,
            studentDto.lastName,
            studentDto.firstName,
            studentDto.address,
            studentDto.locality,
            studentDto.phone,
            studentDto.guardianName,
            studentDto.guardianRelation,
            studentDto.guardianDni,
            studentDto.guardianPhone,
            actor.uid,
            actor.fullName,
            modType,
            nowIso,
            enrollmentId
          );

          insertAuditLog(db, {
            institutionId,
            actionType: auditAction,
            entityType: 'inscripcion',
            entityId: enrollmentId,
            entityLabel: `${studentDto.lastName}, ${studentDto.firstName} — ${offering.courseName} "${offering.division}" (${offering.year})`,
            summary: `${modType}: ${offering.courseName} "${offering.division}" · Turno ${resolvedShift} · Estado ${status}.`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const updatedEnrRow = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(enrollmentId) as Record<
            string,
            unknown
          >;
          return {
            student: studentDto,
            enrollment: mapEnrollmentRowToDTO(updatedEnrRow),
          };
        });

        res.json(result);
      } catch (error) {
        handleRouteError(res, error, 'No se pudo actualizar la inscripción.');
      }
    }
  );

  router.post(
    '/enrollments/:enrollmentId/deactivate',
    requirePermission('canDeleteEnrollments'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const enrollmentId = String(req.params.enrollmentId || '');
        const existingRow = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(enrollmentId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('La inscripción solicitada no existe.', 404, 'NOT_FOUND');
        }

        const institutionId = String(existingRow.institution_id);
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const reason = clampString((req.body as Record<string, unknown> | undefined)?.reason, 250);
        const existingObs = String(existingRow.observations || '');
        const nextObs = reason
          ? clampString(`${existingObs ? `${existingObs} | ` : ''}Baja lógica: ${reason}`, FIELD_LIMITS.observations)
          : existingObs;
        const nowIso = new Date().toISOString();

        const updated = runInTransaction(db, () => {
          db.prepare(
            `UPDATE enrollments SET
              status = 'Baja', observations = ?, updated_by_uid = ?, updated_by_name = ?,
              last_modification_type = 'Baja lógica', updated_at = ?
             WHERE id = ?`
          ).run(nextObs, actor.uid, actor.fullName, nowIso, enrollmentId);

          insertAuditLog(db, {
            institutionId,
            actionType: 'BAJA_INSCRIPCION',
            entityType: 'inscripcion',
            entityId: enrollmentId,
            entityLabel: `${String(existingRow.student_last_name)}, ${String(existingRow.student_first_name)} (${Number(existingRow.year)})`,
            summary: reason ? `Baja lógica de inscripción. Motivo: ${reason}` : 'Baja lógica de inscripción.',
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const row = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(enrollmentId) as Record<
            string,
            unknown
          >;
          return mapEnrollmentRowToDTO(row);
        });

        res.json({ enrollment: updated });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo dar de baja la inscripción.');
      }
    }
  );

  router.delete(
    '/enrollments/:enrollmentId',
    requirePermission('canDeleteEnrollments'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const enrollmentId = String(req.params.enrollmentId || '');
        const existingRow = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(enrollmentId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('La inscripción solicitada no existe.', 404, 'NOT_FOUND');
        }

        const institutionId = String(existingRow.institution_id);
        if (!assertInstitutionAccess(actor, institutionId, res)) return;

        const label = `${String(existingRow.student_last_name)}, ${String(existingRow.student_first_name)} — ${String(existingRow.course_name)} "${String(existingRow.division)}" (${Number(existingRow.year)})`;
        const nowIso = new Date().toISOString();

        runInTransaction(db, () => {
          db.prepare('DELETE FROM enrollments WHERE id = ?').run(enrollmentId);
          insertAuditLog(db, {
            institutionId,
            actionType: 'BAJA_INSCRIPCION',
            entityType: 'inscripcion',
            entityId: enrollmentId,
            entityLabel: label,
            summary: `Eliminación de inscripción ${String(existingRow.enrollment_number || enrollmentId)}.`,
            actor: toActor(actor),
            createdAt: nowIso,
          });
        });

        res.json({ ok: true, deletedId: enrollmentId });
      } catch (error) {
        handleRouteError(res, error, 'No se pudo eliminar la inscripción.');
      }
    }
  );

  router.post(
    '/enrollments/:enrollmentId/transfer',
    requireRoles('ADMINISTRADOR_GENERAL'),
    (req: LocalAuthenticatedRequest, res: Response) => {
      try {
        const actor = req.localUser!;
        const enrollmentId = String(req.params.enrollmentId || '');
        const existingRow = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(enrollmentId) as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) {
          throw new ApiValidationError('La inscripción origen no existe.', 404, 'NOT_FOUND');
        }

        const sourceEnr = mapEnrollmentRowToDTO(existingRow);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const targetInstitutionId = clampString(body.targetInstitutionId, FIELD_LIMITS.id);
        const targetYearId = clampString(body.targetYearId, FIELD_LIMITS.id);
        const targetOfferingId = clampString(body.targetOfferingId, FIELD_LIMITS.id);

        if (!targetInstitutionId || targetInstitutionId === sourceEnr.institutionId) {
          throw new ApiValidationError('Debés seleccionar una institución destino distinta a la actual.');
        }

        const targetInstitution = getInstitutionOrThrow(db, targetInstitutionId);
        const sourceInstitution = getInstitutionOrThrow(db, sourceEnr.institutionId);

        const targetYearRow = db
          .prepare('SELECT * FROM academic_years WHERE id = ? AND institution_id = ?')
          .get(targetYearId, targetInstitutionId) as Record<string, unknown> | undefined;
        if (!targetYearRow) {
          throw new ApiValidationError('El ciclo lectivo destino no existe en la institución seleccionada.', 404, 'NOT_FOUND');
        }

        const targetOfferingRow = db
          .prepare('SELECT * FROM course_offerings WHERE id = ? AND institution_id = ? AND academic_year_id = ?')
          .get(targetOfferingId, targetInstitutionId, targetYearId) as Record<string, unknown> | undefined;
        if (!targetOfferingRow) {
          throw new ApiValidationError('La oferta educativa destino no pertenece al ciclo lectivo e institución indicados.', 404, 'NOT_FOUND');
        }

        const targetOffering = mapCourseOfferingRowToDTO(targetOfferingRow);
        const sourceStudentRow = db.prepare('SELECT * FROM students WHERE id = ?').get(sourceEnr.studentId) as
          | Record<string, unknown>
          | undefined;
        if (!sourceStudentRow) {
          throw new ApiValidationError('No se encontró el legajo del alumno origen.', 404, 'NOT_FOUND');
        }
        const sourceStudent = mapStudentRowToDTO(sourceStudentRow);
        const nowIso = new Date().toISOString();

        const transferResult = runInTransaction(db, () => {
          // 1. Find or create student dossier in target institution (matching by DNI)
          let targetStudentRow = db
            .prepare('SELECT * FROM students WHERE institution_id = ? AND dni = ?')
            .get(targetInstitutionId, sourceStudent.dni) as Record<string, unknown> | undefined;

          if (!targetStudentRow) {
            const instCounter = db
              .prepare('SELECT next_student_number FROM institutions WHERE id = ?')
              .get(targetInstitutionId) as { next_student_number: number };
            const nextStuNum = Number(instCounter?.next_student_number ?? 1);
            const targetStuId = generateEntityId('stu');
            const targetPermCode = formatPermanentCode(nextStuNum);

            db.prepare('UPDATE institutions SET next_student_number = ?, updated_at = ? WHERE id = ?').run(
              nextStuNum + 1,
              nowIso,
              targetInstitutionId
            );

            db.prepare(
              `INSERT INTO students (
                id, institution_id, owner_id, permanent_code, dni,
                last_name, first_name, birth_date, gender, nationality,
                address, locality, phone, email,
                guardian_name, guardian_relation, guardian_dni, guardian_phone, guardian_alt_phone,
                health_insurance, medical_notes, origin_school, extended_info_json,
                created_by_uid, created_by_name, updated_by_uid, updated_by_name,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              targetStuId,
              targetInstitutionId,
              actor.uid,
              targetPermCode,
              sourceStudent.dni,
              sourceStudent.lastName,
              sourceStudent.firstName,
              sourceStudent.birthDate,
              sourceStudent.gender,
              sourceStudent.nationality,
              sourceStudent.address,
              sourceStudent.locality,
              sourceStudent.phone,
              sourceStudent.email,
              sourceStudent.guardianName,
              sourceStudent.guardianRelation,
              sourceStudent.guardianDni,
              sourceStudent.guardianPhone,
              sourceStudent.guardianAltPhone,
              sourceStudent.healthInsurance,
              sourceStudent.medicalNotes,
              sourceInstitution.officialName,
              JSON.stringify(sourceStudent.extendedInfo),
              actor.uid,
              actor.fullName,
              actor.uid,
              actor.fullName,
              nowIso,
              nowIso
            );

            targetStudentRow = db.prepare('SELECT * FROM students WHERE id = ?').get(targetStuId) as Record<
              string,
              unknown
            >;
          }

          const targetStudent = mapStudentRowToDTO(targetStudentRow);
          const targetYearNum = Number(targetYearRow.year);
          const targetEnrId = buildEnrollmentId(targetStudent.id, targetYearNum);

          const dupTarget = db.prepare('SELECT id FROM enrollments WHERE id = ?').get(targetEnrId);
          if (dupTarget) {
            throw new ApiValidationError(
              `El alumno ya posee una inscripción en ${targetInstitution.officialName} para el ciclo ${targetYearNum}.`,
              409,
              'DUPLICATE_ENROLLMENT'
            );
          }

          const seqRow = db
            .prepare('SELECT next_enrollment_seq FROM institutions WHERE id = ?')
            .get(targetInstitutionId) as { next_enrollment_seq: number };
          const nextSeq = Number(seqRow?.next_enrollment_seq ?? 1);
          const enrollmentNumber = formatEnrollmentNumber(targetYearNum, nextSeq);

          db.prepare('UPDATE institutions SET next_enrollment_seq = ?, updated_at = ? WHERE id = ?').run(
            nextSeq + 1,
            nowIso,
            targetInstitutionId
          );

          const targetObs = clampString(
            `Pase institucional desde ${sourceInstitution.officialName}. ${sourceEnr.observations || ''}`,
            FIELD_LIMITS.observations
          );

          db.prepare(
            `INSERT INTO enrollments (
              id, institution_id, owner_id, enrollment_number, student_id, student_permanent_code,
              academic_year_id, year, offering_id, course_order, course_name, division,
              cycle, orientation, shift, enrollment_type, status, enrollment_date,
              doc_dni, doc_birth_cert, doc_school_cert, doc_medical, doc_cuil, doc_photo,
              is_repeater, observations,
              student_dni, student_last_name, student_first_name,
              snapshot_address, snapshot_locality, snapshot_phone,
              snapshot_guardian_name, snapshot_guardian_relation, snapshot_guardian_dni, snapshot_guardian_phone,
              created_by_uid, created_by_name, updated_by_uid, updated_by_name,
              last_modification_type, created_at, updated_at
            ) VALUES (
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?, ?, 'Pase', 'Confirmada', ?,
              ?, ?, ?, ?, ?, ?,
              ?, ?,
              ?, ?, ?,
              ?, ?, ?,
              ?, ?, ?, ?,
              ?, ?, ?, ?,
              'Cambio de institución', ?, ?
            )`
          ).run(
            targetEnrId,
            targetInstitutionId,
            actor.uid,
            enrollmentNumber,
            targetStudent.id,
            targetStudent.permanentCode,
            targetYearId,
            targetYearNum,
            targetOffering.id,
            targetOffering.courseOrder,
            targetOffering.courseName,
            targetOffering.division,
            targetOffering.cycle,
            targetOffering.orientation,
            targetOffering.shift,
            nowIso.slice(0, 10),
            sourceEnr.docDni ? 1 : 0,
            sourceEnr.docBirthCert ? 1 : 0,
            sourceEnr.docSchoolCert ? 1 : 0,
            sourceEnr.docMedical ? 1 : 0,
            sourceEnr.docCuil ? 1 : 0,
            sourceEnr.docPhoto ? 1 : 0,
            sourceEnr.isRepeater ? 1 : 0,
            targetObs,
            targetStudent.dni,
            targetStudent.lastName,
            targetStudent.firstName,
            targetStudent.address,
            targetStudent.locality,
            targetStudent.phone,
            targetStudent.guardianName,
            targetStudent.guardianRelation,
            targetStudent.guardianDni,
            targetStudent.guardianPhone,
            actor.uid,
            actor.fullName,
            actor.uid,
            actor.fullName,
            nowIso,
            nowIso
          );

          // 2. Mark source enrollment as 'Baja' with institutional transfer traceability
          const sourceObs = clampString(
            `${sourceEnr.observations ? `${sourceEnr.observations} | ` : ''}Pase institucional a ${targetInstitution.officialName} (${targetOffering.courseName} "${targetOffering.division}" ${targetYearNum}).`,
            FIELD_LIMITS.observations
          );
          db.prepare(
            `UPDATE enrollments SET
              status = 'Baja', observations = ?, updated_by_uid = ?, updated_by_name = ?,
              last_modification_type = 'Cambio de institución', updated_at = ?
             WHERE id = ?`
          ).run(sourceObs, actor.uid, actor.fullName, nowIso, enrollmentId);

          // 3. Immutable audit logs in BOTH institutions
          const studentLabel = `${sourceStudent.lastName}, ${sourceStudent.firstName} (DNI ${sourceStudent.dni})`;
          insertAuditLog(db, {
            institutionId: sourceEnr.institutionId,
            actionType: 'CAMBIO_INSTITUCION',
            entityType: 'inscripcion',
            entityId: enrollmentId,
            entityLabel: studentLabel,
            summary: `Pase institucional saliente hacia ${targetInstitution.officialName} (${targetOffering.courseName} "${targetOffering.division}", ciclo ${targetYearNum}).`,
            actor: toActor(actor),
            createdAt: nowIso,
          });
          insertAuditLog(db, {
            institutionId: targetInstitutionId,
            actionType: 'CAMBIO_INSTITUCION',
            entityType: 'inscripcion',
            entityId: targetEnrId,
            entityLabel: studentLabel,
            summary: `Pase institucional entrante desde ${sourceInstitution.officialName} (${targetOffering.courseName} "${targetOffering.division}", ciclo ${targetYearNum}, inscripción ${enrollmentNumber}).`,
            actor: toActor(actor),
            createdAt: nowIso,
          });

          const newEnrRow = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(targetEnrId) as Record<
            string,
            unknown
          >;
          return {
            newEnrollmentId: targetEnrId,
            targetStudent,
            targetEnrollment: mapEnrollmentRowToDTO(newEnrRow),
          };
        });

        res.json(transferResult);
      } catch (error) {
        handleRouteError(res, error, 'No se pudo completar el pase institucional.');
      }
    }
  );

  // ==========================================================================
  // 6. USERS MANAGEMENT (Local Accounts, RBAC, Institutional Isolation)
  // ==========================================================================

  router.get('/users', requirePermission('canManageUsers'), (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const actor = req.localUser!;
      let rows: Array<Record<string, unknown>>;

      if (actor.role === 'ADMINISTRADOR_GENERAL') {
        const filterInst = clampString(req.query.institutionId, FIELD_LIMITS.id);
        if (filterInst) {
          rows = db
            .prepare('SELECT * FROM users WHERE institution_id = ? ORDER BY full_name COLLATE NOCASE ASC')
            .all(filterInst) as Array<Record<string, unknown>>;
        } else {
          rows = db.prepare('SELECT * FROM users ORDER BY full_name COLLATE NOCASE ASC').all() as Array<
            Record<string, unknown>
          >;
        }
      } else {
        rows = db
          .prepare('SELECT * FROM users WHERE institution_id = ? ORDER BY full_name COLLATE NOCASE ASC')
          .all(actor.institutionId) as Array<Record<string, unknown>>;
      }

      res.json({ users: rows.map(mapUserRowToDTO) });
    } catch (error) {
      handleRouteError(res, error, 'No se pudieron obtener los usuarios.');
    }
  });

  router.post('/users', requirePermission('canManageUsers'), (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const actor = req.localUser!;
      const body = (req.body ?? {}) as Record<string, unknown>;

      const fullName = clampString(body.fullName, FIELD_LIMITS.name);
      if (fullName.length < 2) {
        throw new ApiValidationError('El nombre completo del usuario es obligatorio.');
      }
      const username = sanitizeUsername(body.username);
      const email = sanitizeEmail(body.email);
      const jobTitle = clampString(body.jobTitle, FIELD_LIMITS.jobTitle);
      const role = sanitizeUserRole(body.role);
      const status = sanitizeAccountStatus(body.status, 'active');
      const password = typeof body.password === 'string' ? body.password : '';
      const mustChangePassword = body.mustChangePassword === undefined ? true : Boolean(body.mustChangePassword);

      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        throw new ApiValidationError(strength.message || 'Contraseña inicial no válida.');
      }

      let institutionId: string | null = clampString(body.institutionId, FIELD_LIMITS.id) || null;
      if (actor.role !== 'ADMINISTRADOR_GENERAL') {
        if (role === 'ADMINISTRADOR_GENERAL') {
          res.status(403).json({
            error: 'Solo un Administrador General puede crear otro Administrador General.',
            code: 'FORBIDDEN_ROLE_ESCALATION',
          });
          return;
        }
        institutionId = actor.institutionId;
      }

      if (role !== 'ADMINISTRADOR_GENERAL') {
        if (!institutionId) {
          throw new ApiValidationError('Debés asignar una institución educativa al usuario.');
        }
        getInstitutionOrThrow(db, institutionId);
      } else if (institutionId) {
        getInstitutionOrThrow(db, institutionId);
      }

      const rawPermissions = body.permissions as Partial<UserPermissions> | undefined;
      const permissions = sanitizePermissions(rawPermissions, role);
      if (actor.role !== 'ADMINISTRADOR_GENERAL') {
        permissions.canManageInstitutions = false;
      }

      const { hash, salt } = hashPassword(password);
      const userId = generateEntityId('usr');
      const nowIso = new Date().toISOString();

      const created = runInTransaction(db, () => {
        db.prepare(
          `INSERT INTO users (
            id, uid, full_name, username, email, job_title,
            institution_id, role, status, permissions_json,
            password_hash, password_salt, must_change_password,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          userId,
          userId,
          fullName,
          username,
          email,
          jobTitle,
          institutionId,
          role,
          status,
          JSON.stringify(permissions),
          hash,
          salt,
          mustChangePassword ? 1 : 0,
          nowIso,
          nowIso
        );

        insertAuditLog(db, {
          institutionId: institutionId || 'GLOBAL',
          actionType: 'GESTION_USUARIOS',
          entityType: 'usuario',
          entityId: userId,
          entityLabel: `${fullName} (@${username})`,
          summary: `Alta de usuario local con rol ${role}.`,
          actor: toActor(actor),
          createdAt: nowIso,
        });

        const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
        return mapUserRowToDTO(row);
      });

      res.status(201).json({ user: created });
    } catch (error) {
      handleRouteError(res, error, 'No se pudo crear el usuario.');
    }
  });

  router.put('/users/:userId', requirePermission('canManageUsers'), (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const actor = req.localUser!;
      const userId = String(req.params.userId || '');
      const existingRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
        | Record<string, unknown>
        | undefined;
      if (!existingRow) {
        throw new ApiValidationError('El usuario solicitado no existe.', 404, 'NOT_FOUND');
      }

      const existing = mapUserRowToDTO(existingRow);

      if (actor.role !== 'ADMINISTRADOR_GENERAL') {
        if (existing.role === 'ADMINISTRADOR_GENERAL' || existing.institutionId !== actor.institutionId) {
          res.status(403).json({
            error: 'No tenés permisos para modificar usuarios de otra institución o Administradores Generales.',
            code: 'FORBIDDEN_USER_SCOPE',
          });
          return;
        }
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const fullName = clampString(body.fullName ?? existing.fullName, FIELD_LIMITS.name);
      if (fullName.length < 2) {
        throw new ApiValidationError('El nombre completo del usuario es obligatorio.');
      }
      const email = body.email !== undefined ? sanitizeEmail(body.email) : existing.email;
      const jobTitle = clampString(body.jobTitle ?? existing.jobTitle, FIELD_LIMITS.jobTitle);
      const role: UserRole = body.role !== undefined ? sanitizeUserRole(body.role) : existing.role;
      const status = sanitizeAccountStatus(body.status, existing.status);

      if (actor.role !== 'ADMINISTRADOR_GENERAL' && role === 'ADMINISTRADOR_GENERAL') {
        res.status(403).json({
          error: 'No podés asignar el rol Administrador General.',
          code: 'FORBIDDEN_ROLE_ESCALATION',
        });
        return;
      }

      let institutionId: string | null =
        body.institutionId !== undefined
          ? clampString(body.institutionId, FIELD_LIMITS.id) || null
          : existing.institutionId || null;

      if (actor.role !== 'ADMINISTRADOR_GENERAL') {
        institutionId = actor.institutionId;
      }
      if (role !== 'ADMINISTRADOR_GENERAL') {
        if (!institutionId) {
          throw new ApiValidationError('Los usuarios institucionales deben tener una institución asignada.');
        }
        getInstitutionOrThrow(db, institutionId);
      } else if (institutionId) {
        getInstitutionOrThrow(db, institutionId);
      }

      const permissions =
        body.permissions !== undefined
          ? sanitizePermissions(body.permissions as Partial<UserPermissions>, role)
          : role !== existing.role
            ? getDefaultPermissionsForRole(role)
            : existing.permissions;

      if (actor.role !== 'ADMINISTRADOR_GENERAL') {
        permissions.canManageInstitutions = false;
      }

      // Guardrail: never allow removing or deactivating the last active General Administrator
      if (existing.role === 'ADMINISTRADOR_GENERAL' && (role !== 'ADMINISTRADOR_GENERAL' || status !== 'active')) {
        const activeAdminsRow = db
          .prepare(
            `SELECT COUNT(*) AS count FROM users
             WHERE role = 'ADMINISTRADOR_GENERAL' AND status = 'active' AND id <> ?`
          )
          .get(userId) as { count: number };
        if (Number(activeAdminsRow?.count ?? 0) === 0) {
          throw new ApiValidationError(
            'Debe permanecer al menos un Administrador General activo en la plataforma.',
            409,
            'LAST_GENERAL_ADMIN'
          );
        }
      }

      let nextPasswordHash = String(existingRow.password_hash);
      let nextPasswordSalt = String(existingRow.password_salt);
      let nextMustChange =
        typeof body.mustChangePassword === 'boolean' ? body.mustChangePassword : existing.mustChangePassword;
      let passwordWasReset = false;

      if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
        const strength = validatePasswordStrength(body.newPassword);
        if (!strength.valid) {
          throw new ApiValidationError(strength.message || 'La nueva contraseña no es válida.');
        }
        const hashed = hashPassword(body.newPassword);
        nextPasswordHash = hashed.hash;
        nextPasswordSalt = hashed.salt;
        nextMustChange = body.mustChangePassword === undefined ? true : Boolean(body.mustChangePassword);
        passwordWasReset = true;
      }

      const nowIso = new Date().toISOString();

      const updated = runInTransaction(db, () => {
        db.prepare(
          `UPDATE users SET
            full_name = ?, email = ?, job_title = ?, institution_id = ?,
            role = ?, status = ?, permissions_json = ?,
            password_hash = ?, password_salt = ?, must_change_password = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          fullName,
          email,
          jobTitle,
          institutionId,
          role,
          status,
          JSON.stringify(permissions),
          nextPasswordHash,
          nextPasswordSalt,
          nextMustChange ? 1 : 0,
          nowIso,
          userId
        );

        if (status !== 'active' || passwordWasReset) {
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
        }

        insertAuditLog(db, {
          institutionId: institutionId || 'GLOBAL',
          actionType: 'GESTION_USUARIOS',
          entityType: 'usuario',
          entityId: userId,
          entityLabel: `${fullName} (@${existing.username})`,
          summary: passwordWasReset
            ? `Actualización de usuario (${role}, ${status}) con restablecimiento de contraseña.`
            : `Actualización de usuario (${role}, estado ${status}).`,
          actor: toActor(actor),
          createdAt: nowIso,
        });

        const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
        return mapUserRowToDTO(row);
      });

      res.json({ user: updated });
    } catch (error) {
      handleRouteError(res, error, 'No se pudo actualizar el usuario.');
    }
  });

  // ==========================================================================
  // 7. AUDIT LOGS (Read-Only + Append-Only Export Events; NO Update/Delete)
  // ==========================================================================

  router.get('/audit-logs', requirePermission('canViewAudit'), (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const requestedInst = clampString(req.query.institutionId, FIELD_LIMITS.id);
      const actionType = clampString(req.query.actionType, 50);
      const entityType = clampString(req.query.entityType, 40);
      const limitVal = clampInt(req.query.limit, 1, 1000, 200);

      const conditions: string[] = [];
      const params: Array<string | number> = [];

      if (user.role === 'ADMINISTRADOR_GENERAL') {
        if (requestedInst) {
          conditions.push('institution_id = ?');
          params.push(requestedInst);
        }
      } else {
        if (requestedInst && requestedInst !== user.institutionId) {
          res.status(403).json({
            error: 'Solo podés consultar registros de auditoría de tu propia institución.',
            code: 'INSTITUTION_ISOLATION_DENIED',
          });
          return;
        }
        conditions.push('institution_id = ?');
        params.push(user.institutionId);
      }

      if (actionType) {
        conditions.push('action_type = ?');
        params.push(actionType);
      }
      if (entityType) {
        conditions.push('entity_type = ?');
        params.push(entityType);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT ?`)
        .all(...params, limitVal) as Array<Record<string, unknown>>;

      res.json({ auditLogs: rows.map(mapAuditLogRow) });
    } catch (error) {
      handleRouteError(res, error, 'No se pudieron consultar los registros de auditoría.');
    }
  });

  /**
   * Append-only audit recording for client-generated PDF/Excel exports.
   * Actor identity is always stamped strictly from the authenticated server session.
   */
  router.post('/audit-logs/export-event', (req: LocalAuthenticatedRequest, res: Response) => {
    try {
      const actor = req.localUser!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actionType = String(body.actionType || '');
      if (actionType !== 'GENERACION_PDF' && actionType !== 'EXPORTACION_EXCEL') {
        throw new ApiValidationError('Tipo de evento de exportación no permitido.');
      }
      if (actionType === 'GENERACION_PDF' && actor.role !== 'ADMINISTRADOR_GENERAL' && !actor.permissions.canGeneratePdf) {
        res.status(403).json({ error: 'Sin permiso para generar PDF.', code: 'FORBIDDEN_PERMISSION' });
        return;
      }
      if (actionType === 'EXPORTACION_EXCEL' && actor.role !== 'ADMINISTRADOR_GENERAL' && !actor.permissions.canExportExcel) {
        res.status(403).json({ error: 'Sin permiso para exportar Excel.', code: 'FORBIDDEN_PERMISSION' });
        return;
      }

      const institutionId = clampString(body.institutionId, FIELD_LIMITS.id);
      if (!assertInstitutionAccess(actor, institutionId, res)) return;

      const entry = insertAuditLog(db, {
        institutionId,
        actionType,
        entityType: clampString(body.entityType, 40) || 'exportacion',
        entityId: clampString(body.entityId, FIELD_LIMITS.id) || 'export',
        entityLabel: clampString(body.entityLabel, FIELD_LIMITS.auditLabel) || actionType,
        summary: clampString(body.summary, FIELD_LIMITS.auditSummary) || 'Exportación generada.',
        actor: toActor(actor),
      });

      res.status(201).json({ auditLog: entry });
    } catch (error) {
      handleRouteError(res, error, 'No se pudo registrar el evento de auditoría.');
    }
  });

  // Explicit health/schema summary for local infrastructure checks (Admin General only)
  router.get(
    '/system/info',
    requireRoles('ADMINISTRADOR_GENERAL'),
    (_req: LocalAuthenticatedRequest, res: Response) => {
      const tables = db
        .prepare(
          `SELECT name FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
           ORDER BY name ASC`
        )
        .all() as Array<{ name: string }>;
      const versionRow = db.prepare('SELECT sqlite_version() AS version').get() as { version: string };
      const journalRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode: string };
      const fkRow = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      const syncRow = db.prepare('PRAGMA synchronous').get() as { synchronous: number };

      res.json({
        nodeVersion: process.version,
        sqliteVersion: versionRow?.version,
        journalMode: journalRow?.journal_mode,
        foreignKeys: Number(fkRow?.foreign_keys ?? 0) === 1,
        synchronous: Number(syncRow?.synchronous ?? -1),
        tables: tables.map((t) => t.name),
      });
    }
  );

  return router;
}

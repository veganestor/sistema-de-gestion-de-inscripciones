import type { DatabaseSync } from 'node:sqlite';

export interface SchemaMigration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

/**
 * Versioned SQLite migrations for the local standalone Tucumán School Management Platform.
 * Every migration runs atomically inside a transaction and records its version in schema_migrations.
 */
export const MIGRATIONS: SchemaMigration[] = [
  {
    version: 1,
    name: 'initial_school_platform_schema',
    up: (db: DatabaseSync) => {
      db.exec(`
        -- 1. INSTITUTIONS
        CREATE TABLE IF NOT EXISTS institutions (
          id TEXT PRIMARY KEY,
          official_name TEXT NOT NULL CHECK (length(trim(official_name)) > 0),
          short_name TEXT NOT NULL CHECK (length(trim(short_name)) > 0),
          education_level TEXT NOT NULL CHECK (education_level IN (
            'Educación Inicial',
            'Educación Primaria',
            'Educación Secundaria',
            'Educación Superior',
            'Educación Técnico Profesional',
            'Educación Especial',
            'Educación Permanente de Jóvenes y Adultos',
            'Otras modalidades'
          )),
          modality TEXT NOT NULL DEFAULT 'Educación Común',
          province TEXT NOT NULL DEFAULT 'Tucumán',
          department TEXT NOT NULL DEFAULT '',
          locality TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          cue TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          director_name TEXT NOT NULL DEFAULT '',
          vice_director_name TEXT NOT NULL DEFAULT '',
          logo_data_url TEXT NOT NULL DEFAULT '',
          current_year INTEGER NOT NULL CHECK (current_year BETWEEN 2000 AND 2100),
          next_student_number INTEGER NOT NULL DEFAULT 1 CHECK (next_student_number >= 1),
          next_enrollment_seq INTEGER NOT NULL DEFAULT 1 CHECK (next_enrollment_seq >= 1),
          extra_notes TEXT NOT NULL DEFAULT '',
          active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
          template_config_json TEXT NOT NULL,
          shifts_config_json TEXT NOT NULL,
          created_by_uid TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        -- 2. USERS (Local authentication + RBAC + Institutional assignment)
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          uid TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
          username TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(username)) >= 3),
          email TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
          job_title TEXT NOT NULL DEFAULT '',
          institution_id TEXT REFERENCES institutions(id) ON DELETE RESTRICT,
          role TEXT NOT NULL CHECK (role IN (
            'ADMINISTRADOR_GENERAL',
            'ADMINISTRADOR_INSTITUCIONAL',
            'PERSONAL_ADMINISTRATIVO',
            'CONSULTA'
          )),
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
          permissions_json TEXT NOT NULL,
          password_hash TEXT NOT NULL CHECK (length(password_hash) >= 64),
          password_salt TEXT NOT NULL CHECK (length(password_salt) >= 16),
          must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
          last_login_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          CHECK (
            role = 'ADMINISTRADOR_GENERAL'
            OR (institution_id IS NOT NULL AND length(trim(institution_id)) > 0)
          )
        );

        -- 3. SESSIONS (Local HttpOnly cookie sessions, storing SHA-256 hash of random token)
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          ip_address TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL
        );

        -- 4. ACADEMIC YEARS
        CREATE TABLE IF NOT EXISTS academic_years (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
          label TEXT NOT NULL CHECK (length(trim(label)) > 0),
          status TEXT NOT NULL DEFAULT 'abierto' CHECK (status IN ('planificacion', 'abierto', 'cerrado')),
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (institution_id, year)
        );

        -- 5. COURSE OFFERINGS (Independent shift field)
        CREATE TABLE IF NOT EXISTS course_offerings (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          academic_year_id TEXT NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
          course_order INTEGER NOT NULL CHECK (course_order BETWEEN 1 AND 20),
          course_name TEXT NOT NULL CHECK (length(trim(course_name)) > 0),
          division TEXT NOT NULL CHECK (length(trim(division)) > 0),
          cycle TEXT NOT NULL DEFAULT 'General',
          orientation TEXT NOT NULL DEFAULT 'General',
          shift TEXT NOT NULL CHECK (length(trim(shift)) > 0),
          capacity INTEGER NOT NULL DEFAULT 30 CHECK (capacity BETWEEN 1 AND 300),
          active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        -- 6. STUDENTS (Permanent student dossier separated from annual enrollments)
        CREATE TABLE IF NOT EXISTS students (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          permanent_code TEXT NOT NULL CHECK (length(trim(permanent_code)) > 0),
          dni TEXT NOT NULL CHECK (length(trim(dni)) >= 5),
          last_name TEXT NOT NULL CHECK (length(trim(last_name)) > 0),
          first_name TEXT NOT NULL CHECK (length(trim(first_name)) > 0),
          birth_date TEXT NOT NULL DEFAULT '',
          gender TEXT NOT NULL DEFAULT '',
          nationality TEXT NOT NULL DEFAULT 'Argentina',
          address TEXT NOT NULL DEFAULT '',
          locality TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          guardian_name TEXT NOT NULL DEFAULT '',
          guardian_relation TEXT NOT NULL DEFAULT '',
          guardian_dni TEXT NOT NULL DEFAULT '',
          guardian_phone TEXT NOT NULL DEFAULT '',
          guardian_alt_phone TEXT NOT NULL DEFAULT '',
          health_insurance TEXT NOT NULL DEFAULT '',
          medical_notes TEXT NOT NULL DEFAULT '',
          origin_school TEXT NOT NULL DEFAULT '',
          extended_info_json TEXT NOT NULL,
          created_by_uid TEXT NOT NULL,
          created_by_name TEXT NOT NULL DEFAULT '',
          updated_by_uid TEXT NOT NULL,
          updated_by_name TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (institution_id, permanent_code),
          UNIQUE (institution_id, dni)
        );

        -- 7. ENROLLMENTS (Annual / multi-year enrollments with independent shift & full snapshots)
        CREATE TABLE IF NOT EXISTS enrollments (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          enrollment_number TEXT NOT NULL DEFAULT '',
          student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
          student_permanent_code TEXT NOT NULL,
          academic_year_id TEXT NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
          offering_id TEXT NOT NULL REFERENCES course_offerings(id) ON DELETE RESTRICT,
          course_order INTEGER NOT NULL CHECK (course_order BETWEEN 1 AND 20),
          course_name TEXT NOT NULL CHECK (length(trim(course_name)) > 0),
          division TEXT NOT NULL CHECK (length(trim(division)) > 0),
          cycle TEXT NOT NULL DEFAULT '',
          orientation TEXT NOT NULL DEFAULT '',
          shift TEXT NOT NULL CHECK (length(trim(shift)) > 0),
          enrollment_type TEXT NOT NULL CHECK (enrollment_type IN ('Ingresante', 'Reinscripción', 'Pase', 'Repitente')),
          status TEXT NOT NULL CHECK (status IN ('Confirmada', 'Pendiente', 'Baja', 'Egresado')),
          enrollment_date TEXT NOT NULL,
          doc_dni INTEGER NOT NULL DEFAULT 0 CHECK (doc_dni IN (0, 1)),
          doc_birth_cert INTEGER NOT NULL DEFAULT 0 CHECK (doc_birth_cert IN (0, 1)),
          doc_school_cert INTEGER NOT NULL DEFAULT 0 CHECK (doc_school_cert IN (0, 1)),
          doc_medical INTEGER NOT NULL DEFAULT 0 CHECK (doc_medical IN (0, 1)),
          doc_cuil INTEGER NOT NULL DEFAULT 0 CHECK (doc_cuil IN (0, 1)),
          doc_photo INTEGER NOT NULL DEFAULT 0 CHECK (doc_photo IN (0, 1)),
          is_repeater INTEGER NOT NULL DEFAULT 0 CHECK (is_repeater IN (0, 1)),
          observations TEXT NOT NULL DEFAULT '',
          student_dni TEXT NOT NULL,
          student_last_name TEXT NOT NULL,
          student_first_name TEXT NOT NULL,
          snapshot_address TEXT NOT NULL DEFAULT '',
          snapshot_locality TEXT NOT NULL DEFAULT '',
          snapshot_phone TEXT NOT NULL DEFAULT '',
          snapshot_guardian_name TEXT NOT NULL DEFAULT '',
          snapshot_guardian_relation TEXT NOT NULL DEFAULT '',
          snapshot_guardian_dni TEXT NOT NULL DEFAULT '',
          snapshot_guardian_phone TEXT NOT NULL DEFAULT '',
          created_by_uid TEXT NOT NULL,
          created_by_name TEXT NOT NULL DEFAULT '',
          updated_by_uid TEXT NOT NULL,
          updated_by_name TEXT NOT NULL DEFAULT '',
          last_modification_type TEXT NOT NULL DEFAULT 'Creación' CHECK (last_modification_type IN (
            'Creación',
            'Modificación de datos',
            'Cambio de curso',
            'Cambio de estado',
            'Baja lógica',
            'Cambio de institución'
          )),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (student_id, academic_year_id)
        );

        -- 8. AUDIT LOGS (Strictly append-only, immutable via triggers)
        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL CHECK (length(trim(institution_id)) > 0),
          action_type TEXT NOT NULL CHECK (action_type IN (
            'CREACION_INSCRIPCION',
            'MODIFICACION_INSCRIPCION',
            'BAJA_INSCRIPCION',
            'CAMBIO_CURSO',
            'CAMBIO_INSTITUCION',
            'GENERACION_PDF',
            'EXPORTACION_EXCEL',
            'CONFIGURACION',
            'GESTION_USUARIOS',
            'GESTION_INSTITUCION',
            'GESTION_CONTENIDOS',
            'AUTENTICACION',
            'RESPALDO'
          )),
          entity_type TEXT NOT NULL CHECK (length(trim(entity_type)) > 0),
          entity_id TEXT NOT NULL CHECK (length(trim(entity_id)) > 0),
          entity_label TEXT NOT NULL DEFAULT '',
          summary TEXT NOT NULL CHECK (length(trim(summary)) > 0),
          actor_uid TEXT NOT NULL CHECK (length(trim(actor_uid)) > 0),
          actor_name TEXT NOT NULL DEFAULT '',
          actor_email TEXT NOT NULL DEFAULT '',
          actor_role TEXT NOT NULL CHECK (actor_role IN (
            'ADMINISTRADOR_GENERAL',
            'ADMINISTRADOR_INSTITUCIONAL',
            'PERSONAL_ADMINISTRATIVO',
            'CONSULTA'
          )),
          created_at TEXT NOT NULL
        );

        -- 9. PLATFORM CONFIG (Assistant settings + local backup policy)
        CREATE TABLE IF NOT EXISTS platform_config (
          id TEXT PRIMARY KEY,
          assistant_name TEXT NOT NULL DEFAULT 'Asistente Virtual',
          welcome_message TEXT NOT NULL DEFAULT '',
          default_experience_level TEXT NOT NULL DEFAULT 'principiante' CHECK (default_experience_level IN ('principiante', 'intermedio', 'avanzado')),
          show_floating_button INTEGER NOT NULL DEFAULT 1 CHECK (show_floating_button IN (0, 1)),
          enable_contextual_help INTEGER NOT NULL DEFAULT 1 CHECK (enable_contextual_help IN (0, 1)),
          auto_backup_enabled INTEGER NOT NULL DEFAULT 1 CHECK (auto_backup_enabled IN (0, 1)),
          auto_backup_interval_hours INTEGER NOT NULL DEFAULT 24 CHECK (auto_backup_interval_hours BETWEEN 1 AND 720),
          auto_backup_retention_count INTEGER NOT NULL DEFAULT 15 CHECK (auto_backup_retention_count BETWEEN 1 AND 100),
          updated_by_uid TEXT NOT NULL DEFAULT '',
          updated_by_name TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );

        -- 10. HELP CONTENT (General and institutional knowledge base & tutorials)
        CREATE TABLE IF NOT EXISTS help_content (
          id TEXT PRIMARY KEY,
          scope TEXT NOT NULL CHECK (scope IN ('general', 'institucional')),
          institution_id TEXT NOT NULL DEFAULT 'GLOBAL',
          content_type TEXT NOT NULL CHECK (content_type IN (
            'articulo',
            'faq',
            'manual',
            'guia_rapida',
            'solucion_problemas',
            'tutorial'
          )),
          module TEXT NOT NULL,
          education_levels_json TEXT NOT NULL DEFAULT '[]',
          target_roles_json TEXT NOT NULL DEFAULT '[]',
          title TEXT NOT NULL CHECK (length(trim(title)) > 0),
          summary TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          objective TEXT NOT NULL DEFAULT '',
          prerequisites TEXT NOT NULL DEFAULT '',
          steps_json TEXT NOT NULL DEFAULT '[]',
          expected_result TEXT NOT NULL DEFAULT '',
          common_errors_json TEXT NOT NULL DEFAULT '[]',
          keywords_json TEXT NOT NULL DEFAULT '[]',
          active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
          is_built_in INTEGER NOT NULL DEFAULT 0 CHECK (is_built_in IN (0, 1)),
          tour_id TEXT,
          reference_preview_json TEXT,
          required_permission TEXT,
          updated_by_uid TEXT NOT NULL DEFAULT '',
          updated_by_name TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        -- 11. TUTORIAL PROGRESS
        CREATE TABLE IF NOT EXISTS tutorial_progress (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          institution_id TEXT NOT NULL DEFAULT 'GLOBAL',
          tutorial_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed')),
          completed_steps INTEGER NOT NULL DEFAULT 0 CHECK (completed_steps >= 0),
          total_steps INTEGER NOT NULL DEFAULT 0 CHECK (total_steps >= 0),
          completed_at TEXT,
          updated_at TEXT NOT NULL,
          UNIQUE (user_id, tutorial_id)
        );

        -- 12. BACKUP HISTORY
        CREATE TABLE IF NOT EXISTS backup_history (
          id TEXT PRIMARY KEY,
          file_name TEXT NOT NULL,
          file_path TEXT NOT NULL,
          backup_type TEXT NOT NULL CHECK (backup_type IN ('manual', 'automatic', 'pre_restore', 'restore')),
          size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
          sha256 TEXT NOT NULL DEFAULT '',
          integrity_status TEXT NOT NULL DEFAULT 'ok',
          notes TEXT NOT NULL DEFAULT '',
          created_by_uid TEXT NOT NULL DEFAULT '',
          created_by_name TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );

        -- =====================================================================
        -- INDEXES FOR FAST INSTITUTION-SCOPED QUERIES
        -- =====================================================================
        CREATE INDEX IF NOT EXISTS idx_users_institution ON users(institution_id);
        CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);
        CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
        CREATE INDEX IF NOT EXISTS idx_academic_years_inst_year ON academic_years(institution_id, year);
        CREATE INDEX IF NOT EXISTS idx_offerings_inst_year ON course_offerings(institution_id, academic_year_id, course_order);
        CREATE INDEX IF NOT EXISTS idx_offerings_shift ON course_offerings(institution_id, shift);
        CREATE INDEX IF NOT EXISTS idx_students_inst_name ON students(institution_id, last_name, first_name);
        CREATE INDEX IF NOT EXISTS idx_students_inst_dni ON students(institution_id, dni);
        CREATE INDEX IF NOT EXISTS idx_enrollments_inst_year ON enrollments(institution_id, year, course_order);
        CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id, year);
        CREATE INDEX IF NOT EXISTS idx_enrollments_offering ON enrollments(offering_id);
        CREATE INDEX IF NOT EXISTS idx_enrollments_shift ON enrollments(institution_id, year, shift);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_inst_created ON audit_logs(institution_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
        CREATE INDEX IF NOT EXISTS idx_help_content_scope_inst ON help_content(scope, institution_id, active);
        CREATE INDEX IF NOT EXISTS idx_tutorial_progress_user ON tutorial_progress(user_id);
        CREATE INDEX IF NOT EXISTS idx_backup_history_created ON backup_history(created_at DESC);

        -- =====================================================================
        -- TRIGGERS: STRICT IMMUTABILITY FOR AUDIT LOGS
        -- =====================================================================
        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
        BEFORE UPDATE ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'Los registros de auditoría son inmutables y no pueden modificarse.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
        BEFORE DELETE ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'Los registros de auditoría son inmutables y no pueden eliminarse.');
        END;

        -- =====================================================================
        -- TRIGGERS: IMMUTABLE CREATOR ON STUDENTS & ENROLLMENTS
        -- =====================================================================
        CREATE TRIGGER IF NOT EXISTS trg_students_immutable_creator
        BEFORE UPDATE ON students
        WHEN OLD.created_by_uid <> NEW.created_by_uid OR OLD.created_at <> NEW.created_at
        BEGIN
          SELECT RAISE(ABORT, 'El usuario creador y la fecha de creación del alumno son inmutables.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_enrollments_immutable_creator
        BEFORE UPDATE ON enrollments
        WHEN OLD.created_by_uid <> NEW.created_by_uid OR OLD.created_at <> NEW.created_at
        BEGIN
          SELECT RAISE(ABORT, 'El usuario creador y la fecha de creación de la inscripción son inmutables.');
        END;

        -- =====================================================================
        -- TRIGGERS: CROSS-INSTITUTION REFERENTIAL INTEGRITY
        -- =====================================================================
        CREATE TRIGGER IF NOT EXISTS trg_offerings_institution_match_insert
        BEFORE INSERT ON course_offerings
        WHEN (SELECT institution_id FROM academic_years WHERE id = NEW.academic_year_id) <> NEW.institution_id
        BEGIN
          SELECT RAISE(ABORT, 'La oferta educativa debe pertenecer a la misma institución que el ciclo lectivo.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_offerings_institution_match_update
        BEFORE UPDATE ON course_offerings
        WHEN (SELECT institution_id FROM academic_years WHERE id = NEW.academic_year_id) <> NEW.institution_id
        BEGIN
          SELECT RAISE(ABORT, 'La oferta educativa debe pertenecer a la misma institución que el ciclo lectivo.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_enrollments_institution_match_insert
        BEFORE INSERT ON enrollments
        WHEN (SELECT institution_id FROM students WHERE id = NEW.student_id) <> NEW.institution_id
          OR (SELECT institution_id FROM academic_years WHERE id = NEW.academic_year_id) <> NEW.institution_id
          OR (SELECT institution_id FROM course_offerings WHERE id = NEW.offering_id) <> NEW.institution_id
          OR (SELECT academic_year_id FROM course_offerings WHERE id = NEW.offering_id) <> NEW.academic_year_id
        BEGIN
          SELECT RAISE(ABORT, 'Inconsistencia institucional o de ciclo lectivo en la inscripción.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_enrollments_institution_match_update
        BEFORE UPDATE ON enrollments
        WHEN (SELECT institution_id FROM students WHERE id = NEW.student_id) <> NEW.institution_id
          OR (SELECT institution_id FROM academic_years WHERE id = NEW.academic_year_id) <> NEW.institution_id
          OR (SELECT institution_id FROM course_offerings WHERE id = NEW.offering_id) <> NEW.institution_id
          OR (SELECT academic_year_id FROM course_offerings WHERE id = NEW.offering_id) <> NEW.academic_year_id
        BEGIN
          SELECT RAISE(ABORT, 'Inconsistencia institucional o de ciclo lectivo al actualizar la inscripción.');
        END;
      `);

      // Seed default platform_config singleton row if absent
      const now = new Date().toISOString();
      db.prepare(
        `INSERT OR IGNORE INTO platform_config (
          id, assistant_name, welcome_message, default_experience_level,
          show_floating_button, enable_contextual_help,
          auto_backup_enabled, auto_backup_interval_hours, auto_backup_retention_count,
          updated_by_uid, updated_by_name, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'global',
        'Asistente Virtual',
        '¡Hola! Soy el Asistente Virtual de la plataforma de gestión escolar. Puedo guiarte paso a paso en cada módulo.',
        'principiante',
        1,
        1,
        1,
        24,
        15,
        'system',
        'Sistema Local',
        now
      );
    },
  },
];

export function runMigrations(db: DatabaseSync): { appliedVersions: number[]; currentVersion: number } {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const rows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number }>;
  const appliedSet = new Set(rows.map((r) => Number(r.version)));
  const appliedNow: number[] = [];

  for (const migration of MIGRATIONS) {
    if (appliedSet.has(migration.version)) {
      continue;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      migration.up(db);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString()
      );
      db.exec('COMMIT');
      appliedNow.push(migration.version);
      appliedSet.add(migration.version);
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if transaction already aborted
      }
      throw error;
    }
  }

  const currentVersion = appliedSet.size > 0 ? Math.max(...Array.from(appliedSet)) : 0;
  return { appliedVersions: appliedNow, currentVersion };
}

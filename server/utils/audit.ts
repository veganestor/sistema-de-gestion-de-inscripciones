import type { DatabaseSync } from 'node:sqlite';
import { FIELD_LIMITS, type UserRole } from '../../src/types/school.ts';
import { generateEntityId } from './crypto.ts';

export type LocalAuditActionType =
  | 'CREACION_INSCRIPCION'
  | 'MODIFICACION_INSCRIPCION'
  | 'BAJA_INSCRIPCION'
  | 'CAMBIO_CURSO'
  | 'CAMBIO_INSTITUCION'
  | 'GENERACION_PDF'
  | 'EXPORTACION_EXCEL'
  | 'CONFIGURACION'
  | 'GESTION_USUARIOS'
  | 'GESTION_INSTITUCION'
  | 'GESTION_CONTENIDOS'
  | 'AUTENTICACION'
  | 'RESPALDO';

export interface AuditActorInfo {
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
}

export interface InsertAuditLogParams {
  institutionId: string;
  actionType: LocalAuditActionType;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  actor: AuditActorInfo;
  createdAt?: string;
}

export interface LocalAuditLogDTO {
  id: string;
  institutionId: string;
  actionType: LocalAuditActionType;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  createdAt: string;
}

function clamp(val: string | undefined | null, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

/**
 * Inserts an immutable append-only audit log record into SQLite.
 * Protected at the database level by BEFORE UPDATE and BEFORE DELETE triggers.
 */
export function insertAuditLog(db: DatabaseSync, params: InsertAuditLogParams): LocalAuditLogDTO {
  const id = generateEntityId('log');
  const createdAt = params.createdAt || new Date().toISOString();
  const institutionId = clamp(params.institutionId, FIELD_LIMITS.id) || 'GLOBAL';
  const entityType = clamp(params.entityType, 40) || 'sistema';
  const entityId = clamp(params.entityId, FIELD_LIMITS.id) || 'general';
  const entityLabel = clamp(params.entityLabel, FIELD_LIMITS.auditLabel);
  const summary = clamp(params.summary, FIELD_LIMITS.auditSummary) || 'Operación registrada.';
  const actorUid = clamp(params.actor.uid, FIELD_LIMITS.id) || 'system';
  const actorName = clamp(params.actor.fullName, FIELD_LIMITS.name) || params.actor.email || 'Usuario';
  const actorEmail = clamp(params.actor.email.toLowerCase(), FIELD_LIMITS.email);

  db.prepare(
    `INSERT INTO audit_logs (
      id, institution_id, action_type, entity_type, entity_id,
      entity_label, summary, actor_uid, actor_name, actor_email,
      actor_role, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    institutionId,
    params.actionType,
    entityType,
    entityId,
    entityLabel,
    summary,
    actorUid,
    actorName,
    actorEmail,
    params.actor.role,
    createdAt
  );

  return {
    id,
    institutionId,
    actionType: params.actionType,
    entityType,
    entityId,
    entityLabel,
    summary,
    actorUid,
    actorName,
    actorEmail,
    actorRole: params.actor.role,
    createdAt,
  };
}

export function mapAuditLogRow(row: Record<string, unknown>): LocalAuditLogDTO {
  return {
    id: String(row.id),
    institutionId: String(row.institution_id),
    actionType: String(row.action_type) as LocalAuditActionType,
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    entityLabel: String(row.entity_label ?? ''),
    summary: String(row.summary),
    actorUid: String(row.actor_uid),
    actorName: String(row.actor_name ?? ''),
    actorEmail: String(row.actor_email ?? ''),
    actorRole: String(row.actor_role) as UserRole,
    createdAt: String(row.created_at),
  };
}

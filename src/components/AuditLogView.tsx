import { useMemo, useState } from 'react';
import { Download, Lock, Search, ShieldAlert } from 'lucide-react';
import { exportAuditLogsToExcel } from '../lib/excelExport';
import { formatTimestampAr } from '../lib/pdfFichaGenerator';
import { formatRoleLabel } from '../lib/tucumanTemplates';
import type { AuditActionType, AuditLogEntry, Institution } from '../types/school';

interface AuditLogViewProps {
  auditLogs: AuditLogEntry[];
  institution: Institution;
  onAuditExported?: (fileName: string, count: number) => void;
}

const ACTION_LABELS: Record<AuditActionType, string> = {
  CREACION_INSCRIPCION: 'Creación de inscripción',
  MODIFICACION_INSCRIPCION: 'Modificación de datos',
  BAJA_INSCRIPCION: 'Baja / Eliminación',
  CAMBIO_CURSO: 'Cambio de curso / división',
  CAMBIO_INSTITUCION: 'Pase / Cambio de institución',
  GENERACION_PDF: 'Generación de ficha PDF',
  EXPORTACION_EXCEL: 'Exportación a Excel',
  CONFIGURACION: 'Configuración académica',
  GESTION_USUARIOS: 'Gestión de usuarios',
  GESTION_INSTITUCION: 'Gestión institucional',
  GESTION_CONTENIDOS: 'Contenidos y asistente',
  AUTENTICACION: 'Inicio / Cierre de sesión y claves',
  RESPALDO: 'Copias de seguridad y restauración',
};

export function AuditLogView({ auditLogs, institution, onAuditExported }: AuditLogViewProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [actorFilter, setActorFilter] = useState<string>('ALL');

  const uniqueActors = useMemo(() => {
    const map = new Map<string, string>();
    for (const log of auditLogs) {
      if (!map.has(log.actorEmail)) {
        map.set(log.actorEmail, log.actorName);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [auditLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (actionFilter !== 'ALL' && log.actionType !== actionFilter) return false;
      if (actorFilter !== 'ALL' && log.actorEmail !== actorFilter) return false;
      if (!q) return true;
      return (
        log.entityLabel.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, search, actionFilter, actorFilter]);

  const handleExport = () => {
    const fileName = exportAuditLogsToExcel({
      auditLogs: filtered,
      institution,
    });
    onAuditExported?.(fileName, filtered.length);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Historial y Auditoría Administrativa
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Registro inmutable de altas, modificaciones, pases, fichas PDF, exportaciones y configuración de{' '}
            <strong className="text-slate-700 dark:text-slate-200">{institution.officialName}</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] hover:bg-[#0B2F56] rounded-md disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Exportar trazabilidad Excel ({filtered.length})
        </button>
      </div>

      {/* Immutability Notice */}
      <div className="p-3.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
        <Lock className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
        <span>
          <strong>Registro de solo lectura:</strong> Los eventos de auditoría se graban automáticamente en la base de datos SQLite local y están protegidos mediante disparadores de base de datos que impiden su edición o eliminación por cualquier usuario.
        </span>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por alumno, legajo, acción o usuario..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          aria-label="Filtrar por tipo de acción"
          className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
        >
          <option value="ALL">Todas las acciones ({auditLogs.length})</option>
          {(Object.keys(ACTION_LABELS) as AuditActionType[]).map((key) => (
            <option key={key} value={key}>
              {ACTION_LABELS[key]}
            </option>
          ))}
        </select>
        <select
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          aria-label="Filtrar por usuario responsable"
          className="px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
        >
          <option value="ALL">Todos los usuarios</option>
          {uniqueActors.map(([email, name]) => (
            <option key={email} value={email}>
              {name} ({email})
            </option>
          ))}
        </select>
      </div>

      {/* Audit Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-left text-[11px] uppercase text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 w-36">Fecha y Hora</th>
                <th className="py-2.5 px-3 w-44">Acción</th>
                <th className="py-2.5 px-3">Registro / Referencia</th>
                <th className="py-2.5 px-3">Detalle de la operación</th>
                <th className="py-2.5 px-4">Usuario responsable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {formatTimestampAr(log.createdAt) || 'Reciente'}
                  </td>
                  <td className="py-3 px-3 font-semibold text-[#0F3D6E] dark:text-sky-400">
                    {ACTION_LABELS[log.actionType] || log.actionType}
                  </td>
                  <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100">
                    {log.entityLabel || log.entityId}
                  </td>
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{log.summary}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{log.actorName}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatRoleLabel(log.actorRole)} · {log.actorEmail}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    <ShieldAlert className="w-6 h-6 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                    No se encontraron registros de auditoría para los filtros seleccionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

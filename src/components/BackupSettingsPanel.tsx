import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  createManualBackup,
  getBackupDownloadUrl,
  listBackups,
  restoreBackupById,
  restoreBackupFromFile,
  updateBackupConfig,
} from '../lib/apiClient';
import { formatTimestampAr } from '../lib/pdfFichaGenerator';
import type { BackupDatabaseInfo, BackupPolicyConfig, BackupRecord } from '../types/backup';
import type { AppUser } from '../types/school';

interface BackupSettingsPanelProps {
  actor: AppUser;
  onDatabaseRestored?: () => Promise<void>;
}

const BACKUP_TYPE_LABELS: Record<BackupRecord['backupType'], string> = {
  manual: 'Manual',
  automatic: 'Automático',
  pre_restore: 'Seguridad pre-restauración',
  restore: 'Restauración',
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupSettingsPanel({ actor, onDatabaseRestored }: BackupSettingsPanelProps) {
  const isGeneralAdmin = actor.role === 'ADMINISTRADOR_GENERAL';

  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [config, setConfig] = useState<BackupPolicyConfig>({
    autoBackupEnabled: true,
    autoBackupIntervalHours: 24,
    autoBackupRetentionCount: 15,
    updatedAt: null,
  });
  const [dbInfo, setDbInfo] = useState<BackupDatabaseInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [manualNotes, setManualNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Safe restore confirmation modal state
  const [restoreTarget, setRestoreTarget] = useState<
    | { mode: 'history'; backup: BackupRecord }
    | { mode: 'file'; fileName: string; fileBase64: string; sizeBytes: number }
    | null
  >(null);
  const [restoreConfirmInput, setRestoreConfirmInput] = useState('');
  const [restoring, setRestoring] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listBackups();
      setBackups(data.backups);
      setConfig(data.config);
      setDbInfo(data.dbInfo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo consultar el historial de respaldos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleCreateManualBackup = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const created = await createManualBackup(manualNotes.trim() || undefined);
      setManualNotes('');
      setFeedback(
        `Copia de seguridad «${created.fileName}» creada y verificada (${formatBytes(created.sizeBytes)} · integridad OK).`
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la copia de seguridad.');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!isGeneralAdmin) return;
    setSavingConfig(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateBackupConfig({
        autoBackupEnabled: config.autoBackupEnabled,
        autoBackupIntervalHours: config.autoBackupIntervalHours,
        autoBackupRetentionCount: config.autoBackupRetentionCount,
      });
      setConfig(updated);
      setFeedback('Política de respaldos automáticos actualizada correctamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración automática.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleUploadFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    if (file.size > 50 * 1024 * 1024) {
      setError('El archivo seleccionado excede el tamaño máximo permitido de 50 MB.');
      return;
    }

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          resolve(result.includes(',') ? result.split(',').pop() || '' : result);
        };
        reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
        reader.readAsDataURL(file);
      });

      setRestoreConfirmInput('');
      setRestoreTarget({
        mode: 'file',
        fileName: file.name,
        fileBase64: base64,
        sizeBytes: file.size,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error leyendo el archivo de respaldo.');
    }
  };

  const handleExecuteRestore = async (e: FormEvent) => {
    e.preventDefault();
    if (!restoreTarget || !isGeneralAdmin) return;
    if (restoreConfirmInput.trim().toUpperCase() !== 'RESTAURAR') {
      setError('Escribí exactamente la palabra RESTAURAR para confirmar la operación.');
      return;
    }

    setRestoring(true);
    setError(null);
    setFeedback(null);
    try {
      const result =
        restoreTarget.mode === 'history'
          ? await restoreBackupById(restoreTarget.backup.id, 'RESTAURAR')
          : await restoreBackupFromFile(restoreTarget.fileName, restoreTarget.fileBase64, 'RESTAURAR');

      setRestoreTarget(null);
      setRestoreConfirmInput('');
      setFeedback(
        `${result.message} Archivo previo guardado: ${result.preRestoreBackup.fileName}.`
      );
      await refresh();
      if (onDatabaseRestored) {
        await onDatabaseRestored();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la restauración.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live SQLite Engine Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#EEF4FA] dark:bg-sky-950/60 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-[#0F3D6E] dark:text-sky-400" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Motor Local SQLite y Copias de Seguridad
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Todas las copias utilizan instantáneas consistentes compatibles con modo WAL y validación automática{' '}
              <code className="font-mono text-[11px]">PRAGMA integrity_check</code> + firma SHA-256.
            </p>
            {dbInfo && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                <span>SQLite {dbInfo.sqliteVersion}</span>
                <span>Esquema v{dbInfo.schemaVersion}</span>
                <span>Modo {dbInfo.journalMode.toUpperCase()}</span>
                <span>Tamaño actual: {formatBytes(dbInfo.sizeBytes)}</span>
                <span>Carpeta: ./{dbInfo.backupsDirName}/</span>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {feedback && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Action Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Manual Backup Card */}
        <form
          onSubmit={handleCreateManualBackup}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Crear copia de seguridad manual
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Generá una copia íntegra de toda la base local en cualquier momento (ideal antes de cerrar un
            ciclo lectivo o realizar cambios masivos). Podés descargar el archivo{' '}
            <code className="font-mono">.sqlite</code> para guardarlo en un pendrive o disco externo.
          </p>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nota o motivo del respaldo (opcional)
            </label>
            <input
              type="text"
              maxLength={300}
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="Ej. Cierre de inscripciones febrero 2027"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] hover:bg-[#0B2F56] rounded-md disabled:opacity-50 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            {creating ? 'Generando y verificando copia...' : 'Crear copia de seguridad ahora'}
          </button>
        </form>

        {/* Automatic Backup Policy Card */}
        <form
          onSubmit={handleSaveConfig}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Respaldos automáticos programados
              </h3>
            </div>
            {!isGeneralAdmin && (
              <span className="text-[11px] text-slate-400">Solo Administrador General</span>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              disabled={!isGeneralAdmin}
              checked={config.autoBackupEnabled}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, autoBackupEnabled: e.target.checked }))
              }
              className="rounded border-slate-300"
            />
            <span>Activar copias de seguridad automáticas periódicas en segundo plano</span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Frecuencia (horas)
              </label>
              <input
                type="number"
                min={1}
                max={720}
                disabled={!isGeneralAdmin || !config.autoBackupEnabled}
                value={config.autoBackupIntervalHours}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    autoBackupIntervalHours: Math.max(1, Math.min(720, Number(e.target.value) || 24)),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Retención (máx. copias)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                disabled={!isGeneralAdmin || !config.autoBackupEnabled}
                value={config.autoBackupRetentionCount}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    autoBackupRetentionCount: Math.max(1, Math.min(100, Number(e.target.value) || 15)),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md disabled:opacity-50"
              />
            </div>
          </div>

          {isGeneralAdmin && (
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] hover:bg-[#0B2F56] rounded-md disabled:opacity-50 transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              {savingConfig ? 'Guardando...' : 'Guardar política automática'}
            </button>
          )}
        </form>
      </div>

      {/* External File Restore Panel (General Admin Only) */}
      {isGeneralAdmin && (
        <div className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-950 dark:text-amber-200">
              <RotateCcw className="w-4 h-4 text-amber-700 dark:text-amber-400" />
              Restaurar desde archivo externo (.sqlite)
            </div>
            <p className="text-xs text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
              Antes de aplicar cualquier restauración, el sistema verifica que el archivo sea una base
              SQLite íntegra con todas las tablas escolares y genera automáticamente una copia de
              seguridad previa de los datos actuales.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-amber-950 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-md hover:bg-amber-100/60 dark:hover:bg-amber-900/40 cursor-pointer transition-colors whitespace-nowrap">
            <Upload className="w-4 h-4" />
            Seleccionar archivo .sqlite
            <input
              type="file"
              accept=".sqlite,.sqlite3,.db"
              onChange={handleUploadFileSelected}
              className="hidden"
            />
          </label>
        </div>
      )}

      {/* Backup History Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Historial de copias de seguridad y restauraciones ({backups.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Almacenadas localmente en disco
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-left text-[11px] uppercase text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Fecha y hora</th>
                <th className="py-2.5 px-3">Archivo y notas</th>
                <th className="py-2.5 px-3">Tipo</th>
                <th className="py-2.5 px-3">Tamaño / Integridad</th>
                <th className="py-2.5 px-3">Responsable</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {backups.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatTimestampAr(b.createdAt) || b.createdAt}
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-mono font-medium text-slate-900 dark:text-slate-100 break-all">
                      {b.fileName}
                    </div>
                    {b.notes && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {b.notes}
                      </div>
                    )}
                    {b.sha256 && (
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        SHA-256: {b.sha256.slice(0, 16)}…
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className="font-medium text-[#0F3D6E] dark:text-sky-400">
                      {BACKUP_TYPE_LABELS[b.backupType] || b.backupType}
                    </span>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-mono text-slate-700 dark:text-slate-300">
                      {formatBytes(b.sizeBytes)}
                    </div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {b.integrityStatus === 'ok' ? 'Integridad OK' : b.integrityStatus}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                    {b.createdByName || 'Sistema'}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                    {b.fileExists && b.backupType !== 'restore' ? (
                      <>
                        <a
                          href={getBackupDownloadUrl(b.id)}
                          download={b.fileName}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0F3D6E] dark:text-sky-400 hover:underline"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Descargar
                        </a>
                        {isGeneralAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreConfirmInput('');
                              setError(null);
                              setRestoreTarget({ mode: 'history', backup: b });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restaurar
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        {b.backupType === 'restore' ? 'Evento registrado' : 'Archivo depurado'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && backups.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Todavía no se registraron copias de seguridad. Hacé clic en «Crear copia de seguridad ahora» para generar el primer respaldo verificado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Explicit Safe Restore Confirmation Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-amber-50/70 dark:bg-amber-950/30">
              <div className="flex items-center gap-2 text-amber-950 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-bold">Confirmar restauración de base de datos</h3>
              </div>
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                disabled={restoring}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleExecuteRestore} className="p-5 space-y-4">
              <div className="text-xs text-slate-700 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>
                  Estás por reemplazar la base de datos SQLite activa con el respaldo:
                </p>
                <div className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-md font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                  {restoreTarget.mode === 'history'
                    ? restoreTarget.backup.fileName
                    : `${restoreTarget.fileName} (${formatBytes(restoreTarget.sizeBytes)})`}
                </div>
                <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                  <li>Se validará la integridad SQLite y el esquema antes de aplicar el cambio.</li>
                  <li>Se creará automáticamente una copia de seguridad previa de la base actual.</li>
                  <li>Todos los cambios posteriores a la fecha del respaldo seleccionado serán revertidos.</li>
                </ul>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Para confirmar, escribí exactamente <code className="font-mono text-amber-700 dark:text-amber-400">RESTAURAR</code>:
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={restoreConfirmInput}
                  onChange={(e) => setRestoreConfirmInput(e.target.value)}
                  placeholder="RESTAURAR"
                  className="w-full px-3 py-2 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-amber-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => setRestoreTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={restoring || restoreConfirmInput.trim().toUpperCase() !== 'RESTAURAR'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md disabled:opacity-40 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {restoring ? 'Verificando y restaurando...' : 'Confirmar restauración'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

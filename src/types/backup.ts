export interface BackupRecord {
  id: string;
  fileName: string;
  backupType: 'manual' | 'automatic' | 'pre_restore' | 'restore';
  sizeBytes: number;
  sha256: string;
  integrityStatus: string;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
  fileExists: boolean;
}

export interface BackupPolicyConfig {
  autoBackupEnabled: boolean;
  autoBackupIntervalHours: number;
  autoBackupRetentionCount: number;
  updatedAt: string | null;
}

export interface BackupDatabaseInfo {
  sqliteVersion: string;
  schemaVersion: number;
  journalMode: string;
  sizeBytes: number;
  backupsDirName: string;
}

export interface BackupListResponse {
  backups: BackupRecord[];
  config: BackupPolicyConfig;
  dbInfo: BackupDatabaseInfo;
}

export interface RestoreBackupResponse {
  ok: boolean;
  restoredFrom: string;
  preRestoreBackup: BackupRecord;
  message: string;
}

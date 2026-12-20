import type {
  BackupListResponse,
  BackupPolicyConfig,
  BackupRecord,
  RestoreBackupResponse,
} from '../types/backup';
import type { AppUser } from '../types/school';

export class ApiClientError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(message: string, status = 500, code = 'API_ERROR', retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const method = (options.method || 'GET').toUpperCase();
  const isCacheableRead = method === 'GET' || method === 'HEAD';

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
      ...(isCacheableRead ? { cache: options.cache ?? 'no-store' } : {}),
    });
  } catch {
    throw new ApiClientError(
      'No se pudo conectar con el servidor local. Verificá que la aplicación esté en ejecución.',
      0,
      'NETWORK_ERROR'
    );
  }

  let payload: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  } else {
    const text = await response.text().catch(() => '');
    payload = text ? { error: text } : null;
  }

  if (!response.ok) {
    const errObj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const message =
      (typeof errObj.error === 'string' && errObj.error.trim()) ||
      (typeof errObj.message === 'string' && errObj.message.trim()) ||
      `Error del servidor local (HTTP ${response.status}).`;
    const code = typeof errObj.code === 'string' ? errObj.code : `HTTP_${response.status}`;
    const retryAfterSeconds =
      typeof errObj.retryAfterSeconds === 'number' ? errObj.retryAfterSeconds : undefined;
    throw new ApiClientError(message, response.status, code, retryAfterSeconds);
  }

  return payload as T;
}

// ============================================================================
// LOCAL AUTHENTICATION API
// ============================================================================

export interface AuthStatusResponse {
  initialized: boolean;
  requiresSetup: boolean;
  authenticated: boolean;
  user: AppUser | null;
  sessionExpiresAt: string | null;
}

export interface AuthSessionResponse {
  user: AppUser;
  sessionExpiresAt: string;
}

export async function getAuthStatus(): Promise<AuthStatusResponse> {
  return apiFetch<AuthStatusResponse>('/api/auth/status', { method: 'GET', cache: 'no-store' });
}

export async function setupInitialAdmin(params: {
  fullName: string;
  username: string;
  email?: string;
  jobTitle?: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function loginLocal(username: string, password: string): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function getCurrentUserSession(): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/api/auth/me', { method: 'GET', cache: 'no-store' });
}

export async function logoutLocal(): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; message: string }> {
  return apiFetch<{ ok: boolean; message: string }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

// ============================================================================
// LOCAL BACKUP & RECOVERY API
// ============================================================================

export async function listBackups(): Promise<BackupListResponse> {
  return apiFetch<BackupListResponse>('/api/local/backups', { method: 'GET', cache: 'no-store' });
}

export async function createManualBackup(notes?: string): Promise<BackupRecord> {
  const res = await apiFetch<{ backup: BackupRecord }>('/api/local/backups', {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });
  return res.backup;
}

export async function updateBackupConfig(params: {
  autoBackupEnabled: boolean;
  autoBackupIntervalHours: number;
  autoBackupRetentionCount: number;
}): Promise<BackupPolicyConfig> {
  const res = await apiFetch<{ config: BackupPolicyConfig }>('/api/local/backups/config', {
    method: 'PUT',
    body: JSON.stringify(params),
  });
  return res.config;
}

export async function restoreBackupById(
  backupId: string,
  confirmText: string
): Promise<RestoreBackupResponse> {
  return apiFetch<RestoreBackupResponse>('/api/local/backups/restore', {
    method: 'POST',
    body: JSON.stringify({ backupId, confirmText }),
  });
}

export async function restoreBackupFromFile(
  fileName: string,
  fileBase64: string,
  confirmText: string
): Promise<RestoreBackupResponse> {
  return apiFetch<RestoreBackupResponse>('/api/local/backups/restore', {
    method: 'POST',
    body: JSON.stringify({ fileName, fileBase64, confirmText }),
  });
}

export function getBackupDownloadUrl(backupId: string): string {
  return `/api/local/backups/${encodeURIComponent(backupId)}/download`;
}

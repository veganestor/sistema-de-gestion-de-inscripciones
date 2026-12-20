import type { AppUser, Institution } from '../types/school';

export const LEGACY_ACTIVE_INST_STORAGE_KEY = 'tucuman_active_inst';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StoredInstitutionLookup {
  institutionId: string;
  source: 'user' | 'legacy' | 'none';
}

export interface InstitutionResolutionResult {
  authorizedInstitutions: Institution[];
  selectedInstitution: Institution | null;
  selectedInstitutionId: string;
  resolutionSource:
    | 'preferred'
    | 'current'
    | 'saved_valid'
    | 'fallback_assigned'
    | 'fallback_first_authorized'
    | 'none';
  fallbackNotice: string | null;
}

export function getUserInstitutionStorageKey(uid: string): string {
  return `${LEGACY_ACTIVE_INST_STORAGE_KEY}:${uid}`;
}

/**
 * Verifies client-side institutional authorization matching backend multi-institutional isolation.
 * Backend SQLite endpoints remain the authoritative security boundary.
 */
export function isUserAuthorizedForInstitution(user: AppUser, institution: Institution): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.role === 'ADMINISTRADOR_GENERAL') return true;
  return Boolean(user.institutionId && user.institutionId === institution.id);
}

export function readStoredInstitutionId(
  user: AppUser,
  storage?: StorageLike | null
): StoredInstitutionLookup {
  if (!storage || !user?.uid) {
    return { institutionId: '', source: 'none' };
  }
  try {
    const perUser = (storage.getItem(getUserInstitutionStorageKey(user.uid)) || '').trim();
    if (perUser) {
      return { institutionId: perUser, source: 'user' };
    }
    const legacy = (storage.getItem(LEGACY_ACTIVE_INST_STORAGE_KEY) || '').trim();
    if (legacy) {
      return { institutionId: legacy, source: 'legacy' };
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return { institutionId: '', source: 'none' };
}

export function persistUserActiveInstitution(
  user: AppUser,
  institutionId: string,
  storage?: StorageLike | null
): void {
  if (!storage || !user?.uid) return;
  try {
    const key = getUserInstitutionStorageKey(user.uid);
    if (institutionId) {
      storage.setItem(key, institutionId);
    } else {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage write errors
  }
}

/**
 * Resolves the active institution for an authenticated user without altering
 * multi-institutional isolation:
 * 1. Filters the institution list strictly to institutions the user is authorized to access.
 * 2. Honors an explicit valid `preferredInstId` (e.g., newly created or explicitly selected).
 * 3. Preserves a valid `currentInstitutionId` when still authorized.
 * 4. Recovers the user's last saved institution if it still exists and the user is authorized.
 * 5. If the saved institution no longer exists or is no longer authorized, falls back to an
 *    authorized institution (preferring `user.institutionId`) and emits a clear Spanish notice.
 */
export function resolveActiveInstitutionForUser(params: {
  user: AppUser;
  institutions: Institution[];
  preferredInstId?: string;
  currentInstitutionId?: string;
  storage?: StorageLike | null;
}): InstitutionResolutionResult {
  const { user, institutions, preferredInstId, currentInstitutionId, storage } = params;

  const authorizedInstitutions = institutions.filter((inst) =>
    isUserAuthorizedForInstitution(user, inst)
  );
  const findAuthorized = (id?: string) =>
    id ? authorizedInstitutions.find((inst) => inst.id === id) || null : null;

  const stored = readStoredInstitutionId(user, storage);

  if (authorizedInstitutions.length === 0) {
    persistUserActiveInstitution(user, '', storage);
    const fallbackNotice = stored.institutionId
      ? 'La última institución guardada ya no existe o no contás con permisos para acceder a ella, y actualmente no hay establecimientos autorizados asignados a tu cuenta.'
      : null;

    return {
      authorizedInstitutions: [],
      selectedInstitution: null,
      selectedInstitutionId: '',
      resolutionSource: 'none',
      fallbackNotice,
    };
  }

  // 1. Explicit preferred institution (only if authorized)
  const preferredMatch = findAuthorized(preferredInstId);
  if (preferredMatch) {
    persistUserActiveInstitution(user, preferredMatch.id, storage);
    return {
      authorizedInstitutions,
      selectedInstitution: preferredMatch,
      selectedInstitutionId: preferredMatch.id,
      resolutionSource: 'preferred',
      fallbackNotice: null,
    };
  }

  // 2. Currently active in-memory institution (only if authorized)
  const currentMatch = findAuthorized(currentInstitutionId);
  if (currentMatch) {
    persistUserActiveInstitution(user, currentMatch.id, storage);
    return {
      authorizedInstitutions,
      selectedInstitution: currentMatch,
      selectedInstitutionId: currentMatch.id,
      resolutionSource: 'current',
      fallbackNotice: null,
    };
  }

  // 3. Last saved institution for this user (strictly verified against authorized list)
  const savedMatch = findAuthorized(stored.institutionId);
  if (savedMatch) {
    persistUserActiveInstitution(user, savedMatch.id, storage);
    return {
      authorizedInstitutions,
      selectedInstitution: savedMatch,
      selectedInstitutionId: savedMatch.id,
      resolutionSource: 'saved_valid',
      fallbackNotice: null,
    };
  }

  // 4. Fallback to an authorized institution (preferring user's assigned institutionId)
  const assignedMatch = findAuthorized(user.institutionId);
  const selected = assignedMatch || authorizedInstitutions[0];
  persistUserActiveInstitution(user, selected.id, storage);

  let fallbackNotice: string | null = null;
  if (stored.institutionId) {
    const isPermissionMismatch =
      user.role !== 'ADMINISTRADOR_GENERAL' &&
      Boolean(user.institutionId) &&
      stored.institutionId !== user.institutionId;

    fallbackNotice = isPermissionMismatch
      ? `No contás con permisos para acceder a la última institución guardada. Se seleccionó automáticamente tu establecimiento autorizado: «${selected.officialName}».`
      : `La última institución guardada ya no existe o no tenés autorización para acceder a ella. Se seleccionó automáticamente «${selected.officialName}».`;
  } else if (preferredInstId) {
    fallbackNotice = `No tenés autorización para acceder a la institución solicitada o ya no existe. Se seleccionó automáticamente «${selected.officialName}».`;
  }

  return {
    authorizedInstitutions,
    selectedInstitution: selected,
    selectedInstitutionId: selected.id,
    resolutionSource: assignedMatch ? 'fallback_assigned' : 'fallback_first_authorized',
    fallbackNotice,
  };
}

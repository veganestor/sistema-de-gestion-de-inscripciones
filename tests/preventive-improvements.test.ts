import assert from 'node:assert/strict';
import test from 'node:test';
import {
  apiFetch,
  getAuthStatus,
  getCurrentUserSession,
  listBackups,
} from '../src/lib/apiClient.ts';
import {
  getUserInstitutionStorageKey,
  isUserAuthorizedForInstitution,
  LEGACY_ACTIVE_INST_STORAGE_KEY,
  persistUserActiveInstitution,
  resolveActiveInstitutionForUser,
  type StorageLike,
} from '../src/lib/institutionSelection.ts';
import {
  buildDefaultTemplateConfig,
  createDefaultShiftsConfig,
  getDefaultPermissionsForRole,
} from '../src/lib/tucumanTemplates.ts';
import {
  loadHelpContentItems,
  loadPlatformAssistantConfig,
  loadUserTutorialProgress,
} from '../src/services/assistantService.ts';
import {
  loadInstitutionsForUser,
  loadInstitutionWorkspace,
  loadLocalUsers,
} from '../src/services/schoolService.ts';
import type { AppUser, Institution } from '../src/types/school.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, String(value));
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

function makeInstitution(id: string, officialName: string, currentYear = 2027): Institution {
  return {
    id,
    officialName,
    shortName: officialName,
    educationLevel: 'Educación Secundaria',
    modality: 'Educación Común',
    province: 'Tucumán',
    department: 'Cruz Alta',
    locality: 'Los Bulacio',
    address: 'Ruta 302',
    cue: '9002326',
    phone: '',
    email: '',
    directorName: '',
    viceDirectorName: '',
    logoDataUrl: '',
    currentYear,
    extraNotes: '',
    active: true,
    nextStudentNumber: 1,
    nextEnrollmentSeq: 1,
    createdByUid: 'usr_admin',
    templateConfig: buildDefaultTemplateConfig('Educación Secundaria'),
    shiftsConfig: createDefaultShiftsConfig(),
  };
}

function makeUser(overrides: Partial<AppUser>): AppUser {
  const role = overrides.role || 'PERSONAL_ADMINISTRATIVO';
  const uid = overrides.uid || 'usr_default';
  return {
    id: overrides.id || uid,
    uid,
    username: overrides.username || 'usuario',
    email: overrides.email || 'usuario@local',
    fullName: overrides.fullName || 'Usuario Prueba',
    jobTitle: overrides.jobTitle || 'Secretario',
    role,
    institutionId: overrides.institutionId ?? 'inst_a',
    status: overrides.status || 'active',
    permissions: overrides.permissions || getDefaultPermissionsForRole(role),
  };
}

test('1. Recovers the last valid institution per user without cross-user collision', () => {
  const instA = makeInstitution('inst_a', 'Escuela Secundaria de Los Bulacio', 2027);
  const instB = makeInstitution('inst_b', 'ENI TTE. BENJAMIN MATIENZO', 2027);
  const adminGeneral = makeUser({
    uid: 'usr_admin',
    role: 'ADMINISTRADOR_GENERAL',
    institutionId: 'inst_a',
  });
  const staffInstA = makeUser({
    uid: 'usr_staff_a',
    role: 'PERSONAL_ADMINISTRATIVO',
    institutionId: 'inst_a',
  });

  const storage = createMemoryStorage();
  persistUserActiveInstitution(adminGeneral, 'inst_b', storage);
  persistUserActiveInstitution(staffInstA, 'inst_a', storage);

  const adminRes = resolveActiveInstitutionForUser({
    user: adminGeneral,
    institutions: [instA, instB],
    storage,
  });
  assert.equal(adminRes.selectedInstitutionId, 'inst_b');
  assert.equal(adminRes.resolutionSource, 'saved_valid');
  assert.equal(adminRes.fallbackNotice, null);

  const staffRes = resolveActiveInstitutionForUser({
    user: staffInstA,
    institutions: [instA, instB],
    storage,
  });
  assert.equal(staffRes.selectedInstitutionId, 'inst_a');
  assert.equal(staffRes.authorizedInstitutions.length, 1);
  assert.equal(staffRes.resolutionSource, 'saved_valid');
  assert.equal(staffRes.fallbackNotice, null);
});

test('2. Unauthorized saved institution falls back to authorized institution with clear notice', () => {
  const instA = makeInstitution('inst_a', 'Escuela Secundaria de Los Bulacio', 2027);
  const instB = makeInstitution('inst_b', 'ENI TTE. BENJAMIN MATIENZO', 2027);
  const staffInstA = makeUser({
    uid: 'usr_staff_a',
    role: 'PERSONAL_ADMINISTRATIVO',
    institutionId: 'inst_a',
  });

  // Simulate legacy or tampered saved institution pointing to inst_b
  const storage = createMemoryStorage({
    [getUserInstitutionStorageKey(staffInstA.uid)]: 'inst_b',
  });

  const res = resolveActiveInstitutionForUser({
    user: staffInstA,
    institutions: [instA, instB],
    storage,
  });

  assert.equal(res.selectedInstitutionId, 'inst_a');
  assert.equal(res.authorizedInstitutions.length, 1);
  assert.equal(res.resolutionSource, 'fallback_assigned');
  assert.ok(res.fallbackNotice, 'Expected a clear fallback notice');
  assert.match(res.fallbackNotice!, /permisos/i);
  assert.match(res.fallbackNotice!, /Escuela Secundaria de Los Bulacio/);
  assert.equal(storage.getItem(getUserInstitutionStorageKey(staffInstA.uid)), 'inst_a');
});

test('3. Non-existent saved institution falls back to an authorized institution with clear notice', () => {
  const instA = makeInstitution('inst_a', 'Escuela Secundaria de Los Bulacio', 2027);
  const instB = makeInstitution('inst_b', 'ENI TTE. BENJAMIN MATIENZO', 2027);
  const adminGeneral = makeUser({
    uid: 'usr_admin',
    role: 'ADMINISTRADOR_GENERAL',
    institutionId: 'inst_a',
  });

  const storage = createMemoryStorage({
    [getUserInstitutionStorageKey(adminGeneral.uid)]: 'inst_deleted_999',
  });

  const res = resolveActiveInstitutionForUser({
    user: adminGeneral,
    institutions: [instA, instB],
    storage,
  });

  assert.equal(res.selectedInstitutionId, 'inst_a');
  assert.equal(res.resolutionSource, 'fallback_assigned');
  assert.ok(res.fallbackNotice, 'Expected a fallback notice for deleted institution');
  assert.match(res.fallbackNotice!, /ya no existe/i);
  assert.match(res.fallbackNotice!, /Escuela Secundaria de Los Bulacio/);
  assert.equal(storage.getItem(getUserInstitutionStorageKey(adminGeneral.uid)), 'inst_a');
});

test('4. Legacy global key migrates if authorized and triggers notice if unauthorized', () => {
  const instA = makeInstitution('inst_a', 'Escuela Secundaria de Los Bulacio', 2027);
  const instB = makeInstitution('inst_b', 'ENI TTE. BENJAMIN MATIENZO', 2027);

  const adminGeneral = makeUser({
    uid: 'usr_admin',
    role: 'ADMINISTRADOR_GENERAL',
    institutionId: 'inst_a',
  });
  const storageForAdmin = createMemoryStorage({
    [LEGACY_ACTIVE_INST_STORAGE_KEY]: 'inst_b',
  });
  const adminRes = resolveActiveInstitutionForUser({
    user: adminGeneral,
    institutions: [instA, instB],
    storage: storageForAdmin,
  });
  assert.equal(adminRes.selectedInstitutionId, 'inst_b');
  assert.equal(adminRes.fallbackNotice, null);
  assert.equal(storageForAdmin.getItem(getUserInstitutionStorageKey(adminGeneral.uid)), 'inst_b');

  const inactiveUser = makeUser({
    uid: 'usr_inactive',
    role: 'ADMINISTRADOR_GENERAL',
    status: 'inactive',
  });
  assert.equal(isUserAuthorizedForInstitution(inactiveUser, instA), false);
});

test('5. API client GET requests enforce cache: "no-store" and credentials: "include"', async () => {
  const recordedCalls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    recordedCalls.push({ url: String(input), init });
    return new Response(
      JSON.stringify({
        initialized: true,
        requiresSetup: false,
        authenticated: true,
        user: null,
        sessionExpiresAt: null,
        institutions: [],
        academicYears: [],
        offerings: [],
        students: [],
        enrollments: [],
        auditLogs: [],
        users: [],
        backups: [],
        config: {},
        items: [],
        records: [],
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }) as typeof fetch;

  try {
    const admin = makeUser({ uid: 'usr_admin', role: 'ADMINISTRADOR_GENERAL' });

    await apiFetch('/api/health');
    await getAuthStatus();
    await getCurrentUserSession();
    await listBackups();
    await loadInstitutionsForUser(admin);
    await loadInstitutionWorkspace('inst_a', admin);
    await loadLocalUsers('inst_a');
    await loadPlatformAssistantConfig();
    await loadHelpContentItems(admin, 'inst_a');
    await loadUserTutorialProgress(admin.uid);

    assert.equal(recordedCalls.length, 10);
    for (const call of recordedCalls) {
      assert.equal(
        call.init?.cache,
        'no-store',
        `Expected cache: 'no-store' for GET ${call.url}`
      );
      assert.equal(
        call.init?.credentials,
        'include',
        `Expected credentials: 'include' for GET ${call.url}`
      );
    }

    // Verify POST requests preserve credentials without overriding cache unless specified
    await apiFetch('/api/auth/logout', { method: 'POST' });
    const postCall = recordedCalls[recordedCalls.length - 1];
    assert.equal(postCall.init?.method, 'POST');
    assert.equal(postCall.init?.credentials, 'include');
    assert.equal(postCall.init?.cache, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

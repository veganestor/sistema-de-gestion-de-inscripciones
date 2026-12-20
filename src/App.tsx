import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  ClipboardList,
  Compass,
  FileSpreadsheet,
  FileText,
  HardDrive,
  HelpCircle,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AuditLogView } from './components/AuditLogView';
import { AuthGate } from './components/AuthGate';
import { BulkPdfView } from './components/BulkPdfView';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { ComparisonView } from './components/ComparisonView';
import { DashboardView } from './components/DashboardView';
import { EnrollmentModal } from './components/EnrollmentModal';
import { EnrollmentsView } from './components/EnrollmentsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExcelExportView } from './components/ExcelExportView';
import { FichaPdfPreviewModal } from './components/FichaPdfPreviewModal';
import { HelpCenterView } from './components/HelpCenterView';
import { InstitutionsView } from './components/InstitutionsView';
import { InteractiveTourOverlay } from './components/InteractiveTourOverlay';
import { SettingsView } from './components/SettingsView';
import { SetupWizard } from './components/SetupWizard';
import { StudentsView } from './components/StudentsView';
import { UsersView } from './components/UsersView';
import { VirtualAssistantWidget } from './components/VirtualAssistantWidget';
import { INTERACTIVE_TOURS } from './data/interactiveTours';
import {
  BUILT_IN_KNOWLEDGE_BASE,
  canUserAccessHelpItem,
} from './data/knowledgeBase';
import {
  getAuthStatus,
  getCurrentUserSession,
  logoutLocal,
} from './lib/apiClient';
import {
  isUserAuthorizedForInstitution,
  persistUserActiveInstitution,
  resolveActiveInstitutionForUser,
} from './lib/institutionSelection';
import { formatRoleLabel, INITIAL_BOOTSTRAP_YEAR } from './lib/tucumanTemplates';
import {
  buildDefaultAssistantConfig,
  loadHelpContentItems,
  loadPlatformAssistantConfig,
  loadUserTutorialProgress,
  saveTutorialProgress,
} from './services/assistantService';
import type {
  HelpContentItem,
  InteractiveTourDefinition,
  PlatformAssistantConfig,
  TutorialProgressRecord,
} from './types/assistant';
import {
  copyOfferingsToYear,
  createAcademicYear,
  createCourseOffering,
  createNewStudentAndEnrollment,
  deleteCourseOffering,
  deleteEnrollment,
  loadInstitutionsForUser,
  loadInstitutionWorkspace,
  loadSampleMultiYearDemo,
  logDocumentActivity,
  reenrollExistingStudent,
  transferEnrollmentToInstitution,
  updateAcademicYear,
  updateCourseOffering,
  updateEnrollmentPlacement,
  updateInstitution,
  updateStudentProfile,
  type WorkspaceSnapshot,
} from './services/schoolService';
import type {
  AcademicYear,
  AppSection,
  AppUser,
  CourseOffering,
  Enrollment,
  EnrollmentFormInput,
  Institution,
  SchoolShift,
  Student,
  StudentFormInput,
} from './types/school';

const THEME_STORAGE_KEY = 'tucuman_theme';

interface NavItemDef {
  id: AppSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'operacion' | 'administracion';
}

const ALL_NAV_ITEMS: NavItemDef[] = [
  { id: 'dashboard', label: 'Panel principal', icon: LayoutDashboard, group: 'operacion' },
  { id: 'enrollments', label: 'Inscripciones', icon: ClipboardList, group: 'operacion' },
  { id: 'students', label: 'Alumnos e historial', icon: Users, group: 'operacion' },
  { id: 'pdf', label: 'Fichas PDF', icon: FileText, group: 'operacion' },
  { id: 'comparison', label: 'Comparativa anual', icon: BarChart3, group: 'operacion' },
  { id: 'export', label: 'Exportar a Excel', icon: FileSpreadsheet, group: 'operacion' },
  { id: 'settings', label: 'Ciclos y oferta', icon: Settings, group: 'administracion' },
  { id: 'institutions', label: 'Instituciones', icon: Building2, group: 'administracion' },
  { id: 'users', label: 'Usuarios y roles', icon: ShieldCheck, group: 'administracion' },
  { id: 'audit', label: 'Auditoría', icon: History, group: 'administracion' },
  { id: 'help', label: 'Centro de ayuda', icon: HelpCircle, group: 'operacion' },
];

const EMPTY_WORKSPACE: WorkspaceSnapshot = {
  academicYears: [],
  offerings: [],
  students: [],
  enrollments: [],
  auditLogs: [],
};

function readInitialDarkMode(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage read errors in restricted iframes
  }
  return false;
}

function WorkspaceShell() {
  const [darkMode, setDarkMode] = useState<boolean>(readInitialDarkMode);

  // Local SQLite Auth & RBAC session state
  const [authReady, setAuthReady] = useState(false);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [accessStatus, setAccessStatus] = useState<'unauthorized' | 'inactive' | null>(null);
  const [accessEmail, setAccessEmail] = useState<string>('');
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  // Multi-institutional state
  const [institutionsReady, setInstitutionsReady] = useState(false);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [activeInstitutionId, setActiveInstitutionId] = useState<string>('');
  const [institutionNotice, setInstitutionNotice] = useState<string | null>(null);
  const [showNewInstWizard, setShowNewInstWizard] = useState(false);

  // Active institution workspace state
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(EMPTY_WORKSPACE);

  const [section, setSection] = useState<AppSection>('dashboard');
  const [settingsInitialTab, setSettingsInitialTab] = useState<'years' | 'offerings' | 'backups'>(
    'years'
  );
  const [selectedYear, setSelectedYear] = useState<number>(INITIAL_BOOTSTRAP_YEAR);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [focusedStudentId, setFocusedStudentId] = useState<string | null>(null);

  // Enrollment modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEnrollment, setEditingEnrollment] = useState<Enrollment | null>(null);
  const [preselectedStudent, setPreselectedStudent] = useState<Student | null>(null);

  // PDF Preview Modal state (resolves live data from workspace)
  const [previewEnrollmentId, setPreviewEnrollmentId] = useState<string | null>(null);

  const [loadingDemo, setLoadingDemo] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  // Virtual Assistant, Help Center & Interactive Tours state
  const [assistantConfig, setAssistantConfig] = useState<PlatformAssistantConfig>(
    buildDefaultAssistantConfig
  );
  const [customHelpItems, setCustomHelpItems] = useState<HelpContentItem[]>([]);
  const [tutorialProgress, setTutorialProgress] = useState<TutorialProgressRecord[]>([]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [pendingAssistantPrompt, setPendingAssistantPrompt] = useState<{
    id: number;
    prompt: string;
    isContextualGuide?: boolean;
  } | null>(null);
  const [focusedHelpItemId, setFocusedHelpItemId] = useState<string | null>(null);
  const [activeTour, setActiveTour] = useState<InteractiveTourDefinition | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  // Apply Light/Dark mode class to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors
    }
  }, [darkMode]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
    }, 4500);
  }, []);

  const activeInstitution = useMemo(
    () => institutions.find((i) => i.id === activeInstitutionId) || institutions[0] || null,
    [institutions, activeInstitutionId]
  );

  const canViewAudit = useMemo(() => {
    if (!appUser) return false;
    return (
      appUser.role === 'ADMINISTRADOR_GENERAL' ||
      appUser.role === 'ADMINISTRADOR_INSTITUCIONAL' ||
      appUser.permissions.canViewAudit
    );
  }, [appUser]);

  const refreshInstitutions = useCallback(
    async (
      userObj: AppUser,
      preferredInstId?: string,
      options?: { ignoreCurrent?: boolean }
    ): Promise<{ institutions: Institution[]; selectedInstitution: Institution | null }> => {
      const rawList = await loadInstitutionsForUser(userObj);
      const resolution = resolveActiveInstitutionForUser({
        user: userObj,
        institutions: rawList,
        preferredInstId,
        currentInstitutionId: options?.ignoreCurrent ? '' : activeInstitutionId,
        storage: typeof window !== 'undefined' ? window.localStorage : null,
      });

      setInstitutions(resolution.authorizedInstitutions);
      setActiveInstitutionId(resolution.selectedInstitutionId);
      setInstitutionsReady(true);

      if (resolution.fallbackNotice) {
        setInstitutionNotice(resolution.fallbackNotice);
      } else if (preferredInstId) {
        setInstitutionNotice(null);
      }

      return {
        institutions: resolution.authorizedInstitutions,
        selectedInstitution: resolution.selectedInstitution,
      };
    },
    [activeInstitutionId]
  );

  const refreshWorkspace = useCallback(
    async (userObj: AppUser, institution: Institution, syncDefaultYear = false) => {
      setLoadingWorkspace(true);
      try {
        const snap = await loadInstitutionWorkspace(institution.id, userObj);
        setWorkspace(snap);

        if (snap.academicYears.length > 0) {
          if (syncDefaultYear) {
            const preferred = institution.currentYear;
            const hasPreferred = snap.academicYears.some((y) => y.year === preferred);
            setSelectedYear(hasPreferred ? preferred : snap.academicYears[0].year);
          } else {
            setSelectedYear((curr) => {
              if (snap.academicYears.some((y) => y.year === curr)) return curr;
              const preferred = institution.currentYear;
              return snap.academicYears.some((y) => y.year === preferred)
                ? preferred
                : snap.academicYears[0].year;
            });
          }
        } else {
          setSelectedYear(institution.currentYear || INITIAL_BOOTSTRAP_YEAR);
        }
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        setLoadingWorkspace(false);
      }
    },
    []
  );

  // Bootstrap local SQLite session via HttpOnly cookie (/api/auth/status)
  const checkLocalAuthSession = useCallback(async () => {
    try {
      const status = await getAuthStatus();
      setRequiresSetup(Boolean(status.requiresSetup));

      if (status.authenticated && status.user) {
        if (status.user.status !== 'active') {
          setAppUser(null);
          setAccessStatus('inactive');
          setAccessEmail(status.user.email || status.user.username);
          setInstitutionsReady(true);
        } else {
          setAccessStatus(null);
          setAccessEmail('');
          setInstitutionNotice(null);
          setAppUser(status.user);
          await refreshInstitutions(status.user, undefined, { ignoreCurrent: true });
        }
      } else {
        setAppUser(null);
        setAccessStatus(null);
        setAccessEmail('');
        setInstitutions([]);
        setInstitutionsReady(false);
        setActiveInstitutionId('');
        setInstitutionNotice(null);
        setWorkspace(EMPTY_WORKSPACE);
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setAuthReady(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void checkLocalAuthSession();
  }, [checkLocalAuthSession]);

  const handleLocalAuthenticated = useCallback(
    async (user: AppUser) => {
      setRequiresSetup(false);
      if (user.status !== 'active') {
        setAppUser(null);
        setAccessStatus('inactive');
        setAccessEmail(user.email || user.username);
        setInstitutionsReady(true);
        return;
      }
      setAccessStatus(null);
      setAccessEmail('');
      setInstitutionNotice(null);
      setAppUser(user);
      setInstitutionsReady(false);
      try {
        await refreshInstitutions(user, undefined, { ignoreCurrent: true });
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    },
    [refreshInstitutions]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await logoutLocal();
    } catch {
      // Clear UI session state even if cookie was already expired
    }
    setAppUser(null);
    setAccessStatus(null);
    setAccessEmail('');
    setInstitutions([]);
    setInstitutionsReady(false);
    setActiveInstitutionId('');
    setInstitutionNotice(null);
    setWorkspace(EMPTY_WORKSPACE);
    setChangePasswordOpen(false);
    setModalOpen(false);
    setPreviewEnrollmentId(null);
    setActiveTour(null);
    setShowNewInstWizard(false);
    try {
      const status = await getAuthStatus();
      setRequiresSetup(Boolean(status.requiresSetup));
    } catch {
      // Ignore
    }
  }, []);

  // Reload scoped workspace whenever active institution changes
  useEffect(() => {
    if (!appUser || !activeInstitution) return;
    setFocusedStudentId(null);
    setPreviewEnrollmentId(null);
    setModalOpen(false);
    setActiveTour(null);
    void refreshWorkspace(appUser, activeInstitution, true);
  }, [appUser, activeInstitution?.id, refreshWorkspace]);

  // Load Virtual Assistant config, Help Center KB & per-user tutorial progress from local SQLite
  const refreshHelpAndProgress = useCallback(async () => {
    if (!appUser || !activeInstitution) return;
    try {
      const [cfg, items, progress] = await Promise.all([
        loadPlatformAssistantConfig(),
        loadHelpContentItems(appUser, activeInstitution.id),
        loadUserTutorialProgress(appUser.uid),
      ]);
      setAssistantConfig(cfg);
      setCustomHelpItems(items);
      setTutorialProgress(progress);
    } catch {
      // Non-blocking: built-in KB remains available
    }
  }, [appUser, activeInstitution]);

  useEffect(() => {
    void refreshHelpAndProgress();
  }, [refreshHelpAndProgress]);

  // Compute RBAC-visible navigation items
  const visibleNavItems = useMemo(() => {
    if (!appUser) return [];
    const p = appUser.permissions;
    const isGeneral = appUser.role === 'ADMINISTRADOR_GENERAL';
    const isInstAdmin = appUser.role === 'ADMINISTRADOR_INSTITUCIONAL';

    return ALL_NAV_ITEMS.filter((item) => {
      switch (item.id) {
        case 'dashboard':
        case 'enrollments':
        case 'students':
        case 'comparison':
        case 'help':
          return true;
        case 'pdf':
          return isGeneral || p.canGeneratePdf;
        case 'export':
          return isGeneral || p.canExportExcel;
        case 'settings':
          return isGeneral || isInstAdmin || p.canConfigureAcademic;
        case 'institutions':
          return isGeneral || isInstAdmin || p.canManageInstitutions;
        case 'users':
          return isGeneral || p.canManageUsers;
        case 'audit':
          return isGeneral || isInstAdmin || p.canViewAudit;
        default:
          return false;
      }
    });
  }, [appUser]);

  const enabledModules = useMemo(
    () => visibleNavItems.map((n) => n.id),
    [visibleNavItems]
  );

  // Merge custom SQLite KB items + built-in KB, strictly filtered by RBAC & institution
  const authorizedHelpItems = useMemo(() => {
    if (!appUser || !activeInstitution) return [];
    const merged = [...customHelpItems, ...BUILT_IN_KNOWLEDGE_BASE];
    return merged.filter((item) =>
      canUserAccessHelpItem(item, {
        userRole: appUser.role,
        permissions: appUser.permissions,
        educationLevel: activeInstitution.educationLevel,
        institutionId: activeInstitution.id,
        enabledModules,
      })
    );
  }, [appUser, activeInstitution, customHelpItems, enabledModules]);

  const handleOpenContextualHelp = useCallback(() => {
    setAssistantOpen(true);
    setPendingAssistantPrompt({
      id: Date.now(),
      prompt: '',
      isContextualGuide: true,
    });
  }, []);

  const handleAskAssistantPrompt = useCallback((prompt?: string) => {
    setAssistantOpen(true);
    if (prompt && prompt.trim()) {
      setPendingAssistantPrompt({
        id: Date.now(),
        prompt: prompt.trim(),
        isContextualGuide: false,
      });
    }
  }, []);

  const handleStartSectionTour = useCallback(
    (targetSection: AppSection) => {
      if (!enabledModules.includes(targetSection)) {
        showToast('No contás con permisos para acceder a esa sección.');
        return;
      }
      setAssistantOpen(false);
      setSection(targetSection);
      const tourDef = INTERACTIVE_TOURS[targetSection] || INTERACTIVE_TOURS.dashboard;
      window.setTimeout(() => {
        setActiveTour(tourDef);
      }, 180);
    },
    [enabledModules, showToast]
  );

  const handleToggleTutorialComplete = useCallback(
    async (item: HelpContentItem, nextCompleted: boolean) => {
      if (!appUser || !activeInstitution) return;
      const total = Math.max(1, item.steps.length);
      await saveTutorialProgress({
        actor: appUser,
        institutionId: activeInstitution.id,
        tutorialId: item.id,
        status: nextCompleted ? 'completed' : 'pending',
        completedSteps: nextCompleted ? total : 0,
        totalSteps: total,
      });
      const updated = await loadUserTutorialProgress(appUser.uid);
      setTutorialProgress(updated);
      showToast(
        nextCompleted
          ? `Tutorial «${item.title}» marcado como completado.`
          : `Tutorial «${item.title}» marcado como pendiente.`
      );
    },
    [appUser, activeInstitution, showToast]
  );

  const handleCompleteTour = useCallback(
    async (tour: InteractiveTourDefinition) => {
      setActiveTour(null);
      if (!appUser || !activeInstitution) return;
      try {
        await saveTutorialProgress({
          actor: appUser,
          institutionId: activeInstitution.id,
          tutorialId: tour.tutorialId,
          status: 'completed',
          completedSteps: tour.steps.length,
          totalSteps: tour.steps.length,
        });
        const updated = await loadUserTutorialProgress(appUser.uid);
        setTutorialProgress(updated);
        showToast(`¡Recorrido completado! «${tour.title}» quedó registrado en tu progreso.`);
      } catch {
        showToast(`Recorrido «${tour.title}» finalizado.`);
      }
    },
    [appUser, activeInstitution, showToast]
  );

  // Ensure current section stays accessible when switching user/permissions
  useEffect(() => {
    if (visibleNavItems.length === 0) return;
    if (!visibleNavItems.some((n) => n.id === section)) {
      setSection('dashboard');
    }
  }, [visibleNavItems, section]);

  const sortedYears = useMemo(
    () => [...workspace.academicYears].sort((a, b) => a.year - b.year),
    [workspace.academicYears]
  );

  // Live resolved enrollment & student for PDF preview
  const previewEnrollment = useMemo(
    () => workspace.enrollments.find((e) => e.id === previewEnrollmentId) || null,
    [workspace.enrollments, previewEnrollmentId]
  );

  const previewStudent = useMemo(
    () =>
      previewEnrollment
        ? workspace.students.find((s) => s.id === previewEnrollment.studentId) || null
        : null,
    [workspace.students, previewEnrollment]
  );

  const previewStudentAllEnrollments = useMemo(
    () =>
      previewEnrollment
        ? workspace.enrollments.filter((e) => e.studentId === previewEnrollment.studentId)
        : [],
    [workspace.enrollments, previewEnrollment]
  );

  const handleSelectInstitution = useCallback(
    (instId: string) => {
      if (!appUser) return;
      const target = institutions.find((inst) => inst.id === instId);
      if (!target || !isUserAuthorizedForInstitution(appUser, target)) {
        setInstitutionNotice(
          'No contás con autorización para acceder a la institución seleccionada o el establecimiento ya no existe.'
        );
        return;
      }
      setActiveInstitutionId(target.id);
      setInstitutionNotice(null);
      persistUserActiveInstitution(
        appUser,
        target.id,
        typeof window !== 'undefined' ? window.localStorage : null
      );
    },
    [appUser, institutions]
  );

  const handleLogDocumentActivity = useCallback(
    async (params: {
      actionType: 'GENERACION_PDF' | 'EXPORTACION_EXCEL';
      entityLabel: string;
      summary: string;
      entityId?: string;
    }) => {
      if (!appUser || !activeInstitution) return;
      try {
        await logDocumentActivity({
          institutionId: activeInstitution.id,
          actionType: params.actionType,
          entityLabel: params.entityLabel,
          summary: params.summary,
          entityId: params.entityId,
          actor: appUser,
        });
        if (canViewAudit) {
          const snap = await loadInstitutionWorkspace(activeInstitution.id, appUser);
          setWorkspace((prev) => ({ ...prev, auditLogs: snap.auditLogs }));
        }
      } catch {
        // Non-blocking audit logging failure should not break downloads
      }
    },
    [appUser, activeInstitution, canViewAudit]
  );

  const handlePreviewFichaPdf = (enr: Enrollment) => {
    setPreviewEnrollmentId(enr.id);
  };

  const handleOpenNewEnrollment = () => {
    if (!appUser?.permissions.canCreateEnrollments && appUser?.role !== 'ADMINISTRADOR_GENERAL') {
      showToast('Su perfil no posee permisos para registrar nuevas inscripciones.');
      return;
    }
    setEditingEnrollment(null);
    setPreselectedStudent(null);
    setModalOpen(true);
  };

  const handleOpenEditEnrollment = (enr: Enrollment) => {
    if (!appUser?.permissions.canEditEnrollments && appUser?.role !== 'ADMINISTRADOR_GENERAL') {
      showToast('Su perfil solo permite consulta; no puede modificar inscripciones.');
      return;
    }
    setEditingEnrollment(enr);
    setPreselectedStudent(null);
    setModalOpen(true);
  };

  const handleOpenReenrollStudent = (stu: Student) => {
    if (!appUser?.permissions.canCreateEnrollments && appUser?.role !== 'ADMINISTRADOR_GENERAL') {
      showToast('Su perfil no posee permisos para registrar reinscripciones.');
      return;
    }
    setEditingEnrollment(null);
    setPreselectedStudent(stu);
    setModalOpen(true);
  };

  const handleViewStudentHistory = (studentId: string) => {
    setFocusedStudentId(studentId);
    setSection('students');
  };

  const handleRefreshCurrentWorkspace = async (syncDefaultYear = false) => {
    if (!appUser || !activeInstitution) return;
    await refreshWorkspace(appUser, activeInstitution, syncDefaultYear);
  };

  const handleAfterDatabaseRestored = useCallback(async () => {
    try {
      const status = await getAuthStatus();
      setRequiresSetup(Boolean(status.requiresSetup));
      if (status.authenticated && status.user && status.user.status === 'active') {
        setAppUser(status.user);
        const { selectedInstitution } = await refreshInstitutions(status.user, undefined, {
          ignoreCurrent: true,
        });
        if (selectedInstitution) {
          await refreshWorkspace(status.user, selectedInstitution, true);
        } else {
          setWorkspace(EMPTY_WORKSPACE);
        }
        showToast('Base de datos SQLite restaurada y recargada correctamente.');
      } else {
        setAppUser(null);
        setInstitutions([]);
        setInstitutionsReady(false);
        setActiveInstitutionId('');
        setInstitutionNotice(null);
        setWorkspace(EMPTY_WORKSPACE);
        showToast('Base de datos restaurada. Iniciá sesión nuevamente con las credenciales del respaldo.');
      }
    } catch {
      await handleSignOut();
    }
  }, [handleSignOut, refreshInstitutions, refreshWorkspace, showToast]);

  const themeToggleButton = (
    <button
      type="button"
      onClick={() => setDarkMode((prev) => !prev)}
      aria-label={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      title={darkMode ? 'Modo claro' : 'Modo oscuro'}
      className="inline-flex items-center justify-center p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors shrink-0"
    >
      {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
    </button>
  );

  // 1. Auth & session loading state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500 dark:text-slate-400">
          Verificando sesión local y permisos institucionales...
        </div>
      </div>
    );
  }

  // 2. Unauthenticated, first-run admin setup, or inactive account
  if (!appUser) {
    return (
      <AuthGate
        requiresSetup={requiresSetup}
        accessStatus={accessStatus}
        accessEmail={accessEmail}
        onAuthenticated={(user) => void handleLocalAuthenticated(user)}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  // 3. Loading institutions list
  if (!institutionsReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500 dark:text-slate-400">
          Cargando establecimientos autorizados...
        </div>
      </div>
    );
  }

  // 4. First-run setup (no institutions exist yet)
  if (!activeInstitution) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex flex-col">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="w-5 h-5 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
            <span className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              Plataforma de Gestión Escolar — Tucumán
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {themeToggleButton}
            <button
              type="button"
              onClick={() => setChangePasswordOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Cambiar clave
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Cerrar sesión
            </button>
          </div>
        </header>

        {institutionNotice && (
          <div
            role="alert"
            className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 text-xs px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{institutionNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setInstitutionNotice(null)}
              className="text-amber-700 dark:text-amber-300 hover:text-amber-950 dark:hover:text-white shrink-0"
              aria-label="Cerrar aviso de institución"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
          {appUser.role === 'ADMINISTRADOR_GENERAL' ? (
            <div className="w-full max-w-4xl">
              <SetupWizard
                actor={appUser}
                isFirstRun
                onCompleted={async (created) => {
                  await refreshInstitutions(appUser, created.id);
                  showToast(
                    `Institución "${created.officialName}" configurada con éxito en SQLite (ciclo ${created.currentYear}).`
                  );
                }}
              />
            </div>
          ) : (
            <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center space-y-3">
              <Building2 className="w-8 h-8 text-[#0F3D6E] dark:text-sky-400 mx-auto" />
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Sin establecimiento asignado
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Tu usuario ({appUser.username || appUser.email}) todavía no tiene una institución
                educativa activa asignada. Solicitá al Administrador General la asignación de tu
                establecimiento.
              </p>
            </div>
          )}
        </main>

        <ChangePasswordModal
          open={changePasswordOpen || Boolean(appUser.mustChangePassword)}
          forced={Boolean(appUser.mustChangePassword)}
          userName={appUser.fullName}
          onClose={() => setChangePasswordOpen(false)}
          onSuccess={async () => {
            setChangePasswordOpen(false);
            try {
              const refreshed = await getCurrentUserSession();
              setAppUser(refreshed.user);
            } catch {
              // Ignore
            }
            showToast('Contraseña actualizada correctamente.');
          }}
        />
      </div>
    );
  }

  const canCreateEnrollments =
    appUser.role === 'ADMINISTRADOR_GENERAL' || appUser.permissions.canCreateEnrollments;
  const canManageInstitutions =
    appUser.role === 'ADMINISTRADOR_GENERAL' ||
    appUser.role === 'ADMINISTRADOR_INSTITUCIONAL' ||
    appUser.permissions.canManageInstitutions;
  const canExportExcel =
    appUser.role === 'ADMINISTRADOR_GENERAL' || appUser.permissions.canExportExcel;
  const canAccessSettings = visibleNavItems.some((item) => item.id === 'settings');

  const operationNavItems = visibleNavItems.filter((i) => i.group === 'operacion');
  const adminNavItems = visibleNavItems.filter((i) => i.group === 'administracion');

  const renderNavButtons = (closeDrawer?: () => void) => (
    <>
      <div className="space-y-0.5">
        <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Gestión académica
        </div>
        {operationNavItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                closeDrawer?.();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#EEF4FA] dark:bg-sky-950/60 text-[#0F3D6E] dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {adminNavItems.length > 0 && (
        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-0.5">
          <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Administración
          </div>
          {adminNavItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'settings') {
                    setSettingsInitialTab('years');
                  }
                  setSection(item.id);
                  closeDrawer?.();
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EEF4FA] dark:bg-sky-950/60 text-[#0F3D6E] dark:text-sky-300'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 print:hidden">
        <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {activeInstitution.logoDataUrl ? (
              <img
                src={activeInstitution.logoDataUrl}
                alt={`Escudo de ${activeInstitution.officialName}`}
                className="w-9 h-9 rounded object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded bg-[#EEF4FA] dark:bg-sky-950/60 border border-[#0F3D6E]/15 dark:border-sky-800/60 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400" />
              </div>
            )}
            <div className="min-w-0">
              <div
                className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight truncate"
                title={activeInstitution.officialName}
              >
                {activeInstitution.shortName || activeInstitution.officialName}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {activeInstitution.educationLevel}
              </div>
            </div>
          </div>
          {activeInstitution.cue && (
            <div className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              CUE {activeInstitution.cue}
              {activeInstitution.locality ? ` · ${activeInstitution.locality}` : ''}
            </div>
          )}
        </div>

        <nav data-tour="sidebar-nav" className="flex-1 p-3 overflow-y-auto">
          {renderNavButtons()}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {appUser.fullName}
            </div>
            <div className="text-[11px] font-medium text-[#0F3D6E] dark:text-sky-400 truncate">
              {formatRoleLabel(appUser.role)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              @{appUser.username}
              {appUser.email ? ` · ${appUser.email}` : ''}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setChangePasswordOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Clave</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Salir</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex print:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {activeInstitution.logoDataUrl ? (
                  <img
                    src={activeInstitution.logoDataUrl}
                    alt={`Escudo de ${activeInstitution.officialName}`}
                    className="w-7 h-7 rounded object-contain bg-white border border-slate-200 p-0.5 shrink-0"
                  />
                ) : (
                  <BookOpen className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
                )}
                <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {activeInstitution.shortName || activeInstitution.officialName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-500 dark:text-slate-400"
                aria-label="Cerrar menú"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 overflow-y-auto">
              {renderNavButtons(() => setMobileMenuOpen(false))}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {appUser.fullName}
                </div>
                <div className="text-[11px] text-[#0F3D6E] dark:text-sky-400 truncate">
                  {formatRoleLabel(appUser.role)}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setChangePasswordOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Cambiar clave
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleSignOut();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Salir
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col print:hidden">
        {/* Top Bar */}
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-2 min-h-[3.75rem] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md shrink-0"
              aria-label="Abrir menú"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Prominent Active Institution Context (always visible for every role) */}
            <div
              data-tour="institution-selector"
              className="flex items-center gap-2 min-w-0 bg-[#EEF4FA] dark:bg-sky-950/50 border border-[#0F3D6E]/20 dark:border-sky-800/70 rounded-lg px-2.5 py-1.5"
            >
              <Building2 className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
              <div className="min-w-0 flex flex-col">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#0F3D6E]/80 dark:text-sky-300/80 leading-none">
                  Institución activa
                  {appUser.role === 'ADMINISTRADOR_GENERAL' && institutions.length > 1
                    ? ` (${institutions.length})`
                    : ''}
                </span>
                {appUser.role === 'ADMINISTRADOR_GENERAL' && institutions.length > 1 ? (
                  <select
                    value={activeInstitution.id}
                    onChange={(e) => handleSelectInstitution(e.target.value)}
                    aria-label="Seleccionar institución educativa activa"
                    title={`${activeInstitution.officialName} — ${activeInstitution.educationLevel}`}
                    className="mt-0.5 max-w-[190px] sm:max-w-[290px] xl:max-w-[380px] pr-1 text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer truncate"
                  >
                    {institutions.map((inst) => (
                      <option
                        key={inst.id}
                        value={inst.id}
                        className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        {inst.officialName} ({inst.educationLevel})
                      </option>
                    ))}
                  </select>
                ) : (
                  <span
                    className="mt-0.5 max-w-[190px] sm:max-w-[300px] xl:max-w-[400px] text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight truncate"
                    title={`${activeInstitution.officialName} — ${activeInstitution.educationLevel}`}
                  >
                    {activeInstitution.officialName}
                  </span>
                )}
              </div>
            </div>

            {/* Academic Year Selector (always displays label + selected year) */}
            <div
              data-tour="year-selector"
              className="flex items-center gap-2 bg-[#EEF4FA] dark:bg-sky-950/60 border border-[#0F3D6E]/20 dark:border-sky-800 rounded-lg px-2.5 py-1.5 shrink-0"
            >
              <Calendar className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
              <div className="flex flex-col">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#0F3D6E]/80 dark:text-sky-300/80 leading-none whitespace-nowrap">
                  Ciclo lectivo
                </span>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  aria-label="Seleccionar ciclo lectivo"
                  className="mt-0.5 text-xs sm:text-sm font-mono tabular-nums font-bold text-[#0F3D6E] dark:text-sky-300 bg-transparent focus:outline-none cursor-pointer"
                >
                  {sortedYears.length > 0 ? (
                    sortedYears.map((ay) => (
                      <option
                        key={ay.id}
                        value={ay.year}
                        className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        {ay.year}
                      </option>
                    ))
                  ) : (
                    <option
                      value={selectedYear}
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {selectedYear}
                    </option>
                  )}
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Local SQLite Backups Shortcut / Indicator */}
            {canAccessSettings && (
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialTab('backups');
                  setSection('settings');
                }}
                title="Administrar copias de seguridad de la base de datos local SQLite"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <HardDrive className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">Respaldos</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleStartSectionTour(section)}
              title="Aprender a usar esta sección (recorrido interactivo)"
              aria-label="Aprender a usar esta sección"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0F3D6E] dark:text-sky-300 bg-[#EEF4FA] dark:bg-sky-950/50 hover:bg-[#DFECF8] dark:hover:bg-sky-950 border border-[#0F3D6E]/15 dark:border-sky-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Aprender a usar esta sección</span>
            </button>

            {assistantConfig.enableContextualHelp && (
              <button
                type="button"
                data-tour="contextual-help-btn"
                onClick={handleOpenContextualHelp}
                title="Ayuda contextual de esta pantalla"
                aria-label="Ayuda contextual de esta pantalla"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[#0F3D6E] dark:text-sky-400" />
                <span className="hidden md:inline">Ayuda</span>
              </button>
            )}

            {themeToggleButton}

            {canCreateEnrollments && (
              <button
                type="button"
                data-tour="new-enrollment-btn"
                onClick={handleOpenNewEnrollment}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nueva inscripción</span>
                <span className="sm:hidden">Inscribir</span>
              </button>
            )}
          </div>
        </header>

        {/* Institution Fallback / Authorization Notice */}
        {institutionNotice && (
          <div
            role="alert"
            className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 text-xs px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{institutionNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setInstitutionNotice(null)}
              className="text-amber-700 dark:text-amber-300 hover:text-amber-950 dark:hover:text-white shrink-0"
              aria-label="Cerrar aviso de institución"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Feedback Toast */}
        {toast && (
          <div className="bg-[#0F3D6E] dark:bg-sky-800 text-white text-xs px-4 sm:px-6 py-2.5 flex items-center justify-between">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-white/80 hover:text-white ml-4 shrink-0"
              aria-label="Cerrar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Viewport Content */}
        <main
          data-tour="main-workspace"
          className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8"
        >
          {loadingWorkspace && workspace.academicYears.length === 0 ? (
            <div className="space-y-4">
              <div className="h-8 w-64 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              {section === 'dashboard' && (
                <DashboardView
                  institution={activeInstitution}
                  permissions={appUser.permissions}
                  selectedYear={selectedYear}
                  academicYears={sortedYears}
                  offerings={workspace.offerings}
                  students={workspace.students}
                  enrollments={workspace.enrollments}
                  onSelectYear={setSelectedYear}
                  onNavigate={setSection}
                  onOpenNewEnrollment={handleOpenNewEnrollment}
                  loadingDemo={loadingDemo}
                  onLoadSampleDemo={async () => {
                    setLoadingDemo(true);
                    try {
                      await loadSampleMultiYearDemo({
                        institution: activeInstitution,
                        actor: appUser,
                        existingYears: workspace.academicYears,
                        existingOfferings: workspace.offerings,
                      });
                      await refreshInstitutions(appUser, activeInstitution.id);
                      await handleRefreshCurrentWorkspace(false);
                      showToast(
                        `Se cargaron datos de ejemplo multianuales en SQLite para ${activeInstitution.shortName}.`
                      );
                    } finally {
                      setLoadingDemo(false);
                    }
                  }}
                />
              )}

              {section === 'enrollments' && (
                <EnrollmentsView
                  selectedYear={selectedYear}
                  offerings={workspace.offerings}
                  enrollments={workspace.enrollments}
                  students={workspace.students}
                  institution={activeInstitution}
                  auditLogs={workspace.auditLogs}
                  permissions={appUser.permissions}
                  onNewEnrollment={handleOpenNewEnrollment}
                  onEditEnrollment={handleOpenEditEnrollment}
                  onViewStudentHistory={handleViewStudentHistory}
                  onPreviewFichaPdf={handlePreviewFichaPdf}
                  onLogDocumentActivity={handleLogDocumentActivity}
                  onDeleteEnrollment={async (enr) => {
                    await deleteEnrollment(enr, appUser);
                    await handleRefreshCurrentWorkspace(false);
                    showToast('Inscripción eliminada correctamente de la base local.');
                  }}
                />
              )}

              {section === 'students' && (
                <StudentsView
                  students={workspace.students}
                  enrollments={workspace.enrollments}
                  institution={activeInstitution}
                  auditLogs={workspace.auditLogs}
                  permissions={appUser.permissions}
                  focusedStudentId={focusedStudentId}
                  onFocusStudent={setFocusedStudentId}
                  onReenrollStudent={handleOpenReenrollStudent}
                  onOpenNewEnrollment={handleOpenNewEnrollment}
                  onPreviewFichaPdf={handlePreviewFichaPdf}
                  onOpenBulkPdf={() => setSection('pdf')}
                  onLogDocumentActivity={handleLogDocumentActivity}
                  onUpdateStudentProfile={async (studentId, input) => {
                    const targetStu = workspace.students.find((s) => s.id === studentId);
                    if (!targetStu) return;
                    await updateStudentProfile({
                      student: targetStu,
                      actor: appUser,
                      input,
                    });
                    await handleRefreshCurrentWorkspace(false);
                    showToast('Legajo del alumno actualizado en la base local SQLite.');
                  }}
                />
              )}

              {section === 'pdf' && (
                <BulkPdfView
                  selectedYear={selectedYear}
                  academicYears={sortedYears}
                  offerings={workspace.offerings}
                  students={workspace.students}
                  enrollments={workspace.enrollments}
                  institution={activeInstitution}
                  onPreviewSinglePdf={handlePreviewFichaPdf}
                  onLogDocumentActivity={handleLogDocumentActivity}
                />
              )}

              {section === 'comparison' && (
                <ComparisonView
                  academicYears={sortedYears}
                  offerings={workspace.offerings}
                  enrollments={workspace.enrollments}
                  students={workspace.students}
                  institution={activeInstitution}
                  auditLogs={workspace.auditLogs}
                  canExportExcel={canExportExcel}
                  onLogDocumentActivity={handleLogDocumentActivity}
                />
              )}

              {section === 'export' && (
                <ExcelExportView
                  selectedYear={selectedYear}
                  academicYears={sortedYears}
                  offerings={workspace.offerings}
                  students={workspace.students}
                  enrollments={workspace.enrollments}
                  institution={activeInstitution}
                  auditLogs={workspace.auditLogs}
                  onLogDocumentActivity={handleLogDocumentActivity}
                />
              )}

              {section === 'settings' && (
                <SettingsView
                  actor={appUser}
                  institution={activeInstitution}
                  selectedYear={selectedYear}
                  academicYears={sortedYears}
                  offerings={workspace.offerings}
                  enrollments={workspace.enrollments}
                  canManageInstitutions={canManageInstitutions}
                  initialTab={settingsInitialTab}
                  onOpenInstitutionsConfig={() => setSection('institutions')}
                  onDatabaseRestored={handleAfterDatabaseRestored}
                  onCreateYear={async ({
                    year,
                    status,
                    notes,
                    sourceYearToCopy,
                    useLevelTemplate,
                    templateOrientation,
                  }) => {
                    const sourceYearDoc =
                      sourceYearToCopy !== null
                        ? workspace.academicYears.find((y) => y.year === sourceYearToCopy)
                        : undefined;
                    await createAcademicYear({
                      institution: activeInstitution,
                      actor: appUser,
                      year,
                      status,
                      notes,
                      copyFromYearId: sourceYearDoc?.id,
                      useLevelTemplate,
                      templateOrientation,
                    });
                    await handleRefreshCurrentWorkspace(false);
                    setSelectedYear(year);
                    showToast(`Ciclo lectivo ${year} agregado correctamente.`);
                  }}
                  onUpdateYear={async (id, updates) => {
                    const targetYear = workspace.academicYears.find((y) => y.id === id);
                    if (!targetYear) return;
                    await updateAcademicYear({
                      academicYear: targetYear,
                      actor: appUser,
                      label: updates.label,
                      status: updates.status,
                      notes: updates.notes,
                    });
                    await handleRefreshCurrentWorkspace(false);
                    showToast('Estado del ciclo lectivo actualizado.');
                  }}
                  onSetDefaultYear={async (year) => {
                    await updateInstitution(
                      activeInstitution.id,
                      {
                        officialName: activeInstitution.officialName,
                        shortName: activeInstitution.shortName,
                        educationLevel: activeInstitution.educationLevel,
                        modality: activeInstitution.modality,
                        province: activeInstitution.province,
                        department: activeInstitution.department,
                        locality: activeInstitution.locality,
                        address: activeInstitution.address,
                        cue: activeInstitution.cue,
                        phone: activeInstitution.phone,
                        email: activeInstitution.email,
                        directorName: activeInstitution.directorName,
                        viceDirectorName: activeInstitution.viceDirectorName,
                        logoDataUrl: activeInstitution.logoDataUrl,
                        currentYear: year,
                        extraNotes: activeInstitution.extraNotes,
                        active: activeInstitution.active,
                        templateConfig: activeInstitution.templateConfig,
                        shiftsConfig: activeInstitution.shiftsConfig,
                      },
                      appUser
                    );
                    await refreshInstitutions(appUser, activeInstitution.id);
                    showToast(`El año ${year} quedó configurado como ciclo lectivo activo.`);
                  }}
                  onCreateOffering={async (params: {
                    academicYear: AcademicYear;
                    courseOrder: number;
                    courseName: string;
                    division: string;
                    cycle: string;
                    orientation: string;
                    shift: SchoolShift;
                    capacity: number;
                  }) => {
                    await createCourseOffering({
                      institutionId: activeInstitution.id,
                      actor: appUser,
                      academicYear: params.academicYear,
                      courseOrder: params.courseOrder,
                      courseName: params.courseName,
                      division: params.division,
                      cycle: params.cycle,
                      orientation: params.orientation,
                      shift: params.shift,
                      capacity: params.capacity,
                    });
                    await handleRefreshCurrentWorkspace(false);
                  }}
                  onUpdateOffering={async (offeringId, updates) => {
                    const targetOffering = workspace.offerings.find((o) => o.id === offeringId);
                    if (!targetOffering) return;
                    await updateCourseOffering({
                      offering: targetOffering,
                      actor: appUser,
                      ...updates,
                    });
                    await handleRefreshCurrentWorkspace(false);
                  }}
                  onDeleteOffering={async (offering) => {
                    await deleteCourseOffering(offering, appUser);
                    await handleRefreshCurrentWorkspace(false);
                    showToast('División eliminada de la oferta del año.');
                  }}
                  onCopyOfferingsBetweenYears={async (sourceYear, targetYear) => {
                    const sourceYearDoc = workspace.academicYears.find(
                      (y) => y.year === sourceYear
                    );
                    if (!sourceYearDoc) return 0;
                    const added = await copyOfferingsToYear({
                      institutionId: activeInstitution.id,
                      actor: appUser,
                      sourceYearId: sourceYearDoc.id,
                      targetYear,
                    });
                    await handleRefreshCurrentWorkspace(false);
                    return added;
                  }}
                />
              )}

              {section === 'institutions' && (
                <InstitutionsView
                  institutions={institutions}
                  activeInstitution={activeInstitution}
                  actor={appUser}
                  onSelectInstitution={(instId) => {
                    handleSelectInstitution(instId);
                    showToast('Institución activa actualizada.');
                  }}
                  onOpenNewInstitutionWizard={() => setShowNewInstWizard(true)}
                  onRefresh={async () => {
                    await refreshInstitutions(appUser, activeInstitution.id);
                    await handleRefreshCurrentWorkspace(false);
                  }}
                />
              )}

              {section === 'users' && (
                <UsersView
                  actor={appUser}
                  institutions={institutions}
                  activeInstitution={activeInstitution}
                />
              )}

              {section === 'audit' && (
                <AuditLogView
                  auditLogs={workspace.auditLogs}
                  institution={activeInstitution}
                  onAuditExported={(fileName, count) => {
                    void handleLogDocumentActivity({
                      actionType: 'EXPORTACION_EXCEL',
                      entityLabel: fileName,
                      summary: `Exportación del historial de auditoría (${count} eventos).`,
                    });
                    showToast(`Auditoría exportada (${count} eventos).`);
                  }}
                />
              )}

              {section === 'help' && (
                <HelpCenterView
                  actor={appUser}
                  institution={activeInstitution}
                  assistantConfig={assistantConfig}
                  enabledModules={enabledModules}
                  authorizedItems={authorizedHelpItems}
                  customItemsRaw={customHelpItems}
                  progressRecords={tutorialProgress}
                  focusedItemId={focusedHelpItemId}
                  onClearFocusedItem={() => setFocusedHelpItemId(null)}
                  onToggleTutorialComplete={handleToggleTutorialComplete}
                  onStartTourForModule={handleStartSectionTour}
                  onAskAssistant={handleAskAssistantPrompt}
                  onConfigUpdated={setAssistantConfig}
                  onRefreshKnowledgeBase={refreshHelpAndProgress}
                  onToast={showToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Unified Enrollment / Re-enrollment / Edit / Institutional Transfer Modal */}
      <EnrollmentModal
        open={modalOpen}
        institution={activeInstitution}
        institutions={institutions}
        actor={appUser}
        defaultYear={selectedYear}
        academicYears={sortedYears}
        offerings={workspace.offerings}
        students={workspace.students}
        enrollments={workspace.enrollments}
        editingEnrollment={editingEnrollment}
        preselectedStudent={preselectedStudent}
        onPreviewPdf={(enr) => {
          setModalOpen(false);
          handlePreviewFichaPdf(enr);
        }}
        onClose={() => {
          setModalOpen(false);
          setEditingEnrollment(null);
          setPreselectedStudent(null);
        }}
        onCreateNew={async ({
          academicYear,
          offering,
          studentInput,
          enrollmentInput,
        }: {
          academicYear: AcademicYear;
          offering: CourseOffering;
          studentInput: StudentFormInput;
          enrollmentInput: EnrollmentFormInput;
        }) => {
          const created = await createNewStudentAndEnrollment({
            institution: activeInstitution,
            actor: appUser,
            academicYear,
            offering,
            studentInput,
            enrollmentInput,
          });
          setSelectedYear(academicYear.year);
          await refreshInstitutions(appUser, activeInstitution.id);
          await handleRefreshCurrentWorkspace(false);
          showToast(
            `Alumno registrado en SQLite · Legajo ${created.permanentCode} · N.º ${created.enrollmentNumber} (${academicYear.year}).`
          );
        }}
        onReenrollExisting={async ({
          student,
          updatedStudentInput,
          academicYear,
          offering,
          enrollmentInput,
        }) => {
          const created = await reenrollExistingStudent({
            institution: activeInstitution,
            actor: appUser,
            student,
            updatedStudentInput,
            academicYear,
            offering,
            enrollmentInput,
          });
          setSelectedYear(academicYear.year);
          await refreshInstitutions(appUser, activeInstitution.id);
          await handleRefreshCurrentWorkspace(false);
          showToast(
            `Reinscripción registrada (${created.enrollmentNumber}) para ${student.lastName}, ${student.firstName} en ${academicYear.year}.`
          );
        }}
        onUpdateExisting={async ({ existing, offering, studentInput, enrollmentInput }) => {
          const existingStu = workspace.students.find((s) => s.id === existing.studentId) || undefined;
          await updateEnrollmentPlacement({
            existing,
            institution: activeInstitution,
            actor: appUser,
            offering,
            enrollmentInput,
            studentInput,
            student: existingStu,
          });
          await handleRefreshCurrentWorkspace(false);
          showToast('Datos del alumno e inscripción actualizados en la base local SQLite.');
        }}
        onTransferInstitution={
          appUser.role === 'ADMINISTRADOR_GENERAL' && institutions.length > 1
            ? async ({ enrollment, targetInstitution, targetYear, targetOffering }) => {
                const targetStudent = workspace.students.find((s) => s.id === enrollment.studentId);
                if (!targetStudent) {
                  throw new Error('No se encontró el legajo del alumno para realizar el pase.');
                }
                await transferEnrollmentToInstitution({
                  enrollment,
                  student: targetStudent,
                  sourceInstitution: activeInstitution,
                  targetInstitution,
                  targetYear,
                  targetOffering,
                  actor: appUser,
                });
                await handleRefreshCurrentWorkspace(false);
                showToast(
                  `Pase institucional completado hacia ${targetInstitution.officialName} (${targetOffering.courseName} "${targetOffering.division}").`
                );
              }
            : undefined
        }
      />

      {/* Global Live 2-Page A4 Institutional PDF Preview Modal */}
      <FichaPdfPreviewModal
        open={Boolean(previewEnrollment)}
        enrollment={previewEnrollment}
        student={previewStudent}
        allStudentEnrollments={previewStudentAllEnrollments}
        institution={activeInstitution}
        onClose={() => setPreviewEnrollmentId(null)}
        onSelectEnrollment={(enr) => setPreviewEnrollmentId(enr.id)}
        onPdfGenerated={(fileName, enr) => {
          void handleLogDocumentActivity({
            actionType: 'GENERACION_PDF',
            entityId: enr.id,
            entityLabel: fileName,
            summary: `Generación de ficha PDF individual (${enr.year}) para ${enr.studentLastName}, ${enr.studentFirstName} (${enr.enrollmentNumber || enr.studentPermanentCode}).`,
          });
        }}
      />

      {/* Change Password Modal (self-service or mandatory on first login) */}
      <ChangePasswordModal
        open={changePasswordOpen || Boolean(appUser.mustChangePassword)}
        forced={Boolean(appUser.mustChangePassword)}
        userName={appUser.fullName}
        onClose={() => setChangePasswordOpen(false)}
        onSuccess={async () => {
          setChangePasswordOpen(false);
          try {
            const refreshed = await getCurrentUserSession();
            setAppUser(refreshed.user);
          } catch {
            // Ignore
          }
          showToast('Contraseña actualizada correctamente.');
        }}
      />

      {/* New Institution Wizard Modal (General Admin) */}
      {showNewInstWizard && appUser.role === 'ADMINISTRADOR_GENERAL' && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 overflow-y-auto p-4 sm:p-6 flex items-start justify-center">
          <div className="w-full max-w-4xl my-4">
            <SetupWizard
              actor={appUser}
              isFirstRun={false}
              onCancel={() => setShowNewInstWizard(false)}
              onCompleted={async (created) => {
                setShowNewInstWizard(false);
                await refreshInstitutions(appUser, created.id);
                setSection('dashboard');
                showToast(
                  `Nueva institución "${created.officialName}" creada y seleccionada como activa.`
                );
              }}
            />
          </div>
        </div>
      )}

      {/* Global Virtual Assistant (Optional Gemini AI + 100% Offline Knowledge Base) */}
      <VirtualAssistantWidget
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        config={assistantConfig}
        actor={appUser}
        institution={activeInstitution}
        section={section}
        selectedYear={selectedYear}
        enabledModules={enabledModules}
        authorizedCustomKnowledge={authorizedHelpItems}
        hideLauncher={
          modalOpen ||
          showNewInstWizard ||
          changePasswordOpen ||
          Boolean(appUser.mustChangePassword) ||
          Boolean(activeTour) ||
          Boolean(previewEnrollment)
        }
        pendingPrompt={pendingAssistantPrompt}
        onConsumePendingPrompt={() => setPendingAssistantPrompt(null)}
        onOpenHelpCenter={(tutorialId) => {
          if (tutorialId) setFocusedHelpItemId(tutorialId);
          setSection('help');
        }}
        onStartSectionTour={handleStartSectionTour}
      />

      {/* Global Interactive Guided Tour Overlay ("Aprender a usar esta sección") */}
      <InteractiveTourOverlay
        tour={activeTour}
        assistantName={assistantConfig.assistantName}
        onClose={() => setActiveTour(null)}
        onComplete={(tour) => void handleCompleteTour(tour)}
        onStepProgress={(tour, completedSteps) => {
          if (!appUser || !activeInstitution) return;
          void saveTutorialProgress({
            actor: appUser,
            institutionId: activeInstitution.id,
            tutorialId: tour.tutorialId,
            status: completedSteps >= tour.steps.length ? 'completed' : 'in_progress',
            completedSteps,
            totalSteps: tour.steps.length,
          });
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceShell />
    </ErrorBoundary>
  );
}

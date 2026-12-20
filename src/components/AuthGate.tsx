import { useState, type FormEvent } from 'react';
import {
  BookOpen,
  Building2,
  CalendarRange,
  Eye,
  EyeOff,
  FileSpreadsheet,
  HardDrive,
  History,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { loginLocal, setupInitialAdmin } from '../lib/apiClient';
import type { AppUser } from '../types/school';

const HERO_IMAGE_PATH = '/src/assets/images/escuela_patio_tucuman_1797514095392.jpg';

interface AuthGateProps {
  requiresSetup?: boolean;
  accessStatus?: 'unauthorized' | 'inactive' | null;
  accessEmail?: string;
  onAuthenticated: (user: AppUser) => void;
  onSignOut?: () => void;
}

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#0F3D6E] dark:focus:border-sky-400';

export function AuthGate({
  requiresSetup = false,
  accessStatus = null,
  accessEmail,
  onAuthenticated,
  onSignOut,
}: AuthGateProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // First-run initial General Admin setup form state
  const [setupFullName, setSetupFullName] = useState('');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupJobTitle, setSetupJobTitle] = useState('Administrador General del Sistema');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Ingresá tu nombre de usuario y contraseña.');
      return;
    }

    setLoading(true);
    try {
      const res = await loginLocal(username.trim(), password);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (setupFullName.trim().length < 2) {
      setError('Ingresá el nombre completo del Administrador General.');
      return;
    }
    if (setupUsername.trim().length < 3) {
      setError('El nombre de usuario debe tener al menos 3 caracteres.');
      return;
    }
    if (setupPassword.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres, incluyendo letras y números.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setError('Las contraseñas ingresadas no coinciden.');
      return;
    }

    setLoading(true);
    try {
      const res = await setupInitialAdmin({
        fullName: setupFullName.trim(),
        username: setupUsername.trim(),
        email: setupEmail.trim() || undefined,
        jobTitle: setupJobTitle.trim() || 'Administrador General del Sistema',
        password: setupPassword,
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la cuenta de Administrador General.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex flex-col">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 lg:px-10 py-4 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 min-w-0">
          <Building2 className="w-5 h-5 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
            Plataforma de Gestión Escolar — Tucumán
          </span>
        </div>
        <div className="hidden md:flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>Multinivel y Multiinstitucional</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-[#0F3D6E] dark:text-sky-400 font-medium">
            <HardDrive className="w-3.5 h-3.5" />
            Modo Local SQLite
          </span>
        </div>
        {accessStatus && onSignOut ? (
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            Cambiar de cuenta
          </button>
        ) : (
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            <Lock className="w-3.5 h-3.5 text-[#0F3D6E] dark:text-sky-400" />
            {requiresSetup ? 'Configuración inicial' : 'Acceso institucional local'}
          </div>
        )}
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-10 py-10 lg:py-14 flex items-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch w-full">
          <div className="lg:col-span-6 flex flex-col justify-between py-2">
            <div className="space-y-5">
              <div className="text-xs font-medium text-[#0F3D6E] dark:text-sky-400 tracking-wide">
                Gestión escolar permanente · Todos los niveles y modalidades · 100% local
              </div>

              <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-tight max-w-xl">
                Administración de inscripciones escolares para establecimientos de Tucumán
              </h1>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Sistema local autónomo con base de datos SQLite en esta computadora. Funciona sin
                conexión a Internet con identidad institucional, fichas PDF A4, trazabilidad Excel,
                auditoría inmutable y copias de seguridad locales.
              </p>

              {accessStatus ? (
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg p-5 space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h2 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                        {accessStatus === 'inactive'
                          ? 'Cuenta institucional inactiva'
                          : 'Acceso no autorizado'}
                      </h2>
                      <p className="text-xs text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
                        {accessStatus === 'inactive'
                          ? `La cuenta ${accessEmail || ''} se encuentra temporalmente desactivada. Comunicate con el administrador institucional o general para reactivar el acceso.`
                          : 'No se pudo validar tu sesión local. Iniciá sesión nuevamente con tu usuario y contraseña.'}
                      </p>
                    </div>
                  </div>
                  {onSignOut && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={onSignOut}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Volver al inicio de sesión
                      </button>
                    </div>
                  )}
                </div>
              ) : requiresSetup ? (
                <form
                  onSubmit={handleSetupSubmit}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xs"
                >
                  <div className="flex items-start gap-2.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <ShieldCheck className="w-5 h-5 text-[#0F3D6E] dark:text-sky-400 shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Configuración inicial — Crear Administrador General
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Primera ejecución detectada. Creá la cuenta principal que administrará las
                        instituciones, usuarios y copias de seguridad en esta computadora.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nombre y apellido completo *
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="name"
                        value={setupFullName}
                        onChange={(e) => setSetupFullName(e.target.value)}
                        placeholder="Ej. María Laura Sosa"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nombre de usuario *
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="username"
                        value={setupUsername}
                        onChange={(e) => setSetupUsername(e.target.value)}
                        placeholder="admin"
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Correo institucional (opcional)
                      </label>
                      <input
                        type="email"
                        autoComplete="email"
                        value={setupEmail}
                        onChange={(e) => setSetupEmail(e.target.value)}
                        placeholder="direccion@escuela.edu.ar"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Cargo / Función
                      </label>
                      <input
                        type="text"
                        value={setupJobTitle}
                        onChange={(e) => setSetupJobTitle(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Contraseña *
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={setupPassword}
                          onChange={(e) => setSetupPassword(e.target.value)}
                          placeholder="Mínimo 8 caracteres"
                          className={`${INPUT_CLASS} pr-9`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                          aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Confirmar contraseña *
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        placeholder="Repetí la contraseña"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    La contraseña debe tener al menos 8 caracteres con letras y números. Se almacena
                    cifrada mediante scrypt con sal única en SQLite local.
                  </p>

                  {error && (
                    <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-700 dark:text-rose-300">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-60 transition-colors"
                  >
                    <UserPlus className="w-4 h-4" />
                    {loading ? 'Creando cuenta principal...' : 'Crear Administrador General e ingresar'}
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={handleLoginSubmit}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xs max-w-md"
                >
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <KeyRound className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400" />
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Iniciar sesión en la plataforma local
                    </h2>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Usuario o correo institucional
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        autoComplete="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="ej.: admin o secretaria"
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Contraseña
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Ingresá tu contraseña"
                          className={`${INPUT_CLASS} pr-9`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                          aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {error && (
                    <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-700 dark:text-rose-300">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F3D6E] dark:bg-sky-600 rounded-md hover:bg-[#0B2F56] dark:hover:bg-sky-500 disabled:opacity-60 transition-colors"
                  >
                    <LogIn className="w-4 h-4" />
                    {loading ? 'Verificando credenciales...' : 'Ingresar al sistema'}
                  </button>
                </form>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 mt-8 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <CalendarRange className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
                  <span>Multianual y multinivel</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Configurá salas, grados, cursos, turnos y carreras independientes para cada ciclo lectivo.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <History className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
                  <span>Trazabilidad y roles</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Cada inscripción registra automáticamente responsable, fecha, hora y auditoría inmutable.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <FileSpreadsheet className="w-4 h-4 text-[#0F3D6E] dark:text-sky-400 shrink-0" />
                  <span>PDF A4 y Excel offline</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Generá fichas con identidad institucional y planillas Excel sin depender de Internet.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[320px] rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 relative">
              {!imageError ? (
                <img
                  src={HERO_IMAGE_PATH}
                  alt="Establecimiento educativo de la Provincia de Tucumán"
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="w-full h-full object-cover lg:h-full"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-10 bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 text-slate-600 dark:text-slate-300 gap-3">
                  <BookOpen className="w-10 h-10 text-[#0F3D6E] dark:text-sky-400" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Plataforma Multinivel y Multiinstitucional de Gestión Escolar
                  </p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent p-6 text-white">
                <div className="text-xs text-slate-200">
                  Inicial · Primaria · Secundaria · Superior · Técnica · Especial · EPJA
                </div>
                <div className="text-sm font-semibold mt-1">
                  Datos aislados por establecimiento, protegidos localmente en SQLite con copias de seguridad
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

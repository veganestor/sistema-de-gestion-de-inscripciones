@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

cd /d "%~dp0"

set "APP_HOST=127.0.0.1"
set "APP_PORT=3000"
set "APP_URL=http://%APP_HOST%:%APP_PORT%"
set "PID_FILE=%~dp0data\server.pid"
set "LOG_FILE=%~dp0data\server.log"

echo ============================================================================
echo   PLATAFORMA DE GESTION ESCOLAR LOCAL - TUCUMAN (SQLite)
echo ============================================================================
echo.

REM 1. Comprobar que Node.js este instalado y tenga version 22 o superior
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] No se encontro Node.js instalado en esta computadora.
  echo         Descarga e instala Node.js 22 LTS o superior desde https://nodejs.org
  echo         y vuelve a ejecutar este archivo.
  echo.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%V in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%V"
if %NODE_MAJOR% LSS 22 (
  echo [ERROR] Se detecto Node.js version %NODE_MAJOR%, pero esta plataforma requiere
  echo         Node.js 22 o superior para utilizar el motor nativo SQLite ^(node:sqlite^).
  echo         Actualiza Node.js desde https://nodejs.org y vuelve a intentar.
  echo.
  pause
  exit /b 1
)
echo [OK] Node.js detectado ^(version mayor: %NODE_MAJOR%^).

REM 2. Crear carpetas locales persistentes necesarias
if not exist "%~dp0data" mkdir "%~dp0data"
if not exist "%~dp0backups" mkdir "%~dp0backups"
echo [OK] Carpetas data\ y backups\ verificadas.

REM 3. Evitar multiples instancias del servidor sobre la misma base SQLite
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%APP_URL%/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
  echo [INFO] La plataforma ya se encuentra en ejecucion en %APP_URL%.
  echo        No se iniciara una segunda instancia para proteger la base SQLite.
  echo        Abriendo el navegador...
  start "" "%APP_URL%"
  timeout /t 2 /nobreak >nul
  exit /b 0
)

if exist "%PID_FILE%" (
  set /p EXISTING_PID=<"%PID_FILE%"
  if defined EXISTING_PID (
    tasklist /FI "PID eq !EXISTING_PID!" /NH 2>nul | findstr /C:"!EXISTING_PID!" >nul 2>&1
    if !ERRORLEVEL! EQU 0 (
      echo [AVISO] Existe un proceso local activo ^(PID !EXISTING_PID!^).
      echo         Si el navegador no responde, ejecuta detener-plataforma.bat primero.
      start "" "%APP_URL%"
      pause
      exit /b 0
    ) else (
      del /f /q "%PID_FILE%" >nul 2>&1
    )
  )
)

REM 4. Comprobar dependencias instaladas (node_modules)
if not exist "%~dp0node_modules" (
  echo [INFO] Instalando dependencias por unica vez ^(requiere conexion a Internet^)...
  call npm install
  if errorlevel 1 (
    echo.
    echo [ERROR] No se pudieron instalar las dependencias de Node.js.
    echo         Verifica que tengas conexion a Internet durante la primera instalacion
    echo         o copia la carpeta node_modules desde una instalacion ya preparada.
    echo.
    pause
    exit /b 1
  )
)
echo [OK] Dependencias locales verificadas.

REM 5. Compilar interfaz de produccion si dist\index.html no existe (funciona sin Internet)
if not exist "%~dp0dist\index.html" (
  echo [INFO] Compilando la interfaz local de produccion ^(primera ejecucion^)...
  call npm run build
  if errorlevel 1 (
    echo.
    echo [ERROR] Fallo la compilacion inicial de la interfaz ^(npm run build^).
    echo.
    pause
    exit /b 1
  )
)
echo [OK] Interfaz compilada lista en dist\.

REM 6. Iniciar el servidor Express en modo local exclusivo (127.0.0.1:3000)
set "NODE_ENV=production"
set "HOST=%APP_HOST%"
set "PORT=%APP_PORT%"

echo [INFO] Iniciando servidor local SQLite en %APP_URL%...
echo        Base de datos persistente: %~dp0data\gestion_escolar.sqlite
echo.

if exist "%~dp0node_modules\.bin\tsx.cmd" (
  start "Plataforma Escolar - Servidor Local SQLite" /MIN cmd /c "set NODE_ENV=production&& set HOST=%APP_HOST%&& set PORT=%APP_PORT%&& \"%~dp0node_modules\.bin\tsx.cmd\" \"%~dp0server.ts\" 1>>\"%LOG_FILE%\" 2>&1"
) else (
  start "Plataforma Escolar - Servidor Local SQLite" /MIN cmd /c "set NODE_ENV=production&& set HOST=%APP_HOST%&& set PORT=%APP_PORT%&& node \"%~dp0server.ts\" 1>>\"%LOG_FILE%\" 2>&1"
)

REM 7. Esperar hasta 25 segundos a que el servidor responda antes de abrir el navegador
set "READY=0"
for /L %%I in (1,1,25) do (
  powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%APP_URL%/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
  if !ERRORLEVEL! EQU 0 (
    set "READY=1"
    goto :server_ready
  )
  timeout /t 1 /nobreak >nul
)

:server_ready
if "%READY%"=="1" (
  echo [OK] Servidor local iniciado correctamente en %APP_URL%.
  echo      Para cerrar el sistema de forma segura, ejecuta detener-plataforma.bat.
  echo.
  start "" "%APP_URL%"
  timeout /t 3 /nobreak >nul
  exit /b 0
) else (
  echo.
  echo [ERROR] El servidor local no respondio en %APP_URL% despues de 25 segundos.
  echo         Ultimas lineas del registro ^(%LOG_FILE%^):
  echo ----------------------------------------------------------------------------
  if exist "%LOG_FILE%" (
    powershell -NoProfile -Command "Get-Content -Path '%LOG_FILE%' -Tail 25"
  ) else (
    echo ^(No se genero archivo de registro.^)
  )
  echo ----------------------------------------------------------------------------
  echo.
  pause
  exit /b 1
)

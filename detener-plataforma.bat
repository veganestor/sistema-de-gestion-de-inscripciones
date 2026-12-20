@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

cd /d "%~dp0"

set "APP_PORT=3000"
set "PID_FILE=%~dp0data\server.pid"
set "STOPPED=0"

echo ============================================================================
echo   DETENER PLATAFORMA DE GESTION ESCOLAR LOCAL - TUCUMAN
echo ============================================================================
echo.

REM 1. Intentar detener ordenadamente usando el PID registrado por el servidor
if exist "%PID_FILE%" (
  set /p SERVER_PID=<"%PID_FILE%"
  if defined SERVER_PID (
    echo [INFO] Deteniendo servidor local ^(PID !SERVER_PID!^)...
    taskkill /PID !SERVER_PID! /T >nul 2>&1
    timeout /t 2 /nobreak >nul
    tasklist /FI "PID eq !SERVER_PID!" /NH 2>nul | findstr /C:"!SERVER_PID!" >nul 2>&1
    if !ERRORLEVEL! EQU 0 (
      taskkill /PID !SERVER_PID! /T /F >nul 2>&1
      timeout /t 1 /nobreak >nul
    )
    del /f /q "%PID_FILE%" >nul 2>&1
    set "STOPPED=1"
  )
)

REM 2. Verificar si aun queda algun proceso escuchando en el puerto local 3000
for /f "tokens=5" %%P in ('netstat -ano 2^>nul ^| findstr /R /C:"127\.0\.0\.1:%APP_PORT% .*LISTENING"') do (
  if not "%%P"=="0" (
    echo [INFO] Cerrando instancia restante en puerto %APP_PORT% ^(PID %%P^)...
    taskkill /PID %%P /T /F >nul 2>&1
    set "STOPPED=1"
  )
)

REM 3. Cerrar ventana minimizada del servidor si quedo abierta
taskkill /FI "WINDOWTITLE eq Plataforma Escolar - Servidor Local SQLite*" /T >nul 2>&1

if "%STOPPED%"=="1" (
  echo [OK] Servidor local detenido correctamente.
  echo      La base de datos SQLite en data\gestion_escolar.sqlite fue liberada de forma segura.
) else (
  echo [INFO] No se encontro ninguna instancia activa de la plataforma en ejecucion.
)

echo.
pause
exit /b 0

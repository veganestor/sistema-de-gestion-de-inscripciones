# Guía de Instalación y Uso Local en Windows

**Plataforma de Gestión Escolar Multinivel y Multiinstitucional — Tucumán**  
Arquitectura 100 % local: **Node.js + Express + SQLite** (sin Internet ni servicios en la nube).

---

## 1. Requisitos del equipo

- **Sistema operativo:** Windows 10 o Windows 11 (64 bits).
- **Node.js:** Versión **22 LTS o superior** (requerido por el motor SQLite integrado `node:sqlite`).
- **Navegador web moderno:** Google Chrome, Microsoft Edge o Mozilla Firefox.
- **Espacio en disco:** Al menos 500 MB libres (más espacio adicional para copias de seguridad históricas).
- **Conexión a Internet:**
  - Solo necesaria **una única vez** durante la instalación inicial de dependencias (`npm install`), salvo que se copie la carpeta completa ya instalada desde otro equipo.
  - Para el uso diario (login, inscripciones, legajos, PDFs, Excel, auditoría, Centro de Ayuda y respaldos), **NO se requiere Internet**.

---

## 2. Instalación inicial paso a paso

1. **Instalar Node.js 22 LTS (o superior):**
   - Descargar el instalador oficial de Windows (`.msi`) desde [https://nodejs.org](https://nodejs.org).
   - Ejecutar el instalador dejando las opciones predeterminadas (incluye `npm` y agrega `node` al `PATH`).
   - Verificar abriendo **Símbolo del sistema (CMD)** o **PowerShell** y ejecutando:
     ```bat
     node -v
     ```
     Debe mostrar `v22.x.x` o superior.

2. **Ubicar la carpeta de la plataforma en una ruta fija del equipo:**
   - Ejemplo recomendado: `C:\GestionEscolar\`
   - Evitar carpetas sincronizadas automáticamente por OneDrive/Dropbox mientras el servidor está encendido para no generar bloqueos sobre el archivo SQLite.

3. **Instalar dependencias y compilar la interfaz (primera vez):**
   - Abrir una terminal dentro de la carpeta del proyecto (por ejemplo `C:\GestionEscolar\`) y ejecutar:
     ```bat
     npm install
     npm run build
     ```
   - Una vez finalizados ambos comandos, la computadora puede desconectarse completamente de Internet.

---

## 3. Cómo iniciar y detener la plataforma diariamente

### Iniciar la plataforma
- Hacer doble clic en **`iniciar-plataforma.bat`**.
- El lanzador realiza automáticamente:
  1. Verificación de Node.js 22+.
  2. Creación de las carpetas persistentes `data\` y `backups\`.
  3. Control de instancia única (si la plataforma ya estaba abierta, simplemente abre el navegador sin duplicar el servidor ni dañar la base SQLite).
  4. Arranque del servidor local exclusivamente en **`http://127.0.0.1:3000`** (solo accesible desde esta computadora).
  5. Apertura automática de la plataforma en el navegador predeterminado.

### Detener la plataforma de forma segura
- Antes de apagar la computadora o copiar manualmente archivos de `data\`, hacer doble clic en **`detener-plataforma.bat`**.
- Esto cierra ordenadamente el servidor local y libera la base de datos SQLite sin pérdida de datos.

---

## 4. Primer ingreso (configuración inicial)

Al abrir `http://127.0.0.1:3000` por primera vez sobre una base vacía:

1. Aparecerá la pantalla de **Configuración inicial del Administrador General**.
2. Completar nombre completo, nombre de usuario (ej. `admin`), correo institucional (opcional) y una contraseña segura (mínimo 8 caracteres con letras y números).
3. Al confirmar, se creará la cuenta y el sistema te guiará por el **Asistente de configuración de la primera institución educativa** (nivel, modalidad, turnos habilitados, ciclo lectivo inicial y plantilla de ficha PDF).
4. Desde **Usuarios y roles** podrás dar de alta cuentas locales adicionales para:
   - Administrador Institucional
   - Personal Administrativo / Secretaría
   - Consulta / Solo lectura

---

## 5. Funcionamiento sin Internet y Asistente Virtual opcional

- **100 % operativo sin conexión:** inicio de sesión, gestión multiinstitucional, ciclos lectivos, cursos y turnos independientes, altas/ediciones/reinscripciones, pases, auditoría, fichas PDF A4 de 2 páginas, exportación a Excel, copias de seguridad y Centro de Ayuda interactivo.
- **Asistente Virtual:** sin conexión a Internet (o sin `GEMINI_API_KEY` en `.env`), responde automáticamente mediante la **base de conocimientos local integrada**. Si en algún momento deseás habilitar respuestas ampliadas con Gemini AI, creá un archivo `.env` basado en `.env.example` y configurá `GEMINI_API_KEY`.

---

## 6. Solución de problemas frecuentes

| Problema | Solución |
| --- | --- |
| *"No se encontró Node.js instalado"* | Instalar Node.js 22 LTS desde `nodejs.org` y reiniciar la ventana de comandos. |
| *"Se detectó Node.js versión 18/20"* | Actualizar a Node.js 22 LTS o superior para soporte nativo de `node:sqlite`. |
| *"El puerto 3000 ya está en uso"* | Ejecutar `detener-plataforma.bat` y luego volver a abrir `iniciar-plataforma.bat`. |
| *Windows SmartScreen muestra advertencia al abrir el `.bat`* | Hacer clic en **Más información → Ejecutar de todas formas** (el script es código local de texto plano auditable). |
| *No carga la pantalla tras un error* | Revisar el archivo de registro `data\server.log`. |

# Manual de Copias de Seguridad y Recuperación (SQLite)

**Plataforma de Gestión Escolar Local — Tucumán**

Toda la información escolar (instituciones, ciclos lectivos, cursos, turnos, alumnos, inscripciones, usuarios locales, auditoría y contenidos de ayuda) se almacena de forma permanente en una única base de datos SQLite en tu computadora.

---

## 1. Dónde se guardan los datos

- **Base de datos operativa:** `data\gestion_escolar.sqlite` (junto con archivos temporales WAL `gestion_escolar.sqlite-wal` y `gestion_escolar.sqlite-shm` mientras el servidor está activo).
- **Copias de seguridad generadas por el sistema:** carpeta `backups\` (fuera de cualquier carpeta pública web).

> **Importante:** Nunca copies manualmente `data\gestion_escolar.sqlite` mientras el servidor está en ejecución. Para copias en caliente, usá siempre el botón **Crear copia de seguridad ahora** dentro de la plataforma (utiliza `VACUUM INTO`, seguro con modo WAL), o detené primero el sistema con `detener-plataforma.bat`.

---

## 2. Cómo crear una copia de seguridad manual

1. Iniciar sesión como **Administrador General** o **Administrador Institucional**.
2. Ingresar al menú **Ciclos y oferta** (o hacer clic en el botón **Respaldos** en la barra superior) y abrir la pestaña **Copias de seguridad**.
3. Opcionalmente escribir una nota descriptiva (ej. *"Cierre de inscripciones marzo 2027"*).
4. Hacer clic en **Crear copia de seguridad ahora**.
5. El sistema automáticamente:
   - Genera una instantánea consistente en modo WAL (`VACUUM INTO`).
   - Verifica la integridad completa con `PRAGMA integrity_check` y comprueba las 12 tablas principales.
   - Calcula la huella criptográfica **SHA-256** del archivo `.sqlite`.
   - Guarda el registro en el historial y en la auditoría.
6. Hacer clic en **Descargar `.sqlite`** para guardar una copia externa.

---

## 3. Respaldos automáticos periódicos

Solo el **Administrador General** puede modificar la política de respaldos automáticos desde **Ciclos y oferta → Copias de seguridad**:

- **Activar / desactivar respaldos automáticos.**
- **Intervalo:** cada cuántas horas se genera una copia automática mientras la plataforma esté en ejecución (por defecto cada 24 horas).
- **Retención máxima:** cantidad de copias automáticas recientes que se conservan en `backups\` antes de rotar las más antiguas (los respaldos manuales y `pre_restore` nunca se borran automáticamente).

---

## 4. Recomendación de resguardo externo (Regla 3-2-1)

Para proteger los datos escolares ante rotura de disco, corte eléctrico o robo del equipo:

1. **Copia diaria local:** dejar activos los respaldos automáticos en `backups\`.
2. **Copia semanal en pendrive o disco externo:** descargar el último `.sqlite` desde la interfaz (o copiar el contenido de `backups\`) a un pendrive guardado en dirección/secretaría.
3. **Copia mensual fuera del edificio:** conservar un respaldo verificado en otro dispositivo seguro de la institución.

---

## 5. Cómo restaurar una copia de seguridad

La restauración de la base de datos es una operación exclusiva del **Administrador General** y cuenta con múltiples protecciones:

1. Ir a **Ciclos y oferta → Copias de seguridad**.
2. Elegir una de las dos opciones:
   - **Desde el historial:** hacer clic en **Restaurar** junto a un respaldo guardado en `backups\`.
   - **Desde archivo externo:** seleccionar un archivo `.sqlite` descargado previamente (por ejemplo desde un pendrive).
3. En la ventana de confirmación, escribir exactamente la palabra **`RESTAURAR`** y confirmar.
4. Antes de reemplazar cualquier dato, el sistema realiza automáticamente:
   - Validación de cabecera SQLite (`SQLite format 3`), `PRAGMA integrity_check` y verificación de las 12 tablas requeridas (si el archivo está dañado o es inválido, se rechaza sin tocar la base actual).
   - Creación obligatoria de un **respaldo preventivo de seguridad (`pre_restore`)** de la base vigente en `backups\`.
   - Reemplazo atómico seguro y reapertura inmediata de SQLite.
   - Registro del evento en el historial de respaldos y en la auditoría.

---

## 6. Recuperación ante cambio o rotura de computadora

Si necesitás trasladar la plataforma a una computadora Windows nueva:

1. Instalar **Node.js 22 LTS** en el equipo nuevo y copiar la carpeta del proyecto (ver `README-INSTALACION.md`).
2. Copiar tu último archivo de respaldo `.sqlite` verificado (desde el pendrive) dentro de `data\` y renombrarlo exactamente a:
   ```text
   data\gestion_escolar.sqlite
   ```
   *(Asegurarte de que no existan archivos viejos `gestion_escolar.sqlite-wal` ni `gestion_escolar.sqlite-shm` en `data\`.)*
3. Ejecutar **`iniciar-plataforma.bat`**.
4. Iniciar sesión con tu usuario y contraseña habituales: todas las instituciones, alumnos, inscripciones, usuarios y auditoría estarán disponibles inmediatamente.

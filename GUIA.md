# Control Médico Familiar: cómo ponerla en celulares y PC

## 0. Antes de todo
En la app anterior (en el equipo donde tenga sus datos) toque **Descargar respaldo**. La app nueva no ve esos datos sola: se importan.

## 1. Publicarla (GitHub Pages)
1. Cree en github.com un repositorio nuevo, público, por ejemplo `salud-familia`.
2. **Add file → Upload files** y suba el contenido de esta carpeta (no la carpeta).
3. **Settings → Pages → Deploy from a branch → main / (root) → Save**.
4. En unos minutos queda en `https://SU-USUARIO.github.io/salud-familia/`.

El código es público; los datos no van en él. Nunca suba respaldos (`.json`) al repositorio.

## 2. Instalarla
- **Android (Chrome):** abra el enlace, menú ⋮ → **Instalar app** o **Agregar a pantalla de inicio**.
- **PC (Chrome o Edge):** icono de instalar en la barra de direcciones.

En **Ajustes → Importar respaldo** cargue el archivo del paso 0. Si va a sincronizar, puede hacer primero el paso 3.

## 3. Sincronizar la familia (Firebase)
1. En console.firebase.google.com cree un proyecto (no necesita Analytics).
2. **Authentication → Sign-in method → Google → Habilitar**.
3. **Authentication → Settings → Authorized domains → Add**: `SU-USUARIO.github.io`.
4. **Firestore Database → Create database**, en modo producción.
5. Pestaña **Rules**: pegue `firestore.rules`, ponga los correos de su familia y **Publish**.
6. **Project settings → Your apps → Web (</>)**: copie los datos `apiKey`, `authDomain`, `projectId`, `appId`.
7. Edite `config.js` en GitHub con esos datos. El `apiKey` puede ser público: quien protege los datos son las reglas.
8. En cada equipo: **Ajustes → Entrar con Google**.

Empiece por el equipo que tiene los datos correctos.

## 4. Comprobar antes de confiar en ella
- Marque una toma en un celular y confirme que aparece en el otro.
- Entre con un correo que no esté en las reglas: no debe ver nada.
- Ponga el celular en modo avión, marque una toma y vuelva a conectar.

## Límites
- La app no envía notificaciones propias. Para alarmas use los botones de calendario (en Medicinas y Citas).
- Si cambia o borra un medicamento o una cita, cambie también el evento del calendario.
- Si dos personas editan el mismo registro a la vez, queda el último cambio.

# THGM Forever

Bot de Discord para jugadores de WoW Forever. Configura la pasarela de ingreso, registra personajes, aplica roles de acceso y avisa a reclutadores. La Guild verifica la pertenencia y el personaje dentro del juego.

## 1. Qué necesitas para probar en un servidor nuevo

- Tu servidor de Discord y una cuenta con **Gestionar servidor**, **Gestionar canales** y **Gestionar roles**. El propietario ya tiene estos permisos.
- Una aplicación propia de Discord. La añades al servidor con el enlace privado que genera Discord Developer Portal.
- Un equipo que ejecute el bot durante la prueba. Puedes usar tu PC con Node.js **22.13 o posterior**. Para operar con tu PC apagada, despliega el bot en un equipo de alojamiento con Node.js o Docker.

El asistente de Discord creará los canales y roles del bot en un servidor vacío. GitHub guarda el código. El enlace de Discord autoriza la instalación en tu servidor. [Guía oficial de Discord](https://docs.discord.com/developers/quick-start/getting-started)

## 2. Probar directamente en Discord

### 2.1. Añadir la aplicación al servidor

1. En el [portal de desarrolladores de Discord](https://discord.com/developers/applications), selecciona **New Application** y crea `THGM Forever`.
2. En **Bot**, activa **Server Members Intent**. Obtén el token con **Reset Token** si hace falta. Guarda el token solo en el equipo que ejecutará el bot.
3. En **Installation**, habilita **Guild Install**, elige **Discord Provided Link** y añade los scopes `bot` y `applications.commands`. Elige los permisos de esta tabla.
4. Abre el enlace generado, pulsa **Añadir al servidor** y selecciona tu servidor de pruebas. La aplicación aparecerá en **Ajustes del servidor → Integraciones**.

| Permiso del bot | Cuándo se usa |
|---|---|
| Gestionar canales | Crear los canales del asistente y actualizar sus permisos cuando confirmes un plan. |
| Gestionar roles | Crear los roles del bot, configurar permisos de canal y asignar roles a los jugadores. |
| Gestionar apodos | Actualizar el apodo del jugador con su personaje principal. |
| Ver canales, Enviar mensajes, Insertar enlaces y Leer historial | Publicar los paneles y avisos, guardar y recuperar el historial. |

Para estos permisos, el valor OAuth2 combinado es `402738192`. Deja **Administrador** desactivado e **Interactions Endpoint URL** vacío. [Permisos de Discord](https://docs.discord.com/developers/topics/permissions)

### 2.2. Encender el bot para la prueba local

1. En la carpeta del proyecto, copia `.env.example` como `.env` si aún no tienes ese archivo.
2. En `.env`, coloca el token en `DISCORD_TOKEN` y el ID del servidor en `DISCORD_GUILD_ID`. Para copiar el ID, activa **Modo desarrollador** en **Discord → Ajustes de usuario → Avanzado**, haz clic derecho en el icono del servidor y selecciona **Copiar ID del servidor**.
3. En PowerShell, abre la carpeta del proyecto. Si acabas de descargarlo, ejecuta una vez `npm.cmd ci` para instalar las dependencias. Luego ejecuta `npm.cmd start` para encender el bot. El mensaje con `/thgm-start disponible` indica que ya puedes volver a Discord. Si ya lo tienes alojado, comprueba ese mensaje en los registros del alojamiento.

La consola inicia el programa en tu PC para esta prueba. Mantén abierta la ventana mientras pruebas. Usa **Ctrl+C** para apagar el bot.

### 2.3. Ejecutar el asistente en Discord

1. Escribe `/thgm-start` en un canal de texto con una cuenta que tenga **Gestionar canales** y **Gestionar roles**. El bot prepara `#thgm-commands` y los dos canales de almacenamiento interno, asigna `thgm-installer-user` y te da el enlace al canal de comandos.
2. Dentro de `#thgm-commands`, escribe `/thgm-configurar`. Elige **Español** o **English** una sola vez para el asistente y el bot. Pulsa **Ingresar nombre** y escribe el nombre de tu hermandad de WoW Forever.
3. Para cada canal, elige una categoría o **Sin categoría**. También puedes seleccionar un canal de reglas existente que sea visible para los nuevos miembros.
4. Selecciona los canales existentes que quieres proteger y pulsa **Revisar plan**. Si confirmas **Aplicar y publicar**, en esos canales se reserva **Ver canal** para el instalador, el bot y quienes obtengan el rol nuevo de acceso. El propietario y los administradores conservan acceso por los permisos propios de Discord.
5. El bot publica el reglamento completo en el canal de reglas elegido, junto con el botón **Aceptar reglas**. Si el panel ya existe, actualiza el mismo mensaje cuando cambia el reglamento.

| Español / Inglés | Responsabilidad |
|---|---|
| `#thgm-commands` | Asistente y comandos de instalación. |
| `#thgm-config` | Nombre de la hermandad, idioma, canales, roles y progreso de la instalación. |
| `#thgm-database` | Eventos internos que permiten recuperar registros, aceptación de normas y referencias a paneles. |
| `#normas` / `#rules` | Reglamento de la Guild y panel de aceptación. |
| `#inscripcion` / `#registration` | Panel compartido que abre un formulario privado por jugador. |
| `#registros` / `#records` | Fichas con el personaje, jugador, raza, clase, función, profesiones y fecha. El rol **Reclutadores** permite consultar el canal. |

Los roles nuevos son **Aceptar Reglas**, **Personaje Registrado**, **Acceso básico** y **Reclutadores**, o sus equivalentes en inglés. Si la instalación se interrumpe, vuelve a `#thgm-commands` y abre `/thgm-configurar` para reanudar el plan guardado. Los canales internos conceden acceso explícito solo al bot. Discord permite al propietario y a quienes tienen **Administrador** ver los canales privados. Conserva los mensajes de ambos canales internos. [Permisos de Discord](https://docs.discord.com/developers/topics/permissions)

En una instalación activa, abre `/thgm-configurar`, pulsa **Cambiar nombre** si ya hay uno guardado y confirma el plan con **Aplicar y publicar**. El bot guarda el nombre y actualiza los paneles de reglas e inscripción.

### 2.4. Comprobar con una cuenta de jugador

1. Antes de aceptar las reglas, confirma que la cuenta puede ver el canal de reglas. El canal de inscripción y los canales protegidos deben estar ocultos.
2. Pulsa **Aceptar reglas**. Debe aparecer el canal de inscripción. Los demás canales protegidos se habilitan tras registrar un personaje.
3. Registra un personaje de prueba. Comprueba el apodo y el acceso a los canales que elegiste proteger.
4. Reinicia el bot y verifica **Ver mis personajes**. Vuelve a abrir `/thgm-configurar` y verifica que reconoce los recursos existentes. [Pruebas de aceptación A01–A16](docs/PROJECT.md#pruebas-de-aceptación-pendientes-en-discord-real)

## 3. Mantener el bot funcionando desde un alojamiento

El alojamiento obtiene el código de GitHub y mantiene una sola instancia del bot conectada. Usa la receta incluida en `Dockerfile` o instala las dependencias con `npm ci` y configura `node src/index.js` como proceso continuo con Node.js 22.13+. En ambos casos, define `DISCORD_TOKEN` y `DISCORD_GUILD_ID` como variables de entorno del alojamiento. Con Docker Compose, coloca esas variables en el `.env` del alojamiento y ejecuta `docker compose up --build -d`.

GitHub Pages aloja sitios estáticos. Los trabajos de GitHub Actions en runners de GitHub terminan al alcanzar seis horas. Para operación permanente, usa un servicio que ejecute el proceso continuamente. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Límites de GitHub Actions](https://docs.github.com/en/actions/reference/limits)

Si pasas de la PC al alojamiento, apaga primero la instancia de prueba. Usa la misma aplicación de Discord y el mismo ID del servidor. El bot recupera su configuración y los registros desde Discord.

## Instalaciones existentes y recuperación

- Una instalación anterior puede continuar con sus IDs y su historial hasta que el instalador confirme el nuevo asistente. La instalación nueva crea fichas en su propio canal de registros y conserva los registros anteriores en el canal anterior. [Plantilla de entorno](.env.example)
- En instalaciones que ya usaron `/thgm-start`, el bot crea los canales internos al arrancar. Copia la configuración y los eventos técnicos a sus destinos antes de reemplazar los mensajes técnicos de `#thgm-commands` con avisos de archivado. Las fichas se consultan con el rol **Reclutadores**.
- Ante una escritura incierta, revisa los registros del bot y el historial antes de reintentar. Una interrupción entre publicar un panel y guardar su identificador puede dejar un duplicado.
- Usa `/thgm-panel` para actualizar los paneles y `/thgm-sync` para reconciliar roles y apodo de un miembro. El catálogo inicial de razas, clases, funciones y profesiones sigue pendiente de validación en WoW Forever.

[Estado del proyecto](MAESTRO-DESARROLLO.md) · [Arquitectura y pruebas de aceptación](docs/PROJECT.md) · [Resultados de pruebas](docs/TEST-RESULTS.txt)

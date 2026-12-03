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
3. En PowerShell, abre la carpeta del proyecto. Si acabas de descargarlo, ejecuta una vez `npm.cmd ci` para instalar las dependencias. Luego ejecuta `npm.cmd start` para encender el bot. El mensaje con `/thgm-configurar disponible` indica que ya puedes volver a Discord.

La consola inicia el programa en tu PC para esta prueba. Mantén abierta la ventana mientras pruebas. Usa **Ctrl+C** para apagar el bot.

### 2.3. Ejecutar el asistente en Discord

1. En Discord, escribe `/thgm-configurar` en un canal donde puedas usar comandos. El bot muestra en privado los recursos que detectó y las acciones que propone.
2. Pulsa **Aplicar y publicar**. El bot configura los roles, los canales y sus permisos, y publica los paneles de reglas e inscripción.
3. Publica el texto de tu reglamento en `#thgm-normas`. Asigna **THGM · Reclutadores** únicamente a las personas que deban ver los avisos. Puedes retirar **Gestionar canales** al bot tras la instalación. Si vuelves a confirmar un plan que cambia canales o permisos, tendrás que habilitarlo temporalmente.

| Canal creado | Quién puede verlo |
|---|---|
| `#thgm-normas` | Todos los jugadores. El bot publica el panel de aceptación. |
| `#thgm-inscripcion` | Jugadores con **Aceptar Reglas**. |
| `#thgm-comunidad` | Jugadores con **THGM · Acceso básico**. El bot lo asigna tras aceptar reglas y registrar un personaje. |
| `#thgm-avisos` | El bot y **THGM · Reclutadores**. |
| `#thgm-registros` | El bot. El propietario y los administradores de Discord conservan su acceso por la jerarquía de permisos. |

El cuarto rol que crea el asistente es **Personaje Registrado**. Si encuentra un canal o rol ajeno con el mismo nombre, detiene el plan para preservar ese recurso. Si la instalación se interrumpe, abre de nuevo `/thgm-configurar` para retomar desde el último avance guardado. Conserva los temas de los canales gestionados y los mensajes de `#thgm-registros`.

### 2.4. Comprobar con una cuenta de jugador

1. Antes de aceptar las reglas, confirma que la cuenta puede ver `#thgm-normas`. Los otros canales gestionados deben estar ocultos.
2. Pulsa **Aceptar reglas**. Debe aparecer `#thgm-inscripcion`. `#thgm-comunidad` se habilita tras registrar un personaje.
3. Registra un personaje de prueba. Comprueba el apodo, el acceso a `#thgm-comunidad` y el aviso privado a reclutadores.
4. Reinicia el bot y verifica **Ver mis personajes**. Vuelve a abrir `/thgm-configurar` y verifica que reconoce los recursos existentes. [Pruebas de aceptación A01–A16](docs/PROJECT.md#pruebas-de-aceptación-pendientes-en-discord-real)

## 3. Mantener el bot funcionando desde un alojamiento

El alojamiento obtiene el código de GitHub y mantiene una sola instancia del bot conectada. Usa la receta incluida en `Dockerfile` o instala las dependencias con `npm ci` y configura `node src/index.js` como proceso continuo con Node.js 22.13+. En ambos casos, define `DISCORD_TOKEN` y `DISCORD_GUILD_ID` como variables de entorno del alojamiento. Con Docker Compose, coloca esas variables en el `.env` del alojamiento y ejecuta `docker compose up --build -d`.

GitHub Pages aloja sitios estáticos. Los trabajos de GitHub Actions en runners de GitHub terminan al alcanzar seis horas. Para operación permanente, usa un servicio que ejecute el proceso continuamente. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Límites de GitHub Actions](https://docs.github.com/en/actions/reference/limits)

Si pasas de la PC al alojamiento, apaga primero la instancia de prueba. Usa la misma aplicación de Discord y el mismo ID del servidor. El bot recupera su configuración y los registros desde Discord.

## Instalaciones existentes y recuperación

- Si ya usas una instalación manual, conserva sus cuatro IDs de canales y tres IDs de roles en el entorno. `/thgm-configurar` verifica esa configuración y publica los paneles con los recursos indicados. La [plantilla de entorno](.env.example) enumera los campos.
- Conserva los mensajes de `#thgm-registros`. Ante una escritura incierta en el historial, revisa la consola y el historial antes de reiniciar. Una interrupción entre enviar un panel o aviso y guardar su confirmación puede dejar un duplicado.
- Usa `/thgm-panel` para actualizar los paneles y `/thgm-sync` para reconciliar roles y apodo de un miembro. El catálogo inicial de razas, clases, funciones y profesiones sigue pendiente de validación en WoW Forever.

[Estado del proyecto](MAESTRO-DESARROLLO.md) · [Arquitectura y pruebas de aceptación](docs/PROJECT.md) · [Resultados de pruebas](docs/TEST-RESULTS.txt)

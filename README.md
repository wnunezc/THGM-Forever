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
5. Para atender otro servidor, añade allí la misma aplicación. El bot registra `/thgm-start` en ese servidor y conserva las configuraciones separadas.

| Permiso del bot | Cuándo se usa |
|---|---|
| Gestionar canales | Crear los canales del asistente y actualizar sus permisos cuando confirmes un plan. |
| Gestionar roles | Crear los roles del bot, configurar permisos de canal y asignar roles a los jugadores. |
| Gestionar apodos | Actualizar el apodo del jugador con su personaje principal. |
| Ver canales, Enviar mensajes, Insertar enlaces y Leer historial | Publicar los paneles y avisos, guardar y recuperar el historial. |

Para estos permisos, el valor OAuth2 combinado es `402738192`. Deja **Administrador** desactivado e **Interactions Endpoint URL** vacío. [Permisos de Discord](https://docs.discord.com/developers/topics/permissions)

### 2.2. Encender el bot para la prueba local

1. En la carpeta del proyecto, copia `.env.example` como `.env` si aún no tienes ese archivo.
2. En `.env`, coloca el token en `DISCORD_TOKEN`. El bot identifica cada servidor a través de Discord.
3. En PowerShell, abre la carpeta del proyecto. Si acabas de descargarlo, ejecuta una vez `npm.cmd ci` para instalar las dependencias. Luego ejecuta `npm.cmd start` para encender el bot. El mensaje con `/thgm-start disponible` indica que ya puedes volver a Discord. Si ya lo tienes alojado, comprueba ese mensaje en los registros del alojamiento.

La consola inicia el programa en tu PC para esta prueba. Mantén abierta la ventana mientras pruebas. Usa **Ctrl+C** para apagar el bot.

### 2.3. Ejecutar el asistente en Discord

1. Escribe `/thgm-start` en un canal de texto con una cuenta que tenga **Gestionar canales** y **Gestionar roles**. El bot prepara `#thgm-commands` y los dos canales de almacenamiento interno, asigna `thgm-installer-user` y te da el enlace al canal de comandos.
2. Dentro de `#thgm-commands`, escribe `/thgm-configurar`. Elige **Español** o **English** una sola vez para el asistente y el bot. Pulsa **Ingresar nombre** y escribe el nombre de tu hermandad de WoW Forever.
3. Para cada canal, elige una categoría o **Sin categoría**. También puedes seleccionar un canal de reglas existente que sea visible para los nuevos miembros.
4. Selecciona los canales existentes que quieres proteger y pulsa **Revisar plan**. Al pulsar **Aplicar y publicar**, el instalador, el bot y el rol de acceso pueden ver los canales seleccionados. El rol de acceso también puede enviar mensajes y responder en foros y canales multimedia. Discord conserva el acceso del propietario y de quienes tienen **Administrador**.
5. El bot publica el reglamento en el idioma configurado para el servidor, junto con el botón **Aceptar reglas**. El texto se mantiene en [`src/rules.js`](src/rules.js). Cuando el bot arranca con una versión que cambia el reglamento, edita el panel existente en el canal elegido.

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

Para habilitar escritura en canales protegidos con una versión anterior, selecciónalos de nuevo en `/thgm-configurar` y confirma el plan. El asistente aplica los permisos únicamente a los canales elegidos.

### 2.4. Comprobar con una cuenta de jugador

1. Antes de aceptar las reglas, confirma que la cuenta puede ver el canal de reglas. El canal de inscripción y los canales protegidos deben estar ocultos.
2. Pulsa **Aceptar reglas**. En la confirmación privada, pulsa **Ir a inscripción** para abrir el canal. Los demás canales protegidos se habilitan tras registrar un personaje.
3. Registra un personaje de prueba. Comprueba el apodo y el acceso a los canales que elegiste proteger.
4. Reinicia el bot y verifica **Ver mis personajes**. Vuelve a abrir `/thgm-configurar` y verifica que reconoce los recursos existentes. [Pruebas de aceptación](docs/PROJECT.md#pruebas-de-aceptación-pendientes-en-discord-real)

En **Funciones de combate**, elige una o dos de las opciones que ofrece la clase entre **DPS**, **Sanador** y **Tanque**.

Al arrancar, THGM crea los roles mencionables **DPS**, **Tanque** y **Sanador**. Asigna a cada miembro todas las funciones de sus personajes registrados, incluida la segunda especialización, y recalcula sus roles cuando edita una ficha. Los perfiles existentes se sincronizan automáticamente. Los roles son decorativos y empiezan sin permisos adicionales. Si el nombre ya está ocupado, THGM usa un nombre propio como `DPS · THGM`. [Roles de Discord](https://docs.discord.com/developers/topics/permissions#role-object)

Para modificar un personaje, abre **Ver mis personajes → Editar personaje**. Selecciona tu ficha, cambia las funciones o los demás datos y pulsa **Continuar**, envía el formulario con el nombre y pulsa **Confirmar**. El bot actualiza el mismo mensaje de ficha y sincroniza el apodo si es tu personaje principal.

Si cambias tu apodo desde **Editar perfil del servidor** mientras el bot está conectado, THGM conserva el apodo personalizado y actualiza **Nombre base** en todas tus fichas de ese servidor. Si el apodo termina con el nombre de tu personaje principal entre paréntesis, la ficha guarda el nombre base sin ese sufijo. Si borras el apodo, se conserva el nombre para mostrar que muestra Discord en ese servidor.

## 3. Mantener el bot funcionando desde un alojamiento

El alojamiento obtiene el código de GitHub y mantiene una sola instancia conectada a todos los servidores donde está instalada la aplicación. Usa la receta incluida en `Dockerfile` o instala las dependencias con `npm ci` y configura `node src/index.js` como proceso continuo con Node.js 22.13+. Define `DISCORD_TOKEN` en el alojamiento. Con Docker Compose, colócalo en el `.env` del alojamiento y ejecuta `docker compose up --build -d`.

GitHub Pages aloja sitios estáticos. Los trabajos de GitHub Actions en runners de GitHub terminan al alcanzar seis horas. Para operación permanente, usa un servicio que ejecute el proceso continuamente. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Límites de GitHub Actions](https://docs.github.com/en/actions/reference/limits)

Si pasas de la PC al alojamiento, apaga primero la instancia de prueba. Usa la misma aplicación de Discord. El bot recupera la configuración y los registros de cada servidor desde sus canales internos.

## Panel de métricas de la hermandad

1. Registra un cliente OAuth en Battle.net. En Northflank, abre **THGM-Forever → Environment → Runtime variables** y guarda las credenciales como `BLIZZARD_CLIENT_ID` y `BLIZZARD_CLIENT_SECRET`. [Portal de Battle.net](https://develop.battle.net/access) · [Variables de ejecución de Northflank](https://northflank.com/docs/v1/application/run/inject-runtime-variables)
2. Desde `#thgm-commands`, el instalador autorizado ejecuta `/thgm-dashboard canal:#metrica-guild region:us`. Selecciona un canal de texto existente y la región de WoW Forever. `us` corresponde a América. Si Blizzard no reconoce el nombre guardado, indica el identificador exacto en la opción `slug`.
3. Revisa la hermandad, la cantidad de personajes y el canal en la vista previa privada. Pulsa **Aplicar y publicar**. El canal conserva quién puede verlo. La escritura queda reservada al bot y al acceso de administración que da Discord. El bot necesita **Ver canal**, **Leer historial**, **Enviar mensajes**, **Insertar enlaces** y **Adjuntar archivos** en ese canal. [Permisos de Discord](https://docs.discord.com/developers/topics/permissions)

La tarjeta muestra el total de personajes, cuántos llegaron a nivel 60, el nivel promedio y el número de clases representadas. Los gráficos de clase y nivel incluyen etiquetas, cantidades y porcentajes. La tarjeta se edita cada 15 minutos y conserva los últimos datos correctos si falla una consulta. Repite el comando en el mismo canal para revisar su configuración. El bot recupera la referencia de la tarjeta desde `#thgm-config` al arrancar.

Si Discord bloquea el acceso al canal de métricas, el comando te indica el canal y el permiso que falta. Abre **Editar canal → Permisos → Añadir miembros o roles**, selecciona **THGM Forever BOT** y activa los permisos indicados. Guarda y repite el comando desde `#thgm-commands`.

## Instalaciones existentes y recuperación

- Ejecuta `/thgm-diagnostico` en un canal de texto del servidor con **Gestionar canales** y **Gestionar roles**. El informe privado comprueba la configuración, la jerarquía del bot, los permisos de sus canales y de los canales protegidos, y los paneles. Es de solo lectura y puede usarse aunque el registro de personajes esté bloqueado.
- Para una instalación anterior con los IDs definidos en el entorno, `DISCORD_GUILD_ID` identifica el servidor al que pertenecen esos recursos. El asistente de los demás servidores guarda sus recursos en Discord. [Plantilla de entorno](.env.example)
- En instalaciones que ya usaron `/thgm-start`, el bot crea los canales internos al arrancar. Copia la configuración y los eventos técnicos a sus destinos antes de reemplazar los mensajes técnicos de `#thgm-commands` con avisos de archivado. Las fichas se consultan con el rol **Reclutadores**.
- Ante una escritura incierta, revisa los registros del bot y el historial antes de reintentar. Una interrupción entre publicar un panel y guardar su identificador puede dejar un duplicado.
- Usa `/thgm-panel` para actualizar los paneles y `/thgm-sync` para reconciliar roles y apodo de un miembro. El catálogo de raza y clase incorpora las combinaciones publicadas por Blizzard para WoW Forever, incluido Cielonato. [Anuncio oficial de Blizzard](https://news.blizzard.com/es-mx/article/24315820/world-of-warcraft-forever-ya-disponible)
- Discord limita el cambio de apodo por jerarquía. El bot conserva la ficha y concluye la tarea una vez aplicados los roles. Si cambia la jerarquía, `/thgm-sync` vuelve a comprobar el apodo. [Jerarquía de permisos de Discord](https://docs.discord.com/developers/topics/permissions#permission-hierarchy)

## Revertir o desinstalar

1. Ejecuta `/thgm-desinstalar revertir` para revisar qué permisos se pueden restaurar. La vista previa es privada. El propietario o el instalador autorizado puede confirmarla. Ambos necesitan **Gestionar servidor** y el instalador necesita, además, **Gestionar canales** y **Gestionar roles**.
2. Al confirmar, se suspende la instalación en ese servidor. El bot compara cada permiso para cada rol o miembro y restaura el valor anterior cuando el valor actual coincide con el que aplicó THGM. Los cambios posteriores en otros permisos se conservan. Si un permiso tiene un tercer valor, el informe lo marca para revisión manual. Esto también usa los planes anteriores conservados en `#thgm-config` o archivados desde `#thgm-commands`. Si la vista previa no encuentra cambios recuperables, solo muestra el informe. Los canales, roles, apodos, fichas y mensajes se conservan.
3. Ejecuta `/thgm-desinstalar retirar` y confirma para que el bot salga de ese servidor. Este paso requiere **Gestionar servidor** y también se puede usar por separado. La aplicación sigue atendiendo los demás servidores. [Discord — Salir de un servidor](https://docs.discord.com/developers/resources/user#leave-guild)

Si quieres reactivar una instalación suspendida, vuelve a confirmar el plan en `#thgm-commands` con `/thgm-configurar`. Si ya retiraste la aplicación, añádela primero de nuevo.

[Estado del proyecto](MAESTRO-DESARROLLO.md) · [Arquitectura y pruebas de aceptación](docs/PROJECT.md) · [Resultados de pruebas](docs/TEST-RESULTS.txt)

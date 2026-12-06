# THGM Forever — especificación

Versión 0.2.0-alpha | 2 diciembre 2026

El [documento maestro](../MAESTRO-DESARROLLO.md) registra el estado vigente y las prioridades.

## Alcance y estado

Proyecto Node.js 22.13+ con discord.js 14.28.1. El dominio, los servicios, la persistencia, el adaptador de Discord y la interfaz tienen responsabilidades separadas. La implementación independiente se inspira en las capturas de Die Besten y referencias públicas documentadas en [Fuentes y licencias](SOURCES.md). La [verificación local](TEST-RESULTS.txt) cubre sintaxis, pruebas automatizadas y dependencias. La aceptación en Discord queda pendiente.

| Requisito | Estado |
|---|---|
| Instalación guiada desde Discord | La versión anterior se observó en el laboratorio. La selección de idioma en un clic, las ubicaciones y la protección por selección quedan pendientes de aceptación en Discord. |
| Panel de normas / aceptación | Implementado, UI real pendiente |
| Etiqueta Aceptar Reglas | Implementado y simulado |
| Wizard privado raza/clase/función/profesiones | Registro y edición implementados. Las nuevas combinaciones de raza y clase se validaron con el anuncio de Blizzard. |
| Modal nombre/apellido, confirmación | Implementado, UI real pendiente |
| Apodo Discord actual (Personaje) | Implementado y simulado |
| Etiqueta Personaje Registrado | Implementado y simulado |
| AND mediante rol técnico de acceso | Implementado y simulado. El asistente configura los permisos de los canales gestionados. |
| Fichas para reclutadores | Disponibles en el canal privado de registros en instalaciones con `/thgm-start`. Las instalaciones anteriores pueden usar su canal de avisos configurado. |
| Personajes secundarios y principal | Implementado y simulado |
| Duplicados | Implementado, incluida concurrencia simulada |
| Persistencia en Discord y recuperación | Implementado y simulado con historial falso |
| Verificación WoW automática | Excluida: requiere otra fuente externa |
| Operación con un host independiente | Probada en Northflank con el servidor de laboratorio. |

## Arquitectura

```mermaid
flowchart TD
 U[Usuario Discord] --> UI[RegistrationUI]
 UI --> S[RegistrationService]
 S --> D[Reglas de dominio]
 S --> R[DiscordRepository]
 R --> J[Canal privado thgm-database]
 R --> M[SQLite en RAM, proyección descartable]
 S --> A[DiscordAdapter]
 A --> G[Roles, apodos y mensajes Discord]
 A --> N[Canal reclutadores]
```

- `src/index.js` y `src/bot.js` conectan el bot a Discord y enrutan eventos por ID de servidor.
- `src/guild-runtime.js` mantiene los comandos, el asistente, el repositorio y la cola de cada servidor.
- `src/diagnostics.js` comprueba en modo de solo lectura la instalación, los roles, el acceso a los canales y sus paneles.
- `src/blizzard.js` consulta Battle.net con credenciales de aplicación y comparte el token entre los servidores.
- `src/dashboard.js`, `src/dashboard-state.js` y `src/dashboard-card.js` gestionan la confirmación del instalador, la referencia persistente del mensaje y los gráficos agregados.
- `src/config.js` valida el catálogo y los IDs manuales de una instalación anterior.
- `src/domain.js`: funciones puras, validación y formato de apodo.
- `src/repository.js`: proyección en memoria, índices, transacciones y consultas.
- `src/discord-repository.js`: journal asíncrono, escritor único, replay, control de secuencia.
- `src/discord-history.js`: paginación compartida de mensajes del bot en Discord.
- `src/service.js`: casos de uso, dependencias inyectadas, bloqueos por miembro, reconciliación y avisos.
- `src/discord-adapter.js`: operaciones Discord y permisos.
- `src/installer.js`: autorización del instalador, configuración persistente y aprovisionamiento confirmado.
- `src/setup.js`: compatibilidad con instalaciones anteriores a `/thgm-start`.
- `src/setup-ui.js`: previsualización y confirmación efímeras del administrador.
- `src/ui.js`: paneles y wizard efímero, sesiones temporales.
- `catalog.json`: catálogo provisional editable.
- `tests`: dobles de Discord, pruebas de reglas, concurrencia y replay.

## Modelo de persistencia

El asistente guarda la identidad del instalador, el nombre de la hermandad, los idiomas, los recursos y el progreso como mensajes propios `THGM-CONFIG/1` en `#thgm-config`. Si el plan supera un mensaje, guarda fragmentos y publica la matriz de referencias al final. El nombre se aplica a los paneles de reglas e inscripción y prevalece sobre `GUILD_NAME` al confirmar el plan. La pasarela guarda la aceptación de reglas y las referencias de paneles en `THGM-OPERATIONS/1` en `#thgm-database`. Ahí también guarda los eventos de personajes en un journal identificado por el ID del canal de registros.

Al actualizar una instalación de `/thgm-start`, el bot crea los dos canales internos y verifica su privacidad. Copia la configuración y los eventos desde `#thgm-commands` y las versiones técnicas de registros anteriores a sus destinos antes de editar los mensajes originales. Una copia existente se compara con el origen para reanudar el traslado. La cola publica una ficha legible por personaje y reconoce las que ya se publicaron o convirtieron. El rol Reclutadores recibe acceso al canal de registros después de la conversión. [Edición de mensajes en Discord](https://docs.discord.com/developers/resources/message#edit-message)

Las instalaciones anteriores conservan el formato y la ubicación original de sus mensajes. La protección de canales existentes requiere revisar y confirmar una selección explícita. El rol de acceso recibe Ver canal y Enviar mensajes. En foros y canales multimedia recibe también Enviar mensajes en hilos para participar en publicaciones. Puedes seleccionar de nuevo los canales protegidos antes de esta actualización. La pasarela conserva los permisos ajenos a esta operación. [Permisos de hilos en Discord](https://docs.discord.com/developers/topics/permissions#inherited-permissions-threads)

Eventos versionados en mensajes del canal privado: accept, add, edit, main, reported, panel. Número de secuencia monotónico. El bot espera confirmación del envío antes de aplicar la mutación al índice RAM. Si falla envío o proyección, bloquea mutaciones hasta reinicio. Durante replay verifica secuencia; solo procesa mensajes propios con prefijo. Se guardan timestamps de aceptación/registro/reporte. La cola de reconciliación se recompone de usuarios conocidos; las notificaciones pendientes se reconstruyen de registros y eventos reported. Unicidad por guild y nombre normalizado; principal único por usuario. No se guardan credenciales ni archivos de datos en Discord. No se requiere proveedor externo de almacenamiento. SQLite en memoria es solo una dependencia integrada de Node. No hay transacciones distribuidas con Discord; una respuesta ambigua requiere revisar/reiniciar, y pueden duplicarse avisos o paneles si cae entre envío y registro de confirmación. Un journal eliminado total o parcialmente al final puede no ser detectable. La eliminación de registros a petición y la recuperación avanzada quedan pendientes; no usar en producción hasta establecer política de retención y privacidad.

El evento `edit` conserva el ID y la fecha original de la ficha. Durante la recuperación, las fichas anteriores empiezan en revisión 0 y los avisos históricos se asocian a esa revisión. Cada edición aumenta la revisión y vuelve a poner su ficha en la cola. Una confirmación de aviso de una revisión anterior mantiene pendiente la ficha nueva. Para recuperar un historial que ya contiene ediciones se requiere una versión que lea el evento `edit`.

Los eventos `add` y `edit` conservan `combatRole` y admiten `secondaryCombatRole` como campo opcional. Al recuperar el historial, las fichas sin ese campo se cargan con una sola función. Una edición con una sola selección también deja vacía la segunda función. La proyección SQLite se reconstruye con el esquema nuevo y los mensajes históricos siguen en su formato original.

El evento `profile` guarda el nombre base y el último nombre visible observado en un perfil personalizado. Incrementa la revisión y vuelve a poner en cola las fichas de esa cuenta en el mismo servidor. Así, un aviso anterior no confirma una ficha desactualizada. La versión nueva lee los eventos históricos sin migrar los mensajes existentes. Una vez guardado un evento `profile`, la recuperación requiere una versión que lo reconozca.

El bot guarda los IDs de los roles decorativos por servidor como mensajes `THGM-COMBAT-ROLES/1` en el canal privado de configuración o en el almacenamiento privado de las instalaciones anteriores. Guarda un identificador temporal antes de crear un rol para que el proceso pueda retomarse tras una interrupción. Cada sincronización calcula todas las funciones distintas de las fichas de ese miembro. Si un rol administrado por THGM se usa para conceder o denegar permisos, el bot omite sus asignaciones hasta que vuelva a ser decorativo.

El dashboard consulta el listado de una hermandad de WoW Forever por región e identificador. La lista se reduce a recuentos por clase y nivel para la tarjeta. El estado `THGM-DASHBOARD/1` de `#thgm-config` conserva la hermandad verificada, la región, el canal y el ID del mensaje. Se consulta cada 15 minutos. La vista previa valida la identidad y los permisos antes de aplicar el modo de solo lectura al canal seleccionado. [Listado de WoW Forever](https://blizzard.pinta.land/forever/characters-and-guilds/#guilds) · [Edición de mensajes y adjuntos](https://docs.discord.com/developers/resources/message#edit-message)

## Flujo de pasarela

1. Leer las seis normas publicadas por el bot y pulsar **Aceptar reglas**. El bot asigna la etiqueta, habilita el canal de inscripción y devuelve una confirmación privada con el botón **Ir a inscripción**.
2. Registrar personaje. Elige la raza, la clase, una o dos funciones distintas del catálogo de esa clase y las profesiones opcionales. Completa el formulario de nombre y confirma la vista previa.
3. Guardar evento en Discord antes de aplicar roles; asignar etiqueta registrada y rol técnico cuando hay ambas condiciones; modificar apodo del principal.
4. En una instalación anterior con canal de avisos configurado, publicar el aviso a reclutadores y reintentar si falla.
5. Reclutadores realizan validación en juego manual. No se asigna rango de miembro del juego.
6. Ver personajes, elegir el principal o editar una ficha propia. La edición actualiza la ficha de reclutamiento y sincroniza el apodo si corresponde. Al reiniciar se recuperan los cambios desde Discord.

## Pruebas de aceptación (pendientes en Discord real)

| Caso | Acción | Esperado |
|---|---|---|
| A01 | Ejecutar `/thgm-start` y confirmar `/thgm-configurar` dentro de `#thgm-commands` | Orden correcto, autorización del instalador, roles de la pasarela y de combate, 2 paneles e idioma elegido. Una segunda ejecución y un reinicio conservan los recursos. |
| A02 | Cuenta normal sin roles | Solo normas/públicos previstos |
| A03 | Aceptar y pulsar **Ir a inscripción** | Se asigna el rol, el botón abre el canal configurado y los canales protegidos siguen ocultos |
| A04 | Orco/Brujo/DPS y nombre de dos partes | Menús/confirmación privados y correctos |
| A05 | Confirmar | Apodo, ambas etiquetas y acceso de lectura y escritura a los canales seleccionados. Los avisos solo se prueban en instalaciones anteriores que tengan canal configurado. |
| A06 | Registrar mismo nombre otra cuenta | Rechazo sin segundo registro |
| A07 | Registrar secundario | Ficha nueva; apodo sin cambios |
| A08 | Elegir principal | Apodo actualizado sin sufijo acumulado |
| A09 | Retirar Aceptar Reglas | Revocar acceso técnico |
| A10 | Reiniciar | Personajes/paneles conservados; avisos marcados no repetidos |
| A11 | Bloquear aviso en una instalación anterior, restaurar permiso | Aviso pendiente se reintenta |
| A12 | Registrar desde propietario | Ficha y roles guardados, aviso privado sobre el apodo y tarea retirada de la cola |
| A13 | Denegar escritura al journal | No confirmar un registro nuevo. Revisa el historial antes de restaurar permisos y reinicia si el bot indica una escritura incierta |
| A14 | Cambiar nombre durante formulario | Exige actualizar vista previa |
| A15 | Verificar permisos con un miembro sin roles y con Reclutadores | El miembro no ve los canales internos ni las fichas. Reclutadores ve las fichas y los canales internos permanecen ocultos. |
| A16 | Reiniciar con >100 mensajes | Historial recuperado por paginación |
| A17 | Usar dos servidores con la misma cuenta y reiniciar el bot | Los comandos, permisos, fichas y sesiones se resuelven solo en el servidor que originó la interacción |
| A18 | Editar el personaje principal desde **Ver mis personajes** | El bot conserva la ficha original, actualiza el apodo y recupera la edición después de reiniciar |
| A19 | Ejecutar `/thgm-diagnostico` antes y después de subir un rol de prueba por encima del bot y reiniciarlo | El diagnóstico es privado. Identifica el rol que impide activar la inscripción y sigue disponible durante el bloqueo. |
| A20 | Registrar un personaje que ya figura entre paréntesis al final del apodo, editar su nombre y reiniciar | La vista previa y el apodo muestran el personaje una sola vez. Tras la edición y el reinicio aparece el nombre nuevo. |
| A21 | Ejecutar `/thgm-dashboard`, revisar la hermandad, confirmar, reiniciar y esperar un ciclo de 15 minutos | Se mantiene el ID de la tarjeta al editarla. Una cuenta normal puede verla y el canal de conversación de prueba mantiene la escritura. |
| A22 | Abrir `/thgm-desinstalar revertir` en una instalación anterior con cambios posteriores y revisar el plan | La vista previa identifica los canales con permisos recuperables y los conflictos. Si hay cero cambios recuperables, solo se muestra el informe. |
| A23 | En el servidor de pruebas, confirmar la reversión, reiniciar y confirmar `/thgm-desinstalar retirar` | Se restauran solo los permisos verificables, el bot sigue suspendido después de reiniciar y sale únicamente del servidor de pruebas. El historial se conserva. |
| A24 | Editar una ficha con una sola función, añadir una segunda, reiniciar y editarla para volver a una sola | Las opciones corresponden a la clase. Las selecciones se recuperan tras reiniciar y la ficha conserva su ID al añadir o quitar la segunda función. |
| A25 | Con dos personajes registrados, cambiar el apodo desde el perfil del servidor y reiniciar el bot | El apodo personalizado persiste y ambas fichas muestran el nombre base nuevo en sus mensajes originales. La misma cuenta en otro servidor conserva sus datos. |
| A26 | Arrancar con fichas existentes de un jugador que combina DPS, Tanque y Sanador. Quitar Sanador de todas sus fichas | Los tres roles decorativos están disponibles para menciones. Se retira solo Sanador cuando desaparece de todas las fichas. Una segunda ejecución conserva los IDs de los roles. |

## Decisiones explícitas y pendientes

- Para pruebas se puede usar la PC local. Para operar de forma continua se necesita un equipo de alojamiento. Una instancia atiende varios servidores y recupera los datos de los canales internos de cada uno. [Eventos de Discord](https://docs.discord.com/developers/events/gateway-events#guild-create)
- Botón en lugar de reacción para aceptar reglas. Capturas originales usan reacción. Se usa el nombre visible actual, no se pregunta nombre base. Identidad y facción configurables, sin inventar IDs.
- El rol técnico representa la condición de aceptar reglas y registrar un personaje. Tras confirmación, el asistente aplica permisos explícitos únicamente en los canales gestionados. El bot rechaza Administrador. Retirar reglas revoca el acceso. Retirar la etiqueta de personaje conserva el registro y la reconciliación restaura la etiqueta.
- El catálogo incluye Cielonato y las seis combinaciones nuevas de Forever. Las funciones y profesiones siguen pendientes de validación en el cliente. El bot registra clase y función en la ficha, y la Guild verifica la titularidad.
- Tras validar la pasarela, quedan pendientes la revisión de reclutadores, la eliminación de registros, la política de retención y privacidad, los roles opcionales de clase, la migración de registros anteriores y las copias de seguridad y recuperación. El escalado requiere autorización si incorpora servicios adicionales.

# Fuentes, licencias y decisiones de reutilización

Consulta: 2 de diciembre de 2026. Se inspeccionaron las páginas públicas y README de los cinco proyectos, además del texto de licencia de Olympus. No se descargaron repositorios completos: el entorno de ejecución no resuelve github.com ni registry.npmjs.org. No se ha copiado código de dichos proyectos, sus bases de datos, marcas, iconos ni archivos privados. Se implementaron módulos propios basados en los patrones documentados. No se afirma que THGM sea un fork ni que se haya auditado cada archivo upstream.

| Proyecto | Licencia observada | Evidencia y uso en THGM |
|---|---|---|
| Olympus Verify | Propietaria, todos los derechos reservados | Su README describe verificación por cuenta/personaje, revisión de oficiales, eventos de Discord y roster. Se adoptó la separación entre registro y verificación, no su código. |
| WoW Forever Discord Bot (uwucrew) | No se observó LICENSE en la raíz pública | README documenta comandos de personajes, nombre + apellido, raza/clase/función/profesiones, main/alt, panel de roles, aplicaciones a oficiales, registro de comandos por GUILD_ID y SQLite. Se implementaron equivalentes originales. No asumir autorización de copia. |
| Innkeeper | AGPL-3.0 | README describe fichas main/alt, derechos por roles Discord, revisión de candidaturas y configuración por instancia. Se adoptó configuración por instancia y persistencia en Discord, no su código ni interfaz web. |
| WoW Forever Tracker | MIT | El README documenta el listado de miembros y sus campos. Se consultó como referencia del comportamiento de la API de Blizzard al implementar el cliente propio. |
| Guildbook | AGPL-3.0 | README describe solicitudes, revisión por oficiales, identificación Battle.net, roles y main/alt. Se separaron avisos de reclutamiento y verificación de titularidad. No se copió su código. |

## URLs originales

- https://github.com/SturmFernmelder/olympus-verify
- https://github.com/SturmFernmelder/olympus-verify/blob/main/LICENSE
- https://github.com/0xGingi/wow-forever-discord-bot
- https://github.com/fmplaw/innkeeper
- https://github.com/christofferbraun/wow-forever-tracker
- https://github.com/Guildbook/guildbook

Si se desea incorporar posteriormente código MIT, conservar avisos de copyright y licencia. Si se incorpora código AGPL, evaluar las obligaciones de distribución y disponibilidad del fuente para usuarios remotos de la versión modificada. No copiar Olympus ni uwucrew sin autorización o licencia explícita. Las licencias y los proyectos pueden cambiar; fijar commit y conservar avisos antes de incorporar código.

## Documentación técnica

- [Ejemplo OAuth de Blizzard](https://github.com/Blizzard/node-signature-generator), [pruebas del listado de hermandades de Forever](https://blizzard.pinta.land/forever/characters-and-guilds/#guilds) y [modelo de datos del listado](https://jsr.io/@pinta365/blizzard-api/doc/wow-forever/~/ForeverGuildRoster).
- [resvg-js 2.6.2](https://github.com/thx/resvg-js), dependencia MPL-2.0 usada para renderizar los gráficos PNG.

- [WoW Forever ya disponible, Blizzard Latinoamérica](https://news.blizzard.com/es-mx/article/24315820/world-of-warcraft-forever-ya-disponible). Nombre Cielonato en español latinoamericano y seis combinaciones nuevas.
- [Raza nueva y clases por facción, Blizzard](https://worldofwarcraft.blizzard.com/es-es/news/24302071/wow-forever-meet-the-new-skyborne). Clases de la raza por facción y nombre Célico en español de España.
- https://discord.com/developers/applications
- https://discord.com/developers/docs/resources/application
- https://discord.com/developers/docs/topics/permissions
- https://discord.com/developers/docs/interactions/application-commands
- https://discord.com/developers/docs/components/reference
- https://discord.com/developers/docs/events/gateway
- https://discord.com/developers/docs/resources/guild
- https://support.discord.com/hc/en-us/articles/206141927-How-is-the-permission-hierarchy-structured
- https://docs.discord.com/developers/components/reference
- https://github.com/discordjs/discord.js/releases/tag/14.28.1
- https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx
- https://nodejs.org/api/sqlite.html
- https://develop.battle.net/

## Evidencia del bot original

Las capturas suministradas durante la conversación muestran panel público, wizard privado, campos de nombre base/nombre/apellido, confirmación, cambio de apodo, asignación de roles de clase/función, aceptación de reglas por reacción y aviso a oficiales descrito por el administrador. Se observa que el bot original es instalable en servidores externos, pero no expone comandos ni webhooks en el servidor de prueba. No se dispone de su código, configuración ni fuente de verificación. THGM implementa botón de aceptación (en lugar de reacción), dos etiquetas de entrada, rol técnico, seguimiento manual sin consulta externa de roster. La identidad de la Guild se configura explícitamente.

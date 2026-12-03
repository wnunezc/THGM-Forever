# THGM Forever — Bot de Discord

## Propósito

THGM Forever da soporte a un servidor de Discord para jugadores de WoW Forever. La versión `0.2.0-alpha` cubre la pasarela de ingreso de una Guild. El administrador configura su nombre en Discord y la facción se define en el entorno del bot. Un administrador delegado inicia con `/thgm-start` y continúa con `/thgm-configurar`.

## Estado al 3 de diciembre de 2026

| Funcionalidad | Estado verificable |
|---|---|
| Asistente de instalación en Discord | La elección de idioma en un clic, la respuesta a botones repetidos y el nombre configurable de la hermandad pasaron pruebas automatizadas. Queda pendiente verificar el formulario de nombre en Discord. |
| Aceptación de reglas y acceso condicionado al registro de un personaje | El rol de acceso habilita visibilidad y escritura en canales seleccionados. La actualización de canales protegidos antes del cambio y la participación en foros se probaron con dobles. Queda pendiente validar los permisos en Discord. |
| Registro privado, personaje principal, apodo, duplicados y fichas para reclutadores | La captura del laboratorio mostró un registro guardado. Las fichas legibles, los permisos del rol Reclutadores y la conversión del historial se verificaron con dobles. Queda pendiente confirmar las fichas y los permisos en Discord. |
| Persistencia y recuperación del historial | La creación de los canales internos y el traslado reanudable de configuración y registros se verificaron con dobles. La recuperación en Discord queda pendiente. |
| Varios servidores con una instancia | Probado con dos servidores simulados, la misma cuenta, registros simultáneos y recuperación tras reiniciar. Queda pendiente la comprobación en dos servidores reales. |
| Catálogo de raza, clase, función y profesiones | Provisional, pendiente de comprobar en WoW Forever. |

El proyecto usa `discord.js 14.28.1` y `undici 6.29.1` mediante [package-lock.json](package-lock.json). Pasaron 44 pruebas automatizadas en Node.js `22.23.5`. Consulta el [registro de pruebas](docs/TEST-RESULTS.txt).

## Prioridad vigente

1. Verificar el aislamiento entre el servidor de pruebas y un segundo servidor con la misma instancia. Confirmar la publicación automática del reglamento y el acceso con una cuenta ordinaria. [Plan de instalación](docs/PLAN-INSTALACION.md) · [Pruebas de aceptación](docs/PROJECT.md#pruebas-de-aceptación-pendientes-en-discord-real)
2. Tras validar la pasarela, retomar el seguimiento de reclutadores, la edición y eliminación de registros, la retención, los roles opcionales, la migración y la recuperación. Los planes posteriores quedan descritos en la [especificación](docs/PROJECT.md#decisiones-explícitas-y-pendientes).

## Decisiones vigentes

- El bot puede probarse en un equipo local y ejecutarse de forma continua en un alojamiento con Node.js o Docker. En la instalación con `/thgm-start`, `#thgm-config` conserva la configuración, `#thgm-database` guarda los eventos y el canal de registros muestra las fichas. Una sola instancia escribe el historial y usa SQLite en memoria como proyección.
- El rol técnico de acceso exige reglas aceptadas y personaje registrado. La revisión de titularidad y pertenencia a la Guild corresponde a los reclutadores.
- La pasarela debe validarse antes de avanzar a raid, loot o web.

[Instalación y operación](README.md) · [Especificación y arquitectura](docs/PROJECT.md) · [Fuentes y licencias](docs/SOURCES.md)

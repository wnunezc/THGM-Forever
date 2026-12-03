# THGM Forever — Bot de Discord

## Propósito

THGM Forever da soporte a un servidor de Discord para jugadores de WoW Forever. La versión `0.2.0-alpha` cubre la pasarela de ingreso de una Guild. La Guild y la facción se configuran por instancia. Un administrador puede preparar los recursos con `/thgm-configurar`.

## Estado al 3 de diciembre de 2026

| Funcionalidad | Estado verificable |
|---|---|
| Asistente de instalación en Discord | El bot conectado desde Northflank mostró el plan y creó el canal de registros en el laboratorio. La corrección del guardado de la instalación está probada con dobles. La reanudación en Discord queda pendiente. |
| Aceptación de reglas y acceso condicionado al registro de un personaje | Implementados. Pruebas locales superadas, aceptación en Discord pendiente. |
| Registro privado, personaje principal, apodo, duplicados y avisos a reclutadores | Implementados. Lógica probada localmente, interacciones en Discord pendientes. |
| Persistencia y recuperación del historial | Implementadas y probadas con un historial simulado. Recuperación en Discord pendiente. |
| Catálogo de raza, clase, función y profesiones | Provisional, pendiente de comprobar en WoW Forever. |

El proyecto usa `discord.js 14.28.1` y `undici 6.29.1` mediante [package-lock.json](package-lock.json). Pasaron 28 pruebas automatizadas en Node.js `22.23.5`. Consulta el [registro de pruebas](docs/TEST-RESULTS.txt).

## Prioridad vigente

1. Reanudar `/thgm-configurar` en el laboratorio con la corrección desplegada. Quedan pendientes las pruebas A01–A16 con una cuenta normal y la comprobación del catálogo en el juego. [Guía de prueba](README.md#2-probar-directamente-en-discord) · [Pruebas de aceptación](docs/PROJECT.md#pruebas-de-aceptación-pendientes-en-discord-real)
2. Tras validar la pasarela, retomar el seguimiento de reclutadores, la edición y eliminación de registros, la retención, los roles opcionales, la migración y la recuperación. Los planes posteriores quedan descritos en la [especificación](docs/PROJECT.md#decisiones-explícitas-y-pendientes).

## Decisiones vigentes

- El bot puede probarse en un equipo local y ejecutarse de forma continua en un alojamiento con Node.js o Docker. Un canal privado de Discord conserva el historial persistente, con una sola instancia escritora y SQLite en memoria como proyección.
- El rol técnico de acceso exige reglas aceptadas y personaje registrado. La revisión de titularidad y pertenencia a la Guild corresponde a los reclutadores.
- La pasarela debe validarse antes de avanzar a raid, loot o web.

[Instalación y operación](README.md) · [Especificación y arquitectura](docs/PROJECT.md) · [Fuentes y licencias](docs/SOURCES.md)

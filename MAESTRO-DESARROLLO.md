# THGM Forever — Bot de Discord

## Propósito

THGM Forever da soporte a un servidor de Discord para jugadores de WoW Forever. La versión `0.2.0-alpha` cubre la pasarela de ingreso de una Guild. El administrador configura su nombre en Discord y la facción se define en el entorno del bot. Un administrador delegado inicia con `/thgm-start` y continúa con `/thgm-configurar`.

## Estado al 5 de diciembre de 2026

| Funcionalidad | Estado verificable |
|---|---|
| Asistente de instalación en Discord | La elección de idioma en un clic, la respuesta a botones repetidos y el nombre configurable de la hermandad pasaron pruebas automatizadas. Queda pendiente verificar el formulario de nombre en Discord. |
| Aceptación de reglas y acceso condicionado al registro de un personaje | El usuario confirmó la escritura en los canales protegidos. El botón de inscripción se serializó y comprobó con dobles de dos servidores. Queda pendiente probar el botón en Discord. |
| Actualización del reglamento | La plantilla bilingüe indica que los addons son opcionales, enlaza Tártaro y Overlord Forever y pide registrar el personaje. La prueba conserva el ID del panel al actualizarlo. Queda pendiente verificar la edición en Discord. |
| Registro privado, edición, apodo y fichas para reclutadores | La captura del laboratorio mostró un registro guardado. Las pruebas con dobles cubren la edición por el propietario, la actualización de la ficha y la corrección de apodos duplicados al recuperar el historial. Queda pendiente verificar la edición y el apodo en Discord. |
| Doble especialización | La inscripción y la edición aceptan hasta dos funciones del catálogo de clase. Las pruebas verifican la recuperación del historial anterior, la eliminación de la segunda función al editar y la actualización de la misma ficha. Queda pendiente comprobarlo en Discord. |
| Roles decorativos de combate | La sincronización aplica DPS, Tanque y Sanador según todas las fichas del miembro. Las pruebas cubren registros existentes, edición, colisiones de nombres y recuperación de la creación. Queda pendiente comprobar las menciones y asignaciones en Discord real. |
| Apodo personalizado por servidor | El bot conserva los cambios manuales que detecta en Discord y actualiza el nombre base en las fichas de esa cuenta. Pasaron las pruebas de recuperación y aislamiento. Queda pendiente probarlo en Discord real. |
| Persistencia y recuperación del historial | La creación de los canales internos y el traslado reanudable de configuración y registros se verificaron con dobles. La recuperación en Discord queda pendiente. |
| Varios servidores con una instancia | Probado con dos servidores simulados, la misma cuenta, registros simultáneos y recuperación tras reiniciar. Queda pendiente la comprobación en dos servidores reales. |
| Diagnóstico de instalación | `/thgm-diagnostico` pasó pruebas de acceso privado, permisos, paneles y jerarquía con Discord simulado. Queda pendiente ejecutarlo en Discord. |
| Reversión y retirada del bot | `/thgm-desinstalar` verificó planes archivados, suspensión persistente y retirada limitada al servidor de origen. Una vista previa real mostró canales omitidos por comparar todos sus permisos a la vez. La comparación por permiso pasó las pruebas con cambios independientes y conflictos. Queda pendiente la nueva vista previa en Discord. |
| Dashboard de la hermandad | Las capturas de Tártaro confirmaron la lectura de Blizzard y el PNG con etiquetas, y mostraron publicaciones periódicas duplicadas. La prueba reproduce el duplicado sin metadatos del adjunto y comprueba que se edita el mensaje guardado. Queda pendiente confirmar un ciclo nuevo en Discord. |
| Catálogo de raza, clase, función y profesiones | Las nuevas combinaciones de raza y clase de Forever se contrastaron con Blizzard. Las funciones y profesiones quedan pendientes de comprobar en el cliente del juego. |

El proyecto usa `discord.js 14.28.1`, `undici 6.29.1` y `@resvg/resvg-js 2.6.2` mediante [package-lock.json](package-lock.json). Pasaron 61 pruebas automatizadas en Node.js `22.23.5`. Consulta el [registro de pruebas](docs/TEST-RESULTS.txt).

## Prioridad vigente

1. Verificar el aislamiento entre el servidor de pruebas y un segundo servidor con la misma instancia. Confirmar la publicación automática del reglamento y el acceso con una cuenta ordinaria. [Plan de instalación](docs/PLAN-INSTALACION.md) · [Pruebas de aceptación](docs/PROJECT.md#pruebas-de-aceptación-pendientes-en-discord-real)
2. Tras validar la pasarela, retomar el seguimiento de reclutadores, la eliminación de registros, la retención, los roles opcionales, la migración y la recuperación. Los planes posteriores quedan descritos en la [especificación](docs/PROJECT.md#decisiones-explícitas-y-pendientes).

## Decisiones vigentes

- El bot puede probarse en un equipo local y ejecutarse de forma continua en un alojamiento con Node.js o Docker. En la instalación con `/thgm-start`, `#thgm-config` conserva la configuración, `#thgm-database` guarda los eventos y el canal de registros muestra las fichas. Una sola instancia escribe el historial y usa SQLite en memoria como proyección.
- El rol técnico de acceso exige reglas aceptadas y personaje registrado. La revisión de titularidad y pertenencia a la Guild corresponde a los reclutadores.
- La pasarela debe validarse antes de avanzar a raid, loot o web.

[Instalación y operación](README.md) · [Especificación y arquitectura](docs/PROJECT.md) · [Fuentes y licencias](docs/SOURCES.md)

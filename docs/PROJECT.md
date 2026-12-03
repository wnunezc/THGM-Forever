# THGM Forever — especificación

Versión 0.2.0-alpha | 2 diciembre 2026

El [documento maestro](../MAESTRO-DESARROLLO.md) registra el estado vigente y las prioridades.

## Alcance y estado

Proyecto Node.js 22.13+ con discord.js 14.28.1. El dominio, los servicios, la persistencia, el adaptador de Discord y la interfaz tienen responsabilidades separadas. La implementación independiente se inspira en las capturas de Die Besten y referencias públicas documentadas en [Fuentes y licencias](SOURCES.md). La [verificación local](TEST-RESULTS.txt) cubre sintaxis, pruebas automatizadas y dependencias. La aceptación en Discord queda pendiente.

| Requisito | Estado |
|---|---|
| Instalación guiada desde Discord | Implementada y simulada. Revisión, confirmación, creación de recursos y reanudación. Pendiente de prueba real. |
| Panel de normas / aceptación | Implementado, UI real pendiente |
| Etiqueta Aceptar Reglas | Implementado y simulado |
| Wizard privado raza/clase/función/profesiones | Implementado, catálogo provisional, UI real pendiente |
| Modal nombre/apellido, confirmación | Implementado, UI real pendiente |
| Apodo Discord actual (Personaje) | Implementado y simulado |
| Etiqueta Personaje Registrado | Implementado y simulado |
| AND mediante rol técnico de acceso | Implementado y simulado. El asistente configura los permisos de los canales gestionados. |
| Aviso a reclutadores | Implementado y simulado |
| Personajes secundarios y principal | Implementado y simulado |
| Duplicados | Implementado, incluida concurrencia simulada |
| Persistencia en Discord y recuperación | Implementado y simulado con historial falso |
| Verificación WoW automática | Excluida: requiere otra fuente externa |
| Operación con un host independiente | El proceso admite Node.js y Docker. Despliegue permanente pendiente. |

## Arquitectura

```mermaid
flowchart TD
 U[Usuario Discord] --> UI[RegistrationUI]
 UI --> S[RegistrationService]
 S --> D[Reglas de dominio]
 S --> R[DiscordRepository]
 R --> J[Canal privado Discord: journal]
 R --> M[SQLite en RAM, proyección descartable]
 S --> A[DiscordAdapter]
 A --> G[Roles, apodos y mensajes Discord]
 A --> N[Canal reclutadores]
```

- `src/index.js`: composición, Gateway, comandos, eventos, cola.
- `src/config.js`: validación de IDs y catálogo; configuración por instancia.
- `src/domain.js`: funciones puras, validación y formato de apodo.
- `src/repository.js`: proyección en memoria, índices, transacciones y consultas.
- `src/discord-repository.js`: journal asíncrono, escritor único, replay, control de secuencia.
- `src/discord-history.js`: paginación compartida de mensajes del bot en Discord.
- `src/service.js`: casos de uso, dependencias inyectadas, bloqueos por miembro, reconciliación y avisos.
- `src/discord-adapter.js`: operaciones Discord y permisos.
- `src/setup.js`: inventario, plan y aprovisionamiento de los recursos gestionados de Discord.
- `src/setup-ui.js`: previsualización y confirmación efímeras del administrador.
- `src/ui.js`: paneles y wizard efímero, sesiones temporales.
- `catalog.json`: catálogo provisional editable.
- `tests`: dobles de Discord, pruebas de reglas, concurrencia y replay.

## Modelo de persistencia

El asistente marca los temas de sus canales con `THGM-SETUP/1` y la identidad del bot. Guarda los roles, la confirmación de la instalación y el intento pendiente de crear un rol en mensajes propios con prefijo `THGM-SETUP/1` en `#thgm-registros`. Recupera el mensaje más reciente mediante la lectura paginada. Si todavía no hay uno, admite el estado de una instalación anterior que se guardó en el tema. Los cambios de canales y roles requieren una confirmación sobre una revisión vigente del servidor. Los nombres coincidentes de recursos ajenos bloquean el plan.

Eventos versionados en mensajes del canal privado: accept, add, main, reported, panel. Número de secuencia monotónico. El bot espera confirmación del envío antes de aplicar la mutación al índice RAM. Si falla envío o proyección, bloquea mutaciones hasta reinicio. Durante replay verifica secuencia; solo procesa mensajes propios con prefijo. Se guardan timestamps de aceptación/registro/reporte. La cola de reconciliación se recompone de usuarios conocidos; las notificaciones pendientes se reconstruyen de registros y eventos reported. Unicidad por guild y nombre normalizado; principal único por usuario. No se guardan credenciales ni archivos de datos en Discord. No se requiere proveedor externo de almacenamiento. SQLite en memoria es solo una dependencia integrada de Node. No hay transacciones distribuidas con Discord; una respuesta ambigua requiere revisar/reiniciar, y pueden duplicarse avisos o paneles si cae entre envío y registro de confirmación. Un journal eliminado total o parcialmente al final puede no ser detectable. La eliminación de registros a petición y la recuperación avanzada quedan pendientes; no usar en producción hasta establecer política de retención y privacidad.

## Flujo de pasarela

1. Leer reglas y pulsar aceptar. Bot asigna etiqueta, habilita inscripción mediante permisos ya configurados.
2. Registrar personaje: raza → clase → función → profesiones opcionales → modal de nombre/apellido → vista previa → confirmar.
3. Guardar evento en Discord antes de aplicar roles; asignar etiqueta registrada y rol técnico cuando hay ambas condiciones; modificar apodo del principal.
4. Publicar aviso privado a reclutadores, con identificación del usuario y del registro; si falla, reintentar.
5. Reclutadores realizan validación en juego manual. No se asigna rango de miembro del juego.
6. Ver personajes, elegir principal; al reiniciar se reconstruyen desde Discord.

## Pruebas de aceptación (pendientes en Discord real)

| Caso | Acción | Esperado |
|---|---|---|
| A01 | Añadir la aplicación, iniciar con token e ID del servidor y confirmar `/thgm-configurar` | Crea 5 canales y 4 roles, publica 2 paneles. Una segunda ejecución y un reinicio conservan los recursos. |
| A02 | Cuenta normal sin roles | Solo normas/públicos previstos |
| A03 | Aceptar | Etiqueta y acceso inscripción, básicos ocultos |
| A04 | Orco/Brujo/DPS y nombre de dos partes | Menús/confirmación privados y correctos |
| A05 | Confirmar | Apodo, ambas etiquetas, acceso básico, aviso con ID |
| A06 | Registrar mismo nombre otra cuenta | Rechazo sin segundo registro |
| A07 | Registrar secundario | Aviso nuevo; apodo sin cambios |
| A08 | Elegir principal | Apodo actualizado sin sufijo acumulado |
| A09 | Retirar Aceptar Reglas | Revocar acceso técnico |
| A10 | Reiniciar | Personajes/paneles conservados; avisos marcados no repetidos |
| A11 | Bloquear aviso, restaurar permiso | Aviso pendiente se reintenta |
| A12 | Registrar desde propietario | Error de apodo por jerarquía, registro conservado |
| A13 | Denegar escritura al journal | No confirmar un registro nuevo. Revisa el historial antes de restaurar permisos y reinicia si el bot indica una escritura incierta |
| A14 | Cambiar nombre durante formulario | Exige actualizar vista previa |
| A15 | Verificar permisos del journal con usuario común | No puede ver registros ni escribir |
| A16 | Reiniciar con >100 mensajes | Historial recuperado por paginación |

## Decisiones explícitas y pendientes

- Para pruebas se puede usar la PC local. Para operar de forma continua se necesita un equipo de alojamiento. Una instancia por servidor. Discord conserva los datos.
- Botón en lugar de reacción para aceptar reglas. Capturas originales usan reacción. Se usa el nombre visible actual, no se pregunta nombre base. Identidad y facción configurables, sin inventar IDs.
- El rol técnico representa la condición de aceptar reglas y registrar un personaje. Tras confirmación, el asistente aplica permisos explícitos únicamente en los canales gestionados. El bot rechaza Administrador. Retirar reglas revoca el acceso. Retirar la etiqueta de personaje conserva el registro y la reconciliación restaura la etiqueta.
- Catálogo de combinaciones y profesiones inicial clásico/provisional; validar en Forever. No se asignan roles de clase/función ni rangos de juego automáticamente; sí se registran y reportan. No se verifica titularidad ni pertenencia, evitar usar el nombre como prueba de identidad.
- Tras validar la pasarela, quedan pendientes la revisión de reclutadores, la edición y eliminación de registros, la política de retención y privacidad, los roles opcionales de clase y función, la migración de registros anteriores y las copias de seguridad y recuperación. El escalado requiere autorización si incorpora servicios adicionales.

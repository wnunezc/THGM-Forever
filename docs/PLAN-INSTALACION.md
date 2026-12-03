# Instalación y protección de canales

## Alcance autorizado

- `/thgm-start` habilita el acceso al canal de comandos para un instalador con Gestionar canales y Gestionar roles. Los cambios se autorizan desde ese canal con el rol y la identidad del instalador.
- `/thgm-configurar` pide una sola elección de idioma para el asistente y el bot, y el nombre de la hermandad. Después solicita la ubicación de los canales y los canales existentes que el instalador decide proteger.
- El bot crea `#thgm-config` para la configuración y `#thgm-database` para los eventos técnicos. Ambos canales conceden acceso explícito solo al bot. El canal de comandos aloja el asistente, el canal privado de registros muestra las fichas a Reclutadores y el formulario se muestra en privado a cada jugador.
- La vista previa pide confirmación expresa para exigir el ingreso en los canales seleccionados y conceder al rol de acceso permiso para escribir. El instalador y el bot conservan la visibilidad y Discord aplica la excepción del propietario y de Administrador. Los planes anteriores que estaban pendientes conservan el alcance que mostraba su vista previa.

## Ejecución y verificación

1. Registrar los dos comandos, persistir la identidad del instalador y separar su historial del de personajes.
2. Implementar la selección de idioma y ubicación, y presentar el plan de recursos y protección antes de escribir cambios.
3. Arrancar la pasarela nueva solo tras aplicar el plan. Mantener disponible la instalación anterior mientras el instalador prepara el cambio. Las fichas anteriores se conservan en el canal anterior.
4. Probar autorización e idempotencia, reanudación y selección de canales, nombres e interfaz bilingües, protección y almacenamiento separado. Validar después en Discord con una cuenta normal.

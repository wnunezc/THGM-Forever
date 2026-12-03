# Instalación y protección de canales

## Alcance autorizado

- `/thgm-start` habilita el acceso al canal de comandos para un instalador con Gestionar canales y Gestionar roles. Los cambios se autorizan desde ese canal con el rol y la identidad del instalador.
- `/thgm-configurar` recoge los idiomas del asistente y de funcionamiento, las ubicaciones de los canales y los canales existentes que el instalador decide proteger. El idioma de funcionamiento se aplica a todo el servidor.
- El bot crea `#thgm-config` para la configuración y `#thgm-database` para los eventos técnicos. Ambos canales conceden acceso explícito solo al bot. El canal de comandos aloja el asistente, el canal privado de registros muestra las fichas a Reclutadores y el formulario se muestra en privado a cada jugador.
- La vista previa pide confirmación expresa para exigir el ingreso nuevo en los canales seleccionados. Esa acción afecta únicamente a Ver canal y exceptúa al instalador. Discord conserva la excepción incorporada del propietario y de Administrador.

## Ejecución y verificación

1. Registrar los dos comandos, persistir la identidad del instalador y separar su historial del de personajes.
2. Implementar la selección de idioma y ubicación, y presentar el plan de recursos y protección antes de escribir cambios.
3. Arrancar la pasarela nueva solo tras aplicar el plan. Mantener disponible la instalación anterior mientras el instalador prepara el cambio. Las fichas anteriores se conservan en el canal anterior.
4. Probar autorización e idempotencia, reanudación y selección de canales, nombres e interfaz bilingües, protección y almacenamiento separado. Validar después en Discord con una cuenta normal.

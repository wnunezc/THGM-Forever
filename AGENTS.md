# THGM Forever — instrucciones para IA local

Empieza por [MAESTRO-DESARROLLO.md](MAESTRO-DESARROLLO.md). Lee README.md, docs/PROJECT.md, docs/SOURCES.md, docs/TEST-RESULTS.txt y el código antes de modificar. Respeta workspace/harness y reglas locales. No inventes IDs, URLs, credenciales, pruebas ni capacidades de Forever. Guild y facción configurables en el entorno. Los IDs de recursos manuales siguen admitidos.

- Node 22.13+, ES Modules, discord.js 14.28.1. POO/DRY/SOLID: separar dominio, servicio, persistencia, adaptador, UI. No dejar código incompleto ni introducir servicios externos sin autorización.
- Discord es el único almacenamiento persistente, con el historial privado y los metadatos de instalación en los temas de los canales gestionados. SQLite exclusivamente en RAM. No crear archivos de datos ni BD externa. Una sola instancia escritora. Preservar secuencia, paginación, filtro por autor, timestamps, privacidad, recuperación y cola. Persistir antes de efectos. No cambiar el formato del historial sin migración explícita.
- No asignar permisos administrativos; conservar AND mediante rol técnico y overwrites explícitos. No modificar canales, roles ni recursos ajenos a la configuración. Validar propiedad/autorización en cada interacción. No usar tokens de usuarios ni acceder al bot original.
- No afirmar titularidad/membresía WoW con nombre declarado. Revisar licencia antes de incorporar código de terceros. Mantener referencias y atribuciones.
- Ejecutar npm run check y npm test tras cambios. Registrar resultados reales. Usar npm ci con el lockfile. Configurar aplicación propia y ejecutar A01–A16 con cuenta normal. No avanzar a raid, loot o web antes de validar pasarela. Confirmar catálogo en el juego. Actualizar documentación, pruebas y roadmap.

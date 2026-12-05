import { UserError } from './domain.js';

const messages = Object.fromEntries(`
Cada parte del nombre debe tener entre 1 y 24 letras (se permiten apóstrofes y guiones).|Each name must contain 1–24 letters (apostrophes and hyphens are allowed).
Nombre del personaje demasiado largo para el apodo de Discord (máximo 32 caracteres en total).|The character name is too long for a Discord nickname (32 characters in total).
El apodo no deja espacio para el nombre de Discord.|The nickname leaves no room for the Discord display name.
Combinación de raza y clase no válida.|Invalid race and class combination.
Función no válida para la clase.|Invalid combat role for that class.
Selecciona una o dos funciones distintas.|Select one or two distinct combat roles.
Selecciona hasta dos profesiones distintas.|Select up to two different professions.
El personaje ya está registrado.|This character is already registered.
El personaje ya está registrado en este servidor.|This character is already registered in this server.
Debes aceptar las reglas antes de registrar un personaje.|Accept the rules before registering a character.
Nombre inválido.|Invalid name.
Escribe un nombre de hermandad de entre 1 y 100 caracteres en una sola línea.|Enter a guild name between 1 and 100 characters on a single line.
Los datos del registro cambiaron. Pulsa Corregir para actualizar la vista previa.|The registration details changed. Select Correct to update the preview.
Personaje no encontrado.|Character not found.
El personaje cambió. Vuelve a abrirlo desde Ver mis personajes.|This character has changed. Open it again from View my characters.
La sesión expiró. Pulsa Registrar personaje nuevamente.|This session expired. Select Register character again.
Este formulario ya no está activo. Utiliza el último registro iniciado.|This form is no longer active. Use the latest registration you opened.
El registro se está procesando. Espera un momento.|This registration is being processed. Please wait.
Usa el panel vigente en el canal correspondiente.|Use the current panel in the appropriate channel.
No se encontró tu cuenta en este servidor.|Your account was not found in this server.
Primero debes aceptar las reglas.|Accept the rules first.
Página inválida.|Invalid page.
Completa el formulario.|Complete the form.
Abre de nuevo el formulario de nombre.|Open the name form again.
Confirma desde la última vista previa.|Confirm from the latest preview.
Interacción desconocida.|Unknown interaction.
Raza inválida.|Invalid race.
Clase inválida.|Invalid class.
Función inválida.|Invalid combat role.
Profesiones inválidas.|Invalid professions.
Un administrador debe completar /thgm-configurar.|An installer must complete /thgm-configurar.
Este comando requiere Gestionar servidor.|This command requires Manage Server.
Necesitas Gestionar canales y Gestionar roles.|You need Manage Channels and Manage Roles.
Retira el permiso Administrador del bot.|Remove the Administrator permission from the bot.
El bot necesita Gestionar canales, Gestionar roles y Gestionar apodos.|The bot needs Manage Channels, Manage Roles, and Manage Nicknames.
Debe existir un único canal de texto llamado thgm-commands.|There must be a single text channel named thgm-commands.
La configuración guardada está incompleta.|The saved configuration is incomplete.
El canal thgm-commands concedió acceso a otra persona o rol. Ejecuta /thgm-start para protegerlo de nuevo.|Another person or role has access to thgm-commands. Run /thgm-start to secure it again.
Un canal interno concedió acceso a otra persona o rol.|Another person or role has access to an internal channel.
Falta un canal interno con datos de la instalación.|An internal channel with installation data is missing.
Las copias de configuración no coinciden.|The configuration copies do not match.
Las copias del historial de configuración no coinciden.|The configuration history copies do not match.
Necesitas Gestionar servidor para usar este comando.|You need Manage Server to use this command.
La reversión requiere al propietario o al instalador con Gestionar canales y Gestionar roles.|Restoration requires the server owner or the installer with Manage Channels and Manage Roles.
Cambió la configuración. Abre una vista previa nueva.|The saved configuration changed. Open a new preview.
La instalación está suspendida.|The installation is suspended.
Hay otra operación de configuración activa.|Another setup operation is in progress.
El asistente está reservado al instalador que lo inició.|Only the installer who started this setup can use it.
Hay más de un rol thgm-installer-user.|There is more than one thgm-installer-user role.
El rol thgm-installer-user debe estar sin permisos generales.|The thgm-installer-user role must have no server-wide permissions.
Ejecuta /thgm-start y continúa en #thgm-commands.|Run /thgm-start and continue in #thgm-commands.
Este comando está reservado al instalador autorizado.|This command is reserved for the authorized installer.
Selecciona un idioma de funcionamiento.|Select a bot language.
Un canal seleccionado ya no está disponible.|A selected channel is no longer available.
Elige la ubicación de todos los canales.|Select a location for every channel.
Una categoría elegida ya no está disponible.|A selected category is no longer available.
El canal de reglas existente debe ser visible para nuevos miembros y estar disponible para el bot.|The existing rules channel must be visible to new members and accessible to the bot.
Cambió un canal seleccionado. Vuelve a revisar el plan.|A selected channel changed. Review the plan again.
Cambió un canal seleccionado. Revisa su configuración antes de reanudar.|A selected channel changed. Review its settings before resuming.
La creación anterior del rol requiere revisión.|The earlier role creation requires review.
Hay varios canales gestionados con la misma identidad.|Multiple managed channels have the same identity.
El canal elegido ya no está disponible.|The selected channel is no longer available.
Usa /thgm-start en un canal de texto.|Use /thgm-start in a text channel.
Selección inválida.|Invalid selection.
`.trim().split('\n').map(line => line.split('|')));

export function userMessage(language, error) {
  const fallback = language === 'en' ? 'An error occurred. Contact an administrator if it persists.'
    : 'Ocurrió un error. Consulta a un administrador si persiste.';
  if (!(error instanceof UserError)) return fallback;
  if (language !== 'en') return error.message;
  const internalChannel = /^El canal #(thgm-(?:config|database)) ya existe y no pertenece a esta instalación del bot\.$/.exec(error.message);
  if (internalChannel) return `#${internalChannel[1]} already exists and does not belong to this bot installation.`;
  const channel = /^Faltan permisos para proteger el canal (\d+)\.$/.exec(error.message);
  return channel ? `Permissions are missing to protect channel ${channel[1]}.` : messages[error.message] ?? fallback;
}

const catalogEnglish = {
  Horda: 'Horde', Alianza: 'Alliance', Orco: 'Orc', Trol: 'Troll', Tauren: 'Tauren', 'No-muerto': 'Undead', Cielonato: 'Skyborne',
  Humano: 'Human', Enano: 'Dwarf', 'Elfo de la noche': 'Night Elf', Gnomo: 'Gnome',
  Guerrero: 'Warrior', Paladín: 'Paladin', Cazador: 'Hunter', Pícaro: 'Rogue', Sacerdote: 'Priest', Chamán: 'Shaman',
  Mago: 'Mage', Brujo: 'Warlock', Druida: 'Druid', Tanque: 'Tank', DPS: 'DPS', Sanador: 'Healer',
  Alquimia: 'Alchemy', Herrería: 'Blacksmithing', Encantamiento: 'Enchanting', Ingeniería: 'Engineering',
  Herboristería: 'Herbalism', Peletería: 'Leatherworking', Minería: 'Mining', Desuello: 'Skinning', Sastrería: 'Tailoring',
};

export function catalogLabel(language, value) {
  return language === 'en' ? catalogEnglish[value] ?? value : value;
}

export function combatRolesLabel(language, first, second) {
  return [first, second].filter(Boolean).map(role => catalogLabel(language, role)).join(' / ');
}

/** Pure domain rules. No Discord or database dependency. */
export class UserError extends Error {}

export const SyncStatus = Object.freeze({ Complete: 'complete', NicknameBlocked: 'nickname-blocked', Pending: 'pending' });

export const guildNameLimit = 100;
export function cleanGuildName(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (!name || name.length > guildNameLimit || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) {
    throw new UserError('Escribe un nombre de hermandad de entre 1 y 100 caracteres en una sola línea.');
  }
  return name;
}

export function cleanName(value) {
  const s = String(value ?? '').normalize('NFC').trim();
  if (!/^[\p{L}][\p{L}\p{M}'’-]{0,23}$/u.test(s)) throw new UserError('Cada parte del nombre debe tener entre 1 y 24 letras (se permiten apóstrofes y guiones).');
  return s;
}
export function characterName(first, last) { return `${cleanName(first)} ${cleanName(last)}`; }
export function nameKey(name) { return name.normalize('NFC').toLocaleLowerCase('es'); }
/** Discord uses a maximum of 32 characters. Preserve the complete name if possible. */
export function nickname(base, character) {
  const suffix = ` (${character})`;
  const size = 32 - suffix.length;
  if (size < 1) throw new UserError('Nombre del personaje demasiado largo para el apodo de Discord (máximo 32 caracteres en total).');
  let prefix = '';
  for (const ch of base.trim()) { if ((prefix + ch).length > size) break; prefix += ch; }
  if (!prefix.trim()) throw new UserError('El apodo no deja espacio para el nombre de Discord.');
  return prefix.trimEnd() + suffix;
}
export function validateSelection(catalog, faction, draft) {
  if (!Object.hasOwn(catalog.races[faction] ?? {}, draft.race) || !catalog.races[faction][draft.race].includes(draft.className)) throw new UserError('Combinación de raza y clase no válida.');
  if (!catalog.roles[draft.className]?.includes(draft.combatRole)) throw new UserError('Función no válida para la clase.');
  const p = draft.professions ?? [];
  if (!Array.isArray(p) || p.length > 2 || new Set(p).size !== p.length || p.some(v => !catalog.professions.includes(v))) throw new UserError('Selecciona hasta dos profesiones distintas.');
}
export function accessState(hasRules, hasRegistration) { return Boolean(hasRules && hasRegistration); }

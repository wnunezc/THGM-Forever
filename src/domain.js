/** Pure domain rules. No Discord or database dependency. */
export class UserError extends Error {}

export const SyncStatus = Object.freeze({
  Complete: 'complete', NicknameBlocked: 'nickname-blocked', NicknamePreserved: 'nickname-preserved', Pending: 'pending',
});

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

export function nicknameBase(base, character) {
  const key = nameKey(character);
  const trailingGroup = /\(([^()]*)\)$/u;
  let result = base.trim();
  while (true) {
    const match = trailingGroup.exec(result);
    if (!match || nameKey(match[1].trim().replace(/\s+/gu, ' ')) !== key) return result;
    result = result.slice(0, match.index).trimEnd();
  }
}

/** Discord uses a maximum of 32 characters. Preserve the complete name if possible. */
export function nickname(base, character) {
  const suffix = ` (${character})`;
  const size = 32 - suffix.length;
  if (size < 1) throw new UserError('Nombre del personaje demasiado largo para el apodo de Discord (máximo 32 caracteres en total).');
  const cleaned = nicknameBase(base, character);
  if (!cleaned) return suffix.trimStart();
  let prefix = '';
  for (const ch of cleaned) { if ((prefix + ch).length > size) break; prefix += ch; }
  if (!prefix.trim()) throw new UserError('El apodo no deja espacio para el nombre de Discord.');
  return prefix.trimEnd() + suffix;
}
export function validateCombatRoles(catalog, className, roles) {
  if (!Array.isArray(roles) || roles.length < 1 || roles.length > 2 || new Set(roles).size !== roles.length) {
    throw new UserError('Selecciona una o dos funciones distintas.');
  }
  const available = catalog.roles[className];
  if (roles.some(role => !available?.includes(role))) throw new UserError('Función no válida para la clase.');
}

export function validateSelection(catalog, faction, draft) {
  if (!Object.hasOwn(catalog.races[faction] ?? {}, draft.race) || !catalog.races[faction][draft.race].includes(draft.className)) throw new UserError('Combinación de raza y clase no válida.');
  const roles = [draft.combatRole];
  if (draft.secondaryCombatRole != null) roles.push(draft.secondaryCombatRole);
  validateCombatRoles(catalog, draft.className, roles);
  const p = draft.professions ?? [];
  if (!Array.isArray(p) || p.length > 2 || new Set(p).size !== p.length || p.some(v => !catalog.professions.includes(v))) throw new UserError('Selecciona hasta dos profesiones distintas.');
}
export function accessState(hasRules, hasRegistration) { return Boolean(hasRules && hasRegistration); }

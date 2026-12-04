import { readFileSync } from 'node:fs';
const ids = ['RULES_CHANNEL_ID','REGISTRATION_CHANNEL_ID','RECRUITMENT_CHANNEL_ID','STORAGE_CHANNEL_ID','RULES_ROLE_ID','REGISTERED_ROLE_ID','ACCESS_ROLE_ID'];

export function loadHostConfig(env = process.env) {
  const guildId = env.DISCORD_GUILD_ID || null;
  if (!env.DISCORD_TOKEN?.trim()) throw new Error('Configura DISCORD_TOKEN en el entorno');
  const catalog = JSON.parse(readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
  const faction = env.WOW_FACTION || 'Horda';
  if (!Object.hasOwn(catalog.races, faction)) throw new Error('WOW_FACTION debe existir en catalog.json');
  const blizzard = { clientId: env.BLIZZARD_CLIENT_ID?.trim(), clientSecret: env.BLIZZARD_CLIENT_SECRET?.trim() };
  const base = { token: env.DISCORD_TOKEN, guildId, guildName: env.GUILD_NAME || 'THGM Forever', faction, catalog, blizzard };
  const resources = ids.some(id => env[id]) || env.RECRUITER_ROLE_ID ? loadResources(env) : null;
  return { ...base, resources };
}

function loadResources(env) {
  if (!/^\d{17,20}$/.test(env.DISCORD_GUILD_ID ?? '')) throw new Error('Los IDs manuales requieren DISCORD_GUILD_ID');
  for (const id of ids) if (!/^\d{17,20}$/.test(env[id] ?? '')) throw new Error(`Configura ${id} en .env`);
  const channels = ids.slice(0, 4).map(id => env[id]);
  const roles = ids.slice(4).map(id => env[id]);
  if (new Set(channels).size !== 4) throw new Error('Los cuatro canales deben ser distintos.');
  if (new Set(roles).size !== 3 || roles.includes(env.DISCORD_GUILD_ID)) throw new Error('Los roles deben ser distintos y no pueden ser @everyone.');
  const recruiterRole = env.RECRUITER_ROLE_ID || null;
  if (recruiterRole && (!/^\d{17,20}$/.test(recruiterRole) || recruiterRole === env.DISCORD_GUILD_ID || roles.includes(recruiterRole))) {
    throw new Error('RECRUITER_ROLE_ID inválido o coincide con un rol de acceso.');
  }
  const [rulesChannel, registrationChannel, recruitmentChannel, storageChannel] = channels;
  const [rulesRole, registeredRole, accessRole] = roles;
  return { rulesChannel, registrationChannel, recruitmentChannel, storageChannel, rulesRole, registeredRole, accessRole, recruiterRole };
}

export function loadConfig(env = process.env) {
  const { resources, ...base } = loadHostConfig(env);
  return { ...base, ...(resources ?? loadResources(env)) };
}

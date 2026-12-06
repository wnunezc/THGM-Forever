import { randomUUID } from 'node:crypto';
import { botMessages } from './discord-history.js';

const combatRoleNames = ['DPS', 'Tanque', 'Sanador'];
const prefix = 'THGM-COMBAT-ROLES/1\n';
const temporaryPrefix = 'THGM aprovisionamiento ';
const reason = 'THGM: funciones de combate registradas';

function freeName(name, roles) {
  const names = new Set([...roles.values()].map(role => role.name.toLocaleLowerCase('es')));
  if (!names.has(name.toLocaleLowerCase('es'))) return name;
  const alternative = `${name} · THGM`;
  let candidate = alternative;
  for (let number = 2; names.has(candidate.toLocaleLowerCase('es')); number++) candidate = `${alternative} ${number}`;
  return candidate;
}

export class DiscordCombatRoles {
  constructor(guild, botId, storage, report) {
    Object.assign(this, { guild, botId, storage, report });
    this.roles = null;
    this.retryAt = 0;
    this.invalid = new Set();
  }

  get ids() { return Object.values(this.roles ?? {}); }

  async read(channel) {
    for await (const message of botMessages(channel, this.botId, prefix)) {
      const state = JSON.parse(message.content.slice(prefix.length));
      if (!state?.roles || Object.getPrototypeOf(state.roles) !== Object.prototype) {
        throw new Error('La configuración de roles de combate no es válida.');
      }
      const entries = Object.entries(state.roles);
      if (entries.some(([key, id]) => !combatRoleNames.includes(key) || typeof id !== 'string' ||
          !/^\d{17,20}$/.test(id) || id === this.guild.id) || new Set(entries.map(([, id]) => id)).size !== entries.length ||
          (state.pending && (!combatRoleNames.includes(state.pending.key) || typeof state.pending.name !== 'string' ||
          !state.pending.name.startsWith(temporaryPrefix)))) {
        throw new Error('La configuración de roles de combate no es válida.');
      }
      return state;
    }
    return { roles: {}, pending: null };
  }

  save(channel, state) {
    return channel.send({ content: prefix + JSON.stringify(state), allowedMentions: { parse: [] } });
  }

  async create(channel, state, available, key) {
    if (!state.pending) {
      state.pending = { key, name: `${temporaryPrefix}${randomUUID()}` };
      delete state.roles[key];
      await this.save(channel, state);
    }
    const candidates = [...available.values()].filter(role => role.name === state.pending.name);
    if (candidates.length > 1) throw new Error('El intento anterior de crear un rol de combate es ambiguo.');
    let role = available.get(state.roles[key]) ?? candidates[0];
    if (!role) {
      role = await this.guild.roles.create({ name: state.pending.name, permissions: [], reason });
      available.set(role.id, role);
    }
    if (!this.isDecorative(role)) throw new Error(`El rol ${role.name} no se puede utilizar como rol decorativo.`);
    if (state.roles[key] !== role.id) {
      state.roles[key] = role.id;
      await this.save(channel, state);
    }
    if (role.name === state.pending.name) {
      role = await role.edit({ name: freeName(key, available), mentionable: true, reason });
      available.set(role.id, role);
    }
    state.pending = null;
    await this.save(channel, state);
  }

  async initialize() {
    if (this.roles || Date.now() < this.retryAt) return false;
    try {
      const channel = await this.storage();
      const state = await this.read(channel);
      const available = await this.guild.roles.fetch();
      await this.guild.channels.fetch();
      if (state.pending) await this.create(channel, state, available, state.pending.key);
      for (const key of combatRoleNames) {
        if (!available.has(state.roles[key])) await this.create(channel, state, available, key);
      }
      this.roles = state.roles;
      return true;
    } catch (error) {
      this.retryAt = Date.now() + 60_000;
      this.report('Preparación de roles de combate', error);
      return false;
    }
  }

  isDecorative(role) {
    if (!role.editable || role.permissions.bitfield !== 0n) return false;
    for (const channel of this.guild.channels.cache.values()) {
      const overwrite = channel?.permissionOverwrites?.cache.get(role.id);
      if (overwrite && (overwrite.allow.bitfield || overwrite.deny.bitfield)) return false;
    }
    return true;
  }

  async reconcile(member, characters) {
    if (!this.roles) return;
    const selected = new Set(characters.flatMap(row => [row.combat_role, row.secondary_combat_role]));
    for (const [key, id] of Object.entries(this.roles)) {
      const desired = selected.has(key);
      if (member.roles.cache.has(id) === desired) continue;
      const role = await this.guild.roles.fetch(id, { force: true });
      if (!role) {
        this.roles = null;
        this.invalid.delete(id);
        continue;
      }
      if (!this.isDecorative(role)) {
        if (!this.invalid.has(id)) {
          this.invalid.add(id);
          this.report('Rol de combate omitido', new Error(`${role.name} tiene permisos o está fuera de la jerarquía del bot.`));
        }
        continue;
      }
      this.invalid.delete(id);
      if (desired) await member.roles.add(id, reason);
      else await member.roles.remove(id, reason);
    }
  }
}

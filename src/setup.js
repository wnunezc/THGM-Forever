import { ChannelType, OverwriteType, PermissionFlagsBits as Permissions, PermissionsBitField } from 'discord.js';
import { botChannelPermissions, DiscordAdapter } from './discord-adapter.js';
import { botMessages } from './discord-history.js';
import { UserError } from './domain.js';

const roleNames = {
  rulesRole: 'Aceptar Reglas',
  registeredRole: 'Personaje Registrado',
  accessRole: 'THGM · Acceso básico',
  recruitersAccessRole: 'THGM · Reclutadores',
};
const channelNames = {
  storageChannel: 'thgm-registros',
  rulesChannel: 'thgm-normas',
  registrationChannel: 'thgm-inscripcion',
  recruitmentChannel: 'thgm-avisos',
  communityChannel: 'thgm-comunidad',
};
const reason = 'THGM Forever: instalación confirmada';
const viewHistory = [Permissions.ViewChannel, Permissions.ReadMessageHistory];
const topicPrefix = 'THGM-SETUP/1';
const statePrefix = `${topicPrefix}\n`;

function signature(overwrites) {
  return Array.from(overwrites, overwrite => [
    overwrite.id, overwrite.type,
    PermissionsBitField.resolve(overwrite.allow ?? []).toString(),
    PermissionsBitField.resolve(overwrite.deny ?? []).toString(),
  ]).sort(([first], [second]) => first.localeCompare(second));
}

export class DiscordSetup {
  constructor(guild, botId) {
    this.guild = guild;
    this.botId = botId;
  }

  marker(key) {
    return `${topicPrefix} ${this.botId}/${key}`;
  }

  async saveState(storage, state) {
    await storage.send({
      content: statePrefix + JSON.stringify(state),
      allowedMentions: { parse: [] },
    });
  }

  async readState(storage) {
    if (!storage) return { ready: false, pending: null, roles: {} };
    for await (const message of botMessages(storage, this.botId, statePrefix)) {
      return this.parseState(message.content.slice(statePrefix.length));
    }
    const legacyState = storage.topic.slice(this.marker('storageChannel').length + 1);
    return legacyState ? this.parseState(legacyState) : { ready: false, pending: null, roles: {} };
  }

  parseState(payload) {
    try {
      const state = JSON.parse(payload);
      if (typeof state.ready !== 'boolean' || !state.roles || Object.getPrototypeOf(state.roles) !== Object.prototype ||
          (state.pending !== null && !Object.hasOwn(roleNames, state.pending))) throw new Error();
      const ids = Object.entries(state.roles);
      if (ids.some(([key, id]) => !Object.hasOwn(roleNames, key) || typeof id !== 'string' ||
          !/^\d{17,20}$/.test(id) || id === this.guild.id) || new Set(ids.map(([, id]) => id)).size !== ids.length) {
        throw new Error();
      }
      return state;
    } catch {
      throw new UserError('La configuración guardada de THGM es inválida. Conserva el canal de registros para revisarlo.');
    }
  }

  async channelsByKey() {
    const channels = [...(await this.guild.channels.fetch()).values()].filter(Boolean);
    const result = {};
    for (const [key, name] of Object.entries(channelNames)) {
      const matching = channels.filter(channel => channel.topic?.split('\n', 1)[0] === this.marker(key));
      if (matching.length > 1 || (matching[0] && matching[0].type !== ChannelType.GuildText)) {
        throw new UserError(`Los canales identificados para #${name} son ambiguos o incompatibles.`);
      }
      if (!matching.length && channels.some(channel => channel.name === name)) {
        throw new UserError(`Ya existe #${name} sin la identificación de este bot. Renómbralo o conserva la instalación manual por IDs.`);
      }
      result[key] = matching[0] ?? null;
    }
    if (!result.storageChannel && Object.values(result).some(Boolean)) {
      throw new UserError('Falta el canal de registros de una instalación previa. Conserva los canales para recuperar el historial.');
    }
    if (this.storageId && result.storageChannel?.id !== this.storageId) {
      throw new UserError('Cambió el canal de registros. Recupera el canal original antes de reanudar la instalación.');
    }
    if (result.storageChannel) this.storageId = result.storageChannel.id;
    return result;
  }

  async rolesByKey(state) {
    const guildRoles = await this.guild.roles.fetch();
    const result = {};
    const adapter = new DiscordAdapter(this.guild, {});
    for (const [key, name] of Object.entries(roleNames)) {
      let role = guildRoles.get(state.roles[key]);
      if (!role) {
        const matching = [...guildRoles.values()].filter(candidate => candidate.name === name);
        if (matching.length) {
          if (state.pending !== key || matching.length !== 1 || matching[0].permissions.bitfield !== 0n) {
            throw new UserError(`El nombre del rol «${name}» coincide con un rol sin identificar. Renómbralo o conserva la instalación manual por IDs.`);
          }
          role = matching[0];
        }
      }
      if (role) {
        try {
          await adapter.validateRole(role.id);
        } catch (error) {
          throw new UserError(`El rol «${name}» debe estar debajo del rol del bot y carecer de permisos elevados.`, { cause: error });
        }
      }
      result[key] = role?.id ?? null;
    }
    return result;
  }

  permissionsFor(key, roles) {
    const everyone = { id: this.guild.id, type: OverwriteType.Role };
    const grant = (id, allow) => ({ id, type: OverwriteType.Role, allow });
    const bot = { id: this.botId, type: OverwriteType.Member, allow: botChannelPermissions };
    switch (key) {
      case 'rulesChannel':
        return [{ ...everyone, allow: viewHistory, deny: [Permissions.SendMessages] }, bot];
      case 'registrationChannel':
        return [{ ...everyone, deny: [Permissions.ViewChannel, Permissions.SendMessages] }, bot, grant(roles.rulesRole, viewHistory)];
      case 'recruitmentChannel':
        return [{ ...everyone, deny: [Permissions.ViewChannel] }, bot, grant(roles.recruitersAccessRole, viewHistory)];
      case 'communityChannel':
        return [{ ...everyone, deny: [Permissions.ViewChannel] }, bot, grant(roles.accessRole, [...viewHistory, Permissions.SendMessages])];
      default:
        return [{ ...everyone, deny: [Permissions.ViewChannel] }, bot];
    }
  }

  changesAllowed(channel, key, roles) {
    if (!channel) return true;
    const expected = this.permissionsFor(key, roles);
    if (expected.some(overwrite => !overwrite.id)) return true;
    return JSON.stringify(signature(channel.permissionOverwrites.cache.values())) !==
      JSON.stringify(signature(expected));
  }

  async inspect() {
    const me = await this.guild.members.fetchMe({ force: true });
    if (me.permissions.has(Permissions.Administrator)) throw new UserError('Retira el permiso Administrador del bot.');
    if (!me.permissions.has([Permissions.ManageRoles, Permissions.ManageNicknames])) {
      throw new UserError('El bot requiere Gestionar roles y Gestionar apodos.');
    }
    const channels = await this.channelsByKey();
    const state = await this.readState(channels.storageChannel);
    const roles = await this.rolesByKey(state);
    const updates = Object.keys(channelNames).filter(key => this.changesAllowed(channels[key], key, roles));
    const needsWrites = !state.ready || state.pending !== null || Object.values(roles).some(id => !id) || updates.length > 0;
    const lines = [
      ...Object.entries(roleNames).map(([key, name]) => `• ${roles[key] ? 'Usar' : 'Crear'} rol **${name}**`),
      ...Object.entries(channelNames).map(([key, name]) =>
        `• ${!channels[key] ? 'Crear' : updates.includes(key) ? 'Restablecer permisos de' : 'Usar'} **#${name}**`),
    ];
    if (needsWrites && !me.permissions.has(Permissions.ManageChannels)) {
      lines.push('Para aplicar este plan, añade temporalmente **Gestionar canales** al bot.');
    }
    const fingerprint = JSON.stringify([
      state, roles, Object.entries(channels).map(([key, channel]) =>
        [key, channel?.id, channel && signature(channel.permissionOverwrites.cache.values())]),
    ]);
    return { me, channels, state, roles, updates, needsWrites, lines, fingerprint };
  }

  resources(channels, roles) {
    return {
      ...Object.fromEntries(Object.entries(channels).map(([key, channel]) => [key, channel.id])),
      ...roles,
      recruiterRole: null,
    };
  }

  async load() {
    const plan = await this.inspect();
    if (plan.needsWrites) return null;
    return this.resources(plan.channels, plan.roles);
  }

  async apply(fingerprint) {
    const plan = await this.inspect();
    if (plan.fingerprint !== fingerprint) throw new UserError('El servidor cambió. Ejecuta /thgm-configurar para revisar el nuevo plan.');
    const { channels, roles, state } = plan;
    if (!plan.needsWrites) return this.resources(channels, roles);
    if (!plan.me.permissions.has(Permissions.ManageChannels)) {
      throw new UserError('Añade temporalmente Gestionar canales al bot y vuelve a confirmar.');
    }

    // La ubicación y el intento de crear un rol se guardan antes de crear recursos.
    let storage = channels.storageChannel;
    if (!storage) {
      storage = await this.createChannel('storageChannel', roles, this.marker('storageChannel'));
      channels.storageChannel = storage;
      this.storageId = storage.id;
    } else if (plan.updates.includes('storageChannel')) {
      await storage.permissionOverwrites.set(this.permissionsFor('storageChannel', roles), reason);
    }
    storage = await new DiscordAdapter(this.guild, { storageChannel: storage.id }).storageChannel();

    // Un intento anterior puede haber creado el rol aunque Discord no confirmara la respuesta.
    if (state.pending && roles[state.pending]) {
      state.roles[state.pending] = roles[state.pending];
      state.pending = null;
      await this.saveState(storage, state);
    }
    const roleKeys = Object.keys(roleNames).filter(key => key !== state.pending);
    if (state.pending) roleKeys.unshift(state.pending);
    for (const key of roleKeys) {
      if (roles[key]) continue;
      state.pending = key;
      await this.saveState(storage, state);
      const role = await this.guild.roles.create({ name: roleNames[key], permissions: [], reason });
      roles[key] = role.id;
      state.roles[key] = role.id;
      state.pending = null;
      await this.saveState(storage, state);
    }

    for (const key of Object.keys(channelNames)) {
      if (key === 'storageChannel') continue;
      if (!channels[key]) channels[key] = await this.createChannel(key, roles, this.marker(key));
      else if (this.changesAllowed(channels[key], key, roles)) {
        await channels[key].permissionOverwrites.set(this.permissionsFor(key, roles), reason);
      }
    }
    const resources = this.resources(channels, roles);
    await new DiscordAdapter(this.guild, resources).validate();
    if (!state.ready) {
      state.ready = true;
      await this.saveState(storage, state);
    }
    return resources;
  }

  createChannel(key, roles, topic) {
    return this.guild.channels.create({
      name: channelNames[key], type: ChannelType.GuildText, topic,
      permissionOverwrites: this.permissionsFor(key, roles), reason,
    });
  }
}

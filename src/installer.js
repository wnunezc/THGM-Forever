import { ChannelType, OverwriteType, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { DiscordAdapter, botChannelPermissions } from './discord-adapter.js';
import { botMessages } from './discord-history.js';
import { cleanGuildName, UserError } from './domain.js';
import { readDashboard } from './dashboard-state.js';

export const installerPermissions = P.ManageChannels | P.ManageRoles;
export const commandsName = 'thgm-commands';
export const installerRoleName = 'thgm-installer-user';
const statePrefix = 'THGM-CONFIG/1\n';
const partPrefix = 'THGM-CONFIG-PART/1\n';
const configArchivePrefix = 'THGM-CONFIG-ARCHIVE/1 ';
const internalChannels = { configChannel: 'thgm-config', databaseChannel: 'thgm-database' };
const reason = 'THGM Forever: instalación autorizada';
export const channelKeys = ['rulesChannel', 'registrationChannel', 'storageChannel'];
export const resourceNames = {
  es: {
    rulesChannel: 'normas', registrationChannel: 'inscripcion', storageChannel: 'registros',
    rulesRole: 'Aceptar Reglas', registeredRole: 'Personaje Registrado', accessRole: 'Acceso básico', recruitersAccessRole: 'Reclutadores',
  },
  en: {
    rulesChannel: 'rules', registrationChannel: 'registration', storageChannel: 'records',
    rulesRole: 'Rules Accepted', registeredRole: 'Character Registered', accessRole: 'Basic Access', recruitersAccessRole: 'Recruiters',
  },
};
const roleKeys = ['rulesRole', 'registeredRole', 'accessRole', 'recruitersAccessRole'];
const eligible = new Set([ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia, ChannelType.GuildStageVoice]);

function installerChannelPermissions(me) {
  return P.ViewChannel | P.SendMessages | P.ReadMessageHistory
    | (me.permissions.has(P.UseApplicationCommands) ? P.UseApplicationCommands : 0n);
}

function bits(value) {
  return PermissionsBitField.resolve(value ?? []);
}

export function restrictedVisibility(channel, guildId, viewers) {
  const entries = new Map([...channel.permissionOverwrites.cache.values()]
    .map(({ id, type, allow, deny }) => [id, { id, type, allow: bits(allow), deny: bits(deny) }]));
  for (const entry of entries.values()) {
    if (!viewers.has(entry.id)) entry.allow &= ~P.ViewChannel;
  }
  entries.set(guildId, {
    id: guildId, type: OverwriteType.Role, allow: (entries.get(guildId)?.allow ?? 0n) & ~P.ViewChannel,
    deny: (entries.get(guildId)?.deny ?? 0n) | P.ViewChannel,
  });
  for (const [id, type] of viewers) {
    const entry = entries.get(id) ?? { id, type, allow: 0n, deny: 0n };
    entries.set(id, { ...entry, allow: entry.allow | P.ViewChannel, deny: entry.deny & ~P.ViewChannel });
  }
  return [...entries.values()];
}

export function permissionSignature(entries) {
  return [...entries].filter(entry => bits(entry.allow) || bits(entry.deny))
    .map(({ id, type, allow, deny }) => `${id}:${type}:${bits(allow)}:${bits(deny)}`).sort().join('|');
}

export function protectedPermissions(channel, guildId, botId, installerId, accessRole, allowWriting) {
  const entries = restrictedVisibility(channel, guildId, new Map([
    [botId, OverwriteType.Member], [installerId, OverwriteType.Member], [accessRole, OverwriteType.Role],
  ]));
  if (allowWriting) {
    const access = entries.find(entry => entry.id === accessRole);
    const forumOrMedia = channel.type === ChannelType.GuildForum || channel.type === ChannelType.GuildMedia;
    const writing = forumOrMedia ? P.SendMessages | P.SendMessagesInThreads : P.SendMessages;
    access.allow |= writing;
    access.deny &= ~writing;
  }
  return entries;
}

async function decodeState(content, readPart) {
  const data = JSON.parse(content.slice(statePrefix.length));
  if (!data.parts) return data;
  const parts = [];
  for (const id of data.parts) {
    const part = await readPart(id);
    if (!part?.startsWith(partPrefix)) throw new UserError('La configuración guardada está incompleta.');
    parts.push(part.slice(partPrefix.length));
  }
  return JSON.parse(parts.join(''));
}

export class Installer {
  constructor(guild, botId) {
    this.guild = guild;
    this.botId = botId;
    this.adapter = new DiscordAdapter(guild, {});
  }

  async actor(userId) {
    const member = await this.adapter.member(userId);
    if (!member || member.user?.bot || !member.permissions.has(installerPermissions)) {
      throw new UserError('Necesitas Gestionar canales y Gestionar roles.');
    }
    return member;
  }

  async bot() {
    const me = await this.guild.members.fetchMe({ force: true });
    if (me.permissions.has(P.Administrator)) throw new UserError('Retira el permiso Administrador del bot.');
    if (!me.permissions.has([installerPermissions, P.ManageNicknames])) {
      throw new UserError('El bot necesita Gestionar canales, Gestionar roles y Gestionar apodos.');
    }
    return me;
  }

  async commands(channels) {
    const available = channels ?? await this.guild.channels.fetch();
    const matches = [...available.values()].filter(channel => channel?.name === commandsName);
    if (matches.length > 1 || (matches[0] && matches[0].type !== ChannelType.GuildText)) {
      throw new UserError('Debe existir un único canal de texto llamado thgm-commands.');
    }
    return matches[0] ?? null;
  }

  botOnlyPermissions() {
    return [
      { id: this.guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
      { id: this.botId, type: OverwriteType.Member, allow: botChannelPermissions },
    ];
  }

  async internalStorage(commands, { create = false, available } = {}) {
    const channels = [...(available ?? await this.guild.channels.fetch()).values()].filter(Boolean);
    const storage = {};
    for (const [key, name] of Object.entries(internalChannels)) {
      const topic = `THGM-INTERNAL/1 ${this.botId}/${commands.id}/${key}`;
      const matches = channels.filter(channel => channel.name === name || channel.topic === topic);
      let [channel] = matches;
      if (matches.length > 1 || (channel && (channel.topic !== topic || channel.type !== ChannelType.GuildText))) {
        throw new UserError(`El canal #${name} ya existe y no pertenece a esta instalación del bot.`);
      }
      if (!channel && create) {
        channel = await this.guild.channels.create({
          name, topic, type: ChannelType.GuildText, reason, permissionOverwrites: this.botOnlyPermissions(),
        });
      }
      storage[key] = channel ? await this.requirePrivate(channel) : null;
    }
    return storage;
  }

  async read(channel) {
    if (!channel) return null;
    for await (const message of botMessages(channel, this.botId, statePrefix)) {
      return decodeState(message.content, async id => {
        const part = await channel.messages.fetch(id);
        if (part?.author.id === this.botId) return part.content;
      });
    }
    return null;
  }

  async history(commands, configChannel) {
    const entries = new Map();
    for (const channel of new Set([commands, configChannel])) {
      for await (const message of botMessages(channel, this.botId, 'THGM-CONFIG')) {
        let { id, content } = message;
        if (channel === configChannel && content.startsWith(configArchivePrefix)) {
          const newline = content.indexOf('\n');
          id = content.slice(configArchivePrefix.length, newline);
          content = content.slice(newline + 1);
        }
        if (!content.startsWith(statePrefix) && !content.startsWith(partPrefix)) continue;
        if (!/^\d{17,20}$/.test(id) || (entries.has(id) && entries.get(id) !== content)) {
          throw new UserError('Las copias del historial de configuración no coinciden.');
        }
        entries.set(id, content);
      }
    }
    const ordered = [...entries.keys()].sort((a, b) => Number(BigInt(a) - BigInt(b)));
    const states = [];
    for (const id of ordered) {
      const content = entries.get(id);
      if (content.startsWith(statePrefix)) states.push(await decodeState(content, part => entries.get(part)));
    }
    return states;
  }

  async save(channel, state) {
    let text = JSON.stringify(state);
    const send = content => channel.send({ content, allowedMentions: { parse: [] } });
    if (text.length > 1800) {
      const parts = [];
      for (let first = 0; first < text.length; first += 1600) {
        parts.push((await send(partPrefix + text.slice(first, first + 1600))).id);
      }
      text = JSON.stringify({ parts });
    }
    await send(statePrefix + text);
  }

  async persistInstallation(commands, state, storage) {
    if ((state.configChannelId && state.configChannelId !== storage.configChannel?.id) ||
        (state.databaseChannelId && state.databaseChannelId !== storage.databaseChannel?.id)) {
      throw new UserError('Falta un canal interno con datos de la instalación.');
    }
    const { configChannel, databaseChannel } = storage.configChannel && storage.databaseChannel
      ? storage : await this.internalStorage(commands, { create: true });
    if (!state.configChannelId) {
      Object.assign(state, { configChannelId: configChannel.id, databaseChannelId: databaseChannel.id });
      await this.save(configChannel, state);
    }
    await this.archiveConfiguration(commands, configChannel, state.installLanguage);
    return configChannel;
  }

  async archiveConfiguration(commands, configChannel, language) {
    const messages = [];
    for await (const message of botMessages(commands, this.botId, 'THGM-CONFIG')) {
      if (message.content.startsWith(statePrefix) || message.content.startsWith(partPrefix)) messages.push(message);
    }
    if (!messages.length) return;
    const archived = new Map();
    for await (const message of botMessages(configChannel, this.botId, configArchivePrefix)) {
      const newline = message.content.indexOf('\n');
      archived.set(message.content.slice(configArchivePrefix.length, newline), message.content.slice(newline + 1));
    }
    for (const message of messages) {
      const previous = archived.get(message.id);
      if (previous !== undefined && previous !== message.content) throw new UserError('Las copias de configuración no coinciden.');
      if (previous === undefined) {
        await configChannel.send({ content: `${configArchivePrefix}${message.id}\n${message.content}`,
          nonce: message.id, enforceNonce: true, allowedMentions: { parse: [] } });
      }
    }
    for (const message of messages) {
      const content = language === 'en' ? 'Configuration archived in #thgm-config.' : 'Configuración archivada en #thgm-config.';
      await message.edit({ content, allowedMentions: { parse: [] } });
    }
  }

  async makePrivate(channel, installerId, me) {
    const viewers = new Map([[this.botId, OverwriteType.Member], [installerId, OverwriteType.Member]]);
    const entries = restrictedVisibility(channel, this.guild.id, viewers);
    for (const entry of entries) {
      if (entry.id !== this.botId && entry.id !== installerId) continue;
      const required = entry.id === this.botId ? bits(botChannelPermissions) : installerChannelPermissions(me);
      entry.allow |= required;
      entry.deny &= ~required;
    }
    if (permissionSignature(entries) !== permissionSignature(channel.permissionOverwrites.cache.values())) {
      await channel.permissionOverwrites.set(entries, reason);
    }
  }

  async requirePrivate(channel, installerId) {
    const fresh = await this.adapter.privateChannel(channel.id);
    const allowed = new Set([this.botId, installerId]);
    const exposed = [...fresh.permissionOverwrites.cache.values()].some(entry =>
      entry.allow.has(P.ViewChannel, false) && (entry.type !== OverwriteType.Member || !allowed.has(entry.id)));
    if (exposed) {
      throw new UserError(installerId
        ? 'El canal thgm-commands concedió acceso a otra persona o rol. Ejecuta /thgm-start para protegerlo de nuevo.'
        : 'Un canal interno concedió acceso a otra persona o rol.');
    }
    return fresh;
  }

  async start(userId) {
    const member = await this.actor(userId);
    const me = await this.bot();
    let channel = await this.commands();
    const storage = channel ? await this.internalStorage(channel) : {};
    const marker = `THGM-INSTALLER/1 ${this.botId}/${userId}`;
    const current = await this.read(storage.configChannel) ?? await this.read(channel);
    if (!current && storage.databaseChannel && !storage.configChannel) {
      throw new UserError('Falta un canal interno con datos de la instalación.');
    }
    const ownerPrefix = `THGM-INSTALLER/1 ${this.botId}/`;
    const earlierInstaller = channel?.topic?.startsWith(ownerPrefix) ? channel.topic.slice(ownerPrefix.length) : null;
    const state = current ?? { installerId: earlierInstaller ?? userId, installerRole: null };
    if (state.installerId !== userId) throw new UserError('El asistente está reservado al instalador que lo inició.');
    if (!channel) {
      channel = await this.guild.channels.create({
        name: commandsName, type: ChannelType.GuildText, topic: marker, reason,
        permissionOverwrites: [
          ...this.botOnlyPermissions(),
          { id: userId, type: OverwriteType.Member, allow: installerChannelPermissions(me) },
        ],
      });
    } else {
      await this.makePrivate(channel, userId, me);
    }
    const privateChannel = await this.requirePrivate(channel, userId);
    const configChannel = await this.persistInstallation(privateChannel, state, storage);
    if (!state.installerRole) {
      const candidates = [...(await this.guild.roles.fetch()).values()].filter(role => role.name === installerRoleName);
      if (candidates.length > 1) throw new UserError('Hay más de un rol thgm-installer-user.');
      const role = candidates[0] ?? await this.guild.roles.create({ name: installerRoleName, permissions: [], reason });
      await this.adapter.validateRole(role.id);
      if (role.permissions.bitfield !== 0n) throw new UserError('El rol thgm-installer-user debe estar sin permisos generales.');
      state.installerRole = role.id;
      await this.save(configChannel, state);
    }
    await this.adapter.grantRole(member, state.installerRole, reason);
    return { channel: privateChannel, state };
  }

  async authorize(channelId, userId) {
    const channels = await this.guild.channels.fetch();
    const channel = await this.commands(channels);
    if (!channel || channel.id !== channelId) throw new UserError('Ejecuta /thgm-start y continúa en #thgm-commands.');
    const [storage, member] = await Promise.all([this.internalStorage(channel, { available: channels }), this.actor(userId)]);
    const state = await this.read(storage.configChannel);
    if (!state || state.installerId !== userId || !member.roles.cache.has(state.installerRole)) {
      throw new UserError('Este comando está reservado al instalador autorizado.');
    }
    if (state.configChannelId !== storage.configChannel.id || state.databaseChannelId !== storage.databaseChannel?.id) {
      throw new UserError('Falta un canal interno con datos de la instalación.');
    }
    return { channel: await this.requirePrivate(channel, userId), configChannel: storage.configChannel, state, member };
  }

  resources(channel, state) {
    if (!state?.ready) return null;
    return { ...state.channels, ...state.roles, commandsChannel: channel.id, installerId: state.installerId,
      databaseChannel: state.databaseChannelId, configChannel: state.configChannelId,
      ...(state.guildName ? { guildName: state.guildName } : {}),
      language: state.language, recruitmentChannel: null, recruiterRole: null };
  }

  async load() {
    const channel = await this.commands();
    if (!channel) return null;
    const storage = await this.internalStorage(channel);
    const state = await this.read(storage.configChannel) ?? await this.read(channel);
    if (!state && storage.databaseChannel && !storage.configChannel) {
      throw new UserError('Falta un canal interno con datos de la instalación.');
    }
    if (!state) return null;
    const commands = await this.requirePrivate(channel, state.installerId);
    if (state.suspended) return { suspended: true, language: state.language };
    await this.persistInstallation(commands, state, storage);
    return this.resources(channel, state);
  }

  async existingChoices(channel, state, existingRules = null) {
    const channels = await this.guild.channels.fetch();
    const names = new Map([...channels.values()].filter(Boolean).map(item => [item.id, item.name]));
    const excluded = new Set([channel.id, state.configChannelId, state.databaseChannelId,
      existingRules, ...Object.values(state.channels ?? {})]);
    if (state.configChannelId) {
      const dashboard = await readDashboard(await this.requirePrivate({ id: state.configChannelId }), this.botId);
      if (dashboard) excluded.add(dashboard.channelId);
    }
    return [...channels.values()]
      .filter(item => item && eligible.has(item.type) && !excluded.has(item.id))
      .map(item => ({ id: item.id, label: item.parentId ? `${names.get(item.parentId) ?? '—'} / ${item.name}` : item.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  async target(id, member, me) {
    const target = await this.guild.channels.fetch(id, { force: true });
    if (!target || !eligible.has(target.type) || !target.permissionsFor(member)?.has(installerPermissions) ||
        !target.permissionsFor(me)?.has([installerPermissions, P.ViewChannel])) {
      throw new UserError(`Faltan permisos para proteger el canal ${id}.`);
    }
    return target;
  }

  async prepare(channel, state, member, choices) {
    const me = await this.bot();
    const language = state.language ?? choices.language;
    if (!Object.hasOwn(resourceNames, language)) throw new UserError('Selecciona un idioma de funcionamiento.');
    const guildName = cleanGuildName(choices.guildName ?? state.guildName);
    const placements = state.ready ? state.placements : choices.placements;
    const rules = placements.rulesChannel?.existing;
    const eligibleIds = new Set((await this.existingChoices(channel, state, rules)).map(item => item.id));
    const selected = [...new Set(choices.selected)];
    if (selected.some(id => !eligibleIds.has(id))) throw new UserError('Un canal seleccionado ya no está disponible.');
    const targets = {};
    for (const id of selected) {
      const target = await this.target(id, member, me);
      targets[id] = permissionSignature(target.permissionOverwrites.cache.values());
    }
    const channels = await this.guild.channels.fetch();
    for (const key of channelKeys) {
      const choice = placements[key];
      if (!choice) throw new UserError('Elige la ubicación de todos los canales.');
      if (choice.parent && channels.get(choice.parent)?.type !== ChannelType.GuildCategory) {
        throw new UserError('Una categoría elegida ya no está disponible.');
      }
    }
    if (rules) {
      const existing = channels.get(rules);
      if (existing?.type !== ChannelType.GuildText || !existing.permissionsFor(this.guild.roles.everyone, false)?.has(P.ViewChannel) ||
          !existing.permissionsFor(me)?.has(botChannelPermissions)) {
        throw new UserError('El canal de reglas existente debe ser visible para nuevos miembros y estar disponible para el bot.');
      }
    }
    return { guildName, language, installLanguage: choices.installLanguage, placements, targets, allowWriting: true };
  }

  async apply(channel, state, member, plan) {
    const me = await this.bot();
    const configChannel = await this.requirePrivate({ id: state.configChannelId });
    const oldPlan = state.pendingPlan;
    if (!oldPlan) {
      for (const [id, expected] of Object.entries(plan.targets)) {
        const target = await this.target(id, member, me);
        if (permissionSignature(target.permissionOverwrites.cache.values()) !== expected) {
          throw new UserError('Cambió un canal seleccionado. Vuelve a revisar el plan.');
        }
      }
      state.pendingPlan = plan;
      state.roles ??= {};
      state.channels ??= {};
      await this.save(configChannel, state);
    } else if (!oldPlan.guildName && plan.guildName) {
      oldPlan.guildName = cleanGuildName(plan.guildName);
      await this.save(configChannel, state);
    }
    const config = state.pendingPlan;
    if (!state.ready) await this.provision(configChannel, state, config);
    for (const [id, expected] of Object.entries(config.targets)) {
      const target = await this.target(id, member, me);
      const entries = protectedPermissions(target, this.guild.id, this.botId, state.installerId,
        state.roles.accessRole, config.allowWriting);
      const actual = permissionSignature(target.permissionOverwrites.cache.values());
      if (permissionSignature(entries) === actual) continue;
      if (actual !== expected) throw new UserError('Cambió un canal seleccionado. Revisa su configuración antes de reanudar.');
      await target.permissionOverwrites.set(entries, reason);
    }
    Object.assign(state, {
      ready: true, language: config.language, installLanguage: config.installLanguage, placements: config.placements,
      guildName: config.guildName ?? state.guildName,
      protected: [...new Set([...(state.protected ?? []), ...Object.keys(config.targets)])], pendingPlan: null,
    });
    delete state.suspended;
    await this.save(configChannel, state);
    return this.resources(channel, state);
  }

  async provision(channel, state, config) {
    const names = resourceNames[config.language];
    for (const key of roleKeys) {
      if (state.roles[key]) continue;
      const roles = await this.guild.roles.fetch();
      const named = [...roles.values()].filter(role => role.name === names[key]);
      if (!state.pendingRole) {
        state.pendingRole = { key, before: named.map(role => role.id) };
        await this.save(channel, state);
      }
      const created = named.filter(role => !state.pendingRole.before.includes(role.id) && role.permissions.bitfield === 0n);
      if (state.pendingRole.key !== key || created.length > 1) throw new UserError('La creación anterior del rol requiere revisión.');
      const role = created[0] ?? await this.guild.roles.create({ name: names[key], permissions: [], reason });
      await this.adapter.validateRole(role.id);
      state.roles[key] = role.id;
      state.pendingRole = null;
      await this.save(channel, state);
    }
    for (const key of channelKeys) {
      if (state.channels[key]) continue;
      const choice = config.placements[key];
      const marker = `THGM-CHANNEL/2 ${this.botId}/${key}`;
      const channels = await this.guild.channels.fetch();
      const recovered = [...channels.values()].filter(item => item?.topic === marker);
      if (recovered.length > 1) throw new UserError('Hay varios canales gestionados con la misma identidad.');
      const result = choice.existing ? channels.get(choice.existing) : recovered[0] ?? await this.guild.channels.create({
        name: names[key], type: ChannelType.GuildText, parent: choice.parent ?? null,
        topic: marker, reason, permissionOverwrites: this.channelPermissions(key, state.roles),
      });
      if (!result || result.type !== ChannelType.GuildText) throw new UserError('El canal elegido ya no está disponible.');
      state.channels[key] = result.id;
      await this.save(channel, state);
    }
    await new DiscordAdapter(this.guild, { ...state.channels, ...state.roles }).validate();
  }

  channelPermissions(key, roles) {
    const everyone = { id: this.guild.id, type: OverwriteType.Role };
    const bot = { id: this.botId, type: OverwriteType.Member, allow: botChannelPermissions };
    const read = [P.ViewChannel, P.ReadMessageHistory];
    if (key === 'rulesChannel') return [{ ...everyone, allow: read, deny: [P.SendMessages] }, bot];
    if (key === 'registrationChannel') return [
      { ...everyone, deny: [P.ViewChannel, P.SendMessages] }, bot,
      { id: roles.rulesRole, type: OverwriteType.Role, allow: read },
    ];
    return [{ ...everyone, deny: [P.ViewChannel] }, bot];
  }
}

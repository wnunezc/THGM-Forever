import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, MessageFlags, OverwriteType, PermissionsBitField, PermissionFlagsBits as Permissions } from 'discord.js';
import { DiscordSetup } from '../src/setup.js';
import { SetupUI } from '../src/setup-ui.js';
import { Installer, installerPermissions, restrictedVisibility } from '../src/installer.js';
import { loadHostConfig } from '../src/config.js';

function fixture() {
  let nextId = 100000000000000100n;
  const guildId = '100000000000000001';
  const botId = '100000000000000002';
  const roles = new Map();
  const channels = new Map();
  const members = new Map();
  const me = {
    id: botId,
    permissions: new PermissionsBitField([Permissions.ManageRoles, Permissions.ManageNicknames, Permissions.ManageChannels, Permissions.ViewChannel]),
    roles: { highest: {} },
  };
  const fetch = map => async id => id ? map.get(id) ?? null : map;
  const guild = {
    id: guildId,
    members: { me, fetchMe: async () => me, fetch: async ({ user }) => members.get(user) },
    roles: {
      fetch: fetch(roles),
      botRoleFor: () => null,
      everyone: { id: guildId, permissions: new PermissionsBitField(Permissions.ViewChannel) },
      async create(data) {
        const role = { id: String(nextId++), name: data.name, permissions: new PermissionsBitField(data.permissions), comparePositionTo: () => -1 };
        roles.set(role.id, role);
        return role;
      },
    },
    channels: {
      fetch: fetch(channels),
      async create(data) {
        const cache = new Map();
        const messages = [];
        const channel = {
          id: String(nextId++), name: data.name, topic: data.topic, type: data.type ?? ChannelType.GuildText, parentId: data.parent,
          isTextBased: () => true, isSendable: () => true,
          permissionsFor: user => new PermissionsBitField((user.permissions?.bitfield ?? 0n) | (cache.get(user.id)?.allow.bitfield ?? 0n)),
          permissionOverwrites: {
            cache,
            async set(overwrites) {
              cache.clear();
              for (const overwrite of overwrites) {
                cache.set(overwrite.id, {
                  ...overwrite,
                  allow: new PermissionsBitField(overwrite.allow ?? []),
                  deny: new PermissionsBitField(overwrite.deny ?? []),
                });
              }
            },
          },
          messages: {
            async fetch(options) {
              if (typeof options === 'string') return messages.find(message => message.id === options);
              const { before, limit } = options;
              const page = messages.filter(message => !before || BigInt(message.id) < BigInt(before)).slice(-limit).reverse();
              return new Map(page.map(message => [message.id, message]));
            },
          },
          async send({ content }) {
            const message = {
              id: String(nextId++), author: { id: botId }, content,
              async edit(update) { this.content = update.content; },
            };
            messages.push(message);
            return message;
          },
        };
        await channel.permissionOverwrites.set(data.permissionOverwrites ?? []);
        channels.set(channel.id, channel);
        return channel;
      },
    },
  };
  function createMember(permissions = installerPermissions) {
    const cache = new Set();
    const member = { id: String(nextId++), permissions: new PermissionsBitField(permissions),
      roles: { cache, add: async id => cache.add(id) } };
    members.set(member.id, member);
    return member;
  }
  return { guild, me, roles, channels, botId, createMember, setup: new DiscordSetup(guild, botId) };
}

test('El host puede arrancar con token e ID del servidor', () => {
  const env = { DISCORD_TOKEN: 'fixture', DISCORD_GUILD_ID: '100000000000000001' };
  assert.equal(loadHostConfig(env).resources, null);
  assert.throws(() => loadHostConfig({ ...env, RULES_CHANNEL_ID: '100000000000000002' }), /REGISTRATION_CHANNEL_ID/);
});

test('El asistente crea la pasarela, conserva la privacidad y reanuda sin duplicar', async () => {
  const f = fixture();
  const plan = await f.setup.inspect();
  assert.equal(f.channels.size, 0);
  assert.equal(f.roles.size, 0);
  const result = await f.setup.apply(plan.fingerprint);
  assert.equal(f.roles.size, 4);
  assert.equal(f.channels.size, 5);

  const overwrites = id => f.channels.get(id).permissionOverwrites.cache;
  assert.equal(overwrites(result.storageChannel).size, 2);
  assert.equal(overwrites(result.storageChannel).get(f.botId).type, OverwriteType.Member);
  assert.ok(overwrites(result.storageChannel).get(f.guild.id).deny.has(Permissions.ViewChannel));
  assert.ok(overwrites(result.registrationChannel).get(result.rulesRole).allow.has(Permissions.ViewChannel));
  assert.ok(!overwrites(result.registrationChannel).has(result.registeredRole));
  assert.ok(overwrites(result.communityChannel).get(result.accessRole).allow.has(Permissions.ViewChannel));
  assert.ok(!overwrites(result.communityChannel).has(result.rulesRole));
  assert.ok(overwrites(result.recruitmentChannel).get(result.recruitersAccessRole).allow.has(Permissions.ViewChannel));

  const restarted = new DiscordSetup(f.guild, f.botId);
  f.me.permissions.remove(Permissions.ManageChannels);
  assert.deepEqual(await restarted.load(), result);
  const later = await restarted.inspect();
  assert.equal(later.needsWrites, false);
  assert.deepEqual(await restarted.apply(later.fingerprint), result);
  assert.equal(f.roles.size, 4);
  assert.equal(f.channels.size, 5);
});

test('Una creación de rol confirmada por Discord se recupera tras perder la respuesta', async () => {
  const f = fixture();
  const create = f.guild.roles.create;
  f.guild.roles.create = async data => {
    await create(data);
    throw new Error('Conexión interrumpida');
  };
  const firstPlan = await f.setup.inspect();
  await assert.rejects(f.setup.apply(firstPlan.fingerprint), /Conexión interrumpida/);
  assert.equal(f.channels.size, 1);
  assert.equal(f.roles.size, 1);
  f.guild.roles.create = create;

  const restarted = new DiscordSetup(f.guild, f.botId);
  const retry = await restarted.inspect();
  const recoveredRole = [...f.roles.keys()][0];
  assert.equal(retry.roles.rulesRole, recoveredRole);
  const result = await restarted.apply(retry.fingerprint);
  assert.equal(result.rulesRole, recoveredRole);
  assert.equal(f.channels.size, 5);
  assert.equal(f.roles.size, 4);
});

test('Retoma un canal y un rol de una instalación interrumpida guardada en el tema', async () => {
  const f = fixture();
  const existingRole = await f.guild.roles.create({ name: 'Aceptar Reglas', permissions: [] });
  const legacy = { ready: false, pending: 'rulesRole', roles: {} };
  const topic = `${f.setup.marker('storageChannel')}\n${JSON.stringify(legacy)}`;
  const storage = await f.guild.channels.create({
    name: 'thgm-registros', topic, permissionOverwrites: f.setup.permissionsFor('storageChannel', {}),
  });
  const plan = await f.setup.inspect();
  assert.equal(plan.roles.rulesRole, existingRole.id);
  const result = await f.setup.apply(plan.fingerprint);
  assert.equal(result.storageChannel, storage.id);
  assert.equal(result.rulesRole, existingRole.id);
  assert.equal(storage.topic, topic);
  assert.equal(f.roles.size, 4);
  assert.equal(f.channels.size, 5);
  assert.deepEqual(await new DiscordSetup(f.guild, f.botId).load(), result);
});

test('Recupera la configuración entre más de cien mensajes e ignora registros de otros autores', async () => {
  const f = fixture();
  const plan = await f.setup.inspect();
  const result = await f.setup.apply(plan.fingerprint);
  const storage = f.channels.get(result.storageChannel);
  for (let index = 0; index < 101; index++) {
    await storage.send({ content: 'THGM-JOURNAL/1\n{}' });
  }
  const foreign = await storage.send({ content: 'THGM-SETUP/1\n{}' });
  foreign.author.id = '100000000000000003';
  assert.deepEqual(await new DiscordSetup(f.guild, f.botId).load(), result);
});

test('El asistente requiere Gestionar canales para escribir y conserva canales ajenos', async () => {
  const f = fixture();
  f.me.permissions.remove(Permissions.ManageChannels);
  const plan = await f.setup.inspect();
  await assert.rejects(f.setup.apply(plan.fingerprint), /Gestionar canales/);
  assert.equal(f.channels.size, 0);
  f.me.permissions.add(Permissions.ManageChannels);
  await f.guild.channels.create({ name: 'thgm-registros', topic: 'Canal de otra instalación' });
  await assert.rejects(f.setup.apply(plan.fingerprint), /sin la identificación de este bot/);
  assert.equal(f.channels.size, 1);
  assert.equal(f.roles.size, 0);
});


test('El inicio reutiliza el canal y solo autoriza al administrador que inició el asistente', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const other = f.createMember();
  const player = f.createMember(0n);
  const existing = await f.guild.channels.create({ name: 'thgm-commands' });
  await assert.rejects(installer.start(player.id), /Gestionar canales y Gestionar roles/);
  const { channel, state } = await installer.start(member.id);
  assert.equal(channel.id, existing.id);
  assert.ok(member.roles.cache.has(state.installerRole));
  assert.equal(f.roles.get(state.installerRole).permissions.bitfield, 0n);
  assert.ok(channel.permissionOverwrites.cache.get(f.guild.id).deny.has(Permissions.ViewChannel));
  assert.equal((await installer.start(member.id)).state.installerRole, state.installerRole);
  assert.equal(f.channels.size, 3);
  for (const [id, name] of [[state.configChannelId, 'thgm-config'], [state.databaseChannelId, 'thgm-database']]) {
    const internal = f.channels.get(id);
    assert.equal(internal.name, name);
    const overwrites = internal.permissionOverwrites.cache;
    assert.deepEqual([...overwrites.keys()], [f.guild.id, f.botId]);
    assert.ok(overwrites.get(f.guild.id).deny.has(Permissions.ViewChannel));
    assert.ok(overwrites.get(f.botId).allow.has([Permissions.ViewChannel, Permissions.SendMessages, Permissions.ReadMessageHistory]));
    overwrites.set(other.id, { id: other.id, type: OverwriteType.Member, allow: new PermissionsBitField(Permissions.ViewChannel) });
    await assert.rejects(installer.authorize(channel.id, member.id), /Un canal interno concedió acceso/);
    overwrites.delete(other.id);
  }
  assert.equal(f.roles.size, 1);
  other.roles.cache.add(state.installerRole);
  await assert.rejects(installer.start(other.id), /reservado al instalador/);
  await assert.rejects(installer.authorize(channel.id, other.id), /reservado al instalador/);
  await assert.rejects(installer.authorize('otro-canal', member.id), /thgm-commands/);
  member.permissions.remove(Permissions.ManageChannels);
  await assert.rejects(installer.authorize(channel.id, member.id), /Gestionar canales y Gestionar roles/);
});

test('Instala recursos en inglés y protege solamente los canales autorizados', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const { channel, state } = await installer.start(member.id);
  const category = await f.guild.channels.create({ name: 'Community', type: ChannelType.GuildCategory });
  const legacy = await f.guild.roles.create({ name: 'Tartaro', permissions: [] });
  const existing = await f.guild.channels.create({ name: 'chat', permissionOverwrites: [
    { id: legacy.id, type: OverwriteType.Role, allow: [Permissions.ViewChannel, Permissions.SendMessages] },
  ] });
  const outside = await f.guild.channels.create({ name: 'otro-canal', permissionOverwrites: [
    { id: legacy.id, type: OverwriteType.Role, allow: [Permissions.ViewChannel] },
  ] });
  const placements = { rulesChannel: { parent: category.id }, registrationChannel: { parent: category.id }, storageChannel: { parent: null } };
  const plan = await installer.prepare(channel, state, member, {
    guildName: 'Tártaro', language: 'en', installLanguage: 'es', placements, selected: [existing.id],
  });
  const config = await installer.apply(channel, state, member, plan);
  assert.equal(config.language, 'en');
  assert.equal(config.recruitmentChannel, null);
  assert.equal(f.channels.get(config.rulesChannel).name, 'rules');
  assert.equal(f.channels.get(config.registrationChannel).parentId, category.id);
  assert.equal(f.channels.get(config.storageChannel).name, 'records');
  assert.equal(f.roles.get(config.accessRole).name, 'Basic Access');
  assert.equal(f.channels.size, 9);
  const acl = existing.permissionOverwrites.cache;
  assert.ok(acl.get(f.guild.id).deny.has(Permissions.ViewChannel));
  assert.ok(acl.get(config.accessRole).allow.has(Permissions.ViewChannel));
  assert.ok(acl.get(member.id).allow.has(Permissions.ViewChannel));
  assert.ok(acl.get(legacy.id).allow.has(Permissions.SendMessages));
  assert.ok(!acl.get(legacy.id).allow.has(Permissions.ViewChannel));
  assert.ok(outside.permissionOverwrites.cache.get(legacy.id).allow.has(Permissions.ViewChannel));
  const choices = await installer.existingChoices(channel, state);
  const managed = [channel.id, state.configChannelId, state.databaseChannelId, ...Object.values(state.channels)];
  assert.ok(choices.every(item => !managed.includes(item.id)));
  assert.deepEqual(await new Installer(f.guild, f.botId).load(), config);
});

test('Guarda todo el plan en el canal interno aunque supere un mensaje', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const { channel, state } = await installer.start(f.createMember().id);
  state.choices = Array.from({ length: 300 }, (_, index) => String(100000000000000000n + BigInt(index)));
  const config = f.channels.get(state.configChannelId);
  await installer.save(config, state);
  assert.deepEqual(await installer.read(config), state);
  assert.equal(await installer.read(channel), null);
});

test('Migra una configuración existente y retoma el traslado tras perder una respuesta', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const channel = await f.guild.channels.create({
    name: 'thgm-commands', permissionOverwrites: installer.botOnlyPermissions(),
  });
  const old = { installerId: member.id, installerRole: null, ready: true, installLanguage: 'es',
    protected: Array.from({ length: 140 }, (_, index) => String(100000000000000000n + BigInt(index))) };
  await installer.save(channel, old);
  const oldMessages = [...(await channel.messages.fetch({ limit: 100 })).values()];
  const before = oldMessages.map(message => message.content);
  const edit = oldMessages[0].edit;
  oldMessages[0].edit = async () => { throw new Error('Respuesta perdida'); };
  await assert.rejects(installer.load(), /Respuesta perdida/);
  assert.deepEqual(oldMessages.map(message => message.content), before);

  oldMessages[0].edit = edit;
  const resources = await new Installer(f.guild, f.botId).load();
  const { configChannel, databaseChannel } = await installer.internalStorage(channel);
  assert.equal(resources.databaseChannel, databaseChannel.id);
  assert.deepEqual(await installer.read(configChannel), { ...old, configChannelId: configChannel.id, databaseChannelId: databaseChannel.id });
  assert.equal(await installer.read(channel), null);
  const archived = [...(await configChannel.messages.fetch({ limit: 100 })).values()]
    .filter(message => message.content.startsWith('THGM-CONFIG-ARCHIVE/1 '));
  assert.deepEqual(archived.map(message => message.content.slice(message.content.indexOf('\n') + 1)).reverse(), before);
  f.channels.delete(databaseChannel.id);
  await assert.rejects(installer.load(), /Falta un canal interno/);
});

test('Rechaza adoptar un canal interno existente que no creó el bot', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const channel = await f.guild.channels.create({ name: 'thgm-config', topic: 'Canal ajeno' });
  await assert.rejects(installer.start(member.id), /no pertenece a esta instalación/);
  assert.equal(channel.topic, 'Canal ajeno');
  assert.equal(channel.permissionOverwrites.cache.size, 0);
});

test('Reanuda un plan previo sin nombre después de una respuesta perdida al crear un rol', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const { channel, state } = await installer.start(member.id);
  const placements = Object.fromEntries(['rulesChannel', 'registrationChannel', 'storageChannel'].map(key => [key, { parent: null }]));
  const plan = await installer.prepare(channel, state, member,
    { guildName: 'Tártaro', language: 'es', installLanguage: 'en', placements, selected: [] });
  delete plan.guildName;
  const create = f.guild.roles.create;
  f.guild.roles.create = async data => {
    await create(data);
    throw new Error('Respuesta perdida');
  };
  await assert.rejects(installer.apply(channel, state, member, plan), /Respuesta perdida/);
  f.guild.roles.create = create;
  const resumed = new Installer(f.guild, f.botId);
  const saved = await resumed.authorize(channel.id, member.id);
  const resources = await resumed.apply(saved.channel, saved.state, saved.member, { ...saved.state.pendingPlan, guildName: 'Tártaro' });
  assert.equal(f.roles.size, 5);
  assert.equal(f.channels.size, 6);
  assert.equal(resources.guildName, 'Tártaro');
  assert.equal(f.roles.get(resources.rulesRole).name, 'Aceptar Reglas');
});

test('El asistente guarda el nombre de la hermandad y lo puede cambiar sin reinstalar', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const { channel } = await installer.start(member.id);
  let activated;
  const wizard = new SetupUI(installer, async (resources, options) => { activated = { resources, options }; });
  let reply;
  let modal;
  let notice;
  const interaction = {
    id: '123', channelId: channel.id, commandName: 'thgm-configurar', user: { id: member.id },
    member, memberPermissions: member.permissions,
    isChatInputCommand: () => true,
    async deferReply() { this.deferred = true; },
    async editReply(payload) { reply = payload; },
    async showModal(payload) { modal = payload.toJSON(); },
  };
  await wizard.handle(interaction);
  assert.match(reply.content, /Idioma del asistente y del bot/);
  const click = async action => {
    const selected = reply.components.flatMap(row => row.toJSON().components).find(component => component.custom_id?.includes(':' + action + ':'));
    assert.ok(selected, action);
    await wizard.handle({ ...interaction, customId: selected.custom_id,
      isChatInputCommand: () => false, isButton: () => true,
      async deferUpdate() { this.deferred = true; },
    });
  };
  const submitName = async value => wizard.handle({
    ...interaction, isChatInputCommand: () => false, isButton: () => false, isModalSubmit: () => true, isFromMessage: () => true,
    customId: modal.custom_id,
    fields: { getTextInputValue(field) { assert.equal(field, 'guild-name'); return value; } },
    async deferUpdate() { this.deferred = true; },
    async followUp(payload) { notice = payload; },
  });
  await click('en');
  assert.match(reply.content, /name of your WoW Forever guild/);
  await click('guild-name');
  assert.equal(modal.title, 'Guild name');
  await submitName('   ');
  assert.match(notice.content, /Enter a guild name/);
  await submitName(' Tártaro ');
  assert.match(reply.content, /Location for `#rules`/);
  await click('base');
  assert.match(reply.content, /Location for `#registration`/);
  await click('base');
  assert.match(reply.content, /Location for `#records`/);
  await click('base');
  assert.match(reply.content, /existing channels/);
  await click('review');
  assert.match(reply.content, /Basic Access/);
  assert.match(reply.content, /Guild — \*\*Tártaro\*\*/);
  assert.equal(f.channels.size, 3);
  await click('confirm');
  assert.match(reply.content, /THGM Forever is active/);
  assert.equal(activated.resources.guildName, 'Tártaro');
  assert.equal(activated.resources.language, 'en');
  assert.equal((await installer.authorize(channel.id, member.id)).state.installLanguage, 'en');
  assert.equal(activated.options.publish, true);
  assert.equal(f.channels.size, 6);
  const first = await new Installer(f.guild, f.botId).load();
  assert.equal(first.guildName, 'Tártaro');

  interaction.id = '124';
  await wizard.handle(interaction);
  assert.match(reply.content, /existing channels/);
  await click('guild-name');
  assert.equal(modal.components[0].component.value, 'Tártaro');
  await submitName('Los Guardianes');
  await click('review');
  await click('confirm');
  assert.deepEqual(await new Installer(f.guild, f.botId).load(), { ...first, guildName: 'Los Guardianes' });
  assert.equal(f.channels.size, 6);
  assert.equal(f.roles.size, 5);

  const { state } = await installer.authorize(channel.id, member.id);
  delete state.guildName;
  await installer.save(f.channels.get(state.configChannelId), state);
  interaction.id = '125';
  await wizard.handle(interaction);
  assert.match(reply.content, /name of your WoW Forever guild/);
  await click('guild-name');
  await submitName('Tártaro');
  await click('review');
  await click('confirm');
  assert.deepEqual(await new Installer(f.guild, f.botId).load(), first);
});

test('Confirma el clic antes de consultar permisos y responde en privado al repetirlo', async () => {
  const authorized = { state: {} };
  const installer = { authorize: async () => authorized };
  const wizard = new SetupUI(installer, async () => {});
  const replies = [];
  let panel;
  const command = {
    id: '123', channelId: 'commands', commandName: 'thgm-configurar', user: { id: 'installer' },
    isChatInputCommand: () => true, async deferReply() { this.deferred = true; },
    async editReply(payload) { panel = payload; },
  };
  await wizard.handle(command);
  const button = {
    ...command, deferred: false, customId: 'thgm:setup:es:123:0', isChatInputCommand: () => false, isButton: () => true,
    async deferUpdate() { this.deferred = true; },
    async reply(message) { replies.push(message); },
  };
  let entered;
  const entering = new Promise(resolve => { entered = resolve; });
  let release;
  const completion = new Promise(resolve => { release = resolve; });
  installer.authorize = async () => {
    assert.ok(button.deferred);
    entered();
    await completion;
    return authorized;
  };
  const first = wizard.handle(button);
  await entering;
  const duplicate = { ...button, deferred: false };
  try {
    await wizard.handle(duplicate);
    assert.match(replies[0].content, /procesando el paso anterior/);
    assert.equal(replies[0].flags, MessageFlags.Ephemeral);
  } finally {
    release();
    await first;
  }
  await wizard.handle(duplicate);
  assert.match(replies[1].content, /Ese paso ya cambió/);
  assert.equal(replies[1].flags, MessageFlags.Ephemeral);
  assert.match(panel.content, /nombre de tu hermandad/);
});

test('La protección modifica solo el bit de visibilidad para roles existentes', () => {
  const f = fixture();
  const allow = Permissions.ViewChannel | Permissions.AttachFiles;
  const deny = Permissions.MentionEveryone;
  const channel = { permissionOverwrites: { cache: new Map([['existing', { id: 'existing', type: OverwriteType.Role, allow, deny }]]) } };
  const result = restrictedVisibility(channel, f.guild.id, new Map());
  assert.deepEqual(result.find(entry => entry.id === 'existing'), { id: 'existing', type: OverwriteType.Role, allow: Permissions.AttachFiles, deny });
});

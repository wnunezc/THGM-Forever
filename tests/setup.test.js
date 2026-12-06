import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ButtonStyle, ChannelType, Events, MessageFlags, MessageFlagsBitField, OverwriteType, PermissionsBitField, PermissionFlagsBits as Permissions } from 'discord.js';
import { attachBot } from '../src/bot.js';
import { BlizzardClient } from '../src/blizzard.js';
import { dashboardOverwrites } from '../src/dashboard.js';
import { saveDashboard } from '../src/dashboard-state.js';
import { DiscordSetup } from '../src/setup.js';
import { DiscordCombatRoles } from '../src/discord-combat-roles.js';
import { DiscordRepository } from '../src/discord-repository.js';
import { GuildRuntime } from '../src/guild-runtime.js';
import { SetupUI } from '../src/setup-ui.js';
import { Installer, installerPermissions, permissionSignature, restrictedVisibility } from '../src/installer.js';
import { loadHostConfig } from '../src/config.js';
import { GuildUninstall } from '../src/uninstall.js';

function fixture(index = 0n) {
  let nextId = 100000000000000100n + index * 1000n;
  const guildId = String(100000000000000001n + index * 1000n);
  const botId = '100000000000000002';
  const roles = new Map();
  const channels = new Map();
  const members = new Map();
  const commands = new Map();
  const me = {
    id: botId,
    permissions: new PermissionsBitField([Permissions.ManageRoles, Permissions.ManageNicknames, Permissions.ManageChannels, Permissions.ViewChannel]),
    roles: { highest: {} },
  };
  const fetch = map => async id => id ? map.get(id) ?? null : map;
  const messageRows = rows => rows.map(row => ({
    components: row.toJSON().components.map(component => ({ customId: component.custom_id })),
  }));
  const guild = {
    id: guildId, name: `Servidor ${index}`, available: true,
    commands: { async create(command) { commands.set(command.name, command); } },
    members: { me, fetchMe: async () => me, fetch: async ({ user }) => members.get(user) },
    roles: {
      fetch: fetch(roles),
      botRoleFor: () => null,
      everyone: { id: guildId, permissions: new PermissionsBitField(Permissions.ViewChannel) },
      async create(data) {
        const role = { id: String(nextId++), name: data.name, mentionable: data.mentionable ?? false,
          editable: true, permissions: new PermissionsBitField(data.permissions), comparePositionTo: () => -1,
          async edit({ name, mentionable }) { Object.assign(this, { name, mentionable }); return this; } };
        roles.set(role.id, role);
        return role;
      },
    },
    channels: {
      cache: channels,
      fetch: fetch(channels),
      async create(data) {
        const cache = new Map();
        const messages = [];
        const channel = {
          id: String(nextId++), name: data.name, topic: data.topic, type: data.type ?? ChannelType.GuildText, parentId: data.parent,
          isTextBased: () => true, isSendable: () => true,
          permissionsFor(subject) {
            const user = typeof subject === 'string' ? roles.get(subject) ?? members.get(subject) : subject;
            if (!user) return null;
            const everyone = guild.roles.everyone;
            let permissions = user.permissions.bitfield | everyone.permissions.bitfield;
            for (const id of new Set([everyone.id, user.id])) {
              const entry = cache.get(id);
              if (entry) permissions = (permissions & ~entry.deny.bitfield) | entry.allow.bitfield;
            }
            return new PermissionsBitField(permissions);
          },
          permissionOverwrites: {
            cache,
            async edit(id, permissions, { type }) {
              const entry = cache.get(id);
              const allow = new PermissionsBitField(entry?.allow);
              for (const permission of Object.keys(permissions)) allow.add(permission);
              cache.set(id, { id, type, allow, deny: new PermissionsBitField(entry?.deny) });
            },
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
            async edit(id, payload) {
              return messages.find(message => message.id === id).edit(payload);
            },
            async fetch(options) {
              if (typeof options === 'string') return messages.find(message => message.id === options);
              if (options.message) return messages.find(message => message.id === options.message);
              const { before, limit = 100 } = options;
              const page = messages.filter(message => !before || BigInt(message.id) < BigInt(before)).slice(-limit).reverse();
              return new Map(page.map(message => [message.id, message]));
            },
          },
          async send({ content = '', embeds = [], components = [], files = [] }) {
            const message = {
              id: String(nextId++), author: { id: botId }, content,
              flags: new MessageFlagsBitField(),
              embeds: embeds.map(embed => embed.toJSON()),
              components: messageRows(components),
              attachments: new Map(files.map(file => [file.name, file])),
              async edit(update) {
                if (update.content !== undefined) this.content = update.content;
                if (update.embeds) this.embeds = update.embeds.map(embed => embed.toJSON());
                if (update.components) this.components = messageRows(update.components);
                if (update.files) this.attachments = new Map(update.files.map(file => [file.name, file]));
              },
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
  function createMember(permissions = installerPermissions, id = String(nextId++)) {
    const cache = new Set();
    const member = {
      id, guild, user: { id, bot: false }, displayName: 'Jugador', manageable: true,
      permissions: new PermissionsBitField(permissions),
      roles: { cache, add: async id => cache.add(id), remove: async id => cache.delete(id) },
      async setNickname(nickname) { this.nickname = nickname; },
    };
    members.set(member.id, member);
    return member;
  }
  return { guild, me, roles, channels, commands, botId, createMember, setup: new DiscordSetup(guild, botId) };
}

test('Recupera la creación de roles de combate y conserva un rol ajeno del mismo nombre', async () => {
  const f = fixture();
  const existing = await f.guild.roles.create({ name: 'DPS', permissions: [Permissions.ManageChannels] });
  const channel = await f.guild.channels.create({ name: 'estado' });
  const create = f.guild.roles.create;
  f.guild.roles.create = async data => {
    await create(data);
    throw new Error('Respuesta perdida al crear el rol');
  };
  const errors = [];
  const first = new DiscordCombatRoles(f.guild, f.botId, async () => channel, (_action, error) => errors.push(error.message));
  assert.equal(await first.initialize(), false);
  assert.equal(f.roles.size, 2);
  assert.match(errors[0], /Respuesta perdida/);

  f.guild.roles.create = create;
  const recovered = new DiscordCombatRoles(f.guild, f.botId, async () => channel, (_action, error) => errors.push(error.message));
  assert.equal(await recovered.initialize(), true);
  assert.equal(f.roles.size, 4);
  assert.deepEqual(recovered.ids.map(id => f.roles.get(id).name), ['DPS · THGM', 'Tanque', 'Sanador']);
  const decorative = recovered.ids.map(id => f.roles.get(id));
  assert.ok(decorative.every(role => role.permissions.bitfield === 0n && role.mentionable));
  assert.equal(existing.mentionable, false);
  assert.ok(existing.permissions.has(Permissions.ManageChannels));

  const member = f.createMember();
  const tank = decorative[1];
  await f.guild.channels.create({ name: 'restringido', permissionOverwrites: [
    { id: tank.id, type: OverwriteType.Role, allow: [Permissions.ViewChannel] },
  ] });
  await recovered.reconcile(member, [{ combat_role: 'DPS', secondary_combat_role: 'Tanque' }]);
  assert.deepEqual([...member.roles.cache], [decorative[0].id]);
  assert.match(errors[1], /Tanque tiene permisos/);
});

test('El arranque aplica los roles a fichas existentes y los recalcula al editar personajes', async t => {
  const f = fixture();
  const member = f.createMember();
  const installer = new Installer(f.guild, f.botId);
  const { channel, state } = await installer.start(member.id);
  const placements = Object.fromEntries(['rulesChannel', 'registrationChannel', 'storageChannel'].map(key => [key, { parent: null }]));
  const plan = await installer.prepare(channel, state, member, {
    guildName: 'Hermandad existente', language: 'es', installLanguage: 'es', placements, selected: [],
  });
  const config = await installer.apply(channel, state, member, plan);
  const repo = new DiscordRepository(() => f.channels.get(config.storageChannel), f.botId, () => f.channels.get(config.databaseChannel));
  const character = { race: 'No-muerto', className: 'Paladín', professions: [], combatRole: 'DPS' };
  const primary = await repo.add(f.guild.id, member.id, 'Jugador', {
    ...character, name: 'Zorro Verde', key: 'zorro verde',
  });
  const alt = await repo.add(f.guild.id, member.id, 'Jugador', {
    ...character, name: 'Nube Azul', key: 'nube azul', combatRole: 'Tanque', secondaryCombatRole: 'Sanador',
  });
  repo.close();
  assert.equal(f.roles.size, 5);

  const { guildName, faction, catalog } = loadHostConfig({ DISCORD_TOKEN: 'fixture' });
  const activate = async () => {
    const runtime = new GuildRuntime(f.guild, f.botId, { guildName, faction, catalog }, null);
    t.after(async () => { if (!runtime.closed) await runtime.close(); });
    await runtime.initialize();
    await runtime.registration.service.flush();
    return runtime;
  };
  const runtime = await activate();
  const { service } = runtime.registration;
  const [dps, tank, healer] = service.combatRoles.ids;
  const has = id => member.roles.cache.has(id);
  assert.ok([dps, tank, healer].every(has));
  await member.roles.add(config.rulesRole);
  await service.register(member, await service.preview(member, {
    ...character, secondaryCombatRole: 'Sanador', characterId: primary, revision: 0,
  }, 'Zorro', 'Verde'));
  await service.register(member, await service.preview(member, {
    ...character, combatRole: 'Tanque', characterId: alt, revision: 0,
  }, 'Nube', 'Azul'));
  assert.ok(has(healer));
  await service.register(member, await service.preview(member, { ...character, characterId: primary, revision: 1 }, 'Zorro', 'Verde'));
  assert.equal(has(healer), false);
  assert.ok([dps, tank].every(has));
  await runtime.close();

  const restarted = await activate();
  assert.equal(f.roles.size, 8);
  assert.deepEqual(restarted.registration.service.combatRoles.ids, [dps, tank, healer]);
  assert.deepEqual([has(dps), has(tank), has(healer)], [true, true, false]);
});

test('El token basta para arrancar y los IDs manuales requieren identificar su servidor', () => {
  const env = { DISCORD_TOKEN: 'fixture', DISCORD_GUILD_ID: '100000000000000001' };
  assert.equal(loadHostConfig({ DISCORD_TOKEN: 'fixture' }).guildId, null);
  assert.equal(loadHostConfig(env).resources, null);
  assert.throws(() => loadHostConfig({ ...env, RULES_CHANNEL_ID: '100000000000000002' }), /REGISTRATION_CHANNEL_ID/);
  assert.throws(() => loadHostConfig({ ...env, DISCORD_GUILD_ID: '', RULES_CHANNEL_ID: '100000000000000002' }), /requieren DISCORD_GUILD_ID/);
});

test('Recupera los permisos de una instalación anterior archivada y conserva cambios posteriores', async t => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember([installerPermissions, Permissions.ManageGuild]);
  const installerRole = await f.guild.roles.create({ name: 'thgm-installer-user', permissions: [] });
  const access = await f.guild.roles.create({ name: 'Tartaro', permissions: [] });
  const former = await f.guild.roles.create({ name: 'Rol anterior', permissions: [] });
  await member.roles.add(installerRole.id);
  const commands = await f.guild.channels.create({ name: 'thgm-commands', permissionOverwrites: installer.botOnlyPermissions() });
  const original = [{ id: former.id, type: OverwriteType.Role, allow: [Permissions.ViewChannel, Permissions.SendMessages] }];
  const protectedChannels = [];
  const targets = {};
  for (const name of ['restaurar', 'cambiado', 'sin-historial', 'parcial']) {
    const channel = await f.guild.channels.create({ name, permissionOverwrites: original });
    protectedChannels.push(channel);
    if (name !== 'sin-historial') targets[channel.id] = permissionSignature(channel.permissionOverwrites.cache.values());
    await channel.permissionOverwrites.set([
      { id: f.guild.id, type: OverwriteType.Role, deny: [Permissions.ViewChannel] },
      { id: f.botId, type: OverwriteType.Member, allow: [Permissions.ViewChannel] },
      { id: member.id, type: OverwriteType.Member, allow: [Permissions.ViewChannel] },
      { id: access.id, type: OverwriteType.Role, allow: [Permissions.ViewChannel] },
      { id: former.id, type: OverwriteType.Role, allow: [Permissions.SendMessages] },
    ]);
  }
  const [restore, changed, missing, partial] = protectedChannels;
  restore.permissionOverwrites.cache.get(former.id).allow.add(Permissions.AddReactions);
  const independent = await f.guild.roles.create({ name: 'Rol agregado después', permissions: [] });
  await restore.permissionOverwrites.edit(independent.id, { SendMessages: true }, { type: OverwriteType.Role });
  partial.permissionOverwrites.cache.get(former.id).deny.add(Permissions.ViewChannel);
  const state = { installerId: member.id, installerRole: installerRole.id, installLanguage: 'es', language: 'es',
    guildName: 'Hermandad existente', roles: { accessRole: access.id }, channels: {},
    choices: Array.from({ length: 110 }, (_, index) => String(100000000000005000n + BigInt(index))) };
  await installer.save(commands, { ...state, ready: false, pendingPlan: { targets } });
  await installer.save(commands, { ...state, ready: true, pendingPlan: null, protected: protectedChannels.map(channel => channel.id) });
  await installer.load();
  assert.equal(await installer.read(commands), null);

  const admin = f.createMember([installerPermissions, Permissions.ManageGuild]);
  const suspend = t.mock.fn(async () => {});
  const service = new GuildUninstall(installer, suspend, () => {});
  await assert.rejects(service.preview(admin), /propietario o al instalador/);
  f.guild.ownerId = admin.id;
  admin.permissions.add(Permissions.Administrator);
  assert.deepEqual((await service.preview(admin)).actions.map(item => item.id), [restore.id, changed.id, partial.id]);
  const plan = await service.preview(member);
  assert.deepEqual(plan.actions.map(item => item.id), [restore.id, changed.id, partial.id]);
  assert.match(plan.lines.find(line => line.id === missing.id).text, /historial incompleto/);
  assert.match(plan.lines.find(line => line.id === partial.id).text, /requieren revisión manual/);
  const longReport = service.details('Informe', Array(60).fill(plan.lines[0]));
  assert.ok(longReport.files[0].attachment.toString().includes(`#restaurar (${restore.id})`));
  assert.equal(suspend.mock.callCount(), 0);

  const preserved = changed.permissionOverwrites.cache.get(former.id);
  preserved.allow.add(Permissions.AddReactions);
  const result = await service.restore(member, plan);
  assert.match(result.find(line => line.id === changed.id).text, /cambiaron después/);
  assert.ok(restore.permissionOverwrites.cache.get(former.id).allow.has([Permissions.ViewChannel, Permissions.SendMessages, Permissions.AddReactions]));
  assert.ok(restore.permissionOverwrites.cache.get(independent.id).allow.has(Permissions.SendMessages));
  assert.equal(restore.permissionOverwrites.cache.has(f.guild.id), false);
  assert.ok(changed.permissionOverwrites.cache.get(former.id).allow.has(Permissions.AddReactions));
  assert.ok(missing.permissionOverwrites.cache.get(f.guild.id).deny.has(Permissions.ViewChannel));
  assert.ok(partial.permissionOverwrites.cache.get(former.id).deny.has(Permissions.ViewChannel));
  assert.equal(partial.permissionOverwrites.cache.has(f.guild.id), false);
  assert.match(result.find(line => line.id === partial.id).text, /Quedan permisos para revisión manual/);
  assert.equal(suspend.mock.callCount(), 1);
  assert.equal(f.roles.get(access.id).name, 'Tartaro');
  assert.deepEqual(await new Installer(f.guild, f.botId).load(), { suspended: true, language: 'es' });
  assert.deepEqual((await service.preview(member)).actions.map(item => item.id), [changed.id]);
  const stored = await installer.authorize(commands.id, member.id);
  assert.deepEqual(stored.state.protected, [changed.id, missing.id, partial.id]);
});

test('Una reversión sin cambios verificables muestra el informe sin ofrecer suspender el bot', async t => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember([installerPermissions, Permissions.ManageGuild]);
  const { channel } = await installer.start(member.id);
  const suspend = t.mock.fn(async () => {});
  const service = new GuildUninstall(installer, suspend, () => {});
  const reply = t.mock.fn(async () => {});
  await service.handle({
    user: member.user, channelId: channel.id, isChatInputCommand: () => true,
    options: { getSubcommand: () => 'revertir' }, async deferReply() {}, editReply: reply,
  });
  const [payload] = reply.mock.calls[0].arguments;
  assert.match(payload.content, /No hay cambios verificables/);
  assert.equal(payload.components, undefined);
  assert.equal(service.plan, null);
  assert.equal(suspend.mock.callCount(), 0);
});

test('La retirada exige confirmación del mismo usuario y solo sale del servidor de origen', async t => {
  const f = fixture();
  const other = fixture(1n);
  const runtime = new GuildRuntime(f.guild, f.botId, {}, null);
  const otherRuntime = new GuildRuntime(other.guild, other.botId, {}, null);
  t.after(async () => { await runtime.close(); await otherRuntime.close(); });
  const member = f.createMember(Permissions.ManageGuild);
  const admin = f.createMember(Permissions.ManageGuild);
  const leave = t.mock.fn(async () => {});
  const otherLeave = t.mock.fn(async () => {});
  f.guild.leave = leave;
  other.guild.leave = otherLeave;
  const { id: channelId } = await f.guild.channels.create({ name: 'general' });
  let response;
  const interaction = {
    guildId: f.guild.id, channelId, user: member.user, commandName: 'thgm-desinstalar',
    isChatInputCommand: () => true, options: { getSubcommand: () => 'retirar' },
    async deferReply() { this.deferred = true; },
    async editReply(payload) { response = payload; },
  };
  await runtime.handleInteraction(interaction);
  const customId = response.components[0].toJSON().components[0].custom_id;
  const button = { ...interaction, customId, isChatInputCommand: () => false, isButton: () => true,
    async reply(payload) { response = payload; }, async deferUpdate() { this.deferred = true; } };
  await runtime.handleInteraction({ ...button, user: admin.user });
  assert.match(response.content, /vista previa nueva/);
  await otherRuntime.handleInteraction(button);
  assert.equal(leave.mock.callCount(), 0);
  await runtime.handleInteraction(button);
  await runtime.handleInteraction(button);
  assert.equal(leave.mock.callCount(), 1);
  assert.equal(otherLeave.mock.callCount(), 0);
  assert.equal(f.channels.size, 1);
});

test('La reversión combina protección y dashboard con un historial continuo y se recupera tras reiniciar', async t => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember([installerPermissions, Permissions.ManageGuild]);
  const { channel, state } = await installer.start(member.id);
  const metrics = await f.guild.channels.create({ name: 'metricas' });
  const defaultPermissions = permissionSignature(metrics.permissionOverwrites.cache.values());
  const placements = Object.fromEntries(['rulesChannel', 'registrationChannel', 'storageChannel'].map(key => [key, { parent: null }]));
  const choices = { language: 'es', installLanguage: 'es', guildName: 'Hermandad', placements, selected: [metrics.id] };
  const plan = await installer.prepare(channel, state, member, choices);
  const resources = await installer.apply(channel, state, member, plan);
  const readonly = dashboardOverwrites(metrics, f.guild.id, f.botId);
  await saveDashboard(f.channels.get(resources.configChannel), { channelId: metrics.id, permissionRestore: {
    before: permissionSignature(metrics.permissionOverwrites.cache.values()), after: permissionSignature(readonly),
  } });
  await metrics.permissionOverwrites.set(readonly);

  const defaults = loadHostConfig({ DISCORD_TOKEN: 'fixture' }).defaults;
  const runtime = new GuildRuntime(f.guild, f.botId, defaults, null);
  const restarted = new GuildRuntime(f.guild, f.botId, defaults, null);
  t.after(async () => { await runtime.close(); await restarted.close(); });
  await runtime.initialize();
  const preview = await runtime.uninstall.preview(member);
  assert.deepEqual(preview.actions.map(({ id, target }) => [id, target]), [[metrics.id, defaultPermissions]]);
  const set = metrics.permissionOverwrites.set.bind(metrics.permissionOverwrites);
  metrics.permissionOverwrites.set = async entries => { await set(entries); throw new Error('Respuesta perdida'); };
  assert.match((await runtime.uninstall.restore(member, preview))[0].text, /no confirmó/);
  assert.equal(runtime.registration, null);
  await runtime.close();

  await restarted.initialize();
  assert.equal(restarted.suspended, true);
  assert.equal(restarted.registration, undefined);
  const retry = await restarted.uninstall.preview(member);
  assert.equal(retry.actions.length, 0);
  assert.equal(retry.alreadyRestored.length, 1);
  assert.match((await restarted.uninstall.restore(member, retry))[0].text, /cambios de THGM revertidos/);
  assert.equal(permissionSignature(metrics.permissionOverwrites.cache.values()), defaultPermissions);
  assert.deepEqual((await installer.authorize(channel.id, member.id)).state.protected, []);
});

test('El diagnóstico privado comprueba permisos y paneles incluso tras un arranque incompleto', async t => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const guest = f.createMember(0n);
  const { channel, state } = await installer.start(member.id);
  const chat = await f.guild.channels.create({ name: 'chat' });
  const placements = Object.fromEntries(['rulesChannel', 'registrationChannel', 'storageChannel'].map(key => [key, { parent: null }]));
  const plan = await installer.prepare(channel, state, member, {
    guildName: 'Tártaro', language: 'es', installLanguage: 'es', placements, selected: [chat.id],
  });
  const resources = await installer.apply(channel, state, member, plan);
  const host = loadHostConfig({ DISCORD_TOKEN: 'fixture' });
  const runtime = new GuildRuntime(f.guild, f.botId, host.defaults);
  t.after(() => { if (!runtime.closed) return runtime.close(); });
  await runtime.initialize();

  async function diagnose(active, actor = member) {
    let answer;
    await active.handleInteraction({
      guildId: f.guild.id, user: actor.user, commandName: 'thgm-diagnostico', isChatInputCommand: () => true,
      async deferReply(payload) {
        assert.equal(payload.flags, MessageFlags.Ephemeral);
        this.deferred = true;
      },
      async editReply(payload) { answer = payload.content; },
    });
    return answer;
  }
  const messages = async () => Promise.all([...f.channels.values()].map(async item =>
    [...(await item.messages.fetch({})).values()].map(({ id, content, components }) => [id, content, components])));
  const before = await messages();
  const healthy = await diagnose(runtime);
  assert.match(healthy, /Todas las comprobaciones del bot pasaron/);
  assert.match(healthy, /✅ Canales protegidos · 1\/1/);
  assert.match(healthy, /✅ Panel de inscripción/);
  assert.match(await diagnose(runtime, guest), /Necesitas Gestionar canales y Gestionar roles/);
  assert.deepEqual(await messages(), before);

  chat.permissionOverwrites.cache.get(resources.accessRole).allow.remove(Permissions.SendMessages);
  const registrationChannel = f.channels.get(resources.registrationChannel);
  const panelId = runtime.registration.repo.panel(f.guild.id, 'registration');
  (await registrationChannel.messages.fetch(panelId)).components = [];
  const drift = await diagnose(runtime);
  assert.match(drift, /El rol de acceso necesita ver y escribir/);
  assert.match(drift, /Falta el panel vigente o sus botones/);

  const role = f.roles.get(resources.accessRole);
  role.name = 'Tartaro';
  role.comparePositionTo = () => 1;
  await runtime.close();
  const restarted = new GuildRuntime(f.guild, f.botId, host.defaults);
  t.after(() => restarted.close());
  await restarted.initialize();
  assert.equal(restarted.registration, undefined);
  const blocked = await diagnose(restarted);
  assert.match(blocked, /Rol no gestionable.*Tartaro.*Coloca THGM Forever BOT por encima/);
  assert.match(blocked, /❌ Registro de personajes/);
});

test('El dashboard requiere confirmación, conserva otros canales y recupera una sola tarjeta', async t => {
  const f = fixture();
  const member = f.createMember();
  f.me.permissions.add(Permissions.AttachFiles);
  const { guild, roles } = f;
  guild.roles.everyone.permissions.add([Permissions.SendMessages, Permissions.ReadMessageHistory]);
  const installer = new Installer(guild, f.botId);
  const { channel, state } = await installer.start(member.id);
  const botPermission = { id: f.botId, type: OverwriteType.Member, allow: [Permissions.EmbedLinks, Permissions.AttachFiles] };
  const metrics = await guild.channels.create({ name: 'metrica-guild', permissionOverwrites: [botPermission] });
  const chat = await guild.channels.create({ name: 'chat' });
  const placements = Object.fromEntries(['rulesChannel', 'registrationChannel', 'storageChannel'].map(key => [key, { parent: null }]));
  const plan = await installer.prepare(channel, state, member, {
    guildName: 'Tártaro', language: 'es', installLanguage: 'es', placements, selected: [metrics.id, chat.id],
  });
  const resources = await installer.apply(channel, state, member, plan);
  const auth = await installer.authorize(channel.id, member.id);
  const access = roles.get(resources.accessRole);
  const write = Permissions.SendMessages;
  let memberCount = 3;
  let rateLimited = false;
  let tokens = 0;
  const blizzard = new BlizzardClient({ clientId: 'fixture', clientSecret: 'fixture', async fetch(address, options) {
    const url = new URL(address);
    if (url.hostname === 'oauth.battle.net') {
      tokens++;
      assert.equal(options.body, 'grant_type=client_credentials');
      return Response.json({ access_token: 'example', expires_in: 3600 });
    }
    assert.equal(url.hostname, 'us.api.blizzard.com');
    assert.equal(options.headers.Authorization, 'Bearer example');
    if (url.pathname === '/data/wow/playable-class/index') {
      assert.equal(url.searchParams.get('namespace'), 'static-forever-us');
      return Response.json({ classes: [{ id: 1, name: 'Guerrero' }] });
    }
    assert.equal(url.searchParams.get('namespace'), 'profile-forever-us');
    if (url.pathname === '/data/wow/guild/t%C3%A1rtaro') return Response.json({ id: 10, name: 'Tártaro', slug: 'tártaro' });
    assert.equal(url.pathname, '/data/wow/guild/t%C3%A1rtaro/roster');
    if (rateLimited) return new Response(null, { status: 429 });
    const members = Array.from({ length: memberCount }, (_, index) => ({ character: {
      name: 'Nombre reservado', level: index === 0 ? 60 : 20, playable_class: { id: 1 },
    } }));
    return Response.json({ guild: { id: 10 }, members });
  } });
  const getMessages = async target => [...(await target.messages.fetch({})).values()];
  const defaults = loadHostConfig({ DISCORD_TOKEN: 'fixture' }).defaults;
  const fetchChannel = guild.channels.fetch;
  let hiddenMetrics = false;
  guild.channels.fetch = async (id, options) => {
    if (hiddenMetrics && id === metrics.id) throw Object.assign(new Error('Missing Access'), { code: 50001 });
    return fetchChannel(id, options);
  };
  let runtime;
  const start = async () => {
    const current = new GuildRuntime(guild, f.botId, defaults, null, blizzard);
    t.after(() => { if (!current.closed) return current.close(); });
    await current.initialize();
    return current;
  };
  runtime = await start();

  async function request({ customId, actor = member, channelId = channel.id } = {}) {
    let reply;
    await runtime.handleInteraction({
      guildId: guild.id, user: actor.user, commandName: 'thgm-dashboard', channelId, customId,
      isChatInputCommand: () => !customId,
      options: { getChannel: () => metrics, getString: name => name === 'region' ? 'us' : null },
      async deferReply(payload) { assert.equal(payload.flags, MessageFlags.Ephemeral); this.deferred = true; },
      async deferUpdate() { this.deferred = true; },
      async editReply(payload) { reply = payload; },
      async followUp(payload) { assert.equal(payload.flags, MessageFlags.Ephemeral); reply = payload; },
    });
    return reply;
  }

  assert.match((await request({ channelId: chat.id })).content, /thgm-commands/);
  assert.match((await request({ actor: f.createMember() })).content, /instalador autorizado/);
  hiddenMetrics = true;
  const blocked = await request();
  assert.ok(blocked.content.includes(`<#${metrics.id}>`));
  assert.match(blocked.content, /THGM Forever BOT.*Ver canal/);
  hiddenMetrics = false;
  f.me.permissions.remove(Permissions.AttachFiles);
  metrics.permissionOverwrites.cache.get(f.botId).allow.remove(Permissions.AttachFiles);
  assert.match((await request()).content, /THGM Forever BOT.*Adjuntar archivos/);
  assert.equal(tokens, 0);
  f.me.permissions.add(Permissions.AttachFiles);
  const first = await request();
  assert.match(first.content, /Tártaro.*3 personajes/);
  const [apply, cancel] = first.components[0].toJSON().components;
  assert.match((await request({ customId: apply.custom_id, actor: f.createMember() })).content, /vista previa nueva/);
  assert.match((await request({ customId: cancel.custom_id })).content, /cancelada/);
  assert.equal((await getMessages(metrics)).length, 0);
  assert.equal(metrics.permissionsFor(access).has(write), true);

  const stalePreview = await request();
  const [stale] = stalePreview.components[0].toJSON().components;
  metrics.permissionOverwrites.cache.get(access.id).allow.add(Permissions.AddReactions);
  assert.match((await request({ customId: stale.custom_id })).content, /permisos cambiaron/);
  assert.equal((await getMessages(metrics)).length, 0);
  assert.equal(metrics.permissionsFor(access).has(write), true);

  const preview = await request();
  const [confirm] = preview.components[0].toJSON().components;
  assert.match((await request({ customId: confirm.custom_id })).content, /Dashboard publicado/);
  assert.equal(metrics.permissionsFor(access).has(write), false);
  assert.equal(metrics.permissionsFor(access).has(Permissions.AddReactions), false);
  assert.equal(metrics.permissionsFor(access).has(Permissions.ViewChannel), true);
  assert.equal(metrics.permissionsFor(f.me).has(write), true);
  assert.equal(chat.permissionsFor(access).has(write), true);
  assert.deepEqual((await installer.existingChoices(channel, state)).map(({ id }) => id), [chat.id]);
  const [firstCard] = await getMessages(metrics);
  assert.match(firstCard.embeds[0].description, /\*\*3\*\* personajes/);
  const [file] = firstCard.attachments.values();
  assert.equal(Buffer.from(file.attachment).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.doesNotMatch(JSON.stringify(await getMessages(auth.configChannel)), /Nombre reservado|fixture|example/);

  firstCard.attachments.clear();
  await runtime.dashboard.refresh();
  assert.deepEqual((await getMessages(metrics)).map(card => card.id), [firstCard.id]);

  const updated = await request();
  const [repeat] = updated.components[0].toJSON().components;
  await request({ customId: repeat.custom_id });
  assert.deepEqual((await getMessages(metrics)).map(card => card.id), [firstCard.id]);
  rateLimited = true;
  await runtime.dashboard.refresh();
  assert.match(firstCard.embeds[0].description, /\*\*3\*\* personajes/);
  firstCard.attachments.clear();
  await saveDashboard(auth.configChannel, { ...runtime.dashboard.settings, messageId: null });
  await runtime.close();

  memberCount = 4;
  rateLimited = false;
  const writeConfig = auth.configChannel.send.bind(auth.configChannel);
  auth.configChannel.send = async payload => {
    if (payload.content.startsWith('THGM-DASHBOARD/1\n')) throw new Error('Guardado temporalmente indisponible');
    return writeConfig(payload);
  };
  runtime = await start();
  await runtime.dashboard.flight?.catch(() => {});
  assert.deepEqual((await getMessages(metrics)).map(card => card.id), [firstCard.id]);
  assert.match(firstCard.embeds[0].description, /\*\*4\*\* personajes/);
  assert.equal(runtime.dashboard.unrecordedCard?.messageId, firstCard.id);

  auth.configChannel.send = writeConfig;
  firstCard.attachments.clear();
  firstCard.embeds = [];
  await runtime.dashboard.refresh();
  assert.deepEqual((await getMessages(metrics)).map(card => card.id), [firstCard.id]);
  assert.match(firstCard.embeds[0].description, /\*\*4\*\* personajes/);
  assert.equal(runtime.dashboard.settings.messageId, firstCard.id);
  assert.equal(tokens, 1);
});

test('Una conexión atiende dos servidores, conserva sus fichas y los recupera al reiniciar', async t => {
  const first = fixture(0n);
  const second = fixture(1n);
  const empty = fixture(2n);
  const userId = '100000000000004000';
  const host = loadHostConfig({ DISCORD_TOKEN: 'fixture', DISCORD_GUILD_ID: first.guild.id });
  async function configure(target, guildName, language) {
    const installer = new Installer(target.guild, target.botId);
    const member = target.createMember(installerPermissions, userId);
    const { channel, state } = await installer.start(member.id);
    const placements = Object.fromEntries(['rulesChannel', 'registrationChannel', 'storageChannel'].map(key => [key, { parent: null }]));
    const plan = await installer.prepare(channel, state, member, { guildName, language, installLanguage: language, placements, selected: [] });
    return { ...target, member, resources: await installer.apply(channel, state, member, plan) };
  }
  const a = await configure(first, 'Primera Guild', 'es');
  const b = await configure(second, 'Second Guild', 'en');
  a.member.displayName = 'Jugador (zorro verde)';

  async function start(servers) {
    const client = Object.assign(new EventEmitter(), {
      user: { id: first.botId },
      guilds: { cache: new Map(servers.map(server => [server.guild.id, server.guild])) },
    });
    const stop = attachBot(client, host);
    t.after(stop);
    const dispatch = (event, ...args) => client.listeners(event)[0](...args);
    await dispatch(Events.ClientReady);
    return { client, dispatch, stop };
  }
  const app = await start([a]);
  for (const server of [b, empty]) {
    app.client.guilds.cache.set(server.guild.id, server.guild);
    await app.dispatch(Events.GuildCreate, server.guild);
  }
  assert.deepEqual([...empty.commands.keys()], ['thgm-start', 'thgm-configurar', 'thgm-diagnostico', 'thgm-dashboard', 'thgm-desinstalar']);
  assert.equal(empty.channels.size, 0);
  for (const server of [a, b]) {
    assert.deepEqual([...server.commands.keys()], ['thgm-start', 'thgm-configurar', 'thgm-diagnostico', 'thgm-dashboard', 'thgm-desinstalar', 'thgm-panel', 'thgm-sync']);
  }

  async function player(bot, server) {
    const { resources, channels, guild, member } = server;
    const getPanel = async id => (await channels.get(id).messages.fetch({ limit: 1 })).values().next().value;
    const rules = await getPanel(resources.rulesChannel);
    const registration = await getPanel(resources.registrationChannel);
    const form = { id: `form-${guild.id}`, flags: new MessageFlagsBitField(MessageFlags.Ephemeral) };
    let requests = 0;
    async function send(customId, changes = {}) {
      let answer;
      const capture = payload => { answer = payload; };
      await bot.dispatch(Events.InteractionCreate, {
        id: String(++requests), isChatInputCommand: () => false, guildId: guild.id, user: member.user,
        customId, channelId: resources.registrationChannel, message: form, isModalSubmit: () => false,
        async deferReply() { this.deferred = true; }, async deferUpdate() { this.deferred = true; },
        async reply(payload) { capture(payload); }, async update(payload) { capture(payload); },
        async showModal(modal) { capture(modal.toJSON()); },
        async editReply(payload) { capture(payload); return form; },
        ...changes,
      });
      return answer;
    }
    async function complete(firstName, lastName, originalName) {
      const modal = await send('thgm:continue');
      if (originalName) assert.deepEqual(modal.components.map(item => item.component.value), originalName);
      const preview = await send(modal.custom_id, { isModalSubmit: () => true, isFromMessage: () => true,
        fields: { getTextInputValue: input => input === 'first' ? firstName : lastName } });
      const [confirm] = preview.components[0].toJSON().components;
      return send(confirm.custom_id);
    }
    return {
      accept: (changes = {}) => send('thgm:accept', { channelId: resources.rulesChannel, message: rules, ...changes }),
      list: () => send('thgm:list', { message: registration }),
      async register(firstName, lastName, race = 'Orco', className = 'Brujo', combatRoles = ['DPS']) {
        await send('thgm:start', { message: registration });
        const wizard = await send('thgm:race', { values: [race] });
        const [classes] = wizard.components[1].toJSON().components;
        assert.ok(classes.options.some(option => option.value === className));
        const classView = await send('thgm:class', { values: [className] });
        const [roles] = classView.components[2].toJSON().components;
        assert.equal(roles.min_values, 1);
        assert.equal(roles.max_values, className === 'Brujo' ? 1 : 2);
        await send('thgm:role', { values: combatRoles });
        return complete(firstName, lastName);
      },
      async edit(firstName, lastName, originalName, combatRoles) {
        const list = await send('thgm:list', { message: registration });
        const [menu] = list.components[0].toJSON().components;
        assert.equal(menu.custom_id, 'thgm:edit');
        const edit = await send(menu.custom_id, { values: [menu.options[0].value] });
        const [roles] = edit.components[2].toJSON().components;
        assert.deepEqual(roles.options.filter(option => option.default).map(option => option.value), ['DPS']);
        await send('thgm:role', { values: combatRoles });
        return complete(firstName, lastName, originalName);
      },
    };
  }

  const [playerA, playerB] = await Promise.all([player(app, a), player(app, b)]);
  assert.match((await playerA.accept({ guildId: b.guild.id })).content, /Use the current panel/);
  assert.ok(!b.member.roles.cache.has(b.resources.rulesRole));
  const acceptedA = await playerA.accept();
  const acceptedB = await playerB.accept();
  assert.match(acceptedA.content, /Reglas aceptadas/);
  assert.match(acceptedB.content, /Rules accepted/);
  for (const [server, response, label] of [[a, acceptedA, 'Ir a inscripción'], [b, acceptedB, 'Go to registration']]) {
    const [link] = response.components[0].toJSON().components;
    assert.equal(link.style, ButtonStyle.Link);
    assert.equal(link.label, label);
    assert.equal(link.url, `https://discord.com/channels/${server.guild.id}/${server.resources.registrationChannel}`);
  }
  const [registerA, registerB] = await Promise.all([
    playerA.register('Zorro', 'Verde', 'No-muerto', 'Paladín'),
    playerB.register('Zorro', 'Verde', 'No-muerto', 'Paladín', ['Tanque', 'Sanador']),
  ]);
  assert.match(registerA.content, /Personaje registrado/);
  assert.equal(a.member.nickname, 'Jugador (Zorro Verde)');
  assert.match(registerB.content, /Character registered/);
  assert.match((await playerB.list()).embeds[0].toJSON().description, /Tank \/ Healer/);
  assert.match((await playerB.register('Nube', 'Azul')).content, /Character registered/);
  assert.ok(a.member.roles.cache.has(a.resources.accessRole));
  assert.ok(!a.member.roles.cache.has(b.resources.accessRole));
  assert.ok(b.member.roles.cache.has(b.resources.accessRole));

  app.client.guilds.cache.delete(a.guild.id);
  await app.dispatch(Events.GuildDelete, a.guild);
  assert.equal(await playerA.list(), undefined);
  assert.match((await playerB.list()).embeds[0].toJSON().description, /Nube Azul/);
  await app.stop();
  const restarted = await start([a, b]);
  for (const server of [a, b]) {
    const other = await player(restarted, server);
    assert.match((await other.list()).embeds[0].toJSON().description, /Zorro Verde/);
    const cards = [...(await server.channels.get(server.resources.storageChannel).messages.fetch({ limit: 100 })).values()];
    assert.deepEqual(cards.map(message => message.embeds[0]?.title).sort(),
      server === a ? ['Zorro Verde'] : ['Nube Azul', 'Zorro Verde']);
  }
  const restartedA = await player(restarted, a);
  assert.doesNotMatch((await restartedA.list()).embeds[0].toJSON().description, /Nube Azul/);
  const records = a.channels.get(a.resources.storageChannel);
  const oldCard = (await records.messages.fetch({ limit: 1 })).values().next().value;
  assert.match((await restartedA.edit('Zorro', 'Dorado', ['Zorro', 'Verde'], ['Sanador', 'DPS'])).content, /Personaje actualizado/);
  assert.equal(a.member.nickname, 'Jugador (Zorro Dorado)');
  await restarted.stop();

  a.member.nickname = 'Jugador (zorro verde) (Zorro Dorado)';
  const restored = await start([a]);
  const restoredPlayer = await player(restored, a);
  assert.match((await restoredPlayer.list()).embeds[0].toJSON().description, /Zorro Dorado.*No-muerto, Paladín, DPS \/ Sanador/);
  await restored.stop();
  assert.equal(a.member.nickname, 'Jugador (Zorro Dorado)');
  const cards = [...(await records.messages.fetch({ limit: 100 })).values()];
  assert.deepEqual(cards.map(message => [message.id, message.embeds[0].title]), [[oldCard.id, 'Zorro Dorado']]);
  assert.equal(cards[0].embeds[0].fields.find(field => field.name === 'Funciones').value, 'DPS / Sanador');

  const active = await start([a, b]);
  const previousProfile = { ...a.member };
  a.member.displayName = a.member.nickname = 'Alias personal';
  await active.dispatch(Events.GuildMemberUpdate, previousProfile, a.member);
  await active.stop();
  const restartedProfile = await start([a, b]);
  assert.match((await (await player(restartedProfile, a)).list()).embeds[0].toJSON().description, /Zorro Dorado/);
  await restartedProfile.stop();
  assert.equal(a.member.nickname, 'Alias personal');
  const updatedCards = [...(await records.messages.fetch({ limit: 100 })).values()];
  assert.deepEqual(updatedCards.map(message => message.id), [oldCard.id]);
  assert.equal(updatedCards[0].embeds[0].fields.find(field => field.name === 'Nombre base').value, 'Alias personal');
  const otherCards = [...(await b.channels.get(b.resources.storageChannel).messages.fetch({ limit: 100 })).values()];
  assert.ok(otherCards.every(message => message.embeds[0].fields.find(field => field.name === 'Base name').value === 'Jugador'));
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

test('Renueva el acceso de un canal protegido y permite participar en foros', async () => {
  const f = fixture();
  const installer = new Installer(f.guild, f.botId);
  const member = f.createMember();
  const { channel, state } = await installer.start(member.id);
  const formerRole = await f.guild.roles.create({ name: 'Tartaro', permissions: [] });
  const text = await f.guild.channels.create({ name: 'busco-grupo', permissionOverwrites: [
    { id: formerRole.id, type: OverwriteType.Role, allow: [Permissions.ViewChannel, Permissions.UseExternalEmojis] },
  ] });
  const forum = await f.guild.channels.create({ name: 'guias', type: ChannelType.GuildForum });
  const outside = await f.guild.channels.create({ name: 'fuera-del-plan' });
  const placements = Object.fromEntries(['rulesChannel', 'registrationChannel', 'storageChannel'].map(key => [key, { parent: null }]));
  const choices = { guildName: 'Tártaro', language: 'es', installLanguage: 'es', placements };
  const formerPlan = await installer.prepare(channel, state, member, { ...choices, selected: [text.id] });
  delete formerPlan.allowWriting;
  const { accessRole } = await installer.apply(channel, state, member, formerPlan);

  const overwrites = text.permissionOverwrites.cache;
  assert.ok(overwrites.get(accessRole).allow.has(Permissions.ViewChannel));
  assert.ok(!overwrites.get(accessRole).allow.has(Permissions.SendMessages));
  overwrites.get(accessRole).deny.add(Permissions.SendMessages);
  const plan = await installer.prepare(channel, state, member, { ...choices, selected: [text.id, forum.id] });
  assert.deepEqual(Object.keys(plan.targets), [text.id, forum.id]);
  await installer.apply(channel, state, member, plan);

  assert.ok(overwrites.get(f.guild.id).deny.has(Permissions.ViewChannel));
  assert.ok(overwrites.get(accessRole).allow.has([Permissions.ViewChannel, Permissions.SendMessages]));
  assert.ok(!overwrites.get(accessRole).deny.has(Permissions.SendMessages));
  assert.ok(!overwrites.get(accessRole).allow.has(Permissions.SendMessagesInThreads));
  assert.ok(overwrites.get(formerRole.id).allow.has(Permissions.UseExternalEmojis));
  assert.ok(!overwrites.get(formerRole.id).allow.has(Permissions.ViewChannel));
  assert.ok(forum.permissionOverwrites.cache.get(accessRole).allow.has([
    Permissions.ViewChannel, Permissions.SendMessages, Permissions.SendMessagesInThreads,
  ]));
  assert.equal(outside.permissionOverwrites.cache.size, 0);
});

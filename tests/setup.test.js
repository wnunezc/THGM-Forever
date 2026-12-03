import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, OverwriteType, PermissionsBitField, PermissionFlagsBits as Permissions } from 'discord.js';
import { DiscordSetup } from '../src/setup.js';
import { SetupUI, setupPermissions } from '../src/setup-ui.js';
import { loadHostConfig } from '../src/config.js';

function fixture() {
  let nextId = 100000000000000100n;
  const guildId = '100000000000000001';
  const botId = '100000000000000002';
  const roles = new Map();
  const channels = new Map();
  const me = {
    id: botId,
    permissions: new PermissionsBitField([Permissions.ManageRoles, Permissions.ManageNicknames, Permissions.ManageChannels]),
    roles: { highest: {} },
  };
  const fetch = map => async id => id ? map.get(id) ?? null : map;
  const guild = {
    id: guildId,
    members: { me, fetchMe: async () => me },
    roles: {
      fetch: fetch(roles),
      botRoleFor: () => null,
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
          id: String(nextId++), name: data.name, topic: data.topic, type: ChannelType.GuildText,
          isTextBased: () => true, isSendable: () => true,
          permissionsFor: user => cache.get(user.id)?.allow,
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
            async fetch({ before, limit }) {
              const page = messages.filter(message => !before || BigInt(message.id) < BigInt(before)).slice(-limit).reverse();
              return new Map(page.map(message => [message.id, message]));
            },
          },
          async send({ content }) {
            const message = { id: String(nextId++), author: { id: botId }, content };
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
  return { guild, me, roles, channels, botId, setup: new DiscordSetup(guild, botId) };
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

test('Solo el administrador que abrió el plan puede aplicarlo desde Discord', async () => {
  const resources = { rulesChannel: 'rules', registrationChannel: 'registration' };
  let applied = 0;
  let published = false;
  const wizard = new SetupUI({
    inspect: async () => ({ fingerprint: 'f', lines: ['plan'] }),
    apply: async fingerprint => {
      assert.equal(fingerprint, 'f');
      applied++;
      return resources;
    },
  }, async (_config, options) => { published = options.publish; });
  let response;
  let applyingMessage;
  const interaction = {
    id: 'preview', user: { id: 'admin' },
    memberPermissions: new PermissionsBitField(setupPermissions),
    isChatInputCommand: () => true,
    deferReply: async () => {},
    editReply: async payload => { response = payload; },
  };
  await wizard.handle(interaction);
  assert.equal(applied, 0);
  const confirm = {
    ...interaction,
    customId: response.components[0].toJSON().components[0].custom_id,
    isChatInputCommand: () => false, isButton: () => true,
    async update(payload) {
      this.replied = true;
      applyingMessage = payload;
    },
  };
  await assert.rejects(wizard.handle({ ...confirm, user: { id: 'otro-admin' } }), /plan nuevo/);
  await assert.rejects(wizard.handle({ ...confirm, memberPermissions: new PermissionsBitField() }), /Necesitas/);
  await wizard.handle(confirm);
  assert.match(applyingMessage.content, /Aplicando el plan/);
  assert.deepEqual(applyingMessage.components, []);
  assert.match(response.content, /THGM Forever está activo/);
  assert.equal(applied, 1);
  assert.equal(published, true);
  await assert.rejects(wizard.handle(confirm), /plan nuevo/);
});

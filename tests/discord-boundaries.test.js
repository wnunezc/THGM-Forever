import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ChannelType, ComponentType, MessageFlags, MessageFlagsBitField, OverwriteType,
  PermissionFlagsBits as Permissions, PermissionsBitField,
} from 'discord.js';
import { DiscordAdapter } from '../src/discord-adapter.js';
import { RegistrationUI } from '../src/ui.js';

test('El panel muestra las seis normas actualizadas, los addons opcionales y el botón de aceptación', () => {
  const registrationChannel = '100000000000000123';
  for (const [language, label, respect, addons, registration] of [
    ['es', 'Aceptar reglas', 'cualquier otro canal de comunicación', 'Los addons no son obligatorios', 'Realizá el registro de tu personaje'],
    ['en', 'Accept rules', 'any other communication channel', 'Addons are optional', 'Register your character'],
  ]) {
    const guildName = 'Los Guardianes';
    const ui = new RegistrationUI({ language, registrationChannel, guildName }, {}, {}, {});
    const panel = ui.panel('rules');
    const { description, title } = panel.embeds[0].toJSON();
    assert.equal(title, '📜 Los Guardianes — ' + (language === 'en' ? 'Rules' : 'Reglas'));
    assert.ok(description.includes('**Los Guardianes**'));
    assert.match(ui.panel('registration').embeds[0].toJSON().title, /Los Guardianes/);
    assert.deepEqual([...description.matchAll(/^(\d)\. \*\*/gm)].map(match => match[1]), ['1', '2', '3', '4', '5', '6']);
    assert.ok(description.includes(respect));
    assert.ok(description.includes(`5. **${addons}.**`));
    assert.ok(description.includes('[Tártaro](https://www.curseforge.com/wow/addons/tartaro)'));
    assert.ok(description.includes('[Overlord Forever](https://www.curseforge.com/wow/addons/overlord-forever)'));
    assert.ok(description.includes(`6. **${registration}**`));
    assert.ok(description.includes('`#📋│información-de-la-guild`'));
    assert.doesNotMatch(description, /`#addons`|Cambiá tu apodo al entrar|Update your nickname when you join/);
    assert.ok(description.includes(`<#${registrationChannel}>`));
    const [accept] = panel.components[0].toJSON().components;
    assert.equal(accept.custom_id, 'thgm:accept');
    assert.equal(accept.label, label);
  }
});

test('Actualiza el panel de normas publicado y omite la edición si ya está al día', async () => {
  let edits = 0;
  const original = {
    id: 'rules-panel',
    embeds: [{ title: '📜 Tártaro — Reglas', description: 'Los cuatro addons indicados en `#addons` son obligatorios.' }],
    async edit(panel) {
      edits++;
      this.embeds = panel.embeds.map(item => item.toJSON());
    },
  };
  const discord = {
    async channel(id) {
      assert.equal(id, 'rules-channel');
      return {
        messages: { async fetch(options) { assert.equal(options.message, original.id); return original; } },
        async send() { assert.fail('Debe editar el panel existente'); },
      };
    },
  };
  const repo = { panel: () => original.id, async savePanel() { assert.fail('El ID publicado debe conservarse'); } };
  const config = { guildId: 'guild', guildName: 'Tártaro', rulesChannel: 'rules-channel', registrationChannel: 'registration-channel' };
  const ui = new RegistrationUI(config, repo, {}, discord);
  assert.equal(await ui.publish('rules', { onlyIfChanged: true }), original.id);
  assert.match(original.embeds[0].description, /Los addons no son obligatorios/);
  await ui.publish('rules', { onlyIfChanged: true });
  assert.equal(edits, 1);
});

test('El historial técnico restringe la visibilidad y las fichas admiten el rol Reclutadores', async () => {
  const overwrites = new Map([
    ['guild', { id: 'guild', type: OverwriteType.Role, allow: new PermissionsBitField(), deny: new PermissionsBitField(Permissions.ViewChannel) }],
    ['bot-role', { id: 'bot-role', type: OverwriteType.Role, allow: new PermissionsBitField(Permissions.ViewChannel) }],
  ]);
  const channel = {
    type: ChannelType.GuildText,
    isTextBased: () => true,
    isSendable: () => true,
    permissionOverwrites: { cache: overwrites },
  };
  const guild = {
    id: 'guild',
    members: { me: { id: 'bot' } },
    roles: { botRoleFor: () => ({ id: 'bot-role' }) },
    channels: { fetch: async (_id, options) => {
      assert.equal(options.force, true);
      return channel;
    } },
  };
  const adapter = new DiscordAdapter(guild, { storageChannel: 'storage' });
  assert.equal(await adapter.storageChannel(), channel);
  const records = new DiscordAdapter(guild, {
    storageChannel: 'storage', commandsChannel: 'commands', recruitersAccessRole: 'recruiters',
  });
  records.validateRole = async id => assert.equal(id, 'recruiters');
  channel.permissionOverwrites.edit = async (id, permissions, options) => {
    assert.deepEqual(permissions, { ViewChannel: true, ReadMessageHistory: true });
    overwrites.set(id, { id, type: options.type,
      allow: new PermissionsBitField(Permissions.ViewChannel | Permissions.ReadMessageHistory) });
  };
  await records.enableRecruiterRecords();
  assert.equal(await records.storageChannel(), channel);
  assert.ok(overwrites.get('recruiters').allow.has(Permissions.ReadMessageHistory));
  await assert.rejects(adapter.storageChannel(), /solo debe conceder Ver canal al bot/);
  overwrites.set('member', { id: 'member', type: OverwriteType.Member, allow: new PermissionsBitField(Permissions.ViewChannel) });
  await assert.rejects(records.storageChannel(), /solo debe conceder Ver canal al bot y a Reclutadores/);
});

test('La asignación vuelve a verificar los permisos del rol', async () => {
  const role = { comparePositionTo: () => -1, permissions: new PermissionsBitField() };
  const guild = {
    id: 'guild',
    members: { me: { roles: { highest: 'bot-role' } } },
    roles: { fetch: async () => role },
  };
  const assigned = [];
  const member = { roles: { cache: new Set(), add: async id => assigned.push(id) } };
  const adapter = new DiscordAdapter(guild, { rulesRole: 'rules' });

  await adapter.grantRules(member);
  role.permissions.add(Permissions.ManageRoles);
  await assert.rejects(adapter.grantRules(member), /permisos elevados/);
  assert.deepEqual(assigned, ['rules']);
});

test('El registro se confirma desde la última vista previa de la sesión', async () => {
  const catalog = JSON.parse(readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
  const config = { guildId: 'guild', registrationChannel: 'registration', rulesRole: 'rules', guildName: 'Guild', faction: 'Horda', catalog };
  const member = { id: 'user', roles: { cache: new Set(['rules']) } };
  const names = [];
  const service = {
    preview: async (_member, draft, first, last) => ({ ...draft, name: first + ' ' + last, isMain: true, preview: 'Jugador' }),
    register: async (_user, preview) => { names.push(preview.name); return true; },
    flush: async () => {},
  };
  const ui = new RegistrationUI(config, { panel: () => 'panel' }, service, { member: async () => member });
  const form = { id: 'form', flags: new MessageFlagsBitField(MessageFlags.Ephemeral) };
  let modal;
  let edited;
  const interaction = (customId, overrides) => ({
    guildId: 'guild', channelId: 'registration', user: { id: 'user' }, message: form, customId,
    deferReply: async () => {}, deferUpdate: async () => {}, update: async () => {},
    editReply: async payload => { edited = payload; return form; },
    showModal: async payload => { modal = payload.toJSON(); },
    ...overrides,
  });

  const panel = { id: 'panel', flags: new MessageFlagsBitField() };
  await ui.handle(interaction('thgm:start', { message: panel }));
  await ui.handle(interaction('thgm:race', { values: ['Orco'] }));
  await ui.handle(interaction('thgm:class', { values: ['Brujo'] }));
  await ui.handle(interaction('thgm:role', { values: ['DPS'] }));
  const submit = async (action, id, first) => {
    await ui.handle(interaction(action, { id }));
    assert.ok(modal.components.every(component => component.type === ComponentType.Label));
    await ui.handle(interaction(modal.custom_id, {
      isModalSubmit: () => true, isFromMessage: () => true,
      fields: { getTextInputValue: field => field === 'first' ? first : 'Anm' },
    }));
    return edited.components[0].toJSON().components[0].custom_id;
  };
  const initial = await submit('thgm:continue', '1', 'Guld');
  const current = await submit('thgm:correct', '2', 'Otro');
  await assert.rejects(ui.handle(interaction(initial)), /última vista previa/);
  await ui.handle(interaction(current));
  assert.deepEqual(names, ['Otro Anm']);
});

test('El panel y el formulario usan un único idioma de servidor y conservan los valores del catálogo', () => {
  const catalog = JSON.parse(readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));
  const ui = new RegistrationUI({ language: 'en', faction: 'Horda', guildName: 'Guild', catalog }, {}, {}, {});
  const panel = ui.panel('registration').components[0].toJSON();
  assert.equal(panel.components[0].label, 'Register character');
  const race = ui.wizard({ race: null, professions: [] }).components[0].toJSON().components[0];
  assert.equal(race.placeholder, 'Race');
  assert.deepEqual({ label: race.options[0].label, value: race.options[0].value }, { label: 'Orc', value: 'Orco' });
  assert.equal(ui.modal('test').toJSON().title, 'Character name');
});

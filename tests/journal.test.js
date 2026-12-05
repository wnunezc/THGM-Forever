import test from 'node:test';
import assert from 'node:assert/strict';
import { DiscordRepository } from '../src/discord-repository.js';
import { DiscordAdapter } from '../src/discord-adapter.js';
const d={name:'Guld Anm',key:'guld anm',race:'Orco',className:'Brujo',combatRole:'DPS',professions:[]};
function channel(id) {
  const rows = [];
  return {
    id, rows,
    async send(payload) {
      const message = {
        id: String(rows.length + 1), author: { id: 'bot' },
        async edit({ content = '', embeds = [] }) {
          this.content = content;
          this.embeds = embeds.map(embed => embed.toJSON());
          return this;
        },
      };
      await message.edit(payload);
      rows.push(message);
      return message;
    },
    messages: {
      async edit(id, payload) {
        return rows.find(message => message.id === id).edit(payload);
      },
      async fetch({ before, limit }) {
        return new Map(rows.filter(message => !before || BigInt(message.id) < BigInt(before))
          .slice(-limit).reverse().map(message => [message.id, message]));
      },
    },
  };
}
test('Discord journal replay restores records, panels, outbox and principal',async()=>{const ch=channel();let r=new DiscordRepository(()=>ch,'bot');await r.accept('g','u','Base');await r.add('g','u','Base',d);await r.add('g','u','Base',{...d,name:'Otro Anm',key:'otro anm'});await r.setMain('g','u',2);await r.reported(1);await r.savePanel('g','rules','123');r.close();r=new DiscordRepository(()=>ch,'bot');await r.restore();assert.equal(r.list('g','u')[0].id,2);assert.equal(r.pendingReports('g').length,1);assert.equal(r.panel('g','rules'),'123');r.close();});
test('Concurrent duplicate is rejected before journal append',async()=>{const ch=channel();const r=new DiscordRepository(()=>ch,'bot');const res=await Promise.allSettled([r.add('g','a','A',d),r.add('g','b','B',d)]);assert.equal(res.filter(x=>x.status==='fulfilled').length,1);assert.equal(r.sequence,1);r.close();});
test('Missing journal event is detected',async()=>{const ch=channel();let r=new DiscordRepository(()=>ch,'bot');await r.accept('g','u','Base');await r.add('g','u','Base',d);r.close();ch.rows.shift();r=new DiscordRepository(()=>ch,'bot');await assert.rejects(r.restore(),/incompleto/);r.close();});
test('Storage write failure blocks further writes',async()=>{const ch=channel();ch.send=async()=>{throw Error('offline')};const r=new DiscordRepository(()=>ch,'bot');await assert.rejects(r.accept('g','u','Base'));await assert.rejects(r.add('g','u','Base',d),/incierto/);assert.equal(r.list('g','u').length,0);r.close();});

test('Una edición rechaza otros dueños y vistas viejas, y se recupera desde los eventos', async t => {
  const storage = channel();
  const initial = new DiscordRepository(() => storage, 'bot');
  t.after(() => initial.close());
  const id = await initial.add('g', 'u', 'Jugador', d);
  const other = { ...d, name: 'Otro Nombre', key: 'otro nombre' };
  await initial.add('g', 'other', 'Otro', other);
  const prior = initial.character('g', 'u', id);
  const sequence = initial.sequence;
  await assert.rejects(initial.editCharacter('g', 'other', id, d, 0), /no encontrado/);
  await assert.rejects(initial.editCharacter('g', 'u', id, other, 0), /ya está registrado/);
  assert.equal(initial.sequence, sequence);
  const changed = { ...d, name: 'Guld Nuevo', key: 'guld nuevo', professions: ['Sastrería'] };
  await initial.editCharacter('g', 'u', id, changed, 0);
  await assert.rejects(initial.editCharacter('g', 'u', id, d, 0), /personaje cambió/);
  await initial.reported(1, undefined, 0);
  assert.equal(initial.pendingReports('g').find(row => row.id === id).revision, 1);
  const restored = new DiscordRepository(() => storage, 'bot');
  t.after(() => restored.close());
  await restored.restore();
  const row = restored.character('g', 'u', id);
  assert.equal(row.name, changed.name);
  assert.equal(row.created_at, prior.created_at);
  assert.equal(row.is_main, prior.is_main);
  assert.equal(row.professions, '["Sastrería"]');
  assert.equal(restored.pendingReports('g').find(record => record.id === id).revision, 1);
});

test('El historial anterior conserva la función y admite añadir y quitar la segunda en la misma ficha', async t => {
  const storage = channel();
  const original = { ...d, race: 'No-muerto', className: 'Paladín' };
  await storage.send({ content: 'THGM-JOURNAL/1\n' + JSON.stringify({
    seq: 1, op: 'add', args: ['g', 'u', 'Jugador', original, '2026-12-03T21:44:25.000Z'],
  }) });

  const open = async () => {
    const repo = new DiscordRepository(() => storage, 'bot');
    t.after(() => repo.close());
    await repo.restore();
    return repo;
  };
  const first = await open();
  const previous = first.list('g', 'u')[0];
  assert.equal(previous.combat_role, 'DPS');
  assert.equal(previous.secondary_combat_role, null);
  await first.editCharacter('g', 'u', previous.id, { ...original, secondaryCombatRole: 'Sanador' }, 0);

  const dual = await open();
  assert.equal(dual.character('g', 'u', previous.id).secondary_combat_role, 'Sanador');
  await dual.editCharacter('g', 'u', previous.id, { ...original, combatRole: 'Sanador' }, 1);

  const restored = await open();
  const [updated] = restored.list('g', 'u');
  assert.equal(updated.id, previous.id);
  assert.equal(updated.created_at, previous.created_at);
  assert.equal(updated.combat_role, 'Sanador');
  assert.equal(updated.secondary_combat_role, null);
});

test('La validación previa del canal permite reintentar sin perder secuencia', async t => {
  const ch = channel();
  let available = false;
  const repo = new DiscordRepository(() => {
    if (!available) throw new Error('Canal no disponible');
    return ch;
  }, 'bot');
  t.after(() => repo.close());

  await assert.rejects(repo.accept('g', 'u', 'Base'), /Canal no disponible/);
  assert.equal(ch.rows.length, 0);
  available = true;
  await repo.accept('g', 'u', 'Base');
  assert.equal(repo.sequence, 1);
});

test('La pasarela escribe los registros técnicos en la base interna y los restaura', async t => {
  const storage = channel('records');
  const database = channel('database');
  const initial = new DiscordRepository(() => storage, 'bot', () => database);
  t.after(() => initial.close());
  await initial.accept('g', 'u', 'Jugador');
  await initial.add('g', 'u', 'Jugador', d);
  await initial.savePanel('g', 'rules', '123');
  assert.equal(storage.rows.length, 0);
  assert.deepEqual(database.rows.map(message => JSON.parse(message.content.split('\n')[1]).op), ['accept', 'add', 'panel']);

  const restored = new DiscordRepository(() => storage, 'bot', () => database);
  t.after(() => restored.close());
  await restored.restore();
  assert.equal(restored.list('g', 'u')[0].name, 'Guld Anm');
  assert.ok(restored.member('g', 'u').accepted_at);
  assert.equal(restored.panel('g', 'rules'), '123');
});

test('Traslada las operaciones y fichas del canal de comandos antes de editarlo', async t => {
  const storage = channel('records');
  const commands = channel('commands');
  const database = channel('database');
  const former = new DiscordRepository(() => storage, 'bot', () => commands);
  t.after(() => former.close());
  await former.accept('g', 'u', 'Jugador');
  await former.add('g', 'u', 'Jugador', d);
  await former.savePanel('g', 'rules', '123');
  await former.reported(1);
  await commands.send({ content: 'Mensaje de instalación' });
  const [first] = commands.rows;
  const edit = first.edit;
  first.edit = async () => { throw new Error('Respuesta perdida'); };
  const open = () => {
    const repo = new DiscordRepository(() => storage, 'bot', () => database, () => commands);
    t.after(() => repo.close());
    return repo;
  };
  const notice = 'Evento archivado en #thgm-database.';
  const unexpectedRecord = async () => assert.fail('No hay mensajes de fichas para convertir');
  await assert.rejects(open().restore(unexpectedRecord, notice), /Respuesta perdida/);
  assert.equal(database.rows.length, 4);

  first.edit = edit;
  const restored = open();
  await restored.restore(unexpectedRecord, notice);
  assert.equal(database.rows.length, 4);
  assert.deepEqual(commands.rows.map(message => message.content), [notice, notice, notice, notice, 'Mensaje de instalación']);
  assert.equal(restored.list('g', 'u')[0].name, d.name);
  assert.ok(restored.member('g', 'u').accepted_at);
  assert.equal(restored.panel('g', 'rules'), '123');
  assert.equal(restored.pendingReports('g').length, 0);
  await restored.add('g', 'u', 'Jugador', { ...d, name: 'Otro Anm', key: 'otro anm' });
  const restarted = open();
  await restarted.restore(unexpectedRecord, notice);
  assert.equal(restarted.list('g', 'u').length, 2);
  assert.equal(storage.rows.length, 0);
  assert.equal(commands.rows.at(-1).content, 'Mensaje de instalación');
});

test('Convierte los registros existentes y reanuda sin duplicar tras una interrupción', async t => {
  const storage = channel('records');
  const commands = channel('commands');
  const original = new DiscordRepository(() => storage, 'bot');
  t.after(() => original.close());
  await original.add('g', 'u', 'Jugador', d);
  const legacyMessage = storage.rows[0];
  const legacyContent = legacyMessage.content;
  const guild = { members: { me: { id: 'bot' } } };
  const config = { commandsChannel: commands.id, storageChannel: storage.id, language: 'en' };
  const adapter = new DiscordAdapter(guild, config);
  adapter.storageChannel = async () => storage;

  const failed = new DiscordRepository(() => storage, 'bot', () => commands);
  t.after(() => failed.close());
  await assert.rejects(failed.restore(async () => { throw new Error('offline'); }), /offline/);
  assert.equal(legacyMessage.content, legacyContent);
  assert.equal(commands.rows.length, 1);

  const restored = new DiscordRepository(() => storage, 'bot', () => commands);
  t.after(() => restored.close());
  await restored.restore((message, row) => adapter.replaceLegacyRecord(message, row));
  assert.equal(restored.list('g', 'u')[0].name, d.name);
  assert.equal(commands.rows.length, 1);
  assert.equal(legacyMessage.content, '');
  assert.equal(legacyMessage.embeds[0].title, d.name);
  const fields = legacyMessage.embeds[0].fields;
  assert.equal(fields.find(field => field.name === 'Race / class').value, 'Orc / Warlock');
  assert.equal(fields.find(field => field.name === 'Base name').value, 'Jugador');
  await adapter.report(restored.pendingReports('g')[0]);
  assert.equal(storage.rows.length, 1);

  await restored.add('g', 'u', 'Jugador', { ...d, name: 'Otro Anm', key: 'otro anm' });
  const [first, second] = restored.pendingReports('g');
  await adapter.report(second);
  await restored.reported(first.outbox_id);
  const restarted = new DiscordRepository(() => storage, 'bot', () => commands);
  t.after(() => restarted.close());
  await restarted.restore();
  assert.equal(restarted.list('g', 'u').length, 2);
  const freshAdapter = new DiscordAdapter(guild, config);
  freshAdapter.storageChannel = async () => storage;
  await freshAdapter.report(restarted.pendingReports('g')[0]);
  assert.equal(storage.rows.length, 2);
  assert.equal(storage.rows[1].embeds[0].title, 'Otro Anm');
});

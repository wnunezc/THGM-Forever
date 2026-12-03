import test from 'node:test';
import assert from 'node:assert/strict';
import { DiscordRepository } from '../src/discord-repository.js';
const d={name:'Guld Anm',key:'guld anm',race:'Orco',className:'Brujo',combatRole:'DPS',professions:[]};
function channel(){const rows=[];return {rows,send:async ({content})=>{const m={id:String(rows.length+1),author:{id:'bot'},content};rows.push(m);return m;},messages:{fetch:async({before,limit})=>new Map(rows.filter(m=>!before||BigInt(m.id)<BigInt(before)).slice(-limit).reverse().map(m=>[m.id,m]))}};}
test('Discord journal replay restores records, panels, outbox and principal',async()=>{const ch=channel();let r=new DiscordRepository(()=>ch,'bot');await r.accept('g','u','Base');await r.add('g','u','Base',d);await r.add('g','u','Base',{...d,name:'Otro Anm',key:'otro anm'});await r.setMain('g','u',2);await r.reported(1);await r.savePanel('g','rules','123');r.close();r=new DiscordRepository(()=>ch,'bot');await r.restore();assert.equal(r.list('g','u')[0].id,2);assert.equal(r.pendingReports('g').length,1);assert.equal(r.panel('g','rules'),'123');r.close();});
test('Concurrent duplicate is rejected before journal append',async()=>{const ch=channel();const r=new DiscordRepository(()=>ch,'bot');const res=await Promise.allSettled([r.add('g','a','A',d),r.add('g','b','B',d)]);assert.equal(res.filter(x=>x.status==='fulfilled').length,1);assert.equal(r.sequence,1);r.close();});
test('Missing journal event is detected',async()=>{const ch=channel();let r=new DiscordRepository(()=>ch,'bot');await r.accept('g','u','Base');await r.add('g','u','Base',d);r.close();ch.rows.shift();r=new DiscordRepository(()=>ch,'bot');await assert.rejects(r.restore(),/incompleto/);r.close();});
test('Storage write failure blocks further writes',async()=>{const ch=channel();ch.send=async()=>{throw Error('offline')};const r=new DiscordRepository(()=>ch,'bot');await assert.rejects(r.accept('g','u','Base'));await assert.rejects(r.add('g','u','Base',d),/incierto/);assert.equal(r.list('g','u').length,0);r.close();});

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

test('La pasarela separa las fichas del historial administrativo y restaura ambos', async t => {
  const storage = channel();
  const commands = channel();
  const initial = new DiscordRepository(() => storage, 'bot', () => commands);
  t.after(() => initial.close());
  await initial.accept('g', 'u', 'Jugador');
  await initial.add('g', 'u', 'Jugador', d);
  await initial.savePanel('g', 'rules', '123');
  assert.deepEqual(storage.rows.map(message => JSON.parse(message.content.split('\n')[1]).op), ['add']);
  assert.deepEqual(commands.rows.map(message => JSON.parse(message.content.split('\n')[1]).op), ['accept', 'panel']);

  const restored = new DiscordRepository(() => storage, 'bot', () => commands);
  t.after(() => restored.close());
  await restored.restore();
  assert.equal(restored.list('g', 'u')[0].name, 'Guld Anm');
  assert.ok(restored.member('g', 'u').accepted_at);
  assert.equal(restored.panel('g', 'rules'), '123');
});

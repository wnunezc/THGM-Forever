import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nickname,characterName,nameKey,validateSelection,accessState,SyncStatus} from '../src/domain.js';
import {DiscordAdapter} from '../src/discord-adapter.js';
import {Repository} from '../src/repository.js';
import {RegistrationService} from '../src/service.js';
import {loadConfig} from '../src/config.js';
const catalog=JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8'));
const config={guildId:'guild',rulesRole:'rules',registeredRole:'registered',accessRole:'access',catalog,faction:'Horda'};
const draft={race:'Orco',className:'Brujo',combatRole:'DPS',professions:['Alquimia']};
function fixture(t){const repo=new Repository(':memory:');t.after(()=>repo.close());const members=new Map();const reports=[];let fail=false;const user=(id,name='Walter')=>{const m={id,displayName:name,roles:{cache:new Set()},nickname:null};members.set(id,m);return m;};const discord={member:async id=>members.get(id),grantRules:async m=>m.roles.cache.add('rules'),setAccess:async(m,a,r)=>{if(r)m.roles.cache.add('registered');else m.roles.cache.delete('registered');if(a)m.roles.cache.add('access');else m.roles.cache.delete('access');},setNickname:async(m,v)=>{m.nickname=v;},report:async(row,status)=>{if(fail)throw new Error('offline');reports.push([row,status]);}};const service=new RegistrationService(config,repo,discord,{status:async()=> 'manual'});return {repo,user,service,reports,fail:v=>{fail=v;}};}
test('Nombre de dos partes y normalización',()=>{assert.equal(characterName(' Guld ','Anm'),'Guld Anm');assert.equal(nameKey('ÁnM'),'ánm');assert.throws(()=>characterName('Guld',''));assert.throws(()=>characterName('@everyone','Anm'));});
test('Apodo conserva nombre base y evita sufijos duplicados por contrato',()=>{assert.equal(nickname('Walter','Guld Anm'),'Walter (Guld Anm)');assert.ok(nickname('A'.repeat(32),'Guld Anm').length<=32);assert.throws(()=>nickname('A','x'.repeat(31)));assert.ok(!nickname('A😀😀😀','x'.repeat(23)).includes('\uFFFD'));});
test('El apodo quita solo las repeticiones finales del personaje registrado', () => {
  assert.equal(nickname('WOODY (dott night)', 'Dott Night'), 'WOODY (Dott Night)');
  assert.equal(nickname('W (Árbol) (a\u0301lamo   verde) (Álamo Verde)', 'Álamo Verde'), 'W (Árbol) (Álamo Verde)');
  assert.equal(nickname('WOODY (Raid)', 'Dott Night'), 'WOODY (Raid) (Dott Night)');
  assert.equal(nickname('(dott night)', 'Dott Night'), '(Dott Night)');
});
test('AND de permisos, cuatro combinaciones',()=>{for(const a of [false,true])for(const b of [false,true])assert.equal(accessState(a,b),a&&b);});
test('Catálogo dependiente y límite de profesiones',()=>{validateSelection(catalog,'Horda',draft);assert.throws(()=>validateSelection(catalog,'Horda',{...draft,className:'Paladín'}));assert.throws(()=>validateSelection(catalog,'Horda',{...draft,combatRole:'Tanque'}));assert.throws(()=>validateSelection(catalog,'Horda',{...draft,professions:['Alquimia','Alquimia']}));});

test('La doble especialización requiere dos funciones distintas y disponibles para la clase', () => {
  const paladin = { ...draft, race: 'No-muerto', className: 'Paladín' };
  validateSelection(catalog, 'Horda', { ...paladin, secondaryCombatRole: 'Sanador' });
  assert.throws(() => validateSelection(catalog, 'Horda', { ...paladin, secondaryCombatRole: 'DPS' }), /funciones distintas/);
  assert.throws(() => validateSelection(catalog, 'Horda', { ...draft, secondaryCombatRole: 'Tanque' }), /no válida para la clase/);
});
test('El catálogo incluye las combinaciones nuevas de Forever y distingue la facción del Cielonato', () => {
  const additions = [
    ['Horda', 'Orco', 'Mago'], ['Horda', 'Trol', 'Brujo'], ['Horda', 'No-muerto', 'Paladín'],
    ['Alianza', 'Humano', 'Cazador'], ['Alianza', 'Gnomo', 'Sacerdote'], ['Alianza', 'Enano', 'Chamán'],
  ];
  for (const [faction, race, className] of additions) {
    validateSelection(catalog, faction, { ...draft, race, className });
  }
  const shared = ['Guerrero', 'Cazador', 'Pícaro', 'Druida'];
  assert.deepEqual([...catalog.races.Horda.Cielonato].sort(), [...shared, 'Chamán'].sort());
  assert.deepEqual([...catalog.races.Alianza.Cielonato].sort(), [...shared, 'Mago'].sort());
  assert.throws(() => validateSelection(catalog, 'Horda', { ...draft, race: 'Cielonato', className: 'Mago' }), /no válida/);
  assert.throws(() => validateSelection(catalog, 'Alianza', { ...draft, race: 'Cielonato', className: 'Chamán' }), /no válida/);
});
test('Registro exige reglas; reglas solas no habilitan acceso',async t=>{const f=fixture(t);const m=f.user('u');const d=await f.service.preview(m,draft,'Guld','Anm');await assert.rejects(f.service.register(m,d));await f.service.accept(m);assert.ok(m.roles.cache.has('rules'));assert.ok(!m.roles.cache.has('access'));});
test('Confirmar registro, roles, apodo, reporte y no duplicación de envío normal',async t=>{const f=fixture(t);const m=f.user('u');await f.service.accept(m);const d=await f.service.preview(m,draft,'Guld','Anm');assert.equal(await f.service.register(m,d),SyncStatus.Complete);assert.equal(m.nickname,'Walter (Guld Anm)');assert.ok(m.roles.cache.has('registered')&&m.roles.cache.has('access'));await f.service.flush();await f.service.flush();assert.equal(f.reports.length,1);assert.equal(f.reports[0][0].name,'Guld Anm');});
test('El bloqueo de apodo por jerarquía conserva el acceso y sale de la cola', async t => {
  const f = fixture(t);
  const member = f.user('owner');
  const adapter = new DiscordAdapter({}, config);
  member.manageable = false;
  member.setNickname = async () => assert.fail('No debe llamar a Discord para un apodo bloqueado');
  let checks = 0;
  f.service.discord.setNickname = (target, value) => {
    checks++;
    return adapter.setNickname(target, value);
  };
  await f.service.accept(member);
  const preview = await f.service.preview(member, draft, 'Guld', 'Anm');
  assert.equal(await f.service.register(member, preview), SyncStatus.NicknameBlocked);
  assert.ok(member.roles.cache.has('registered') && member.roles.cache.has('access'));
  assert.equal(member.nickname, null);
  assert.equal(f.repo.pendingSync('guild').length, 0);
  await f.service.flush();
  await f.service.flush();
  assert.equal(checks, 1);
  assert.equal(f.reports.length, 1);
});

test('Un fallo temporal al actualizar el apodo conserva el reintento', async t => {
  const f = fixture(t);
  const member = f.user('player');
  const adapter = new DiscordAdapter({}, config);
  member.manageable = true;
  member.setNickname = async () => { throw new Error('Servicio temporalmente indisponible'); };
  f.service.discord.setNickname = (target, value) => adapter.setNickname(target, value);
  await f.service.accept(member);
  const preview = await f.service.preview(member, draft, 'Guld', 'Anm');
  assert.equal(await f.service.register(member, preview), SyncStatus.Pending);
  assert.equal(f.repo.pendingSync('guild').length, 1);
  member.setNickname = async value => { member.nickname = value; };
  await f.service.flush();
  assert.equal(member.nickname, 'Walter (Guld Anm)');
  assert.equal(f.repo.pendingSync('guild').length, 0);
});
test('Retirar reglas revoca acceso; reaceptar recupera acceso',async t=>{const f=fixture(t);const m=f.user('u');await f.service.accept(m);await f.service.register(m,await f.service.preview(m,draft,'Guld','Anm'));m.roles.cache.delete('rules');await f.service.reconcile(m.id);assert.ok(!m.roles.cache.has('access'));await f.service.accept(m);assert.ok(m.roles.cache.has('access'));});
test('Duplicados insensibles a mayúsculas y dueño independiente',async t=>{const f=fixture(t);const a=f.user('a'),b=f.user('b');await f.service.accept(a);await f.service.accept(b);const d=await f.service.preview(a,draft,'Guld','Anm');const d2=await f.service.preview(b,draft,'guld','anm');await f.service.register(a,d);await assert.rejects(f.service.register(b,d2),/registrado/);assert.equal(f.repo.list('guild','b').length,0);});
test('Alt no altera apodo hasta elegirlo principal; no se acumulan sufijos',async t=>{const f=fixture(t);const m=f.user('u');await f.service.accept(m);await f.service.register(m,await f.service.preview(m,draft,'Guld','Anm'));await f.service.register(m,await f.service.preview(m,draft,'Thrall','Doom'));assert.equal(m.nickname,'Walter (Guld Anm)');const alt=f.repo.list('guild','u')[1];await f.service.main(m.id,alt.id);assert.equal(m.nickname,'Walter (Thrall Doom)');assert.equal(f.repo.list('guild','u').filter(x=>x.is_main).length,1);await assert.rejects(f.service.main('otro',alt.id));});

test('Un apodo manual actualiza todas las fichas y se conserva al cambiar de personaje principal', async t => {
  const f = fixture(t);
  const member = f.user('u');
  await f.service.accept(member);
  await f.service.register(member, await f.service.preview(member, draft, 'Guld', 'Anm'));
  await f.service.register(member, await f.service.preview(member, draft, 'Thrall', 'Doom'));
  await f.service.flush();
  const automatic = member.nickname;
  assert.equal(await f.service.nicknameChanged(member.id, automatic), false);

  member.displayName = member.nickname = 'Nuevo (Guld Anm)';
  assert.equal(await f.service.nicknameChanged(member.id, automatic), false);
  assert.equal(await f.service.nicknameChanged(member.id, member.nickname), true);
  assert.equal(await f.service.nicknameChanged(member.id, member.nickname), false);
  const records = f.repo.pendingReports('guild');
  assert.equal(records.length, 2);
  assert.ok(records.every(row => row.base === 'Nuevo' && row.revision === 1));
  f.repo.reported(records[0].outbox_id, undefined, 0);
  assert.equal(f.repo.pendingReports('guild').length, 2);

  const secondary = f.repo.list('guild', member.id).find(row => !row.is_main);
  await f.service.main(member.id, secondary.id);
  assert.equal(member.nickname, 'Nuevo (Guld Anm)');
  assert.equal(f.repo.member('guild', member.id).base, 'Nuevo');
  await f.service.flush();
  assert.deepEqual(f.reports.slice(-2).map(([row]) => row.base), ['Nuevo', 'Nuevo']);

  member.nickname = null;
  member.displayName = 'Nombre global';
  assert.equal(await f.service.nicknameChanged(member.id, member.nickname), true);
  assert.equal(await f.service.reconcile(member.id), SyncStatus.NicknamePreserved);
  assert.equal(member.nickname, null);
  assert.equal(f.repo.member('guild', member.id).base, 'Nombre global');
});
test('Cola recupera notificación fallida',async t=>{const f=fixture(t);const m=f.user('u');await f.service.accept(m);await f.service.register(m,await f.service.preview(m,draft,'Guld','Anm'));f.fail(true);await f.service.flush();assert.equal(f.repo.pendingReports('guild').length,1);f.fail(false);await f.service.flush();assert.equal(f.repo.pendingReports('guild').length,0);});
test('La cola reintenta guardar un aviso enviado sin enviarlo de nuevo', async t => {
  const f = fixture(t);
  const member = f.user('u');
  await f.service.accept(member);
  await f.service.register(member, await f.service.preview(member, draft, 'Guld', 'Anm'));
  const reported = f.repo.reported.bind(f.repo);
  f.repo.reported = () => { throw new Error('Canal no disponible'); };
  await f.service.flush();
  await f.service.flush();
  assert.equal(f.reports.length, 1);
  assert.equal(f.repo.pendingReports('guild').length, 1);
  f.repo.reported = reported;
  await f.service.flush();
  assert.equal(f.reports.length, 1);
  assert.equal(f.repo.pendingReports('guild').length, 0);
});

test('Un cambio de personaje principal exige una nueva vista previa', async t => {
  const f = fixture(t);
  const member = f.user('u');
  await f.service.accept(member);
  const first = await f.service.preview(member, draft, 'Guld', 'Anm');
  const second = await f.service.preview(member, draft, 'Otro', 'Anm');
  await f.service.register(member, first);
  await assert.rejects(f.service.register(member, second), /actualizar la vista previa/);
  assert.equal(f.repo.list('guild', member.id).length, 1);
});
test('Configuración rechaza roles repetidos, tokens ausentes y @everyone',()=>{assert.throws(()=>loadConfig({}));const env={DISCORD_TOKEN:'test',DISCORD_GUILD_ID:'100000000000000001',RULES_CHANNEL_ID:'100000000000000002',REGISTRATION_CHANNEL_ID:'100000000000000003',RECRUITMENT_CHANNEL_ID:'100000000000000004',STORAGE_CHANNEL_ID:'100000000000000008',RULES_ROLE_ID:'100000000000000005',REGISTERED_ROLE_ID:'100000000000000006',ACCESS_ROLE_ID:'100000000000000007'};assert.equal(loadConfig(env).guildId,env.DISCORD_GUILD_ID);assert.throws(()=>loadConfig({...env,ACCESS_ROLE_ID:env.RULES_ROLE_ID}));assert.throws(()=>loadConfig({...env,ACCESS_ROLE_ID:env.DISCORD_GUILD_ID}));});

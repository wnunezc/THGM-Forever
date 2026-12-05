import { Repository } from './repository.js';
import { UserError } from './domain.js';
import { botMessages } from './discord-history.js';
const PREFIX='THGM-JOURNAL/1\n';
const COMMANDS_PREFIX = 'THGM-OPERATIONS/1\n';
const archivePrefix = storage => `THGM-JOURNAL/1 ${storage.id}\n`;
const characterData = ({ name, key, race, className, combatRole, secondaryCombatRole, professions }) =>
  ({ name, key, race, className, combatRole, professions, secondaryCombatRole: secondaryCombatRole ?? undefined });
/** Append-only Discord journal; SQLite is only a disposable in-memory projection.
 * Single writer. A failed write stops mutations until restart to avoid ambiguous commits.
 */
export class DiscordRepository extends Repository {
  constructor(getChannel, botId, getDatabaseChannel = null, getFormerChannel = null) {
    super();
    this.getChannel = getChannel;
    this.getDatabaseChannel = getDatabaseChannel;
    this.getFormerChannel = getFormerChannel;
    this.botId = botId;
    this.sequence = 0;
    this.operationsSequence = 0;
    this.tail = Promise.resolve();
    this.failed = false;
  }
  async restore(replaceLegacy, archivedNotice) {
    const storage = await this.getChannel();
    const [original] = await this.readStreams(storage, PREFIX);
    if (!this.getDatabaseChannel) {
      this.restoreStream(original, 'sequence');
      return;
    }

    const database = await this.getDatabaseChannel();
    const prefix = archivePrefix(storage);
    const [archived, operations] = await this.readStreams(database, prefix, COMMANDS_PREFIX);
    const former = this.getFormerChannel ? await this.getFormerChannel() : null;
    const [formerJournal, formerOperations] = await this.readStreams(former, prefix, COMMANDS_PREFIX);
    const journal = this.mergeStreams(archived, formerJournal, original);
    const mergedOperations = this.mergeStreams(operations, formerOperations);
    this.restoreStream(journal, 'sequence');
    this.restoreStream(mergedOperations, 'operationsSequence');

    await this.archiveEvents(database, prefix, journal, archived);
    await this.archiveEvents(database, COMMANDS_PREFIX, mergedOperations, operations);
    for (const { message } of [...formerJournal.values(), ...formerOperations.values()]) {
      await message.edit({ content: archivedNotice, allowedMentions: { parse: [] } });
    }
    for (const { event, message, characterId } of original.values()) {
      const row = event.op === 'add' ? this.character(event.args[0], event.args[1], characterId) : null;
      await replaceLegacy(message, row);
    }
  }
  mergeStreams(...streams) {
    const merged = new Map();
    for (const stream of streams) {
      for (const [sequence, entry] of stream) {
        const previous = merged.get(sequence);
        if (previous && previous.payload !== entry.payload) throw new Error('Las copias del registro Discord no coinciden.');
        merged.set(sequence, entry);
      }
    }
    return merged;
  }
  async archiveEvents(channel, prefix, merged, archived) {
    for (const [sequence, { payload, message }] of merged) {
      if (archived.has(sequence)) continue;
      await channel.send({ content: prefix + payload, nonce: message.id, enforceNonce: true, allowedMentions: { parse: [] } });
    }
  }
  async readStreams(channel, ...prefixes) {
    const streams = prefixes.map(() => new Map());
    if (!channel) return streams;
    for await (const message of botMessages(channel, this.botId, 'THGM-')) {
      const index = prefixes.findIndex(prefix => message.content.startsWith(prefix));
      if (index === -1) continue;
      const prefix = prefixes[index];
      const events = streams[index];
      const payload = message.content.slice(prefix.length);
      const event = JSON.parse(payload);
      if (events.has(event.seq)) throw new Error('Registro Discord incompleto o duplicado; revisar historial antes de iniciar.');
      events.set(event.seq, { payload, event, message });
    }
    return streams;
  }
  restoreStream(events, sequenceKey) {
    const ordered = [...events.values()].sort((a, b) => a.event.seq - b.event.seq);
    for (const entry of ordered) {
      const { event } = entry;
      if (event.seq !== this[sequenceKey] + 1) throw new Error('Registro Discord incompleto o duplicado; revisar historial antes de iniciar.');
      const result = this.apply(event);
      if (event.op === 'add') entry.characterId = result;
      this[sequenceKey] = event.seq;
    }
  }
  apply({ op, args }) {
    switch (op) {
      case 'accept': return super.accept(...args);
      case 'add': return super.add(...args);
      case 'edit': return super.editCharacter(...args);
      case 'profile': return super.setMemberProfile(...args);
      case 'main': return super.setMain(...args);
      case 'reported': return super.reported(...args);
      case 'panel': return super.savePanel(...args);
      default: throw new Error('Evento desconocido');
    }
  }
  commit(op, args, validate = () => {}) {
    const run = this.tail.then(async () => {
      if (this.failed) throw new Error('Almacenamiento Discord en estado incierto; reinicia el bot.');
      validate();
      const operational = this.getDatabaseChannel && (op === 'accept' || op === 'panel');
      const sequenceKey = operational ? 'operationsSequence' : 'sequence';
      const event = { seq: this[sequenceKey] + 1, op, args };
      let prefix = PREFIX;
      if (this.getDatabaseChannel) prefix = operational ? COMMANDS_PREFIX : archivePrefix(await this.getChannel());
      const content = prefix + JSON.stringify(event);
      if (content.length > 2000) throw new Error('Evento excede límite Discord');
      const channel = await (this.getDatabaseChannel ?? this.getChannel)();
      try {
        await channel.send({ content, allowedMentions: { parse: [] } });
        const result = this.apply(event);
        this[sequenceKey] = event.seq;
        return result;
      } catch (error) {
        this.failed = true;
        throw error;
      }
    });
    this.tail = run.catch(() => {});
    return run;
  }
  accept(g,u,base){return this.commit('accept',[g,u,base,new Date().toISOString()]);}
  add(g,u,base,d){return this.commit('add',[g,u,base,characterData(d),new Date().toISOString()],()=>{if(this.find(g,d.key))throw new UserError('El personaje ya está registrado en este servidor.');});}
  editCharacter(guild, user, id, draft, revision) {
    return this.commit('edit', [guild, user, id, characterData(draft), revision],
      () => this.validateEdit(guild, user, id, draft, revision));
  }
  setMemberProfile(guild, user, base, displayName) {
    return this.commit('profile', [guild, user, base, displayName]);
  }
  setMain(g,u,id){return this.commit('main',[g,u,id],()=>{if(!this.list(g,u).some(c=>c.id===id))throw new Error('Personaje no encontrado.');});}
  reported(id, at = new Date().toISOString(), revision = 0) { return this.commit('reported', [id, at, revision]); }
  savePanel(g,k,id){return this.commit('panel',[g,k,id]);}
}

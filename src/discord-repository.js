import { Repository } from './repository.js';
import { UserError } from './domain.js';
import { botMessages } from './discord-history.js';
const PREFIX='THGM-JOURNAL/1\n';
const COMMANDS_PREFIX = 'THGM-OPERATIONS/1\n';
const archivePrefix = storage => `THGM-JOURNAL/1 ${storage.id}\n`;
/** Append-only Discord journal; SQLite is only a disposable in-memory projection.
 * Single writer. A failed write stops mutations until restart to avoid ambiguous commits.
 */
export class DiscordRepository extends Repository {
  constructor(getChannel, botId, getCommandsChannel = null) {
    super();
    this.getChannel = getChannel;
    this.getCommandsChannel = getCommandsChannel;
    this.botId = botId;
    this.sequence = 0;
    this.commandsSequence = 0;
    this.tail = Promise.resolve();
    this.failed = false;
  }
  async restore(replaceLegacy) {
    const storage = await this.getChannel();
    const original = await this.readStream(storage, PREFIX);
    if (!this.getCommandsChannel) {
      this.restoreStream(original, 'sequence');
      return;
    }

    const commands = await this.getCommandsChannel();
    const prefix = archivePrefix(storage);
    const archive = await this.readStream(commands, prefix);
    const journal = new Map(archive);
    for (const [sequence, entry] of original) {
      const saved = archive.get(sequence);
      if (saved && saved.payload !== entry.payload) throw new Error('Las copias del registro Discord no coinciden.');
      journal.set(sequence, entry);
    }
    this.restoreStream(journal, 'sequence');
    this.restoreStream(await this.readStream(commands, COMMANDS_PREFIX), 'commandsSequence');

    for (const [sequence, { payload, message }] of original) {
      if (!archive.has(sequence)) {
        await commands.send({ content: prefix + payload, nonce: message.id, enforceNonce: true, allowedMentions: { parse: [] } });
      }
    }
    for (const { event, message } of original.values()) {
      const row = event.op === 'add' ? this.find(event.args[0], event.args[3].key) : null;
      await replaceLegacy(message, row);
    }
  }
  async readStream(channel, prefix) {
    const events = new Map();
    for await (const message of botMessages(channel, this.botId, prefix)) {
      const payload = message.content.slice(prefix.length);
      const event = JSON.parse(payload);
      if (events.has(event.seq)) throw new Error('Registro Discord incompleto o duplicado; revisar historial antes de iniciar.');
      events.set(event.seq, { payload, event, message });
    }
    return events;
  }
  restoreStream(events, sequenceKey) {
    const ordered = [...events.values()].sort((a, b) => a.event.seq - b.event.seq);
    for (const { event } of ordered) {
      if (event.seq !== this[sequenceKey] + 1) throw new Error('Registro Discord incompleto o duplicado; revisar historial antes de iniciar.');
      this.apply(event);
      this[sequenceKey] = event.seq;
    }
  }
  apply(e){const {op,args}=e;switch(op){case 'accept':return super.accept(...args);case 'add':return super.add(...args);case 'main':return super.setMain(...args);case 'reported':return super.reported(...args);case 'panel':return super.savePanel(...args);default:throw new Error('Evento desconocido');}}
  commit(op, args, validate = () => {}) {
    const run = this.tail.then(async () => {
      if (this.failed) throw new Error('Almacenamiento Discord en estado incierto; reinicia el bot.');
      validate();
      const operational = this.getCommandsChannel && (op === 'accept' || op === 'panel');
      const sequenceKey = operational ? 'commandsSequence' : 'sequence';
      const event = { seq: this[sequenceKey] + 1, op, args };
      let prefix = PREFIX;
      if (this.getCommandsChannel) prefix = operational ? COMMANDS_PREFIX : archivePrefix(await this.getChannel());
      const content = prefix + JSON.stringify(event);
      if (content.length > 2000) throw new Error('Evento excede límite Discord');
      const channel = await (this.getCommandsChannel ?? this.getChannel)();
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
  add(g,u,base,d){const record={name:d.name,key:d.key,race:d.race,className:d.className,combatRole:d.combatRole,professions:d.professions};return this.commit('add',[g,u,base,record,new Date().toISOString()],()=>{if(this.find(g,d.key))throw new UserError('El personaje ya está registrado en este servidor.');});}
  setMain(g,u,id){return this.commit('main',[g,u,id],()=>{if(!this.list(g,u).some(c=>c.id===id))throw new Error('Personaje no encontrado.');});}
  reported(id){return this.commit('reported',[id,new Date().toISOString()]);}
  savePanel(g,k,id){return this.commit('panel',[g,k,id]);}
}

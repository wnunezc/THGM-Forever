import { Repository } from './repository.js';
import { UserError } from './domain.js';
import { botMessages } from './discord-history.js';
const PREFIX='THGM-JOURNAL/1\n';
const COMMANDS_PREFIX = 'THGM-OPERATIONS/1\n';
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
  async restore() {
    await this.restoreStream(await this.getChannel(), PREFIX, 'sequence');
    if (this.getCommandsChannel) {
      await this.restoreStream(await this.getCommandsChannel(), COMMANDS_PREFIX, 'commandsSequence');
    }
  }
  async restoreStream(channel, prefix, sequenceKey) {
    const events = [];
    for await (const message of botMessages(channel, this.botId, prefix)) {
      events.push(JSON.parse(message.content.slice(prefix.length)));
    }
    events.sort((a, b) => a.seq - b.seq);
    for (const event of events) {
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
      const useCommands = this.getCommandsChannel && (op === 'accept' || op === 'panel');
      const sequenceKey = useCommands ? 'commandsSequence' : 'sequence';
      const event = { seq: this[sequenceKey] + 1, op, args };
      const content = (useCommands ? COMMANDS_PREFIX : PREFIX) + JSON.stringify(event);
      if (content.length > 2000) throw new Error('Evento excede límite Discord');
      const channel = useCommands ? await this.getCommandsChannel() : await this.getChannel();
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

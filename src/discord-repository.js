import { Repository } from './repository.js';
import { UserError } from './domain.js';
const PREFIX='THGM-JOURNAL/1\n';
/** Append-only Discord journal; SQLite is only a disposable in-memory projection.
 * Single writer. A failed write stops mutations until restart to avoid ambiguous commits.
 */
export class DiscordRepository extends Repository {
  constructor(getChannel,botId){super();this.getChannel=getChannel;this.botId=botId;this.sequence=0;this.tail=Promise.resolve();this.failed=false;}
  async restore(){const channel=await this.getChannel();const events=[];let before;for(;;){const page=await channel.messages.fetch({limit:100,...(before?{before}:{})});if(!page.size)break;for(const m of page.values())if(m.author.id===this.botId&&m.content.startsWith(PREFIX))events.push(JSON.parse(m.content.slice(PREFIX.length)));before=[...page.keys()].reduce((a,b)=>BigInt(a)<BigInt(b)?a:b);if(page.size<100)break;}events.sort((a,b)=>a.seq-b.seq);for(const e of events){if(e.seq!==this.sequence+1)throw new Error('Registro Discord incompleto o duplicado; revisar historial antes de iniciar.');this.apply(e);this.sequence=e.seq;}}
  apply(e){const {op,args}=e;switch(op){case 'accept':return super.accept(...args);case 'add':return super.add(...args);case 'main':return super.setMain(...args);case 'reported':return super.reported(...args);case 'panel':return super.savePanel(...args);default:throw new Error('Evento desconocido');}}
  commit(op, args, validate = () => {}) {
    const run = this.tail.then(async () => {
      if (this.failed) throw new Error('Almacenamiento Discord en estado incierto; reinicia el bot.');
      validate();
      const event = { seq: this.sequence + 1, op, args };
      const content = PREFIX + JSON.stringify(event);
      if (content.length > 2000) throw new Error('Evento excede límite Discord');
      const channel = await this.getChannel();
      try {
        await channel.send({ content, allowedMentions: { parse: [] } });
        const result = this.apply(event);
        this.sequence = event.seq;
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

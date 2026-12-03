import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, escapeMarkdown } from 'discord.js';
import { UserError } from './domain.js';
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const button=(id,label,style=ButtonStyle.Primary,disabled=false)=>new ButtonBuilder().setCustomId(`thgm:${id}`).setLabel(label).setStyle(style).setDisabled(disabled);
const select=(id,label,values,current=[],optional=false)=>row(new StringSelectMenuBuilder().setCustomId(`thgm:${id}`).setPlaceholder(label).setMinValues(optional?0:1).setMaxValues(optional?Math.min(2,values.length):1).addOptions(values.map(value=>({label:value,value,default:current.includes(value)}))));
const embed=(title,description)=>new EmbedBuilder().setColor(0xB43C35).setTitle(title).setDescription(description);
const ephemeral=MessageFlags.Ephemeral;
export class RegistrationUI {
  constructor(config,repo,service,discord){Object.assign(this,{config,repo,service,discord});this.drafts=new Map();this.publication=Promise.resolve();}
  panel(kind){return kind==='rules'?{embeds:[embed('📜 THGM Forever — Reglas','Lee las normas publicadas por los administradores en este canal. Al pulsar el botón confirmas que las has leído y aceptado.')],components:[row(button('accept','Aceptar reglas',ButtonStyle.Success))]}:{embeds:[embed('⚔️ THGM Forever — Gestión de personajes',`Bienvenido a **${escapeMarkdown(this.config.guildName)}**. Registra tus personajes, consulta tus registros y selecciona tu personaje principal.`)],components:[row(button('start','Registrar personaje',ButtonStyle.Success),button('list','Ver mis personajes'))]};}

  publish(kind) {
    const next = this.publication.then(() => this.publishPanel(kind));
    this.publication = next.catch(() => {});
    return next;
  }

  async publishPanel(kind) {
    const channel = await this.discord.channel(kind === 'rules' ? this.config.rulesChannel : this.config.registrationChannel);
    const messageId = this.repo.panel(this.config.guildId, kind);
    let message;
    if (messageId) {
      try {
        message = await channel.messages.fetch({ message: messageId, force: true });
      } catch (error) {
        if (error.code !== 10008) throw error;
      }
    }
    const panel = this.panel(kind);
    if (message) {
      await message.edit(panel);
    } else {
      message = await channel.send(panel);
      await this.repo.savePanel(this.config.guildId, kind, message.id);
    }
    return message.id;
  }
  key(i){return `${i.guildId}:${i.user.id}`;}
  getDraft(interaction) {
    const draft = this.drafts.get(this.key(interaction));
    if (!draft || draft.expires < Date.now()) throw new UserError('La sesión expiró. Pulsa Registrar personaje nuevamente.');
    if (!draft.messageId || interaction.message?.id !== draft.messageId) {
      throw new UserError('Este formulario ya no está activo. Utiliza el último registro iniciado.');
    }
    if (draft.busy) throw new UserError('El registro se está procesando. Espera un momento.');
    return draft;
  }

  sweep(){for(const [k,d] of this.drafts)if(!d.busy&&d.expires<Date.now())this.drafts.delete(k);}
  wizard(d){const c=this.config.catalog;const components=[select('race','Raza',Object.keys(c.races[this.config.faction]),d.race?[d.race]:[])];if(d.race)components.push(select('class','Clase',c.races[this.config.faction][d.race],d.className?[d.className]:[]));if(d.className)components.push(select('role','Función de combate',c.roles[d.className],d.combatRole?[d.combatRole]:[]));if(d.combatRole&&c.professions.length)components.push(select('prof','Profesiones (opcional, hasta 2)',c.professions,d.professions,true));components.push(row(button('continue','Continuar',ButtonStyle.Primary,!d.combatRole),button('cancel','Cancelar',ButtonStyle.Secondary)));return {embeds:[embed('➕ Registrar personaje',`**${this.config.guildName} · ${this.config.faction}**\nRaza: ${d.race||'—'}\nClase: ${d.className||'—'}\nFunción: ${d.combatRole||'—'}\nProfesiones: ${d.professions.join(', ')||'Ninguna'}\n\n${d.combatRole?'Pulsa Continuar para escribir el nombre.':'Completa las opciones en orden.'}`)],components};}
  modal(id) {
    const labels = [['first', 'Nombre del personaje'], ['last', 'Apellido (segundo nombre)']];
    return new ModalBuilder().setCustomId(`thgm:names:${id}`).setTitle('Nombre del personaje')
      .addLabelComponents(labels.map(([field, label]) =>
        new LabelBuilder().setLabel(label).setTextInputComponent(
          new TextInputBuilder().setCustomId(field).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(24),
        ),
      ));
  }

  confirmation(d, id){return {embeds:[embed('Confirma el registro',`**Personaje:** ${d.name}\n**Raza:** ${d.race}\n**Clase:** ${d.className}\n**Función:** ${d.combatRole}\n**Profesiones:** ${d.professions.join(', ')||'Ninguna'}\n**Estado:** ${d.isMain?'Principal':'Secundario'}\n**Apodo:** ${d.isMain?escapeMarkdown(d.preview):'Sin cambio (puedes elegirlo como principal)'}\n\nAl confirmar autorizas el cambio de apodo si corresponde. El registro no acredita titularidad ni pertenencia a la Guild.`)],components:[row(button(`confirm:${id}`,'Confirmar',ButtonStyle.Success),button('correct','Corregir',ButtonStyle.Secondary),button('cancel','Cancelar',ButtonStyle.Danger))]};}
  list(i,page=0){const list=this.repo.list(this.config.guildId,i.user.id);const pages=Math.max(1,Math.ceil(list.length/10));page=Math.max(0,Math.min(page,pages-1));const items=list.slice(page*10,page*10+10);const components=[];if(items.length)components.push(row(new StringSelectMenuBuilder().setCustomId('thgm:main').setPlaceholder('Seleccionar personaje principal').addOptions(items.map(c=>({label:c.name,value:String(c.id),description:c.is_main?'Principal':`${c.class_name} · ${c.combat_role}`})))));components.push(row(button(`page:${page-1}`,'Anterior',ButtonStyle.Secondary,page===0),button(`page:${page+1}`,'Siguiente',ButtonStyle.Secondary,page+1>=pages),button('start','Registrar otro',ButtonStyle.Success)));return {embeds:[embed('👤 Mis personajes',items.length?items.map(c=>`${c.is_main?'⭐':'•'} **${c.name}** — ${c.race}, ${c.class_name}, ${c.combat_role}\nProfesiones: ${JSON.parse(c.professions).join(', ')||'Ninguna'}`).join('\n\n')+`\n\nPágina ${page+1}/${pages}`:'Aún no tienes personajes registrados.')],components};}
  validateSource(interaction, action) {
    const { guildId, rulesChannel, registrationChannel } = this.config;
    const message = interaction.message;
    const privateReply = message?.flags.has(ephemeral);
    const expectedChannel = action === 'accept' ? rulesChannel : registrationChannel;
    const panelKind = action === 'accept' ? 'rules' : 'registration';
    const panelId = this.repo.panel(guildId, panelKind);
    const fromPanel = panelId && message?.id === panelId && ['accept', 'list', 'start'].includes(action);
    const fromPrivateReply = privateReply && action !== 'accept' && action !== 'list';

    if (interaction.guildId !== guildId || interaction.channelId !== expectedChannel || (!fromPanel && !fromPrivateReply)) {
      throw new UserError('Usa el panel vigente en el canal correspondiente.');
    }
  }

  async handle(interaction) {
    const [action, id] = interaction.customId.slice(5).split(':');
    this.validateSource(interaction, action);
    const key = this.key(interaction);
    const user = interaction.user.id;
    if (action === 'accept' || action === 'start') {
      await interaction.deferReply({ flags: ephemeral });
      const member = await this.discord.member(user);
      if (!member) throw new UserError('No se encontró tu cuenta en este servidor.');
      if (action === 'accept') {
        await this.service.accept(member);
        return interaction.editReply('✅ Reglas aceptadas. Ya puedes registrar tu personaje en el canal de inscripción.');
      }
      if (!member.roles.cache.has(this.config.rulesRole)) throw new UserError('Primero debes aceptar las reglas.');
      if (this.drafts.get(key)?.busy) throw new UserError('El registro se está procesando. Espera un momento.');
      const draft = { race: null, className: null, combatRole: null, professions: [], expires: Date.now() + 15 * 60000 };
      this.drafts.set(key, draft);
      const message = await interaction.editReply(this.wizard(draft));
      draft.messageId = message.id;
      return;
    }
    if (action === 'list') return interaction.reply({ ...this.list(interaction), flags: ephemeral });
    if (action === 'page') {
      const page = Number(id);
      if (!Number.isSafeInteger(page) || page < 0) throw new UserError('Página inválida.');
      return interaction.update(this.list(interaction, page));
    }
    if (action === 'main') {
      const character = Number(interaction.values[0]);
      if (!Number.isSafeInteger(character) || character <= 0) throw new UserError('Personaje no encontrado.');
      await interaction.deferUpdate();
      const ok = await this.service.main(user, character);
      await interaction.editReply(this.list(interaction));
      return interaction.followUp({ content: ok ? '✅ Personaje principal actualizado.' : 'Personaje principal guardado; sincronización pendiente.', flags: ephemeral });
    }

    const draft = this.getDraft(interaction);
    if (action === 'cancel') {
      this.drafts.delete(key);
      return interaction.update({ content: 'Registro cancelado.', embeds: [], components: [] });
    }
    if (['race', 'class', 'role', 'prof'].includes(action)) {
      this.updateSelection(draft, action, interaction.values);
      return interaction.update(this.wizard(draft));
    }
    if (action === 'continue' || action === 'correct') {
      if (!draft.combatRole) throw new UserError('Completa el formulario.');
      draft.modalId = interaction.id;
      return interaction.showModal(this.modal(draft.modalId));
    }
    if (action === 'names') {
      if (!id || id !== draft.modalId || !interaction.isModalSubmit() || !interaction.isFromMessage()) {
        throw new UserError('Abre de nuevo el formulario de nombre.');
      }
      delete draft.modalId;
      draft.busy = true;
      try {
        await interaction.deferUpdate();
        const member = await this.discord.member(user);
        if (!member) throw new UserError('No se encontró tu cuenta en este servidor.');
        const first = interaction.fields.getTextInputValue('first');
        const last = interaction.fields.getTextInputValue('last');
        const preview = await this.service.preview(member, draft, first, last);
        await interaction.editReply(this.confirmation(preview, id));
        draft.confirmation = { id, preview };
      } finally {
        draft.busy = false;
      }
      return;
    }
    if (action === 'confirm') {
      const confirmation = draft.confirmation;
      if (!confirmation || id !== confirmation.id) throw new UserError('Confirma desde la última vista previa.');
      draft.busy = true;
      try {
        await interaction.deferUpdate();
        const ok = await this.service.register(interaction.user, confirmation.preview);
        this.drafts.delete(key);
        void this.service.flush().catch(error => console.error('Cola:', error.message));
        return await interaction.editReply({
          content: ok ? '✅ Personaje registrado. Acceso básico habilitado y aviso en cola para reclutadores.'
            : '✅ Personaje guardado. La sincronización de roles o apodo está pendiente; contacta a un administrador si persiste.',
          embeds: [], components: [],
        });
      } finally {
        draft.busy = false;
      }
    }
    throw new UserError('Interacción desconocida.');
  }

  updateSelection(draft, action, values) {
    const catalog = this.config.catalog;
    const races = catalog.races[this.config.faction];
    const [value] = values;
    if (action === 'race') {
      if (!Object.hasOwn(races, value)) throw new UserError('Raza inválida.');
      Object.assign(draft, { race: value, className: null, combatRole: null, professions: [] });
    } else if (action === 'class') {
      if (!races[draft.race]?.includes(value)) throw new UserError('Clase inválida.');
      Object.assign(draft, { className: value, combatRole: null, professions: [] });
    } else if (action === 'role') {
      if (!catalog.roles[draft.className]?.includes(value)) throw new UserError('Función inválida.');
      draft.combatRole = value;
    } else {
      if (values.length > 2 || new Set(values).size !== values.length || values.some(item => !catalog.professions.includes(item))) {
        throw new UserError('Profesiones inválidas.');
      }
      draft.professions = [...values];
    }
    delete draft.modalId;
    delete draft.confirmation;
  }
}

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, channelLink, escapeMarkdown } from 'discord.js';
import { guildNameLimit, SyncStatus, UserError, validateCombatRoles } from './domain.js';
import { catalogLabel, combatRolesLabel } from './i18n.js';
import { guildRules } from './rules.js';
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const button=(id,label,style=ButtonStyle.Primary,disabled=false)=>new ButtonBuilder().setCustomId(`thgm:${id}`).setLabel(label).setStyle(style).setDisabled(disabled);
const select = (id, label, values, current, display, { min = 1, max = 1 } = {}) => row(new StringSelectMenuBuilder()
  .setCustomId(`thgm:${id}`).setPlaceholder(label).setMinValues(min)
  .setMaxValues(Math.min(max, values.length))
  .addOptions(values.map(value => ({ label: display(value), value, default: current.includes(value) }))));
const embed=(title,description)=>new EmbedBuilder().setColor(0xB43C35).setTitle(title).setDescription(description);
const ephemeral=MessageFlags.Ephemeral;
export class RegistrationUI {
  constructor(config,repo,service,discord){Object.assign(this,{config,repo,service,discord});this.drafts=new Map();this.publication=Promise.resolve();}
  t(es, en) { return this.config.language === 'en' ? en : es; }
  label(value) { return catalogLabel(this.config.language, value); }
  combatRoles(first, second) { return combatRolesLabel(this.config.language, first, second); }

  syncNotice(status) {
    if (status === SyncStatus.NicknamePreserved) {
      return this.t(' Se conservó el apodo personalizado.', ' The custom nickname was kept.');
    }
    if (status === SyncStatus.NicknameBlocked) {
      return this.t(' Discord impide cambiar el apodo de esta cuenta por la jerarquía del servidor.',
        ' Discord prevents changing this account’s nickname because of the server hierarchy.');
    }
    if (status === SyncStatus.Pending) {
      return this.t(' La sincronización de roles o apodo está pendiente.', ' Role or nickname synchronization is pending.');
    }
    return '';
  }

  panel(kind) {
    const titleName = [...this.config.guildName].slice(0, guildNameLimit).join('');
    const guild = escapeMarkdown(titleName);
    if (kind === 'rules') {
      const registration = `<#${this.config.registrationChannel}>`;
      const welcome = this.t(
        `¡Bienvenido a **${guild}**! Leé estas reglas antes de completar tu ingreso a la hermandad.`,
        `Welcome to **${guild}**! Read these rules before completing your guild onboarding.`,
      );
      const next = this.t(
        `Cuando termines de leer, tocá **Aceptar reglas** y registrá tu personaje en ${registration}. El bot actualiza tu apodo al confirmar el registro del personaje principal.`,
        `When you finish reading, select **Accept rules** and register your character in ${registration}. The bot updates your nickname when you confirm your main character's registration.`,
      );
      return {
        embeds: [embed(`📜 ${titleName} — ${this.t('Reglas', 'Rules')}`, [welcome, this.t(guildRules.es, guildRules.en), next].join('\n\n'))],
        components: [row(button('accept', this.t('Aceptar reglas', 'Accept rules'), ButtonStyle.Success))],
        allowedMentions: { parse: [] },
      };
    }
    return {
      embeds: [embed(`⚔️ ${titleName} — ${this.t('Gestión de personajes', 'Character management')}`, this.t(
        `Bienvenido a **${guild}**. Registra tus personajes, consulta tus registros y selecciona tu personaje principal.`,
        `Welcome to **${guild}**. Register your characters, view them, and select your main character.`))],
      components: [row(button('start', this.t('Registrar personaje', 'Register character'), ButtonStyle.Success),
        button('list', this.t('Ver mis personajes', 'View my characters')))],
      allowedMentions: { parse: [] },
    };
  }

  publish(kind, { onlyIfChanged = false } = {}) {
    const next = this.publication.then(() => this.publishPanel(kind, onlyIfChanged));
    this.publication = next.catch(() => {});
    return next;
  }

  async publishPanel(kind, onlyIfChanged) {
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
      const current = message.embeds[0];
      const desired = panel.embeds[0].data;
      if (!onlyIfChanged || current?.title !== desired.title || current?.description !== desired.description) await message.edit(panel);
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
  wizard(draft) {
    const { catalog, faction, guildName } = this.config;
    const display = value => this.label(value);
    const race = this.t('Raza', 'Race');
    const charClass = this.t('Clase', 'Class');
    const role = this.t('Funciones de combate', 'Combat roles');
    const availableRoles = catalog.roles[draft.className];
    const components = [select('race', race, Object.keys(catalog.races[faction]), [draft.race], display)];
    if (draft.race) components.push(select('class', charClass, catalog.races[faction][draft.race], [draft.className], display));
    if (availableRoles) components.push(select('role', role, availableRoles,
      [draft.combatRole, draft.secondaryCombatRole], display, { max: 2 }));
    if (draft.combatRole && catalog.professions.length) components.push(select('prof',
      this.t('Profesiones (opcional, hasta 2)', 'Professions (optional, up to 2)'), catalog.professions, draft.professions, display, { min: 0, max: 2 }));
    components.push(row(button('continue', this.t('Continuar', 'Continue'), ButtonStyle.Primary, !draft.combatRole),
      button('cancel', this.t('Cancelar', 'Cancel'), ButtonStyle.Secondary)));
    const description = [
      `**${escapeMarkdown(guildName)} · ${display(faction)}**`, `${race}: ${display(draft.race) || '—'}`,
      `${charClass}: ${display(draft.className) || '—'}`, `${role}: ${this.combatRoles(draft.combatRole, draft.secondaryCombatRole) || '—'}`,
      this.t('Profesiones', 'Professions') + ': ' + this.professions(draft.professions), '',
      ...(availableRoles?.length > 1 ? [this.t('Elige una o dos funciones de combate.', 'Choose one or two combat roles.')] : []),
      draft.combatRole ? this.t('Pulsa Continuar para escribir el nombre.', 'Select Continue to enter the name.')
        : this.t('Completa las opciones en orden.', 'Complete the options in order.'),
    ].join('\n');
    const title = draft.characterId === undefined ? this.t('➕ Registrar personaje', '➕ Register character')
      : this.t('✏️ Editar personaje', '✏️ Edit character');
    return { embeds: [embed(title, description)], components };
  }

  professions(values) {
    return values.map(value => this.label(value)).join(', ') || this.t('Ninguna', 'None');
  }
  modal(id, name = '') {
    const title = this.t('Nombre del personaje', 'Character name');
    const labels = [['first', title], ['last', this.t('Apellido (segundo nombre)', 'Surname (second name)')]];
    const values = name.split(' ');
    return new ModalBuilder().setCustomId(`thgm:names:${id}`).setTitle(title)
      .addLabelComponents(labels.map(([field, label], index) => {
        const input = new TextInputBuilder().setCustomId(field).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(24);
        if (values[index]) input.setValue(values[index]);
        return new LabelBuilder().setLabel(label).setTextInputComponent(input);
      }));
  }

  confirmation(d, id) {
    const fields = [
      [this.t('Personaje', 'Character'), d.name], [this.t('Raza', 'Race'), this.label(d.race)],
      [this.t('Clase', 'Class'), this.label(d.className)],
      [this.t('Funciones', 'Roles'), this.combatRoles(d.combatRole, d.secondaryCombatRole)],
      [this.t('Profesiones', 'Professions'), this.professions(d.professions)],
      [this.t('Estado', 'Status'), d.isMain ? this.t('Principal', 'Main') : this.t('Secundario', 'Alt')],
      [this.t('Apodo', 'Nickname'), d.isMain || d.manualNickname ? escapeMarkdown(d.preview)
        : this.t('Sin cambio (puedes elegirlo como principal)', 'Unchanged (you can select it as your main)')],
    ];
    const information = (d.manualNickname
      ? this.t('Tu apodo personalizado se conserva.', 'Your custom nickname is kept.')
      : this.t('Al confirmar autorizas el cambio de apodo si corresponde.', 'By confirming, you authorize a nickname change if applicable.'))
      + ' ' + this.t('El registro no acredita titularidad ni pertenencia a la Guild.', 'Registration does not verify ownership or guild membership.');
    const description = fields.map(([name, value]) => `**${name}:** ${value}`).join('\n') + '\n\n' + information;
    const title = d.characterId === undefined ? this.t('Confirma el registro', 'Confirm registration')
      : this.t('Confirma los cambios', 'Confirm changes');
    return { embeds: [embed(title, description)], components: [row(
      button(`confirm:${id}`, this.t('Confirmar', 'Confirm'), ButtonStyle.Success),
      button('correct', this.t('Corregir', 'Correct'), ButtonStyle.Secondary),
      button('cancel', this.t('Cancelar', 'Cancel'), ButtonStyle.Danger))] };
  }
  list(interaction, page = 0) {
    const characters = this.repo.list(this.config.guildId, interaction.user.id);
    const pages = Math.max(1, Math.ceil(characters.length / 10));
    page = Math.max(0, Math.min(page, pages - 1));
    const items = characters.slice(page * 10, page * 10 + 10);
    const components = [];
    if (items.length) {
      const options = items.map(character => ({
        label: character.name, value: String(character.id), description: character.is_main
          ? this.t('Principal', 'Main') : `${this.label(character.class_name)} · ${this.combatRoles(character.combat_role, character.secondary_combat_role)}`,
      }));
      components.push(
        row(new StringSelectMenuBuilder().setCustomId('thgm:edit')
          .setPlaceholder(this.t('Editar personaje', 'Edit character')).addOptions(options)),
        row(new StringSelectMenuBuilder().setCustomId('thgm:main')
          .setPlaceholder(this.t('Seleccionar personaje principal', 'Select main character')).addOptions(options)),
      );
    }
    components.push(row(
      button(`page:${page - 1}`, this.t('Anterior', 'Previous'), ButtonStyle.Secondary, page === 0),
      button(`page:${page + 1}`, this.t('Siguiente', 'Next'), ButtonStyle.Secondary, page + 1 >= pages),
      button('start', this.t('Registrar otro', 'Register another'), ButtonStyle.Success)));
    const description = items.length ? items.map(character =>
      `${character.is_main ? '⭐' : '•'} **${character.name}** — ${this.label(character.race)}, ${this.label(character.class_name)}, ${this.combatRoles(character.combat_role, character.secondary_combat_role)}\n`
        + this.t('Profesiones', 'Professions') + ': ' + this.professions(JSON.parse(character.professions))
    ).join('\n\n') + '\n\n' + this.t('Página', 'Page') + ` ${page + 1}/${pages}`
      : this.t('Aún no tienes personajes registrados.', 'You have no registered characters yet.');
    return { embeds: [embed(this.t('👤 Mis personajes', '👤 My characters'), description)], components };
  }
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
    if (action === 'accept' || action === 'start' || action === 'edit') {
      await interaction.deferReply({ flags: ephemeral });
      const member = await this.discord.member(user);
      if (!member) throw new UserError('No se encontró tu cuenta en este servidor.');
      if (action === 'accept') {
        await this.service.accept(member);
        const registrationLink = new ButtonBuilder().setStyle(ButtonStyle.Link)
          .setLabel(this.t('Ir a inscripción', 'Go to registration'))
          .setURL(channelLink(this.config.registrationChannel, this.config.guildId));
        return interaction.editReply({
          content: this.t('✅ Reglas aceptadas. Ya puedes registrar tu personaje.', '✅ Rules accepted. You can now register your character.'),
          components: [row(registrationLink)],
        });
      }
      if (!member.roles.cache.has(this.config.rulesRole)) throw new UserError('Primero debes aceptar las reglas.');
      if (this.drafts.get(key)?.busy) throw new UserError('El registro se está procesando. Espera un momento.');
      const draft = { race: null, className: null, combatRole: null, secondaryCombatRole: null, professions: [], expires: Date.now() + 15 * 60000 };
      if (action === 'edit') {
        const characterId = Number(interaction.values?.[0]);
        if (!Number.isSafeInteger(characterId) || characterId <= 0) throw new UserError('Personaje no encontrado.');
        const character = this.repo.character(this.config.guildId, user, characterId);
        if (!character) throw new UserError('Personaje no encontrado.');
        Object.assign(draft, { characterId, revision: character.revision, name: character.name, race: character.race,
          className: character.class_name, combatRole: character.combat_role, secondaryCombatRole: character.secondary_combat_role,
          professions: JSON.parse(character.professions) });
      }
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
      const status = await this.service.main(user, character);
      await interaction.editReply(this.list(interaction));
      return interaction.followUp({
        content: this.t('✅ Personaje principal actualizado.', '✅ Main character updated.') + this.syncNotice(status),
        flags: ephemeral,
      });
    }

    const draft = this.getDraft(interaction);
    if (action === 'cancel') {
      this.drafts.delete(key);
      return interaction.update({ content: this.t('Registro cancelado.', 'Registration cancelled.'), embeds: [], components: [] });
    }
    if (['race', 'class', 'role', 'prof'].includes(action)) {
      this.updateSelection(draft, action, interaction.values);
      delete draft.confirmation;
      return interaction.update(this.wizard(draft));
    }
    if (action === 'continue' || action === 'correct') {
      if (!draft.combatRole) throw new UserError('Completa el formulario.');
      draft.modalId = interaction.id;
      delete draft.confirmation;
      return interaction.showModal(this.modal(draft.modalId, draft.name));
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
        draft.name = preview.name;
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
        const status = await this.service.register(interaction.user, confirmation.preview);
        this.drafts.delete(key);
        void this.service.flush().catch(error => console.error('Cola:', error.message));
        if (draft.characterId !== undefined) {
          return await interaction.editReply({
            ...this.list(interaction),
            content: this.t('✅ Personaje actualizado.', '✅ Character updated.') + this.syncNotice(status),
          });
        }
        return await interaction.editReply({
          content: this.t('✅ Personaje registrado.', '✅ Character registered.')
            + (status === SyncStatus.Pending ? '' : this.t(' Acceso habilitado.', ' Access granted.')) + this.syncNotice(status),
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
      Object.assign(draft, { race: value, className: null, combatRole: null, secondaryCombatRole: null, professions: [] });
    } else if (action === 'class') {
      if (!races[draft.race]?.includes(value)) throw new UserError('Clase inválida.');
      Object.assign(draft, { className: value, combatRole: null, secondaryCombatRole: null, professions: [] });
    } else if (action === 'role') {
      validateCombatRoles(catalog, draft.className, values);
      const first = values.includes(draft.combatRole) ? draft.combatRole : value;
      draft.combatRole = first;
      draft.secondaryCombatRole = values.find(role => role !== first) ?? null;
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

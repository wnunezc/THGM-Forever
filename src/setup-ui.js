import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, LabelBuilder, MessageFlags,
  ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, escapeMarkdown,
} from 'discord.js';
import { channelKeys, installerPermissions, resourceNames } from './installer.js';
import { cleanGuildName, guildNameLimit, UserError } from './domain.js';
import { userMessage } from './i18n.js';

const lifetime = 15 * 60 * 1000;
const pageSize = 25;
const row = (...items) => new ActionRowBuilder().addComponents(...items);
const say = (session, es, en) => session?.installLanguage === 'en' ? en : es;

export class SetupUI {
  constructor(installer, activate) {
    this.installer = installer;
    this.activate = activate;
    this.session = null;
    this.busy = false;
  }

  async handle(interaction) {
    const session = this.session;
    const command = interaction.isChatInputCommand();
    if (this.busy) {
      return interaction.reply({
        content: '⚠️ ' + say(session,
          'El asistente está procesando el paso anterior.', 'The setup wizard is processing the previous step.'),
        flags: MessageFlags.Ephemeral,
      });
    }

    let action;
    if (!command) {
      const [, , control, id, revision] = interaction.customId.split(':');
      if (!session || session.id !== id || session.userId !== interaction.user.id || session.channelId !== interaction.channelId ||
          session.expiresAt < Date.now()) {
        return interaction.reply({
          content: say(session, '⚠️ Abre un plan nuevo con /thgm-configurar.', '⚠️ Open a new plan with /thgm-configurar.'),
          flags: MessageFlags.Ephemeral,
        });
      }
      if (String(session.revision) !== revision) {
        return interaction.reply({
          content: say(session, '⚠️ Ese paso ya cambió. Usa los botones del mensaje actualizado.',
            '⚠️ That step has changed. Use the buttons on the updated message.'),
          flags: MessageFlags.Ephemeral,
        });
      }
      action = control;
    }

    this.busy = true;
    try {
      if (command) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (interaction.commandName === 'thgm-start') {
          if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(interaction.channel?.type)) {
            throw new UserError('Usa /thgm-start en un canal de texto.');
          }
          const { channel, state } = await this.installer.start(interaction.user.id);
          const text = state.installLanguage === 'en'
            ? 'Continue in <#' + channel.id + '> with `/thgm-configurar`.'
            : 'Continúa en <#' + channel.id + '> con `/thgm-configurar`.';
          return await interaction.editReply(text);
        }
        const authorized = await this.authorize(interaction);
        this.session = this.createSession(interaction, authorized.state);
        if (this.session.stage === 'protect') await this.loadChoices(authorized);
        return await interaction.editReply(this.render());
      }

      if (action === 'guild-name' && interaction.isButton() &&
          (session.stage === 'guild-name' || (session.stage === 'protect' && session.configured))) {
        if (!interaction.memberPermissions?.has(installerPermissions)) {
          throw new UserError('Necesitas Gestionar canales y Gestionar roles.');
        }
        const roles = interaction.member?.roles;
        const isInstaller = Array.isArray(roles) ? roles.includes(session.installerRole) : roles?.cache.has(session.installerRole);
        if (!isInstaller) throw new UserError('Este comando está reservado al instalador autorizado.');
        return await interaction.showModal(this.guildNameModal(session));
      }
      if (action === 'save-guild-name' && (!interaction.isModalSubmit() || !interaction.isFromMessage())) {
        throw new UserError('Selección inválida.');
      }
      await interaction.deferUpdate();
      const authorized = await this.authorize(interaction);
      if (action === 'cancel' && interaction.isButton()) {
        this.session = null;
        return await interaction.editReply({ content: say(session, 'Asistente cerrado.', 'Setup closed.'), components: [] });
      }
      if (action === 'confirm' && interaction.isButton() && session.stage === 'review') {
        await interaction.editReply({ content: say(session, 'Aplicando el plan…', 'Applying the plan…'), components: [] });
        const resources = await this.installer.apply(authorized.channel, authorized.state, authorized.member, session.plan);
        await this.activate(resources, { publish: true });
        this.session = null;
        return await interaction.editReply({
          content: say(session,
            'THGM Forever está activo. Reglas en <#' + resources.rulesChannel + '> e inscripción en <#' + resources.registrationChannel + '>.',
            'THGM Forever is active. Rules: <#' + resources.rulesChannel + '>. Registration: <#' + resources.registrationChannel + '>.'),
          components: [],
        });
      }
      await this.advance(interaction, action, authorized);
      session.revision++;
      await interaction.editReply(this.render());
    } catch (error) {
      if (!(error instanceof UserError)) console.error('Instalación:', error.message);
      const language = this.session?.installLanguage ?? 'es';
      const text = userMessage(language, error);
      if (!interaction.deferred && !interaction.replied) throw error;
      if (action === 'save-guild-name' && error instanceof UserError) {
        return await interaction.followUp({ content: '⚠️ ' + text, flags: MessageFlags.Ephemeral });
      }
      await interaction.editReply({ content: '⚠️ ' + text, components: [] });
      if (this.session?.userId === interaction.user.id && this.session.channelId === interaction.channelId) this.session = null;
    } finally {
      this.busy = false;
    }
  }

  authorize(interaction) {
    return this.installer.authorize(interaction.channelId, interaction.user.id);
  }

  createSession(interaction, state) {
    const session = {
      id: interaction.id, userId: interaction.user.id, channelId: interaction.channelId,
      installerRole: state.installerRole, guildName: state.guildName,
      expiresAt: Date.now() + lifetime, language: state.language, installLanguage: state.installLanguage ?? state.language ?? 'es',
      placements: state.placements ?? {}, selected: new Set(), page: 0, location: 0, revision: 0, choices: [], stage: 'language',
    };
    if (state.pendingPlan) {
      session.installLanguage = state.pendingPlan.installLanguage ?? state.pendingPlan.language;
      session.guildName = state.pendingPlan.guildName ?? session.guildName;
      session.stage = session.guildName ? 'review' : 'guild-name';
      session.plan = { ...state.pendingPlan, guildName: session.guildName };
      session.recovering = true;
    }
    if (state.ready) {
      if (!state.pendingPlan) session.stage = session.guildName ? 'protect' : 'guild-name';
      session.configured = true;
    }
    return session;
  }

  async loadChoices({ channel, state }) {
    const session = this.session;
    session.choices = await this.installer.existingChoices(channel, state, session.placements.rulesChannel?.existing);
    session.page = 0;
  }

  pageChoices() {
    const start = this.session.page * pageSize;
    return this.session.choices.slice(start, start + pageSize);
  }

  customId(action) {
    return 'thgm:setup:' + action + ':' + this.session.id + ':' + this.session.revision;
  }

  guildNameModal(session) {
    const label = say(session, 'Nombre de la hermandad', 'Guild name');
    const input = new TextInputBuilder().setCustomId('guild-name').setStyle(TextInputStyle.Short)
      .setRequired(true).setMinLength(1).setMaxLength(guildNameLimit);
    if (session.guildName) input.setValue(session.guildName);
    return new ModalBuilder().setCustomId(this.customId('save-guild-name')).setTitle(label)
      .addLabelComponents(new LabelBuilder().setLabel(label).setTextInputComponent(input));
  }

  async advance(interaction, action, authorized) {
    const s = this.session;
    if (s.stage === 'language') {
      if (!interaction.isButton() || !['es', 'en'].includes(action)) throw new UserError('Selección inválida.');
      s.installLanguage = action;
      s.language = action;
      s.stage = 'guild-name';
      return;
    }
    if (action === 'save-guild-name' && (s.stage === 'guild-name' || (s.stage === 'protect' && s.configured))) {
      s.guildName = cleanGuildName(interaction.fields.getTextInputValue('guild-name'));
      if (s.recovering) {
        s.plan = { ...s.plan, guildName: s.guildName };
        s.stage = 'review';
      } else if (s.stage === 'guild-name') {
        s.stage = s.configured ? 'protect' : 'location';
        if (s.configured) await this.loadChoices(authorized);
      }
      return;
    }
    if (s.stage === 'location') {
      const key = channelKeys[s.location];
      if (action === 'category' && interaction.isChannelSelectMenu()) s.placements[key] = { parent: interaction.values[0] };
      else if (action === 'base' && interaction.isButton()) s.placements[key] = { parent: null };
      else if (action === 'existing' && key === 'rulesChannel' && interaction.isChannelSelectMenu()) {
        s.placements[key] = { existing: interaction.values[0] };
      } else throw new UserError('Selección inválida.');
      if (++s.location === channelKeys.length) {
        s.stage = 'protect';
        await this.loadChoices(authorized);
      }
      return;
    }
    if (s.stage === 'protect') {
      if (action === 'channels' && interaction.isStringSelectMenu()) {
        const page = new Set(this.pageChoices().map(item => item.id));
        if (interaction.values.some(id => !page.has(id))) throw new UserError('Selección inválida.');
        for (const id of page) s.selected.delete(id);
        for (const id of interaction.values) s.selected.add(id);
      } else if (action === 'previous' && interaction.isButton()) {
        s.page = Math.max(0, s.page - 1);
      } else if (action === 'next' && interaction.isButton()) {
        s.page = Math.min(s.page + 1, Math.max(0, Math.ceil(s.choices.length / pageSize) - 1));
      } else if (action === 'review' && interaction.isButton()) {
        s.plan = await this.installer.prepare(authorized.channel, authorized.state, authorized.member, {
          guildName: s.guildName, language: s.language, installLanguage: s.installLanguage,
          placements: s.placements, selected: [...s.selected],
        });
        s.stage = 'review';
      } else throw new UserError('Selección inválida.');
      return;
    }
    throw new UserError('Selección inválida.');
  }

  render() {
    const s = this.session;
    const customId = action => this.customId(action);
    const button = (action, es, en, style = ButtonStyle.Secondary, disabled = false) =>
      new ButtonBuilder().setCustomId(customId(action)).setLabel(say(s, es, en)).setStyle(style).setDisabled(disabled);
    const cancel = button('cancel', 'Cancelar', 'Cancel');
    if (s.stage === 'language') {
      return {
        content: 'Idioma del asistente y del bot / Setup and bot language',
        components: [row(button('es', 'Español', 'Español', ButtonStyle.Primary), button('en', 'English', 'English', ButtonStyle.Primary), cancel)],
      };
    }
    if (s.stage === 'guild-name') {
      return {
        content: say(s, 'Indica el nombre de tu hermandad de WoW Forever.', 'Enter the name of your WoW Forever guild.'),
        components: [row(button('guild-name', 'Ingresar nombre', 'Enter name', ButtonStyle.Primary), cancel)],
      };
    }
    if (s.stage === 'location') {
      const key = channelKeys[s.location];
      const controls = [row(new ChannelSelectMenuBuilder().setCustomId(customId('category'))
        .setPlaceholder(say(s, 'Escoge una categoría', 'Select a category')).setChannelTypes(ChannelType.GuildCategory))];
      if (key === 'rulesChannel') controls.push(row(new ChannelSelectMenuBuilder().setCustomId(customId('existing'))
        .setPlaceholder(say(s, 'O elige tu canal de reglas existente', 'Or choose your existing rules channel')).setChannelTypes(ChannelType.GuildText)));
      controls.push(row(button('base', 'Sin categoría', 'No category'), cancel));
      return { content: say(s, 'Ubicación de', 'Location for') + ' `#' + resourceNames[s.language][key] + '`', components: controls };
    }
    if (s.stage === 'protect') {
      const page = this.pageChoices();
      const controls = [];
      if (page.length) controls.push(row(new StringSelectMenuBuilder().setCustomId(customId('channels'))
        .setPlaceholder(say(s, 'Selecciona los canales que quieres proteger', 'Select the channels you want to protect'))
        .setMinValues(0).setMaxValues(page.length)
        .setOptions(page.map(item => ({ label: item.label.slice(0, 100), value: item.id, default: s.selected.has(item.id) })))));
      controls.push(row(
        button('previous', 'Anterior', 'Previous', ButtonStyle.Secondary, s.page === 0),
        button('next', 'Siguiente', 'Next', ButtonStyle.Secondary, (s.page + 1) * pageSize >= s.choices.length),
        ...(s.configured ? [button('guild-name', 'Cambiar nombre', 'Change name')] : []),
        button('review', 'Revisar plan', 'Review plan', ButtonStyle.Primary), cancel,
      ));
      return {
        content: say(s, 'Elige los canales existentes que quieres proteger.', 'Choose which existing channels to protect.')
          + ' ' + say(s, 'Seleccionados', 'Selected') + ' ' + s.selected.size + '.',
        components: controls,
      };
    }
    const ids = Object.keys(s.plan.targets);
    const channels = ids.slice(0, 20).map(id => '<#' + id + '>').join(', ');
    const names = resourceNames[s.plan.language];
    const placements = channelKeys.map(key => {
      const placement = s.plan.placements[key];
      if (placement.existing) return say(s, 'Usar', 'Use') + ' <#' + placement.existing + '>';
      return say(s, 'Crear', 'Create') + ' #' + names[key] + ' → '
        + (placement.parent ? '<#' + placement.parent + '>' : say(s, 'Sin categoría', 'No category'));
    });
    const lines = [
      say(s, 'Revisa el plan antes de aplicar', 'Review the plan before applying'),
      say(s, 'Hermandad', 'Guild') + ' — **' + escapeMarkdown(s.plan.guildName) + '**',
      ...(!s.configured ? placements : []),
      ...(!s.configured ? [say(s, 'Crear roles', 'Create roles') + ' — '
        + ['rulesRole', 'registeredRole', 'accessRole', 'recruitersAccessRole'].map(key => names[key]).join(', ')] : []),
      say(s, 'Canales que decides proteger', 'Channels you chose to protect') + ' — ' + (channels || say(s, 'Ninguno', 'None'))
        + (ids.length > 20 ? ' +' + (ids.length - 20) : ''),
      ...(ids.length ? [say(s,
        'La visibilidad se reserva al rol de acceso, al instalador y al bot. Discord conserva el acceso del propietario y de Administrador.',
        'The access role, the installer, and the bot can view these channels. Discord preserves access for the owner and administrators.')] : []),
      ...(ids.length && s.plan.allowWriting ? [say(s,
        'El rol de acceso podrá enviar mensajes y responder en foros y canales multimedia.',
        'The access role can send messages and reply in forum and media channels.')] : []),
      ...(s.recovering ? [say(s, 'Puedes reanudar el plan que quedó pendiente.', 'You can resume the pending plan.')] : []),
    ];
    return { content: lines.join('\n'), allowedMentions: { parse: [] },
      components: [row(button('confirm', 'Aplicar y publicar', 'Apply and publish', ButtonStyle.Success), cancel)] };
  }
}

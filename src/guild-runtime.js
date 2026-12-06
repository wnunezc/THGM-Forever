import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { GuildDiagnostics } from './diagnostics.js';
import { dashboardCommand, dashboardCommandName, dashboardControl, GuildDashboard } from './dashboard.js';
import { DiscordAdapter } from './discord-adapter.js';
import { DiscordCombatRoles } from './discord-combat-roles.js';
import { DiscordRepository } from './discord-repository.js';
import { DiscordSetup } from './setup.js';
import { Installer, installerPermissions } from './installer.js';
import { RegistrationService } from './service.js';
import { RegistrationUI } from './ui.js';
import { SetupUI } from './setup-ui.js';
import { SyncStatus, UserError } from './domain.js';
import { userMessage } from './i18n.js';
import { GuildUninstall, uninstallCommand, uninstallCommandName, uninstallControl } from './uninstall.js';

const diagnosticsCommand = 'thgm-diagnostico';
const setupCommands = [
  new SlashCommandBuilder().setName('thgm-start').setDescription('Iniciar instalación / Start setup'),
  new SlashCommandBuilder().setName('thgm-configurar').setDescription('Configurar el servidor / Configure server'),
  new SlashCommandBuilder().setName(diagnosticsCommand).setDescription('Comprobar la configuración del bot / Check bot setup'),
  dashboardCommand,
].map(command => command.setDefaultMemberPermissions(installerPermissions));
const registrationNames = ['thgm-panel', 'thgm-sync'];

function registrationCommands(config) {
  const english = config.language === 'en';
  return [
    new SlashCommandBuilder().setName('thgm-panel')
      .setDefaultMemberPermissions(config.commandsChannel ? installerPermissions : PermissionFlagsBits.ManageGuild)
      .setDescription(english ? 'Publish or update the rules and registration panels' : 'Publicar o actualizar los paneles de reglas e inscripción'),
    new SlashCommandBuilder().setName('thgm-sync')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .setDescription(english ? 'Synchronize a member’s roles and nickname' : 'Reconciliar roles y apodo de un miembro')
      .addUserOption(option => option.setName(english ? 'user' : 'usuario')
        .setDescription(english ? 'Member to synchronize' : 'Miembro que se desea sincronizar').setRequired(true)),
  ];
}

export class GuildRuntime {
  constructor(guild, botId, defaults, legacyResources, blizzard) {
    this.guild = guild;
    this.botId = botId;
    this.defaults = defaults;
    this.legacyResources = legacyResources;
    this.blizzard = blizzard;
    this.installer = new Installer(guild, botId);
    this.dashboard = new GuildDashboard(this.installer, blizzard, (action, error) => this.report(action, error));
    this.setupUI = new SetupUI(this.installer, (resources, options) => this.activate(resources, options));
    this.uninstall = new GuildUninstall(this.installer, () => this.suspend(), (action, error) => this.report(action, error));
    this.activation = Promise.resolve();
    this.interactions = new Set();
    this.closed = false;
  }

  report(action, error) {
    console.error(`[${this.guild.id}] ${action}:`, error.message);
  }

  async initialize() {
    this.setupUI.busy = true;
    try {
      for (const command of [...setupCommands, uninstallCommand]) await this.guild.commands.create(command.toJSON());
      if (this.closed) return;
      console.log(`THGM Forever conectado a ${this.guild.name} | /thgm-start disponible`);
      const resources = await this.installer.load() ?? this.legacyResources ?? await new DiscordSetup(this.guild, this.botId).load();
      if (resources?.suspended) {
        this.suspended = true;
        this.uninstall.language = resources.language;
      }
      else if (resources && !this.closed) await this.activate(resources);
    } catch (error) {
      this.report('Configuración pendiente. Revisa /thgm-configurar', error);
    } finally {
      this.setupUI.busy = false;
    }
  }

  activate(resources, options) {
    const next = this.activation.then(async () => {
      if (this.closed) return;
      this.uninstall.language = resources.language;
      if (this.suspended) {
        this.dashboard = new GuildDashboard(this.installer, this.blizzard, (action, error) => this.report(action, error));
        this.suspended = false;
      }
      await this.dashboard.restore(resources).catch(error => this.report('Dashboard', error));
      return this.activateRegistration(resources, options);
    });
    this.activation = next.catch(() => {});
    return next;
  }

  async activateRegistration(resources, { publish = false } = {}) {
    if (this.closed) return;
    const config = { ...this.defaults, ...resources, guildId: this.guild.id };
    const adapter = new DiscordAdapter(this.guild, config);
    await adapter.validate();
    const current = this.registration;
    if (current && current.config.storageChannel === config.storageChannel &&
        current.config.commandsChannel === config.commandsChannel && current.config.databaseChannel === config.databaseChannel) {
      Object.assign(current.config, config);
    } else {
      const getDatabase = config.databaseChannel ? async () => this.installer.requirePrivate({ id: config.databaseChannel }) : null;
      const getFormer = config.commandsChannel
        ? async () => this.installer.requirePrivate({ id: config.commandsChannel }, config.installerId)
        : null;
      const repo = new DiscordRepository(() => adapter.storageChannel(), this.botId, getDatabase, getFormer);
      try {
        const notice = config.language === 'en' ? 'Event archived in #thgm-database.' : 'Evento archivado en #thgm-database.';
        await repo.restore((message, row) => adapter.replaceLegacyRecord(message, row), notice);
        if (getDatabase) await adapter.enableRecruiterRecords();
        for (const command of registrationCommands(config)) await this.guild.commands.create(command.toJSON());
      } catch (error) {
        repo.close();
        throw error;
      }
      if (this.closed) {
        repo.close();
        return;
      }
      const storage = () => config.configChannel ? this.installer.requirePrivate({ id: config.configChannel }) : adapter.storageChannel();
      const combatRoles = new DiscordCombatRoles(this.guild, this.botId, storage, (action, error) => this.report(action, error));
      const service = new RegistrationService(config, repo, adapter, { status: async () => 'Verificación manual por reclutadores' }, combatRoles);
      const ui = new RegistrationUI(config, repo, service, adapter);
      const registration = { config, repo, service, adapter, ui, pending: new Set() };
      this.registration = registration;
      if (current) void this.release(current).catch(error => this.report('Cerrar registro anterior', error));
      for (const { user } of repo.knownUsers(config.guildId)) repo.queue(config.guildId, user);
      const flush = () => {
        if (this.closed || this.suspended || this.guild.available === false) return;
        ui.sweep();
        void this.run(registration.pending, () => service.flush()).catch(error => this.report('Cola', error));
      };
      registration.timer = setInterval(flush, 15000);
      flush();
      console.log(`THGM Forever operativo en ${this.guild.name}`);
    }
    if (this.closed) return;
    const { repo, ui } = this.registration;
    for (const kind of ['rules', 'registration']) {
      const existing = repo.panel(this.guild.id, kind);
      if (publish || (!existing && (this.registration.config.commandsChannel || !this.legacyResources))) {
        await ui.publish(kind);
      } else if (kind === 'rules' && existing) {
        await ui.publish(kind, { onlyIfChanged: true });
      }
    }
  }

  async run(active, work) {
    const pending = work();
    active.add(pending);
    try {
      return await pending;
    } finally {
      active.delete(pending);
    }
  }

  async release(registration) {
    clearInterval(registration.timer);
    await Promise.allSettled(registration.pending);
    await Promise.allSettled([registration.service.flushing]);
    await registration.repo.tail;
    registration.repo.close();
  }

  async close() {
    this.closed = true;
    clearInterval(this.registration?.timer);
    const dashboardClosed = this.dashboard.close();
    await Promise.allSettled(this.interactions);
    await this.activation;
    await dashboardClosed;
    if (this.registration) await this.release(this.registration);
  }

  async suspend() {
    this.suspended = true;
    this.setupUI.session = null;
    await this.activation;
    await this.dashboard.close();
    const registration = this.registration;
    this.registration = null;
    if (registration) await this.release(registration);
  }

  handleInteraction(interaction) {
    if (this.closed || interaction.guildId !== this.guild.id) return;
    return this.run(this.interactions, () => this.dispatchInteraction(interaction));
  }

  async dispatchInteraction(interaction) {
    const command = interaction.isChatInputCommand();
    const uninstall = command ? interaction.commandName === uninstallCommandName : interaction.customId?.startsWith(uninstallControl);
    const dashboard = command ? interaction.commandName === dashboardCommandName
      : interaction.customId?.startsWith(dashboardControl);
    const setup = command ? setupCommands.some(builder => builder.name === interaction.commandName)
      : interaction.customId?.startsWith('thgm:setup:');
    const registration = command ? registrationNames.includes(interaction.commandName) : interaction.customId?.startsWith('thgm:');
    if (!setup && !registration && !uninstall) return;
    try {
      if (uninstall) {
        if (this.setupUI.busy) throw new UserError('Hay otra operación de configuración activa.');
        this.setupUI.busy = true;
        try { return await this.uninstall.handle(interaction); } finally { this.setupUI.busy = false; }
      }
      if (dashboard) {
        if (this.suspended) throw new UserError('La instalación está suspendida.');
        if (this.setupUI.busy) throw new UserError('El asistente está procesando el paso anterior.');
        this.setupUI.busy = true;
        try { return await this.dashboard.handle(interaction); } finally { this.setupUI.busy = false; }
      }
      if (command && interaction.commandName === diagnosticsCommand) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await this.installer.actor(interaction.user.id);
        const diagnostics = new GuildDiagnostics({ guild: this.guild, botId: this.botId, installer: this.installer,
          registration: this.registration, legacyResources: this.legacyResources, locale: interaction.locale });
        return await interaction.editReply(await diagnostics.run());
      }
      if (setup) return await this.setupUI.handle(interaction);
      if (this.suspended) throw new UserError('La instalación está suspendida.');
      const current = this.registration;
      if (!current) throw new UserError('Un administrador debe completar /thgm-configurar.');
      return await this.run(current.pending, () => this.handleRegistration(current, interaction, command));
    } catch (error) {
      if (!(error instanceof UserError)) this.report('Interacción', error);
      const language = uninstall || this.suspended ? this.uninstall.language : dashboard ? this.dashboard.language
        : setup ? this.setupUI.session?.installLanguage : this.registration?.config.language;
      const response = { content: `⚠️ ${userMessage(language, error)}`, flags: MessageFlags.Ephemeral };
      const deferredReply = uninstall || dashboard || command || ['thgm:start', 'thgm:accept', 'thgm:edit'].includes(interaction.customId);
      try {
        if (interaction.deferred && !interaction.replied && deferredReply) {
          await interaction.editReply({ content: response.content, embeds: [], components: [],
            ...(dashboard || uninstall ? { attachments: [] } : {}) });
        } else if (interaction.deferred || interaction.replied) {
          await interaction.followUp(response);
        } else {
          await interaction.reply(response);
        }
      } catch (replyError) {
        this.report('Respuesta', replyError);
      }
    }
  }

  async handleRegistration({ config, adapter, ui, service, repo }, interaction, command) {
    if (!command) return ui.handle(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (interaction.commandName === 'thgm-panel' && config.commandsChannel) {
      await this.installer.authorize(interaction.channelId, interaction.user.id);
    } else if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      throw new UserError('Este comando requiere Gestionar servidor.');
    }
    if (interaction.commandName === 'thgm-panel') {
      await adapter.validate();
      await ui.publish('rules');
      await ui.publish('registration');
      return interaction.editReply(ui.t('✅ Paneles publicados o actualizados.', '✅ Panels published or updated.'));
    }
    const user = interaction.options.getUser('usuario') ?? interaction.options.getUser('user', true);
    repo.queue(config.guildId, user.id);
    const status = await service.locked(user.id, () => service.reconcile(user.id));
    const message = [SyncStatus.NicknameBlocked, SyncStatus.NicknamePreserved].includes(status)
      ? ui.t('✅ Roles reconciliados.', '✅ Roles reconciled.')
      : ui.t('✅ Roles y apodo reconciliados.', '✅ Roles and nickname reconciled.');
    return interaction.editReply(message + ui.syncNotice(status));
  }

  memberUpdated(old, member) {
    if (this.closed || this.suspended || !this.registration || member.user.bot) return;
    const registration = this.registration;
    const { config, repo, service } = registration;
    const rolesChanged = [config.rulesRole, config.registeredRole, config.accessRole, ...service.combatRoles.ids]
      .some(id => old.roles.cache.has(id) !== member.roles.cache.has(id));
    const { id, nickname } = member;
    const nicknameChanged = old.nickname !== nickname;
    if (!rolesChanged && !nicknameChanged) return;
    return this.run(registration.pending, async () => {
      const profileChanged = nicknameChanged && await service.nicknameChanged(id, nickname);
      if (rolesChanged) {
        repo.queue(config.guildId, id);
        await service.locked(id, () => service.reconcile(id));
      }
      if (profileChanged) await service.flush();
    }).catch(error => this.report('Cambio de apodo o roles', error));
  }

  memberAdded(member) {
    if (!this.closed && !this.suspended && this.registration && !member.user.bot) this.registration.repo.queue(this.guild.id, member.id);
  }
}

import { ChannelType, PermissionFlagsBits as P, escapeMarkdown } from 'discord.js';
import { botChannelPermissions, DiscordAdapter } from './discord-adapter.js';
import { DiscordSetup } from './setup.js';
import { isDashboardReadOnly } from './dashboard.js';
import { readDashboard } from './dashboard-state.js';

/** Live checks for the resources used by the bot. Every Discord operation here is a read. */
export class GuildDiagnostics {
  constructor({ guild, botId, installer, registration, legacyResources, locale }) {
    Object.assign(this, { guild, botId, installer, registration, legacyResources });
    this.language = registration?.config.language ?? (locale?.startsWith('en') ? 'en' : 'es');
    this.lines = [];
    this.issues = 0;
  }

  t(es, en) { return this.language === 'en' ? en : es; }

  async check(label, verify, { describe, showSuccess = true } = {}) {
    try {
      const result = await verify();
      if (showSuccess) this.lines.push(`✅ ${label}${describe ? ' · ' + escapeMarkdown(describe(result)) : ''}`);
      return result;
    } catch (error) {
      const detail = error instanceof SyntaxError
        ? this.t('Hay datos guardados que el bot no puede leer.', 'Some saved data is unreadable.')
        : escapeMarkdown(error.message.replace(/\s+/g, ' ').slice(0, 320));
      this.issues++;
      this.lines.push(`❌ ${label} · ${detail}`);
      return null;
    }
  }

  async configuration(channels) {
    const commands = await this.installer.commands(channels);
    if (commands) {
      const storage = await this.installer.internalStorage(commands, { available: channels });
      const state = await this.installer.read(storage.configChannel) ?? await this.installer.read(commands);
      if (state) {
        this.language = state.language ?? state.pendingPlan?.language ?? this.language;
        if (state.suspended) throw new Error(this.t('La instalación está suspendida.', 'The installation is suspended.'));
        if (!state.ready) throw new Error(this.t('Continúa la instalación con /thgm-configurar.', 'Continue setup with /thgm-configurar.'));
        return { config: this.installer.resources(commands, state), commands, storage, state };
      }
    }
    if (this.registration?.config.commandsChannel) {
      throw new Error(this.t('Falta la configuración de la instalación. Revisa /thgm-start y /thgm-configurar.',
        'The installation configuration is missing. Check /thgm-start and /thgm-configurar.'));
    }
    const config = this.registration?.config ?? this.legacyResources ?? await new DiscordSetup(this.guild, this.botId).load();
    if (config) return { config };
    throw new Error(this.t('Empieza con /thgm-start y completa /thgm-configurar.', 'Run /thgm-start and complete /thgm-configurar.'));
  }

  checkChannel(label, fetch, inspect) {
    return this.check(label, async () => {
      const channel = await fetch();
      if (!channel?.permissionsFor(this.guild.members.me)?.has(botChannelPermissions)) {
        throw new Error(this.t('Revisa Ver canal, Enviar mensajes, Insertar enlaces y Leer historial.',
          'Check View Channel, Send Messages, Embed Links, and Read Message History.'));
      }
      if (inspect) inspect(channel);
      return channel;
    }, { describe: channel => '#' + channel.name });
  }

  async run() {
    const available = await this.check(this.t('Canales de Discord', 'Discord channels'), () => this.guild.channels.fetch());
    const installation = available
      ? await this.check(this.t('Configuración guardada', 'Saved configuration'), () => this.configuration(available))
      : null;
    await this.check(this.t('Permisos del bot', 'Bot permissions'), () => this.installer.bot());
    if (installation) await this.checkInstallation(installation, available);
    return this.response();
  }

  async checkInstallation({ config, commands, storage, state }, available) {
    const adapter = new DiscordAdapter(this.guild, config);
    let dashboard;
    if (commands && state) {
      await this.checkChannel('#thgm-commands', () => this.installer.requirePrivate(commands, state.installerId));
      for (const [label, channel, id] of [
        ['#thgm-config', storage.configChannel, state.configChannelId],
        ['#thgm-database', storage.databaseChannel, state.databaseChannelId],
      ]) {
        await this.checkChannel(label, () => {
          if (!channel || channel.id !== id) throw new Error(this.t('Falta el canal interno guardado.', 'The saved internal channel is missing.'));
          return channel;
        });
      }
      if (storage.configChannel) {
        dashboard = await this.check(this.t('Configuración de métricas', 'Metrics configuration'),
          () => readDashboard(storage.configChannel, this.botId), { showSuccess: false });
      }
      if (state.pendingPlan) {
        this.lines.push(this.t('⚠️ Hay un plan pendiente. Abre /thgm-configurar para revisarlo.',
          '⚠️ A plan is pending. Open /thgm-configurar to review it.'));
        this.issues++;
      }
    }
    const roles = [
      [this.t('Rol de reglas', 'Rules role'), config.rulesRole],
      [this.t('Rol de registro', 'Registration role'), config.registeredRole],
      [this.t('Rol de acceso', 'Access role'), config.accessRole],
    ];
    if (commands && state) roles.push([this.t('Rol de instalador', 'Installer role'), state.installerRole],
      [this.t('Rol de reclutadores', 'Recruiter role'), config.recruitersAccessRole]);
    for (const [label, id] of roles) await this.check(label, () => adapter.validateRole(id), { describe: role => role.name });

    const rules = await this.checkChannel(this.t('Canal de reglas', 'Rules channel'), () => adapter.channel(config.rulesChannel, { force: true }), channel => {
      if (!channel.permissionsFor(this.guild.roles.everyone, false)?.has([P.ViewChannel, P.ReadMessageHistory], false)) {
        throw new Error(this.t('Los miembros nuevos necesitan ver el canal y leer el historial.',
          'New members need to view the channel and read its history.'));
      }
    });
    const registrationChannel = await this.checkChannel(this.t('Canal de inscripción', 'Registration channel'),
      () => adapter.channel(config.registrationChannel, { force: true }), channel => {
        const publicView = channel.permissionsFor(this.guild.roles.everyone, false)?.has(P.ViewChannel, false);
        const rulesView = channel.permissionsFor(config.rulesRole, false)?.has([P.ViewChannel, P.ReadMessageHistory], false);
        if (publicView || !rulesView) {
          throw new Error(this.t('Reserva la visibilidad de nuevos miembros para el rol de reglas y permite leer el historial.',
            'Gate access for new members with the rules role and allow reading message history.'));
        }
      });
    await this.checkChannel(this.t('Canal de registros', 'Records channel'), () => adapter.storageChannel(), channel => {
      if (config.recruitersAccessRole &&
          !channel.permissionsFor(config.recruitersAccessRole, false)?.has([P.ViewChannel, P.ReadMessageHistory], false)) {
        throw new Error(this.t('El rol de reclutadores necesita ver el canal y leer el historial.',
          'The recruiter role needs to view the channel and read its history.'));
      }
    });
    if (config.recruitmentChannel) {
      await this.checkChannel(this.t('Canal de avisos', 'Recruitment notifications'), () => adapter.privateChannel(config.recruitmentChannel));
    }
    if (dashboard) {
      await this.check(this.t('Canal de métricas', 'Metrics channel'), () => {
        const target = available.get(dashboard.channelId);
        if (target?.type !== ChannelType.GuildText || !isDashboardReadOnly(target, this.guild.id, this.botId)) {
          throw new Error(this.t('Revisa el modo de solo lectura con /thgm-dashboard.', 'Review read-only mode with /thgm-dashboard.'));
        }
      });
    }
    await this.checkProtected(state, config, available, dashboard?.channelId);
    await this.check(this.t('Registro de personajes', 'Character registration'), () => {
      if (!this.registration) throw new Error(this.t('Corrige el problema y pulsa Aplicar y publicar en /thgm-configurar.',
        'Resolve the problem and select Apply and publish in /thgm-configurar.'));
      if (this.registration.repo.failed) throw new Error(this.t('La última escritura quedó sin confirmar. Revisa los logs.',
        'The last write was not confirmed. Check the logs.'));
    });
    if (this.registration) {
      await this.checkPanel('rules', rules, ['thgm:accept'], this.t('Panel de reglas', 'Rules panel'));
      await this.checkPanel('registration', registrationChannel, ['thgm:start', 'thgm:list'],
        this.t('Panel de inscripción', 'Registration panel'));
    } else {
      this.lines.push(this.t('ℹ️ Paneles sin verificar hasta que el registro esté activo.',
        'ℹ️ Panels could not be verified while registration is inactive.'));
    }
  }

  async checkProtected(state, config, channels, dashboardId) {
    const protectedIds = state?.protected ?? [];
    if (!protectedIds.length) {
      this.lines.push(this.t('ℹ️ Canales protegidos por el asistente · 0', 'ℹ️ Wizard-protected channels · 0'));
      return;
    }
    const issuesBefore = this.issues;
    const allowed = new Set([this.botId, config.installerId, config.accessRole]);
    for (const id of protectedIds) {
      const channel = channels.get(id);
      await this.check(this.t('Protección', 'Protection') + ` · <#${id}>`, () => {
        if (!channel?.permissionsFor(this.guild.members.me)?.has(P.ViewChannel)) {
          throw new Error(this.t('El bot no puede ver el canal guardado.', 'The bot cannot view the saved channel.'));
        }
        const overwrites = channel.permissionOverwrites.cache;
        const exposed = [...overwrites.values()].some(entry => !allowed.has(entry.id) && entry.allow.has(P.ViewChannel, false));
        if (!overwrites.get(this.guild.id)?.deny.has(P.ViewChannel, false) || exposed) {
          throw new Error(this.t('La visibilidad difiere del plan de protección.', 'Visibility differs from the protection plan.'));
        }
        const writing = id === dashboardId ? [P.ViewChannel] : [P.ViewChannel, P.SendMessages];
        if ([ChannelType.GuildForum, ChannelType.GuildMedia].includes(channel.type)) writing.push(P.SendMessagesInThreads);
        if (!channel.permissionsFor(config.accessRole, false)?.has(writing, false)) {
          throw new Error(id === dashboardId
            ? this.t('El rol de acceso necesita ver el canal.', 'The access role needs permission to view the channel.')
            : this.t('El rol de acceso necesita ver y escribir. Revisa este canal en /thgm-configurar.',
              'The access role needs permission to view and write. Review this channel in /thgm-configurar.'));
        }
      }, { showSuccess: false });
    }
    const count = protectedIds.length - (this.issues - issuesBefore);
    this.lines.push(`${count === protectedIds.length ? '✅' : '⚠️'} ${this.t('Canales protegidos', 'Protected channels')} · ${count}/${protectedIds.length}`);
  }

  async checkPanel(kind, channel, controls, label) {
    if (!channel) return;
    await this.check(label, async () => {
      const id = this.registration.repo.panel(this.guild.id, kind);
      let message;
      if (id) {
        try {
          message = await channel.messages.fetch({ message: id, force: true });
        } catch (error) {
          if (error.code !== 10008) throw error;
        }
      }
      const buttons = message?.components.flatMap(row => row.components ?? [])
        .filter(component => !component.disabled).map(component => component.customId);
      if (message?.author.id !== this.botId || !controls.every(control => buttons?.includes(control))) {
        throw new Error(this.t('Falta el panel vigente o sus botones. Revisa /thgm-panel.',
          'The current panel or its buttons are missing. Check /thgm-panel.'));
      }
    });
  }

  response() {
    const heading = `**${this.t('Diagnóstico de THGM Forever', 'THGM Forever diagnostics')}**`;
    const summary = this.issues
      ? this.t(`Incidencias encontradas · ${this.issues}`, `Issues found · ${this.issues}`)
      : this.t('Todas las comprobaciones del bot pasaron.', 'All bot checks passed.');
    const content = [heading, summary, '', ...this.lines].join('\n');
    const allowedMentions = { parse: [] };
    if (content.length <= 2000) return { content, allowedMentions };
    return { content: heading + '\n' + summary, allowedMentions,
      files: [{ attachment: Buffer.from(content), name: 'thgm-diagnostico.txt' }] };
  }
}

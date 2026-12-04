import { randomUUID } from 'node:crypto';
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, OverwriteType,
  PermissionFlagsBits as P, PermissionsBitField, RESTJSONErrorCodes as DiscordCode, SlashCommandBuilder, escapeMarkdown,
} from 'discord.js';
import { BlizzardError, blizzardRegions, guildSlug } from './blizzard.js';
import { dashboardPayload, isDashboardCard, summarizeRoster, translateDashboard } from './dashboard-card.js';
import { readDashboard, saveDashboard } from './dashboard-state.js';
import { botMessages } from './discord-history.js';
import { botChannelPermissions } from './discord-adapter.js';
import { installerPermissions, permissionSignature } from './installer.js';
import { UserError } from './domain.js';

export const dashboardCommandName = 'thgm-dashboard';
export const dashboardControl = 'thgm:dashboard:';
export const dashboardInterval = 15 * 60 * 1000;
const readonlyPermissions = P.SendMessages | P.SendMessagesInThreads | P.CreatePublicThreads | P.CreatePrivateThreads | P.AddReactions;
const publishPermissions = [...botChannelPermissions, P.AttachFiles];
const overwrites = channel => channel.permissionOverwrites.cache.values();
const permissionNames = [
  [P.ViewChannel, 'Ver canal', 'View Channel'],
  [P.ReadMessageHistory, 'Leer el historial de mensajes', 'Read Message History'],
  [P.SendMessages, 'Enviar mensajes', 'Send Messages'],
  [P.EmbedLinks, 'Insertar enlaces', 'Embed Links'],
  [P.AttachFiles, 'Adjuntar archivos', 'Attach Files'],
  [P.ManageChannels, 'Gestionar canal', 'Manage Channel'],
  [P.ManageRoles, 'Gestionar permisos', 'Manage Permissions'],
];

class DashboardAccessError extends UserError {}

export const dashboardCommand = new SlashCommandBuilder().setName(dashboardCommandName)
  .setDescription('Publicar el dashboard de la hermandad / Publish guild metrics')
  .addChannelOption(option => option.setName('canal').setDescription('Canal de métricas / Metrics channel')
    .addChannelTypes(ChannelType.GuildText).setRequired(true))
  .addStringOption(option => option.setName('region').setDescription('Región de WoW Forever / WoW Forever region')
    .setRequired(true).addChoices(...blizzardRegions.map(value => ({ name: value.toUpperCase(), value }))))
  .addStringOption(option => option.setName('slug').setDescription('Identificador de la hermandad en Blizzard / Blizzard guild slug')
    .setMaxLength(100));

export function dashboardOverwrites(channel, guildId, botId) {
  const entries = new Map([...overwrites(channel)].map(({ id, type, allow, deny }) => [id, {
    id, type, allow: PermissionsBitField.resolve(allow), deny: PermissionsBitField.resolve(deny),
  }]));
  const everyone = entries.get(guildId) ?? { id: guildId, type: OverwriteType.Role, allow: 0n, deny: 0n };
  entries.set(guildId, everyone);
  const bot = entries.get(botId) ?? { id: botId, type: OverwriteType.Member, allow: 0n, deny: 0n };
  entries.set(botId, bot);
  for (const entry of entries.values()) {
    if (entry.id !== botId) entry.allow &= ~readonlyPermissions;
  }
  everyone.deny |= readonlyPermissions;
  bot.allow |= P.SendMessages;
  bot.deny &= ~P.SendMessages;
  return [...entries.values()];
}

export function isDashboardReadOnly(channel, guildId, botId) {
  return permissionSignature(overwrites(channel)) === permissionSignature(dashboardOverwrites(channel, guildId, botId));
}

export class GuildDashboard {
  constructor(installer, blizzard, report) {
    this.installer = installer;
    this.guild = installer.guild;
    this.botId = installer.botId;
    this.blizzard = blizzard;
    this.report = report;
    this.language = 'es';
  }

  t(es, en) { return translateDashboard(this.language, es, en); }

  async checkAccess(work, es, en) {
    try { return await work(); } catch (error) {
      if (![DiscordCode.MissingAccess, DiscordCode.MissingPermissions].includes(error.code)) throw error;
      throw new DashboardAccessError(this.t(es, en));
    }
  }

  async metricsChannel(id) {
    let channel;
    try {
      channel = await this.checkAccess(() => this.guild.channels.fetch(id, { force: true }),
        `El bot no puede abrir <#${id}>. En Editar canal → Permisos, añade al bot **THGM Forever BOT** y permite **Ver canal**.`,
        `The bot cannot open <#${id}>. In Edit Channel → Permissions, add **THGM Forever BOT** and allow **View Channel**.`);
    } catch (error) {
      if (error.code !== DiscordCode.UnknownChannel) throw error;
    }
    if (channel?.type !== ChannelType.GuildText) {
      throw new DashboardAccessError(this.t('Selecciona un canal de texto disponible para las métricas.',
        'Choose an available text channel for metrics.'));
    }
    return channel;
  }

  error(error) {
    switch (error.status) {
      case 'credentials': return this.t('Configura BLIZZARD_CLIENT_ID y BLIZZARD_CLIENT_SECRET en Northflank.',
        'Set BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET in Northflank.');
      case 404: return this.t('Blizzard no encontró la hermandad. Comprueba la región y el identificador «slug».',
        'Blizzard could not find the guild. Check the region and slug.');
      case 401: case 403: return this.t('Blizzard rechazó la autenticación. Revisa las credenciales en Northflank.',
        'Blizzard rejected authentication. Check the credentials in Northflank.');
      case 429: return this.t('Blizzard limitó temporalmente las consultas. Inténtalo más tarde.',
        'Blizzard temporarily rate limited requests. Try again later.');
      default: return this.t('Blizzard no devolvió datos válidos. Inténtalo más tarde.',
        'Blizzard did not return usable data. Try again later.');
    }
  }

  async restore(resources) {
    this.language = resources.language ?? 'es';
    if (this.closed || !this.blizzard?.configured || this.configId === resources.configChannel || !resources.configChannel) return;
    const channel = await this.installer.requirePrivate({ id: resources.configChannel });
    const saved = await readDashboard(channel, this.botId);
    this.configId = channel.id;
    if (saved) this.schedule(saved);
  }

  schedule(settings, refreshNow = true) {
    this.settings = settings;
    if (this.closed || !this.blizzard?.configured) return;
    this.timer ??= setInterval(() => { void this.refresh(); }, dashboardInterval);
    if (refreshNow) void this.refresh();
  }

  async close() {
    this.closed = true;
    clearInterval(this.timer);
    await Promise.allSettled([this.flight]);
  }

  async refresh() {
    if (this.closed || this.flight || this.guild.available === false) return;
    const work = this.update();
    this.flight = work;
    try { await work; } catch (error) {
      this.report('Dashboard', error instanceof BlizzardError ? new Error(this.error(error)) : error);
    } finally { this.flight = null; }
  }

  async update() {
    const target = await this.metricsChannel(this.settings.channelId);
    if (!isDashboardReadOnly(target, this.guild.id, this.botId) ||
        !target.permissionsFor(this.guild.members.me)?.has(publishPermissions)) {
      throw new UserError(this.t('Revisa los permisos del canal con /thgm-dashboard.', 'Review the channel permissions with /thgm-dashboard.'));
    }
    const settings = this.settings;
    const snapshot = await this.snapshot(settings);
    const payload = await dashboardPayload(target.id, settings, snapshot, this.language);
    await this.publish(target, payload, settings);
  }

  async snapshot(settings) {
    const { region, slug, guildId } = settings;
    const [roster, classes] = await Promise.all([
      this.blizzard.roster(region, slug, this.language), this.blizzard.classes(region, this.language),
    ]);
    if (String(roster?.guild?.id) !== guildId) throw new BlizzardError();
    return summarizeRoster(roster, classes, this.language);
  }

  async publish(target, payload, settings) {
    const unrecorded = this.unrecordedCard?.channelId === target.id ? this.unrecordedCard : null;
    const messageId = unrecorded?.messageId ?? settings.messageId;
    const message = await this.checkAccess(() => this.writeCard(target, payload, messageId),
      `Discord bloqueó la publicación en <#${target.id}>. Revisa **Ver canal**, **Leer el historial de mensajes**, **Enviar mensajes**, **Insertar enlaces** y **Adjuntar archivos** para el bot.`,
      `Discord blocked publishing in <#${target.id}>. Check **View Channel**, **Read Message History**, **Send Messages**, **Embed Links** and **Attach Files** for the bot.`);
    if (unrecorded || settings.messageId !== message.id) {
      this.unrecordedCard = { channelId: target.id, messageId: message.id };
      const saved = { ...settings, ...this.unrecordedCard };
      await this.saveSettings(this.configId, saved);
      this.settings = saved;
      this.unrecordedCard = null;
    }
  }

  async writeCard(target, payload, messageId) {
    let message;
    if (messageId) {
      try { message = await target.messages.fetch({ message: messageId, force: true }); } catch (error) {
        if (error.code !== DiscordCode.UnknownMessage) throw error;
        return this.recoverCard(target, payload, messageId);
      }
      if (message?.id !== messageId || message.author?.id !== this.botId) {
        throw new UserError(this.t('Discord no pudo verificar la tarjeta guardada.', 'Discord could not verify the saved card.'));
      }
      await message.edit({ ...payload, attachments: [] });
      return message;
    }
    return this.recoverCard(target, payload, target.id);
  }

  async recoverCard(target, payload, creationNonce) {
    for await (const message of botMessages(target, this.botId, item => isDashboardCard(item, target.id))) {
      await message.edit({ ...payload, attachments: [] });
      return message;
    }
    return target.send({ ...payload, nonce: `d-${creationNonce}`, enforceNonce: true });
  }

  async saveSettings(configId, settings) {
    await this.checkAccess(async () => {
      const configChannel = await this.installer.requirePrivate({ id: configId });
      await saveDashboard(configChannel, settings);
    }, 'Discord bloqueó el guardado en #thgm-config. Ejecuta /thgm-diagnostico para revisar el acceso del bot.',
    'Discord blocked saving to #thgm-config. Run /thgm-diagnostico to check the bot’s access.');
  }

  async authorize(interaction) {
    const authorized = await this.checkAccess(() => this.installer.authorize(interaction.channelId, interaction.user.id),
      'Discord bloqueó el acceso a los canales de instalación. Ejecuta /thgm-diagnostico para revisar #thgm-commands, #thgm-config y #thgm-database.',
      'Discord blocked access to the setup channels. Run /thgm-diagnostico to check #thgm-commands, #thgm-config and #thgm-database.');
    this.language = authorized.state.language ?? 'es';
    if (!authorized.state.ready || authorized.state.pendingPlan) {
      throw new UserError(this.t('Termina primero la configuración con /thgm-configurar.', 'Finish setup with /thgm-configurar first.'));
    }
    return authorized;
  }

  async target(authorized, channelId) {
    const { state, member, configChannel, channel } = authorized;
    const reserved = [channel.id, configChannel.id, state.databaseChannelId, ...Object.values(state.channels ?? {})];
    if (reserved.includes(channelId)) {
      throw new UserError(this.t('Elige un canal de texto dedicado a métricas.', 'Choose a text channel dedicated to metrics.'));
    }
    const me = await this.installer.bot();
    const target = await this.metricsChannel(channelId);
    const botPermissions = target.permissionsFor(me);
    const missing = permissionNames.filter(([flag]) => !botPermissions?.has(flag))
      .map(([, es, en]) => `**${this.t(es, en)}**`).join(', ');
    if (missing) {
      throw new DashboardAccessError(this.t(
        `En <#${channelId}>, abre Editar canal → Permisos y activa estos permisos para **THGM Forever BOT**: ${missing}.`,
        `In <#${channelId}>, open Edit Channel → Permissions and allow these permissions for **THGM Forever BOT**: ${missing}.`));
    }
    if (!target.permissionsFor(member)?.has(installerPermissions)) {
      throw new DashboardAccessError(this.t(`Tu cuenta necesita **Gestionar canal** y **Gestionar permisos** en <#${channelId}>.`,
        `Your account needs **Manage Channel** and **Manage Permissions** in <#${channelId}>.`));
    }
    return target;
  }

  async handle(interaction) {
    const command = interaction.isChatInputCommand();
    if (command) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    else await interaction.deferUpdate();

    if (this.closed || this.flight) return interaction.followUp({ flags: MessageFlags.Ephemeral,
      content: this.t('El dashboard está actualizándose. Inténtalo en un momento.', 'The dashboard is refreshing. Try again shortly.') });
    const work = command ? this.preview(interaction) : this.confirm(interaction);
    this.flight = work;
    try { return await work; } catch (error) {
      if (error instanceof DashboardAccessError) {
        this.report('Acceso al dashboard', error);
        return interaction.editReply({ content: `⚠️ ${error.message}`, components: [], allowedMentions: { parse: [] } });
      }
      if (!(error instanceof BlizzardError)) throw error;
      return interaction.editReply({ content: `⚠️ ${this.error(error)}`, components: [] });
    } finally { this.flight = null; }
  }

  async preview(interaction) {
    this.proposal = null;
    const authorized = await this.authorize(interaction);
    if (!this.blizzard?.configured) throw new BlizzardError('credentials');
    const target = await this.target(authorized, interaction.options.getChannel('canal', true).id);
    const prior = await readDashboard(authorized.configChannel, this.botId);
    if (prior && prior.channelId !== target.id) {
      throw new UserError(this.t(`El dashboard ya está configurado en <#${prior.channelId}>. Selecciona ese canal para actualizarlo.`,
        `The dashboard is already configured in <#${prior.channelId}>. Select that channel to update it.`));
    }
    const region = interaction.options.getString('region', true);
    const configuredName = authorized.state.guildName;
    const override = interaction.options.getString('slug')?.trim();
    if (!override && !configuredName) throw new UserError(this.t('Indica el identificador de la hermandad en la opción slug.',
      'Enter the Blizzard guild identifier in the slug option.'));
    const slug = override || guildSlug(configuredName);
    if (!slug || slug === '.' || slug === '..') throw new UserError(this.t('El identificador de hermandad es inválido.', 'The guild identifier is invalid.'));
    const guild = await this.blizzard.guild(region, slug, this.language);
    if (!Number.isSafeInteger(guild?.id) || guild.id <= 0 || typeof guild?.name !== 'string' || !guild.name.trim()) {
      throw new BlizzardError();
    }
    const resolvedSlug = typeof guild.slug === 'string' && guild.slug.length <= 100 ? guild.slug : slug;
    const settings = { channelId: target.id, region, slug: resolvedSlug || slug, guildId: String(guild.id), name: guild.name.slice(0, 100),
      messageId: prior?.messageId ?? null };
    const snapshot = await this.snapshot(settings);
    const payload = await dashboardPayload(target.id, settings, snapshot, this.language);
    const id = randomUUID();
    const previousPermissions = permissionSignature(overwrites(target));
    const appliedPermissions = permissionSignature(dashboardOverwrites(target, this.guild.id, this.botId));
    if (prior?.permissionRestore) settings.permissionRestore = prior.permissionRestore;
    if (!prior && previousPermissions !== appliedPermissions) {
      settings.permissionRestore = { before: previousPermissions, after: appliedPermissions };
    }
    this.proposal = { id, userId: interaction.user.id, channelId: interaction.channelId, expires: Date.now() + dashboardInterval,
      settings, payload, previousPermissions, configId: authorized.configChannel.id };
    const label = `${escapeMarkdown(settings.name).slice(0, 150)} · ${region.toUpperCase()}`;
    return interaction.editReply({ allowedMentions: { parse: [] },
      content: this.t(`**${label}** · ${snapshot.total} personajes. Se publicará una tarjeta en <#${target.id}>. El canal quedará en modo de solo lectura para los miembros con acceso.`,
        `**${label}** · ${snapshot.total} characters. One card will be published in <#${target.id}>. The channel will be read-only for members with access.`),
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${dashboardControl}apply:${id}`).setStyle(ButtonStyle.Success).setLabel(this.t('Aplicar y publicar', 'Apply and publish')),
        new ButtonBuilder().setCustomId(`${dashboardControl}cancel:${id}`).setStyle(ButtonStyle.Secondary).setLabel(this.t('Cancelar', 'Cancel')),
      )],
    });
  }

  async confirm(interaction) {
    const [, , action, id] = interaction.customId.split(':');
    const plan = this.proposal;
    if (!plan || id !== plan.id || interaction.user.id !== plan.userId || interaction.channelId !== plan.channelId ||
        Date.now() >= plan.expires || !['apply', 'cancel'].includes(action)) {
      return interaction.followUp({ flags: MessageFlags.Ephemeral,
        content: this.t('Abre una vista previa nueva con /thgm-dashboard.', 'Open a new preview with /thgm-dashboard.') });
    }
    this.proposal = null;
    if (action === 'cancel') return interaction.editReply({ content: this.t('Configuración cancelada.', 'Setup cancelled.'),
      embeds: [], components: [], attachments: [] });
    const authorized = await this.authorize(interaction);
    const { settings } = plan;
    const target = await this.target(authorized, settings.channelId);
    if (authorized.configChannel.id !== plan.configId || permissionSignature(overwrites(target)) !== plan.previousPermissions) {
      throw new UserError(this.t('La configuración o los permisos cambiaron. Ejecuta /thgm-dashboard para revisar otra vez.',
        'Setup or permissions changed. Run /thgm-dashboard to review again.'));
    }
    await this.saveSettings(authorized.configChannel.id, settings);
    this.configId = authorized.configChannel.id;
    this.schedule(settings, false);
    if (!isDashboardReadOnly(target, this.guild.id, this.botId)) {
      await this.checkAccess(
        () => target.permissionOverwrites.set(dashboardOverwrites(target, this.guild.id, this.botId), 'THGM: dashboard de solo lectura'),
        `Discord bloqueó el cambio de permisos en <#${target.id}>. Revisa **Gestionar canal** y **Gestionar permisos** para el bot.`,
        `Discord blocked permission changes in <#${target.id}>. Check **Manage Channel** and **Manage Permissions** for the bot.`);
    }
    await this.publish(target, plan.payload, settings);
    return interaction.editReply({ content: this.t(`✅ Dashboard publicado en <#${target.id}>. Se actualiza cada 15 minutos.`,
      `✅ Dashboard published in <#${target.id}>. It refreshes every 15 minutes.`), embeds: [], components: [], attachments: [] });
  }
}

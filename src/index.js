import { Client, Events, GatewayIntentBits, PermissionFlagsBits, SlashCommandBuilder, MessageFlags } from 'discord.js';
import { loadHostConfig } from './config.js';
import { DiscordRepository } from './discord-repository.js';
import { RegistrationService } from './service.js';
import { DiscordAdapter } from './discord-adapter.js';
import { RegistrationUI } from './ui.js';
import { UserError } from './domain.js';
import { DiscordSetup } from './setup.js';
import { Installer, installerPermissions } from './installer.js';
import { SetupUI } from './setup-ui.js';
import { userMessage } from './i18n.js';

const { resources: legacyResources, ...hostConfig } = loadHostConfig();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
const setupCommands = [
  new SlashCommandBuilder().setName('thgm-start').setDescription('Iniciar instalación / Start setup'),
  new SlashCommandBuilder().setName('thgm-configurar').setDescription('Configurar el servidor / Configure server'),
].map(command => command.setDefaultMemberPermissions(installerPermissions));
let guild, installer, setupUI, runtime, timer;
let activation = Promise.resolve();
const commandNames = ['thgm-panel', 'thgm-sync'];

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

function activate(resources, options) {
  const next = activation.then(() => activateRegistration(resources, options));
  activation = next.catch(() => {});
  return next;
}

async function activateRegistration(resources, { publish = false } = {}) {
  const config = { ...hostConfig, ...resources };
  const adapter = new DiscordAdapter(guild, config);
  await adapter.validate();
  if (runtime && runtime.config.storageChannel === resources.storageChannel &&
      runtime.config.commandsChannel === resources.commandsChannel && runtime.config.databaseChannel === resources.databaseChannel) {
    Object.assign(runtime.config, resources);
  } else {
    const getDatabase = config.databaseChannel ? async () => installer.requirePrivate({ id: config.databaseChannel }) : null;
    const getFormer = config.commandsChannel
      ? async () => installer.requirePrivate({ id: config.commandsChannel }, config.installerId)
      : null;
    const repo = new DiscordRepository(() => adapter.storageChannel(), client.user.id, getDatabase, getFormer);
    try {
      const archivedNotice = config.language === 'en' ? 'Event archived in #thgm-database.' : 'Evento archivado en #thgm-database.';
      await repo.restore((message, row) => adapter.replaceLegacyRecord(message, row), archivedNotice);
      if (getDatabase) await adapter.enableRecruiterRecords();
      for (const command of registrationCommands(config)) await guild.commands.create(command.toJSON());
    } catch (error) {
      repo.close();
      throw error;
    }
    const service = new RegistrationService(config, repo, adapter, { status: async () => 'Verificación manual por reclutadores' });
    const ui = new RegistrationUI(config, repo, service, adapter);
    const previousRepo = runtime?.repo;
    clearInterval(timer);
    runtime = { config, repo, service, adapter, ui };
    if (previousRepo) void previousRepo.tail.then(() => previousRepo.close());
    for (const { user } of repo.knownUsers(config.guildId)) repo.queue(config.guildId, user);
    timer = setInterval(() => {
      ui.sweep();
      void service.flush().catch(error => console.error('Cola:', error.message));
    }, 15000);
    void service.flush().catch(error => console.error('Cola inicial:', error.message));
    console.log(`THGM Forever operativo en ${guild.name}`);
  }
  for (const kind of ['rules', 'registration']) {
    const existing = runtime.repo.panel(hostConfig.guildId, kind);
    if (publish || (!legacyResources && !existing)) {
      await runtime.ui.publish(kind);
    } else if (kind === 'rules' && existing) {
      await runtime.ui.publish(kind, { onlyIfChanged: true });
    }
  }
}

client.once(Events.ClientReady, async () => {
  try {
    guild = await client.guilds.fetch(hostConfig.guildId);
    installer = new Installer(guild, client.user.id);
    setupUI = new SetupUI(installer, activate);
    setupUI.busy = true;
    for (const command of setupCommands) await guild.commands.create(command.toJSON());
    console.log(`THGM Forever conectado a ${guild.name} | /thgm-start disponible`);
    try {
      const resources = await installer.load() ?? legacyResources ?? await new DiscordSetup(guild, client.user.id).load();
      if (resources) await activate(resources);
    } catch (error) {
      console.error('Configuración pendiente. Revisa /thgm-configurar:', error.message);
    } finally {
      setupUI.busy = false;
    }
  } catch (error) {
    console.error('Inicio fallido:', error.message);
    client.destroy();
    process.exitCode = 1;
  }
});

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.guildId !== hostConfig.guildId) return;
  const command = interaction.isChatInputCommand();
  const isSetup = command ? setupCommands.some(builder => builder.name === interaction.commandName)
    : interaction.customId?.startsWith('thgm:setup:');
  const ours = command
    ? commandNames.includes(interaction.commandName)
    : interaction.customId?.startsWith('thgm:');
  if (!ours && !isSetup) return;

  try {
    if (isSetup && setupUI) return await setupUI.handle(interaction);
    if (!runtime) throw new UserError('Un administrador debe completar /thgm-configurar.');
    const { config, adapter, ui, service, repo } = runtime;
    if (!command) return await ui.handle(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (interaction.commandName === 'thgm-panel' && config.commandsChannel) {
      await installer.authorize(interaction.channelId, interaction.user.id);
    } else if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      throw new UserError('Este comando requiere Gestionar servidor.');
    }
    if (interaction.commandName === 'thgm-panel') {
      await adapter.validate();
      await ui.publish('rules');
      await ui.publish('registration');
      return await interaction.editReply(ui.t('✅ Paneles publicados o actualizados.', '✅ Panels published or updated.'));
    }
    const user = interaction.options.getUser('usuario') ?? interaction.options.getUser('user', true);
    repo.queue(config.guildId, user.id);
    await service.locked(user.id, () => service.reconcile(user.id));
    return await interaction.editReply(ui.t('✅ Roles y apodo reconciliados.', '✅ Roles and nickname reconciled.'));
  } catch (error) {
    if (!(error instanceof UserError)) console.error('Interacción:', error.message);
    const message = userMessage(isSetup ? setupUI?.session?.installLanguage : runtime?.config.language, error);
    const response = { content: `⚠️ ${message}`, flags: MessageFlags.Ephemeral };
    const deferredReply = command || ['thgm:start', 'thgm:accept'].includes(interaction.customId);
    try {
      if (interaction.deferred && !interaction.replied && deferredReply) {
        await interaction.editReply({ content: response.content, embeds: [], components: [] });
      } else if (interaction.deferred || interaction.replied) {
        await interaction.followUp(response);
      } else {
        await interaction.reply(response);
      }
    } catch (replyError) {
      console.error('Respuesta:', replyError.message);
    }
  }
});
// Revoke derived access when either prerequisite is removed. Avoid feedback loops.
client.on(Events.GuildMemberUpdate, (old, member) => {
  if (!runtime || member.guild.id !== hostConfig.guildId || member.user.bot) return;
  const { config, repo, service } = runtime;
  const changed = [config.rulesRole, config.registeredRole, config.accessRole]
    .some(id => old.roles.cache.has(id) !== member.roles.cache.has(id));
  if (changed) {
    repo.queue(config.guildId, member.id);
    void service.locked(member.id, () => service.reconcile(member.id)).catch(error => console.error('Cambio de roles:', error.message));
  }
});
client.on(Events.GuildMemberAdd, member => {
  if (runtime && member.guild.id === hostConfig.guildId && !member.user.bot) runtime.repo.queue(hostConfig.guildId, member.id);
});
client.on(Events.Error,e=>console.error('Discord:',e.message));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{clearInterval(timer);client.destroy();runtime?.repo.close();process.exit(0);});
client.login(hostConfig.token).catch(e=>{console.error('Autenticación fallida:',e.message);process.exitCode=1;});

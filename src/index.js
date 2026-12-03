import { Client, Events, GatewayIntentBits, PermissionFlagsBits, SlashCommandBuilder, MessageFlags } from 'discord.js';
import { loadHostConfig } from './config.js';
import { DiscordRepository } from './discord-repository.js';
import { RegistrationService } from './service.js';
import { DiscordAdapter } from './discord-adapter.js';
import { RegistrationUI } from './ui.js';
import { UserError } from './domain.js';
import { DiscordSetup } from './setup.js';
import { SetupUI, setupPermissions } from './setup-ui.js';

const { resources: legacyResources, ...hostConfig } = loadHostConfig();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
const setupCommand = new SlashCommandBuilder().setName('thgm-configurar')
  .setDescription('Revisar el servidor e instalar los recursos de THGM Forever')
  .setDefaultMemberPermissions(setupPermissions);
let guild, setupUI, runtime, timer;
let activation = Promise.resolve();
const commands=[new SlashCommandBuilder().setName('thgm-panel').setDescription('Publicar o actualizar los paneles de reglas e inscripción').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),new SlashCommandBuilder().setName('thgm-sync').setDescription('Reconciliar roles y apodo de un miembro').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).addUserOption(o=>o.setName('usuario').setDescription('Miembro que se desea sincronizar').setRequired(true))];

function activate(resources, options) {
  const next = activation.then(() => activateRegistration(resources, options));
  activation = next.catch(() => {});
  return next;
}

async function activateRegistration(resources, { publish = false } = {}) {
  const config = { ...hostConfig, ...resources };
  const adapter = new DiscordAdapter(guild, config);
  await adapter.validate();
  if (runtime) {
    if (runtime.config.storageChannel !== resources.storageChannel) throw new UserError('El canal de registros activo cambió. Conserva el historial para recuperarlo.');
    Object.assign(runtime.config, resources);
  } else {
    const repo = new DiscordRepository(() => adapter.storageChannel(), client.user.id);
    try {
      await repo.restore();
      for (const command of commands) await guild.commands.create(command.toJSON());
    } catch (error) {
      repo.close();
      throw error;
    }
    const service = new RegistrationService(config, repo, adapter, { status: async () => 'Verificación manual por reclutadores' });
    const ui = new RegistrationUI(config, repo, service, adapter);
    runtime = { config, repo, service, adapter, ui };
    for (const { user } of repo.knownUsers(config.guildId)) repo.queue(config.guildId, user);
    timer = setInterval(() => {
      ui.sweep();
      void service.flush().catch(error => console.error('Cola:', error.message));
    }, 15000);
    void service.flush().catch(error => console.error('Cola inicial:', error.message));
    console.log(`THGM Forever operativo en ${guild.name}`);
  }
  for (const kind of ['rules', 'registration']) {
    if (publish || (!legacyResources && !runtime.repo.panel(hostConfig.guildId, kind))) await runtime.ui.publish(kind);
  }
}

client.once(Events.ClientReady, async () => {
  try {
    guild = await client.guilds.fetch(hostConfig.guildId);
    const setup = new DiscordSetup(guild, client.user.id);
    setupUI = new SetupUI(setup, activate, legacyResources);
    await guild.commands.create(setupCommand.toJSON());
    console.log(`THGM Forever conectado a ${guild.name} | /thgm-configurar disponible`);
    try {
      const resources = legacyResources ?? await setup.load();
      if (resources) await activate(resources);
    } catch (error) {
      console.error('Configuración pendiente. Revisa /thgm-configurar:', error.message);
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
  const isSetup = command ? setupCommand.name === interaction.commandName : interaction.customId?.startsWith('thgm:setup:');
  const ours = command
    ? commands.some(builder => builder.name === interaction.commandName)
    : interaction.customId?.startsWith('thgm:');
  if (!ours && !isSetup) return;

  try {
    if (isSetup && setupUI) return await setupUI.handle(interaction);
    if (!runtime) throw new UserError('Un administrador debe completar /thgm-configurar.');
    const { config, adapter, ui, service, repo } = runtime;
    if (!command) return await ui.handle(interaction);
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      throw new UserError('Este comando requiere Gestionar servidor.');
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (interaction.commandName === 'thgm-panel') {
      await adapter.validate();
      await ui.publish('rules');
      await ui.publish('registration');
      return await interaction.editReply('✅ Paneles publicados o actualizados.');
    }
    const user = interaction.options.getUser('usuario', true);
    repo.queue(config.guildId, user.id);
    await service.locked(user.id, () => service.reconcile(user.id));
    return await interaction.editReply('✅ Roles y apodo reconciliados.');
  } catch (error) {
    if (!(error instanceof UserError)) console.error('Interacción:', error.message);
    const message = error instanceof UserError ? error.message : 'Ocurrió un error. Consulta a un administrador si persiste.';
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

import { randomUUID } from 'node:crypto';
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
  PermissionFlagsBits as P, SlashCommandBuilder,
} from 'discord.js';
import { UserError } from './domain.js';
import { installerPermissions, permissionSignature, protectedPermissions } from './installer.js';
import { readDashboard } from './dashboard-state.js';

export const uninstallCommandName = 'thgm-desinstalar';
export const uninstallControl = 'thgm:uninstall:';
export const uninstallCommand = new SlashCommandBuilder().setName(uninstallCommandName)
  .setDescription('Revertir la configuración o retirar el bot / Restore permissions or remove the bot')
  .setDefaultMemberPermissions(P.ManageGuild)
  .addSubcommand(option => option.setName('revertir').setDescription('Pausar la instalación y restaurar los permisos recuperables'))
  .addSubcommand(option => option.setName('retirar').setDescription('Retirar el bot de este servidor'));

const reason = 'THGM Forever: reversión confirmada';
const permissionsRequired = installerPermissions | P.ViewChannel;
const snowflake = /^\d{17,20}$/;
const noMentions = { parse: [] };

function readPermissions(signature) {
  if (signature === '') return [];
  const entries = new Map();
  for (const field of signature.split('|')) {
    const match = /^(\d{17,20}):([01]):(\d+):(\d+)$/.exec(field);
    if (!match || entries.has(match[1])) throw new UserError('La copia de permisos es inválida.');
    const [, id, type, allow, deny] = match;
    entries.set(id, { id, type: Number(type), allow: BigInt(allow), deny: BigInt(deny) });
  }
  return [...entries.values()];
}

function permissionDifference(first, second) {
  return (first.allow ^ second.allow) | (first.deny ^ second.deny);
}

function mergeRestoration(snapshot, signature) {
  const byId = value => new Map(readPermissions(value).map(entry => [entry.id, entry]));
  const before = byId(snapshot.before);
  const applied = byId(snapshot.after);
  const current = byId(signature);
  const inherited = { allow: 0n, deny: 0n };
  let conflict = false;
  for (const id of new Set([...before.keys(), ...applied.keys()])) {
    const old = before.get(id) ?? inherited;
    const installed = applied.get(id) ?? inherited;
    const now = current.get(id) ?? inherited;
    const changed = permissionDifference(old, installed);
    if (!changed) continue;
    const type = (before.get(id) ?? applied.get(id)).type;
    if (now !== inherited && now.type !== type) {
      conflict = true;
      continue;
    }
    const diverged = permissionDifference(now, installed);
    const restore = changed & ~diverged;
    if ((changed & diverged & permissionDifference(now, old)) !== 0n) conflict = true;
    if (restore) current.set(id, {
      id, type,
      allow: (now.allow & ~restore) | (old.allow & restore),
      deny: (now.deny & ~restore) | (old.deny & restore),
    });
  }
  return { target: permissionSignature(current.values()), conflict };
}

function protectionHistory(states, installerId) {
  let pending;
  const completed = new Map();
  for (const state of states) {
    if (state.installerId !== installerId) continue;
    if (state.pendingPlan) {
      pending = state;
      continue;
    }
    const role = state.roles?.accessRole;
    if (state.ready && pending && snowflake.test(role) && pending.roles?.accessRole === role) {
      for (const [id, before] of Object.entries(pending.pendingPlan.targets ?? {})) {
        if (!snowflake.test(id) || !state.protected?.includes(id) || typeof before !== 'string') continue;
        if (!completed.has(id)) completed.set(id, []);
        completed.get(id).push({ before, role, allowWriting: pending.pendingPlan.allowWriting === true });
      }
    }
    pending = null;
  }
  return completed;
}

function protectionRestore(steps, channel, guildId, botId, installerId) {
  if (!steps?.length) return null;
  let previous;
  for (const { before, role, allowWriting } of steps) {
    if (previous !== undefined && before !== previous && before !== steps[0].before) return null;
    const original = { type: channel.type, permissionOverwrites: { cache: readPermissions(before) } };
    previous = permissionSignature(protectedPermissions(original, guildId, botId, installerId, role, allowWriting));
  }
  return { before: steps[0].before, after: previous };
}

export class GuildUninstall {
  constructor(installer, suspend, report) {
    this.installer = installer;
    this.guild = installer.guild;
    this.suspend = suspend;
    this.report = report;
    this.plan = null;
  }

  t(es, en) { return this.language === 'en' ? en : es; }

  async actor(userId) {
    const member = await this.installer.adapter.member(userId);
    if (!member || member.user?.bot || !member.permissions.has(P.ManageGuild)) {
      throw new UserError('Necesitas Gestionar servidor para usar este comando.');
    }
    return member;
  }

  async configuration(member) {
    const channels = await this.guild.channels.fetch();
    const commands = await this.installer.commands(channels);
    if (!commands) return null;
    const storage = await this.installer.internalStorage(commands, { available: channels });
    const state = await this.installer.read(storage.configChannel);
    if (!state || state.configChannelId !== storage.configChannel.id || state.databaseChannelId !== storage.databaseChannel?.id) {
      return null;
    }
    if (member.id !== this.guild.ownerId && (member.id !== state.installerId ||
        !member.roles.cache.has(state.installerRole) || !member.permissions.has(installerPermissions))) {
      throw new UserError('La reversión requiere al propietario o al instalador con Gestionar canales y Gestionar roles.');
    }
    return { state, configChannel: storage.configChannel, commands: await this.installer.requirePrivate(commands, state.installerId) };
  }

  async channel(id, member, bot) {
    const channel = await this.guild.channels.fetch(id, { force: true });
    if (!channel?.permissionOverwrites || (channel.guildId && channel.guildId !== this.guild.id) ||
        !channel.permissionsFor(member)?.has(permissionsRequired) || !channel.permissionsFor(bot)?.has(permissionsRequired)) {
      throw new UserError('El canal ya no está disponible con los permisos requeridos.');
    }
    return channel;
  }

  async preview(member) {
    const installation = await this.configuration(member);
    if (!installation) return null;
    const { commands, configChannel, state } = installation;
    this.language = state.language ?? this.language;
    const history = protectionHistory(await this.installer.history(commands, configChannel), state.installerId);
    const dashboard = await readDashboard(configChannel, this.installer.botId);
    const pending = new Set(Object.keys(state.pendingPlan?.targets ?? {}));
    const excluded = new Set([commands.id, configChannel.id, state.databaseChannelId, ...Object.values(state.channels ?? {})]);
    const ids = new Set([...(state.protected ?? []), ...pending, ...(dashboard ? [dashboard.channelId] : [])]);
    const bot = await this.guild.members.fetchMe({ force: true });
    const actions = [];
    const alreadyRestored = [];
    const lines = [];
    for (const id of ids) {
      if (!snowflake.test(id) || excluded.has(id)) continue;
      try {
        const channel = await this.channel(id, member, bot);
        const protection = protectionRestore(history.get(id), channel, this.guild.id, this.installer.botId, state.installerId);
        let snapshot = protection;
        if (dashboard?.channelId === id) {
          snapshot = dashboard.permissionRestore;
          if (history.has(id)) snapshot = snapshot && protection?.after === snapshot.before
            ? { before: protection.before, after: snapshot.after } : null;
        }
        const current = permissionSignature(channel.permissionOverwrites.cache.values());
        if (pending.has(id) || !snapshot || typeof snapshot.before !== 'string' || typeof snapshot.after !== 'string') {
          lines.push(this.line(channel, 'revisión manual, historial incompleto o cambios superpuestos.',
            'manual review, incomplete history or overlapping changes.'));
          continue;
        }
        const { target, conflict } = mergeRestoration(snapshot, current);
        const action = { id, name: channel.name, current, target, conflict };
        if (current !== target) {
          actions.push(action);
          lines.push(conflict
            ? this.line(channel, 'restaurar los permisos verificables. Algunos requieren revisión manual.',
              'restore verifiable permissions. Some require manual review.')
            : this.line(channel, 'restaurar los cambios de THGM.', 'restore the changes made by THGM.'));
        } else if (conflict) {
          lines.push(this.line(channel, 'revisión manual, un permiso difiere del anterior y del que aplicó THGM.',
            'manual review, a permission differs from both its previous state and the one applied by THGM.'));
        } else {
          alreadyRestored.push(action);
          lines.push(this.line(channel, 'los cambios de THGM ya están revertidos.', 'the changes made by THGM are already reverted.'));
        }
      } catch (error) {
        this.report('Vista previa de reversión', error);
        lines.push(this.line({ id }, 'revisión manual, no se pudo verificar el canal.', 'manual review, the channel could not be verified.'));
      }
    }
    return { actions, alreadyRestored, lines, suspended: state.suspended, configId: configChannel.id, stateSignature: JSON.stringify(state) };
  }

  async restore(member, plan) {
    const installation = await this.configuration(member);
    if (!installation || plan.configId !== installation.configChannel.id ||
        plan.stateSignature !== JSON.stringify(installation.state)) {
      throw new UserError('Cambió la configuración. Abre una vista previa nueva.');
    }
    await this.suspend();
    const { state, configChannel } = installation;
    if (!state.suspended) {
      state.suspended = true;
      await this.installer.save(configChannel, state);
    }
    const bot = await this.guild.members.fetchMe({ force: true });
    const results = [];
    const restored = new Set();
    for (const action of [...plan.actions, ...plan.alreadyRestored]) {
      const { id, current: expected, target, conflict } = action;
      try {
        const channel = await this.channel(id, member, bot);
        const current = permissionSignature(channel.permissionOverwrites.cache.values());
        if (current === expected && current !== target) await channel.permissionOverwrites.set(readPermissions(target), reason);
        if (current === expected || current === target) {
          if (!conflict) restored.add(id);
          results.push(conflict
            ? this.line(channel, 'permisos verificables restaurados. Quedan permisos para revisión manual.',
              'verifiable permissions restored. Some permissions still require manual review.')
            : this.line(channel, 'cambios de THGM revertidos.', 'changes made by THGM reverted.'));
        } else {
          results.push(this.line(channel, 'revisión manual, los permisos cambiaron después de la vista previa.', 'manual review, permissions changed after the preview.'));
        }
      } catch (error) {
        this.report('Restaurar permisos', error);
        results.push(this.line(action, 'Discord no confirmó la restauración. Ejecuta el comando de nuevo para comprobarlo.',
          'Discord did not confirm the restoration. Run the command again to check.'));
      }
    }
    const protectedIds = state.protected ?? [];
    const remaining = protectedIds.filter(id => !restored.has(id));
    if (remaining.length !== protectedIds.length) await this.installer.save(configChannel, { ...state, protected: remaining });
    return results;
  }

  line({ id, name }, es, en) { return { id, name, text: this.t(es, en) }; }

  details(content, lines) {
    const text = lines.map(line => `• <#${line.id}> · ${line.text}`).join('\n');
    if (content.length + text.length < 1950) return { content: text ? `${content}\n\n${text}` : content, allowedMentions: noMentions };
    const fileText = lines.map(line => `• ${line.name ? `#${line.name} (${line.id})` : line.id} · ${line.text}`).join('\n');
    return { content: `${content}\n\n${this.t('Consulta el detalle adjunto.', 'See the attached details.')}`, allowedMentions: noMentions,
      files: [new AttachmentBuilder(Buffer.from(fileText), { name: 'thgm-reversion.txt' })] };
  }

  async handle(interaction) {
    if (interaction.isChatInputCommand()) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const member = await this.actor(interaction.user.id);
      const operation = interaction.options.getSubcommand();
      const restore = operation === 'revertir' ? await this.preview(member) : null;
      if (operation === 'revertir' && !restore) {
        return interaction.editReply(this.t('Esta instalación no tiene un historial verificable para revertir. Puedes usar `/thgm-desinstalar retirar`.',
          'This setup has no verifiable history to restore. You can use `/thgm-desinstalar retirar`.'));
      }
      if (restore && !restore.actions.length && !(restore.suspended && restore.alreadyRestored.length)) {
        this.plan = null;
        return interaction.editReply(this.details(this.t('No hay cambios verificables para restaurar. Revisa el detalle.',
          'There are no verifiable changes to restore. Review the details.'), restore.lines));
      }
      const id = randomUUID();
      this.plan = { id, operation, restore, userId: member.id, channelId: interaction.channelId, expires: Date.now() + 10 * 60 * 1000 };
      const heading = restore
        ? this.t(`El bot quedará suspendido en este servidor. Se restaurarán los permisos verificables de ${restore.actions.length} canales. Los roles, apodos, canales y su historial se conservan.`,
          `The bot will be suspended in this server. Verifiable permissions will be restored in ${restore.actions.length} channels. Roles, nicknames, channels, and their history are kept.`)
        : this.t('El bot saldrá de este servidor. Los permisos, canales, roles, apodos y registros quedarán como están.',
          'The bot will leave this server. Permissions, channels, roles, nicknames, and records will remain as they are.');
      return interaction.editReply({ ...this.details(heading, restore?.lines ?? []), components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${uninstallControl}apply:${id}`).setStyle(ButtonStyle.Danger)
          .setLabel(restore ? this.t('Confirmar reversión', 'Confirm restoration') : this.t('Confirmar retirada', 'Confirm removal')),
        new ButtonBuilder().setCustomId(`${uninstallControl}cancel:${id}`).setStyle(ButtonStyle.Secondary).setLabel(this.t('Cancelar', 'Cancel')),
      )] });
    }

    const [, , action, id] = interaction.customId.split(':');
    const plan = this.plan;
    if (!interaction.isButton() || !plan || plan.id !== id || plan.userId !== interaction.user.id ||
        plan.channelId !== interaction.channelId || Date.now() >= plan.expires || !['apply', 'cancel'].includes(action)) {
      return interaction.reply({ content: this.t('Abre una vista previa nueva con /thgm-desinstalar.',
        'Open a new preview with /thgm-desinstalar.'), flags: MessageFlags.Ephemeral });
    }
    this.plan = null;
    await interaction.deferUpdate();
    if (action === 'cancel') return interaction.editReply({ content: this.t('Operación cancelada.', 'Operation cancelled.'), components: [], attachments: [] });
    const member = await this.actor(interaction.user.id);
    if (plan.restore) {
      const results = await this.restore(member, plan.restore);
      return interaction.editReply({ ...this.details(this.t('Instalación suspendida. Puedes retirar la aplicación con `/thgm-desinstalar retirar`.',
        'Setup suspended. You can remove the app with `/thgm-desinstalar retirar`.'), results),
        components: [], attachments: [] });
    }
    await interaction.editReply({ content: this.t('Retirando el bot de este servidor.', 'Removing the bot from this server.'), components: [], attachments: [] });
    await this.guild.leave();
  }
}

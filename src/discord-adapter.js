import { createHash } from 'node:crypto';
import { ChannelType, EmbedBuilder, OverwriteType, PermissionFlagsBits as Permissions, escapeMarkdown } from 'discord.js';
import { botMessages } from './discord-history.js';
import { catalogLabel, combatRolesLabel } from './i18n.js';

export const botChannelPermissions = [
  Permissions.ViewChannel, Permissions.SendMessages, Permissions.EmbedLinks, Permissions.ReadMessageHistory,
];
const elevatedPermissions = [
  Permissions.Administrator, Permissions.ManageGuild, Permissions.ManageRoles, Permissions.ManageChannels,
  Permissions.ManageWebhooks, Permissions.ManageNicknames, Permissions.ManageMessages, Permissions.ManageThreads,
  Permissions.ManageEvents, Permissions.ManageGuildExpressions, Permissions.ViewAuditLog,
  Permissions.KickMembers, Permissions.BanMembers, Permissions.ModerateMembers,
  Permissions.MentionEveryone, Permissions.MuteMembers, Permissions.DeafenMembers, Permissions.MoveMembers,
];
/** Discord infrastructure: side effects are isolated from use cases. */
export class DiscordAdapter {
  constructor(guild,config){this.guild=guild;this.config=config;}
  async member(id){try{return await this.guild.members.fetch({user:id,force:true});}catch(e){if(e.code===10007)return null;throw e;}}
  async channel(id, { force = false } = {}) {
    const channel = await this.guild.channels.fetch(id, { force });
    if (!channel?.isTextBased() || !channel.isSendable()) throw new Error(`Canal no disponible: ${id}`);
    return channel;
  }

  async privateChannel(id) {
    const channel = await this.channel(id, { force: true });
    if (channel.type !== ChannelType.GuildText) throw new Error(`Se requiere un canal de texto privado: ${id}`);
    const everyone = channel.permissionOverwrites.cache.get(this.guild.id);
    if (!everyone?.deny.has(Permissions.ViewChannel, false) || everyone.allow.has(Permissions.ViewChannel, false)) {
      throw new Error(`El canal ${id} debe denegar Ver canal a @everyone.`);
    }
    return channel;
  }

  async storageChannel() {
    const channel = await this.privateChannel(this.config.storageChannel);
    const bot = this.guild.members.me;
    const botRole = bot && this.guild.roles.botRoleFor(bot.id);
    for (const overwrite of channel.permissionOverwrites.cache.values()) {
      if (!overwrite.allow.has(Permissions.ViewChannel, false)) continue;
      const isBot = overwrite.type === OverwriteType.Member && overwrite.id === bot?.id;
      const isBotRole = overwrite.type === OverwriteType.Role && overwrite.id === botRole?.id;
      const isRecruiter = this.config.commandsChannel && overwrite.type === OverwriteType.Role &&
        overwrite.id === this.config.recruitersAccessRole;
      if (!isBot && !isBotRole && !isRecruiter) {
        throw new Error(this.config.commandsChannel ? 'El canal de registros solo debe conceder Ver canal al bot y a Reclutadores.'
          : 'El canal de almacenamiento solo debe conceder Ver canal al bot.');
      }
    }
    return channel;
  }

  async enableRecruiterRecords() {
    const channel = await this.storageChannel();
    const id = this.config.recruitersAccessRole;
    await this.validateRole(id);
    const overwrite = channel.permissionOverwrites.cache.get(id);
    if (!overwrite?.allow.has([Permissions.ViewChannel, Permissions.ReadMessageHistory], false)) {
      await channel.permissionOverwrites.edit(id, { ViewChannel: true, ReadMessageHistory: true }, {
        type: OverwriteType.Role, reason: 'THGM: acceso a fichas de personajes',
      });
    }
  }

  async validateRole(id) {
    const role = id ? await this.guild.roles.fetch(id, { force: true }) : null;
    const me = this.guild.members.me;
    if (!role) throw new Error(`Rol no gestionable: ${id ?? 'sin ID'}. Falta el rol guardado.`);
    if (id === this.guild.id || role.managed || !me) {
      throw new Error(`Rol no gestionable: ${id}. Revisa la jerarquía del bot.`);
    }
    if (role.comparePositionTo(me.roles.highest) >= 0) {
      throw new Error(`Rol no gestionable: ${role.name} (${id}). Coloca THGM Forever BOT por encima de este rol.`);
    }
    if (role.permissions.any(elevatedPermissions)) throw new Error(`El rol de acceso ${id} tiene permisos elevados.`);
    return role;
  }

  async validate() {
    const me = await this.guild.members.fetchMe({ force: true });
    if (me.permissions.has(Permissions.Administrator)) throw new Error('Quita el permiso Administrador del bot.');
    if (!me.permissions.has([Permissions.ManageRoles, Permissions.ManageNicknames])) {
      throw new Error('El bot requiere Gestionar roles y Gestionar apodos.');
    }
    for (const id of [this.config.rulesRole, this.config.registeredRole, this.config.accessRole]) {
      await this.validateRole(id);
    }
    const channels = [
      await this.channel(this.config.rulesChannel, { force: true }),
      await this.channel(this.config.registrationChannel, { force: true }),
      await this.storageChannel(),
    ];
    if (this.config.recruitmentChannel) channels.push(await this.privateChannel(this.config.recruitmentChannel));
    for (const channel of channels) {
      if (!channel.permissionsFor(me)?.has(botChannelPermissions)) {
        throw new Error(`Permisos insuficientes en canal ${channel.id}`);
      }
    }
    if (this.config.recruiterRole && !await this.guild.roles.fetch(this.config.recruiterRole)) {
      throw new Error('Rol de reclutadores inexistente.');
    }
  }

  async grantRole(member, id, reason) {
    if (member.roles.cache.has(id)) return;
    await this.validateRole(id);
    await member.roles.add(id, reason);
  }

  grantRules(member) {
    return this.grantRole(member, this.config.rulesRole, 'THGM: aceptación explícita de reglas');
  }
  async setAccess(m,allowed,registered){const c=this.config; // Remove access first when the conjunction fails.
    if(!allowed&&m.roles.cache.has(c.accessRole))await m.roles.remove(c.accessRole,'THGM: requisitos incompletos');
    if(registered)await this.grantRole(m,c.registeredRole,'THGM: personaje registrado');
    if(!registered&&m.roles.cache.has(c.registeredRole))await m.roles.remove(c.registeredRole,'THGM: sin personaje registrado');
    if(allowed)await this.grantRole(m,c.accessRole,'THGM: reglas y personaje');
  }
  async setNickname(member, value) {
    if (member.nickname === value) return true;
    if (!member.manageable) return false;
    await member.setNickname(value, 'THGM: personaje principal');
    return true;
  }
  characterCard(row, status) {
    const english = this.config.language === 'en';
    const label = value => catalogLabel(this.config.language, value);
    const professions = JSON.parse(row.professions).map(label).join(', ');
    const embed = new EmbedBuilder()
      .setColor(0xB43C35)
      .setTitle(row.name)
      .setDescription(english ? `Discord member <@${row.user}>` : `Miembro de Discord <@${row.user}>`)
      .addFields(
        { name: english ? 'Base name' : 'Nombre base', value: escapeMarkdown(row.base || '—') },
        { name: english ? 'Race / class' : 'Raza / clase', value: `${label(row.race)} / ${label(row.class_name)}`, inline: true },
        { name: english ? 'Combat roles' : 'Funciones', inline: true,
          value: combatRolesLabel(this.config.language, row.combat_role, row.secondary_combat_role) },
        { name: english ? 'Professions' : 'Profesiones', value: professions || (english ? 'None' : 'Ninguna') },
      )
      .setFooter({ text: english ? `Record #${row.id}` : `Registro #${row.id}` })
      .setTimestamp(new Date(row.created_at));
    if (!this.config.commandsChannel) {
      embed.setTitle('Nuevo personaje registrado')
        .setDescription(`Usuario: <@${row.user}>\nPersonaje: **${row.name}**\nEstado: pendiente de seguimiento por reclutadores`)
        .setFooter({ text: `THGM • registro #${row.id}` })
        .addFields(
          { name: 'Tipo', value: row.is_main ? 'Principal' : 'Secundario', inline: true },
          { name: 'Consulta WoW', value: status },
        );
    }
    return embed;
  }

  async replaceLegacyRecord(message, row) {
    const allowedMentions = { parse: [] };
    await message.edit(row
      ? { content: '', embeds: [this.characterCard(row)], allowedMentions }
      : { content: this.config.language === 'en' ? 'Character history updated.' : 'Se actualizó el historial de personajes.', allowedMentions });
  }

  async report(row, status) {
    const embed = this.characterCard(row, status);
    const channel = this.config.commandsChannel ? await this.storageChannel() : await this.privateChannel(this.config.recruitmentChannel);
    const role = this.config.commandsChannel ? null : this.config.recruiterRole;
    const payload = { content: role ? `<@&${role}>` : undefined, embeds: [embed],
      allowedMentions: { parse: [], roles: role ? [role] : [] } };
    if (!this.config.commandsChannel && row.revision === 0) {
      const message = await channel.send(payload);
      if (this.recordCards?.channelId === channel.id) this.recordCards.cards.set(String(row.id), message.id);
      return;
    }
    if (this.recordCards?.channelId !== channel.id) {
      const cards = new Map();
      for await (const message of botMessages(channel, this.guild.members.me.id, '')) {
        for (const entry of message.embeds) {
          const id = /^(?:Registro|Record|THGM • registro) #(\d+)$/.exec(entry.footer?.text)?.[1];
          if (id && !cards.has(id)) cards.set(id, message.id);
        }
      }
      this.recordCards = { channelId: channel.id, cards };
    }
    const id = String(row.id);
    const { cards } = this.recordCards;
    const previous = cards.get(id);
    if (previous) {
      try {
        await channel.messages.edit(previous, { embeds: [embed], allowedMentions: { parse: [] } });
        return;
      } catch (error) {
        if (error.code !== 10008) throw error;
        cards.delete(id);
      }
    }
    const nonce = createHash('sha256').update(`record:${channel.id}:${id}:${row.revision}`).digest('hex').slice(0, 25);
    try {
      const message = await channel.send({ ...payload, nonce, enforceNonce: true });
      cards.set(id, message.id);
    } catch (error) {
      this.recordCards = null;
      throw error;
    }
  }
}

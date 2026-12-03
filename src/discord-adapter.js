import { ChannelType, EmbedBuilder, OverwriteType, PermissionFlagsBits as Permissions } from 'discord.js';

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
      if (!isBot && !isBotRole) throw new Error('El canal de almacenamiento solo debe conceder Ver canal al bot.');
    }
    return channel;
  }

  async validateRole(id) {
    const role = await this.guild.roles.fetch(id, { force: true });
    const me = this.guild.members.me;
    if (!role || id === this.guild.id || role.managed || !me || role.comparePositionTo(me.roles.highest) >= 0) {
      throw new Error(`Rol no gestionable: ${id}. Revisa la jerarquía del bot.`);
    }
    if (role.permissions.any(elevatedPermissions)) throw new Error(`El rol de acceso ${id} tiene permisos elevados.`);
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
  async setNickname(m,value){if(m.nickname===value)return;if(!m.manageable)throw new Error('No se puede cambiar el apodo (propietario o jerarquía superior).');await m.setNickname(value,'THGM: personaje principal');}
  async report(row,status){const ch=await this.privateChannel(this.config.recruitmentChannel);const role=this.config.recruiterRole;const embed=new EmbedBuilder().setColor(0xB43C35).setTitle('Nuevo personaje registrado').setDescription(`Usuario: <@${row.user}>\nPersonaje: **${row.name}**\nEstado: pendiente de seguimiento por reclutadores`).addFields({name:'Raza / clase',value:`${row.race} / ${row.class_name}`,inline:true},{name:'Función',value:row.combat_role,inline:true},{name:'Profesiones',value:JSON.parse(row.professions).join(', ')||'Ninguna'},{name:'Tipo',value:row.is_main?'Principal':'Secundario',inline:true},{name:'Consulta WoW',value:status}).setFooter({text:`THGM • registro #${row.id}`}).setTimestamp(new Date(row.created_at));await ch.send({content:role?`<@&${role}>`:undefined,embeds:[embed],allowedMentions:{parse:[],roles:role?[role]:[]}});}
}

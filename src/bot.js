import { Events } from 'discord.js';
import { BlizzardClient } from './blizzard.js';
import { GuildRuntime } from './guild-runtime.js';

export function attachBot(client, { guildId: legacyGuildId, resources, guildName, faction, catalog, blizzard }) {
  const blizzardClient = new BlizzardClient(blizzard);
  const guilds = new Map();
  const leaving = new Map();
  let stopped = false;

  function connect(guild) {
    if (stopped || !client.user || guild.available === false) return;
    const existing = guilds.get(guild.id);
    if (existing) return existing.ready;
    const closing = leaving.get(guild.id);
    if (closing) {
      return closing.then(() => {
        const current = client.guilds.cache.get(guild.id);
        if (current) return connect(current);
      });
    }
    const legacyResources = guild.id === legacyGuildId ? resources : null;
    const runtime = new GuildRuntime(guild, client.user.id, { guildName, faction, catalog }, legacyResources, blizzardClient);
    const ready = runtime.initialize();
    guilds.set(guild.id, { runtime, ready });
    return ready;
  }

  function disconnect(guild) {
    const connected = guilds.get(guild.id);
    if (!connected) return;
    guilds.delete(guild.id);
    const closing = Promise.allSettled([connected.ready,
      connected.runtime.close().catch(error => connected.runtime.report('Cerrar servidor', error))])
      .finally(() => leaving.delete(guild.id));
    leaving.set(guild.id, closing);
    return closing;
  }

  client.once(Events.ClientReady, () => {
    console.log('THGM Forever conectado a Discord');
    return Promise.all([...client.guilds.cache.values()].map(connect));
  });
  client.on(Events.GuildCreate, connect);
  client.on(Events.GuildAvailable, connect);
  client.on(Events.GuildDelete, disconnect);
  client.on(Events.InteractionCreate, interaction => guilds.get(interaction.guildId)?.runtime.handleInteraction(interaction));
  client.on(Events.GuildMemberAdd, member => guilds.get(member.guild.id)?.runtime.memberAdded(member));
  client.on(Events.GuildMemberUpdate, (old, member) => guilds.get(member.guild.id)?.runtime.memberUpdated(old, member));
  client.on(Events.Error, error => console.error('Discord:', error.message));

  return async function stop() {
    stopped = true;
    for (const { runtime } of guilds.values()) disconnect(runtime.guild);
    await Promise.all(leaving.values());
  };
}

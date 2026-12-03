import { Client, GatewayIntentBits } from 'discord.js';
import { attachBot } from './bot.js';
import { loadHostConfig } from './config.js';

const config = loadHostConfig();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
const stop = attachBot(client, config);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    void stop().finally(() => client.destroy()).catch(error => console.error('Cierre del bot:', error.message));
  });
}

client.login(config.token).catch(error => {
  console.error('Autenticación fallida:', error.message);
  process.exitCode = 1;
});

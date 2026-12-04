import { botMessages } from './discord-history.js';

const prefix = 'THGM-DASHBOARD/1\n';

export async function readDashboard(channel, botId) {
  for await (const message of botMessages(channel, botId, prefix)) return JSON.parse(message.content.slice(prefix.length));
  return null;
}

export function saveDashboard(channel, settings) {
  return channel.send({ content: prefix + JSON.stringify(settings), allowedMentions: { parse: [] } });
}

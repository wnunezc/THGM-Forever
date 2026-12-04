import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { BlizzardError } from './blizzard.js';

export const translateDashboard = (language, es, en) => language === 'en' ? en : es;

export function summarizeRoster(roster, classNames, language) {
  if (!Array.isArray(roster?.members)) throw new BlizzardError();
  const levels = [0, 0, 0, 0];
  const classes = new Map();
  for (const member of roster.members) {
    const character = member?.character;
    const level = character?.level;
    const id = character?.playable_class?.id;
    if (!Number.isInteger(level) || level < 1 || level > 60 || !Number.isInteger(id) || id < 1) {
      throw new BlizzardError();
    }
    levels[Math.floor(level / 20)]++;
    classes.set(id, (classes.get(id) ?? 0) + 1);
  }
  const unknown = translateDashboard(language, 'Clase', 'Class');
  return {
    total: roster.members.length,
    maxLevel: levels[3],
    classes: [...classes].sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([id, count]) => [classNames.get(id) || `${unknown} ${id}`, count]),
    levels: ['1–19', '20–39', '40–59', '60'].map((label, i) => [label, levels[i]]),
  };
}

const xml = value => String(value).replace(/[\p{Cc}<>&]/gu, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[char] ?? '');
const chartName = channelId => `thgm-guild-${channelId}.png`;
const percentage = (count, total) => total ? Math.round(count * 100 / total) : 0;

function chartSeries(title, rows, total, y, color) {
  return `<text x="32" y="${y}" font-size="25" font-weight="700">${xml(title)}</text>` + rows.map(([label, count], i) => {
    const top = y + 20 + i * 34;
    return `<text x="32" y="${top + 18}" font-size="19">${xml(String(label).slice(0, 24))}</text>
      <rect x="295" y="${top + 2}" width="365" height="20" rx="5" fill="#343b4d"/>
      <rect x="295" y="${top + 2}" width="${Math.round(365 * count / Math.max(1, total))}" height="20" rx="5" fill="${color}"/>
      <text x="832" y="${top + 18}" text-anchor="end" font-size="18">${count} · ${percentage(count, total)}%</text>`;
  }).join('');
}

export async function dashboardPayload(channelId, guild, snapshot, language) {
  const { Resvg } = await import('@resvg/resvg-js');
  const t = (es, en) => translateDashboard(language, es, en);
  const { total, maxLevel, levels, classes } = snapshot;
  const y = 100 + classes.length * 34;
  const height = y + 174;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="864" height="${height}">
    <rect width="864" height="${height}" rx="18" fill="#1d2230"/>
    <g fill="#f1f3fa" font-family="sans-serif">
      ${chartSeries(t('Personajes por clase', 'Characters by class'), classes, total, 46, '#79aafc')}
      ${chartSeries(t('Personajes por nivel', 'Characters by level'), levels, total, y, '#59cda2')}
    </g></svg>`;
  const png = new Resvg(svg, { font: { defaultFontFamily: process.platform === 'win32' ? 'Arial' : 'DejaVu Sans' } })
    .render().asPng();
  const filename = chartName(channelId);
  const summary = t(`**${total}** personajes · **${maxLevel}** de nivel 60 (${percentage(maxLevel, total)}%)`,
    `**${total}** characters · **${maxLevel}** at level 60 (${percentage(maxLevel, total)}%)`);
  const breakdown = [...classes, ...levels].map(([label, count]) => `${label} ${count}`).join(', ').slice(0, 650);
  return {
    embeds: [new EmbedBuilder().setColor(0x79aafc)
      .setTitle(`${escapeMarkdown(guild.name).slice(0, 160)} · ${t('Métricas de la hermandad', 'Guild metrics')}`)
      .setDescription(summary).setImage(`attachment://${filename}`)
      .setFooter({ text: t('Última consulta correcta a Blizzard', 'Last successful Blizzard refresh') }).setTimestamp()],
    files: [{ attachment: png, name: filename, description: breakdown }],
    allowedMentions: { parse: [] },
  };
}

export function isDashboardCard(message, channelId) {
  return Boolean(message?.attachments && [...message.attachments.values()].some(file => file.name === chartName(channelId)));
}

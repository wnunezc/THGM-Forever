import { existsSync } from 'node:fs';
import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { BlizzardError } from './blizzard.js';

export const translateDashboard = (language, es, en) => language === 'en' ? en : es;

export function summarizeRoster(roster, classNames, language) {
  if (!Array.isArray(roster?.members)) throw new BlizzardError();
  const levels = [0, 0, 0, 0];
  const classes = new Map();
  let levelSum = 0;
  for (const member of roster.members) {
    const character = member?.character;
    const level = character?.level;
    const id = character?.playable_class?.id;
    if (!Number.isInteger(level) || level < 1 || level > 60 || !Number.isInteger(id) || id < 1) {
      throw new BlizzardError();
    }
    levels[Math.floor(level / 20)]++;
    levelSum += level;
    classes.set(id, (classes.get(id) ?? 0) + 1);
  }
  const unknown = translateDashboard(language, 'Clase', 'Class');
  return {
    total: roster.members.length,
    maxLevel: levels[3],
    averageLevel: roster.members.length ? levelSum / roster.members.length : null,
    classes: [...classes].sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([id, count]) => [classNames.get(id) || `${unknown} ${id}`, count]),
    levels: ['1–19', '20–39', '40–59', '60'].map((label, i) => [label, levels[i]]),
  };
}

const xml = value => String(value).replace(/[\p{Cc}<>&]/gu, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[char] ?? '');
const chartName = channelId => `thgm-guild-${channelId}.png`;
const percentage = (count, total) => total ? Math.round(count * 100 / total) : 0;
const cardCopy = {
  es: { title: 'Métricas de la hermandad', footer: 'Última consulta correcta a Blizzard' },
  en: { title: 'Guild metrics', footer: 'Last successful Blizzard refresh' },
};

function chartFont() {
  const family = process.platform === 'win32' ? 'Arial' : 'DejaVu Sans';
  const fontFiles = ['/usr/share/fonts/truetype/dejavu', '/usr/share/fonts/TTF']
    .map(directory => [`${directory}/DejaVuSans.ttf`, `${directory}/DejaVuSans-Bold.ttf`])
    .find(files => files.every(file => existsSync(file)));
  return { defaultFontFamily: family, sansSerifFamily: family, loadSystemFonts: !fontFiles, fontFiles };
}

function chartSeries(title, rows, total, y, color) {
  return `<text x="28" y="${y}" font-size="30" font-weight="700">${xml(title)}</text>` + rows.map(([label, count], i) => {
    const top = y + 18 + i * 38;
    return `<text x="28" y="${top + 22}" font-size="23">${xml(String(label).slice(0, 22))}</text>
      <rect x="246" y="${top + 4}" width="295" height="20" rx="5" fill="#343b4d"/>
      <rect x="246" y="${top + 4}" width="${Math.round(295 * count / Math.max(1, total))}" height="20" rx="5" fill="${color}"/>
      <text x="692" y="${top + 22}" text-anchor="end" font-size="22">${count} · ${percentage(count, total)}%</text>`;
  }).join('');
}

export async function dashboardPayload(channelId, guild, snapshot, language) {
  const { Resvg } = await import('@resvg/resvg-js');
  const t = (es, en) => translateDashboard(language, es, en);
  const copy = cardCopy[language] ?? cardCopy.es;
  const { total, maxLevel, averageLevel, levels, classes } = snapshot;
  const sectionY = 95 + classes.length * 38;
  const height = sectionY + 182;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="${height}">
    <rect width="720" height="${height}" rx="18" fill="#1d2230"/>
    <path d="M28 ${sectionY - 34}h664" stroke="#343b4d"/>
    <g fill="#f1f3fa" font-family="sans-serif">
      ${chartSeries(t('Personajes por clase', 'Characters by class'), classes, total, 46, '#79aafc')}
      ${chartSeries(t('Personajes por nivel', 'Characters by level'), levels, total, sectionY, '#59cda2')}
    </g></svg>`;
  const png = new Resvg(svg, { font: chartFont() }).render().asPng();
  const filename = chartName(channelId);
  const summary = t(`**${total}** personajes · **${maxLevel}** de nivel 60 (${percentage(maxLevel, total)}%)`,
    `**${total}** characters · **${maxLevel}** at level 60 (${percentage(maxLevel, total)}%)`);
  const average = averageLevel === null ? '—' : new Intl.NumberFormat(t('es', 'en-US'), { maximumFractionDigits: 1 }).format(averageLevel);
  const breakdown = [...classes, ...levels].map(([label, count]) => `${label} ${count}`).join(', ').slice(0, 650);
  return {
    embeds: [new EmbedBuilder().setColor(0x79aafc)
      .setTitle(`${escapeMarkdown(guild.name).slice(0, 160)} · ${copy.title}`)
      .setDescription(summary).setImage(`attachment://${filename}`)
      .addFields(
        { name: t('Nivel promedio', 'Average level'), value: average, inline: true },
        { name: t('Clases representadas', 'Classes represented'), value: String(classes.length), inline: true },
      )
      .setFooter({ text: copy.footer }).setTimestamp()],
    files: [{ attachment: png, name: filename, description: breakdown }],
    allowedMentions: { parse: [] },
  };
}

export function isDashboardCard(message, channelId) {
  return message.embeds?.some(embed => Object.values(cardCopy).some(({ title, footer }) =>
    embed.title?.endsWith(` · ${title}`) && embed.footer?.text === footer)) ||
    Boolean(message.attachments && [...message.attachments.values()].some(file => file.name === chartName(channelId)));
}

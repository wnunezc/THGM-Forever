export async function* botMessages(channel, botId, prefixOrMatch) {
  const matches = typeof prefixOrMatch === 'function' ? prefixOrMatch : message => message.content.startsWith(prefixOrMatch);
  const pageSize = 100;
  let before;
  for (;;) {
    const page = await channel.messages.fetch({ limit: pageSize, ...(before ? { before } : {}) });
    const newestFirst = [...page.values()].sort((a, b) => Number(BigInt(b.id) - BigInt(a.id)));
    for (const message of newestFirst) {
      if (message.author.id === botId && matches(message)) yield message;
    }
    if (page.size < pageSize) return;
    before = newestFirst.at(-1).id;
  }
}

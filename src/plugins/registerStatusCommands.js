/** Private, manual-only status saver commands for hosted sessions. */
function canonicalJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  return user && ['s.whatsapp.net', 'lid'].includes(server) ? user + '@' + server : null;
}

export function registerStatusCommands(router, statusSaver, { selfJids = [] } = {}) {
  if (!statusSaver) throw new Error('Status saver is required');
  const prefix = () => typeof router.prefix === 'function' ? router.prefix() : router.prefix;
  const ownJids = new Set(selfJids.map(canonicalJid).filter(Boolean));
  const selfChatOnly = ({ chatJid, isGroup }) => !isGroup &&
    typeof chatJid === 'string' && ownJids.has(canonicalJid(chatJid));

  router.register('statuses', async ({ reply, isGroup }) => {
    if (!selfChatOnly({ chatJid, isGroup })) return;
    const statuses = statusSaver.list();
    if (!statuses.length) {
      return reply('No recent image or video statuses are available. Statuses are kept temporarily for up to 24 hours.');
    }
    const lines = statuses.slice(0, 30).map((entry, index) => {
      const owner = entry.participant === 'self' ? 'Your status' : entry.participant.split('@')[0];
      const kind = entry.type === 'image' ? 'Photo' : 'Video';
      const saved = statusSaver.saved.has(entry.id) ? ' · saved' : '';
      return `${index + 1}. ${kind} · ${owner}${saved}`;
    });
    return reply(`*Recent statuses*\n${lines.join('\n')}\n\nSave with ${prefix()}save 1 or ${prefix()}save all. Only media is downloaded when you request it.`);
  }, { ownerOnly: true });

  router.register('save', async ({ args, reply, chatJid, isGroup }) => {
    if (!selfChatOnly({ chatJid, isGroup })) return;
    const selector = args.trim().toLowerCase();
    if (!selector) return reply(`Usage: ${prefix()}save <number|all>\nUse ${prefix()}statuses to list available statuses.`);
    const result = await statusSaver.save(selector, chatJid);
    if (result.invalid) return reply(`Invalid status number. Use ${prefix()}statuses to see the current list.`);
    const parts = [`Saved: ${result.saved}`];
    if (result.skipped) parts.push(`Already saved: ${result.skipped}`);
    if (result.failed) parts.push(`Failed: ${result.failed} (the status may have expired or its media may be unavailable)`);
    return reply(parts.join('\n'));
  }, { ownerOnly: true });

  router.register('statusclear', async ({ reply, isGroup }) => {
    if (!selfChatOnly({ chatJid, isGroup })) return;
    const count = statusSaver.clear();
    return reply(`Cleared ${count} temporary status entr${count === 1 ? 'y' : 'ies'}. This does not delete media already saved in your self-chat.`);
  }, { ownerOnly: true });

  router.register('statussettings', async ({ reply, isGroup }) => {
    if (!selfChatOnly({ chatJid, isGroup })) return;
    return reply(
      '*Status saver settings*\n' +
      'Automatic saving: OFF\n' +
      'Delivery: your own WhatsApp self-chat only\n' +
      'Cache: temporary, per linked account, up to 24 hours (maximum 100 statuses)\n' +
      'Supported media: photos and videos\n' +
      'Commands: ' + prefix() + 'statuses, ' + prefix() + 'save <number|all>, ' + prefix() + 'statusclear, ' + prefix() + 'statussettings'
    );
  }, { ownerOnly: true });
}

export default registerStatusCommands;

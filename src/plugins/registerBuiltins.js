/** Safe built-ins; original plugins must be audited and adapted separately. */

function getQuotedMessage(message) {
  return message?.extendedTextMessage?.contextInfo?.quotedMessage
    ?? message?.imageMessage?.contextInfo?.quotedMessage
    ?? message?.videoMessage?.contextInfo?.quotedMessage
    ?? null;
}

function isViewOnceMessage(quotedMessage) {
  let current = quotedMessage;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    if (current.viewOnceMessage || current.viewOnceMessageV2 || current.viewOnceMessageV2Extension) return true;
    const media = current.imageMessage ?? current.videoMessage ?? current.audioMessage ?? current.documentMessage;
    if (media?.viewOnce === true) return true;
    current = current.viewOnceMessage?.message
      ?? current.viewOnceMessageV2?.message
      ?? current.viewOnceMessageV2Extension?.message
      ?? null;
  }
  return false;
}

export function registerBuiltins(router) {
  router.register('ping', async ({ reply }) => reply('pong'));
  router.register('vv', async ({ message, reply }) => {
    const quoted = getQuotedMessage(message);
    if (!quoted) {
      return reply('Reply to a view-once message with !vv to check its type. Vectra respects view-once privacy and cannot save or recover the media.');
    }
    if (!isViewOnceMessage(quoted)) {
      return reply('The quoted message is not identified as view-once media.');
    }
    return reply('This is view-once media. Vectra respects the sender’s privacy and cannot download, save, recover, or redistribute it.');
  });
  router.register('help', async ({ reply }) => reply('Commands: !ping, !vv, !help'));
  return router;
}

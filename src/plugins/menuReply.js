/**
 * Wait for a reply to one particular menu message.
 * The listener is always removed after a matching reply or timeout.
 */
export function waitForMenuReply(socket, {
  chatJid, senderJid, stanzaId, timeoutMs = 60_000
} = {}) {
  if (!socket?.ev?.on || !chatJid || !senderJid || !stanzaId ||
      !Number.isFinite(timeoutMs) || timeoutMs < 1) {
    return Promise.reject(new TypeError('A socket, chat, sender, message ID and valid timeout are required'));
  }

  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof socket.ev.off === 'function') socket.ev.off('messages.upsert', onUpsert);
      else socket.ev.removeListener?.('messages.upsert', onUpsert);
      resolve(value);
    };

    const onUpsert = ({ messages = [] } = {}) => {
      for (const message of messages) {
        const key = message?.key;
        const text = message?.message?.extendedTextMessage?.text;
        const context = message?.message?.extendedTextMessage?.contextInfo;
        const sender = key?.participant || key?.remoteJid;
        if (!key || key.fromMe || key.remoteJid !== chatJid ||
            sender !== senderJid || context?.stanzaId !== stanzaId ||
            typeof text !== 'string') continue;
        finish({ message, text: text.trim() });
        return;
      }
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.ev.on('messages.upsert', onUpsert);
  });
}

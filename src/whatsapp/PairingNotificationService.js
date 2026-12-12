/**
 * Sends pairing-success notifications only after Baileys confirms the socket is
 * open. Notifications are best-effort and never contain pairing secrets.
 */
function toWhatsAppJid(value) {
  if (typeof value !== 'string') return null;
  const localPart = value.includes('@') ? value.slice(0, value.lastIndexOf('@')).split(':', 1)[0] : value;
  const digits = localPart.replace(/[^0-9]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return digits + '@s.whatsapp.net';
}

function removeListener(ev, listener) {
  if (typeof ev.off === 'function') ev.off('connection.update', listener);
  else ev.removeListener?.('connection.update', listener);
}

export class PairingNotificationService {
  constructor({ serverOwnerNumber = '', logger = console, now = () => new Date() } = {}) {
    this.serverOwnerJid = serverOwnerNumber ? toWhatsAppJid(serverOwnerNumber) : null;
    this.logger = logger;
    this.now = now;
    if (serverOwnerNumber && !this.serverOwnerJid) {
      this.logger.warn?.('Pairing notifications: VECTRA_SERVER_OWNER_NUMBER is invalid; owner notifications are disabled');
    }
  }

  attach({ socket, sessionId, accountNumber = '' } = {}) {
    if (!socket?.ev?.on || typeof socket.sendMessage !== 'function') {
      throw new Error('A WhatsApp socket with messaging support is required');
    }
    let completed = false;
    const listener = update => {
      if (update?.connection === 'close') {
        removeListener(socket.ev, listener);
        return;
      }
      if (update?.connection !== 'open' || completed) return;
      completed = true;
      removeListener(socket.ev, listener);
      void this.notify({ socket, sessionId, accountNumber });
    };
    socket.ev.on('connection.update', listener);
    return () => removeListener(socket.ev, listener);
  }

  async notify({ socket, sessionId, accountNumber = '' }) {
    const accountJid = toWhatsAppJid(accountNumber) ||
      toWhatsAppJid(socket.user?.id) ||
      toWhatsAppJid(socket.user?.lid);
    const recipients = [...new Set([accountJid, this.serverOwnerJid].filter(Boolean))];
    if (!recipients.length) {
      this.logger.warn?.('Pairing notification skipped: no valid WhatsApp recipients', { sessionId });
      return { sent: 0, failed: 0 };
    }
    const timestamp = this.now().toISOString();
    const results = await Promise.allSettled(recipients.map(jid => {
      const isAccount = jid === accountJid;
      const text = isAccount
        ? '✅ Your WhatsApp account has been successfully linked to Vectra-XMD. If you did not authorize this connection, unlink the device in WhatsApp and contact the server administrator.'
        : [
            '🔐 Vectra-XMD pairing successful.',
            'A WhatsApp account has just been linked to your server.',
            'Session: ' + sessionId,
            'Time: ' + timestamp,
            'If this was unexpected, review the session and revoke access.'
          ].join('\n');
      return socket.sendMessage(jid, { text });
    }));
    const sent = results.filter(result => result.status === 'fulfilled').length;
    const failed = results.length - sent;
    if (failed) {
      this.logger.warn?.('One or more pairing notifications could not be delivered', { sessionId, sent, failed });
    } else {
      this.logger.info?.('Pairing notifications delivered', { sessionId, sent });
    }
    return { sent, failed };
  }
}

export default PairingNotificationService;

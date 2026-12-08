import SessionCommandRouter from './SessionCommandRouter.js';
import { registerBuiltins } from './registerBuiltins.js';

export function attachHostedCommands(access, sessionId, socket, settingsStore = null) {
  if (!socket?.ev?.on || typeof socket.sendMessage !== 'function') {
    throw new TypeError('A connected WhatsApp socket is required');
  }
  const router = registerBuiltins(new SessionCommandRouter({
    authorize: (principal, id) => access.authorize(principal, id),
    settingsStore
  }));
  let attached = true;
  const cleanup = () => {
    if (!attached) return;
    attached = false;
    const remove = typeof socket.ev.off === 'function'
      ? socket.ev.off.bind(socket.ev)
      : socket.ev.removeListener?.bind(socket.ev);
    remove?.('messages.upsert', onMessages);
    remove?.('connection.update', onConnection);
  };
  const onConnection = update => {
    if (update?.connection === 'close') cleanup();
  };
  const onMessages = async ({ type, messages } = {}) => {
    if (!attached || type !== 'notify' || !Array.isArray(messages)) return;
    for (const item of messages) {
      const key = item?.key;
      const jid = key?.remoteJid;
      if (!key?.fromMe || typeof jid !== 'string' ||
          !/@(?:s\\.whatsapp\\.net|lid|g\\.us)$/.test(jid)) continue;
      const message = item?.message;
      const text = message?.conversation ?? message?.extendedTextMessage?.text;
      try {
        await router.dispatch({
          principal: sessionId,
          sessionId,
          text,
          reply: response => socket.sendMessage(jid, { text: response })
        });
      } catch {
        console.error('Hosted command failed');
      }
    }
  };
  socket.ev.on('messages.upsert', onMessages);
  socket.ev.on('connection.update', onConnection);
  return cleanup;
}

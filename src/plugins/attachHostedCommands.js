import SessionCommandRouter from './SessionCommandRouter.js';
import { registerBuiltins } from './registerBuiltins.js';

export function attachHostedCommands(access, sessionId, socket, settingsStore = null) {
  const router = registerBuiltins(new SessionCommandRouter({
    authorize: (principal, id) => access.authorize(principal, id),
    settingsStore
  }));
  const onMessages = async ({ type, messages }) => {
    if (type !== 'notify') return;
    for (const { key, message } of messages) {
      const jid = key.remoteJid;
      if (!key.fromMe || !jid || !/@(?:s\\.whatsapp\\.net|lid|g\\.us)$/.test(jid)) continue;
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
  return () => {
    if (typeof socket.ev.off === 'function') socket.ev.off('messages.upsert', onMessages);
    else socket.ev.removeListener?.('messages.upsert', onMessages);
  };
}

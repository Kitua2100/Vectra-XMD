import config from '../../config.cjs';
import SessionCommandRouter from './SessionCommandRouter.js';
import { registerBuiltins } from './registerBuiltins.js';

function extractText(message) {
  return message?.conversation
    ?? message?.extendedTextMessage?.text
    ?? message?.imageMessage?.caption
    ?? message?.videoMessage?.caption
    ?? message?.documentMessage?.caption
    ?? message?.buttonsResponseMessage?.selectedButtonId
    ?? message?.listResponseMessage?.singleSelectReply?.selectedRowId
    ?? '';
}

// Baileys marks messages sent by this account as fromMe=true, including
// commands sent to the account's own private chat. Only allow those messages
// when the destination is the account's own user JID/LID; never run commands
// sent by the bot into groups or other people's chats.
function canonicalUserJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  if (!user || !['s.whatsapp.net', 'lid'].includes(server)) return null;
  return user + '@' + server;
}

function isAllowedMessage(key, socket) {
  if (!key?.fromMe) return true;
  const destination = canonicalUserJid(key.remoteJid);
  if (!destination) return false;
  const ownJids = [socket.user?.id, socket.user?.lid]
    .map(canonicalUserJid)
    .filter(Boolean);
  return ownJids.includes(destination);
}

export function attachHostedCommands(access, sessionId, socket, sessionOverrides = {}) {
  const sessionConfig = config.createSessionConfig(sessionOverrides);
  sessionConfig.HOSTED_SESSION = true;
  sessionConfig.OWNER_NUMBER = typeof sessionOverrides.OWNER_NUMBER === 'string'
    ? sessionOverrides.OWNER_NUMBER.replace(/[^0-9]/g, '')
    : '';
  const router = registerBuiltins(new SessionCommandRouter({
    authorize: (principal, id) => access.authorize(principal, id),
    prefix: () => config.PREFIX
  }));

  socket.ev.on('messages.upsert', async ({ type, messages = [] }) => {
    if (type !== 'notify') return;
    for (const item of messages) {
      const key = item?.key;
      const jid = key?.remoteJid;
      if (!key || !jid || !/@(?:s\\.whatsapp\\.net|lid|g\\.us)$/.test(jid) ||
          !isAllowedMessage(key, socket)) continue;
      const text = extractText(item.message);
      if (typeof text !== 'string') continue;
      try {
        await config.runWithSessionConfig(sessionConfig, async () => {
          if (!text.trim().startsWith(config.PREFIX)) return;
          await router.dispatch({
            principal: sessionId,
            sessionId,
            text,
            reply: response => socket.sendMessage(jid, { text: response }, { quoted: item })
          });
        });
      } catch (error) {
        // Do not log message bodies, pairing data, or user content.
        console.error('Hosted command failed:', error?.message || 'unknown error');
      }
    }
  });
  return router;
}

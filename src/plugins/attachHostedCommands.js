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

function getMessageLatencyMs(item) {
  const rawTimestamp = item?.messageTimestamp;
  let seconds;
  if (typeof rawTimestamp === 'number') seconds = rawTimestamp;
  else if (typeof rawTimestamp === 'bigint') seconds = Number(rawTimestamp);
  else if (typeof rawTimestamp?.toNumber === 'function') seconds = rawTimestamp.toNumber();
  else if (typeof rawTimestamp === 'string' && rawTimestamp.trim()) seconds = Number(rawTimestamp);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;

  const sentAt = seconds * 1000;
  const now = Date.now();
  if (sentAt > now + 5000) return null;
  return Math.max(0, Math.round(now - sentAt));
}

// Hosted sessions execute commands only from the connected account's own
// self-chat. Device suffixes are transport metadata and are not identity.
function canonicalUserJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  if (!user || !['s.whatsapp.net', 'lid'].includes(server)) return null;
  return user + '@' + server;
}

function isOwnerSelfChat(key, socket) {
  if (key?.fromMe !== true) return false;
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
      if (!key || !jid || !/@(?:s\\.whatsapp\\.net|lid)$/.test(jid) ||
          !isOwnerSelfChat(key, socket)) continue;
      const text = extractText(item.message);
      if (typeof text !== 'string') continue;
      try {
        await config.runWithSessionConfig(sessionConfig, async () => {
          if (!text.trim().startsWith(config.PREFIX)) return;
          await router.dispatch({
            principal: sessionId,
            sessionId,
            text,
            latencyMs: getMessageLatencyMs(item),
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

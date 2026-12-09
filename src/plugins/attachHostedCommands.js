import config from '../../config.cjs';
import SessionCommandRouter from './SessionCommandRouter.js';
import { registerBuiltins } from './registerBuiltins.js';
import { registerGroupCommands } from './registerGroupCommands.js';
import { registerUtilityCommands } from './registerUtilityCommands.js';
import { registerGitHubInformationCommands } from './registerGitHubInformationCommands.js';

const attachedHostedSockets = new WeakMap();

function unwrapMessage(message) {
  let current = message;
  for (let i = 0; i < 5; i += 1) {
    const wrapped = current?.ephemeralMessage?.message
      ?? current?.viewOnceMessage?.message
      ?? current?.viewOnceMessageV2?.message
      ?? current?.documentWithCaptionMessage?.message;
    if (!wrapped) break;
    current = wrapped;
  }
  return current ?? {};
}

function extractText(message) {
  const content = unwrapMessage(message);
  return content.conversation
    ?? content.extendedTextMessage?.text
    ?? content.imageMessage?.caption
    ?? content.videoMessage?.caption
    ?? content.documentMessage?.caption
    ?? content.buttonsResponseMessage?.selectedButtonId
    ?? content.listResponseMessage?.singleSelectReply?.selectedRowId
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

function canonicalUserJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  if (!user || !['s.whatsapp.net', 'lid'].includes(server)) return null;
  return user + '@' + server;
}

// Commands are accepted only from messages sent by the linked account itself.
// Private commands are restricted to self-chat. Group commands additionally
// require Baileys' participant field to identify the linked account as sender.
function getVerifiedCommandChat(key, socket) {
  if (key?.fromMe !== true || typeof key.remoteJid !== 'string') return null;
  const ownJids = [socket.user?.id, socket.user?.lid].map(canonicalUserJid).filter(Boolean);
  if (!ownJids.length) return null;
  const chat = key.remoteJid;
  const canonicalChat = canonicalUserJid(chat);
  if (canonicalChat && ownJids.includes(canonicalChat)) {
    return { chatJid: chat, isGroup: false };
  }
  if (chat.endsWith('@g.us')) {
    const participant = canonicalUserJid(key.participant);
    if (participant && ownJids.includes(participant)) {
      return { chatJid: chat, isGroup: true };
    }
  }
  return null;
}

function removeListener(ev, event, listener) {
  if (typeof ev.off === 'function') ev.off(event, listener);
  else ev.removeListener?.(event, listener);
}

export function attachHostedCommands(access, sessionId, socket, sessionOverrides = {}, options = {}) {
  if (!socket?.ev?.on) throw new Error('WhatsApp socket event stream is required');
  const existing = attachedHostedSockets.get(socket);
  if (existing) {
    if (existing.sessionId !== sessionId) throw new Error('Socket is already attached to another session');
    return existing.router;
  }

  const sessionConfig = config.createSessionConfig(sessionOverrides);
  sessionConfig.HOSTED_SESSION = true;
  sessionConfig.OWNER_NUMBER = typeof sessionOverrides.OWNER_NUMBER === 'string'
    ? sessionOverrides.OWNER_NUMBER.replace(/[^0-9]/g, '')
    : '';
  const viewedStatusIds = new Set();
  const viewedMessageIds = new Set();
  const router = registerBuiltins(new SessionCommandRouter({
    authorize: (principal, id) => access.authorize(principal, id),
    prefix: () => config.PREFIX
  }), { onPreferenceChange: options.onPreferenceChange });
  registerGroupCommands(router, socket);
  registerUtilityCommands(router, socket);
  registerGitHubInformationCommands(router, options.githubInformation);

  const onMessagesUpsert = async ({ type, messages = [] } = {}) => {
    if (type !== 'notify' || !Array.isArray(messages)) return;
    for (const item of messages) {
      // Status updates are handled only in this session's async config context.
      if (item?.key?.remoteJid === 'status@broadcast') {
        await config.runWithSessionConfig(sessionConfig, async () => {
          const statusId = item.key.id;
          if (item.key.fromMe === true || config.AUTO_STATUS_SEEN !== true ||
              typeof statusId !== 'string' || !statusId ||
              viewedStatusIds.has(statusId) || typeof socket.readMessages !== 'function') return;
          try {
            await socket.readMessages([item.key]);
            viewedStatusIds.add(statusId);
            if (viewedStatusIds.size > 1000) {
              viewedStatusIds.delete(viewedStatusIds.values().next().value);
            }
          } catch (error) {
            console.error('Hosted status view failed:', error?.message || 'unknown error');
          }
        });
        continue;
      }

      if (item?.key?.fromMe !== true &&
          typeof item?.key?.remoteJid === 'string' &&
          /@(?:s\.whatsapp\.net|lid|g\.us)$/.test(item.key.remoteJid) &&
          typeof item?.key?.id === 'string' &&
          typeof socket.readMessages === 'function') {
        await config.runWithSessionConfig(sessionConfig, async () => {
          const dedupeKey = item.key.remoteJid + ':' + item.key.id;
          if (config.AUTO_READ !== true || viewedMessageIds.has(dedupeKey)) return;
          try {
            await socket.readMessages([item.key]);
            viewedMessageIds.add(dedupeKey);
            if (viewedMessageIds.size > 2000) {
              viewedMessageIds.delete(viewedMessageIds.values().next().value);
            }
          } catch (error) {
            console.error('Hosted auto-read failed:', error?.message || 'unknown error');
          }
        });
      }

      const context = getVerifiedCommandChat(item?.key, socket);
      if (!context) continue;
      const text = extractText(item.message);
      if (typeof text !== 'string') continue;
      try {
        await config.runWithSessionConfig(sessionConfig, async () => {
          if (!text.trim().startsWith(config.PREFIX)) return;
          await router.dispatch({
            principal: sessionId,
            sessionId,
            text,
            ...context,
            message: item,
            latencyMs: getMessageLatencyMs(item),
            reply: response => socket.sendMessage(context.chatJid, { text: response }, { quoted: item })
          });
        });
      } catch (error) {
        console.error('Hosted command failed:', error?.message || 'unknown error');
      }
    }
  };

  const onConnectionUpdate = update => {
    if (update?.connection !== 'close') return;
    removeListener(socket.ev, 'messages.upsert', onMessagesUpsert);
    removeListener(socket.ev, 'connection.update', onConnectionUpdate);
    attachedHostedSockets.delete(socket);
  };

  socket.ev.on('messages.upsert', onMessagesUpsert);
  socket.ev.on('connection.update', onConnectionUpdate);
  attachedHostedSockets.set(socket, { sessionId, router });
  return router;
}

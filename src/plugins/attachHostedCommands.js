import config from '../../config.cjs';
import SessionCommandRouter from './SessionCommandRouter.js';
import { registerBuiltins } from './registerBuiltins.js';
import { registerGroupCommands } from './registerGroupCommands.js';
import { registerUtilityCommands } from './registerUtilityCommands.js';
import { registerGitHubInformationCommands } from './registerGitHubInformationCommands.js';
import { registerAutomationCommands } from './registerAutomationCommands.js';
import { registerOwnerCommands } from './registerOwnerCommands.js';
import { moderateGroupLink } from './groupLinkModeration.js';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import StatusSaver from './StatusSaver.js';
import { registerStatusCommands } from './registerStatusCommands.js';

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

function getStatusReplyContext(message) {
  const content = unwrapMessage(message);
  const contextInfo = content.extendedTextMessage?.contextInfo
    ?? content.imageMessage?.contextInfo
    ?? content.videoMessage?.contextInfo
    ?? content.documentMessage?.contextInfo;
  if (typeof contextInfo?.stanzaId !== 'string' || !contextInfo.stanzaId) return null;
  return {
    statusId: contextInfo.stanzaId,
    participant: canonicalUserJid(contextInfo.participant)
  };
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

// Private mode accepts only the linked account owner's commands.
// Public mode also accepts commands from the sender in direct chats and groups;
// group-management handlers independently verify requester and bot admin roles.
function getVerifiedCommandChat(key, socket, publicMode) {
  if (typeof key?.remoteJid !== 'string') return null;
  const ownJids = [socket.user?.id, socket.user?.lid].map(canonicalUserJid).filter(Boolean);
  if (!ownJids.length) return null;
  const chat = key.remoteJid;
  if (chat === 'status@broadcast' || chat.endsWith('@broadcast') || chat.endsWith('@newsletter')) return null;
  const isGroup = chat.endsWith('@g.us');
  const sender = key.fromMe === true
    ? canonicalUserJid(socket.user?.id) || canonicalUserJid(socket.user?.lid)
    : canonicalUserJid(isGroup ? key.participant : chat);
  if (!sender) return null;
  const isOwner = ownJids.includes(sender);
  if (key.fromMe === true && !isOwner) return null;
  if (!isOwner && publicMode !== true) return null;
  if (!isGroup && key.fromMe === true && !ownJids.includes(canonicalUserJid(chat))) return null;
  return { chatJid: chat, isGroup, senderJid: sender, isOwner };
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
  sessionConfig.HOSTED_SESSION = options.hostedSession === true;
  sessionConfig.OWNER_NUMBER = typeof sessionOverrides.OWNER_NUMBER === 'string'
    ? sessionOverrides.OWNER_NUMBER.replace(/[^0-9]/g, '')
    : '';
  const viewedStatusIds = new Set();
  const viewedMessageIds = new Set();
  const statusSaver = new StatusSaver({
    selfJids: [socket.user?.id, socket.user?.lid],
    downloadMedia: item => options.downloadStatusMedia
      ? options.downloadStatusMedia(item)
      : downloadMediaMessage(item, 'stream', {}, {
        logger: console,
        reuploadRequest: message => socket.updateMediaMessage(message)
      }),
    sendMessage: (...args) => socket.sendMessage(...args)
  });
  const router = registerBuiltins(new SessionCommandRouter({
    authorize: (principal, id) => access.authorize(principal, id),
    prefix: () => config.PREFIX
  }), { onPreferenceChange: options.onPreferenceChange });
  registerGroupCommands(router, socket, {
    groupProtectionStore: options.groupProtectionStore,
    sessionId
  });
  registerUtilityCommands(router, socket);
  registerGitHubInformationCommands(router, options.githubInformation);
  registerAutomationCommands(router, { onPreferenceChange: options.onPreferenceChange });
  registerOwnerCommands(router, socket, { onPreferenceChange: options.onPreferenceChange });
  registerStatusCommands(router, statusSaver, { selfJids: [socket.user?.id, socket.user?.lid] });

  const onMessagesUpsert = async ({ type, messages = [] } = {}) => {
    if (type !== 'notify' || !Array.isArray(messages)) return;
    statusSaver.setSelfJids([socket.user?.id, socket.user?.lid]);
    for (const item of messages) {
      // Status updates are handled only in this session's async config context.
      if (item?.key?.remoteJid === 'status@broadcast') {
        statusSaver.capture(item);
        await config.runWithSessionConfig(sessionConfig, async () => {
          const statusId = (item.key.participant || 'status') + ':' + item.key.id;
          if (item.key.fromMe === true || config.AUTO_STATUS_SEEN !== true ||
              typeof item.key.id !== 'string' || !item.key.id ||
              viewedStatusIds.has(statusId) || typeof socket.readMessages !== 'function') return;
          viewedStatusIds.add(statusId);
          try {
            await socket.readMessages([item.key]);
            if (viewedStatusIds.size > 1000) {
              viewedStatusIds.delete(viewedStatusIds.values().next().value);
            }
          } catch (error) {
            viewedStatusIds.delete(statusId);
            console.error('Hosted status view failed:', error?.message || 'unknown error');
          }
        });
        continue;
      }

      // A status reply is sent by WhatsApp before Baileys can notify us.
      // Revoke the outgoing command as soon as it arrives, then save the
      // referenced cached status only to this linked account's self-chat.
      if (item?.key?.fromMe === true &&
          typeof item?.key?.remoteJid === 'string' &&
          !item.key.remoteJid.endsWith('@g.us')) {
        const text = extractText(item.message).trim().toLowerCase();
        const statusReply = getStatusReplyContext(item.message);
        if (statusReply && text === String(config.PREFIX).toLowerCase() + 'save') {
          try {
            // Best-effort revoke: WhatsApp has already transmitted the reply
            // before the bot receives this event, so deletion cannot be guaranteed.
            await socket.sendMessage(item.key.remoteJid, { delete: item.key });
          } catch (error) {
            console.error('Status save command revoke failed:', error?.message || 'unknown error');
          }

          const ownJid = canonicalUserJid(socket.user?.id) || canonicalUserJid(socket.user?.lid);
          const match = statusSaver.list().find(entry =>
            entry.item?.key?.id === statusReply.statusId &&
            (!statusReply.participant ||
              canonicalUserJid(entry.item?.key?.participant) === statusReply.participant)
          );
          if (!ownJid) {
            console.error('Status save reply skipped: linked self-chat identity unavailable');
          } else if (!match) {
            await socket.sendMessage(ownJid, {
              text: 'That status is not available in this session cache. It may have expired or not been received by the bot.'
            });
          } else {
            const index = statusSaver.list().findIndex(entry => entry.id === match.id);
            const result = await statusSaver.save(String(index + 1), ownJid);
            const summary = result.saved
              ? 'Status media saved to this account’s self-chat.'
              : 'Could not save that status media. It may have expired or be unavailable.';
            await socket.sendMessage(ownJid, { text: summary });
          }
          continue;
        }
      }

      if (item?.key?.fromMe !== true &&
          typeof item?.key?.remoteJid === 'string' &&
          item.key.remoteJid !== 'status@broadcast') {') + 'save
        await config.runWithSessionConfig(sessionConfig, async () => {
          const chatJid = item.key.remoteJid;
          const isGroup = chatJid.endsWith('@g.us');
          if (isGroup && options.groupProtectionStore) {
            try {
              await moderateGroupLink({
                sessionId,
                socket,
                store: options.groupProtectionStore,
                item
              });
            } catch (error) {
              console.error('Hosted anti-link moderation failed:', error?.message || 'unknown error');
            }
          }
          // Private mode suppresses all automated group presence/reactions.
          if (isGroup && config.MODE !== 'public') return;
          try {
            if (config.ALWAYS_ONLINE === true && typeof socket.sendPresenceUpdate === 'function') {
              await socket.sendPresenceUpdate('available', chatJid);
            }
            if (config.AUTO_TYPING === true && typeof socket.sendPresenceUpdate === 'function') {
              await socket.sendPresenceUpdate('composing', chatJid);
            }
            if (config.AUTO_RECORDING === true && typeof socket.sendPresenceUpdate === 'function') {
              await socket.sendPresenceUpdate('recording', chatJid);
            }
            if (config.AUTO_REACT === true && typeof socket.sendMessage === 'function' && item.key.id) {
              await socket.sendMessage(chatJid, { react: { text: '🤖', key: item.key } });
            }
          } catch (error) {
            console.error('Hosted message automation failed:', error?.message || 'unknown error');
          }
        });
      }

      if (item?.key?.fromMe !== true &&
          typeof item?.key?.remoteJid === 'string' &&
          /@(?:s\.whatsapp\.net|lid|g\.us)$/.test(item.key.remoteJid) &&
          typeof item?.key?.id === 'string' &&
          typeof socket.readMessages === 'function') {
        await config.runWithSessionConfig(sessionConfig, async () => {
          const dedupeKey = item.key.remoteJid + ':' + item.key.id;
          if (config.AUTO_READ !== true || viewedMessageIds.has(dedupeKey)) return;
          // Reserve the ID before awaiting so concurrent Baileys events cannot
          // issue duplicate read receipts for the same message.
          viewedMessageIds.add(dedupeKey);
          try {
            await socket.readMessages([item.key]);
            if (viewedMessageIds.size > 2000) {
              viewedMessageIds.delete(viewedMessageIds.values().next().value);
            }
          } catch (error) {
            viewedMessageIds.delete(dedupeKey);
            console.error('Hosted auto-read failed:', error?.message || 'unknown error');
          }
        });
      }

      const publicMode = await config.runWithSessionConfig(sessionConfig, () => config.MODE === 'public');
      const context = getVerifiedCommandChat(item?.key, socket, publicMode);
      if (!context) continue;
      if (context.isGroup && !publicMode) continue;
      const text = extractText(item.message);
      if (typeof text !== 'string') continue;
      try {
        await config.runWithSessionConfig(sessionConfig, async () => {
          if (!text.trim().startsWith(config.PREFIX)) return;
          await router.dispatch({
            principal: options.principalId ?? sessionId,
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
    if (update?.connection === 'open' && typeof socket.sendPresenceUpdate === 'function') {
      // Read the preference inside this socket's async session context.
      void config.runWithSessionConfig(sessionConfig, () => {
        if (config.ALWAYS_ONLINE !== true) return;
        return socket.sendPresenceUpdate('available').catch(error =>
          console.error('Hosted always-online presence failed:', error?.message || 'unknown error')
        );
      });
    }
    if (update?.connection !== 'close') return;
    removeListener(socket.ev, 'messages.upsert', onMessagesUpsert);
    removeListener(socket.ev, 'connection.update', onConnectionUpdate);
    removeListener(socket.ev, 'call', onCall);
    attachedHostedSockets.delete(socket);
  };

  const onCall = async updates => {
    try {
      await config.runWithSessionConfig(sessionConfig, async () => {
        if (config.REJECT_CALL !== true || typeof socket.rejectCall !== 'function') return;
        const calls = Array.isArray(updates) ? updates : [updates];
        for (const call of calls) {
          if (call?.status !== 'offer' || typeof call.id !== 'string' || typeof call.from !== 'string') continue;
          await socket.rejectCall(call.id, call.from);
          // Reject silently: do not send a follow-up WhatsApp message.
        }
      });
    } catch (error) {
      console.error('Hosted anti-call failed:', error?.message || 'unknown error');
    }
  };

  socket.ev.on('messages.upsert', onMessagesUpsert);
  socket.ev.on('connection.update', onConnectionUpdate);
  socket.ev.on('call', onCall);
  attachedHostedSockets.set(socket, { sessionId, router });
  return router;
}
, 'i')
          : null;
        if (statusReply && saveCommand?.test(text)) {
          try {
            // Best-effort revoke: WhatsApp has already transmitted the reply
            // before the bot receives this event, so deletion cannot be guaranteed.
            await socket.sendMessage(item.key.remoteJid, { delete: item.key });
          } catch (error) {
            console.error('Status save command revoke failed:', error?.message || 'unknown error');
          }

          const ownJid = canonicalUserJid(socket.user?.id) || canonicalUserJid(socket.user?.lid);
          const match = statusSaver.list().find(entry =>
            entry.item?.key?.id === statusReply.statusId &&
            (!statusReply.participant ||
              canonicalUserJid(entry.item?.key?.participant) === statusReply.participant)
          );
          if (!ownJid) {
            console.error('Status save reply skipped: linked self-chat identity unavailable');
          } else if (!match) {
            await socket.sendMessage(ownJid, {
              text: 'That status is not available in this session cache. It may have expired or not been received by the bot.'
            });
          } else {
            const index = statusSaver.list().findIndex(entry => entry.id === match.id);
            const result = await statusSaver.save(String(index + 1), ownJid);
            const summary = result.saved
              ? 'Status media saved to this account’s self-chat.'
              : 'Could not save that status media. It may have expired or be unavailable.';
            await socket.sendMessage(ownJid, { text: summary });
          }
          continue;
        }
      }

      if (item?.key?.fromMe !== true &&
          typeof item?.key?.remoteJid === 'string' &&
          item.key.remoteJid !== 'status@broadcast') {
        await config.runWithSessionConfig(sessionConfig, async () => {
          const chatJid = item.key.remoteJid;
          const isGroup = chatJid.endsWith('@g.us');
          if (isGroup && options.groupProtectionStore) {
            try {
              await moderateGroupLink({
                sessionId,
                socket,
                store: options.groupProtectionStore,
                item
              });
            } catch (error) {
              console.error('Hosted anti-link moderation failed:', error?.message || 'unknown error');
            }
          }
          // Private mode suppresses all automated group presence/reactions.
          if (isGroup && config.MODE !== 'public') return;
          try {
            if (config.ALWAYS_ONLINE === true && typeof socket.sendPresenceUpdate === 'function') {
              await socket.sendPresenceUpdate('available', chatJid);
            }
            if (config.AUTO_TYPING === true && typeof socket.sendPresenceUpdate === 'function') {
              await socket.sendPresenceUpdate('composing', chatJid);
            }
            if (config.AUTO_RECORDING === true && typeof socket.sendPresenceUpdate === 'function') {
              await socket.sendPresenceUpdate('recording', chatJid);
            }
            if (config.AUTO_REACT === true && typeof socket.sendMessage === 'function' && item.key.id) {
              await socket.sendMessage(chatJid, { react: { text: '🤖', key: item.key } });
            }
          } catch (error) {
            console.error('Hosted message automation failed:', error?.message || 'unknown error');
          }
        });
      }

      if (item?.key?.fromMe !== true &&
          typeof item?.key?.remoteJid === 'string' &&
          /@(?:s\.whatsapp\.net|lid|g\.us)$/.test(item.key.remoteJid) &&
          typeof item?.key?.id === 'string' &&
          typeof socket.readMessages === 'function') {
        await config.runWithSessionConfig(sessionConfig, async () => {
          const dedupeKey = item.key.remoteJid + ':' + item.key.id;
          if (config.AUTO_READ !== true || viewedMessageIds.has(dedupeKey)) return;
          // Reserve the ID before awaiting so concurrent Baileys events cannot
          // issue duplicate read receipts for the same message.
          viewedMessageIds.add(dedupeKey);
          try {
            await socket.readMessages([item.key]);
            if (viewedMessageIds.size > 2000) {
              viewedMessageIds.delete(viewedMessageIds.values().next().value);
            }
          } catch (error) {
            viewedMessageIds.delete(dedupeKey);
            console.error('Hosted auto-read failed:', error?.message || 'unknown error');
          }
        });
      }

      const publicMode = await config.runWithSessionConfig(sessionConfig, () => config.MODE === 'public');
      const context = getVerifiedCommandChat(item?.key, socket, publicMode);
      if (!context) continue;
      if (context.isGroup && !publicMode) continue;
      const text = extractText(item.message);
      if (typeof text !== 'string') continue;
      try {
        await config.runWithSessionConfig(sessionConfig, async () => {
          if (!text.trim().startsWith(config.PREFIX)) return;
          await router.dispatch({
            principal: options.principalId ?? sessionId,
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
    if (update?.connection === 'open' && typeof socket.sendPresenceUpdate === 'function') {
      // Read the preference inside this socket's async session context.
      void config.runWithSessionConfig(sessionConfig, () => {
        if (config.ALWAYS_ONLINE !== true) return;
        return socket.sendPresenceUpdate('available').catch(error =>
          console.error('Hosted always-online presence failed:', error?.message || 'unknown error')
        );
      });
    }
    if (update?.connection !== 'close') return;
    removeListener(socket.ev, 'messages.upsert', onMessagesUpsert);
    removeListener(socket.ev, 'connection.update', onConnectionUpdate);
    removeListener(socket.ev, 'call', onCall);
    attachedHostedSockets.delete(socket);
  };

  const onCall = async updates => {
    try {
      await config.runWithSessionConfig(sessionConfig, async () => {
        if (config.REJECT_CALL !== true || typeof socket.rejectCall !== 'function') return;
        const calls = Array.isArray(updates) ? updates : [updates];
        for (const call of calls) {
          if (call?.status !== 'offer' || typeof call.id !== 'string' || typeof call.from !== 'string') continue;
          await socket.rejectCall(call.id, call.from);
          // Reject silently: do not send a follow-up WhatsApp message.
        }
      });
    } catch (error) {
      console.error('Hosted anti-call failed:', error?.message || 'unknown error');
    }
  };

  socket.ev.on('messages.upsert', onMessagesUpsert);
  socket.ev.on('connection.update', onConnectionUpdate);
  socket.ev.on('call', onCall);
  attachedHostedSockets.set(socket, { sessionId, router });
  return router;
}

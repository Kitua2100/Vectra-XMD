import { downloadMediaMessage } from '@whiskeysockets/baileys';

const STATUS_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_STATUS_CACHE = 50;
const MAX_STATUS_AGE_MS = STATUS_TTL_MS;
const MAX_MEDIA_BYTES = 32 * 1024 * 1024;
const MAX_LIST_ITEMS = 20;

function unwrapMessage(message) {
  let current = message?.message ?? message;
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

function mediaDetails(item) {
  const content = unwrapMessage(item?.message);
  if (content.imageMessage) {
    return { type: 'image', messageType: 'imageMessage', mimeType: content.imageMessage.mimetype || 'image/jpeg' };
  }
  if (content.videoMessage) {
    return { type: 'video', messageType: 'videoMessage', mimeType: content.videoMessage.mimetype || 'video/mp4' };
  }
  return null;
}

function canonicalJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  return user && ['s.whatsapp.net', 'lid'].includes(server) ? user + '@' + server : null;
}

function isSelfChat(chatJid, socket) {
  const chat = canonicalJid(chatJid);
  if (!chat) return false;
  return [socket.user?.id, socket.user?.lid].map(canonicalJid).filter(Boolean).includes(chat);
}

function timestampMs(item, now) {
  const raw = item?.messageTimestamp;
  let seconds;
  if (typeof raw === 'number') seconds = raw;
  else if (typeof raw === 'bigint') seconds = Number(raw);
  else if (typeof raw?.toNumber === 'function') seconds = raw.toNumber();
  else if (typeof raw === 'string' && raw.trim()) seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : now;
}

/** Add a received media status to this socket's in-memory, session-local cache. */
export function rememberStatus(cache, item, now = Date.now()) {
  if (!(cache instanceof Map) || item?.key?.remoteJid !== 'status@broadcast' ||
      item.key.fromMe === true || typeof item.key.id !== 'string' || !item.key.id ||
      typeof item.key.participant !== 'string') return false;
  const media = mediaDetails(item);
  if (!media) return false;

  const createdAt = timestampMs(item, now);
  if (now - createdAt > MAX_STATUS_AGE_MS || createdAt > now + 5 * 60 * 1000) return false;
  const id = item.key.participant + ':' + item.key.id;
  if (cache.has(id)) return false;

  cache.set(id, {
    id,
    author: item.key.participant,
    type: media.type,
    mimeType: media.mimeType,
    createdAt,
    message: item
  });
  while (cache.size > MAX_STATUS_CACHE) {
    cache.delete(cache.keys().next().value);
  }
  return true;
}

function pruneExpired(cache, now) {
  for (const [id, status] of cache) {
    if (!status || now - status.createdAt >= STATUS_TTL_MS) cache.delete(id);
  }
}

function formatAge(createdAt, now) {
  const minutes = Math.max(0, Math.floor((now - createdAt) / 60_000));
  if (minutes < 60) return minutes + 'm ago';
  return Math.floor(minutes / 60) + 'h ago';
}

function safeBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return null;
}

/**
 * Status commands operate only in the linked account's self-chat. The cache is
 * deliberately memory-only and is created separately for every socket/session.
 */
export function registerStatusSaverCommands(router, socket, cache, {
  download = downloadMediaMessage,
  now = Date.now
} = {}) {
  if (!(cache instanceof Map)) throw new Error('A session-local status cache is required');

  const selfChatOnly = context => isSelfChat(context.chatJid, socket);

  router.register('statuses', async context => {
    if (!selfChatOnly(context)) return;
    const currentTime = now();
    pruneExpired(cache, currentTime);
    const statuses = [...cache.values()].sort((a, b) => b.createdAt - a.createdAt);
    if (!statuses.length) {
      await context.reply('📭 No recent photo or video statuses are available to save. View a status and try again.');
      return;
    }
    const lines = statuses.slice(0, MAX_LIST_ITEMS).map((status, index) =>
      (index + 1) + '. ' + (status.type === 'video' ? '🎥 Video' : '📷 Photo') +
      ' — ' + status.author.split('@')[0] + ' — ' + formatAge(status.createdAt, currentTime)
    );
    const more = statuses.length > MAX_LIST_ITEMS
      ? '\\nShowing the latest ' + MAX_LIST_ITEMS + ' of ' + statuses.length + ' statuses.'
      : '';
    await context.reply('📸 *RECENT STATUSES*\\n\\n' + lines.join('\\n') +
      more + '\\n\\nSave one with *.save 1* or all with *.save all*.\\nOnly you receive saved media.');
  });

  router.register('save', async context => {
    if (!selfChatOnly(context)) return;
    const currentTime = now();
    pruneExpired(cache, currentTime);
    const statuses = [...cache.values()].sort((a, b) => b.createdAt - a.createdAt);
    const selection = context.args.trim().toLowerCase();
    if (!selection) {
      await context.reply('Usage: .save <number>|all\\nUse .statuses to see available statuses.');
      return;
    }
    let selected;
    if (selection === 'all') selected = statuses;
    else if (/^[1-9]\\d{0,2}$/.test(selection)) {
      const index = Number(selection) - 1;
      if (index >= statuses.length) {
        await context.reply('That status number is unavailable. Use .statuses to refresh the list.');
        return;
      }
      selected = [statuses[index]];
    } else {
      await context.reply('Usage: .save <number>|all\\nUse .statuses to see available statuses.');
      return;
    }
    if (!selected.length) {
      await context.reply('📭 There are no recent statuses available to save.');
      return;
    }

    const selfJid = socket.user?.id;
    if (typeof selfJid !== 'string' || !canonicalJid(selfJid)) {
      await context.reply('Unable to identify this account’s self-chat. Nothing was saved.');
      return;
    }

    let saved = 0;
    let failed = 0;
    for (const status of selected) {
      try {
        const media = safeBuffer(await download(status.message, 'buffer', {}, {
          logger: socket.logger,
          reuploadRequest: typeof socket.updateMediaMessage === 'function'
            ? socket.updateMediaMessage.bind(socket)
            : undefined
        }));
        if (!media?.length || media.length > MAX_MEDIA_BYTES) {
          failed += 1;
          continue;
        }
        const payload = status.type === 'image'
          ? { image: media, mimetype: status.mimeType, caption: '📸 Saved WhatsApp status' }
          : { video: media, mimetype: status.mimeType, caption: '🎥 Saved WhatsApp status' };
        // The only destination is the linked account's own chat. Never contact
        // the status author and never send a command/reply to status@broadcast.
        await socket.sendMessage(selfJid, payload);
        saved += 1;
      } catch {
        failed += 1;
      }
    }
    await context.reply('✅ Saved ' + saved + ' status' + (saved === 1 ? '' : 'es') +
      ' to your self-chat.' + (failed ? '\\n⚠️ ' + failed + ' could not be saved (expired or unavailable).' : ''));
  });

  router.register('statusclear', async context => {
    if (!selfChatOnly(context)) return;
    const count = cache.size;
    cache.clear();
    await context.reply('🧹 Cleared ' + count + ' cached status item' + (count === 1 ? '' : 's') + '.');
  });

  router.register('statussettings', async context => {
    if (!selfChatOnly(context)) return;
    pruneExpired(cache, now());
    await context.reply('*STATUS SAVER SETTINGS*\\n\\n• Saving: manual only\\n• Cache: temporary, per WhatsApp account\\n• Expiry: 24 hours\\n• Supported media: photos and videos\\n• Delivery: your self-chat only\\n• Contact notifications: never\\n• Cached items: ' + cache.size);
  });

  return router;
}

export const STATUS_SAVER_LIMITS = Object.freeze({
  ttlMs: STATUS_TTL_MS,
  maxItems: MAX_STATUS_CACHE,
  maxMediaBytes: MAX_MEDIA_BYTES,
  listItems: MAX_LIST_ITEMS
});

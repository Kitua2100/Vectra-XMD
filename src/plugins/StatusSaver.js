const MAX_STATUSES = 100;
const STATUS_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;

function canonicalJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  return user && ['s.whatsapp.net', 'lid'].includes(server) ? user + '@' + server : null;
}

function unwrapMessage(message) {
  let current = message;
  for (let index = 0; index < 5; index += 1) {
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
    return { type: 'image', media: content.imageMessage };
  }
  if (content.videoMessage) {
    return { type: 'video', media: content.videoMessage };
  }
  return null;
}

function declaredMediaBytes(media) {
  const raw = media?.fileLength;
  if (raw === undefined || raw === null) return null;
  let value;
  try {
    if (typeof raw === 'bigint') value = raw;
    else {
      const text = typeof raw === 'number'
        ? (Number.isSafeInteger(raw) ? String(raw) : '')
        : typeof raw === 'string' ? raw : String(raw);
      if (!/^\d+$/.test(text)) return null;
      value = BigInt(text);
    }
  } catch {
    return null;
  }
  return value >= 0n ? value : null;
}

async function boundedMediaBuffer(downloaded, maxBytes) {
  if (Buffer.isBuffer(downloaded) || downloaded instanceof Uint8Array) {
    const buffer = Buffer.isBuffer(downloaded) ? downloaded : Buffer.from(downloaded);
    if (!buffer.length || buffer.length > maxBytes) {
      throw new Error('Unsupported or oversized status media');
    }
    return buffer;
  }
  if (!downloaded || typeof downloaded[Symbol.asyncIterator] !== 'function') {
    throw new Error('Unsupported or oversized status media');
  }

  // Consume the Baileys stream incrementally. The buffer grows only as data
  // arrives and can never exceed maxBytes, even when fileLength is absent or false.
  let buffer = Buffer.allocUnsafe(Math.min(maxBytes, 64 * 1024));
  let size = 0;
  for await (const chunk of downloaded) {
    if (!(Buffer.isBuffer(chunk) || chunk instanceof Uint8Array)) {
      throw new Error('Unsupported status media stream chunk');
    }
    if (!chunk.length) continue;
    if (size + chunk.length > maxBytes) {
      throw new Error('Downloaded status media exceeds the safety limit');
    }
    const required = size + chunk.length;
    if (required > buffer.length) {
      const capacity = Math.min(maxBytes, Math.max(required, buffer.length * 2));
      const expanded = Buffer.allocUnsafe(capacity);
      buffer.copy(expanded, 0, 0, size);
      buffer = expanded;
    }
    Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).copy(buffer, size);
    size = required;
  }
  if (!size) throw new Error('Unsupported or empty status media');
  return buffer.subarray(0, size);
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

/**
 * Per-socket, in-memory status index. It retains message references only;
 * media is downloaded solely after an explicit .save command.
 */
export class StatusSaver {
  constructor({
    downloadMedia,
    sendMessage,
    now = Date.now,
    maxStatuses = MAX_STATUSES,
    ttlMs = STATUS_TTL_MS,
    maxMediaBytes = MAX_MEDIA_BYTES,
    selfJids = []
  } = {}) {
    if (typeof downloadMedia !== 'function' || typeof sendMessage !== 'function') {
      throw new Error('Status media download and private delivery functions are required');
    }
    this.downloadMedia = downloadMedia;
    this.sendMessage = sendMessage;
    this.now = now;
    this.maxStatuses = maxStatuses;
    this.ttlMs = ttlMs;
    if (!Number.isSafeInteger(maxMediaBytes) || maxMediaBytes < 1 || maxMediaBytes > MAX_MEDIA_BYTES) {
      throw new Error('Invalid status media safety limit');
    }
    this.maxMediaBytes = maxMediaBytes;
    this.selfJids = new Set(selfJids.map(canonicalJid).filter(Boolean));
    this.statuses = new Map();
    this.saved = new Set();
    this.saving = new Set();
  }

  setSelfJids(jids = []) {
    this.selfJids = new Set(jids.map(canonicalJid).filter(Boolean));
  }

  isSelfChat(jid) {
    const canonical = canonicalJid(jid);
    return Boolean(canonical && this.selfJids.has(canonical));
  }

  prune() {
    const cutoff = this.now() - this.ttlMs;
    for (const [id, entry] of this.statuses) {
      if (entry.timestamp < cutoff) {
        this.statuses.delete(id);
        this.saved.delete(id);
      }
    }
    while (this.statuses.size > this.maxStatuses) {
      const oldest = this.statuses.keys().next().value;
      this.statuses.delete(oldest);
      this.saved.delete(oldest);
    }
  }

  capture(item) {
    const key = item?.key;
    if (key?.remoteJid !== 'status@broadcast' ||
        typeof key.id !== 'string' || !key.id ||
        (typeof key.participant !== 'string' && key.fromMe !== true)) return false;
    const details = mediaDetails(item);
    if (!details) return false;
    const owner = key.fromMe === true ? 'self' : key.participant;
    const id = owner + ':' + key.id;
    const receivedAt = this.now();
    this.statuses.delete(id);
    this.statuses.set(id, {
      id,
      item,
      type: details.type,
      caption: typeof details.media.caption === 'string' ? details.media.caption : '',
      participant: owner,
      timestamp: timestampMs(item, receivedAt),
      receivedAt
    });
    this.prune();
    return true;
  }

  list() {
    this.prune();
    return [...this.statuses.values()].sort((a, b) => b.timestamp - a.timestamp);
  }

  async save(selector, destinationJid) {
    if (typeof destinationJid !== 'string' || !this.selfJids.has(canonicalJid(destinationJid))) {
      throw new Error('Status media can only be delivered to the linked account self-chat');
    }
    const available = this.list();
    let selected;
    if (selector === 'all') {
      selected = available;
    } else {
      const index = Number(selector);
      if (!Number.isSafeInteger(index) || index < 1 || index > available.length) {
        return { saved: 0, failed: 0, skipped: 0, total: available.length, invalid: true };
      }
      selected = [available[index - 1]];
    }

    let saved = 0;
    let failed = 0;
    let skipped = 0;
    for (const entry of selected) {
      if (this.saved.has(entry.id) || this.saving.has(entry.id)) {
        skipped += 1;
        continue;
      }
      this.saving.add(entry.id);
      try {
        const sourceMedia = mediaDetails(entry.item)?.media;
        const declaredBytes = declaredMediaBytes(sourceMedia);
        // Reject media with an advertised size above the limit before Baileys
        // allocates a complete buffer. The downloaded buffer is checked again
        // because remote metadata is not trusted.
        if (declaredBytes !== null && declaredBytes > BigInt(this.maxMediaBytes)) {
          throw new Error('Declared status media size exceeds the safety limit');
        }
        const downloaded = await this.downloadMedia(entry.item);
        const buffer = await boundedMediaBuffer(downloaded, this.maxMediaBytes);
        const content = sourceMedia;
        const payload = entry.type === 'image'
          ? { image: buffer, mimetype: content?.mimetype || 'image/jpeg', ...(entry.caption ? { caption: entry.caption } : {}) }
          : { video: buffer, mimetype: content?.mimetype || 'video/mp4', ...(entry.caption ? { caption: entry.caption } : {}), ...(content?.gifPlayback === true ? { gifPlayback: true } : {}) };
        // Deliberately no participant mention, quoted status, or send to the
        // status owner. The only destination is this session's verified self-chat.
        await this.sendMessage(destinationJid, payload);
        this.saved.add(entry.id);
        saved += 1;
      } catch {
        failed += 1;
      } finally {
        this.saving.delete(entry.id);
      }
    }
    return { saved, failed, skipped, total: selected.length };
  }

  clear() {
    const count = this.statuses.size;
    this.statuses.clear();
    this.saved.clear();
    return count;
  }
}

export default StatusSaver;

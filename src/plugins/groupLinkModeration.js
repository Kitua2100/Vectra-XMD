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

export function extractMessageText(message) {
  const content = unwrapMessage(message);
  return content.conversation
    ?? content.extendedTextMessage?.text
    ?? content.imageMessage?.caption
    ?? content.videoMessage?.caption
    ?? content.documentMessage?.caption
    ?? content.audioMessage?.caption
    ?? '';
}

/** Detect URL-like domains with or without a protocol; email addresses alone are not links. */
export function containsExternalLink(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const candidates = value.match(/(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>()]+|(?:^|[\s([{])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:\/[^\s<>()]*)?/gi);
  if (!candidates) return false;
  return candidates.some(candidate => {
    const cleaned = candidate.trim().replace(/[.,!?;:'"\]}]+$/g, '');
    const hostLike = cleaned.replace(/^(?:https?:\/\/|ftp:\/\/|www\.)/i, '').split(/[/:?#]/, 1)[0];
    return hostLike.includes('.') && !hostLike.startsWith('.') && !hostLike.endsWith('.');
  });
}

function canonicalJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  return user && ['s.whatsapp.net', 'lid'].includes(server) ? user + '@' + server : null;
}

function isAdmin(participant) {
  return participant?.admin === 'admin' || participant?.admin === 'superadmin';
}

function isFailed(result) {
  return result?.status === 'error' || Number(result?.status) >= 400;
}

/** Apply a persisted group anti-link policy to a single incoming group message. */
export async function moderateGroupLink({ sessionId, socket, store, item }) {
  const groupJid = item?.key?.remoteJid;
  if (typeof groupJid !== 'string' || !groupJid.endsWith('@g.us') ||
      item?.key?.fromMe === true || !containsExternalLink(extractMessageText(item.message))) {
    return { action: 'none' };
  }

  const policy = store.get(sessionId, groupJid);
  if (policy.mode === 'off') return { action: 'none' };

  const sender = canonicalJid(item.key.participant);
  if (!sender) return { action: 'ignored', reason: 'unknown-sender' };

  const metadata = await socket.groupMetadata(groupJid);
  if (!Array.isArray(metadata?.participants)) return { action: 'ignored', reason: 'invalid-metadata' };
  const ownJids = [socket.user?.id, socket.user?.lid].map(canonicalJid).filter(Boolean);
  const bot = metadata.participants.find(participant => ownJids.includes(canonicalJid(participant.id)));
  if (!isAdmin(bot)) return { action: 'ignored', reason: 'bot-not-admin' };

  const member = metadata.participants.find(participant => canonicalJid(participant.id) === sender);
  if (!member || isAdmin(member) || (metadata.owner && canonicalJid(metadata.owner) === sender) ||
      ownJids.includes(sender)) {
    return { action: 'ignored', reason: 'protected-member' };
  }

  // Delete the offending message first. A deletion failure is logged, but does
  // not silently disable enforcement when WhatsApp still permits member removal.
  try {
    await socket.sendMessage(groupJid, { delete: item.key });
  } catch (error) {
    console.error('Anti-link message deletion failed:', error?.message || 'unknown error');
  }

  if (policy.mode === 'kick') {
    const results = await socket.groupParticipantsUpdate(groupJid, [member.id], 'remove');
    if (Array.isArray(results) && results.some(isFailed)) {
      return { action: 'failed', reason: 'remove-failed' };
    }
    await socket.sendMessage(groupJid, {
      text: '🚫 External links are not allowed. A member was removed for posting a link.'
    });
    return { action: 'kicked', userJid: sender };
  }

  const warnings = await store.addWarning(sessionId, groupJid, sender);
  if (warnings >= 3) {
    const results = await socket.groupParticipantsUpdate(groupJid, [member.id], 'remove');
    if (Array.isArray(results) && results.some(isFailed)) {
      await store.clearWarnings(sessionId, groupJid, sender);
      return { action: 'failed', reason: 'remove-failed' };
    }
    await socket.sendMessage(groupJid, {
      text: '⛔ Third anti-link warning reached. The member has been removed.'
    });
    return { action: 'kicked', userJid: sender, warnings };
  }

  await socket.sendMessage(groupJid, {
    text: '⚠️ External links are not allowed in this group. Warning ' + warnings + '/3.'
  });
  return { action: 'warned', userJid: sender, warnings };
}

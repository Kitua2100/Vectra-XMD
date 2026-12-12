const MAX_TARGETS = 10;
const MAX_GROUP_MENTIONS = 1024;

function unwrapMessage(message) {
  // Hosted dispatch supplies a full Baileys WAMessage; legacy callers may
  // supply the inner proto message directly. Normalize both shapes.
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

function canonicalJid(value) {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at <= 0) return null;
  const user = value.slice(0, at).split(':', 1)[0];
  const server = value.slice(at + 1);
  return user && ['s.whatsapp.net', 'lid'].includes(server) ? `${user}@${server}` : null;
}

function isAdmin(participant) {
  return participant?.admin === 'admin' || participant?.admin === 'superadmin';
}

function getInvokerJid(message) {
  return canonicalJid(message?.key?.participant ?? message?.participant ?? message?.sender);
}

function assertInvokerAdmin(message, participants) {
  const invokerJid = getInvokerJid(message);
  const invoker = invokerJid && participants.find(item => canonicalJid(item.id) === invokerJid);
  if (!isAdmin(invoker)) throw new Error('Only group admins can use .mute or .unmute.');
}

async function getGroupContext(socket, chatJid) {
  if (typeof chatJid !== 'string' || !chatJid.endsWith('@g.us')) {
    throw new Error('Use this command inside a WhatsApp group.');
  }
  const metadata = await socket.groupMetadata(chatJid);
  if (!Array.isArray(metadata?.participants)) throw new Error('WhatsApp returned invalid group membership data.');
  const ownJids = [socket.user?.id, socket.user?.lid].map(canonicalJid).filter(Boolean);
  const bot = metadata.participants.find(item => ownJids.includes(canonicalJid(item.id)));
  if (!isAdmin(bot)) throw new Error('Vectra must be a group admin to use this command.');
  return metadata;
}

function getMentionedJids(message) {
  const unwrapped = unwrapMessage(message);
  const content = unwrapped.extendedTextMessage
    ?? unwrapped.imageMessage
    ?? unwrapped.videoMessage
    ?? unwrapped.documentMessage
    ?? {};
  const context = content.contextInfo ?? {};
  return {
    mentioned: Array.isArray(context.mentionedJid) ? context.mentionedJid : [],
    quotedParticipant: context.participant
  };
}

function resolveTargets(args, message, participants) {
  const { mentioned, quotedParticipant } = getMentionedJids(message);
  const requested = [...mentioned];
  if (quotedParticipant) requested.push(quotedParticipant);
  if (!requested.length && args.trim()) {
    for (const token of args.trim().split(/[\s,]+/)) {
      const digits = token.replace(/^\+/, '').replace(/[^0-9]/g, '');
      if (digits.length >= 5 && digits.length <= 15) requested.push(`${digits}@s.whatsapp.net`);
    }
  }
  const participantByJid = new Map(participants.map(item => [canonicalJid(item.id), item]));
  const unique = [...new Set(requested.map(canonicalJid).filter(Boolean))];
  if (!unique.length) throw new Error('Mention, reply to, or provide a phone number for at least one group member.');
  if (unique.length > MAX_TARGETS) throw new Error(`You can manage at most ${MAX_TARGETS} members per command.`);
  const targets = unique.map(jid => participantByJid.get(jid)).filter(Boolean);
  if (targets.length !== unique.length) throw new Error('One or more targets are not members of this group.');
  return targets;
}

function getCommandBody(message) {
  const unwrapped = unwrapMessage(message);
  return unwrapped.conversation
    ?? unwrapped.extendedTextMessage?.text
    ?? unwrapped.imageMessage?.caption
    ?? unwrapped.videoMessage?.caption
    ?? unwrapped.documentMessage?.caption
    ?? '';
}

function formatDate(timestamp) {
  if (!Number.isFinite(Number(timestamp)) || Number(timestamp) <= 0) return 'Unknown';
  return new Date(Number(timestamp) * 1000).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export function registerGroupCommands(router, socket, { groupProtectionStore, sessionId } = {}) {
  const groupInfo = async ({ chatJid, reply }) => {
    try {
      if (typeof chatJid !== 'string' || !chatJid.endsWith('@g.us')) throw new Error('Use .gpinfo inside a WhatsApp group.');
      const metadata = await socket.groupMetadata(chatJid);
      if (!Array.isArray(metadata?.participants)) throw new Error('WhatsApp returned invalid group information.');
      const admins = metadata.participants.filter(isAdmin);
      const owner = metadata.owner ? metadata.owner.split('@')[0] : 'Unknown';
      const description = metadata.desc?.trim() || 'No description';
      await reply(`*GROUP INFORMATION*\n\n*Name:* ${metadata.subject || 'Unknown'}\n*Group ID:* ${chatJid}\n*Description:* ${description}\n*Created:* ${formatDate(metadata.creation)}\n*Owner:* ${owner}\n*Members:* ${metadata.participants.length}\n*Admins:* ${admins.length}`);
    } catch (error) {
      await reply(error.message || 'Unable to retrieve group information.');
    }
  };
  router.register('gpinfo', groupInfo);
  router.register('ginfo', groupInfo);
  router.register('groupinfo', groupInfo);
  router.register('tagall', async ({ chatJid, args, message, reply }) => {
    try {
      const metadata = await getGroupContext(socket, chatJid);
      const members = metadata.participants.slice(0, MAX_GROUP_MENTIONS);
      const mentions = members.map(item => item.id);
      const roster = members.map(item => `@${item.id.split('@')[0]}`).join('\\n');
      const note = args.trim() || 'Attention everyone';
      const text = `乂 *Attention Everyone* 乂\\n\\n*Message:* ${note}\\n\\n${roster}`;
      await socket.sendMessage(chatJid, { text, mentions }, { quoted: message });
    } catch (error) {
      await reply(error.message || 'Unable to tag group members.');
    }
  });

  router.register('hidetag', async ({ chatJid, args, message, reply }) => {
    try {
      const metadata = await getGroupContext(socket, chatJid);
      const mentions = metadata.participants.slice(0, MAX_GROUP_MENTIONS).map(item => item.id);
      const quotedText = getCommandBody(message);
      const note = args.trim() || quotedText.replace(/^\S+/, '').trim() || 'Attention everyone';
      await socket.sendMessage(chatJid, { text: note, mentions }, { quoted: message });
    } catch (error) {
      await reply(error.message || 'Unable to send a hidden tag.');
    }
  });

  const registerParticipantAction = (name, action, verb) => {
    router.register(name, async ({ chatJid, args, message, reply }) => {
      try {
        const metadata = await getGroupContext(socket, chatJid);
        const targets = resolveTargets(args, message, metadata.participants);
        const ownJids = [socket.user?.id, socket.user?.lid].map(canonicalJid).filter(Boolean);
        if (action === 'demote' && targets.some(item => ownJids.includes(canonicalJid(item.id)))) {
          throw new Error('Vectra cannot demote itself with this command.');
        }
        if (action === 'remove') {
          const owner = canonicalJid(metadata.owner);
          if (targets.some(item => ownJids.includes(canonicalJid(item.id)))) {
            throw new Error('Vectra cannot remove itself with this command.');
          }
          if (owner && targets.some(item => canonicalJid(item.id) === owner)) {
            throw new Error('The group owner cannot be removed by this command.');
          }
        }
        const results = await socket.groupParticipantsUpdate(chatJid, targets.map(item => item.id), action);
        const failed = Array.isArray(results) ? results.filter(item => Number(item.status) >= 400 || item.status === 'error') : [];
        if (failed.length) {
          await reply(`WhatsApp completed ${targets.length - failed.length} of ${targets.length} requested changes. Check group permissions and try again for the remaining members.`);
          return;
        }
        await reply(`${verb} completed for ${targets.length} group member(s).`);
      } catch (error) {
        await reply(error.message || `Unable to ${verb.toLowerCase()} group members.`);
      }
    });
  };
  registerParticipantAction('promote', 'promote', 'Promotion');
  registerParticipantAction('admin', 'promote', 'Promotion');
  registerParticipantAction('demote', 'demote', 'Demotion');
  registerParticipantAction('unadmin', 'demote', 'Demotion');
  registerParticipantAction('kick', 'remove', 'Removal');
  registerParticipantAction('remove', 'remove', 'Removal');
  let lastInviteAt = 0;
  const sendGroupLink = async ({ chatJid, reply }) => {
    try {
      const metadata = await getGroupContext(socket, chatJid);
      if (typeof socket.groupInviteCode !== 'function') throw new Error('WhatsApp invite links are unavailable.');
      const code = await socket.groupInviteCode(chatJid);
      if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(code)) throw new Error('WhatsApp returned an invalid group invite link.');
      await socket.sendMessage(chatJid, {
        text: 'https://chat.whatsapp.com/' + code + '\n\nGroup: ' + (metadata.subject || 'WhatsApp group')
      });
    } catch (error) {
      await reply(error.message || 'Unable to retrieve the group invite link.');
    }
  };
  router.register('linkgc', sendGroupLink);
  router.register('grouplink', sendGroupLink);

  const sendInvite = async ({ chatJid, args, reply }, { allowGroupShare = false } = {}) => {
    try {
      const metadata = await getGroupContext(socket, chatJid);
      const number = args.trim().replace(/^\+/, '');
      if (number && !/^[1-9]\d{7,14}$/.test(number)) {
        throw new Error('Usage: .invite [254712345678] (include country code, digits only).');
      }
      if (!number && !allowGroupShare) {
        throw new Error('Usage: .add 254712345678 (include country code, digits only). Use .invite to share the link in this group.');
      }
      if (Date.now() - lastInviteAt < 15_000) {
        throw new Error('Please wait 15 seconds before sending another group invitation.');
      }
      if (typeof socket.groupInviteCode !== 'function') throw new Error('WhatsApp invite links are unavailable.');
      const code = await socket.groupInviteCode(chatJid);
      if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(code)) throw new Error('WhatsApp returned an invalid group invite link.');
      const link = 'https://chat.whatsapp.com/' + code;
      if (!number) {
        await socket.sendMessage(chatJid, {
          text: link + '\n\n*Group:* ' + (metadata.subject || 'WhatsApp group')
        });
        lastInviteAt = Date.now();
        await reply('Group invite link shared in this group.');
        return;
      }
      const targetJid = number + '@s.whatsapp.net';
      await socket.sendMessage(targetJid, {
        text: 'You have been invited to join "' + (metadata.subject || 'a WhatsApp group') +
          '".\n\nJoin using this link: ' + link
      });
      lastInviteAt = Date.now();
      await reply('Group invitation sent to +' + number + '.');
    } catch (error) {
      await reply(error.message || 'Unable to send the group invitation.');
    }
  };
  router.register('invite', context => sendInvite(context, { allowGroupShare: true }));
  router.register('add', context => sendInvite(context));

  router.register('join', async ({ chatJid, args, reply }) => {
    try {
      const ownJids = [socket.user?.id, socket.user?.lid].map(canonicalJid).filter(Boolean);
      if (!ownJids.includes(canonicalJid(chatJid))) {
        throw new Error('For safety, use .join in your WhatsApp self-chat, not inside a group.');
      }
      const input = args.trim();
      if (!input) throw new Error('Usage: .join https://chat.whatsapp.com/INVITE_CODE (send the group invite link or code).');
      let code = input;
      if (/^https?:\/\//i.test(input)) {
        let url;
        try { url = new URL(input); } catch { throw new Error('That group invite link is invalid.'); }
        if (url.protocol !== 'https:' || url.hostname !== 'chat.whatsapp.com' ||
            url.username || url.password || url.port || url.pathname.split('/').filter(Boolean).length !== 1) {
          throw new Error('Use a valid https://chat.whatsapp.com/ invite link.');
        }
        code = url.pathname.slice(1);
      }
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) {
        throw new Error('Invalid invite code. Send a WhatsApp group invite link or its code.');
      }
      if (typeof socket.groupAcceptInvite !== 'function') throw new Error('Joining groups is unavailable in this WhatsApp connection.');
      const groupJid = await socket.groupAcceptInvite(code);
      if (typeof groupJid !== 'string' || !groupJid.endsWith('@g.us')) {
        throw new Error('WhatsApp did not confirm that Vectra joined the group.');
      }
      await reply('Vectra successfully joined the group.');
    } catch (error) {
      await reply(error.message || 'Unable to join the group. The invite may be invalid, expired, or revoked.');
    }
  });

  router.register('exit', async ({ chatJid, reply }) => {
    if (typeof chatJid !== 'string' || !chatJid.endsWith('@g.us')) {
      await reply('Use .exit inside the WhatsApp group Vectra should leave.');
      return;
    }
    if (typeof socket.groupLeave !== 'function') {
      await reply('Leaving groups is unavailable in this WhatsApp connection.');
      return;
    }
    try {
      await socket.groupLeave(chatJid);
      // The bot may no longer be allowed to post in the group after leaving.
      try { await reply('Vectra has left this group.'); } catch {}
    } catch (error) {
      await reply(error.message || 'Unable to leave this group.');
    }
  });

  const revokeGroupLink = async ({ chatJid, reply }) => {
    try {
      await getGroupContext(socket, chatJid);
      if (typeof socket.groupRevokeInvite !== 'function') throw new Error('WhatsApp invite-link revocation is unavailable.');
      await socket.groupRevokeInvite(chatJid);
      await reply('The group invite link has been revoked. Use .linkgc to get the new link.');
    } catch (error) {
      await reply(error.message || 'Unable to revoke the group invite link.');
    }
  };
  router.register('revoke', revokeGroupLink);
  router.register('revokelink', revokeGroupLink);

  router.register('setdesc', async ({ chatJid, args, reply }) => {
    try {
      await getGroupContext(socket, chatJid);
      const description = args.trim();
      if (!description) throw new Error('Usage: .setdesc your new group description');
      if (description.length > 512) throw new Error('Group description is too long (maximum 512 characters).');
      await socket.groupUpdateDescription(chatJid, description);
      await reply('Group description updated.');
    } catch (error) {
      await reply(error.message || 'Unable to update the group description.');
    }
  });

  router.register('setgroupname', async ({ chatJid, args, reply }) => {
    try {
      await getGroupContext(socket, chatJid);
      const subject = args.trim();
      if (!subject) throw new Error('Usage: .setgroupname your new group name');
      if (subject.length > 25) throw new Error('Group name is too long (maximum 25 characters).');
      await socket.groupUpdateSubject(chatJid, subject);
      await reply('Group name updated.');
    } catch (error) {
      await reply(error.message || 'Unable to update the group name.');
    }
  });

  router.register('antilink', async ({ chatJid, args, reply }) => {
    try {
      if (!groupProtectionStore || typeof sessionId !== 'string') {
        throw new Error('Anti-link protection storage is unavailable.');
      }
      if (typeof chatJid !== 'string' || !chatJid.endsWith('@g.us')) {
        throw new Error('Use .antilink inside a WhatsApp group.');
      }
      const setting = args.trim().toLowerCase() || 'status';
      if (!['off', 'kick', 'warn', 'status'].includes(setting)) {
        throw new Error('Usage: .antilink kick|warn|off|status');
      }
      if (setting === 'kick' || setting === 'warn') {
        await getGroupContext(socket, chatJid);
      }
      if (setting === 'status') {
        const policy = groupProtectionStore.get(sessionId, chatJid);
        const warningCount = Object.values(policy.warnings).reduce((total, count) => total + count, 0);
        await reply('*ANTI-LINK PROTECTION*\nMode: ' + policy.mode.toUpperCase() +
          '\nScope: All external links' +
          '\nWarnings tracked: ' + warningCount +
          (policy.mode === 'warn' ? '\nThird warning results in removal.' : ''));
        return;
      }
      await groupProtectionStore.setMode(sessionId, chatJid, setting);
      await reply('✅ Anti-link protection is now *' + setting.toUpperCase() +
        '* for this group. All external links are ' +
        (setting === 'off' ? 'allowed.' : 'blocked.') +
        (setting === 'warn' ? ' Three warnings result in removal.' : ''));
    } catch (error) {
      await reply(error.message || 'Unable to update anti-link protection.');
    }
  });

  const setGroupMessaging = async ({ chatJid, args, message, reply }, muted) => {
    try {
      if (args.trim()) throw new Error(muted
        ? 'Usage: .mute (temporary mute durations are not supported yet).'
        : 'Usage: .unmute');
      const metadata = await getGroupContext(socket, chatJid);
      assertInvokerAdmin(message, metadata.participants);
      if (typeof socket.groupSettingUpdate !== 'function') {
        throw new Error('WhatsApp group settings are unavailable.');
      }
      await socket.groupSettingUpdate(chatJid, muted ? 'announcement' : 'not_announcement');
      await reply(muted
        ? '🔇 Group muted. Only admins can send messages.'
        : '🔊 Group unmuted. All members can send messages.');
    } catch (error) {
      await reply(error.message || (muted ? 'Unable to mute this group.' : 'Unable to unmute this group.'));
    }
  };
  router.register('mute', context => setGroupMessaging(context, true));
  router.register('unmute', context => setGroupMessaging(context, false));

  router.register('group', async ({ chatJid, args, reply }) => {
    try {
      await getGroupContext(socket, chatJid);
      const setting = args.trim().toLowerCase();
      if (!['open', 'close'].includes(setting)) {
        throw new Error('Usage: .group open|close (Vectra must be a group admin).');
      }
      if (typeof socket.groupSettingUpdate !== 'function') {
        throw new Error('WhatsApp group settings are unavailable.');
      }
      await socket.groupSettingUpdate(chatJid, setting === 'close' ? 'announcement' : 'not_announcement');
      await reply('Group is now ' + (setting === 'close' ? 'closed' : 'open') + '.');
    } catch (error) {
      await reply(error.message || 'Unable to update group settings.');
    }
  });

}

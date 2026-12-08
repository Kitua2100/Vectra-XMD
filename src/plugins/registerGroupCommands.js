function sameJid(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const normalize = value => value.replace(/:\\d+(?=@)/, '');
  return normalize(left) === normalize(right);
}

async function getGroupContext(socket, jid) {
  if (!jid?.endsWith('@g.us')) throw new Error('This command can only be used in a group.');
  if (!socket?.user?.id || typeof socket.groupMetadata !== 'function') {
    throw new Error('Group information is unavailable for this connection.');
  }
  const metadata = await socket.groupMetadata(jid);
  const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
  const bot = typeof socket.decodeJid === 'function'
    ? await socket.decodeJid(socket.user.id)
    : socket.user.id;
  const botParticipant = participants.find(participant => sameJid(participant.id, bot));
  if (!botParticipant?.admin) throw new Error('Vectra-XMD must be a group admin to use this command.');
  return { metadata, participants };
}

function formatGroupInfo(metadata, participants) {
  const admins = participants.filter(participant => participant.admin).length;
  const created = metadata.creation
    ? new Date(Number(metadata.creation) * 1000).toUTCString()
    : 'Unknown';
  return [
    '*Vectra-XMD — Group Information*',
    `Name: ${metadata.subject || 'Unknown'}`,
    `Description: ${metadata.desc || 'No description'}`,
    `Created: ${created}`,
    `Members: ${participants.length}`,
    `Admins: ${admins}`
  ].join('\\n');
}

export function registerGroupCommands(router) {
  router.register('gpinfo', async ({ socket, jid, reply }) => {
    try {
      const { metadata, participants } = await getGroupContext(socket, jid);
      await reply(formatGroupInfo(metadata, participants));
    } catch (error) {
      await reply(error.message || 'Unable to retrieve group information.');
    }
  });

  router.register('tagall', async ({ socket, jid, args, reply }) => {
    try {
      const { participants } = await getGroupContext(socket, jid);
      if (participants.length > 256) throw new Error('This group is too large for a single mention message.');
      const mentions = participants.map(participant => participant.id).filter(id => typeof id === 'string');
      if (!mentions.length) throw new Error('No group members were found.');
      const lines = mentions.map(id => `@ ${id.split('@')[0]}`);
      await socket.sendMessage(jid, {
        text: `*Attention Everyone*\\n${args.trim() || 'Please take note.'}\\n\\n${lines.join('\\n')}`,
        mentions
      });
    } catch (error) {
      await reply(error.message || 'Unable to mention group members.');
    }
  });

  router.register('hidetag', async ({ socket, jid, args, reply }) => {
    try {
      const { participants } = await getGroupContext(socket, jid);
      if (participants.length > 256) throw new Error('This group is too large for a single mention message.');
      const mentions = participants.map(participant => participant.id).filter(id => typeof id === 'string');
      if (!mentions.length) throw new Error('No group members were found.');
      await socket.sendMessage(jid, {
        text: args.trim() || ' ',
        mentions
      });
    } catch (error) {
      await reply(error.message || 'Unable to send hidden mention.');
    }
  });
}

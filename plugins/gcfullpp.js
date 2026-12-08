import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { Jimp, JimpMime } from 'jimp';
import config from '../config.cjs';

const updateGroupPicture = async (m, sock) => {
  const prefix = config.PREFIX;
  const cmd = m.body.startsWith(prefix) ? m.body.slice(prefix.length).split(' ')[0].toLowerCase() : '';
  if (cmd !== 'gcpp') return;
  if (!m.isGroup) return m.reply('❌ This command can only be used in groups.');
  const metadata = await sock.groupMetadata(m.from);
  const participant = metadata.participants.find(p => p.id === m.sender);
  if (!participant?.admin) return m.reply('❌ You must be a group admin to use this command.');
  if (!m.quoted?.message?.imageMessage) return m.reply('⚠️ Please reply to an image to set as group profile picture.');
  await m.React('⏳');
  try {
    const media = await downloadMediaMessage(m.quoted, 'buffer', {});
    if (!media) throw new Error('Image download failed');
    const image = await Jimp.read(media);
    const size = Math.max(image.bitmap.width, image.bitmap.height);
    const square = new Jimp({ width: size, height: size, color: 0x000000ff });
    square.composite(image, Math.round((size - image.bitmap.width) / 2), Math.round((size - image.bitmap.height) / 2));
    square.resize({ w: 512, h: 512 });
    await sock.updateProfilePicture(m.from, await square.getBuffer(JimpMime.jpeg));
    await m.React('✅');
    return sock.sendMessage(m.from, { text: '✅ Group profile picture updated successfully!', mentions: [m.sender] }, { quoted: m });
  } catch (error) {
    console.error('Error setting group profile picture:', error?.message || error);
    await m.React('❌');
    return m.reply('❌ Failed to update group picture.');
  }
};
export default updateGroupPicture;

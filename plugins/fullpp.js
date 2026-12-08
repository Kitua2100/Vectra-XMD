import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { Jimp, JimpMime } from 'jimp';
import config from '../config.cjs';

const setProfilePicture = async (m, sock) => {
  const botNumber = await sock.decodeJid(sock.user.id);
  const prefix = config.PREFIX;
  const cmd = m.body.startsWith(prefix) ? m.body.slice(prefix.length).split(' ')[0].toLowerCase() : '';
  if (cmd !== 'fullpp') return;
  if (m.sender !== botNumber) return m.reply('❌ This command can only be used by the bot itself.');
  if (!m.quoted?.message?.imageMessage) return m.reply('⚠️ Please reply to an image to set as profile picture.');
  await m.React('⏳');
  try {
    let media;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { media = await downloadMediaMessage(m.quoted, 'buffer'); if (media) break; }
      catch (error) { if (attempt === 2) throw error; }
    }
    if (!media) throw new Error('Image download failed');
    let image = await Jimp.read(media);
    const size = Math.max(image.bitmap.width, image.bitmap.height);
    if (image.bitmap.width !== image.bitmap.height) {
      const square = new Jimp({ width: size, height: size, color: 0x000000ff });
      square.composite(image, Math.round((size - image.bitmap.width) / 2), Math.round((size - image.bitmap.height) / 2));
      image = square;
    }
    image.resize({ w: 640, h: 640 });
    await sock.updateProfilePicture(botNumber, await image.getBuffer(JimpMime.jpeg));
    await m.React('✅');
    return sock.sendMessage(m.from, { text: '✅ Profile picture updated successfully!' }, { quoted: m });
  } catch (error) {
    console.error('Error setting profile picture:', error?.message || error);
    await m.React('❌');
    return m.reply('❌ An error occurred while updating the profile picture.');
  }
};
export default setProfilePicture;

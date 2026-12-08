import { Jimp } from 'jimp';
import jsQR from 'jsqr';
import config from '../config.cjs';

const readqr = async (m) => {
  try {
    const prefix = config.PREFIX;
    const cmd = m.body.startsWith(prefix)
      ? m.body.slice(prefix.length).split(' ')[0].toLowerCase()
      : '';

    if (cmd !== 'readqr') return;

    if (!m.quoted || m.quoted.mtype !== 'imageMessage') {
      return m.reply('Please quote an image containing a QR code with a caption.');
    }

    const buffer = await m.quoted.download();
    const image = await Jimp.read(buffer);
    const { data, width, height } = image.bitmap;
    const code = jsQR(new Uint8ClampedArray(data), width, height);

    if (!code) {
      return m.reply('QR code not found or could not be decoded.');
    }

    return m.reply(`Decoded QR code: ${code.data}`);
  } catch (error) {
    console.error('QR processing failed:', error?.message || error);
    return m.reply('An error occurred while processing the command.');
  }
};

export default readqr;

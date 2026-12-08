import config from '../config.cjs';

const removeBackground = async (m, sock) => {
  const prefix = config.PREFIX;
  const cmd = m.body.startsWith(prefix) ? m.body.slice(prefix.length).split(/\s+/)[0].toLowerCase() : '';
  if (!['removebg', 'nobg'].includes(cmd)) return;
  if (!m.quoted || m.quoted.mtype !== 'imageMessage') {
    return m.reply(`Reply to an image with ${prefix + cmd} to remove its background.`);
  }
  const apiKey = String(config.REMOVE_BG_API_KEY || '').trim();
  if (!apiKey) return m.reply('Background removal is not configured. The service administrator must set REMOVE_BG_API_KEY.');
  try {
    const media = await m.quoted.download();
    if (!media?.length) throw new Error('The image could not be downloaded.');
    const form = new FormData();
    form.append('size', 'regular');
    form.append('image_file', new Blob([media], { type: 'application/octet-stream' }), 'image');
    const response = await fetch('https://api.remove.bg/v1.0/removebg', {
      method: 'POST', headers: { 'X-Api-Key': apiKey }, body: form,
      signal: AbortSignal.timeout(60000)
    });
    if (!response.ok) throw new Error(`remove.bg returned HTTP ${response.status}: ${(await response.text()).slice(0, 500)}`);
    const output = Buffer.from(await response.arrayBuffer());
    if (!output.length) throw new Error('The service returned an empty image.');
    await sock.sendMessage(m.from, { image: output, mimetype: 'image/png', caption: `Background removed successfully for ${m.pushName || 'you'}.` }, { quoted: m });
  } catch (error) {
    console.error('Background removal failed:', error?.message || error);
    await m.reply('Background removal failed. Please try again later.');
  }
};
export default removeBackground;

import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import webp from 'node-webpmux';

const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 48 * 1024 * 1024;
const MAX_DURATION_SECONDS = 180;
const MAX_TEXT_LENGTH = 80;

function unwrap(message) {
  let current = message;
  for (let i = 0; i < 5; i += 1) {
    const next = current?.ephemeralMessage?.message
      ?? current?.viewOnceMessage?.message
      ?? current?.viewOnceMessageV2?.message
      ?? current?.documentWithCaptionMessage?.message;
    if (!next) break;
    current = next;
  }
  return current ?? {};
}

function mediaType(message) {
  const content = unwrap(message);
  if (content.imageMessage) return 'image';
  if (content.videoMessage) return 'video';
  if (content.audioMessage) return 'audio';
  if (content.stickerMessage) return 'sticker';
  return null;
}

function getSource(item, chatJid) {
  const content = unwrap(item?.message);
  const context = content.extendedTextMessage?.contextInfo
    ?? content.imageMessage?.contextInfo
    ?? content.videoMessage?.contextInfo
    ?? content.audioMessage?.contextInfo
    ?? content.stickerMessage?.contextInfo
    ?? {};
  if (context.quotedMessage) {
    return {
      key: {
        remoteJid: chatJid,
        id: context.stanzaId,
        participant: context.participant,
        fromMe: false
      },
      message: context.quotedMessage
    };
  }
  return item;
}

function parseTime(value) {
  if (/^\d+(?:\.\d{1,3})?$/.test(value)) return Number(value);
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d{1,3})?))?$/.exec(value);
  if (!match) return NaN;
  const hours = match[3] === undefined ? 0 : Number(match[1]);
  const minutes = match[3] === undefined ? Number(match[1]) : Number(match[2]);
  const seconds = match[3] === undefined ? Number(match[2]) : Number(match[3]);
  if (minutes > 59 || seconds >= 60) return NaN;
  return hours * 3600 + minutes * 60 + seconds;
}

function safeText(value) {
  const text = value.trim();
  if (!text || text.length > MAX_TEXT_LENGTH || /[\u0000-\u001f]/.test(text)) {
    throw new Error('Text must contain 1–80 printable characters.');
  }
  return text;
}

async function run(command, args, { timeoutMs = 45_000 } = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || command + ' failed.'));
    });
  });
}

async function withWorkspace(callback, prefix = 'vectra-media-') {
  // Prefer Vectra's writable private data volume over the OS temp directory.
  // Hardened systemd/container profiles may mount /tmp read-only.
  const base = process.env.VECTRA_MEDIA_TMPDIR
    || process.env.VECTRA_PRIVATE_DIR
    || path.resolve('private');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(path.join(base, '.' + prefix));
  try { return await callback(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

async function processMedia(buffer, type, args) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_INPUT_BYTES) {
    throw new Error('Media must be smaller than 32 MB.');
  }
  return withWorkspace(async directory => {
    const input = path.join(directory, 'input');
    const output = path.join(directory, 'output');
    await writeFile(input, buffer, { mode: 0o600 });
    let commandArgs;
    let resultType;
    if (type === 'sticker') {
      commandArgs = ['-y', '-i', input, '-t', '8', '-vf',
        "scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=yuva420p",
        '-an', '-vcodec', 'libwebp', '-loop', '0', '-q:v', '70', '-preset', 'picture', output + '.webp'];
      resultType = 'sticker';
    } else if (type === 'toimg') {
      commandArgs = ['-y', '-i', input, '-frames:v', '1', output + '.png'];
      resultType = 'image';
    } else if (type === 'mp3') {
      commandArgs = ['-y', '-i', input, '-vn', '-t', String(MAX_DURATION_SECONDS), '-codec:a', 'libmp3lame', '-b:a', '128k', output + '.mp3'];
      resultType = 'audio';
    } else if (type === 'mp4') {
      commandArgs = ['-y', '-i', input, '-t', String(MAX_DURATION_SECONDS), '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28',
        '-c:a', 'aac', '-movflags', '+faststart', output + '.mp4'];
      resultType = 'video';
    } else if (type === 'trim' || type === 'cut') {
      const [startText, endText] = args.trim().split(/\s+/);
      const start = parseTime(startText || '');
      const end = parseTime(endText || '');
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > MAX_DURATION_SECONDS) {
        throw new Error('Usage: .trim <start> <end> (seconds or MM:SS; maximum 3 minutes).');
      }
      commandArgs = ['-y', '-ss', String(start), '-i', input, '-t', String(end - start),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-c:a', 'aac', '-movflags', '+faststart', output + '.mp4'];
      resultType = 'video';
    } else if (type === 'reverse') {
      commandArgs = ['-y', '-i', input, '-t', String(MAX_DURATION_SECONDS), '-vf', 'reverse', '-af', 'areverse',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-c:a', 'aac', output + '.mp4'];
      resultType = 'video';
    } else if (type === 'compress') {
      commandArgs = ['-y', '-i', input, '-t', String(MAX_DURATION_SECONDS), '-vf',
        'scale=min(960\\,iw):-2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32',
        '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output + '.mp4'];
      resultType = 'video';
    } else {
      throw new Error('Unsupported media operation.');
    }
    await run('ffmpeg', commandArgs);
    const extension = type === 'sticker' ? '.webp'
      : type === 'toimg' ? '.png'
      : type === 'mp3' ? '.mp3'
      : type === 'mp4' || type === 'trim' || type === 'cut' || type === 'reverse' || type === 'compress' ? '.mp4' : '';
    const result = await readFile(output + extension || output);
    if (!result.length || result.length > MAX_OUTPUT_BYTES) throw new Error('Processed media exceeds the 48 MB output limit.');
    return { buffer: result, type: resultType };
  });
}

export function layoutStickerText(value) {
  const words = value.split(/\\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    // Split unusually long words so they cannot run beyond the sticker canvas.
    const chunks = word.match(/.{1,12}/gu) || [word];
    for (const chunk of chunks) {
      const candidate = line ? line + ' ' + chunk : chunk;
      if (candidate.length > 12 && line) {
        lines.push(line);
        line = chunk;
      } else {
        line = candidate;
      }
    }
  }
  if (line) lines.push(line);
  const longestLine = Math.max(...lines.map(item => item.length));
  const pointSize = Math.max(36, Math.min(
    104,
    Math.floor(420 / (lines.length * 1.18)),
    Math.floor(460 / (longestLine * 0.62))
  ));
  return { lines, pointSize };
}

async function makeTextSticker(text, animated = false) {
  const value = safeText(text)
    .replace(/%/g, '%%')
    .replace(/^@/, '\\@');
  const layout = layoutStickerText(value);
  const renderedText = layout.lines.join('\\n');
  return withWorkspace(async directory => {
    const png = path.join(directory, 'text.png');
    await run('convert', [
      '-size', '512x512', 'xc:none',
      '-font', 'DejaVu-Sans',
      '-pointsize', String(layout.pointSize),
      '-gravity', 'center',
      '-fill', 'white',
      '-stroke', '#222',
      '-strokewidth', '4',
      '-interline-spacing', '2',
      '-annotate', '+0+0', renderedText,
      png
    ]);
    const output = path.join(directory, 'sticker.webp');
    if (animated) {
      for (let i = 0; i < 8; i += 1) {
        const frame = path.join(directory, 'frame-' + i + '.png');
        await run('convert', [png, '-background', 'none', '-rotate', String((i % 2 ? 1 : -1) * (i + 1)), '-gravity', 'center', '-crop', '512x512+0+0', '+repage', frame]);
      }
      await run('ffmpeg', ['-y', '-framerate', '8', '-start_number', '0', '-i', path.join(directory, 'frame-%d.png'),
        '-loop', '0', '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '70', output]);
    } else {
      await run('ffmpeg', ['-y', '-i', png, '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '75', output]);
    }
    const buffer = await readFile(output);
    if (!buffer.length || buffer.length > MAX_OUTPUT_BYTES) throw new Error('Sticker output is too large.');
    return buffer;
  });
}

export function registerMediaCommands(router, socket, {
  downloadMedia = item => downloadMediaMessage(item, 'buffer', {})
} = {}) {
  const prefix = () => typeof router.prefix === 'function' ? router.prefix() : router.prefix;

  const getMedia = async (message, chatJid, accepted) => {
    const source = getSource(message, chatJid);
    const kind = mediaType(source?.message);
    if (!kind || !accepted.includes(kind)) {
      throw new Error('Reply to supported image, video, audio, or sticker media, then send the command.');
    }
    const buffer = await downloadMedia(source);
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_INPUT_BYTES) {
      throw new Error('Media must be smaller than 32 MB.');
    }
    return { buffer, kind, source };
  };

  const sendProcessed = async ({ message, chatJid, args, reply }, command) => {
    try {
      const accepted = command === 'toimg' ? ['sticker']
        : command === 'mp3' ? ['video', 'audio']
        : command === 'sticker' ? ['image', 'video']
        : ['video'];
      const { buffer } = await getMedia(message, chatJid, accepted);
      const result = await processMedia(buffer, command, args);
      const payload = result.type === 'sticker' ? { sticker: result.buffer }
        : result.type === 'image' ? { image: result.buffer, caption: 'Converted from sticker.' }
        : result.type === 'audio' ? { audio: result.buffer, mimetype: 'audio/mpeg', fileName: 'vectra-audio.mp3' }
        : { video: result.buffer, mimetype: 'video/mp4', caption: 'Processed by Vectra-XMD.' };
      await socket.sendMessage(chatJid, payload, { quoted: message });
    } catch (error) {
      await reply(error.message || 'Unable to process this media.');
    }
  };

  for (const command of ['sticker', 'toimg', 'mp3', 'mp4', 'trim', 'cut', 'reverse', 'compress']) {
    router.register(command, context => sendProcessed(context, command));
  }

  router.register('take', async ({ args, message, chatJid, reply }) => {
    const match = /^(\S{1,30})(?:\s+([\s\S]{1,60}))?$/.exec(args.trim());
    if (!match) return reply('Usage: ' + prefix() + 'take <pack-name> <author>');
    try {
      const { buffer } = await getMedia(message, chatJid, ['sticker']);
      await withWorkspace(async directory => {
        const input = path.join(directory, 'input.webp');
        const output = path.join(directory, 'output.webp');
        await writeFile(input, buffer, { mode: 0o600 });
        const image = new webp.Image();
        await image.load(input);
        const metadata = {
          'sticker-pack-id': 'vectra-xmd',
          'sticker-pack-name': match[1],
          'sticker-pack-publisher': match[2] || 'Vectra-XMD',
          emojis: ['']
        };
        const json = Buffer.from(JSON.stringify(metadata), 'utf8');
        const header = Buffer.from([0x49,0x49,0x2a,0x00,0x08,0x00,0x00,0x00,0x01,0x00,0x41,0x57,0x07,0x00,0x00,0x00,0x00,0x00,0x16,0x00,0x00,0x00]);
        const exif = Buffer.concat([header, json]);
        exif.writeUIntLE(json.length, 14, 4);
        image.exif = exif;
        await image.save(output);
        const updated = await readFile(output);
        await socket.sendMessage(chatJid, { sticker: updated }, { quoted: message });
      }, 'vectra-take-');
    } catch (error) { await reply(error.message || 'Unable to process this sticker.'); }
  });

  for (const command of ['emoji', 'ttp', 'attp']) {
    router.register(command, async ({ args, message, chatJid, reply }) => {
      try {
        const text = safeText(args);
        const buffer = await makeTextSticker(text, command === 'attp');
        await socket.sendMessage(chatJid, { sticker: buffer }, { quoted: message });
      } catch (error) { await reply(error.message || 'Unable to create the sticker.'); }
    });
  }
  return router;
}

export { mediaType, parseTime, safeText, processMedia, makeTextSticker };

import fs from 'node:fs/promises';
import path from 'node:path';
import axios from 'axios';
import config from '../config.cjs';

const PLUGIN_DIR = path.resolve(process.cwd(), 'plugins');

const CATEGORIES = [
  {
    title: 'GENERAL',
    icon: '🧭',
    commands: ['alive', 'ping', 'owner', 'repo', 'report', 'status']
  },
  {
    title: 'GROUP MANAGEMENT',
    icon: '👥',
    commands: ['invite', 'join', 'exit', 'promote', 'demote', 'remove', 'hidetag', 'tagall', 'linkgc', 'gpinfo', 'setdesc', 'setgroupname']
  },
  {
    title: 'DOWNLOADS & SEARCH',
    icon: '📥',
    commands: ['fb-dl', 'dl-tiktok', 'insta-dl', 'fetch', 'fetch-vv', 'play', 'play2', 'song', 'dl-ringtone', 'imdb', 'lyrics', 'crick']
  },
  {
    title: 'AI & INTELLIGENCE',
    icon: '🧠',
    commands: ['gemini', 'gpt', 'gimage']
  },
  {
    title: 'MEDIA & CREATIVE',
    icon: '🎨',
    commands: ['sticker', 'hd', 'audioeffect', 'emojimix', 'fullpp', 'gcfullpp', 'romovebg', 'qc', 'imagetotext']
  },
  {
    title: 'TOOLS & UTILITIES',
    icon: '🛠️',
    commands: ['cal', 'ebinary', 'dbinary', 'readqr', 'qrgenerater', 'githubstalk', 'flirt']
  },
  {
    title: 'BOT SETTINGS',
    icon: '⚙️',
    commands: ['mode', 'autoreact', 'autoaction', 'autotyping', 'autoread', 'alwaysonline', 'anticall', 'autoblock', 'autos', 'statusreply', 'statusmsg', 'setprefix', 'restart', 'block', 'del']
  }
];

const aliases = new Set(['menu', 'help', 'list', 'fullmenu', 'menu2', 'listcmd']);

function getCommand(body, prefix) {
  if (typeof body !== 'string' || !body.startsWith(prefix)) return '';
  return body.slice(prefix.length).trim().split(/\\s+/)[0]?.toLowerCase() || '';
}

function formatUptime(totalSeconds) {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return [days && `${days}d`, hours && `${hours}h`, `${minutes}m`].filter(Boolean).join(' ');
}

async function getAvailableCommands() {
  try {
    const files = await fs.readdir(PLUGIN_DIR);
    return new Set(files
      .filter(file => file.endsWith('.js'))
      .map(file => path.basename(file, '.js')));
  } catch (error) {
    console.error('[MENU] Could not read plugin directory:', error.message);
    return new Set();
  }
}

function renderCategory(category, available, prefix) {
  const commands = category.commands.filter(command => available.has(command));
  if (!commands.length) return '';
  return [
    `╭━━〔 ${category.icon} *${category.title}* 〕`,
    ...commands.map((command, index) => `┃ ${index === commands.length - 1 ? '└' : '├'} ${prefix}${command}`),
    '╰━━━━━━━━━━━━━━━━'
  ].join('\\n');
}

const menu = async (m, Matrix) => {
  const prefix = String(config.PREFIX || '.');
  const cmd = getCommand(m.body, prefix);
  if (!aliases.has(cmd)) return;

  const available = await getAvailableCommands();
  const sections = CATEGORIES
    .map(category => renderCategory(category, available, prefix))
    .filter(Boolean);

  const userName = String(m.pushName || 'WhatsApp User').replace(/[\\r\\n]/g, ' ').slice(0, 60);
  const userNumber = String(m.sender || '').split('@')[0].split(':')[0] || 'Unavailable';
  const mode = Matrix.public === false || String(config.MODE).toLowerCase() === 'private' ? 'PRIVATE' : 'PUBLIC';
  const owner = String(config.OWNER_NAME || 'Vectra-XMD Team').replace(/[\\r\\n]/g, ' ').slice(0, 60);
  const uptime = formatUptime(process.uptime());

  const caption = [
    '╭━━━━━━━━━━━━━━━━━━╮',
    '       ⚡ *VECTRA-XMD*',
    '   *WHATSAPP ASSISTANT*',
    '╰━━━━━━━━━━━━━━━━━━╯',
    '',
    '╭━━〔 👤 *USER INFORMATION* 〕',
    `┃ Name: ${userName}`,
    `┃ Number: ${userNumber}`,
    `┃ Mode: ${mode}`,
    `┃ Prefix: ${prefix}`,
    `┃ Uptime: ${uptime}`,
    `┃ Owner: ${owner}`,
    '╰━━━━━━━━━━━━━━━━━━',
    '',
    ...sections,
    '',
    `_Total commands shown: ${[...available].filter(name => CATEGORIES.some(category => category.commands.includes(name))).length}_`,
    '',
    '💡 _Tip: Send a command with its prefix to use it._',
    '*POWERED BY VECTRA-XMD*'
  ].join('\\n');

  const quoted = { quoted: m };
  if (config.MENU_IMAGE && String(config.MENU_IMAGE).trim()) {
    try {
      const response = await axios.get(String(config.MENU_IMAGE).trim(), {
        responseType: 'arraybuffer',
        timeout: 8000,
        maxContentLength: 8 * 1024 * 1024
      });
      await Matrix.sendMessage(m.from, {
        image: Buffer.from(response.data),
        caption,
        contextInfo: { mentionedJid: [m.sender] }
      }, quoted);
      return;
    } catch (error) {
      console.warn('[MENU] Menu image unavailable; sending text menu:', error.message);
    }
  }

  await Matrix.sendMessage(m.from, { text: caption, contextInfo: { mentionedJid: [m.sender] } }, quoted);
};

export default menu;

import config from '../../config.cjs';
import os from 'node:os';

/** Safe, explicitly registered commands available to hosted sessions. */
export function registerBuiltins(router, { onPreferenceChange } = {}) {
  const prefix = () => typeof router.prefix === 'function' ? router.prefix() : router.prefix;
  const uptime = () => {
    const total = Math.floor(process.uptime());
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return `${days}d ${hours}h ${minutes}m ${seconds}s`;
  };

  router.register('ping', async ({ reply, latencyMs }) => {
    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      return reply(`Pong! ${Math.round(latencyMs)} ms`);
    }
    return reply('Pong!');
  });

  const aliases = {
    help: 'menu', commands: 'menu',
    ginfo: 'gpinfo', groupinfo: 'gpinfo',
    admin: 'promote', unadmin: 'demote', remove: 'kick',
    grouplink: 'linkgc',
    runtime: 'uptime',
    autoview: 'autostatus', statusview: 'autostatus',
    cal: 'calc',
    sc: 'script', githubstalk: 'githubstalk', ghstalk: 'githubstalk'
  };
  const sections = [
    { title: 'GENERAL', commands: ['menu', 'ping', 'alive', 'uptime', 'info', 'repo', 'setprefix'] },
    { title: 'GROUP', commands: ['gpinfo', 'tagall', 'hidetag', 'promote', 'demote', 'kick', 'linkgc', 'invite', 'add', 'join', 'exit', 'revoke', 'setdesc', 'setgroupname', 'group', 'antilink'] },
    { title: 'SETTINGS', commands: ['mode', 'autoread', 'autostatus', 'alwaysonline', 'autotyping', 'autorecording', 'autoreact', 'anticall'] },
    { title: 'OWNER', commands: ['setowner', 'owner', 'report', 'bug', 'request'] },
    { title: 'UTILITIES', commands: ['calc', 'ebinary', 'dbinary', 'readqr', 'toqr'] },
    { title: 'MEDIA', commands: ['sticker', 'take', 'toimg', 'emoji', 'ttp', 'attp', 'mp3', 'mp4', 'trim', 'cut', 'reverse', 'compress'] },
    { title: 'STATUS', commands: ['statuses', 'save', 'statusclear', 'statussettings'] },
    { title: 'GITHUB', commands: ['repoinfo', 'script', 'githubstalk'] }
  ];
  const smallCaps = value => value.replace(/[a-z]/g, character =>
    'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘϙʀꜱᴛᴜᴠᴡxʏᴢ'['abcdefghijklmnopqrstuvwxyz'.indexOf(character)] || character
  );
  const formatUptime = () => {
    const total = Math.floor(process.uptime());
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return [days ? days + ' d' : '', hours ? hours + ' h' : '',
      minutes ? minutes + ' m' : '', seconds + ' s'].filter(Boolean).join(', ');
  };
  const formatMenu = available => {
    const names = new Set(available.filter(command => command.enabled)
      .map(command => aliases[command.name] || command.name));
    const visibleSections = sections.map(section => ({
      title: section.title,
      commands: section.commands.filter(name => names.has(name))
    })).filter(section => section.commands.length);
    const commandCount = new Set(visibleSections.flatMap(section => section.commands)).size;
    const memory = process.memoryUsage().rss / (1024 ** 3);
    const totalMemory = os.totalmem() / (1024 ** 3);
    const timezone = process.env.VECTRA_TIMEZONE || 'Africa/Nairobi';
    const now = new Date();
    const time = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric', minute: '2-digit', second: '2-digit',
      hour12: true, timeZone: timezone
    }).format(now).toLowerCase();
    const date = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: '2-digit', year: 'numeric', timeZone: timezone
    }).format(now);
    const owner = config.OWNER_NUMBER
      ? (String(config.OWNER_NUMBER).startsWith('0') ? String(config.OWNER_NUMBER) : '+' + config.OWNER_NUMBER)
      : 'Not set';
    const header = [
      '┏━━⟪ *ᴠᴇᴄᴛʀᴀ-xᴍᴅ* ⟫━━⦿',
      '┃ ✗ Theme:- ᴠᴇᴄᴛʀᴀ-xᴍᴅ',
      '┃ ✗ Owner:- ' + owner,
      '┃ ✗ Commands:- ' + commandCount,
      '┃ ✗ Uptime:- ' + formatUptime(),
      '┃ ✗ Mem:- ' + memory.toFixed(2) + ' GB/' + totalMemory.toFixed(2) + ' GB',
      '┃ ✗ Time:- ' + time,
      '┃ ✗ Date:- ' + date,
      '┗━━━━━━━━━━━━━━━⦿'
    ];
    const body = visibleSections.map(section => [
      '┌──『 *' + smallCaps(section.title.toLowerCase()) + '* 』──❖',
      '',
      ...section.commands.map(name => ' |  ' + smallCaps(name)),
      '',
      '└──────────────◉'
    ].join('\n'));
    return [...header, '', ...body, '', 'ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴠᴇᴄᴛʀᴀ-xᴍᴅ'].join('\n');
  };
  const help = async ({ principal, sessionId, reply }) =>
    reply(formatMenu(router.list(principal, sessionId)));
  router.register('help', help);
  router.register('menu', help);
  router.register('commands', help);

  router.register('alive', async ({ reply }) => reply(
    `🤖 *Vectra-XMD is online*
⏱️ Uptime: ${uptime()}
⚙️ Mode: ${config.MODE}
🔖 Prefix: ${prefix()}`
  ));
  const showUptime = async ({ reply }) => reply(`⏱️ *Vectra-XMD uptime:* ${uptime()}`);
  router.register('uptime', showUptime);
  router.register('runtime', showUptime);

  router.register('info', async ({ reply }) => reply(
    `*Vectra-XMD*
Version: multi-user
Runtime: Node.js ${process.versions.node}
Uptime: ${uptime()}
Mode: ${config.MODE}
Prefix: ${prefix()}`
  ));

  router.register('setprefix', async ({ args, reply }) => {
    const next = args.trim();
    if (!next || next.length > 4 || [...next].some(character => character.trim() === '')) {
      return reply(`Usage: ${prefix()}setprefix <1-4 non-space characters>`);
    }
    const previous = config.PREFIX;
    config.PREFIX = next;
    try {
      await onPreferenceChange?.('PREFIX', next);
    } catch {
      config.PREFIX = previous;
      return reply('Unable to save the new prefix. Your previous prefix has been restored.');
    }
    return reply(`✅ Command prefix changed to: ${next}`);
  }, { ownerOnly: true });


  const autoStatus = async ({ args, reply }) => {
    const setting = args.trim().toLowerCase();
    if (!['on', 'off'].includes(setting)) {
      return reply(`Usage: ${prefix()}autostatus on|off
Current auto-view status: ${config.AUTO_STATUS_SEEN ? 'ON' : 'OFF'}`);
    }
    const previous = config.AUTO_STATUS_SEEN;
    const enabled = setting === 'on';
    config.AUTO_STATUS_SEEN = enabled;
    try {
      await onPreferenceChange?.('AUTO_STATUS_SEEN', enabled);
    } catch {
      config.AUTO_STATUS_SEEN = previous;
      return reply('Unable to save this setting. Your previous auto-view status preference has been restored.');
    }
    return reply(`✅ Automatic WhatsApp status viewing is now ${enabled ? 'ON' : 'OFF'}.`);
  };

  const autoRead = async ({ args, reply }) => {
    const setting = args.trim().toLowerCase();
    if (!['on', 'off'].includes(setting)) {
      return reply('Usage: ' + prefix() + 'autoread on|off\\nCurrent auto-read: ' + (config.AUTO_READ ? 'ON' : 'OFF'));
    }
    const previous = config.AUTO_READ;
    const enabled = setting === 'on';
    config.AUTO_READ = enabled;
    try {
      await onPreferenceChange?.('AUTO_READ', enabled);
    } catch {
      config.AUTO_READ = previous;
      return reply('Unable to save the auto-read setting. Your previous preference has been restored.');
    }
    return reply('Automatic message reading is now ' + (enabled ? 'ON' : 'OFF') + '.');
  };
  router.register('autoread', autoRead, { ownerOnly: true });
  router.register('autostatus', autoStatus, { ownerOnly: true });
  router.register('autoview', autoStatus, { ownerOnly: true });
  router.register('statusview', autoStatus, { ownerOnly: true });


  router.register('repo', async ({ reply }) => reply(
    `╭───「 VECTRA-XMD 」───
│
│ 🚀 *VECTRA-XMD*
│
│ 📂 *Developer Repository:*
│ https://github.com/Kitua2100/Vectra-XMD
│
│ 💬 *For queries or bug reports:*
│ https://wa.me/254717640862
│
│ 🛠️ VECTRA-XMD is actively
│ under development!
│
│ © VECTRA-XMD
╰────────────────────`
  ));



  return router;
}

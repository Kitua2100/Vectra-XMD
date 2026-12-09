import config from '../../config.cjs';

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

  const help = async ({ principal, sessionId, reply }) => {
    const commands = router.list(principal, sessionId)
      .filter(command => command.enabled)
      .map(command => `• ${prefix()}${command.name}`);
    return reply(`*VECTRA-XMD COMMANDS*
${commands.join('\n')}

Group commands must be sent by the linked account in the target group. Vectra must be a group admin for moderation and tagging commands.`);
  };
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
  });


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
  router.register('autoread', autoRead);
  router.register('autostatus', autoStatus);
  router.register('autoview', autoStatus);
  router.register('statusview', autoStatus);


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

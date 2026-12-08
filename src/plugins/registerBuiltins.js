/** Safe session-aware built-ins. Legacy plugins are migrated only after isolation review. */
export function registerBuiltins(router) {
  router.register('ping', async ({ reply }) => reply('pong'));
  router.register('alive', async ({ reply }) => {
    const uptime = Math.floor(process.uptime());
    const days = Math.floor(uptime / 86400);
    const hours = Math.floor((uptime % 86400) / 3600);
    const minutes = Math.floor((uptime % 3600) / 60);
    const seconds = uptime % 60;
    await reply(`*Vectra-XMD is online*\\nUptime: ${days}d ${hours}h ${minutes}m ${seconds}s`);
  });
  router.register('menu', async ({ reply }) => reply([
    '*╭━━━〔 Vectra-XMD 〕━━━╮*',
    '│ *GENERAL*',
    '│ !ping — Check bot response',
    '│ !alive — Bot uptime',
    '│ !help — Command help',
    '│ !menu — Show this menu',
    '*╰━━━━━━━━━━━━━━━━━━╯*',
    '',
    'More original Vectra features are being restored after session-isolation and security checks.'
  ].join('\\n')));
  router.register('help', async ({ reply }) => reply('Commands currently enabled: !ping, !alive, !menu, !help'));
  return router;
}

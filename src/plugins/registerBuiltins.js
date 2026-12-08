/** Safe built-ins; original plugins must be audited and adapted separately. */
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
  router.register('help', async ({ reply }) => reply('Available commands: !ping, !alive, !help'));
  return router;
}

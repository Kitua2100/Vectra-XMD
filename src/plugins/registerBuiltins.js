/** Safe, explicitly registered commands available to hosted sessions. */
export function registerBuiltins(router) {
  router.register('ping', async ({ reply, latencyMs }) => {
    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      return reply(`Pong! ${Math.round(latencyMs)} ms`);
    }
    return reply('Pong!');
  });
  router.register('help', async ({ principal, sessionId, reply }) => {
    const prefix = typeof router.prefix === 'function' ? router.prefix() : router.prefix;
    const commands = router.list(principal, sessionId)
      .filter(command => command.enabled)
      .map(command => `${prefix}${command.name}`);
    return reply(`*VECTRA-XMD COMMANDS*\\n\\n${commands.join('  •  ')}\\n\\nGroup commands must be sent by the linked account in the target group. Vectra must be a group admin for moderation and tagging commands.`);
  });
  return router;
}

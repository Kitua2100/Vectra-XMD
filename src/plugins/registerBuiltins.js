/** Safe built-ins; original plugins are enabled through the hosted allowlist. */
export function registerBuiltins(router) {
  router.register('ping', async ({ reply, latencyMs }) => {
    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      return reply(`Pong! ${Math.round(latencyMs)} ms`);
    }
    return reply('Pong!');
  });
  router.register('help', async ({ reply }) => {
    const prefix = typeof router.prefix === 'function' ? router.prefix() : router.prefix;
    return reply(`Commands: ${prefix}ping, ${prefix}help`);
  });
  return router;
}

/** Safe built-ins; original plugins are enabled through the hosted allowlist. */
export function registerBuiltins(router) {
  router.register('ping', async ({ reply }) => reply('pong'));
  router.register('help', async ({ reply }) => {
    const prefix = typeof router.prefix === 'function' ? router.prefix() : router.prefix;
    return reply(`Commands: ${prefix}ping, ${prefix}help`);
  });
  return router;
}

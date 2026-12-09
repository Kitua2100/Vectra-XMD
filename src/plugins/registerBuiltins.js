import config from '../../config.cjs';

/** Session-local commands. These built-ins avoid process-global mutable state. */
export function registerBuiltins(router) {
  const prefix = () => typeof router.prefix === 'function' ? router.prefix() : router.prefix;
  const uptime = () => {
    const total = Math.floor(process.uptime());
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return `${days}d ${hours}h ${minutes}m ${seconds}s`;
  };
  const commandList = (principal, sessionId) => router.list(principal, sessionId)
    .filter(command => command.enabled)
    .map(command => `${prefix()}${command.name}`)
    .join(', ');

  router.register('ping', async ({ reply, latencyMs }) => {
    if (Number.isFinite(latencyMs) && latencyMs >= 0) return reply(`Pong! ${Math.round(latencyMs)} ms`);
    return reply('Pong!');
  });

  const help = async ({ reply, principal, sessionId }) => reply(
    `*Vectra-XMD commands*\\n${commandList(principal, sessionId)}\\n\\nUse ${prefix()}help for this list.`
  );
  router.register('help', help);
  router.register('menu', help);
  router.register('commands', help);

  router.register('alive', async ({ reply }) => reply(
    `🤖 *Vectra-XMD is online*\\n⏱️ Uptime: ${uptime()}\\n⚙️ Mode: ${config.MODE}\\n🔖 Prefix: ${prefix()}`
  ));
  const showUptime = async ({ reply }) => reply(`⏱️ *Vectra-XMD uptime:* ${uptime()}`);
  router.register('uptime', showUptime);
  router.register('runtime', showUptime);

  router.register('info', async ({ reply }) => reply(
    `*Vectra-XMD*\\nVersion: multi-user\\nRuntime: Node.js ${process.versions.node}\\nUptime: ${uptime()}\\nMode: ${config.MODE}\\nPrefix: ${prefix()}`
  ));

  router.register('setprefix', async ({ args, reply }) => {
    const next = args.trim();
    if (!next || next.length > 4 || [...next].some(character => character.trim() === '')) {
      return reply(`Usage: ${prefix()}setprefix <1-4 non-space characters>`);
    }
    config.PREFIX = next;
    return reply(`✅ Command prefix changed to: ${next}`);
  });

  return router;
}

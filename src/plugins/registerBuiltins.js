import binary from '../../lib/binary.cjs';
import { registerGroupCommands } from './registerGroupCommands.js';
const { eBinary, dBinary } = binary;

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
    '│ !ebinary — Convert text to binary',
    '│ !dbinary — Convert binary to text',
    '│ !gpinfo — Current group information',
    '│ !tagall — Mention group members',
    '│ !hidetag — Mention members silently',
    '│ !help — Command help',
    '│ !menu — Show this menu',
    '*╰━━━━━━━━━━━━━━━━━━╯*',
    '',
    'More original Vectra features are being restored after session-isolation and security checks.'
  ].join('\\n')));
  router.register('ebinary', async ({ args, reply }) => {
    if (!args.trim()) return reply('Usage: !ebinary your text');
    await reply(eBinary(args));
  });
  router.register('dbinary', async ({ args, reply }) => {
    if (!args.trim()) return reply('Usage: !dbinary 01001000 01101001');
    try { await reply(dBinary(args)); } catch (error) { await reply(error.message); }
  });
  router.register('help', async ({ reply }) => reply('Commands currently enabled: !ping, !alive, !menu, !ebinary, !dbinary, !gpinfo, !tagall, !hidetag, !help'));
  registerGroupCommands(router);
  return router;
}

import config from '../../config.cjs';

const REPORT_LIMIT = 1000;
const REPORT_COOLDOWN_MS = 30_000;

function normalizeOwnerNumber(value) {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[\s()+-]/g, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

async function privateChatOnly(isGroup, reply) {
  if (!isGroup) return true;
  await reply('Use this command in your WhatsApp self-chat, not in a group.');
  return false;
}

/** Per-session owner contact and report commands for hosted accounts. */
export function registerOwnerCommands(router, socket, { onPreferenceChange } = {}) {
  let lastReportAt = 0;
  const reportedMessageIds = new Set();

  router.register('setowner', async ({ args, isGroup, reply }) => {
    if (!await privateChatOnly(isGroup, reply)) return;
    const number = normalizeOwnerNumber(args.trim());
    if (!number) {
      return reply('Usage: .setowner 254712345678 (include the country code).');
    }

    const previous = config.OWNER_NUMBER;
    config.OWNER_NUMBER = number;
    try {
      await onPreferenceChange?.('OWNER_NUMBER', number);
    } catch {
      config.OWNER_NUMBER = previous;
      return reply('Unable to save the owner contact. Your previous setting has been restored.');
    }
    return reply('Owner contact saved for this WhatsApp session.');
  }, { ownerOnly: true });

  router.register('owner', async ({ chatJid, isGroup, message, reply }) => {
    if (!await privateChatOnly(isGroup, reply)) return;
    const number = normalizeOwnerNumber(config.OWNER_NUMBER);
    if (!number) return reply('No owner contact is configured. Set one with .setowner 254712345678.');

    const vcard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Vectra-XMD Owner',
      `TEL;type=CELL;type=VOICE;waid=${number}:+${number}`,
      'END:VCARD'
    ].join('\n');

    try {
      await socket.sendMessage(chatJid, {
        contacts: {
          displayName: 'Vectra-XMD Owner',
          contacts: [{ vcard }]
        }
      }, { quoted: message });
    } catch {
      await reply('Unable to send the owner contact right now.');
    }
  }, { ownerOnly: true });

  const submitReport = async ({ args, chatJid, isGroup, message, reply }, kind) => {
    if (!await privateChatOnly(isGroup, reply)) return;
    const number = normalizeOwnerNumber(config.OWNER_NUMBER);
    if (!number) return reply('No owner contact is configured. Set one with .setowner 254712345678.');

    const details = args.trim();
    if (!details) return reply(`Usage: .${kind} describe the issue or request`);
    if (details.length > REPORT_LIMIT) {
      return reply(`Your report is too long. Keep it under ${REPORT_LIMIT} characters.`);
    }

    const messageId = message?.key?.id;
    if (typeof messageId === 'string' && reportedMessageIds.has(messageId)) {
      return reply('This report has already been forwarded.');
    }
    const now = Date.now();
    if (now - lastReportAt < REPORT_COOLDOWN_MS) {
      return reply('Please wait 30 seconds before sending another report.');
    }

    const account = String(socket.user?.id || '').split('@')[0].split(':')[0];
    const payload = [
      '*VECTRA-XMD ' + kind.toUpperCase() + '*',
      account ? '*Reported by linked account:* +' + account : '',
      '',
      details
    ].filter(Boolean).join('\n');

    try {
      await socket.sendMessage(number + '@s.whatsapp.net', { text: payload });
      lastReportAt = now;
      if (typeof messageId === 'string') {
        reportedMessageIds.add(messageId);
        if (reportedMessageIds.size > 500) {
          reportedMessageIds.delete(reportedMessageIds.values().next().value);
        }
      }
      await reply('Thank you. Your ' + kind + ' has been forwarded to the configured owner contact.');
    } catch {
      await reply('The report could not be delivered. Please try again later.');
    }
  };

  router.register('report', context => submitReport(context, 'report'), { ownerOnly: true });
  router.register('bug', context => submitReport(context, 'bug'), { ownerOnly: true });
  router.register('request', context => submitReport(context, 'request'), { ownerOnly: true });
  return router;
}

export default registerOwnerCommands;

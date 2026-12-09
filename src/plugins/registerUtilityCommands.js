import QRCode from 'qrcode';

function tokenizeExpression(source) {
  const normalized = source.replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/π/g, 'pi');
  const tokens = normalized.match(/(?:\d+(?:\.\d*)?|\.\d+)|pi|e|[()+\-*/^]/gi);
  if (!tokens || tokens.join('') !== normalized.replace(/\s+/g, '')) {
    throw new Error('Use numbers, +, -, ×, ÷, ^, parentheses, pi or e.');
  }
  if (tokens.length > 128) throw new Error('Expression is too long.');
  return tokens;
}

function calculate(source) {
  const tokens = tokenizeExpression(source);
  let index = 0;
  const peek = () => tokens[index];
  const consume = () => tokens[index++];

  function primary() {
    const token = consume();
    if (token === '(') {
      const value = expression();
      if (consume() !== ')') throw new Error('Missing closing parenthesis.');
      return value;
    }
    if (token === 'pi' || token?.toLowerCase() === 'pi') return Math.PI;
    if (token?.toLowerCase() === 'e') return Math.E;
    if (token && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) return Number(token);
    throw new Error('Invalid expression.');
  }

  function power() {
    const left = primary();
    if (peek() === '^') {
      consume();
      return left ** unary();
    }
    return left;
  }

  function unary() {
    if (peek() === '+') { consume(); return unary(); }
    if (peek() === '-') { consume(); return -unary(); }
    return power();
  }
  function term() {
    let value = unary();
    while (peek() === '*' || peek() === '/') {
      const operator = consume();
      const right = unary();
      if (operator === '/' && right === 0) throw new Error('Division by zero is not allowed.');
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  }

  function expression() {
    let value = term();
    while (peek() === '+' || peek() === '-') {
      const operator = consume();
      const right = term();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  }

  const result = expression();
  if (index !== tokens.length || !Number.isFinite(result) || Math.abs(result) > 1e100) {
    throw new Error('Invalid or out-of-range expression.');
  }
  return result;
}

function formatDuration(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = Math.floor(seconds % 60);
  return `${days}d ${hours}h ${minutes}m ${remainder}s`;
}

export function registerUtilityCommands(router, socket) {
  router.register('alive', async ({ reply }) => {
    await reply(`*Vectra-XMD is online*\\nUptime: ${formatDuration(process.uptime())}`);
  });
  router.register('uptime', async ({ reply }) => {
    await reply(`*Vectra-XMD is online*\\nUptime: ${formatDuration(process.uptime())}`);
  });

  const menu = async ({ principal, sessionId, reply }) => {
    const prefix = typeof router.prefix === 'function' ? router.prefix() : router.prefix;
    const commands = router.list(principal, sessionId)
      .filter(command => command.enabled)
      .map(command => `${prefix}${command.name}`);
    await reply(`*VECTRA-XMD COMMANDS*\\n\\n${commands.join('  •  ')}\\n\\nUse group commands in the group where you want the action performed. The linked account must be a group admin for group administration.`);
  };
  router.register('menu', menu);

  router.register('ebinary', async ({ args, reply }) => {
    if (!args.trim()) return reply('Usage: .ebinary text to encode');
    if (args.length > 1000) return reply('Text is too long (maximum 1000 characters).');
    const result = [...args].map(character => character.codePointAt(0).toString(2).padStart(8, '0')).join(' ');
    await reply(result);
  });

  router.register('dbinary', async ({ args, reply }) => {
    const tokens = args.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return reply('Usage: .dbinary 01001000 01101001');
    if (tokens.length > 1000 || tokens.some(token => !/^[01]{1,21}$/.test(token))) {
      return reply('Provide up to 1000 binary code-point values (1–21 bits each).');
    }
    try {
      const text = tokens.map(token => {
        const point = Number.parseInt(token, 2);
        if (point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) throw new Error('Invalid Unicode code point.');
        return String.fromCodePoint(point);
      }).join('');
      await reply(text);
    } catch (error) {
      await reply(error.message || 'Invalid binary input.');
    }
  });

  router.register('cal', async ({ args, reply }) => {
    if (!args.trim()) return reply('Usage: .cal (12 + 8) * 3');
    if (args.length > 256) return reply('Expression is too long (maximum 256 characters).');
    try {
      await reply(`Result: ${calculate(args)}`);
    } catch (error) {
      await reply(error.message || 'Invalid expression.');
    }
  });

  router.register('calc', async ({ args, reply }) => {
    if (!args.trim()) return reply('Usage: .calc (12 + 8) * 3');
    if (args.length > 256) return reply('Expression is too long (maximum 256 characters).');
    try {
      await reply(`Result: ${calculate(args)}`);
    } catch (error) {
      await reply(error.message || 'Invalid expression.');
    }
  });

  router.register('toqr', async ({ args, chatJid, message, reply }) => {
    const value = args.trim();
    if (!value) return reply('Usage: .toqr text or URL');
    if (value.length > 2000) return reply('QR content is too long (maximum 2000 characters).');
    try {
      const image = await QRCode.toBuffer(value, { type: 'png', width: 512, margin: 2, errorCorrectionLevel: 'M' });
      await socket.sendMessage(chatJid, { image, caption: 'QR code generated.' }, { quoted: message });
    } catch {
      await reply('Unable to generate the QR code.');
    }
  });
  return router;
}

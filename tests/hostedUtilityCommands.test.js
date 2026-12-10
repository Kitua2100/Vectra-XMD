import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { registerUtilityCommands } from '../src/plugins/registerUtilityCommands.js';
import { registerBuiltins } from '../src/plugins/registerBuiltins.js';
import QRCode from 'qrcode';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};

function setup() {
  const sent = [];
  const socket = {
    sendMessage: async (...args) => { sent.push(args); }
  };
  const router = registerUtilityCommands(registerBuiltins(new SessionCommandRouter({ authorize, prefix: '.' })), socket);
  return { router, socket, sent };
}

async function run(router, text, extra = {}) {
  let output = '';
  await router.dispatch({
    principal: 'alice', sessionId: 'alice', text,
    reply: async value => { output = value; },
    ...extra
  });
  return output;
}

test('binary encode and decode handle Unicode safely', async () => {
  const { router } = setup();
  assert.equal(await run(router, '.ebinary Hi'), '01001000 01101001');
  assert.equal(await run(router, '.dbinary 01001000 01101001'), 'Hi');
  assert.equal(await run(router, '.dbinary 11000011 10101001'), 'Ã©');
  assert.match(await run(router, '.dbinary 111111111111111111111'), /Invalid Unicode|Invalid binary/);
});

test('calculator supports arithmetic and constants without dynamic evaluation', async () => {
  const { router } = setup();
  assert.equal(await run(router, '.cal (12 + 8) * 3'), 'Result: 60');
  assert.equal(await run(router, '.calc pi * 2'), `Result: ${Math.PI * 2}`);
  assert.equal(await run(router, '.calc -2^2'), 'Result: -4');
  assert.equal(await run(router, '.cal 4 / 0'), 'Division by zero is not allowed.');
  assert.match(await run(router, '.cal process.exit()'), /Use numbers|Invalid expression/);
});

test('alive and menu report live runtime and registered commands', async () => {
  const { router } = setup();
  assert.match(await run(router, '.alive'), /Vectra-XMD is online/);
  const menu = await run(router, '.menu');
  assert.match(menu, /\\|  ᴍᴇɴᴜ/);
  assert.match(menu, /\\|  ᴄᴀʟᴄ/);
});

test('.repo displays the project repository and configured WhatsApp support link', async () => {
  const { router } = setup();
  const output = await run(router, '.repo');
  assert.match(output, /VECTRA-XMD/);
  assert.match(output, /https:\/\/github\.com\/Kitua2100\/Vectra-XMD/);
  assert.match(output, /https:\/\/wa\.me\/254717640862/);
  assert.match(output, /under development/i);
});

test('QR command sends a generated PNG to the originating chat', async () => {
  const { router, sent } = setup();
  await router.dispatch({
    principal: 'alice', sessionId: 'alice', text: '.toqr https://jamrosea.com',
    chatJid: '254700000000@s.whatsapp.net',
    message: { key: { id: 'qr-test' } },
    reply: async () => assert.fail('valid QR request should send an image')
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '254700000000@s.whatsapp.net');
  assert.equal(sent[0][1].image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});


test('readqr decodes a quoted image without writing media to disk', async () => {
  const png = await QRCode.toBuffer('vectra-qr-test-payload');
  const socket = { sendMessage: async () => {} };
  const router = registerUtilityCommands(
    registerBuiltins(new SessionCommandRouter({ authorize, prefix: '.' })),
    socket,
    { downloadQuotedMedia: async () => png }
  );
  const message = {
    message: {
      extendedTextMessage: {
        contextInfo: {
          stanzaId: 'quoted-image-1',
          participant: '254700000001@s.whatsapp.net',
          quotedMessage: { imageMessage: { mimetype: 'image/png' } }
        }
      }
    }
  };
  let output = '';
  await router.dispatch({
    principal: 'alice', sessionId: 'alice', text: '.readqr',
    chatJid: '254700000000@s.whatsapp.net', message,
    reply: async value => { output = value; }
  });
  assert.match(output, /Decoded QR code:/);
  assert.match(output, /vectra-qr-test-payload/);
});

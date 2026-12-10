import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};
const flush = () => new Promise(resolve => setImmediate(resolve));

function makeHarness() {
  const ev = new EventEmitter();
  const sent = [];
  const socket = {
    ev,
    user: { id: '254700000000@s.whatsapp.net' },
    sendMessage: async (...args) => sent.push(args),
    groupMetadata: async () => ({ subject: 'Test', participants: [] })
  };
  attachHostedCommands({ authorize }, 'alice', socket);
  const sendCommand = async text => {
    const message = {
      key: { remoteJid: '254700000000@s.whatsapp.net', fromMe: true, id: String(sent.length + 1) },
      message: { conversation: text }
    };
    ev.emit('messages.upsert', { type: 'notify', messages: [message] });
    await flush();
  };
  return { sent, sendCommand };
}

test('hosted utility commands reply to self-chat and expose registered commands', async () => {
  const { sent, sendCommand } = makeHarness();
  await sendCommand('.help');
  assert.equal(sent.length, 1);
  for (const name of ['ᴘɪɴɢ', 'ᴍᴇɴᴜ', 'ᴀʟɪᴠᴇ', 'ᴜᴘᴛɪᴍᴇ', 'ɪɴꜰᴏ', 'ꜱᴇᴛᴘʀᴇꜰɪx', 'ɢᴘɪɴꜰᴏ', 'ᴛᴀɢᴀʟʟ', 'ʜɪᴅᴇᴛᴀɢ', 'ᴘʀᴏᴍᴏᴛᴇ', 'ᴅᴇᴍᴏᴛᴇ', 'ᴋɪᴄᴋ', 'ꜱᴇᴛᴅᴇꜱᴄ', 'ꜱᴇᴛɢʀᴏᴜᴘɴᴀᴍᴇ']) {
    assert.ok(sent[0][1].text.includes(`|  ${name}`), `menu should list ${name}`);
  }
  assert.equal(sent[0][1].text.includes('|  ʜᴇʟᴘ'), false);
  assert.equal(sent[0][1].text.includes('|  ᴄᴏᴍᴍᴀɴᴅꜱ'), false);
  assert.equal(sent[0][1].text.includes('|  ʀᴜɴᴛɪᴍᴇ'), false);
  await sendCommand('.alive');
  assert.match(sent[1][1].text, /Vectra-XMD is online/);
  assert.match(sent[1][1].text, /Uptime:/);
  await sendCommand('.uptime');
  assert.match(sent[2][1].text, /Vectra-XMD uptime/);
  await sendCommand('.runtime');
  assert.match(sent[3][1].text, /Vectra-XMD uptime/);
  await sendCommand('.info');
  assert.match(sent[4][1].text, /Runtime: Node.js/);
});

test('setprefix changes only the active async session and new prefix is used immediately', async () => {
  const { sent, sendCommand } = makeHarness();
  await sendCommand('.setprefix !');
  assert.match(sent[0][1].text, /prefix changed to: !/);
  await sendCommand('!ping');
  assert.equal(sent[1][1].text, 'Pong!');
  await sendCommand('.ping');
  assert.equal(sent.length, 2, 'old prefix must no longer dispatch commands');
});

test('setprefix rejects whitespace and prefixes longer than four characters', async () => {
  const { sent, sendCommand } = makeHarness();
  await sendCommand('.setprefix bad prefix');
  assert.match(sent[0][1].text, /Usage:/);
  await sendCommand('.setprefix abcde');
  assert.match(sent[1][1].text, /Usage:/);
});

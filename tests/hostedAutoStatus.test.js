import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};
const flush = () => new Promise(resolve => setImmediate(resolve));

function makeSocket(id, options = {}) {
  const ev = new EventEmitter();
  const reads = [];
  const sent = [];
  const jid = `25470000000${id === 'alice' ? '1' : '2'}@s.whatsapp.net`;
  const socket = {
    ev,
    user: { id: jid },
    sendMessage: async (...args) => sent.push(args),
    readMessages: async keys => reads.push(...keys)
  };
  attachHostedCommands({ authorize }, id, socket, options.preferences ?? {}, options);
  return { ev, reads, sent, jid };
}

async function command(session, text) {
  session.ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: session.jid, fromMe: true, id: `cmd-${text}` },
    message: { conversation: text }
  }] });
  await flush();
}

async function status(session, id, fromMe = false, participant = '254700000099@s.whatsapp.net') {
  const key = { remoteJid: 'status@broadcast', participant, fromMe, id };
  session.ev.emit('messages.upsert', { type: 'notify', messages: [{ key, message: { imageMessage: {} } }] });
  await flush();
  return key;
}

test('auto-view status is enabled by default and reads each incoming status only once', async () => {
  const session = makeSocket('alice');
  const key = await status(session, 'status-1');
  await status(session, 'status-1');
  assert.equal(session.reads.length, 1);
  assert.deepEqual(session.reads[0], key);
});

test('autostatus off disables status viewing and on enables it immediately', async () => {
  const session = makeSocket('alice');
  await command(session, '.autostatus off');
  assert.match(session.sent[0][1].text, /now OFF/);
  await status(session, 'status-off');
  assert.equal(session.reads.length, 0);

  await command(session, '.autostatus on');
  assert.match(session.sent[1][1].text, /now ON/);
  const key = await status(session, 'status-on');
  assert.equal(session.reads.length, 1);
  assert.deepEqual(session.reads[0], key);
});

test('auto-view status preference is isolated between hosted sessions', async () => {
  const alice = makeSocket('alice');
  const bob = makeSocket('bob');
  await command(alice, '.autostatus off');
  await status(alice, 'alice-status');
  const bobKey = await status(bob, 'bob-status');
  assert.equal(alice.reads.length, 0);
  assert.equal(bob.reads.length, 1);
  assert.deepEqual(bob.reads[0], bobKey);
});

test('auto-view status never marks the linked account own status as seen', async () => {
  const session = makeSocket('alice');
  await status(session, 'own-status', true);
  assert.equal(session.reads.length, 0);
});

test('autostatus requires an explicit on or off argument', async () => {
  const session = makeSocket('alice');
  await command(session, '.autostatus');
  assert.match(session.sent[0][1].text, /Usage:/);
  assert.match(session.sent[0][1].text, /Current auto-view status: ON/);
  assert.ok(session.sent[0][1].text.includes('.autostatus on|off'));
});

test('auto-status command persists the preference through its storage callback', async () => {
  const saved = [];
  const session = makeSocket('alice', {
    onPreferenceChange: async (key, value) => saved.push([key, value])
  });
  await command(session, '.autostatus off');
  assert.deepEqual(saved, [['AUTO_STATUS_SEEN', false]]);
  await command(session, '.autostatus on');
  assert.deepEqual(saved, [['AUTO_STATUS_SEEN', false], ['AUTO_STATUS_SEEN', true]]);
});


test('status IDs are scoped by participant and reserved before the read completes', async () => {
  const session = makeSocket('alice');
  const first = await status(session, 'shared-status-id', false, '254700000001@s.whatsapp.net');
  const second = await status(session, 'shared-status-id', false, '254700000002@s.whatsapp.net');
  assert.equal(session.reads.length, 2);
  assert.deepEqual(session.reads, [first, second]);
});

test('auto-read is opt-in per session and deduplicates concurrent message events', async () => {
  const alice = makeSocket('alice');
  const bob = makeSocket('bob');

  await command(alice, '.autoread on');
  assert.match(alice.sent[0][1].text, /now ON/);

  const incoming = (session, id) => {
    const key = { remoteJid: '254700000099@s.whatsapp.net', fromMe: false, id };
    session.ev.emit('messages.upsert', {
      type: 'notify',
      messages: [{ key, message: { conversation: 'hello' } }]
    });
    return key;
  };

  const aliceKey = incoming(alice, 'alice-message-1');
  incoming(alice, 'alice-message-1');
  const bobKey = incoming(bob, 'bob-message-1');
  await flush();

  assert.equal(alice.reads.length, 1);
  assert.deepEqual(alice.reads[0], aliceKey);
  assert.equal(bob.reads.length, 0);
  assert.equal(bobKey.id, 'bob-message-1');

  await command(alice, '.autoread off');
  assert.match(alice.sent[1][1].text, /now OFF/);
  incoming(alice, 'alice-message-2');
  await flush();
  assert.equal(alice.reads.length, 1);
});

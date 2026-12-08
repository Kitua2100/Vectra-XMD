import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

function fixture() {
  const ev = new EventEmitter();
  const sent = [];
  const socket = { ev, sendMessage: async (jid, message) => sent.push({ jid, message }) };
  const access = { authorize(principal, sessionId) {
    if (principal !== sessionId || sessionId !== 'hosted_alice') throw new Error('Access denied');
  } };
  const cleanup = attachHostedCommands(access, 'hosted_alice', socket);
  return { ev, sent, cleanup };
}

test('hosted commands reply only to self-authored supported WhatsApp JIDs', async () => {
  const { ev, sent, cleanup } = fixture();
  const listeners = ev.listeners('messages.upsert');
  await Promise.all(listeners.map(fn => fn({ type: 'notify', messages: [
    { key: { fromMe: true, remoteJid: '123@s.whatsapp.net' }, message: { conversation: '!ping' } },
    { key: { fromMe: false, remoteJid: '123@s.whatsapp.net' }, message: { conversation: '!ping' } },
    { key: { fromMe: true, remoteJid: 'bad@example.com' }, message: { conversation: '!ping' } }
  ] })));
  assert.deepEqual(sent, [{ jid: '123@s.whatsapp.net', message: { text: 'pong' } }]);
  cleanup();
});

test('hosted command listeners are removed when socket closes and cleanup is idempotent', () => {
  const { ev, cleanup } = fixture();
  assert.equal(ev.listenerCount('messages.upsert'), 1);
  assert.equal(ev.listenerCount('connection.update'), 1);
  ev.emit('connection.update', { connection: 'close' });
  assert.equal(ev.listenerCount('messages.upsert'), 0);
  assert.equal(ev.listenerCount('connection.update'), 0);
  cleanup();
  assert.equal(ev.listenerCount('messages.upsert'), 0);
});

test('hosted command listener cleanup removes listeners on explicit shutdown', () => {
  const { ev, cleanup } = fixture();
  cleanup();
  assert.equal(ev.listenerCount('messages.upsert'), 0);
  assert.equal(ev.listenerCount('connection.update'), 0);
});

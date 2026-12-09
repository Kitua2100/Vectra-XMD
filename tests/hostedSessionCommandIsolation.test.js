import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};
const flush = () => new Promise(resolve => setImmediate(resolve));

test('command prefix and dispatch remain isolated between two hosted WhatsApp sessions', async () => {
  const makeSession = (id, jid) => {
    const ev = new EventEmitter();
    const sent = [];
    const socket = { ev, user: { id: jid }, sendMessage: async (...args) => sent.push(args) };
    attachHostedCommands({ authorize }, id, socket);
    return { ev, sent, jid };
  };
  const alice = makeSession('alice', '254700000001@s.whatsapp.net');
  const bob = makeSession('bob', '254700000002@s.whatsapp.net');

  const emit = async (session, text) => {
    session.ev.emit('messages.upsert', { type: 'notify', messages: [{
      key: { remoteJid: session.jid, fromMe: true },
      message: { conversation: text }
    }] });
    await flush();
  };

  await emit(alice, '.setprefix !');
  await emit(alice, '!ping');
  await emit(bob, '.ping');
  await emit(bob, '!ping');

  assert.equal(alice.sent.length, 2);
  assert.match(alice.sent[0][1].text, /prefix changed to: !/);
  assert.equal(alice.sent[1][1].text, 'Pong!');
  assert.equal(bob.sent.length, 1, 'Bob must retain the default dot prefix');
  assert.equal(bob.sent[0][1].text, 'Pong!');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { serialize } from '../lib/Serializer.js';

function makeSocket(id) {
  return {
    user: { id: `${id}@s.whatsapp.net` },
    ev: new EventEmitter(),
    sendMessage: async () => ({})
  };
}

test('serializer keeps contacts isolated between WhatsApp sockets', async () => {
  const socketA = makeSocket('100');
  const socketB = makeSocket('200');

  serialize({
    key: { id: 'message-a', fromMe: false, remoteJid: '111@s.whatsapp.net' }
  }, socketA);
  serialize({
    key: { id: 'message-b', fromMe: false, remoteJid: '222@s.whatsapp.net' }
  }, socketB);

  socketA.ev.emit('contacts.update', [
    { id: '111@s.whatsapp.net', notify: 'Account Alice' }
  ]);
  socketB.ev.emit('contacts.update', [
    { id: '222@s.whatsapp.net', notify: 'Account Bob' }
  ]);

  assert.equal(await socketA.getName('111@s.whatsapp.net'), 'Account Alice');
  assert.equal(await socketB.getName('222@s.whatsapp.net'), 'Account Bob');

  // A session must not resolve contacts belonging only to another session.
  assert.notEqual(await socketA.getName('222@s.whatsapp.net'), 'Account Bob');
  assert.notEqual(await socketB.getName('111@s.whatsapp.net'), 'Account Alice');
});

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

test('quoted-message lookup cannot read another WhatsApp session store', async () => {
  const socketA = makeSocket('100');
  const socketB = makeSocket('200');
  const chat = '111@s.whatsapp.net';

  serialize({ key: { id: 'seed', fromMe: false, remoteJid: chat }, message: { conversation: 'seed' } }, socketA);
  socketA.ev.emit('messages.upsert', {
    type: 'notify',
    messages: [{
      key: { id: 'private-quote', fromMe: false, remoteJid: chat },
      message: { conversation: 'private to account A' }
    }]
  });

  const reply = {
    key: { id: 'reply', fromMe: false, remoteJid: chat },
    message: {
      extendedTextMessage: {
        text: 'reply',
        contextInfo: {
          stanzaId: 'private-quote',
          participant: '111@s.whatsapp.net',
          quotedMessage: { conversation: 'private to account A' }
        }
      }
    }
  };

  const messageA = serialize(structuredClone(reply), socketA);
  const messageB = serialize(structuredClone(reply), socketB);

  assert.equal(messageA.quoted?.stanzaId, 'private-quote', 'quoted message metadata must be parsed');
  assert.equal(messageA.quoted?.message?.conversation, 'private to account A', 'embedded quoted content must be retained');
  assert.equal((await messageA.getQuotedObj())?.message?.conversation, 'private to account A');
  assert.equal(await messageB.getQuotedObj(), null);
});

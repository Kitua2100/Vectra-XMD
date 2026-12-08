import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { waitForMenuReply } from '../src/plugins/menuReply.js';

test('menu reply listener accepts only the initiating sender and quoted menu', async () => {
  const ev = new EventEmitter();
  const socket = { ev };
  const pending = waitForMenuReply(socket, {
    chatJid: '120@g.us', senderJid: '254700000001@s.whatsapp.net',
    stanzaId: 'menu-1', timeoutMs: 1000
  });
  ev.emit('messages.upsert', { messages: [{
    key: { remoteJid: '120@g.us', participant: '254700000002@s.whatsapp.net' },
    message: { extendedTextMessage: { text: '1', contextInfo: { stanzaId: 'menu-1' } } }
  }] });
  ev.emit('messages.upsert', { messages: [{
    key: { remoteJid: '120@g.us', participant: '254700000001@s.whatsapp.net' },
    message: { extendedTextMessage: { text: '2', contextInfo: { stanzaId: 'menu-1' } } }
  }] });
  const result = await pending;
  assert.equal(result.text, '2');
  assert.equal(ev.listenerCount('messages.upsert'), 0);
});

test('menu reply listener cleans itself up on timeout', async () => {
  const ev = new EventEmitter();
  const result = await waitForMenuReply({ ev }, {
    chatJid: 'chat@s.whatsapp.net', senderJid: 'sender@s.whatsapp.net',
    stanzaId: 'menu-2', timeoutMs: 5
  });
  assert.equal(result, null);
  assert.equal(ev.listenerCount('messages.upsert'), 0);
});

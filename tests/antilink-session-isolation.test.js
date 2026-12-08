import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAntilink } from '../data/antilink.js';

function makeSocket() {
  const sent = [];
  return {
    sent,
    sendMessage: async (...args) => sent.push(args)
  };
}

test('anti-link settings do not leak between WhatsApp sessions', async () => {
  const socketA = makeSocket();
  const socketB = makeSocket();
  const group = '12345-67890@g.us';

  await handleAntilink({
    body: '!antilink on',
    from: group,
    isGroup: true
  }, socketA, null, true, true, false, 'session_A');

  socketB.sent.length = 0;
  await handleAntilink({
    body: 'https://chat.whatsapp.com/another-group',
    from: group,
    isGroup: true,
    sender: '999@s.whatsapp.net',
    key: { id: 'link-from-b', participant: '999@s.whatsapp.net' }
  }, socketB, null, true, false, false, 'session_B');

  assert.equal(socketB.sent.length, 0);
});

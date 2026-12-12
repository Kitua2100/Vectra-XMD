import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import PairingNotificationService from '../src/whatsapp/PairingNotificationService.js';

test('successful pairing privately notifies the linked account and configured server owner once', async () => {
  const sent = [];
  const logs = [];
  const socket = {
    ev: new EventEmitter(),
    user: { id: '254712345678:3@s.whatsapp.net' },
    sendMessage: async (jid, message) => { sent.push({ jid, message }); }
  };
  const service = new PairingNotificationService({
    serverOwnerNumber: '+254 700 000 001',
    now: () => new Date('2026-12-12T12:00:00.000Z'),
    logger: { info: (...args) => logs.push(args), warn: (...args) => logs.push(args) }
  });

  service.attach({ socket, sessionId: 'hosted_test123', accountNumber: '254712345678' });
  socket.ev.emit('connection.update', { connection: 'connecting' });
  assert.equal(sent.length, 0);

  socket.ev.emit('connection.update', { connection: 'open' });
  socket.ev.emit('connection.update', { connection: 'open' });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map(item => item.jid).sort(), [
    '254700000001@s.whatsapp.net',
    '254712345678@s.whatsapp.net'
  ]);
  const accountMessage = sent.find(item => item.jid === '254712345678@s.whatsapp.net').message.text;
  const ownerMessage = sent.find(item => item.jid === '254700000001@s.whatsapp.net').message.text;
  assert.match(accountMessage, /successfully linked/);
  assert.match(accountMessage, /If you did not authorize/);
  assert.match(ownerMessage, /pairing successful/i);
  assert.match(ownerMessage, /hosted_test123/);
  assert.match(ownerMessage, /2026-12-12T12:00:00.000Z/);
  for (const text of [accountMessage, ownerMessage]) {
    assert.doesNotMatch(text, /ABCDEFGH|pairing code|QR|token|credential/i);
  }
});

test('notification delivery failure is isolated and never rejects the pairing flow', async () => {
  const socket = {
    ev: new EventEmitter(),
    sendMessage: async jid => {
      if (jid === '254700000001@s.whatsapp.net') throw new Error('offline');
    }
  };
  const warnings = [];
  const service = new PairingNotificationService({
    serverOwnerNumber: '254700000001',
    logger: { warn: (...args) => warnings.push(args), info: () => {} }
  });
  service.attach({ socket, sessionId: 'session_test', accountNumber: '254712345678' });
  socket.ev.emit('connection.update', { connection: 'open' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warnings.length, 1);
});

test('invalid owner number disables only the owner recipient; close before open sends nothing', async () => {
  const sent = [];
  const socket = {
    ev: new EventEmitter(),
    user: { id: '254712345678@s.whatsapp.net' },
    sendMessage: async (jid, message) => sent.push({ jid, message })
  };
  const warnings = [];
  const service = new PairingNotificationService({
    serverOwnerNumber: 'not-a-phone-number',
    logger: { warn: (...args) => warnings.push(args), info: () => {} }
  });
  service.attach({ socket, sessionId: 'session_test' });
  socket.ev.emit('connection.update', { connection: 'close' });
  socket.ev.emit('connection.update', { connection: 'open' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 0);
  assert.equal(warnings.length, 1);
});

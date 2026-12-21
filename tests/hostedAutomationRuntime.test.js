import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};
const flush = async () => {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
};

test('hosted automation applies typing, recording, reaction and online presence per session', async () => {
  const ev = new EventEmitter();
  const presence = [];
  const sent = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args),
    sendPresenceUpdate: async (...args) => presence.push(args)
  };
  attachHostedCommands({ authorize }, 'alice', socket, {
    AUTO_TYPING: true,
    AUTO_RECORDING: true,
    AUTO_REACT: true,
    ALWAYS_ONLINE: true
  });

  ev.emit('connection.update', { connection: 'open' });
  ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: '254700000001@s.whatsapp.net', fromMe: false, id: 'incoming-1' },
    message: { conversation: 'Hello' }
  }] });
  await flush();

  assert.ok(presence.some(([state]) => state === 'available'));
  assert.ok(presence.some(([state]) => state === 'composing'));
  assert.ok(presence.some(([state]) => state === 'recording'));
  assert.ok(sent.some(([, payload]) => payload.react?.text === '🤖'));
});

test('private mode blocks group commands and group automations; public mode accepts commands from other group members', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const presence = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const groupJid = '120363000000000000@g.us';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args),
    sendPresenceUpdate: async (...args) => presence.push(args)
  };
  attachHostedCommands({ authorize }, 'mode-session', socket, {
    MODE: 'private',
    AUTO_REACT: true,
    AUTO_TYPING: true
  });
  const emit = async (key, text = 'hello') => {
    ev.emit('messages.upsert', { type: 'notify', messages: [{
      key,
      message: { conversation: text }
    }] });
    await flush();
  };

  await emit({ remoteJid: groupJid, participant: ownJid, fromMe: true, id: 'private-group-command' }, '.ping');
  await emit({ remoteJid: groupJid, participant: '254700000001@s.whatsapp.net', fromMe: false, id: 'group-message' });
  assert.equal(sent.length, 0);
  assert.equal(presence.length, 0);

  await emit({ remoteJid: ownJid, fromMe: true, id: 'switch-mode' }, '.mode public');
  assert.match(sent.at(-1)[1].text, /PUBLIC/);
  await emit({ remoteJid: groupJid, participant: ownJid, fromMe: true, id: 'public-group-command' }, '.ping');
  assert.match(sent.at(-1)[1].text, /Pong/);
  await emit({ remoteJid: groupJid, participant: '254700000001@s.whatsapp.net', fromMe: false, id: 'untrusted-group-message' }, '.ping');
  assert.equal(sent.filter(([, payload]) => /Pong/.test(payload.text || '')).length, 2);
  assert.ok(sent.some(([, payload]) => payload.react?.text === '🤖'));
});

test('hosted anti-call rejects call offers only when enabled and detaches on close', async () => {
  const ev = new EventEmitter();
  const rejected = [];
  const sent = [];
  const socket = {
    ev,
    user: { id: '254700000000@s.whatsapp.net' },
    rejectCall: async (...args) => rejected.push(args),
    sendMessage: async (...args) => sent.push(args)
  };
  attachHostedCommands({ authorize }, 'alice', socket, { REJECT_CALL: true });
  ev.emit('call', [
    { status: 'offer', id: 'call-1', from: '254700000001@s.whatsapp.net' },
    { status: 'terminate', id: 'call-2', from: '254700000002@s.whatsapp.net' }
  ]);
  await flush();
  assert.deepEqual(rejected, [['call-1', '254700000001@s.whatsapp.net']]);
  assert.equal(sent.length, 0, 'anti-call must not send an automatic chat message');

  ev.emit('connection.update', { connection: 'close' });
  assert.equal(ev.listenerCount('call'), 0);
});

test('hosted group open and close commands require bot admin and update only current group', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const updates = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const groupJid = '120363000000000000@g.us';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args),
    groupMetadata: async () => ({
      subject: 'Vectra Test',
      participants: [{ id: ownJid, admin: 'admin' }]
    }),
    groupSettingUpdate: async (...args) => updates.push(args)
  };
  attachHostedCommands({ authorize }, 'alice', socket);
  const emit = async (id, text) => {
    ev.emit('messages.upsert', { type: 'notify', messages: [{
      key: { remoteJid: groupJid, participant: ownJid, fromMe: true, id },
      message: { conversation: text }
    }] });
    await flush();
  };

  await emit('close-1', '.group close');
  await emit('open-1', '.group open');
  assert.deepEqual(updates, [
    [groupJid, 'announcement'],
    [groupJid, 'not_announcement']
  ]);
  assert.match(sent[0][1].text, /closed/);
  assert.match(sent[1][1].text, /open/);
});

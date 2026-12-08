import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

function setup({ admin = true, participants = null } = {}) {
  const ev = new EventEmitter();
  const sent = [];
  const groupParticipants = participants || [
    { id: 'bot@s.whatsapp.net', admin: admin ? 'admin' : null },
    { id: 'member1@s.whatsapp.net', admin: null },
    { id: 'member2@s.whatsapp.net', admin: null }
  ];
  const socket = {
    ev,
    user: { id: 'bot@s.whatsapp.net' },
    groupMetadata: async jid => ({
      id: jid, subject: 'Test Group', desc: 'A test group',
      creation: 1700000000, participants: groupParticipants
    }),
    sendMessage: async (jid, message) => sent.push({ jid, message })
  };
  const access = { authorize(user, session) {
    if (user !== session) throw new Error('Access denied');
  } };
  const cleanup = attachHostedCommands(access, 'hosted_alice', socket);
  return { ev, sent, cleanup };
}

async function command(ev, text) {
  await ev.listeners('messages.upsert')[0]({
    type: 'notify',
    messages: [{
      key: { fromMe: true, remoteJid: '123@g.us' },
      message: { conversation: text }
    }]
  });
}

test('gpinfo reports only metadata for the connected session group', async () => {
  const { ev, sent, cleanup } = setup();
  await command(ev, '!gpinfo');
  assert.equal(sent.length, 1);
  assert.match(sent[0].message.text, /Test Group/);
  assert.match(sent[0].message.text, /Members: 3/);
  cleanup();
});

test('tagall sends mentions only after confirming the bot is group admin', async () => {
  const { ev, sent, cleanup } = setup();
  await command(ev, '!tagall Meeting now');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].message.mentions, [
    'bot@s.whatsapp.net', 'member1@s.whatsapp.net', 'member2@s.whatsapp.net'
  ]);
  assert.match(sent[0].message.text, /Meeting now/);
  cleanup();
});

test('group mention commands refuse when the connected bot is not admin', async () => {
  const { ev, sent, cleanup } = setup({ admin: false });
  await command(ev, '!tagall');
  assert.equal(sent.length, 1);
  assert.match(sent[0].message.text, /must be a group admin/i);
  cleanup();
});

test('hidetag sends text with mention metadata and does not leak to other sessions', async () => {
  const { ev, sent, cleanup } = setup();
  await command(ev, '.hidetag Notice');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, '123@g.us');
  assert.equal(sent[0].message.text, 'Notice');
  assert.equal(sent[0].message.mentions.length, 3);
  cleanup();
});

test('group commands reject private chats', async () => {
  const { ev, sent, cleanup } = setup();
  await ev.listeners('messages.upsert')[0]({
    type: 'notify',
    messages: [{
      key: { fromMe: true, remoteJid: '123@s.whatsapp.net' },
      message: { conversation: '!gpinfo' }
    }]
  });
  assert.equal(sent.length, 1);
  assert.match(sent[0].message.text, /only be used in a group/i);
  cleanup();
});

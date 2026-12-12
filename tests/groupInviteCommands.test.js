import test from 'node:test';
import assert from 'node:assert/strict';
import { registerGroupCommands } from '../src/plugins/registerGroupCommands.js';

function makeHarness() {
  const handlers = new Map();
  const sent = [];
  const replies = [];
  const router = { register: (name, handler) => handlers.set(name, handler) };
  const socket = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupMetadata: async () => ({
      subject: 'Vectra Test Group',
      participants: [{ id: '254700000000@s.whatsapp.net', admin: 'admin' }]
    }),
    groupInviteCode: async () => 'ABCDEFGH',
    sendMessage: async (...args) => sent.push(args)
  };
  registerGroupCommands(router, socket);
  const invoke = async (name, args = '') => {
    await handlers.get(name)({
      chatJid: '123456789@g.us',
      args,
      reply: async message => replies.push(message)
    });
  };
  return { invoke, sent, replies };
}

test('.invite without a number shares the group link in the current group', async () => {
  const { invoke, sent, replies } = makeHarness();
  await invoke('invite');
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '123456789@g.us');
  assert.match(sent[0][1].text, /https:\/\/chat\.whatsapp\.com\/ABCDEFGH/);
  assert.match(sent[0][1].text, /Vectra Test Group/);
  assert.deepEqual(replies, ['Group invite link shared in this group.']);
});

test('.invite with an international number sends the link privately', async () => {
  const { invoke, sent, replies } = makeHarness();
  await invoke('invite', '+254712345678');
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '254712345678@s.whatsapp.net');
  assert.match(sent[0][1].text, /https:\/\/chat\.whatsapp\.com\/ABCDEFGH/);
  assert.deepEqual(replies, ['Group invitation sent to +254712345678.']);
});

test('.add still requires a valid phone number', async () => {
  const { invoke, sent, replies } = makeHarness();
  await invoke('add');
  assert.equal(sent.length, 0);
  assert.match(replies[0], /Usage: \.add 254712345678/);
});


test('.join accepts a WhatsApp invite URL only from self-chat', async () => {
  const handlers = new Map();
  const replies = [];
  const joined = [];
  const socket = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupAcceptInvite: async code => { joined.push(code); return '123456789@g.us'; }
  };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  await handlers.get('join')({
    chatJid: '254700000000@s.whatsapp.net',
    args: 'https://chat.whatsapp.com/ABCDEFGH',
    reply: async message => replies.push(message)
  });
  assert.deepEqual(joined, ['ABCDEFGH']);
  assert.deepEqual(replies, ['Vectra successfully joined the group.']);
});

test('.join rejects group-chat invocation and malformed invite links', async () => {
  const handlers = new Map();
  const replies = [];
  let joined = false;
  const socket = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupAcceptInvite: async () => { joined = true; return '123456789@g.us'; }
  };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  await handlers.get('join')({
    chatJid: '123456789@g.us',
    args: 'https://chat.whatsapp.com/ABCDEFGH',
    reply: async message => replies.push(message)
  });
  await handlers.get('join')({
    chatJid: '254700000000@s.whatsapp.net',
    args: 'https://example.com/ABCDEFGH',
    reply: async message => replies.push(message)
  });
  assert.equal(joined, false);
  assert.match(replies[0], /self-chat/);
  assert.match(replies[1], /valid https:\/\/chat\.whatsapp\.com/);
});

test('.exit leaves only the current group', async () => {
  const handlers = new Map();
  const replies = [];
  const left = [];
  const socket = { groupLeave: async jid => left.push(jid) };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  await handlers.get('exit')({
    chatJid: '123456789@g.us',
    args: '',
    reply: async message => replies.push(message)
  });
  assert.deepEqual(left, ['123456789@g.us']);
  assert.deepEqual(replies, ['Vectra has left this group.']);
});

test('.exit outside a group does not call WhatsApp groupLeave', async () => {
  const handlers = new Map();
  const replies = [];
  let left = false;
  const socket = { groupLeave: async () => { left = true; } };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  await handlers.get('exit')({
    chatJid: '254700000000@s.whatsapp.net',
    args: '',
    reply: async message => replies.push(message)
  });
  assert.equal(left, false);
  assert.match(replies[0], /inside the WhatsApp group/);
});


test('.mute and .unmute change group messaging permissions for an admin', async () => {
  const handlers = new Map();
  const replies = [];
  const updates = [];
  const socket = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupMetadata: async () => ({
      participants: [
        { id: '254700000000@s.whatsapp.net', admin: 'admin' },
        { id: '254711111111@s.whatsapp.net', admin: 'admin' },
        { id: '254722222222@s.whatsapp.net', admin: null }
      ]
    }),
    groupSettingUpdate: async (jid, setting) => updates.push([jid, setting])
  };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  const context = {
    chatJid: '123456789@g.us',
    message: { key: { participant: '254711111111@s.whatsapp.net' } },
    reply: async message => replies.push(message)
  };

  await handlers.get('mute')(context);
  await handlers.get('unmute')(context);

  assert.deepEqual(updates, [
    ['123456789@g.us', 'announcement'],
    ['123456789@g.us', 'not_announcement']
  ]);
  assert.match(replies[0], /Group muted/);
  assert.match(replies[1], /Group unmuted/);
});

test('.mute and .unmute reject non-admin callers without changing group settings', async () => {
  const handlers = new Map();
  const replies = [];
  let updateCount = 0;
  const socket = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupMetadata: async () => ({
      participants: [
        { id: '254700000000@s.whatsapp.net', admin: 'admin' },
        { id: '254722222222@s.whatsapp.net', admin: null }
      ]
    }),
    groupSettingUpdate: async () => { updateCount += 1; }
  };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  const context = {
    chatJid: '123456789@g.us',
    message: { key: { participant: '254722222222@s.whatsapp.net' } },
    reply: async message => replies.push(message)
  };

  await handlers.get('mute')(context);
  await handlers.get('unmute')(context);

  assert.equal(updateCount, 0);
  assert.equal(replies.length, 2);
  assert.ok(replies.every(reply => /Only group admins/.test(reply)));
});

test('.mute refuses to run when Vectra is not a group admin', async () => {
  const handlers = new Map();
  const replies = [];
  let updateCount = 0;
  const socket = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupMetadata: async () => ({
      participants: [
        { id: '254700000000@s.whatsapp.net', admin: null },
        { id: '254711111111@s.whatsapp.net', admin: 'admin' }
      ]
    }),
    groupSettingUpdate: async () => { updateCount += 1; }
  };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  await handlers.get('mute')({
    chatJid: '123456789@g.us',
    message: { key: { participant: '254711111111@s.whatsapp.net' } },
    reply: async message => replies.push(message)
  });

  assert.equal(updateCount, 0);
  assert.match(replies[0], /Vectra must be a group admin/);
});

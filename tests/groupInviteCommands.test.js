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

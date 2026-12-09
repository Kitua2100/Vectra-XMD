import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};

test('router supports a configured legacy dot prefix', async () => {
  const router = new SessionCommandRouter({ authorize, prefix: '.' });
  let output = '';
  router.register('echo', async ({ args, reply }) => reply(args));
  assert.equal(await router.dispatch({
    principal: 'alice', sessionId: 'alice', text: '.echo hello vectra',
    reply: value => { output = value; }
  }), true);
  assert.equal(output, 'hello vectra');
  assert.equal(await router.dispatch({
    principal: 'alice', sessionId: 'alice', text: '!echo ignored', reply: () => {}
  }), false);
});

test('hosted commands listen to incoming user messages and quote the reply', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const socket = {
    ev,
    sendMessage: async (...args) => { sent.push(args); }
  };
  const access = { authorize };
  const router = attachHostedCommands(access, 'alice', socket);
  assert.ok(router.list('alice', 'alice').some(command => command.name === 'ping'));

  const incoming = {
    key: { remoteJid: '254700000001@s.whatsapp.net', fromMe: false, id: 'incoming-1' },
    message: { conversation: '.ping' }
  };
  ev.emit('messages.upsert', { type: 'notify', messages: [incoming] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], incoming.key.remoteJid);
  assert.equal(sent[0][1].text, 'pong');
  assert.equal(sent[0][2].quoted, incoming);
});

test('hosted commands accept self-chat messages sent by the connected account', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const ownJid = '254700000000:12@s.whatsapp.net';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => { sent.push(args); }
  };
  attachHostedCommands({ authorize }, 'alice', socket);
  const selfChat = {
    key: { remoteJid: '254700000000@s.whatsapp.net', fromMe: true, id: 'self-1' },
    message: { conversation: '.ping' }
  };
  ev.emit('messages.upsert', { type: 'notify', messages: [selfChat] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], selfChat.key.remoteJid);
  assert.equal(sent[0][1].text, 'pong');
  assert.equal(sent[0][2].quoted, selfChat);
});

test('hosted command listener ignores messages sent by the bot to other chats', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const socket = {
    ev,
    user: { id: '254700000000@s.whatsapp.net' },
    sendMessage: async (...args) => sent.push(args)
  };
  attachHostedCommands({ authorize }, 'alice', socket);
  ev.emit('messages.upsert', {
    type: 'notify',
    messages: [{
      key: { remoteJid: '254700000001@s.whatsapp.net', fromMe: true },
      message: { conversation: '.ping' }
    }, {
      key: { remoteJid: '120363000000000000@g.us', fromMe: true },
      message: { conversation: '.ping' }
    }]
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 0);
});

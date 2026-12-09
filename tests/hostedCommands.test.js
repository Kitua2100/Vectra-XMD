import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};

const flush = () => new Promise(resolve => setImmediate(resolve));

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

test('hosted ping reports message age in milliseconds and quotes the reply', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const ownJid = '254700000000:12@s.whatsapp.net';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => { sent.push(args); }
  };
  const router = attachHostedCommands({ authorize }, 'alice', socket);
  assert.ok(router.list('alice', 'alice').some(command => command.name === 'ping'));

  const selfChat = {
    key: { remoteJid: '254700000000@s.whatsapp.net', fromMe: true, id: 'self-1' },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { conversation: '.ping' }
  };
  ev.emit('messages.upsert', { type: 'notify', messages: [selfChat] });
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], selfChat.key.remoteJid);
  assert.match(sent[0][1].text, /^Pong! \\d+ ms$/);
  assert.equal(sent[0][2].quoted, selfChat);
});

test('hosted ping remains useful when message timestamp is unavailable', async () => {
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
      key: { remoteJid: '254700000000@s.whatsapp.net', fromMe: true },
      message: { conversation: '.ping' }
    }]
  });
  await flush();
  assert.equal(sent[0][1].text, 'Pong!');
});

test('hosted commands reject incoming messages from other private chats', async () => {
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
      key: { remoteJid: '254700000001@s.whatsapp.net', fromMe: false },
      message: { conversation: '.ping' }
    }]
  });
  await flush();
  assert.equal(sent.length, 0);
});

test('hosted commands reject bot-originated messages to other chats and groups', async () => {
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
  await flush();
  assert.equal(sent.length, 0);
});

test('hosted commands fail closed until the socket exposes its own identity', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const socket = { ev, sendMessage: async (...args) => sent.push(args) };
  attachHostedCommands({ authorize }, 'alice', socket);
  ev.emit('messages.upsert', {
    type: 'notify',
    messages: [{
      key: { remoteJid: '254700000000@s.whatsapp.net', fromMe: true },
      message: { conversation: '.ping' }
    }]
  });
  await flush();
  assert.equal(sent.length, 0);
});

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
  assert.match(sent[0][1].text, /^Pong! \d+ ms$/);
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
  attachHostedCommands({ authorize }, 'alice', socket, { MODE: 'private' });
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

test('public mode accepts commands from another private chat but protects owner settings', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const socket = {
    ev,
    user: { id: '254700000000@s.whatsapp.net' },
    sendMessage: async (...args) => sent.push(args)
  };
  attachHostedCommands({ authorize }, 'alice', socket, { MODE: 'public' });
  ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: '254700000001@s.whatsapp.net', fromMe: false, id: 'public-ping' },
    message: { conversation: '.ping' }
  }, {
    key: { remoteJid: '254700000001@s.whatsapp.net', fromMe: false, id: 'public-mode' },
    message: { conversation: '.mode private' }
  }] });
  await flush();
  assert.equal(sent.length, 2);
  assert.match(sent[0][1].text, /^Pong!/);
  assert.match(sent[1][1].text, /reserved for the WhatsApp account owner/i);
});

test('hosted commands reject bot-originated messages to other chats and groups', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const socket = {
    ev,
    user: { id: '254700000000@s.whatsapp.net' },
    sendMessage: async (...args) => sent.push(args)
  };
  attachHostedCommands({ authorize }, 'alice', socket, { MODE: 'private' });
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


test('hosted group commands require a verified self-authored group message', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const groupJid = '120363000000000000@g.us';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args),
    groupMetadata: async () => ({
      id: groupJid,
      subject: 'Vectra Test Group',
      desc: 'A test group',
      creation: 1700000000,
      owner: '254700000001@s.whatsapp.net',
      participants: [
        { id: ownJid, admin: 'admin' },
        { id: '254700000002@s.whatsapp.net', admin: null },
        { id: '254700000003@s.whatsapp.net', admin: 'admin' }
      ]
    }),
    groupParticipantsUpdate: async (...args) => {
      socket.lastParticipantUpdate = args;
      return args[1].map(jid => ({ jid, status: 200 }));
    },
    groupUpdateDescription: async (...args) => { socket.lastDescriptionUpdate = args; },
    groupUpdateSubject: async (...args) => { socket.lastSubjectUpdate = args; }
  };
  const router = attachHostedCommands({ authorize }, 'alice', socket);
  const groupMessage = (id, body, extra = {}) => ({
    key: { remoteJid: groupJid, participant: ownJid, fromMe: true, id },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { extendedTextMessage: { text: body, ...extra } }
  });

  const gpinfo = groupMessage('gpinfo-1', '.gpinfo');
  ev.emit('messages.upsert', { type: 'notify', messages: [gpinfo] });
  await flush();
  assert.match(sent[0][1].text, /Vectra Test Group/);
  assert.ok(sent[0][1].text.includes('*Members:* 3'));

  const promote = groupMessage('promote-1', '.promote @254700000002', {
    contextInfo: { mentionedJid: ['254700000002@s.whatsapp.net'] }
  });
  ev.emit('messages.upsert', { type: 'notify', messages: [promote] });
  await flush();
  assert.deepEqual(socket.lastParticipantUpdate, [groupJid, ['254700000002@s.whatsapp.net'], 'promote']);

  const otherAdminMessage = {
    key: { remoteJid: groupJid, participant: '254700000003@s.whatsapp.net', fromMe: false, id: 'public-gpinfo' },
    message: { conversation: '.gpinfo' }
  };
  ev.emit('messages.upsert', { type: 'notify', messages: [otherAdminMessage] });
  await flush();
  assert.ok(sent.some(([, payload]) => /Vectra Test Group/.test(payload.text || '')));

  const nonAdminKick = {
    key: { remoteJid: groupJid, participant: '254700000002@s.whatsapp.net', fromMe: false, id: 'nonadmin-kick' },
    message: { extendedTextMessage: { text: '.kick @254700000003', contextInfo: { mentionedJid: ['254700000003@s.whatsapp.net'] } } }
  };
  ev.emit('messages.upsert', { type: 'notify', messages: [nonAdminKick] });
  await flush();
  assert.match(sent.at(-1)[1].text, /Only group admins can use this command/i);
  assert.deepEqual(socket.lastParticipantUpdate, [groupJid, ['254700000002@s.whatsapp.net'], 'promote']);

  const tagall = groupMessage('tagall-1', '.tagall Meeting starts now');
  ev.emit('messages.upsert', { type: 'notify', messages: [tagall] });
  await flush();
  const tagMessage = sent.find(([, payload]) => payload.mentions);
  assert.ok(tagMessage);
  assert.equal(tagMessage[1].mentions.length, 3);
  assert.match(tagMessage[1].text, /Meeting starts now/);

  assert.ok(router.list('alice', 'alice').some(command => command.name === 'kick'));
  assert.ok(router.list('alice', 'alice').some(command => command.name === 'setdesc'));
});

test('hosted group moderation rejects non-admin bot and non-member targets', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const groupJid = '120363000000000000@g.us';
  const socket = {
    ev, user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args),
    groupMetadata: async () => ({
      subject: 'No admin group',
      participants: [{ id: ownJid, admin: null }, { id: '254700000002@s.whatsapp.net', admin: null }]
    }),
    groupParticipantsUpdate: async () => assert.fail('must not mutate group')
  };
  attachHostedCommands({ authorize }, 'alice', socket);
  ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: groupJid, participant: ownJid, fromMe: true },
    message: { extendedTextMessage: { text: '.kick @254700000002', contextInfo: { mentionedJid: ['254700000002@s.whatsapp.net'] } } }
  }] });
  await flush();
  assert.match(sent[0][1].text, /Vectra must be a group admin/);
});


test('hosted command listeners attach once and clean up when the socket closes', () => {
  const ev = new EventEmitter();
  const socket = {
    ev,
    user: { id: '254700000000@s.whatsapp.net' },
    sendMessage: async () => {}
  };
  const first = attachHostedCommands({ authorize }, 'alice', socket);
  const second = attachHostedCommands({ authorize }, 'alice', socket);
  assert.equal(first, second);
  assert.equal(ev.listenerCount('messages.upsert'), 1);
  assert.equal(ev.listenerCount('connection.update'), 1);

  ev.emit('connection.update', { connection: 'close' });
  assert.equal(ev.listenerCount('messages.upsert'), 0);
  assert.equal(ev.listenerCount('connection.update'), 0);

  const replacement = attachHostedCommands({ authorize }, 'alice', socket);
  assert.notEqual(replacement, first);
  assert.equal(ev.listenerCount('messages.upsert'), 1);
});


test('hosted group invite commands require admin and send/revoke scoped invite links', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const groupJid = '120363000000000000@g.us';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args),
    groupMetadata: async () => ({
      subject: 'Invite Test Group',
      participants: [{ id: ownJid, admin: 'admin' }]
    }),
    groupInviteCode: async () => 'AbCd1234',
    groupRevokeInvite: async () => { socket.revoked = true; }
  };
  attachHostedCommands({ authorize }, 'alice', socket);
  const emit = async (id, text) => {
    ev.emit('messages.upsert', { type: 'notify', messages: [{
      key: { remoteJid: groupJid, participant: ownJid, fromMe: true, id },
      message: { conversation: text }
    }] });
    await flush();
  };

  await emit('link-1', '.linkgc');
  assert.ok(sent[0][1].text.includes('https://chat.whatsapp.com/AbCd1234'));
  assert.equal(sent[0][0], groupJid);

  await emit('invite-1', '.invite 254712345678');
  assert.equal(sent[1][0], '254712345678@s.whatsapp.net');
  assert.match(sent[1][1].text, /Invite Test Group/);
  assert.match(sent[1][1].text, /AbCd1234/);

  await emit('revoke-1', '.revoke');
  assert.equal(socket.revoked, true);
  assert.match(sent.at(-1)[1].text, /invite link has been revoked/i);
});


test('public-mode antilink status requires both requester and bot to be group admins', async () => {
  const ev = new EventEmitter();
  const sent = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const groupJid = '120363000000000000@g.us';
  let policyReads = 0;
  const groupProtectionStore = {
    get: () => { policyReads += 1; return { mode: 'warn', warnings: { '254700000001': 2 } }; },
    setMode: async () => assert.fail('non-admin must not change anti-link settings')
  };
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args),
    groupMetadata: async () => ({
      participants: [
        { id: ownJid, admin: 'admin' },
        { id: '254700000001@s.whatsapp.net', admin: null }
      ]
    })
  };
  attachHostedCommands({ authorize }, 'alice', socket, { MODE: 'public' }, { groupProtectionStore });
  ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: groupJid, participant: '254700000001@s.whatsapp.net', fromMe: false, id: 'antilink-status-nonadmin' },
    message: { conversation: '.antilink status' }
  }] });
  await flush();
  assert.equal(policyReads, 0, 'private warning state must not be disclosed');
  assert.match(sent.at(-1)[1].text, /Only group admins can use this command/i);
});

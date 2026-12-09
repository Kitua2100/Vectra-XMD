import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const flush = () => new Promise(resolve => setImmediate(resolve));

function makeSocket() {
  const sent = [];
  const socket = {
    ev: new EventEmitter(),
    user: { id: '254700000000:1@s.whatsapp.net' },
    sendMessage: async (...args) => { sent.push(args); }
  };
  return { socket, sent };
}

function emitCommand(socket, id, body, { group = false } = {}) {
  const ownJid = '254700000000@s.whatsapp.net';
  socket.ev.emit('messages.upsert', {
    type: 'notify',
    messages: [{
      key: {
        remoteJid: group ? '120363000000000000@g.us' : ownJid,
        participant: group ? ownJid : undefined,
        fromMe: true,
        id
      },
      message: { conversation: body }
    }]
  });
  return flush();
}

test('setowner validates and persists a separate contact for each hosted session', async () => {
  const first = makeSocket();
  const second = makeSocket();
  const saved = [];
  attachHostedCommands({ authorize() {} }, 'hosted_alice', first.socket, {}, {
    onPreferenceChange: async (...args) => saved.push(['alice', ...args])
  });
  attachHostedCommands({ authorize() {} }, 'hosted_bob', second.socket, {}, {
    onPreferenceChange: async (...args) => saved.push(['bob', ...args])
  });

  await emitCommand(first.socket, 'set-owner-1', '.setowner +254 712-345-678');
  await emitCommand(second.socket, 'set-owner-2', '.setowner 254700000001');

  assert.deepEqual(saved, [
    ['alice', 'OWNER_NUMBER', '254712345678'],
    ['bob', 'OWNER_NUMBER', '254700000001']
  ]);
  assert.match(first.sent[0][1].text, /Owner contact saved/);
  assert.match(second.sent[0][1].text, /Owner contact saved/);
});

test('owner command sends a contact card only in self-chat', async () => {
  const { socket, sent } = makeSocket();
  attachHostedCommands({ authorize() {} }, 'hosted_alice', socket, {
    OWNER_NUMBER: '254712345678'
  });

  await emitCommand(socket, 'owner-1', '.owner');
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '254700000000@s.whatsapp.net');
  assert.equal(sent[0][1].contacts.contacts[0].vcard.includes('waid=254712345678:+254712345678'), true);

  await emitCommand(socket, 'owner-group', '.owner', { group: true });
  assert.equal(sent.length, 2);
  assert.match(sent[1][1].text, /self-chat/);
});

test('report aliases forward bounded reports to the session owner', async () => {
  const { socket, sent } = makeSocket();
  attachHostedCommands({ authorize() {} }, 'hosted_alice', socket, {
    OWNER_NUMBER: '254712345678'
  });

  await emitCommand(socket, 'report-1', '.bug Ping command does not respond');
  assert.equal(sent[0][0], '254712345678@s.whatsapp.net');
  assert.match(sent[0][1].text, /VECTRA-XMD BUG/);
  assert.match(sent[0][1].text, /Ping command does not respond/);
  assert.equal(sent[1][0], '254700000000@s.whatsapp.net');
  assert.match(sent[1][1].text, /forwarded/);

  await emitCommand(socket, 'report-2', '.report another issue');
  assert.match(sent.at(-1)[1].text, /wait 30 seconds/);
});

test('owner contact configuration rejects invalid numbers and rolls back failed persistence', async () => {
  const { socket, sent } = makeSocket();
  attachHostedCommands({ authorize() {} }, 'hosted_alice', socket, {
    OWNER_NUMBER: '254700000001'
  }, {
    onPreferenceChange: async () => { throw new Error('disk unavailable'); }
  });

  await emitCommand(socket, 'bad-number', '.setowner 123');
  assert.match(sent[0][1].text, /Usage/);
  await emitCommand(socket, 'storage-failure', '.setowner 254712345678');
  assert.match(sent[1][1].text, /Unable to save/);
  await emitCommand(socket, 'owner-after-failure', '.owner');
  assert.equal(sent[2][1].contacts.contacts[0].vcard.includes('waid=254700000001'), true);
});

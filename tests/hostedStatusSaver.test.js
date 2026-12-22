import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachHostedCommands } from '../src/plugins/attachHostedCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(mode = 'private') {
  const ev = new EventEmitter();
  const sent = [];
  const downloads = [];
  const ownJid = '254700000000@s.whatsapp.net';
  const socket = {
    ev,
    user: { id: ownJid },
    sendMessage: async (...args) => sent.push(args)
  };
  const router = attachHostedCommands({ authorize }, 'alice', socket, { MODE: mode }, {
    downloadStatusMedia: async item => {
      downloads.push(item);
      return Buffer.from('downloaded-' + item.key.id);
    }
  });
  return { ev, sent, downloads, ownJid, router };
}

function emit(session, remoteJid, text, id) {
  session.ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid, fromMe: true, id },
    message: { conversation: text }
  }] });
}

test('hosted status saver lists statuses and sends saved media only to the linked self-chat', async () => {
  const session = setup();
  const statusItem = {
    key: {
      remoteJid: 'status@broadcast',
      participant: '254700000099@s.whatsapp.net',
      fromMe: false,
      id: 'owner-status-1'
    },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { imageMessage: { mimetype: 'image/jpeg', caption: 'A status photo' } }
  };
  session.ev.emit('messages.upsert', { type: 'notify', messages: [statusItem] });
  await flush();

  assert.equal(session.downloads.length, 0, 'status indexing must not download media automatically');
  emit(session, session.ownJid, '.statuses', 'list-1');
  await flush();
  assert.match(session.sent[0][1].text, /Recent statuses/);
  assert.match(session.sent[0][1].text, /254700000099/);

  emit(session, session.ownJid, '.save 1', 'save-1');
  await flush();
  assert.equal(session.downloads.length, 1);
  const media = session.sent.find(([, payload]) => payload.image);
  assert.ok(media);
  assert.equal(media[0], session.ownJid);
  assert.deepEqual(media[1].image, Buffer.from('downloaded-owner-status-1'));
  assert.equal(media[1].caption, 'A status photo');
  assert.ok(session.sent.every(([destination]) => destination === session.ownJid));
});

test('commands sent as replies to another person status are ignored, not forwarded to that person', async () => {
  const session = setup('public');
  emit(session, '254700000099@s.whatsapp.net', '.save 1', 'reply-to-status');
  await flush();
  assert.equal(session.sent.length, 0);
  assert.equal(session.downloads.length, 0);
});

test('replying .save to a cached status revokes the command and saves media only to self-chat', async () => {
  const session = setup();
  const statusOwner = '254700000099@s.whatsapp.net';
  const statusItem = {
    key: {
      remoteJid: 'status@broadcast',
      participant: statusOwner,
      fromMe: false,
      id: 'reply-target-status'
    },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { imageMessage: { mimetype: 'image/jpeg', caption: 'Reply target' } }
  };
  session.ev.emit('messages.upsert', { type: 'notify', messages: [statusItem] });
  await flush();

  const command = {
    key: { remoteJid: statusOwner, fromMe: true, id: 'outgoing-save-reply' },
    message: {
      extendedTextMessage: {
        text: '.save',
        contextInfo: {
          stanzaId: 'reply-target-status',
          participant: statusOwner,
          quotedMessage: { imageMessage: { caption: 'Reply target' } }
        }
      }
    }
  };
  session.ev.emit('messages.upsert', { type: 'notify', messages: [command] });
  await flush();

  assert.equal(session.downloads.length, 1, 'the referenced status media should be downloaded');
  const revoke = session.sent.find(([jid, payload]) => jid === statusOwner && payload.delete);
  assert.ok(revoke, 'the outgoing .save reply should be revoked best-effort');
  assert.equal(revoke[1].delete.id, 'outgoing-save-reply');
  const media = session.sent.find(([jid, payload]) => jid === session.ownJid && payload.image);
  assert.ok(media, 'saved media must be delivered to the linked account self-chat');
  assert.deepEqual(media[1].image, Buffer.from('downloaded-reply-target-status'));
  assert.ok(session.sent.every(([jid, payload]) =>
    jid !== statusOwner || Boolean(payload.delete)
  ), 'no .save text or media may be sent to the status owner');
});

test('own statuses are included in the manual status list', async () => {
  const session = setup();
  session.ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: 'status@broadcast', fromMe: true, id: 'my-own-status' },
    message: { videoMessage: { mimetype: 'video/mp4' } }
  }] });
  await flush();
  emit(session, session.ownJid, '.statuses', 'list-own');
  await flush();
  assert.match(session.sent[0][1].text, /Your status/);
  assert.match(session.sent[0][1].text, /Video/);
});

test('status saver commands do not operate in group chats', async () => {
  const session = setup();
  session.router;
  // Public mode is the default; a command in a group is still not a valid
  // destination for private status media and must not produce group output.
  session.ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: '120363000000000000@g.us', participant: session.ownJid, fromMe: true, id: 'group-save' },
    message: { conversation: '.statuses' }
  }] });
  await flush();
  assert.equal(session.sent.length, 0);
});


test('public-mode users cannot inspect or clear another session cached statuses', async () => {
  const session = setup('public');
  const otherChat = '254700000099@s.whatsapp.net';
  emit(session, otherChat, '.statuses', 'other-list');
  await flush();
  emit(session, otherChat, '.statusclear', 'other-clear');
  await flush();
  emit(session, otherChat, '.statussettings', 'other-settings');
  await flush();
  assert.equal(session.sent.length, 0, 'private status commands must not reply in another person chat');
  assert.equal(session.downloads.length, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import {
  rememberStatus,
  registerStatusSaverCommands,
  STATUS_SAVER_LIMITS
} from '../src/plugins/registerStatusSaverCommands.js';

const ownJid = '254700000001:12@s.whatsapp.net';
const ownChat = '254700000001@s.whatsapp.net';
const authorJid = '254700000099@s.whatsapp.net';

function status(id, { type = 'image', fromMe = false, participant = authorJid, timestamp = 1_800_000_000 } = {}) {
  return {
    key: { remoteJid: 'status@broadcast', id, participant, fromMe },
    messageTimestamp: timestamp,
    message: type === 'image'
      ? { imageMessage: { mimetype: 'image/jpeg' } }
      : type === 'video'
        ? { videoMessage: { mimetype: 'video/mp4' } }
        : { conversation: 'not media' }
  };
}

function createRouter(socket, cache, options = {}) {
  return registerStatusSaverCommands(
    new SessionCommandRouter({
      authorize: (principal, sessionId) => {
        if (principal !== sessionId) throw new Error('Access denied');
      },
      prefix: '.'
    }),
    socket,
    cache,
    options
  );
}

async function dispatch(router, command, { chatJid = ownChat, args = '', replies = [] } = {}) {
  await router.dispatch({
    principal: 'session-a',
    sessionId: 'session-a',
    text: '.' + command + (args ? ' ' + args : ''),
    chatJid,
    args,
    reply: value => replies.push(value)
  });
  return replies;
}

test('only received photo and video statuses enter the bounded session cache', () => {
  const cache = new Map();
  assert.equal(rememberStatus(cache, status('image-1')), true);
  assert.equal(rememberStatus(cache, status('video-1', { type: 'video' })), true);
  assert.equal(rememberStatus(cache, status('image-1')), false, 'duplicate status is ignored');
  assert.equal(rememberStatus(cache, status('own-1', { fromMe: true })), false);
  assert.equal(rememberStatus(cache, status('text-1', { type: 'text' })), false);
  assert.equal(rememberStatus(cache, {
    key: { remoteJid: '123@s.whatsapp.net', id: 'private-1' },
    message: { imageMessage: {} }
  }), false);
  assert.equal(cache.size, 2);
  assert.equal(STATUS_SAVER_LIMITS.ttlMs, 24 * 60 * 60 * 1000);
});

test('status list and save deliver media only to the linked account self-chat', async () => {
  const cache = new Map();
  const item = status('image-1');
  rememberStatus(cache, item);
  const sent = [];
  const socket = {
    user: { id: ownJid },
    sendMessage: async (jid, payload) => sent.push({ jid, payload })
  };
  const router = createRouter(socket, cache, {
    download: async () => Buffer.from('original-media'),
    now: () => 1_800_000_001_000
  });

  const listed = await dispatch(router, 'statuses');
  assert.match(listed.join(''), /RECENT STATUSES/);
  assert.match(listed.join(''), /\.save 1/);

  const replies = await dispatch(router, 'save', { args: '1' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, ownJid);
  assert.deepEqual(sent[0].payload.image, Buffer.from('original-media'));
  assert.match(replies.join(''), /Saved 1 status to your self-chat/);
  assert.equal(sent.some(entry => entry.jid === authorJid || entry.jid === 'status@broadcast'), false);
});

test('status commands are silent outside self-chat and never notify a status owner', async () => {
  const cache = new Map();
  rememberStatus(cache, status('image-1'));
  const sent = [];
  const replies = [];
  const socket = {
    user: { id: ownJid },
    sendMessage: async (jid, payload) => sent.push({ jid, payload })
  };
  const router = createRouter(socket, cache, {
    download: async () => Buffer.from('media')
  });

  await dispatch(router, 'save', { chatJid: authorJid, args: '1', replies });
  assert.equal(sent.length, 0);
  assert.equal(replies.length, 0);
});

test('status caches are independent between linked accounts and can be cleared', async () => {
  const first = new Map();
  const second = new Map();
  rememberStatus(first, status('first-only'));
  assert.equal(second.size, 0);

  const socket = { user: { id: ownJid }, sendMessage: async () => {} };
  const router = createRouter(socket, first);
  const replies = await dispatch(router, 'statusclear');
  assert.match(replies.join(''), /Cleared 1 cached status item/);
  assert.equal(first.size, 0);
  assert.equal(second.size, 0);
});

test('expired statuses are not listed or saved', async () => {
  const cache = new Map();
  rememberStatus(cache, status('expired', { timestamp: 1_700_000_000 }));
  const sent = [];
  const socket = {
    user: { id: ownJid },
    sendMessage: async (jid, payload) => sent.push({ jid, payload })
  };
  const router = createRouter(socket, cache, {
    download: async () => Buffer.from('media'),
    now: () => 1_800_000_000_000
  });
  const replies = await dispatch(router, 'save', { args: '1' });
  assert.match(replies.join(''), /number is unavailable|no recent statuses/i);
  assert.equal(sent.length, 0);
  assert.equal(cache.size, 0);
});

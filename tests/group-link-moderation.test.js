import test from 'node:test';
import assert from 'node:assert/strict';
import { containsExternalLink, moderateGroupLink } from '../src/plugins/groupLinkModeration.js';

const group = '12345-67890@g.us';
const bot = '254700000001@s.whatsapp.net';
const sender = '254712345678@s.whatsapp.net';
const item = {
  key: { remoteJid: group, participant: sender, id: 'message-1', fromMe: false },
  message: { conversation: 'Check this https://example.com/path' }
};

test('detects external links with protocol, www, and bare domains', () => {
  assert.equal(containsExternalLink('Visit https://youtube.com/watch?v=1'), true);
  assert.equal(containsExternalLink('www.facebook.com'), true);
  assert.equal(containsExternalLink('example.co.ke/path'), true);
  assert.equal(containsExternalLink('hello there, no link here'), false);
  assert.equal(containsExternalLink('person@example.com'), false);
});

test('warn mode deletes links, warns twice, then removes on the third strike', async () => {
  let strikes = 0;
  const events = [];
  const store = {
    get: () => ({ mode: 'warn' }),
    addWarning: async () => ++strikes,
    clearWarnings: async () => { strikes = 0; }
  };
  const socket = {
    user: { id: bot },
    groupMetadata: async () => ({
      owner: '254700000002@s.whatsapp.net',
      participants: [
        { id: bot, admin: 'admin' },
        { id: sender },
        { id: '254700000002@s.whatsapp.net', admin: 'superadmin' }
      ]
    }),
    sendMessage: async (_jid, payload) => { events.push(payload); },
    groupParticipantsUpdate: async (_jid, jids, action) => {
      events.push({ jids, action });
      return [{ status: 200 }];
    }
  };

  assert.equal((await moderateGroupLink({ sessionId: 'session_one', socket, store, item })).action, 'warned');
  assert.equal((await moderateGroupLink({ sessionId: 'session_one', socket, store, item })).action, 'warned');
  assert.equal((await moderateGroupLink({ sessionId: 'session_one', socket, store, item })).action, 'kicked');
  assert.equal(events.filter(event => event.delete).length, 3);
  assert.equal(events.some(event => event.action === 'remove'), true);
});

test('kick mode exempts group admins and does not act when bot is not admin', async () => {
  const adminSender = '254700000002@s.whatsapp.net';
  const store = { get: () => ({ mode: 'kick' }) };
  let actions = 0;
  const socket = {
    user: { id: bot },
    groupMetadata: async () => ({ participants: [
      { id: bot, admin: 'admin' }, { id: adminSender, admin: 'admin' }
    ] }),
    sendMessage: async () => { actions += 1; },
    groupParticipantsUpdate: async () => { actions += 1; }
  };
  const adminItem = { ...item, key: { ...item.key, participant: adminSender } };
  assert.equal((await moderateGroupLink({ sessionId: 'session_one', socket, store, item: adminItem })).reason, 'protected-member');
  assert.equal(actions, 0);

  socket.groupMetadata = async () => ({ participants: [{ id: bot }, { id: sender }] });
  assert.equal((await moderateGroupLink({ sessionId: 'session_one', socket, store, item })).reason, 'bot-not-admin');
  assert.equal(actions, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachLegacyPlugins } from '../src/plugins/attachLegacyPlugins.js';

test('legacy plugin adapter attaches message, group and call handlers once per socket', () => {
  const ev = new EventEmitter();
  const socket = { ev, user: { id: '254700000001:4@s.whatsapp.net' } };
  const access = { authorize: (principal, sessionId) => {
    assert.equal(principal, 'hosted_alice');
    assert.equal(sessionId, 'hosted_alice');
  } };

  assert.equal(attachLegacyPlugins(access, 'hosted_alice', socket), true);
  assert.equal(attachLegacyPlugins(access, 'hosted_alice', socket), false);
  assert.equal(ev.listenerCount('messages.upsert'), 1);
  assert.equal(ev.listenerCount('group-participants.update'), 1);
  assert.equal(ev.listenerCount('call'), 1);
});

test('legacy group and call events execute through the owning session context', async () => {
  const ev = new EventEmitter();
  const socket = {
    ev,
    user: { id: '254700000001:4@s.whatsapp.net' },
    groupMetadata: async () => ({ participants: [], subject: 'Test group' }),
    sendMessage: async () => {},
    rejectCall: async () => {}
  };
  let authorized = 0;
  const access = { authorize: () => { authorized += 1; } };
  attachLegacyPlugins(access, 'hosted_bob', socket, { WELCOME: false, REJECT_CALL: false });

  ev.emit('group-participants.update', {
    id: '12345@g.us', participants: [], action: 'add'
  });
  ev.emit('call', []);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(authorized, 2);
});

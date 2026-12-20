import test from 'node:test';
import assert from 'node:assert/strict';
import { registerGroupCommands } from '../src/plugins/registerGroupCommands.js';

function makeHarness() {
  const handlers = new Map();
  const calls = [];
  const replies = [];
  const socket = {
    user: { id: '254700000000@s.whatsapp.net' },
    groupMetadata: async () => ({
      participants: [
        { id: '254700000000@s.whatsapp.net', admin: 'admin' },
        { id: '254711111111@s.whatsapp.net', admin: 'admin' }
      ]
    }),
    groupParticipantsUpdate: async (...args) => {
      calls.push(args);
      return [{ status: 200 }];
    }
  };
  registerGroupCommands({ register: (name, handler) => handlers.set(name, handler) }, socket);
  return { handlers, calls, replies, socket };
}

test('demote resolves the participant from a replied-to full Baileys WAMessage', async () => {
  const { handlers, calls, replies } = makeHarness();
  const message = {
    key: { remoteJid: '1234567890-123456@g.us' },
    message: {
      extendedTextMessage: {
        text: '.demote',
        contextInfo: { participant: '254711111111@s.whatsapp.net' }
      }
    }
  };

  await handlers.get('demote')({
    chatJid: '1234567890-123456@g.us',
    senderJid: '254700000000@s.whatsapp.net',
    args: '',
    message,
    reply: async value => replies.push(value)
  });

  assert.deepEqual(calls, [[
    '1234567890-123456@g.us',
    ['254711111111@s.whatsapp.net'],
    'demote'
  ]]);
  assert.deepEqual(replies, ['Demotion completed for 1 group member(s).']);
});

test('demote continues to resolve participants from an inner proto message', async () => {
  const { handlers, calls } = makeHarness();
  await handlers.get('demote')({
    chatJid: '1234567890-123456@g.us',
    senderJid: '254700000000@s.whatsapp.net',
    args: '',
    message: {
      extendedTextMessage: {
        text: '.demote',
        contextInfo: { participant: '254711111111@s.whatsapp.net' }
      }
    },
    reply: async () => {}
  });

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], ['254711111111@s.whatsapp.net']);
});

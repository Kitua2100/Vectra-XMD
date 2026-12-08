import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serialize } from '../lib/Serializer.js';
import { SqliteSettingsStore } from '../src/storage/SqliteSettingsStore.js';
import SessionCommandRouter from '../src/plugins/SessionCommandRouter.js';

function fakeSocket(id) {
  return {
    user: { id },
    ev: new EventEmitter(),
    sendMessage: async () => ({}),
    groupMetadata: async () => ({})
  };
}

test('serializer contact stores are isolated between WhatsApp sockets', async () => {
  const first = fakeSocket('254700000001@s.whatsapp.net');
  const second = fakeSocket('254700000002@s.whatsapp.net');

  serialize({ key: { id: 'one', remoteJid: '254700000003@s.whatsapp.net', fromMe: false }, message: { conversation: 'hello' } }, first);
  serialize({ key: { id: 'two', remoteJid: '254700000003@s.whatsapp.net', fromMe: false }, message: { conversation: 'hello' } }, second);

  first.ev.emit('contacts.update', [{ id: '254700000003@s.whatsapp.net', notify: 'Alice' }]);

  assert.equal(await first.getName('254700000003@s.whatsapp.net'), 'Alice');
  assert.notEqual(await second.getName('254700000003@s.whatsapp.net'), 'Alice');
});

test('hosted command preferences persist and remain isolated by session', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vectra-settings-'));
  const filePath = path.join(directory, 'settings.sqlite');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const store = new SqliteSettingsStore({ filePath });
  t.after(() => store.close());
  const authorize = () => {};
  let executions = 0;

  const makeRouter = () => {
    const router = new SessionCommandRouter({ authorize, settingsStore: store });
    router.register('ping', async ({ reply }) => {
      executions += 1;
      await reply('pong');
    });
    return router;
  };

  const firstRouter = makeRouter();
  firstRouter.setEnabled('session_a', 'session_a', 'ping', false);
  assert.equal(await firstRouter.dispatch({
    principal: 'session_a', sessionId: 'session_a', text: '!ping', reply: async () => {}
  }), false);
  assert.equal(await firstRouter.dispatch({
    principal: 'session_b', sessionId: 'session_b', text: '!ping', reply: async () => {}
  }), true);

  const afterRestart = makeRouter();
  assert.equal(afterRestart.list('session_a', 'session_a')[0].enabled, false);
  assert.equal(afterRestart.list('session_b', 'session_b')[0].enabled, true);
  assert.equal(executions, 1);
});

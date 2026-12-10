import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import GroupProtectionStore from '../src/core/GroupProtectionStore.js';

test('group protection persists modes and warning strikes per session and group', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vectra-group-protection-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'policies.json');
  const store = await new GroupProtectionStore({ filePath }).load();
  const group = '12345-67890@g.us';
  const user = '254712345678@s.whatsapp.net';

  assert.equal(store.get('session_one', group).mode, 'off');
  await store.setMode('session_one', group, 'warn');
  assert.equal(await store.addWarning('session_one', group, user), 1);
  assert.equal(await store.addWarning('session_one', group, user), 2);
  assert.equal(store.get('session_one', group).warnings[user], 2);
  assert.equal(store.get('session_two', group).mode, 'off');

  const restored = await new GroupProtectionStore({ filePath }).load();
  assert.equal(restored.get('session_one', group).mode, 'warn');
  assert.equal(restored.get('session_one', group).warnings[user], 2);
  assert.equal(await restored.addWarning('session_one', group, user), 3);
  assert.equal(restored.get('session_one', group).warnings[user], undefined);

  await restored.setMode('session_one', group, 'off');
  assert.deepEqual(restored.get('session_one', group).warnings, {});
});

test('group protection rejects invalid identifiers and modes', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vectra-group-protection-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = await new GroupProtectionStore({ filePath: path.join(directory, 'policies.json') }).load();
  assert.throws(() => store.get('session_one', 'not-a-group'), /group identifier/);
  assert.throws(() => store.setMode('session_one', '12345-67890@g.us', 'delete'), /mode/);
});

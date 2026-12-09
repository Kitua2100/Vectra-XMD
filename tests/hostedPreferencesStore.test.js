import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import HostedPreferencesStore from '../src/core/HostedPreferencesStore.js';

test('hosted preferences survive reload and remain session-scoped', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vectra-preferences-'));
  const filePath = path.join(directory, 'hosted-preferences.json');
  try {
    const first = await new HostedPreferencesStore({ filePath }).load();
    assert.deepEqual(first.get('hosted_alice'), { AUTO_STATUS_SEEN: true, AUTO_READ: false });
    await first.set('hosted_alice', 'AUTO_STATUS_SEEN', false);
    await first.set('hosted_alice', 'AUTO_READ', true);
    await first.set('hosted_alice', 'PREFIX', '!');
    assert.deepEqual(first.get('hosted_alice'), { AUTO_STATUS_SEEN: false, AUTO_READ: true, PREFIX: '!' });
    assert.deepEqual(first.get('hosted_bob'), { AUTO_STATUS_SEEN: true, AUTO_READ: false });

    const restored = await new HostedPreferencesStore({ filePath }).load();
    assert.deepEqual(restored.get('hosted_alice'), { AUTO_STATUS_SEEN: false, AUTO_READ: true, PREFIX: '!' });
    assert.deepEqual(restored.get('hosted_bob'), { AUTO_STATUS_SEEN: true, AUTO_READ: false });
    const mode = (await fs.stat(filePath)).mode & 0o777;
    assert.equal(mode, 0o600);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('hosted preference store rejects unsupported keys and invalid values', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vectra-preferences-'));
  try {
    const store = await new HostedPreferencesStore({ filePath: path.join(directory, 'prefs.json') }).load();
    assert.throws(() => store.set('hosted_alice', 'OWNER_NUMBER', '254700000000'), /Unsupported/);
    assert.throws(() => store.set('hosted_alice', 'AUTO_STATUS_SEEN', 'off'), /Unsupported/);
    assert.throws(() => store.set('hosted_alice', 'AUTO_READ', 'on'), /Unsupported/);
    assert.throws(() => store.set('hosted_alice', 'PREFIX', 'bad prefix'), /Unsupported/);
    assert.deepEqual(store.get('hosted_alice'), { AUTO_STATUS_SEEN: true, AUTO_READ: false });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import HostedPreferencesStore from '../src/core/HostedPreferencesStore.js';

const defaults = {
  AUTO_STATUS_SEEN: true,
  AUTO_READ: false,
  ALWAYS_ONLINE: false,
  AUTO_TYPING: false,
  AUTO_RECORDING: false,
  AUTO_REACT: false,
  REJECT_CALL: false,
  MODE: 'private',
  OWNER_NUMBER: ''
};

test('hosted preferences survive reload and remain session-scoped', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vectra-preferences-'));
  const filePath = path.join(directory, 'hosted-preferences.json');
  try {
    const first = await new HostedPreferencesStore({ filePath }).load();
    assert.deepEqual(first.get('hosted_alice'), defaults);
    await first.set('hosted_alice', 'AUTO_STATUS_SEEN', false);
    await first.set('hosted_alice', 'AUTO_READ', true);
    await first.set('hosted_alice', 'AUTO_TYPING', true);
    await first.set('hosted_alice', 'REJECT_CALL', true);
    await first.set('hosted_alice', 'PREFIX', '!');
    await first.set('hosted_alice', 'MODE', 'public');
    await first.set('hosted_alice', 'OWNER_NUMBER', '254712345678');
    assert.deepEqual(first.get('hosted_alice'), {
      ...defaults,
      AUTO_STATUS_SEEN: false,
      AUTO_READ: true,
      AUTO_TYPING: true,
      REJECT_CALL: true,
      PREFIX: '!',
      MODE: 'public',
      OWNER_NUMBER: '254712345678'
    });
    assert.deepEqual(first.get('hosted_bob'), defaults);

    const restored = await new HostedPreferencesStore({ filePath }).load();
    assert.deepEqual(restored.get('hosted_alice'), {
      ...defaults,
      AUTO_STATUS_SEEN: false,
      AUTO_READ: true,
      AUTO_TYPING: true,
      REJECT_CALL: true,
      PREFIX: '!',
      MODE: 'public',
      OWNER_NUMBER: '254712345678'
    });
    assert.deepEqual(restored.get('hosted_bob'), defaults);
    const mode = (await fs.stat(filePath)).mode & 0o777;
    assert.equal(mode, 0o600);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

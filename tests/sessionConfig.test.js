import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../config.cjs';

test('session configuration changes are isolated between concurrent async contexts', async () => {
  const alice = config.createSessionConfig({ PREFIX: '.', MODE: 'private' });
  const bob = config.createSessionConfig({ PREFIX: '!', MODE: 'public' });

  const results = await Promise.all([
    config.runWithSessionConfig(alice, async () => {
      await new Promise(resolve => setTimeout(resolve, 15));
      assert.equal(config.PREFIX, '.');
      config.PREFIX = '#';
      await new Promise(resolve => setTimeout(resolve, 5));
      return { prefix: config.PREFIX, mode: config.MODE };
    }),
    config.runWithSessionConfig(bob, async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
      assert.equal(config.PREFIX, '!');
      config.MODE = 'private';
      await new Promise(resolve => setTimeout(resolve, 15));
      return { prefix: config.PREFIX, mode: config.MODE };
    })
  ]);

  assert.deepEqual(results, [
    { prefix: '#', mode: 'private' },
    { prefix: '!', mode: 'private' }
  ]);
});

test('session config rejects unknown keys and does not mutate process defaults', async () => {
  assert.throws(() => config.createSessionConfig({ NOT_A_REAL_SETTING: true }), /Unknown session configuration/);
  assert.throws(() => config.createSessionConfig({ PREFIX: 'bad prefix' }), /PREFIX must be/);
  assert.throws(() => config.createSessionConfig({ PREFIX: '12345' }), /PREFIX must be/);
  assert.throws(() => config.createSessionConfig({ MODE: 'global' }), /MODE must be/);
  assert.throws(() => config.createSessionConfig({ OWNER_NUMBER: '12' }), /OWNER_NUMBER must contain/);
  const original = config.PREFIX;
  await config.runWithSessionConfig(config.createSessionConfig({ PREFIX: '?' }), async () => {
    assert.equal(config.PREFIX, '?');
  });
  assert.equal(config.PREFIX, original);

  const persistent = config.createSessionConfig({ PREFIX: '.' });
  await config.runWithSessionConfig(persistent, async () => { config.PREFIX = '#'; });
  await config.runWithSessionConfig(persistent, async () => {
    assert.equal(config.PREFIX, '#');
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { HOSTED_PLUGIN_ALLOWLIST, isHostedPluginAllowed } from '../src/plugins/hostedPluginPolicy.js';

test('hosted legacy plugin allowlist stays empty until isolation review is complete', () => {
  assert.deepEqual(HOSTED_PLUGIN_ALLOWLIST, []);
  for (const filename of ['ping.js', 'promote.js', 'readqr.js', 'gpt.js', 'sticker.js', 'restart.js', '../restart.js']) {
    assert.equal(isHostedPluginAllowed(filename), false);
  }
});

test('hosted QR reader dependency remains importable for future reviewed integration', async () => {
  const plugin = await import('../plugins/readqr.js');
  assert.equal(typeof plugin.default, 'function');
});

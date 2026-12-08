import test from 'node:test';
import assert from 'node:assert/strict';
import { HOSTED_PLUGIN_ALLOWLIST, isHostedPluginAllowed } from '../src/plugins/hostedPluginPolicy.js';

test('hosted plugins use an explicit allowlist and exclude unsafe or unavailable plugins', () => {
  assert.ok(HOSTED_PLUGIN_ALLOWLIST.length > 20);
  assert.equal(isHostedPluginAllowed('ping.js'), false);
  assert.equal(isHostedPluginAllowed('promote.js'), true);
  assert.equal(isHostedPluginAllowed('readqr.js'), true);
  assert.equal(isHostedPluginAllowed('hd.js'), false);
  assert.equal(isHostedPluginAllowed('restart.js'), false);
  assert.equal(isHostedPluginAllowed('exit.js'), false);
  assert.equal(isHostedPluginAllowed('../restart.js'), false);
});

test('hosted QR reader plugin imports with the installed Jimp dependency', async () => {
  const plugin = await import('../plugins/readqr.js');
  assert.equal(typeof plugin.default, 'function');
});

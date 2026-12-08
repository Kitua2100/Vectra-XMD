import test from 'node:test';
import assert from 'node:assert/strict';
import { HOSTED_PLUGIN_ALLOWLIST, isHostedPluginAllowed } from '../src/plugins/hostedPluginPolicy.js';

test('hosted plugins use an explicit allowlist and exclude process restart', () => {
  assert.ok(HOSTED_PLUGIN_ALLOWLIST.length > 20);
  assert.equal(isHostedPluginAllowed('ping.js'), false);
  assert.equal(isHostedPluginAllowed('promote.js'), true);
  assert.equal(isHostedPluginAllowed('restart.js'), false);
  assert.equal(isHostedPluginAllowed('exit.js'), false);
  assert.equal(isHostedPluginAllowed('../restart.js'), false);
});

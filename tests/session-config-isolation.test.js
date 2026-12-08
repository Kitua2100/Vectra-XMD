import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import SessionPluginAdapter from '../src/plugins/SessionPluginAdapter.js';

const require = createRequire(import.meta.url);
const config = require('../config.cjs');

test('configuration mutations remain isolated across concurrent sessions', async () => {
  const defaults = { ...config };
  const configA = { ...defaults };
  const configB = { ...defaults };

  const changePrefix = async (sessionConfig, prefix, wait) => {
    const { runWithSessionConfig } = require('../lib/SessionConfigContext.cjs');
    return runWithSessionConfig(sessionConfig, async () => {
      config.PREFIX = prefix;
      await new Promise(resolve => setTimeout(resolve, wait));
      return config.PREFIX;
    });
  };

  const [prefixA, prefixB] = await Promise.all([
    changePrefix(configA, '!', 20),
    changePrefix(configB, '#', 5)
  ]);

  assert.equal(prefixA, '!');
  assert.equal(prefixB, '#');
  assert.equal(config.PREFIX, defaults.PREFIX);
});

test('session plugin adapter supplies isolated config to a trusted plugin', async () => {
  const defaults = { ...config };
  const configs = new Map([
    ['session_A', { ...defaults, PREFIX: '!' }],
    ['session_B', { ...defaults, PREFIX: '#' }]
  ]);
  const adapter = new SessionPluginAdapter({
    getSessionConfig: sessionId => configs.get(sessionId)
  });
  const plugin = async (_message, _socket, context) => {
    assert.equal(context.sessionId, context.config.PREFIX === '!' ? 'session_A' : 'session_B');
    return config.PREFIX;
  };
  const socket = {};
  const [a, b] = await Promise.all([
    adapter.execute(plugin, { sessionId: 'session_A', message: {}, socket }),
    adapter.execute(plugin, { sessionId: 'session_B', message: {}, socket })
  ]);

  assert.equal(a, '!');
  assert.equal(b, '#');
});

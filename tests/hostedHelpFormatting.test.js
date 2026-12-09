import test from 'node:test';
import assert from 'node:assert/strict';
import { registerBuiltins } from '../src/plugins/registerBuiltins.js';

test('help, menu and commands display each command on its own line', async () => {
  const handlers = new Map();
  const router = {
    prefix: '.',
    register(name, handler) { handlers.set(name, handler); },
    list() {
      return [
        { name: 'ping', enabled: true },
        { name: 'join', enabled: true },
        { name: 'disabled-command', enabled: false },
        { name: 'exit', enabled: true }
      ];
    }
  };

  registerBuiltins(router);
  for (const name of ['help', 'menu', 'commands']) {
    let output = '';
    await handlers.get(name)({
      principal: 'owner',
      sessionId: 'session-1',
      reply: async message => { output = message; }
    });

    assert.match(output, /\\*VECTRA-XMD COMMANDS\\*/);
    assert.match(output, /• \\.ping\\n• \\.join\\n• \\.exit/);
    assert.doesNotMatch(output, /disabled-command/);
    // Only horizontal whitespace should count as same-line spacing.
    assert.doesNotMatch(output, /\\.ping[ \\t]+•[ \\t]+\\.join/);
  }
});

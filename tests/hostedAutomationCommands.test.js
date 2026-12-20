import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../config.cjs';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { registerAutomationCommands } from '../src/plugins/registerAutomationCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};

test('hosted automation controls update and persist only their session preference', async () => {
  const saved = [];
  const router = registerAutomationCommands(
    new SessionCommandRouter({ authorize, prefix: '.' }),
    { onPreferenceChange: async (key, value) => saved.push([key, value]) }
  );
  const original = config.createSessionConfig();
  await config.runWithSessionConfig(original, async () => {
    let output = '';
    await router.dispatch({
      principal: 'alice', sessionId: 'alice', text: '.autotyping on', isOwner: true,
      reply: value => { output = value; }
    });
    assert.match(output, /now ON/);
    assert.equal(config.AUTO_TYPING, true);
    await router.dispatch({
      principal: 'alice', sessionId: 'alice', text: '.autotyping off', isOwner: true,
      reply: value => { output = value; }
    });
    assert.match(output, /now OFF/);
    assert.equal(config.AUTO_TYPING, false);
  });
  assert.deepEqual(saved, [['AUTO_TYPING', true], ['AUTO_TYPING', false]]);
});

test('hosted automation controls reject invalid values and roll back failed persistence', async () => {
  const router = registerAutomationCommands(
    new SessionCommandRouter({ authorize, prefix: '.' }),
    { onPreferenceChange: async () => { throw new Error('disk full'); } }
  );
  await config.runWithSessionConfig(config.createSessionConfig(), async () => {
    let output = '';
    await router.dispatch({
      principal: 'alice', sessionId: 'alice', text: '.anticall maybe', isOwner: true,
      reply: value => { output = value; }
    });
    assert.match(output, /Usage:/);
    await router.dispatch({
      principal: 'alice', sessionId: 'alice', text: '.anticall on', isOwner: true,
      reply: value => { output = value; }
    });
    assert.match(output, /Unable to save/);
    assert.equal(config.REJECT_CALL, false);
  });
});

test('all hosted automation commands are registered', () => {
  const router = registerAutomationCommands(new SessionCommandRouter({ authorize, prefix: '.' }));
  const names = router.list('alice', 'alice').map(item => item.name);
  for (const name of ['alwaysonline', 'autotyping', 'autorecording', 'autoreact', 'anticall']) {
    assert.ok(names.includes(name));
  }
});

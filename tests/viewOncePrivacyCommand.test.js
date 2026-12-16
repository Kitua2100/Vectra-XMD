import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { registerBuiltins } from '../src/plugins/registerBuiltins.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};

async function run(message) {
  const router = registerBuiltins(new SessionCommandRouter({ authorize }));
  let output = '';
  await router.dispatch({
    principal: 'alice',
    sessionId: 'alice',
    text: '!vv',
    message,
    reply: async value => { output = value; }
  });
  return output;
}

test('!vv explains view-once privacy for quoted wrapper messages', async () => {
  const output = await run({
    extendedTextMessage: {
      contextInfo: {
        quotedMessage: {
          viewOnceMessageV2: {
            message: { imageMessage: { mimetype: 'image/jpeg' } }
          }
        }
      }
    }
  });
  assert.match(output, /respects the sender’s privacy/);
  assert.match(output, /cannot download, save, recover, or redistribute/);
});

test('!vv recognizes directly flagged view-once media', async () => {
  const output = await run({
    extendedTextMessage: {
      contextInfo: {
        quotedMessage: { videoMessage: { viewOnce: true } }
      }
    }
  });
  assert.match(output, /view-once media/);
  assert.match(output, /cannot download/);
});

test('!vv does not label ordinary media as view-once', async () => {
  const output = await run({
    extendedTextMessage: {
      contextInfo: {
        quotedMessage: { imageMessage: { mimetype: 'image/jpeg' } }
      }
    }
  });
  assert.match(output, /not identified as view-once/);
});

test('!vv asks for a quoted message when none is present', async () => {
  const output = await run({ conversation: '!vv' });
  assert.match(output, /Reply to a view-once message/);
});

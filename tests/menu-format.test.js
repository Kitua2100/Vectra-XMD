import test from 'node:test';
import assert from 'node:assert/strict';
import SessionCommandRouter from '../src/plugins/SessionCommandRouter.js';
import { registerBuiltins } from '../src/plugins/registerBuiltins.js';

test('menu renders a compact categorized list without repeating aliases', async () => {
  const router = registerBuiltins(new SessionCommandRouter({
    authorize: () => {},
    prefix: '.'
  }));
  let output = '';
  await router.dispatch({
    principal: 'owner',
    sessionId: 'session_one',
    text: '.menu',
    reply: async value => { output = value; }
  });

  assert.match(output, /┏━━⟪ \*ᴠᴇᴄᴛʀᴀ-xᴍᴅ\* ⟫━━⦿/);
  assert.match(output, /\*ɢᴇɴᴇʀᴀʟ\*/);
  assert.match(output, /\*ꜱᴇᴛᴛɪɴɢꜱ\*/);
  assert.match(output, /ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴠᴇᴄᴛʀᴀ-xᴍᴅ/);
  assert.equal((output.match(/\|  ᴍᴇɴᴜ/g) || []).length, 1);
  assert.equal(output.includes('|  ᴄᴏᴍᴍᴀɴᴅꜱ'), false);
  assert.equal(output.includes('|  ʀᴜɴᴛɪᴍᴇ'), false);
});

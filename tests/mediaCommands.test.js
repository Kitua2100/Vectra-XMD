import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionCommandRouter } from '../src/plugins/SessionCommandRouter.js';
import { registerMediaCommands, mediaType, parseTime, safeText, layoutStickerText } from '../src/plugins/registerMediaCommands.js';

const authorize = (principal, sessionId) => {
  if (principal !== sessionId) throw new Error('Access denied');
};

test('all requested media commands are registered exactly once', () => {
  const router = new SessionCommandRouter({ authorize, prefix: '.' });
  registerMediaCommands(router, { sendMessage: async () => {} });
  const names = router.list('alice', 'alice').map(entry => entry.name);
  for (const name of ['sticker', 'take', 'toimg', 'emoji', 'ttp', 'attp', 'mp3', 'mp4', 'trim', 'cut', 'reverse', 'compress']) {
    assert.equal(names.filter(value => value === name).length, 1, name + ' should be registered once');
  }
});

test('media type detection unwraps ephemeral and view-once messages', () => {
  assert.equal(mediaType({ imageMessage: {} }), 'image');
  assert.equal(mediaType({ ephemeralMessage: { message: { viewOnceMessageV2: { message: { videoMessage: {} } } } } }), 'video');
  assert.equal(mediaType({ stickerMessage: {} }), 'sticker');
  assert.equal(mediaType({ conversation: 'hello' }), null);
});

test('trim time parsing accepts seconds and minute-second notation safely', () => {
  assert.equal(parseTime('12.5'), 12.5);
  assert.equal(parseTime('01:02'), 62);
  assert.equal(parseTime('01:02:03.5'), 3723.5);
  assert.equal(Number.isNaN(parseTime('99:99')), true);
  assert.equal(Number.isNaN(parseTime('1:2:3:4')), true);
});

test('text sticker input is bounded and rejects control characters', () => {
  assert.equal(safeText('  Hello Vectra  '), 'Hello Vectra');
  assert.throws(() => safeText(''), /1–80/);
  assert.throws(() => safeText('x'.repeat(81)), /1–80/);
  assert.throws(() => safeText('hello\nworld'), /1–80/);
});


test('text sticker layout uses large type for short text and fits long text', () => {
  const short = layoutStickerText('HELLO');
  const long = layoutStickerText('THIS IS A MUCH LONGER TEXT THAT MUST FIT INSIDE THE WHATSAPP STICKER CANVAS');
  assert.ok(short.pointSize > 70, 'short wording should use large text');
  assert.ok(long.pointSize >= 36 && long.pointSize < short.pointSize, 'long wording should scale down safely');
  assert.ok(long.lines.length > 1, 'long wording should wrap onto multiple lines');
  assert.ok(long.lines.every(line => line.length <= 12), 'wrapped lines should stay within the layout width');
});

test('media commands give a clear reply when no supported media is attached or quoted', async () => {
  let output = '';
  let downloads = 0;
  const router = new SessionCommandRouter({ authorize, prefix: '.' });
  registerMediaCommands(router, { sendMessage: async () => assert.fail('no media should be sent') }, {
    downloadMedia: async () => { downloads += 1; return Buffer.from('unused'); }
  });
  await router.dispatch({
    principal: 'alice', sessionId: 'alice', text: '.sticker',
    chatJid: 'alice@s.whatsapp.net',
    message: { key: { id: 'command' }, message: { conversation: '.sticker' } },
    reply: async value => { output = value; }
  });
  assert.match(output, /Reply to supported image, video, audio, or sticker media/);
  assert.equal(downloads, 0);
});

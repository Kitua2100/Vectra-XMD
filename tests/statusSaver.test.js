import test from 'node:test';
import assert from 'node:assert/strict';
import { StatusSaver } from '../src/plugins/StatusSaver.js';

function status(id, { fromMe = false, participant = '254700000001@s.whatsapp.net', type = 'image', caption = '', timestamp = Date.now(), fileLength } = {}) {
  const media = type === 'video'
    ? { mimetype: 'video/mp4', caption }
    : { mimetype: 'image/jpeg', caption };
  if (fileLength !== undefined) media.fileLength = fileLength;
  return {
    key: { remoteJid: 'status@broadcast', participant, fromMe, id },
    messageTimestamp: Math.floor(timestamp / 1000),
    message: type === 'text' ? { conversation: 'text status' } : { [type === 'video' ? 'videoMessage' : 'imageMessage']: media }
  };
}

function makeSaver(options = {}) {
  const downloads = [];
  const sent = [];
  const saver = new StatusSaver({
    downloadMedia: async item => { downloads.push(item); return Buffer.from('media-' + item.key.id); },
    sendMessage: async (...args) => sent.push(args),
    selfJids: ['254700000000@s.whatsapp.net'],
    ...options
  });
  return { saver, downloads, sent };
}

test('captures own and other image/video statuses without downloading media', () => {
  const { saver, downloads } = makeSaver();
  assert.equal(saver.capture(status('own', { fromMe: true })), true);
  assert.equal(saver.capture(status('photo')), true);
  assert.equal(saver.capture(status('clip', { type: 'video' })), true);
  assert.equal(saver.capture(status('text-only', { type: 'text' })), false);
  assert.equal(downloads.length, 0);
  assert.equal(saver.list().length, 3);
});

test('saves selected status only to the supplied self-chat and preserves media type and caption', async () => {
  const { saver, sent, downloads } = makeSaver();
  const timestamp = Date.now();
  saver.capture(status('photo', { caption: 'Original caption', timestamp }));
  saver.capture(status('clip', { type: 'video', timestamp }));
  const result = await saver.save('1', '254700000000@s.whatsapp.net');
  assert.deepEqual(result, { saved: 1, failed: 0, skipped: 0, total: 1 });
  assert.equal(downloads.length, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '254700000000@s.whatsapp.net');
  assert.deepEqual(sent[0][1], {
    image: Buffer.from('media-photo'),
    mimetype: 'image/jpeg',
    caption: 'Original caption'
  });
});

test('never allows a status owner, status broadcast or group as delivery destination', async () => {
  const { saver } = makeSaver();
  saver.capture(status('photo'));
  await assert.rejects(saver.save('1', '254700000001@s.whatsapp.net'), /self-chat/);
  await assert.rejects(saver.save('1', 'status@broadcast'), /self-chat/);
  await assert.rejects(saver.save('1', '120363000000000000@g.us'), /self-chat/);
});

test('does not redownload duplicate saves and reports expired media failures', async () => {
  const { saver, downloads, sent } = makeSaver();
  saver.capture(status('photo'));
  assert.equal((await saver.save('1', '254700000000@s.whatsapp.net')).saved, 1);
  assert.equal((await saver.save('1', '254700000000@s.whatsapp.net')).skipped, 1);
  assert.equal(downloads.length, 1);
  assert.equal(sent.length, 1);
});

test('expires old entries and enforces a bounded cache', async () => {
  let now = 1_800_000_000_000;
  const { saver } = makeSaver({ now: () => now, ttlMs: 1000, maxStatuses: 2 });
  saver.capture(status('one', { timestamp: now }));
  saver.capture(status('two', { timestamp: now }));
  saver.capture(status('three', { timestamp: now }));
  assert.equal(saver.list().length, 2);
  now += 1001;
  assert.equal(saver.list().length, 0);
});

test('rejects empty and oversized media buffers without sending them', async () => {
  const { saver, sent } = makeSaver({ downloadMedia: async () => Buffer.alloc(0) });
  saver.capture(status('empty'));
  assert.equal((await saver.save('1', '254700000000@s.whatsapp.net')).failed, 1);
  assert.equal(sent.length, 0);
});

test('concurrent save requests do not download or deliver the same status twice', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const { saver, sent, downloads } = makeSaver({
    downloadMedia: async item => {
      downloads.push(item);
      await pending;
      return Buffer.from('media-' + item.key.id);
    }
  });
  saver.capture(status('concurrent'));
  const first = saver.save('1', '254700000000@s.whatsapp.net');
  await new Promise(resolve => setImmediate(resolve));
  const second = await saver.save('1', '254700000000@s.whatsapp.net');
  assert.equal(second.skipped, 1);
  release();
  assert.equal((await first).saved, 1);
  assert.equal(downloads.length, 1);
  assert.equal(sent.length, 1);
});

test('rejects advertised oversized media before downloading it', async () => {
  const { saver, downloads, sent } = makeSaver({
    maxMediaBytes: 4,
    downloadMedia: async item => {
      downloads.push(item);
      return Buffer.alloc(5);
    }
  });
  saver.capture(status('advertised-large', { fileLength: 5 }));
  assert.equal((await saver.save('1', '254700000000@s.whatsapp.net')).failed, 1);
  assert.equal(downloads.length, 0);
  assert.equal(sent.length, 0);
});

test('rejects media larger than the configured safety limit', async () => {
  const { saver, sent } = makeSaver({
    maxMediaBytes: 4,
    downloadMedia: async () => Buffer.alloc(5)
  });
  saver.capture(status('oversized'));
  assert.equal((await saver.save('1', '254700000000@s.whatsapp.net')).failed, 1);
  assert.equal(sent.length, 0);
});


test('status saver can bind its self-chat identity after the socket connects', async () => {
  const { saver } = makeSaver({ selfJids: [] });
  assert.equal(saver.isSelfChat('254700000000@s.whatsapp.net'), false);
  saver.setSelfJids(['254700000000:12@s.whatsapp.net']);
  assert.equal(saver.isSelfChat('254700000000@s.whatsapp.net'), true);
});


test('consumes streamed media incrementally and saves within the configured limit', async () => {
  const { saver, sent } = makeSaver({
    maxMediaBytes: 8,
    downloadMedia: async () => (async function* () {
      yield Buffer.from('1234');
      yield new Uint8Array([53, 54, 55, 56]);
    })()
  });
  saver.capture(status('streamed'));
  const result = await saver.save('1', '254700000000@s.whatsapp.net');
  assert.equal(result.saved, 1);
  assert.deepEqual(sent[0][1].image, Buffer.from('12345678'));
});

test('aborts streamed media as soon as cumulative bytes exceed the limit', async () => {
  let streamFinished = false;
  const { saver, sent } = makeSaver({
    maxMediaBytes: 4,
    downloadMedia: async () => (async function* () {
      yield Buffer.from('1234');
      yield Buffer.from('5');
      streamFinished = true;
    })()
  });
  saver.capture(status('streamed-large'));
  const result = await saver.save('1', '254700000000@s.whatsapp.net');
  assert.equal(result.failed, 1);
  assert.equal(streamFinished, false, 'stream consumption must stop at the first over-limit chunk');
  assert.equal(sent.length, 0);
});

test('rejects invalid configured status media limits', () => {
  assert.throws(() => makeSaver({ maxMediaBytes: 0 }), /Invalid status media safety limit/);
  assert.throws(() => makeSaver({ maxMediaBytes: 64 * 1024 * 1024 + 1 }), /Invalid status media safety limit/);
});

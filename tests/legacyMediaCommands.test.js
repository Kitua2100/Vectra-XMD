import test from 'node:test';
import assert from 'node:assert/strict';
import { Jimp, JimpMime } from 'jimp';
import config from '../config.cjs';
import removeBackground from '../plugins/romovebg.js';
import helpers from '../lib/myfunc.cjs';

test('Jimp-backed resize helper returns a correctly sized JPEG', async () => {
  const source = await new Jimp({ width: 20, height: 10, color: 0xff0000ff }).getBuffer(JimpMime.png);
  const output = await helpers.reSize(source, 8, 6);
  const decoded = await Jimp.read(output);
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 6);
  assert.equal(decoded.mime, JimpMime.jpeg);
});

test('profile picture helper fits the original image inside WhatsApp bounds', async () => {
  const source = await new Jimp({ width: 900, height: 450, color: 0x00ff00ff }).getBuffer(JimpMime.png);
  const output = await helpers.generateProfilePicture(source);
  const decoded = await Jimp.read(output.img);
  assert.ok(decoded.width <= 720);
  assert.ok(decoded.height <= 720);
  assert.equal(output.img, output.preview);
});

test('background removal fails closed when its service key is not configured', async () => {
  const previous = config.REMOVE_BG_API_KEY;
  config.REMOVE_BG_API_KEY = '';
  const replies = [];
  const message = {
    body: '.removebg',
    quoted: { mtype: 'imageMessage', download: async () => Buffer.from('image') },
    reply: async value => replies.push(value)
  };
  try {
    await removeBackground(message, { sendMessage: async () => assert.fail('must not call the API') });
    assert.match(replies[0], /REMOVE_BG_API_KEY/);
  } finally {
    config.REMOVE_BG_API_KEY = previous;
  }
});

test('background removal sends returned PNG bytes using the configured key', async () => {
  const previousKey = config.REMOVE_BG_API_KEY;
  const previousFetch = globalThis.fetch;
  config.REMOVE_BG_API_KEY = 'test-key';
  let request;
  const output = Buffer.from([137, 80, 78, 71]);
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, arrayBuffer: async () => output };
  };
  const sent = [];
  const message = {
    body: '.removebg',
    from: 'chat@s.whatsapp.net',
    pushName: 'Tester',
    quoted: { mtype: 'imageMessage', download: async () => Buffer.from('image') },
    reply: async value => { throw new Error(value); }
  };
  try {
    await removeBackground(message, { sendMessage: async (...args) => sent.push(args) });
    assert.equal(request.url, 'https://api.remove.bg/v1.0/removebg');
    assert.equal(request.options.headers['X-Api-Key'], 'test-key');
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0][1].image, output);
    assert.equal(sent[0][1].mimetype, 'image/png');
  } finally {
    config.REMOVE_BG_API_KEY = previousKey;
    globalThis.fetch = previousFetch;
  }
});

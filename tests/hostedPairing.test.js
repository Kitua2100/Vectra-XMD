import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMultiUserApp } from '../src/app/createMultiUserApp.js';

test('hosted pairing isolates status and starts the linked session command router', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'vectra-pair-'));
  const sockets = new Map();
  const authDir = path.join(dir, 'auth');
  const replies = [];
  const options = {
    privateDir: path.join(dir, 'private'),
    authDir,
    enableHostedPairing: true,
    maxSessions: 1,
    socketFactory: async id => {
      const socket = {
        ev: new EventEmitter(),
        end: async () => {},
        requestPairingCode: async number => {
          assert.equal(number, '254712345678');
          return 'ABCDEFGH';
        },
        sendMessage: async (jid, message) => replies.push([jid, message])
      };
      sockets.set(id, socket);
      return socket;
    }
  };
  let app = await createMultiUserApp(options);
  try {
    const { port } = await app.listen({ port: 0 });
    const origin = `http://127.0.0.1:${port}`;
    const post = headers => fetch(origin + '/pair/api/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ phoneNumber: '+254 712 345 678' })
    });
    assert.equal((await fetch(origin + '/pair/')).status, 200);
    assert.equal((await post({ origin: 'https://wrong.example' })).status, 403);
    assert.equal((await post({})).status, 403);
    const response = await post({ origin });
    assert.equal(response.status, 200);
    const { ticket, code } = await response.json();
    assert.equal(code, 'ABCDEFGH');
    assert.equal(response.headers.get('cache-control'), 'no-store');

    const status = bearer => fetch(origin + '/pair/api/status', {
      headers: { authorization: 'Bearer ' + bearer }
    }).then(result => result.json());
    assert.deepEqual(await status('0'.repeat(64)), { status: 'expired' });
    assert.deepEqual(await status(ticket), { status: 'waiting' });
    assert.equal((await post({ origin })).status, 503);
    assert.equal((await fetch(origin + '/sessions')).status, 401);

    const [[id, socket]] = sockets;
    socket.ev.emit('connection.update', { connection: 'open' });
    assert.deepEqual(await status(ticket), { status: 'online' });
    const jid = '254712345678@s.whatsapp.net';
    const ping = fromMe => ({
      type: 'notify',
      messages: [{ key: { remoteJid: jid, fromMe }, message: { conversation: '!ping' } }]
    });
    socket.ev.emit('messages.upsert', ping(false));
    socket.ev.emit('messages.upsert', ping(true));
    assert.deepEqual(replies, [[jid, { text: 'pong' }]]);

    await mkdir(path.join(authDir, id), { recursive: true });
    await writeFile(path.join(authDir, id, 'creds.json'), '{"registered":true}');
    await app.shutdown();
    app = await createMultiUserApp(options);
    assert.notEqual(sockets.get(id), socket);
    assert.equal(app.sessionManager.getStats().total, 1);
  } finally {
    await app.shutdown();
    await rm(dir, { recursive: true, force: true });
  }
});

test('hosted pairing supports QR mode without requesting a phone number', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'vectra-qr-pair-'));
  const sockets = [];
  const options = {
    privateDir: path.join(dir, 'private'),
    authDir: path.join(dir, 'auth'),
    enableHostedPairing: true,
    maxSessions: 1,
    socketFactory: async () => {
      const socket = { ev: new EventEmitter(), end: async () => {} };
      sockets.push(socket);
      setTimeout(() => socket.ev.emit('connection.update', { qr: 'vectra-test-qr-payload' }), 20);
      return socket;
    }
  };
  const app = await createMultiUserApp(options);
  try {
    const { port } = await app.listen({ port: 0 });
    const origin = `http://127.0.0.1:${port}`;
    const response = await fetch(origin + '/pair/api/start', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'qr' })
    });
    assert.equal(response.status, 200);
    const { ticket, mode } = await response.json();
    assert.equal(mode, 'qr');

    const qrResponse = await fetch(origin + '/pair/api/qr', {
      headers: { authorization: `Bearer ${ticket}` }
    });
    assert.equal(qrResponse.status, 200);
    assert.match(qrResponse.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(await qrResponse.text(), /svg/);

    sockets[0].ev.emit('connection.update', { connection: 'open' });
    const status = await fetch(origin + '/pair/api/status', {
      headers: { authorization: `Bearer ${ticket}` }
    });
    assert.deepEqual(await status.json(), { status: 'online' });
  } finally {
    await app.shutdown();
    await rm(dir, { recursive: true, force: true });
  }
});

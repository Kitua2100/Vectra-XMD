import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMultiUserApp } from '../src/app/createMultiUserApp.js';
import { HostedPairing } from '../src/app/HostedPairing.js';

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
    serverOwnerNumber: '254700000001',
    socketFactory: async id => {
      const socket = {
        ev: new EventEmitter(),
        user: { id: '254712345678:1@s.whatsapp.net' },
        end: async () => {},
        requestPairingCode: async number => {
          assert.equal(number, '254712345678');
          return 'ABCDEFGH';
        },
        sendMessage: async (jid, message) => replies.push([jid, message])
      };
      sockets.set(id, socket);
      // Model Baileys' initial QR challenge after connection listeners attach.
      setTimeout(() => socket.ev.emit('connection.update', { qr: 'test-qr' }), 0);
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
    const pageResponse = await fetch(origin + '/pair/');
    assert.equal(pageResponse.status, 200);
    const page = await pageResponse.text();
    assert.ok(page.includes('src="/pair/app.js"'));
    const scriptResponse = await fetch(origin + '/pair/app.js');
    assert.equal(scriptResponse.status, 200);
    assert.ok(scriptResponse.headers.get('content-type').includes('javascript'));
    assert.ok((await scriptResponse.text()).includes('/pair/api/start'));
    const styleResponse = await fetch(origin + '/pair/style.css');
    assert.equal(styleResponse.status, 200);
    assert.ok(styleResponse.headers.get('content-type').includes('text/css'));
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
    const selfJid = '254712345678@s.whatsapp.net';
    const otherJid = '254700000099@s.whatsapp.net';
    socket.ev.emit('messages.upsert', {
      type: 'notify',
      messages: [
        { key: { remoteJid: otherJid, fromMe: false }, message: { conversation: '.ping' } },
        { key: { remoteJid: otherJid, fromMe: true }, message: { conversation: '.ping' } },
        { key: { remoteJid: selfJid, fromMe: true }, message: { conversation: '.ping' } }
      ]
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(replies.slice(0, 2).map(([jid]) => jid).sort(), [
      '254700000001@s.whatsapp.net', selfJid
    ].sort());
    assert.match(replies.find(([jid]) => jid === selfJid)[1].text, /successfully linked/);
    assert.match(replies.find(([jid]) => jid === '254700000001@s.whatsapp.net')[1].text, /pairing successful/i);
    assert.deepEqual(replies[2], [selfJid, { text: 'Pong!' }]);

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

test('hosted restore continues when one registered account cannot reconnect', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'vectra-restore-'));
  const ids = ['hosted_first', 'hosted_second'];
  const calls = [];
  const warnings = [];
  const statuses = new Map(ids.map(id => [id, 'disconnected']));
  try {
    for (const id of ids) {
      await mkdir(path.join(dir, id), { recursive: true });
      await writeFile(path.join(dir, id, 'creds.json'), '{"registered":true}');
    }
    const access = {
      ownershipStore: {
        list: () => ids.map(sessionId => ({ sessionId, principalId: sessionId }))
      },
      connect: async (principalId, sessionId) => {
        calls.push(sessionId);
        if (sessionId === 'hosted_first') throw new Error('temporary connection failure');
        statuses.set(sessionId, 'connecting');
      },
      sessions: {
        getSession: id => statuses.has(id) ? { id } : null,
        updateStatus: (id, status) => statuses.set(id, status)
      }
    };
    const pairing = new HostedPairing({
      access,
      authDir: dir,
      logger: { warn: (...args) => warnings.push(args) }
    });
    const results = await pairing.restore();

    assert.deepEqual(calls, ids);
    assert.deepEqual(results, [
      { sessionId: 'hosted_first', status: 'error' },
      { sessionId: 'hosted_second', status: 'started' }
    ]);
    assert.equal(statuses.get('hosted_first'), 'error');
    assert.equal(statuses.get('hosted_second'), 'connecting');
    assert.equal(warnings.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('hosted pairing supports QR mode without requesting a phone number', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'vectra-qr-pair-'));
  const sockets = [];
  const replies = [];
  const options = {
    privateDir: path.join(dir, 'private'),
    authDir: path.join(dir, 'auth'),
    enableHostedPairing: true,
    maxSessions: 1,
    socketFactory: async () => {
      const socket = {
        ev: new EventEmitter(),
        user: { id: '254712345678:2@s.whatsapp.net' },
        end: async () => {},
        sendMessage: async (jid, message) => replies.push([jid, message])
      };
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
    assert.equal((await fetch(origin + '/pair/api/qr')).status, 401);
    const { ticket, mode } = await response.json();
    assert.equal(mode, 'qr');
    const page = await fetch(origin + '/pair/');
    assert.match(page.headers.get('content-security-policy') || '', /img-src 'self' blob:/);

    const qrResponse = await fetch(origin + '/pair/api/qr', {
      headers: { authorization: `Bearer ${ticket}` }
    });
    assert.equal(qrResponse.status, 200);
    assert.match(qrResponse.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(await qrResponse.text(), /svg/);

    sockets[0].ev.emit('connection.update', { connection: 'open' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(replies.length, 1);
    assert.equal(replies[0][0], '254712345678@s.whatsapp.net');
    const status = await fetch(origin + '/pair/api/status', {
      headers: { authorization: `Bearer ${ticket}` }
    });
    assert.deepEqual(await status.json(), { status: 'online' });
  } finally {
    await app.shutdown();
    await rm(dir, { recursive: true, force: true });
  }
});

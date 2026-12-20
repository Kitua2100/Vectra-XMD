import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import LoginRateLimiter from '../src/core/LoginRateLimiter.js';

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'vectra-login-limit-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'private', 'login-attempts.json');
  return { filePath, limiter: new LoginRateLimiter({ filePath, ...options }) };
}

test('persists login attempts across limiter restarts', async t => {
  const { filePath, limiter } = await fixture(t);
  for (let i = 0; i < 5; i += 1) assert.equal(await limiter.consume('198.51.100.20'), true);
  assert.equal(await limiter.consume('198.51.100.20'), false);

  const restarted = new LoginRateLimiter({ filePath });
  assert.equal(await restarted.consume('198.51.100.20'), false);
  assert.equal(await restarted.consume('198.51.100.21'), true);
});

test('stores only a digest of the client address and applies restrictive file modes', async t => {
  const { filePath, limiter } = await fixture(t);
  await limiter.consume('198.51.100.22');
  const raw = await fs.readFile(filePath, 'utf8');
  assert.equal(raw.includes('198.51.100.22'), false);
  assert.match(raw, /[a-f0-9]{64}/);
  if (process.platform !== 'win32') {
    const directoryMode = (await fs.stat(path.dirname(filePath))).mode & 0o777;
    const fileMode = (await fs.stat(filePath)).mode & 0o777;
    assert.equal(directoryMode, 0o700);
    assert.equal(fileMode, 0o600);
  }
});

test('expires attempts after the configured window', async t => {
  let clock = 10_000;
  const { filePath, limiter } = await fixture(t, {
    now: () => clock,
    maxAttempts: 2,
    windowMs: 1000
  });
  assert.equal(await limiter.consume('198.51.100.23'), true);
  assert.equal(await limiter.consume('198.51.100.23'), true);
  assert.equal(await limiter.consume('198.51.100.23'), false);
  clock += 1001;
  const restarted = new LoginRateLimiter({
    filePath,
    now: () => clock,
    maxAttempts: 2,
    windowMs: 1000
  });
  assert.equal(await restarted.consume('198.51.100.23'), true);
});

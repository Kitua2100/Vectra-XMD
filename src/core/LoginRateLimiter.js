import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

const VERSION = 1;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 1024;

/**
 * Single-process persistent login throttling. Client addresses are hashed
 * before storage; only timestamps and opaque digests are written to disk.
 */
export class LoginRateLimiter {
  constructor({
    filePath,
    now = () => Date.now(),
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    windowMs = DEFAULT_WINDOW_MS,
    maxEntries = DEFAULT_MAX_ENTRIES
  } = {}) {
    if (typeof filePath !== 'string' || !filePath) throw new Error('Login rate-limit file path is required');
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 ||
        !Number.isSafeInteger(windowMs) || windowMs < 1 ||
        !Number.isSafeInteger(maxEntries) || maxEntries < 1) {
      throw new Error('Invalid login rate-limit configuration');
    }
    this.filePath = path.resolve(filePath);
    this.now = now;
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.maxEntries = maxEntries;
    this.attempts = new Map();
    this.loaded = false;
    this.queue = Promise.resolve();
  }

  async load() {
    if ( (this.loaded) ) return;
    let data;
    try {
      data = JSON.parse(await fs.readFile(this.filePath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Unable to read login rate-limit registry');
      data = { version: VERSION, attempts: {} };
    }
    if (data?.version !== VERSION || !data.attempts ||
        typeof data.attempts !== 'object' || Array.isArray(data.attempts)) {
      throw new Error('Invalid login rate-limit registry');
    }
    const restored = new Map();
    const cutoff = this.now() - this.windowMs;
    for (const [digest, timestamps] of Object.entries(data.attempts)) {
      if (!/^[a-f0-9]{64}$/.test(digest) || !Array.isArray(timestamps) ||
          timestamps.some(value => !Number.isSafeInteger(value) || value < 0)) {
        throw new Error('Invalid login rate-limit registry');
      }
      const recent = timestamps.filter(value => value > cutoff && value <= this.now());
      if (recent.length) restored.set(digest, recent.slice(-this.maxAttempts));
    }
    this.attempts = restored;
    this.loaded = true;
  }

  consume(address) {
    if (typeof address !== 'string' || !address || address.length > 128) {
      throw new Error('Invalid login client address');
    }
    const task = this.queue.catch(() => {}).then(async () => {
      await this.load();
      const digest = createHash('sha256').update(address).digest('hex');
      const now = this.now();
      const cutoff = now - this.windowMs;
      const recent = (this.attempts.get(digest) || []).filter(value => value > cutoff && value <= now);
      if (recent.length >= this.maxAttempts) {
        this.attempts.set(digest, recent);
        await this.persist();
        return false;
      }
      recent.push(now);
      this.attempts.delete(digest);
      this.attempts.set(digest, recent);
      while (this.attempts.size > this.maxEntries) {
        this.attempts.delete(this.attempts.keys().next().value);
      }
      await this.persist();
      return true;
    });
    this.queue = task;
    return task;
  }

  async persist() {
    const directory = path.dirname(this.filePath);
    const temporary = path.join(directory, '.login-attempts-' + process.pid + '-' + randomBytes(8).toString('hex') + '.tmp');
    const data = JSON.stringify({
      version: VERSION,
      attempts: Object.fromEntries(this.attempts)
    }) + '\n';
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.chmod(directory, 0o700);
    try {
      await fs.writeFile(temporary, data, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, this.filePath);
      await fs.chmod(this.filePath, 0o600);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }
}

export default LoginRateLimiter;

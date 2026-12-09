import { randomBytes } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';

const prefix = 'hosted_';
const codeLifetime = 2 * 60_000;
const attemptWindow = 60_000;
const maxAttempts = 6;

function unavailable(message, status = 503) {
  return Object.assign(new Error(message), { status });
}

export class HostedPairing {
  constructor({ access, authDir, now = Date.now, logger = console }) {
    this.access = access;
    this.authDir = authDir;
    this.now = now;
    this.logger = logger;
    this.requests = new Map();
    this.attempts = [];
  }

  async restore() {
    const results = [];
    for (const { sessionId, principalId } of this.access.ownershipStore.list()) {
      if (!sessionId.startsWith(prefix) || sessionId !== principalId) continue;
      try {
        const directory = path.join(this.authDir, sessionId);
        const creds = await readFile(path.join(directory, 'creds.json'), 'utf8')
          .catch(error => { if (error.code !== 'ENOENT') throw error; return '{}'; });
        if (JSON.parse(creds).registered === true) {
          await this.access.connect(sessionId, sessionId);
          results.push({ sessionId, status: 'started' });
        } else {
          await this.release(sessionId);
          results.push({ sessionId, status: 'released' });
        }
      } catch (error) {
        // One stale or temporarily unreachable WhatsApp account must not prevent
        // the management API and other hosted accounts from starting.
        try {
          if (this.access.sessions.getSession(sessionId)) {
            this.access.sessions.updateStatus(sessionId, 'error');
          }
        } catch { /* the session may already have been released */ }
        this.logger.warn?.('Hosted session restore failed', {
          sessionId,
          message: typeof error?.message === 'string' ? error.message.slice(0, 160) : 'unknown error'
        });
        results.push({ sessionId, status: 'error' });
      }
    }
    return results;
  }

  async start(phone) {
    let number;
    try {
      number = this.access.pairing.normalizePhoneNumber(phone);
    } catch {
      throw unavailable('Enter a valid WhatsApp number with its country code.', 400);
    }
    const now = this.now();
    this.attempts = this.attempts.filter(time => time > now - attemptWindow);
    if (this.attempts.length >= maxAttempts) {
      throw unavailable('Too many pairing requests. Try again in a minute.', 429);
    }
    this.attempts.push(now);
    if (this.access.sessions.getStats().total >= this.access.sessions.maxSessions) {
      throw unavailable('All bot slots are in use. Try again later.');
    }

    const id = prefix + randomBytes(16).toString('hex');
    const ticket = randomBytes(32).toString('hex');
    this.access.sessions.createSession(id);
    let assigned = false;
    try {
      await this.access.provisionOwner(id, id);
      assigned = true;
      await this.access.connect(id, id);
      const { code } = await this.access.requestPairingCode(id, id, number);
      const timer = setTimeout(() => {
        this.expire(ticket).catch(() => console.error('Hosted pairing cleanup failed'));
      }, codeLifetime);
      timer.unref();
      this.requests.set(ticket, { id, timer, expiresAt: this.now() + codeLifetime });
      return { ticket, code, expiresIn: codeLifetime };
    } catch {
      if (assigned) await this.release(id);
      else this.access.sessions.removeSession(id);
      throw unavailable('Could not get a pairing code. Try again shortly.');
    }
  }

  status(ticket) {
    const request = this.requests.get(ticket);
    if (!request || request.expiresAt <= this.now()) return 'expired';
    return this.access.getStatus(request.id, request.id) === 'connected' ? 'online' : 'waiting';
  }

  async expire(ticket) {
    const request = this.requests.get(ticket);
    if (!request) return;
    this.requests.delete(ticket);
    clearTimeout(request.timer);
    const status = this.access.getStatus(request.id, request.id);
    if (status === 'connected') return;
    const directory = path.join(this.authDir, request.id);
    const creds = await readFile(path.join(directory, 'creds.json'), 'utf8')
      .catch(error => { if (error.code !== 'ENOENT') throw error; return '{}'; });
    // WhatsApp can restart the socket immediately after registering the device.
    if (JSON.parse(creds).registered !== true && this.access.getStatus(request.id, request.id) !== 'connected') {
      await this.release(request.id);
    }
  }

  async release(id) {
    await this.access.disconnect(id, id);
    await rm(path.join(this.authDir, id), { recursive: true, force: true });
    await this.access.ownershipStore.revoke(id, id);
    this.access.sessions.removeSession(id);
    this.access.pairing.clearSession(id);
  }

  stop() {
    for (const { timer } of this.requests.values()) clearTimeout(timer);
    this.requests.clear();
  }
}

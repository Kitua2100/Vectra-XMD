import { randomBytes } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import PairingNotificationService from '../whatsapp/PairingNotificationService.js';

const prefix = 'hosted_';
const codeLifetime = 2 * 60_000;
const attemptWindow = 60_000;
const maxAttempts = 6;

function unavailable(message, status = 503) {
  return Object.assign(new Error(message), { status });
}

export class HostedPairing {
  constructor({ access, authDir, now = Date.now, logger = console, qrWaitMs = 15_000, serverOwnerNumber = '' }) {
    this.access = access;
    this.authDir = authDir;
    this.now = now;
    this.logger = logger;
    this.qrWaitMs = qrWaitMs;
    this.notifications = new PairingNotificationService({ serverOwnerNumber, logger });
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

  async start(mode = 'code', phone) {
    if (!['code', 'qr'].includes(mode)) {
      throw unavailable('Choose QR code or phone-number pairing.', 400);
    }
    let number;
    if (mode === 'code') {
      try {
        number = this.access.pairing.normalizePhoneNumber(phone);
      } catch {
        throw unavailable('Enter a valid WhatsApp number with its country code.', 400);
      }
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
    let detachNotification = null;
    try {
      await this.access.provisionOwner(id, id);
      assigned = true;
      await this.access.connect(id, id);
      const socket = this.access.connections.getSocket(id);
      detachNotification = this.notifications.attach({ socket, sessionId: id, accountNumber: number ?? '' });
      let result = {};
      if (mode === 'code') {
        const pairing = await this.access.requestPairingCode(id, id, number);
        result.code = pairing.code;
      } else {
        const deadline = this.now() + this.qrWaitMs;
        let qr = this.access.getQR(id, id);
        while (!qr && this.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 100));
          qr = this.access.getQR(id, id);
        }
        if (!qr) throw unavailable('WhatsApp did not provide a QR code in time. Try again.', 503);
      }
      const timer = setTimeout(() => {
        this.expire(ticket).catch(() => this.logger.error?.('Hosted pairing cleanup failed'));
      }, codeLifetime);
      timer.unref();
      this.requests.set(ticket, { id, timer, expiresAt: this.now() + codeLifetime, mode, detachNotification });
      return { ticket, mode, ...result, expiresIn: codeLifetime };
    } catch (error) {
      if (typeof detachNotification === 'function') detachNotification();
      if (assigned) await this.release(id);
      else this.access.sessions.removeSession(id);
      if (error.status) throw error;
      throw unavailable('Could not start pairing. Try again shortly.');
    }
  }

  qr(ticket) {
    const request = this.requests.get(ticket);
    if (!request || request.expiresAt <= this.now() || request.mode !== 'qr') return null;
    return this.access.getQR(request.id, request.id);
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
    request.detachNotification?.();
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
    for (const { timer, detachNotification } of this.requests.values()) {
      clearTimeout(timer);
      detachNotification?.();
    }
    this.requests.clear();
  }
}

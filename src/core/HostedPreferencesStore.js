import fs from 'node:fs/promises';
import path from 'node:path';

const IDENTIFIER = /^[a-zA-Z0-9_-]{1,64}$/;

function validPrefix(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 4 &&
    ![...value].some(character => character.trim() === '');
}

function validOwnerNumber(value) {
  return typeof value === 'string' && /^[1-9]\\d{7,14}$/.test(value);
}

/** Private, atomic per-hosted-session preferences. */
export class HostedPreferencesStore {
  constructor({ filePath = path.resolve('private/hosted-preferences.json') } = {}) {
    this.filePath = path.resolve(filePath);
    this.preferences = new Map();
    this.loaded = false;
    this.queue = Promise.resolve();
  }

  async load() {
    if (this.loaded) throw new Error('Hosted preferences already loaded');
    const directory = path.dirname(this.filePath);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.chmod(directory, 0o700);
    let raw;
    try {
      raw = await fs.readFile(this.filePath, 'utf8');
      await fs.chmod(this.filePath, 0o600);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      raw = '{"version":1,"preferences":{}}';
    }
    const data = JSON.parse(raw);
    if (!data || data.version !== 1 || !data.preferences ||
        typeof data.preferences !== 'object' || Array.isArray(data.preferences)) {
      throw new Error('Invalid hosted preferences store');
    }
    const next = new Map();
    for (const [sessionId, value] of Object.entries(data.preferences)) {
      this.validateId(sessionId);
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
          Object.keys(value).some(key => !['AUTO_STATUS_SEEN', 'AUTO_READ', 'ALWAYS_ONLINE', 'AUTO_TYPING', 'AUTO_RECORDING', 'AUTO_REACT', 'REJECT_CALL', 'PREFIX', 'MODE', 'OWNER_NUMBER'].includes(key)) ||
          (value.AUTO_STATUS_SEEN !== undefined && typeof value.AUTO_STATUS_SEEN !== 'boolean') ||
          (value.AUTO_READ !== undefined && typeof value.AUTO_READ !== 'boolean') ||
          ['ALWAYS_ONLINE', 'AUTO_TYPING', 'AUTO_RECORDING', 'AUTO_REACT', 'REJECT_CALL'].some(key => value[key] !== undefined && typeof value[key] !== 'boolean') ||
          (value.PREFIX !== undefined && !validPrefix(value.PREFIX)) ||
          (value.MODE !== undefined && !['private', 'public'].includes(value.MODE)) ||
          (value.OWNER_NUMBER !== undefined && !validOwnerNumber(value.OWNER_NUMBER))) {
        throw new Error('Invalid hosted session preferences');
      }
      next.set(sessionId, { ...value });
    }
    this.preferences = next;
    this.loaded = true;
    return this;
  }

  validateId(sessionId) {
    if (typeof sessionId !== 'string' || !IDENTIFIER.test(sessionId)) {
      throw new Error('Invalid hosted session identifier');
    }
  }

  ensureLoaded() {
    if (!this.loaded) throw new Error('Hosted preferences store not initialized');
  }

  get(sessionId) {
    this.ensureLoaded();
    this.validateId(sessionId);
    const saved = this.preferences.get(sessionId) ?? {};
    return {
      AUTO_STATUS_SEEN: saved.AUTO_STATUS_SEEN ?? true,
      AUTO_READ: saved.AUTO_READ ?? false,
      ALWAYS_ONLINE: saved.ALWAYS_ONLINE ?? false,
      AUTO_TYPING: saved.AUTO_TYPING ?? false,
      AUTO_RECORDING: saved.AUTO_RECORDING ?? false,
      AUTO_REACT: saved.AUTO_REACT ?? false,
      REJECT_CALL: saved.REJECT_CALL ?? false,
      MODE: saved.MODE ?? 'private',
      OWNER_NUMBER: saved.OWNER_NUMBER ?? '',
      ...(saved.PREFIX === undefined ? {} : { PREFIX: saved.PREFIX })
    };
  }

  set(sessionId, key, value) {
    this.ensureLoaded();
    this.validateId(sessionId);
    const valid = ['AUTO_STATUS_SEEN', 'AUTO_READ', 'ALWAYS_ONLINE', 'AUTO_TYPING', 'AUTO_RECORDING', 'AUTO_REACT', 'REJECT_CALL'].includes(key)
      ? typeof value === 'boolean'
      : key === 'PREFIX' ? validPrefix(value)
      : key === 'MODE' && ['private', 'public'].includes(value)
      || key === 'OWNER_NUMBER' && validOwnerNumber(value);
    if (!valid) throw new Error('Unsupported hosted preference');

    const operation = this.queue.catch(() => {}).then(async () => {
      const next = new Map(this.preferences);
      next.set(sessionId, { ...(next.get(sessionId) ?? {}), [key]: value });
      await this.persist(next);
      this.preferences = next;
    });
    this.queue = operation;
    return operation;
  }

  async persist(next) {
    const directory = path.dirname(this.filePath);
    const temporary = path.join(directory, '.hosted-preferences-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.tmp');
    const content = JSON.stringify({ version: 1, preferences: Object.fromEntries(next) }, null, 2) + '\n';
    try {
      await fs.writeFile(temporary, content, { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, this.filePath);
      await fs.chmod(this.filePath, 0o600);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }
}

export default HostedPreferencesStore;

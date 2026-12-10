import fs from 'node:fs/promises';
import path from 'node:path';

const SESSION_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const GROUP_JID = /^[0-9]{5,40}(?:-[0-9]{5,30})?@g\.us$/;
const USER_JID = /^[0-9]{5,30}@(s\.whatsapp\.net|lid)$/;
const MODES = ['off', 'kick', 'warn'];
const MAX_GROUPS_PER_SESSION = 500;
const MAX_WARNED_USERS_PER_GROUP = 500;

/** Durable, isolated anti-link policies and strike counts for each WhatsApp session. */
export class GroupProtectionStore {
  constructor({ filePath = path.resolve('private/group-protection.json') } = {}) {
    this.filePath = path.resolve(filePath);
    this.sessions = new Map();
    this.loaded = false;
    this.queue = Promise.resolve();
  }

  async load() {
    if (this.loaded) throw new Error('Group protection store already loaded');
    const directory = path.dirname(this.filePath);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.chmod(directory, 0o700);
    let raw;
    try {
      raw = await fs.readFile(this.filePath, 'utf8');
      await fs.chmod(this.filePath, 0o600);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      raw = '{"version":1,"sessions":{}}';
    }
    const data = JSON.parse(raw);
    if (!data || data.version !== 1 || !data.sessions ||
        typeof data.sessions !== 'object' || Array.isArray(data.sessions)) {
      throw new Error('Invalid group protection store');
    }
    const next = new Map();
    for (const [sessionId, groups] of Object.entries(data.sessions)) {
      this.validateSession(sessionId);
      if (!groups || typeof groups !== 'object' || Array.isArray(groups) ||
          Object.keys(groups).length > MAX_GROUPS_PER_SESSION) {
        throw new Error('Invalid group protection session data');
      }
      const cleanGroups = new Map();
      for (const [groupJid, policy] of Object.entries(groups)) {
        this.validateGroup(groupJid);
        if (!policy || typeof policy !== 'object' || Array.isArray(policy) ||
            !MODES.includes(policy.mode) || !policy.warnings ||
            typeof policy.warnings !== 'object' || Array.isArray(policy.warnings) ||
            Object.keys(policy.warnings).length > MAX_WARNED_USERS_PER_GROUP) {
          throw new Error('Invalid group protection policy');
        }
        const warnings = new Map();
        for (const [jid, count] of Object.entries(policy.warnings)) {
          this.validateUser(jid);
          if (!Number.isInteger(count) || count < 1 || count > 2) {
            throw new Error('Invalid group protection warning count');
          }
          warnings.set(jid, count);
        }
        cleanGroups.set(groupJid, { mode: policy.mode, warnings });
      }
      next.set(sessionId, cleanGroups);
    }
    this.sessions = next;
    this.loaded = true;
    return this;
  }

  validateSession(id) {
    if (typeof id !== 'string' || !SESSION_ID.test(id)) throw new Error('Invalid session identifier');
  }
  validateGroup(jid) {
    if (typeof jid !== 'string' || !GROUP_JID.test(jid)) throw new Error('Invalid WhatsApp group identifier');
  }
  validateUser(jid) {
    if (typeof jid !== 'string' || !USER_JID.test(jid)) throw new Error('Invalid WhatsApp user identifier');
  }
  ensureLoaded() {
    if (!this.loaded) throw new Error('Group protection store not initialized');
  }

  get(sessionId, groupJid) {
    this.ensureLoaded();
    this.validateSession(sessionId);
    this.validateGroup(groupJid);
    const policy = this.sessions.get(sessionId)?.get(groupJid);
    return {
      mode: policy?.mode ?? 'off',
      warnings: Object.fromEntries(policy?.warnings ?? [])
    };
  }

  setMode(sessionId, groupJid, mode) {
    this.ensureLoaded();
    this.validateSession(sessionId);
    this.validateGroup(groupJid);
    if (!MODES.includes(mode)) throw new Error('Invalid anti-link mode');
    return this.mutate(sessionId, groupJid, policy => ({
      mode,
      warnings: mode === 'off' ? new Map() : policy.warnings
    }));
  }

  addWarning(sessionId, groupJid, userJid) {
    this.ensureLoaded();
    this.validateSession(sessionId);
    this.validateGroup(groupJid);
    this.validateUser(userJid);
    let count = 0;
    const operation = this.mutate(sessionId, groupJid, policy => {
      const warnings = new Map(policy.warnings);
      count = (warnings.get(userJid) ?? 0) + 1;
      if (count >= 3) warnings.delete(userJid);
      else warnings.set(userJid, count);
      return { mode: policy.mode, warnings };
    }).then(() => count);
    return operation;
  }

  clearWarnings(sessionId, groupJid, userJid) {
    this.ensureLoaded();
    this.validateSession(sessionId);
    this.validateGroup(groupJid);
    this.validateUser(userJid);
    return this.mutate(sessionId, groupJid, policy => {
      const warnings = new Map(policy.warnings);
      warnings.delete(userJid);
      return { mode: policy.mode, warnings };
    });
  }

  mutate(sessionId, groupJid, update) {
    const operation = this.queue.catch(() => {}).then(async () => {
      const next = new Map(this.sessions);
      const groups = new Map(next.get(sessionId) ?? []);
      const current = groups.get(groupJid) ?? { mode: 'off', warnings: new Map() };
      const updated = update(current);
      if (!groups.has(groupJid) && groups.size >= MAX_GROUPS_PER_SESSION) {
        throw new Error('Group protection limit reached for this session');
      }
      if (updated.warnings.size > MAX_WARNED_USERS_PER_GROUP) {
        throw new Error('Group warning limit reached');
      }
      groups.set(groupJid, updated);
      next.set(sessionId, groups);
      await this.persist(next);
      this.sessions = next;
    });
    this.queue = operation;
    return operation;
  }

  async persist(next) {
    const directory = path.dirname(this.filePath);
    const temporary = path.join(directory, '.group-protection-' + process.pid + '-' +
      Date.now() + '-' + Math.random().toString(16).slice(2) + '.tmp');
    const sessions = {};
    for (const [id, groups] of next) {
      sessions[id] = {};
      for (const [jid, policy] of groups) {
        sessions[id][jid] = { mode: policy.mode, warnings: Object.fromEntries(policy.warnings) };
      }
    }
    try {
      await fs.writeFile(temporary, JSON.stringify({ version: 1, sessions }, null, 2) + '\n',
        { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, this.filePath);
      await fs.chmod(this.filePath, 0o600);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }
}

export default GroupProtectionStore;

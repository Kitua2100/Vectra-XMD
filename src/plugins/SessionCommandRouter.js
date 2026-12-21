/** Explicit allowlisted command dispatch. Never loads untrusted code from user input. */
export class SessionCommandRouter {
  constructor({ authorize, maxTextLength = 4096, prefix = '!' } = {}) {
    if (typeof authorize !== 'function') throw new Error('Authorization callback required');
    if (typeof prefix !== 'string' && typeof prefix !== 'function') throw new Error('Invalid command prefix');
    this.authorize = authorize;
    this.maxTextLength = maxTextLength;
    this.prefix = prefix;
    this.commands = new Map();
    this.ownerOnly = new Set();
    this.enabled = new Map();
  }
  register(name, handler, { ownerOnly = false } = {}) {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(name) || typeof handler !== 'function' || this.commands.has(name)) throw new Error('Invalid or duplicate command');
    this.commands.set(name, handler);
    if (ownerOnly) this.ownerOnly.add(name);
  }
  setEnabled(principal, sessionId, name, enabled) {
    this.authorize(principal, sessionId);
    if (!this.commands.has(name) || typeof enabled !== 'boolean') throw new Error('Invalid command configuration');
    const settings = this.enabled.get(sessionId) ?? new Map();
    settings.set(name, enabled); this.enabled.set(sessionId, settings);
  }
  list(principal, sessionId) {
    this.authorize(principal, sessionId);
    return [...this.commands.keys()].map(name => ({ name, enabled: this.enabled.get(sessionId)?.get(name) !== false }));
  }
  async dispatch({ principal, sessionId, text, reply, latencyMs, ...context }) {
    this.authorize(principal, sessionId);
    if (typeof text !== 'string' || text.length > this.maxTextLength || typeof reply !== 'function') return false;
    const prefix = typeof this.prefix === 'function' ? this.prefix() : this.prefix;
    if (typeof prefix !== 'string' || prefix.length < 1 || prefix.length > 4 || /\s/.test(prefix)) {
      throw new Error('Invalid command prefix');
    }
    const trimmed = text.trim();
    if (!trimmed.startsWith(prefix)) return false;
    const commandText = trimmed.slice(prefix.length);
    const match = /^([a-z][a-z0-9_-]{0,31})(?:\s+([\s\S]*))?$/i.exec(commandText);
    if (!match) return false;
    const name = match[1].toLowerCase();
    const handler = this.commands.get(name);
    if (!handler || this.enabled.get(sessionId)?.get(name) === false) return false;
    if (this.ownerOnly.has(name) && context.isOwner !== true) {
      await reply('This command is reserved for the WhatsApp account owner.');
      return true;
    }
    await handler({ sessionId, principal, args: match[2] ?? '', reply, latencyMs, ...context });
    return true;
  }
}
export default SessionCommandRouter;

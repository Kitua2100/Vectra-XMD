/** Explicit allowlisted command dispatch. Never loads untrusted code from user input. */
export class SessionCommandRouter {
  constructor({ authorize, maxTextLength = 4096, settingsStore = null } = {}) {
    if (typeof authorize !== 'function') throw new Error('Authorization callback required');
    if (settingsStore && typeof settingsStore.get !== 'function') throw new Error('Invalid settings store');
    this.authorize = authorize;
    this.maxTextLength = maxTextLength;
    this.settingsStore = settingsStore;
    this.commands = new Map();
    this.enabled = new Map();
  }
  register(name, handler) {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(name) || typeof handler !== 'function' || this.commands.has(name)) throw new Error('Invalid or duplicate command');
    this.commands.set(name, handler);
  }
  isEnabled(sessionId, name) {
    const persisted = this.settingsStore?.get(sessionId, name);
    if (persisted !== null && persisted !== undefined) return persisted;
    return this.enabled.get(sessionId)?.get(name) !== false;
  }
  setEnabled(principal, sessionId, name, enabled) {
    this.authorize(principal, sessionId);
    if (!this.commands.has(name) || typeof enabled !== 'boolean') throw new Error('Invalid command configuration');
    if (this.settingsStore) this.settingsStore.set(sessionId, name, enabled);
    const settings = this.enabled.get(sessionId) ?? new Map();
    settings.set(name, enabled);
    this.enabled.set(sessionId, settings);
  }
  list(principal, sessionId) {
    this.authorize(principal, sessionId);
    return [...this.commands.keys()].map(name => ({ name, enabled: this.isEnabled(sessionId, name) }));
  }
  async dispatch({ principal, sessionId, text, reply, ...context }) {
    this.authorize(principal, sessionId);
    if (typeof text !== 'string' || text.length > this.maxTextLength || typeof reply !== 'function') return false;
    const match = /^[.!\\/#]([a-z][a-z0-9_-]{0,31})(?:\\s+(.*))?$/is.exec(text.trim());
    if (!match) return false;
    const name = match[1].toLowerCase();
    const handler = this.commands.get(name);
    if (!handler || !this.isEnabled(sessionId, name)) return false;
    await handler({ sessionId, principal, args: match[2] ?? '', reply, ...context });
    return true;
  }
}
export default SessionCommandRouter;

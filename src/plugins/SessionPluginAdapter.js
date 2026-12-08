import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { runWithSessionConfig } = require('../../lib/SessionConfigContext.cjs');

/**
 * Runs trusted, server-loaded legacy plugins inside an isolated configuration
 * context. The caller is responsible for selecting an allowlisted plugin and
 * supplying the authenticated session ID and that session's config object.
 */
export class SessionPluginAdapter {
  constructor({ getSessionConfig } = {}) {
    if (typeof getSessionConfig !== 'function') {
      throw new Error('A session configuration provider is required');
    }
    this.getSessionConfig = getSessionConfig;
  }

  async execute(plugin, { sessionId, message, socket } = {}) {
    if (typeof plugin !== 'function') throw new TypeError('A trusted plugin function is required');
    if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(sessionId)) {
      throw new Error('Invalid session identifier');
    }
    if (!socket || typeof socket !== 'object') throw new TypeError('A WhatsApp socket is required');

    const config = this.getSessionConfig(sessionId);
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error('Session configuration is unavailable');
    }

    return runWithSessionConfig(config, () =>
      plugin(message, socket, { sessionId, config })
    );
  }
}

export default SessionPluginAdapter;

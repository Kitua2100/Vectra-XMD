import config from '../../config.cjs';
import Handler from '../../data/handler.js';
import GroupParticipants from '../../data/group-handler.js';
import Callupdate from '../../data/call-handler.js';

const attachedSockets = new WeakSet();

function bindAccountOwner(sessionConfig, socket) {
  // OWNER_NUMBER must be explicitly supplied for this session. Never infer it
  // from process-wide environment settings or silently share another user's value.
  sessionConfig.HOSTED_SESSION = true;
  sessionConfig.OWNER_NUMBER = String(sessionConfig.OWNER_NUMBER || '').replace(/[^0-9]/g, '');
  socket.public = sessionConfig.MODE === 'public';
}

/**
 * Reuses Vectra's existing command, group-event and call handlers.
 * Every callback runs inside this socket's isolated configuration context.
 */
export function attachLegacyPlugins(access, sessionId, socket, sessionOverrides = {}) {
  if (!socket?.ev?.on || attachedSockets.has(socket)) return false;
  const sessionConfig = config.createSessionConfig(sessionOverrides);
  sessionConfig.OWNER_NUMBER = typeof sessionOverrides.OWNER_NUMBER === 'string'
    ? sessionOverrides.OWNER_NUMBER.replace(/[^0-9]/g, '')
    : '';
  attachedSockets.add(socket);

  socket.ev.on('messages.upsert', async update => {
    if (update?.type !== 'notify' || !Array.isArray(update.messages)) return;
    for (const message of update.messages) {
      try {
        await config.runWithSessionConfig(sessionConfig, async () => {
          access.authorize(sessionId, sessionId);
          bindAccountOwner(sessionConfig, socket);
          await Handler({ type: 'notify', messages: [message] }, socket, console);
        });
      } catch (error) {
        console.error('Vectra message handler failed:', error?.message || 'unknown error');
      }
    }
  });

  socket.ev.on('group-participants.update', async update => {
    try {
      await config.runWithSessionConfig(sessionConfig, async () => {
        access.authorize(sessionId, sessionId);
        bindAccountOwner(sessionConfig, socket);
        await GroupParticipants(socket, update);
      });
    } catch (error) {
      console.error('Vectra group handler failed:', error?.message || 'unknown error');
    }
  });

  socket.ev.on('call', async updates => {
    try {
      await config.runWithSessionConfig(sessionConfig, async () => {
        access.authorize(sessionId, sessionId);
        bindAccountOwner(sessionConfig, socket);
        await Callupdate(updates, socket);
      });
    } catch (error) {
      console.error('Vectra call handler failed:', error?.message || 'unknown error');
    }
  });

  return true;
}

export default attachLegacyPlugins;

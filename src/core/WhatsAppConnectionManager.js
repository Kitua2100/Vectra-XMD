import { DisconnectReason } from "@whiskeysockets/baileys";

export class WhatsAppConnectionManager {
  constructor({ sessionManager, socketFactory, logger = console }) {
    if (!sessionManager || typeof socketFactory !== "function") {
      throw new Error("Session manager and socket factory are required");
    }
    this.sessionManager = sessionManager;
    this.socketFactory = socketFactory;
    this.logger = logger;
    this.connections = new Map();
    this.connectionUpdates = new Map();
    this.pending = new Map();
    this.listeners = new Map();
    this.closing = new Set();
  }

  async connect(sessionId) {
    this.sessionManager.validateId(sessionId);
    if (!this.sessionManager.getSession(sessionId)) throw new Error("Session not found");
    if (this.connections.has(sessionId) || this.pending.has(sessionId) || this.closing.has(sessionId)) {
      throw new Error("Session is already connecting or connected");
    }
    const operation = this.createConnection(sessionId);
    this.pending.set(sessionId, operation);
    try {
      return await operation;
    } finally {
      if (this.pending.get(sessionId) === operation) this.pending.delete(sessionId);
    }
  }

  async createConnection(sessionId) {
    this.sessionManager.updateStatus(sessionId, "connecting");
    try {
      const socket = await this.socketFactory(sessionId);
      if (!socket || typeof socket.end !== "function" || typeof socket.ev?.on !== "function") {
        throw new Error("Invalid socket returned by factory");
      }
      this.connections.set(sessionId, socket);
      const onUpdate = update => {
        if (this.connections.get(sessionId) !== socket || this.closing.has(sessionId)) return;
        // Retain only the small readiness fields needed by pairing. This closes
        // the race where Baileys emits its initial QR before the access layer
        // attaches its own listener; no credentials or message data are kept.
        if (typeof update.qr === "string" && update.qr) {
          this.connectionUpdates.set(sessionId, { qr: update.qr });
        } else if (update.connection === "open" || update.connection === "close") {
          this.connectionUpdates.set(sessionId, { connection: update.connection });
        }
        if (!this.sessionManager.getSession(sessionId)) return;
        if (update.connection === "open") {
          this.sessionManager.updateStatus(sessionId, "connected");
        } else if (update.connection === "close") {
          const disconnectError = update.lastDisconnect?.error;
          const output = disconnectError?.output;
          const details = disconnectError?.data ?? output?.payload ?? {};
          // Log protocol close metadata, but never credentials, message contents, or auth state.
          this.logger.warn?.("WhatsApp connection closed", {
            statusCode: output?.statusCode ?? disconnectError?.statusCode ?? null,
            message: typeof disconnectError?.message === "string"
              ? disconnectError.message.slice(0, 160)
              : null,
            reason: typeof details?.reason === "string" ? details.reason.slice(0, 64) : null,
            location: typeof details?.location === "string" ? details.location.slice(0, 32) : null,
            tag: typeof details?.tag === "string" ? details.tag.slice(0, 64) : null
          });
          const code = output?.statusCode ?? disconnectError?.statusCode;
          this.detach(sessionId, socket);
          this.connections.delete(sessionId);
          this.connectionUpdates.set(sessionId, { connection: "close" });
          this.sessionManager.updateStatus(
            sessionId,
            code === DisconnectReason.loggedOut ? "logged_out" : "disconnected"
          );
          // Reconnection is deliberately delegated to a future supervisor.
        }
      };
      socket.ev.on("connection.update", onUpdate);
      this.listeners.set(sessionId, { socket, onUpdate });
      return { sessionId, status: this.sessionManager.getSession(sessionId)?.status ?? "connecting" };
    } catch (error) {
      if (this.sessionManager.getSession(sessionId)) this.sessionManager.updateStatus(sessionId, "error");
      throw error;
    }
  }

  detach(sessionId, socket) {
    const listener = this.listeners.get(sessionId);
    if (listener?.socket !== socket) return;
    if (typeof socket.ev?.off === "function") socket.ev.off("connection.update", listener.onUpdate);
    else if (typeof socket.ev?.removeListener === "function") {
      socket.ev.removeListener("connection.update", listener.onUpdate);
    }
    this.listeners.delete(sessionId);
  }

  async disconnect(sessionId) {
    this.sessionManager.validateId(sessionId);
    if (this.closing.has(sessionId)) return false;
    this.closing.add(sessionId);
    try {
      const pending = this.pending.get(sessionId);
      if (pending) { try { await pending; } catch { /* no socket created */ } }
      const socket = this.connections.get(sessionId);
      if (!socket) {
        this.connectionUpdates.delete(sessionId);
        if (this.sessionManager.getSession(sessionId)) this.sessionManager.updateStatus(sessionId, "disconnected");
        return false;
      }
      this.detach(sessionId, socket);
      try {
        await socket.end();
      } catch (error) {
        // Keep the socket tracked so shutdown can be retried.
        this.connections.set(sessionId, socket);
        throw error;
      }
      if (this.connections.get(sessionId) === socket) this.connections.delete(sessionId);
      this.connectionUpdates.delete(sessionId);
      if (this.sessionManager.getSession(sessionId)) this.sessionManager.updateStatus(sessionId, "disconnected");
      return true;
    } finally {
      this.closing.delete(sessionId);
    }
  }

  getSocket(sessionId) {
    this.sessionManager.validateId(sessionId);
    return this.connections.get(sessionId) ?? null;
  }

  getLastConnectionUpdate(sessionId) {
    this.sessionManager.validateId(sessionId);
    const update = this.connectionUpdates.get(sessionId);
    return update ? { ...update } : null;
  }

  getStatus(sessionId) {
    return this.sessionManager.getSession(sessionId)?.status ?? null;
  }

  async shutdown() {
    const ids = new Set([...this.connections.keys(), ...this.pending.keys()]);
    const results = await Promise.allSettled([...ids].map(id => this.disconnect(id)));
    const failures = results.filter(result => result.status === "rejected");
    if (failures.length) {
      throw new AggregateError(failures.map(result => result.reason), "Some connections failed to close");
    }
  }
}

export default WhatsAppConnectionManager;

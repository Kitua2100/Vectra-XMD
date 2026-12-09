import {
  makeWASocket,
  Browsers,
  fetchLatestWaWebVersion
} from "@whiskeysockets/baileys";

import AuthStore from "./AuthStore.js";

const versionTimeoutMs = 5_000;

export class SocketFactory {
  constructor({
    authStore = new AuthStore(),
    makeSocket = makeWASocket,
    // Use a standard browser identity. A product-specific label here can be
    // advertised in companion_platform_display and rejected during pairing.
    browser = Browsers.ubuntu("Chrome"),
    getWhatsAppVersion = () => fetchLatestWaWebVersion({
      signal: AbortSignal.timeout(versionTimeoutMs)
    }),
    logger = console
  } = {}) {
    this.authStore = authStore;
    this.makeSocket = makeSocket;
    this.browser = browser;
    this.getWhatsAppVersion = getWhatsAppVersion;
    this.logger = logger;
  }

  async create(sessionId) {
    this.authStore.validateId(sessionId);

    const liveVersion = await this.getWhatsAppVersion();
    const version = liveVersion?.version;
    const validVersion = Array.isArray(version) &&
      version.length === 3 &&
      version.every(part => Number.isSafeInteger(part) && part >= 0);

    // rc14's bundled Baileys version can be stale while still reporting
    // isLatest=true. Never start a new socket with that rejected revision.
    if (!liveVersion?.isLatest || !validVersion) {
      this.logger.error(
        "Could not resolve the current WhatsApp Web version; socket creation was stopped"
      );
      throw new Error("Current WhatsApp Web version is unavailable");
    }

    const { state, saveCreds } = await this.authStore.load(sessionId);
    const socket = await this.makeSocket({
      auth: state,
      browser: this.browser,
      version,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    if (!socket || typeof socket.end !== "function" || typeof socket.ev?.on !== "function") {
      throw new Error("Socket factory returned an invalid socket");
    }

    socket.ev.on("creds.update", async () => {
      try {
        await saveCreds();
      } catch (error) {
        this.logger.error(`Credential save failed for session ${sessionId}`, error);
      }
    });

    return socket;
  }

  asFactory() {
    return sessionId => this.create(sessionId);
  }
}

export default SocketFactory;

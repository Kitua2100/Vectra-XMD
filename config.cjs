// Configuration values are isolated per asynchronous session context.
const { AsyncLocalStorage } = require("node:async_hooks");
require("dotenv").config();

const defaults = {
  SESSION_ID: process.env.SESSION_ID || "Your Session Id",
  PREFIX: process.env.PREFIX || '.',
  AUTO_STATUS_SEEN: process.env.AUTO_STATUS_SEEN !== undefined ? process.env.AUTO_STATUS_SEEN === 'true' : true,
  AUTO_STATUS_REPLY: process.env.AUTO_STATUS_REPLY !== undefined ? process.env.AUTO_STATUS_REPLY === 'true' : true,
  STATUS_READ_MSG: process.env.STATUS_READ_MSG || '',
  AUTO_DL: process.env.AUTO_DL !== undefined ? process.env.AUTO_DL === 'true' : false,
  AUTO_READ: process.env.AUTO_READ !== undefined ? process.env.AUTO_READ === 'true' : false,
  AUTO_TYPING: process.env.AUTO_TYPING !== undefined ? process.env.AUTO_TYPING === 'true' : false,
  AUTO_RECORDING: process.env.AUTO_RECORDING !== undefined ? process.env.AUTO_RECORDING === 'true' : false,
  ALWAYS_ONLINE: process.env.ALWAYS_ONLINE !== undefined ? process.env.ALWAYS_ONLINE === 'true' : false,
  AUTO_REACT: process.env.AUTO_REACT !== undefined ? process.env.AUTO_REACT === 'true' : false,
  AUTO_BLOCK: process.env.AUTO_BLOCK !== undefined ? process.env.AUTO_BLOCK === 'true' : true,
  REJECT_CALL: process.env.REJECT_CALL !== undefined ? process.env.REJECT_CALL === 'true' : false,
  NOT_ALLOW: process.env.NOT_ALLOW !== undefined ? process.env.NOT_ALLOW === 'true' : true,
  MODE: process.env.MODE || "public",
  BOT_NAME: process.env.BOT_NAME || "Vectra",
  MENU_IMAGE: process.env.MENU_IMAGE || "https://files.catbox.moe/7l1rr5.jpg",
  DESCRIPTION: process.env.DESCRIPTION || "Vectra",
  OWNER_NAME: process.env.OWNER_NAME || "Vectra team",
  OWNER_NUMBER: process.env.OWNER_NUMBER || "0717640862",
  GEMINI_KEY: process.env.GEMINI_KEY || "",
  REMOVE_BG_API_KEY: process.env.REMOVE_BG_API_KEY || "",
  WELCOME: process.env.WELCOME !== undefined ? process.env.WELCOME === 'true' : false,
  AUTO_STICKER: process.env.AUTO_STICKER !== undefined ? process.env.AUTO_STICKER === 'true' : false,
  HOSTED_SESSION: false,
  ADMIN_LOG_GROUP: process.env.ADMIN_LOG_GROUP || "",
  NOTIFY_ADMIN_CHANGES: process.env.NOTIFY_ADMIN_CHANGES !== undefined ? process.env.NOTIFY_ADMIN_CHANGES === 'true' : true,
  SEND_RULES_DM: process.env.SEND_RULES_DM !== undefined ? process.env.SEND_RULES_DM === 'true' : false,
  AUTO_MUTE_SUSPICIOUS: process.env.AUTO_MUTE_SUSPICIOUS !== undefined ? process.env.AUTO_MUTE_SUSPICIOUS === 'true' : false,
  UPDATE_GROUP_STATS: process.env.UPDATE_GROUP_STATS !== undefined ? process.env.UPDATE_GROUP_STATS === 'true' : true,
  NOTIFY_BOT_ADMIN_STATUS: process.env.NOTIFY_BOT_ADMIN_STATUS !== undefined ? process.env.NOTIFY_BOT_ADMIN_STATUS === 'true' : false,
  CACHE_BOT_ADMIN_STATUS: process.env.CACHE_BOT_ADMIN_STATUS !== undefined ? process.env.CACHE_BOT_ADMIN_STATUS === 'true' : true,
  DEBUG_MODE: process.env.DEBUG_MODE !== undefined ? process.env.DEBUG_MODE === 'true' : false,
  LOG_ALL_EVENTS: process.env.LOG_ALL_EVENTS !== undefined ? process.env.LOG_ALL_EVENTS === 'true' : false,
};

const contexts = new AsyncLocalStorage();

function validateConfigValue(key, value) {
  if (key === 'PREFIX' &&
      (typeof value !== 'string' || value.length < 1 || value.length > 4 ||
       [...value].some(character => character.trim() === ''))) {
    throw new TypeError('PREFIX must be 1–4 non-whitespace characters');
  }
  if (key === 'MODE' && !['public', 'private'].includes(value)) {
    throw new TypeError('MODE must be public or private');
  }
  if (key === 'OWNER_NUMBER') {
    if (typeof value !== 'string') throw new TypeError('OWNER_NUMBER must be a string');
    const digits = value.replace(/[^0-9]/g, '');
    if (digits && (digits.length < 5 || digits.length > 15)) {
      throw new TypeError('OWNER_NUMBER must contain 5–15 digits');
    }
    return digits;
  }
  return value;
}

const helpers = {
  createSessionConfig(overrides = {}) {
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
      throw new TypeError('Session configuration must be an object');
    }
    const unknown = Object.keys(overrides).filter(key => !Object.hasOwn(defaults, key));
    if (unknown.length) throw new Error(`Unknown session configuration: ${unknown.join(', ')}`);
    const sessionConfig = { ...defaults };
    for (const [key, value] of Object.entries(overrides)) {
      sessionConfig[key] = validateConfigValue(key, value);
    }
    sessionConfig.PREFIX = validateConfigValue('PREFIX', sessionConfig.PREFIX);
    sessionConfig.MODE = validateConfigValue('MODE', sessionConfig.MODE);
    sessionConfig.OWNER_NUMBER = validateConfigValue('OWNER_NUMBER', sessionConfig.OWNER_NUMBER);
    return sessionConfig;
  },
  runWithSessionConfig(sessionConfig, callback) {
    if (!sessionConfig || typeof sessionConfig !== 'object' || typeof callback !== 'function') {
      throw new TypeError('A session configuration and callback are required');
    }
    const normalized = helpers.createSessionConfig(sessionConfig);
    // Preserve the caller's session object so setting changes survive later events.
    Object.assign(sessionConfig, normalized);
    return contexts.run(sessionConfig, callback);
  },
  getSessionConfig() {
    return { ...(contexts.getStore() || defaults) };
  },
};

const config = new Proxy(defaults, {
  get(target, property) {
    if (Object.hasOwn(helpers, property)) return helpers[property];
    return Reflect.get(contexts.getStore() || target, property);
  },
  set(target, property, value) {
    if (!Object.hasOwn(defaults, property)) throw new TypeError(`Unknown configuration key: ${String(property)}`);
    return Reflect.set(contexts.getStore() || target, property, validateConfigValue(property, value));
  },
  ownKeys(target) {
    return Reflect.ownKeys(contexts.getStore() || target);
  },
  getOwnPropertyDescriptor(target, property) {
    const source = contexts.getStore() || target;
    if (!Object.hasOwn(source, property)) return undefined;
    return { configurable: true, enumerable: true, writable: true, value: source[property] };
  },
  defineProperty() {
    throw new TypeError('Define configuration values through assignment');
  },
  deleteProperty() {
    throw new TypeError('Configuration keys cannot be deleted');
  },
});

module.exports = config;

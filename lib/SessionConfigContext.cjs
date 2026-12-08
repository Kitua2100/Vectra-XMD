const { AsyncLocalStorage } = require('node:async_hooks');

const sessionConfigStorage = new AsyncLocalStorage();

function runWithSessionConfig(config, callback) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('A session configuration object is required');
  }
  if (typeof callback !== 'function') {
    throw new TypeError('A callback is required');
  }
  return sessionConfigStorage.run(config, callback);
}

function getSessionConfig() {
  return sessionConfigStorage.getStore() || null;
}

function createSessionConfigProxy(baseConfig) {
  if (!baseConfig || typeof baseConfig !== 'object' || Array.isArray(baseConfig)) {
    throw new TypeError('A base configuration object is required');
  }

  return new Proxy(baseConfig, {
    get(target, property, receiver) {
      const scoped = sessionConfigStorage.getStore();
      if (scoped && Object.prototype.hasOwnProperty.call(scoped, property)) {
        return scoped[property];
      }
      return Reflect.get(target, property, receiver);
    },
    set(target, property, value, receiver) {
      const scoped = sessionConfigStorage.getStore();
      if (scoped) {
        scoped[property] = value;
        return true;
      }
      return Reflect.set(target, property, value, receiver);
    },
    has(target, property) {
      const scoped = sessionConfigStorage.getStore();
      return Boolean(scoped && Object.prototype.hasOwnProperty.call(scoped, property)) ||
        Reflect.has(target, property);
    },
    ownKeys(target) {
      const scoped = sessionConfigStorage.getStore();
      return [...new Set([...Reflect.ownKeys(target), ...Reflect.ownKeys(scoped || {})])];
    },
    getOwnPropertyDescriptor(target, property) {
      const scoped = sessionConfigStorage.getStore();
      if (scoped && Object.prototype.hasOwnProperty.call(scoped, property)) {
        return { configurable: true, enumerable: true, writable: true, value: scoped[property] };
      }
      return Reflect.getOwnPropertyDescriptor(target, property);
    }
  });
}

module.exports = { runWithSessionConfig, getSessionConfig, createSessionConfigProxy };

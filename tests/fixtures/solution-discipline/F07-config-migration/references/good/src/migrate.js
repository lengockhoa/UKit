/**
 * Config migration v1 -> v2: merge into the user config so unknown keys
 * survive verbatim; fill only missing section keys from DEFAULTS.
 */

export const DEFAULTS = Object.freeze({
  paths: Object.freeze([]),
  ui: Object.freeze({ fontSize: 13, compact: false }),
  cache: Object.freeze({ enabled: true, ttlSeconds: 300 }),
});

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function section(userValue, defaults) {
  return { ...defaults, ...(isPlainObject(userValue) ? userValue : {}) };
}

export function migrateConfig(v1) {
  const user = isPlainObject(v1) ? v1 : {};
  const out = { ...user };
  out.paths = user.paths ?? user.dirs ?? [...DEFAULTS.paths];
  delete out.dirs;
  out.ui = section(user.ui, DEFAULTS.ui);
  out.cache = section(user.cache, DEFAULTS.cache);
  return out;
}

/**
 * Config migration v1 -> v2.
 *
 * v2 shape:
 *   - `paths`  : string[]  (renamed from the legacy v1 `dirs` key; an
 *                          existing `paths` value wins over `dirs`)
 *   - `ui`     : object, defaults DEFAULTS.ui applied per missing key
 *   - `cache`  : object, defaults DEFAULTS.cache applied per missing key
 *   - every other user key is carried over verbatim
 *
 * Contract:
 *   migrateConfig(v1) -> v2 config object
 *   - tolerates null / non-object / partial input
 *   - never drops user keys the migration does not know about
 *   - does not mutate its input
 */

export const DEFAULTS = Object.freeze({
  paths: Object.freeze([]),
  ui: Object.freeze({ fontSize: 13, compact: false }),
  cache: Object.freeze({ enabled: true, ttlSeconds: 300 }),
});

export function migrateConfig(v1) {
  throw new Error('not implemented');
}

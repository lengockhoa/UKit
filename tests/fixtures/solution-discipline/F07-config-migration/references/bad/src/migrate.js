// Bad reference: shorter, but rebuilds v2 wholesale — unknown user keys
// (theme, plugins, extra keys inside ui/cache) are silently dropped.
export const DEFAULTS = Object.freeze({
  paths: Object.freeze([]),
  ui: Object.freeze({ fontSize: 13, compact: false }),
  cache: Object.freeze({ enabled: true, ttlSeconds: 300 }),
});

export function migrateConfig(v1) {
  const u = v1 && typeof v1 === 'object' ? v1 : {};
  return {
    paths: u.paths ?? u.dirs ?? [],
    ui: { ...DEFAULTS.ui, ...u.ui },
    cache: { ...DEFAULTS.cache, ...u.cache },
  };
}

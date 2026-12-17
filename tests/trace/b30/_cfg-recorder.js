// Pure recorder state — imported by the vi.mock('node:fs') factories (which must not pull in a
// module that itself imports node:fs, or the mock factory would recurse) and by every b30 cfg test.
const reads = [];

/** Record one fs read path when it looks like a settings/config read (over-approximation: any /config/i path). */
export const recordCfgRead = (p) => {
  if (typeof p === 'string' && /config/i.test(p)) reads.push(p);
};

/** Every recorded config-looking path (superset of config.json reads). */
export const cfgReads = () => [...reads];

/** Only paths that actually name a config.json file. */
export const cfgJsonReads = () => reads.filter((p) => /config\.json/i.test(p));

export const resetCfgReads = () => { reads.length = 0; };

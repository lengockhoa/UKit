// policy.js — positive allowlist of Lean Intelligence operations. Anything else is denied.
export const OPS = Object.freeze({
  recon: { targetKind: 'any' },
  compare: { targetKind: 'two' }, // two recons diffed by UKit
});

export const DEPTHS = new Set(['standard']);

export function checkOperation(op, depth = 'standard') {
  if (!Object.hasOwn(OPS, op)) return { ok: false, code: 'denied:operation' };
  if (!DEPTHS.has(depth)) return { ok: false, code: 'denied:unsupported-depth' };
  return { ok: true, spec: OPS[op] };
}

/** Deny any argument that could be read as an option. */
export function checkTargetArg(arg) {
  if (typeof arg !== 'string' || arg === '' || arg.startsWith('-') || arg.includes('\0')) {
    return { ok: false, code: 'denied:bad-argument' };
  }
  return { ok: true };
}

export function effectiveParams(config = {}, finds = []) {
  return {
    maxOutputBytes: Number(config.maxOutputBytes) || 6144,
    finds: [...finds].map(String).sort(),
  };
}

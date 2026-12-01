// policy.js — positive allowlist of REA operations. Anything else is denied.
export const OPS = Object.freeze({
  'js-app': { rea: 'analyze-javascript-application', targetKind: 'dir-or-asar' },
  artifact: { rea: 'inspect-artifact', targetKind: 'file' },
  compare: { rea: null, targetKind: 'two-dir-or-asar' }, // two js-app runs diffed by UKit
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

export function effectiveParams(config = {}) {
  return {
    maxHeapMb: Number(config.maxHeapMb) || 768,
    analysisTimeoutMs: Math.max(1000, (Number(config.timeoutMs) || 120000) - 5000),
  };
}

/** Build the REA argv for a single-target operation (never includes the provider path). */
export function buildReaArgs(op, targetAbs, config = {}) {
  const chk = checkOperation(op);
  if (!chk.ok) return chk;
  if (op === 'compare') return { ok: false, code: 'denied:operation' };
  const t = checkTargetArg(targetAbs);
  if (!t.ok) return t;
  const p = effectiveParams(config);
  const args = [chk.spec.rea, targetAbs, '--format', 'json'];
  if (op === 'js-app') args.push('--max-heap-mb', String(p.maxHeapMb), '--analysis-timeout-ms', String(p.analysisTimeoutMs));
  return { ok: true, args, params: p };
}

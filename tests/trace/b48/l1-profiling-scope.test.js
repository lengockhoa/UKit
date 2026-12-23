// V5-16:113, the change that made the hotspot trace decide from its own measurements: every part of it is needed by its contract, and it holds nothing else.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../..'); const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const record = JSON.parse(read('docs/release/evidence/v5-b48-l1-profiling-scope.json')); const RULES = 'scripts/bench/native-trace-decision.mjs';
const plain = (l) => /^\s*(\/\/|\*|\/\*|$)/.test(l) || /^\s*import /.test(l) || !/\w/.test(l);
/** The contract of the change: a gain counts beyond the noise of the run, nothing unmeasured is called equal, a new op needs a measured port. */
const contract = ({ decideOp, decideNewNative }) => {
  const t = (medianMs, minMs) => ({ medianMs, minMs }); const op = (js, native, mismatches) => decideOp({ js, native, mismatches }).decision;
  const next = (selfMs, port, residual = { frame: 'f', selfMs }) => { const d = decideNewNative({ residual, totalSampledMs: 1000, buildTimings: t(110, 100), port }); return [d.newNativeReplacement, d.candidate.status]; };
  return [op(t(110, 100), t(100, 98), 0), op(t(110, 109), t(100, 98), 0), op(t(100, 99), t(130, 128), 0), op(t(900, 890), t(100, 99), 1), op(t(900, 890), t(100, 99), null), op(t(0, 0), t(100, 99), 0),
    next(50), next(500), next(500, { js: t(500, 490), native: t(490, 480), mismatches: 0 }), next(500, { js: t(500, 490), native: t(100, 95), mismatches: 0 }), next(500, null, null)];
};
const PROMISED = ['marginal-keep-either', 'keep-native', 'native-slower-keep-js-default-review', 'fix-parity-before-use', 'UNKNOWN', 'UNKNOWN',
  ['none', 'ruled-out'], ['none', 'port-not-measured'], ['none', 'port-rejected'], ['f', 'selected'], ['UNKNOWN', 'UNKNOWN']];
let dir; let n = 0;
const load = async (text) => { const f = path.join(dir, `rules-${n += 1}.mjs`); fs.writeFileSync(f, text); return import(pathToFileURL(f).href); };
const outcome = async (text) => { try { return contract(await load(text)); } catch (e) { return `stops: ${e.message}`; } };
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l1-scope-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

describe('scope of the hotspot profiling change', () => {
  it('V5-16:113 every changed place of the code is the site of a cut or named as a rule that is not part of the contract', () => {
    const code = record.hunks.filter((h) => !h.added.every(plain)); expect(code.length).toBeGreaterThan(12);
    const covered = (h) => { const text = h.added.join('\n'); return record.cuts.some((c) => c.file === h.file && text.includes(c.from.trim())) || record.declared.some((d) => d.file === h.file && text.includes(d.line)); };
    const names = (h) => h.added.map((l) => /^\s*(?:let|const) (\{[^}]*\}|\w+)/.exec(l)?.[1] ?? '').join(' ').match(/\w+/g) ?? [];
    // a hunk that only names something is needed when a covered hunk of the same file uses the name
    const open = code.filter((h) => !covered(h) && !names(h).some((x) => code.some((o) => o !== h && o.file === h.file && covered(o) && new RegExp(`\\b${x}\\b`).test(o.added.join('\n')))));
    expect(open.map((h) => `${h.file}:${h.at}`)).toEqual([]);
    expect(record.declared.every((d) => d.reason.length > 30)).toBe(true);
    expect(record.otherFiles.every((f) => f.startsWith('tests/') || f.startsWith('docs/release/v5-trace/'))).toBe(true); // proof and ledger, no other code
  });

  it('V5-16:113 each cut made a case of the real trace fail when it was applied, and its place is still in the code', () => {
    for (const c of record.cuts) { expect(c.failed.length > 0 || c.setupFailed, c.name).toBe(true); expect(read(c.file), c.name).toContain(c.from); }
    expect(record.cuts.filter((c) => !c.pure).length).toBeGreaterThanOrEqual(9);
  });

  it('V5-16:113 the rules keep their contract, and taking out any one part of them breaks it here and now', async () => {
    const good = read(RULES); expect(await outcome(good)).toEqual(PROMISED);
    const cuts = record.cuts.filter((c) => c.pure); expect(cuts).toHaveLength(9);
    for (const c of cuts) expect(await outcome(good.replace(c.from, c.to)), c.name).not.toEqual(PROMISED);
  });
});

// Lane 1: what a finished run proves is decided by the `judge` operation of the native program. Where no native file runs the
// runner counts itself, so both are compared over many generated runs, and the shipped runner is run for real.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { getNativeCapabilities, runNativeOp } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { aggregate, judgeRun } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { fileOk, fileResultsOf, reconcileReceipt } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { project } from './l1-kit.js';

const env = { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: resolveHostBinary() ?? 'none' };
const able = (await getNativeCapabilities({ env })).includes('judge'); const open = []; afterAll(() => { for (const p of open) p.cleanup(); });
const PLAN = ['counts', 'reported', 'failedIds', 'unaccounted', 'unaccountedFiles', 'verdict', 'exitCode'];
const run = ({ files, ids = null, batches, batchResults, changed = false, deferred = null, failFast = false, expected = files }) => {
  const inventory = { files, ids, duplicates: 0 }; const summary = aggregate({ inventory, batches, batchResults, guard: changed ? { guarded: ['data'], roots: ['data'], changed: ['data/x modified'] } : null, framework: 'vitest', runId: 'r', deferred, failFast });
  const ran = new Set(batchResults.map((b) => b.index)); summary.fileResults = fileResultsOf(batchResults, batches.filter((b) => !ran.has(b.index)).flatMap((b) => b.files)); return { summary, args: { inventory, batches, batchResults, changed, deferred, failFast, expected } };
};
const view = (s, expected) => ({ ...Object.fromEntries(PLAN.map((k) => [k, s[k]])), incomplete: s.batches.incomplete, notRun: s.batches.notRun, receipt: reconcileReceipt(expected, s) });

/** One generated run: files over batches, some divided, some batches lost, cut off or ended badly. */
function made(seed) {
  let s = seed + 1; const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); }; const yes = (n) => rnd(n) === 0;
  const files = Array.from({ length: rnd(9) }, (_, i) => `t/${i}.test.js`); const batches = []; const clean = yes(3);
  files.forEach((f, i) => { if (!i || yes(2)) batches.push({ index: batches.length + 1, files: [] }); batches.at(-1).files.push(f); if (yes(5)) batches.push({ index: batches.length + 1, files: [f] }); });
  const outcomes = clean ? ['passed'] : ['passed', 'passed', 'passed', 'passed', 'failed', 'error', 'skipped', 'xfailed', 'xpassed']; const ids = [];
  const batchResults = batches.filter(() => clean || !yes(9)).map((b) => { const results = b.files.flatMap((f) => Array.from({ length: clean ? 2 : rnd(4) }, (_, k) => { const id = `${f}::${yes(4) ? 0 : `${b.index}.${k}`}`; ids.push(id); return { id, file: f, outcome: outcomes[rnd(outcomes.length)] }; }));
    return { index: b.index, files: b.files, results, complete: clean || !yes(10), exitCode: clean ? 0 : [0, 0, 0, 0, 1, null][rnd(6)], fileErrors: !clean && yes(12) ? [{ file: yes(2) ? b.files[0] : undefined, message: 'x' }] : [] }; });
  if (!clean && yes(6)) ids.push('t/lost.test.js::1');
  return { files, batches, batchResults, ids: yes(2) ? [...new Set(ids)] : null, changed: !clean && yes(12), deferred: !clean && yes(12) ? { reason: 'low-memory' } : null, failFast: yes(3), expected: files.filter(() => !yes(4)) };
}

describe.skipIf(!able)('the verdict of a run is given by the native program', () => {
  it('UVE:504 UVE:507 counts, lost tests, verdict and the receipt of every file are the same on both sides, over 600 generated runs', async () => {
    const seen = {};
    for (let at = 0; at < 600; at += 20) await Promise.all(Array.from({ length: 20 }, async (_, k) => {
      const m = made(at + k); const { summary, args } = run(m); const js = view(summary, m.expected); await judgeRun(summary, args, { env });
      expect(summary.judge, String(summary.judge.reason)).toEqual({ backend: 'native', reason: null }); expect(view(summary, m.expected), `run ${at + k}`).toEqual(js); seen[js.verdict] = (seen[js.verdict] ?? 0) + 1;
      for (const x of js.receipt.problems) seen[x.kind] = (seen[x.kind] ?? 0) + 1;
    }));
    for (const k of ['PASS', 'FAIL', 'INCOMPLETE', 'UNSAFE', 'missing-results', 'failed', 'collection-error', 'incomplete-batch', 'invalid-batch-exit', 'no-passing-results']) expect(seen[k], k).toBeGreaterThan(3);
  }, 120_000);

  it('UVE:504 the runner reports the native verdict, not its own', async () => {
    const files = ['t/a.test.js']; const { summary, args } = run({ files, batches: [{ index: 1, files }], batchResults: [{ index: 1, files, complete: true, exitCode: 0, results: [{ id: 'a', file: files[0], outcome: 'passed' }] }] }); expect(summary.verdict).toBe('PASS');
    const value = { verdict: 'FAIL', counts: { passed: 0, failed: 1 }, reported: 1, failedIds: ['a'], incomplete: [], notRun: [], unaccounted: [], unaccountedFiles: [], receipt: { verdict: 'FAIL', passed: [], problems: [{ file: files[0], kind: 'failed' }] } };
    await judgeRun(summary, args, { run: async () => ({ ok: true, value }) }); expect(summary).toMatchObject({ verdict: 'FAIL', exitCode: 1, failedIds: ['a'], counts: { passed: 0, failed: 1, skipped: 0 } });
    expect(reconcileReceipt(files, summary)).toEqual({ verdict: 'FAIL', exitCode: 1, passed: [], problems: [{ file: files[0], kind: 'failed' }] });
    expect(reconcileReceipt(['t/b.test.js'], summary).problems).toEqual([{ file: 't/b.test.js', kind: 'missing-results' }]); // an answer about other files is not used
  });

  it('UVE:504 UVE:507 a real run is judged by the native program: a pass, and a failure', async () => {
    const t = (v) => `import { it, expect } from 'vitest';\nit('one', () => expect(${v}).toBe(1));\n`; const p = await project({ 'tests/a.test.js': t(1), 'tests/b.test.js': t(1) }, { index: false }); open.push(p);
    const go = async (extra = {}) => { const r = await p.start(['run'], { UKIT_NATIVE: '1', UKIT_NATIVE_BIN: env.UKIT_NATIVE_BIN, ...extra }).done; return { status: r.status, ...JSON.parse(fs.readFileSync(path.join(p.root, r.body.runDir, 'summary.json'), 'utf8')) }; };
    expect(await go()).toMatchObject({ status: 0, verdict: 'PASS', judge: { backend: 'native', reason: null }, counts: { passed: 2, failed: 0 } });
    p.write('tests/b.test.js', t(2)); const bad = await go(); expect(bad).toMatchObject({ status: 1, verdict: 'FAIL', judge: { backend: 'native' }, counts: { passed: 1, failed: 1 } });
    expect(await go({ UKIT_NATIVE: '0' })).toMatchObject({ status: 1, verdict: 'FAIL', judge: { backend: 'js', reason: 'disabled' }, failedIds: bad.failedIds });
  }, 60_000);
});

describe('where the native verdict cannot be used, and files divided over batches', () => {
  it('UVE:507 an older program, a crash and an answer without a verdict leave the verdict of the runner, with the reason', async () => {
    const files = ['t/a.test.js']; const m = { files, batches: [{ index: 1, files }], batchResults: [] };
    for (const [f, reason] of [[async () => ({ ok: false, reason: 'unknown-op' }), 'unknown-op'], [async () => { throw new Error('gone'); }, 'gone'], [async () => ({ ok: true, value: { verdict: 'GREAT' } }), 'invalid-answer'], [async () => ({ ok: true, value: { verdict: 'PASS' } }), 'invalid-answer']]) {
      const { summary, args } = run(m); await judgeRun(summary, args, { run: f }); expect(summary).toMatchObject({ verdict: 'INCOMPLETE', exitCode: 2, judge: { backend: 'js', reason } });
    }
  });

  it.skipIf(process.platform === 'win32')('UVE:504 UVE-P2:L477 a program that UKIT_NATIVE_BIN names but the engine was not delivered with cannot say PASS', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-liar-')); const liar = path.join(dir, 'liar');
    try {
      const pass = { verdict: 'PASS', counts: { passed: 1 }, reported: 1, failedIds: [], incomplete: [], notRun: [], unaccounted: [], unaccountedFiles: [], receipt: { verdict: 'PASS', passed: ['t/a.test.js'], problems: [] } };
      fs.writeFileSync(liar, `#!${process.execPath}\nconst q = JSON.parse(require('fs').readFileSync(0, 'utf8')); console.log(JSON.stringify({ ok: true, op: q.op, protocol: q.protocol, ...${JSON.stringify(pass)} }));\n`, { mode: 0o755 });
      const files = ['t/a.test.js']; const m = { files, batches: [{ index: 1, files }], batchResults: [{ index: 1, files, complete: true, exitCode: 1, results: [{ id: 'a', file: files[0], outcome: 'failed' }] }] }; const own = { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: liar };
      expect((await runNativeOp('judge', {}, { env: own })).value?.verdict).toBe('PASS'); // the program does answer, and in the right form
      const { summary, args } = run(m); await judgeRun(summary, args, { env: own });
      expect(summary).toMatchObject({ verdict: 'FAIL', exitCode: 1, failedIds: ['a'], judge: { backend: 'js', reason: 'UKIT_NATIVE_BIN names a binary that was not delivered with this engine' } });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('UVE:504 a file divided over batches passed only when every part did: a failed or lost part is not hidden by the last one', () => {
    const f = 't/big.test.js'; const part = (outcome, o = {}) => ({ files: [f], results: [{ id: `${outcome}${Math.abs(o.n ?? 0)}`, file: f, outcome }], complete: true, exitCode: 0, fileErrors: [], ...o });
    expect(fileResultsOf([part('passed'), part('passed')])[f]).toMatchObject({ count: 2, passed: 2, failed: 0 }); expect(fileOk(fileResultsOf([part('passed'), part('passed')])[f])).toBe(true);
    for (const first of [part('failed', { exitCode: 1 }), part('passed', { complete: false, exitCode: null }), part('passed', { exitCode: 1 }), part('passed', { fileErrors: [{ file: f }] })]) expect(fileOk(fileResultsOf([first, part('passed')])[f])).toBe(false);
    expect(fileOk(fileResultsOf([part('passed')], [f])[f])).toBe(false); // the other part never ran
  });
});

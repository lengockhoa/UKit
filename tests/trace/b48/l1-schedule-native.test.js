// Lane 1: the batches of a run come from the `schedule` operation of the native program. The JavaScript planner answers the same
// request where no native file runs, so both are compared over many generated projects, and the shipped runner is run for real.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { getNativeCapabilities, runNativeOp } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { scheduleBatches, scheduleRequest, verifyPlan } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { project } from './l1-kit.js';

const env = { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: resolveHostBinary() ?? 'none' };
const able = (await getNativeCapabilities({ env })).includes('schedule');
const open = []; afterAll(() => { for (const p of open) p.cleanup(); });
const plain = (v) => JSON.parse(JSON.stringify(v, (k, x) => (x === undefined ? null : x)));
const js = (inv, o) => scheduleBatches(inv, o, { run: async () => ({ ok: false, reason: 'asked for JavaScript' }) });
const both = async (inv, o) => { const n = await scheduleBatches(inv, o, { env }); expect(n.planner.backend, String(n.planner.reason)).toBe('native'); return [plain(n.batches), plain((await js(inv, o)).batches)]; };
const inventory = (files, cases = () => 1, ids = null) => ({ files, caseCounts: new Map(files.map((f) => [f, cases(f)])), ids });

/** One generated project with the limits of one machine; the same seed gives the same project. */
function made(seed) {
  let s = seed + 1; const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); }; const yes = (n) => rnd(n) === 0;
  const dirs = ['tests/unit', 'tests/integration', 'tests/e2e', 'tests/é', 'tests/unit/deep', 'tests/\u{1F600}', 'tests/～'];
  const files = Array.from({ length: 1 + rnd(40) }, (_, i) => `${dirs[rnd(dirs.length)]}/${'abcdef'[rnd(6)]}${i}.test.js`); const split = yes(3);
  const counts = new Map(files.map((f) => [f, !split && yes(9) ? null : 1 + rnd(yes(5) ? 300 : 30)]));
  const history = { files: Object.fromEntries(files.filter(() => !yes(3)).map((f) => [f, { ...(yes(2) ? { isolatedPeakMb: 20 + rnd(1100) } : {}), ...(yes(4) ? {} : { ms: rnd(90_000) }), ...(yes(12) ? { leavesState: true } : {}), ...(yes(10) ? { failed: true } : {}) }])), batchPeakMb: Object.fromEntries(files.filter(() => yes(3)).map((f) => [f, 50 + rnd(700)])) };
  const affinity = yes(3) ? new Map(files.map((f) => [f, { key: `.|k${rnd(3)}`, risky: yes(6) }])) : null;
  return [{ files, caseCounts: counts, ids: split ? files.flatMap((f) => Array.from({ length: counts.get(f) }, (_, i) => `${f}::t${i}`)) : null },
    { batchFiles: 1 + rnd(12), batchCases: yes(4) ? 5 + rnd(100) : null, targetBatchMb: 200 + rnd(3000), workers: 1 + rnd(8), history, affinity, persistent: Boolean(affinity) && yes(2), splitOversized: split,
      order: yes(2) ? [...files].reverse().slice(rnd(files.length)) : undefined, focus: yes(4) ? ['tests/unit'] : [], newFiles: new Set(files.filter(() => yes(9))), devChanged: new Set(yes(3) ? ['src/abcd.js', files[0]] : []),
      config: yes(3) ? { exclusiveResources: { 'port:1': ['tests/unit'], 'db:x': ['tests/integration', 'tests/é'] } } : {} }];
}

describe.skipIf(!able)('the batches of a run are planned by the native program', () => {
  it('UVE:716 UVE:261 for the same files, priorities and limits both planners give the same batches, over 400 generated projects', async () => {
    let split = 0; let solo = 0; let narrowed = 0;
    for (let at = 0; at < 400; at += 20) await Promise.all(Array.from({ length: 20 }, async (_, k) => {
      const [inv, o] = made(at + k); const [n, j] = await both(inv, o); expect(n, `project ${at + k}`).toEqual(j);
      split += n.filter((b) => b.split).length; solo += n.filter((b) => b.solo).length; narrowed += n.filter((b) => b.workers > 0 && b.workers < Math.min(o.workers, b.files.length)).length;
    }));
    expect(Math.min(split, solo, narrowed)).toBeGreaterThan(20); // the generated projects reach these rules
  }, 120_000);

  it('UVE:261 UVE:716 a smaller machine gives smaller batches: less memory, fewer file slots, a case limit and a shared resource each tighten the plan, and no file is lost', async () => {
    const files = Array.from({ length: 12 }, (_, i) => `tests/unit/m${String(i).padStart(2, '0')}.test.js`); const inv = inventory(files, () => 5);
    const history = { files: Object.fromEntries(files.map((f) => [f, { isolatedPeakMb: 300, ms: 4000 }])) };
    const plan = async (o) => { const r = await scheduleBatches(inv, { history, workers: 4, batchFiles: 10, targetBatchMb: 1600, ...o }, { env }); expect(r.planner.backend).toBe('native'); expect(verifyPlan(inv, r.batches)).toEqual({ missing: [], duplicated: [], extra: [] }); return r.batches; };
    const roomy = await plan({}); expect(roomy).toHaveLength(1); expect(roomy[0].workers).toBe(4);
    const memory = await plan({ targetBatchMb: 700 }); expect(memory.length).toBe(6); for (const b of memory) expect(b.files.length * 300).toBeLessThanOrEqual(700);
    const slots = await plan({ batchFiles: 1 }); expect(slots.length).toBe(3); for (const b of slots) expect(b.files.length).toBeLessThanOrEqual(4);
    const cases = await plan({ batchCases: 5 }); for (const b of cases) expect(b.cases).toBeLessThanOrEqual(20);
    expect((await plan({ config: { exclusiveResources: ['port:5432'] } }))[0].workers).toBe(1);
    const solo = await plan({ targetBatchMb: 500 }); expect(solo.every((b) => b.solo && b.workers === 1)).toBe(true);
  }, 30_000);

  it('UVE:716 priorities decide which batch comes first: what failed last, then the order of the plan', async () => {
    const files = ['tests/a/x.test.js', 'tests/b/y.test.js', 'tests/c/z.test.js']; const first = async (o) => (await scheduleBatches(inventory(files), { batchFiles: 1, ...o }, { env })).batches.map((b) => b.files[0]);
    expect(await first({})).toEqual(files); expect(await first({ order: [files[2], files[0], files[1]] })).toEqual([files[2], files[0], files[1]]);
    expect(await first({ order: [files[2], files[0], files[1]], history: { files: { [files[1]]: { failed: true } } } })).toEqual([files[1], files[2], files[0]]);
  });

  it('UVE:716 UVE:261 the shipped runner executes the batches the native program returned, and the record of the run names the planner', async () => {
    const t = (n) => `import { it, expect } from 'vitest';\nit('${n}', () => expect(1).toBe(1));\n`; const names = ['a', 'b', 'c', 'd', 'e'];
    const p = await project(Object.fromEntries(names.map((n) => [`tests/${n}.test.js`, t(n)])), { index: false }); open.push(p);
    const go = async (extra) => { const r = await p.start(['run', '--batch-files', '2'], { UKIT_NATIVE: '1', UKIT_NATIVE_BIN: env.UKIT_NATIVE_BIN, ...extra }).done; expect(r.body?.verdict, r.out.slice(0, 600)).toBe('PASS'); return JSON.parse(fs.readFileSync(path.join(p.root, r.body.runDir ?? '', 'manifest.json'), 'utf8')); };
    const native = await go({}); expect(native.planner).toMatchObject({ backend: 'native', reason: null });
    const inv = inventory(native.files, () => 1); const asked = await runNativeOp('schedule', scheduleRequest(inv, { batchFiles: 2, workers: native.workers }), { env });
    expect(native.batches.map((b) => b.files).flat().sort()).toEqual(asked.value.batches.map((b) => b.files).flat().sort()); expect(native.batches.map((b) => b.files.length)).toEqual(asked.value.batches.map((b) => b.files.length));
    const fallback = await go({ UKIT_NATIVE: '0' }); expect(fallback.planner).toMatchObject({ backend: 'js', reason: 'disabled' }); expect(fallback.batches.map((b) => b.files)).toEqual(native.batches.map((b) => b.files));
  }, 60_000);
});

describe('where the native plan cannot be used', () => {
  it('UVE:716 an older program, a crash and a plan that loses, repeats or invents a file all lead to the JavaScript plan, with the reason', async () => {
    const files = ['t/a.test.js', 't/b.test.js']; const inv = inventory(files); const good = (await js(inv, {})).batches; const say = (...groups) => async () => ({ ok: true, value: { batches: groups.map((g, i) => ({ index: i + 1, files: g, cases: 1, categories: ['unit'] })) } });
    for (const [run, reason] of [[async () => ({ ok: false, reason: 'unknown-op' }), 'unknown-op'], [async () => { throw new Error('gone'); }, 'gone'], [say([files[0]]), 'invalid-plan'], [say(files, [files[1]]), 'invalid-plan'], [say(files, ['t/c.test.js']), 'invalid-plan']]) {
      const r = await scheduleBatches(inv, {}, { run }); expect(r.planner).toMatchObject({ backend: 'js', reason }); expect(r.batches).toEqual(good);
    }
  });
});

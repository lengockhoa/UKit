// UVE:530 - Capability #21 acceptance gate, run by the mandatory "Consistency suite" phase of the release verification.
// One kernel (the shipped native program) selects, reuses, schedules and judges. The planner and the runner apply its answers;
// without it they run everything. The gate looks at what the shipped modules do, then has to reject four architectures that break the rule.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASIC, makeProject, nativeProvesAll, universeOf } from '../helpers/uveFixture.mjs';
import { resolveHostBinary } from '../native/helpers/hostBinary.js';

const INDEX = path.resolve('template_project/.claude/ukit/index'); const BIN = resolveHostBinary(); const DECISIONS = ['impact', 'hash', 'select', 'schedule', 'judge'];
const KEYS = ['HOME', 'USERPROFILE', 'UKIT_NATIVE', 'UKIT_NATIVE_BIN']; const had = Object.fromEntries(KEYS.map((k) => [k, process.env[k]])); let base;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-gate-')); Object.assign(process.env, { HOME: base, USERPROFILE: base }); });
afterAll(() => { for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); });

/** Every way the architecture in `dir`, with the program `bin`, breaks the rule; an accepted one gives []. */
async function kernelViolations(dir, bin) {
  const load = (f) => import(pathToFileURL(path.join(dir, f)).href); const out = [];
  const { getNativeCapabilities } = await load('lib/native.mjs'); const { buildPlan, recordEnvironment } = await load('uve.mjs'); const { judgeRun, scheduleBatches } = await load('test-batches.mjs');
  const able = await getNativeCapabilities({ env: { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: bin } });
  for (const op of DECISIONS) if (!able.includes(op)) out.push(`the kernel does not own ${op}`);
  const p = makeProject({ 'package.json': '{"type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...BASIC });
  try {
    const universe = universeOf(p.root); const runner = { name: 'vitest', version: '3.0.0' }; const index = p.index();
    const use = (on) => Object.assign(process.env, { UKIT_NATIVE: on ? '1' : '0', UKIT_NATIVE_BIN: bin }); use(true); // the kernel also follows the imports the note is made of
    if (!recordEnvironment(p.root, universe, { runner, index })) out.push('the engine cannot note the environment of a pass'); // a note of another engine version is not valid for this one
    const plan = (on) => { use(on); return buildPlan({ root: p.root, universe, changed: ['src/leaf.js'], index, lastEnv: null, runner, impact: nativeProvesAll(universe) }); };
    const spared = (pl) => Object.values(pl.files).filter((r) => r.status !== 'required').length;
    const own = plan(true); if (own.selector?.backend !== 'native' || !spared(own)) out.push('the selection does not come from the kernel');
    if (spared(plan(false))) out.push('a second selector leaves tests out when the kernel does not answer');
  } finally { p.cleanup(); }
  const inventory = { files: ['b.test.js', 'a.test.js'], ids: null, caseCounts: new Map([['b.test.js', 1], ['a.test.js', 1]]), categories: {} }; const answer = (value) => async () => ({ ok: true, value });
  const batches = [{ index: 1, files: ['b.test.js'], est: 1, category: 'unit' }, { index: 2, files: ['a.test.js'], est: 1, category: 'unit' }];
  if (JSON.stringify((await scheduleBatches(inventory, {}, { run: answer({ batches }) })).batches) !== JSON.stringify(batches)) out.push('the run does not execute the batches of the kernel');
  const summary = { counts: { passed: 2 }, verdict: 'PASS', exitCode: 0, batches: { incomplete: [], notRun: [] } };
  const failed = { verdict: 'FAIL', counts: { passed: 1, failed: 1 }, reported: 2, failedIds: ['a'], incomplete: [], notRun: [], unaccounted: [], unaccountedFiles: [], receipt: { verdict: 'FAIL', passed: [], problems: [] } };
  if ((await judgeRun(summary, { inventory, batches, batchResults: [] }, { run: answer(failed) })).verdict !== 'FAIL') out.push('the verdict of the kernel does not decide the run');
  return out;
}
/** An installation delivered with the program BIN (its manifest names it), one module changed the way a violating architecture would write it. */
function variant(name, file, from, to) {
  const dir = path.join(base, name, 'index'); fs.cpSync(path.dirname(INDEX), path.dirname(dir), { recursive: true, filter: (f) => !f.includes(`${path.sep}native${path.sep}`) });
  fs.mkdirSync(path.join(dir, '..', 'native')); fs.writeFileSync(path.join(dir, '..', 'native', 'manifest.json'), JSON.stringify({ sha256: createHash('sha256').update(fs.readFileSync(BIN)).digest('hex') }));
  const at = path.join(dir, file); const text = fs.readFileSync(at, 'utf8'); expect(text.split(from).length, `${name}: the changed line exists once`).toBe(2); fs.writeFileSync(at, text.replace(from, to)); return dir;
}

describe.skipIf(!BIN)('Capability #21: one canonical kernel', () => {
  it('UVE:530 the shipped architecture passes the gate, which the release verification runs', async () => {
    expect(await kernelViolations(INDEX, BIN)).toEqual([]);
    const { releaseSteps } = await import('../../scripts/release/release-steps.mjs');
    expect(releaseSteps.some((s) => s.label.startsWith('Consistency suite') && s.args.join(' ') === 'vitest run tests/consistency')).toBe(true);
    expect(fs.readFileSync('docs/release/v5-acceptance-matrix.md', 'utf8')).toMatch(/^\| Architecture gate \(530\) \|.*tests\/consistency\/kernelArchitectureGate\.test\.js/m);
  }, 60_000);

  it.each([
    ['a selector in the planner', 'uve.mjs', "const noSelector = (why) => ({ status: 'required',", "const noSelector = (why) => ({ status: 'unaffected',", 'a second selector leaves tests out when the kernel does not answer'],
    ['a planner that does not ask', 'uve.mjs', "() => runNativeOpSync('select', { ...request, store: { ...where, now: asOf } }, { timeoutMs: 20_000, env })", "() => ({ ok: false, reason: 'own-rules' })", 'the selection does not come from the kernel'],
    ['a scheduler in the runner', 'test-batches.mjs', 'if (r.ok) {\n      const idsOf', 'if (!r.ok) {\n      const idsOf', 'the run does not execute the batches of the kernel'],
    ['a verdict in the runner', 'test-batches.mjs', 'const v = r.ok ? r.value : null;', 'const v = null;', 'the verdict of the kernel does not decide the run'],
  ])('UVE:530 the gate rejects %s', async (name, file, from, to, violation) => {
    expect(await kernelViolations(variant(name.replace(/ /g, '-'), file, from, to), BIN)).toEqual([violation]);
  }, 60_000);

  it('UVE:530 the gate rejects an installation whose kernel cannot take the decisions', async () => {
    const out = await kernelViolations(INDEX, path.join(base, 'no-such-program')); expect(out).toEqual([...DECISIONS.map((op) => `the kernel does not own ${op}`), 'the engine cannot note the environment of a pass', 'the selection does not come from the kernel']);
  }, 60_000);
});

// Lane 2: a comparison of the selection with the full suite says something only when the selection really chose.
// The files UKit's own test runner loads must not make every change select everything, the harness stops at a plan that
// chose nothing, and the gate does not count such a comparison as a detection.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildGraph, checkCriteria, commitImpactCheckpoint, forwardClosure, loadIndex, planWithUve, recordEnvironment, rulesHash } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { runBlindSelection, vacuousPlan } from '../../../scripts/bench/uve-shadow-select.mjs';
import * as uve from '../../../template_project/.claude/ukit/index/uve.mjs';
import { goodResults } from '../../helpers/uveGateLedger.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url)); const REFRESH = path.join(ROOT, 'template_project/.claude/ukit/index/refresh-index.mjs');
const NAMES = ['HOME', 'USERPROFILE', 'UKIT_NATIVE', 'UKIT_NATIVE_BIN']; const had = Object.fromEntries(NAMES.map((k) => [k, process.env[k]])); let base;
const runner = { name: 'vitest' }; const bin = resolveHostBinary();
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-chooses-')); const home = path.join(base, 'home'); fs.mkdirSync(home); Object.assign(process.env, { HOME: home, USERPROFILE: home, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: bin ?? 'none' }); });
afterAll(() => { for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(base, { recursive: true, force: true }); });

/** A small project that is tested with the configuration and setup files of this repository. */
function project(name) {
  const root = path.join(base, name); const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  const refresh = () => { const r = spawnSync(process.execPath, [REFRESH, '--root', root], { encoding: 'utf8', timeout: 60_000 }); if (r.status !== 0) throw new Error(r.stderr); };
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', timeout: 30_000 });
  const own = ['vitest.config.js', ...fs.readdirSync(path.join(ROOT, 'tests/setup')).filter((f) => f.endsWith('.mjs')).map((f) => `tests/setup/${f}`), 'tests/helpers/testHomeIsolation.mjs', 'tests/helpers/testPythonSite.mjs',
    ...fs.readdirSync(path.join(ROOT, 'tests/python')).filter((f) => f.endsWith('.mjs')).map((f) => `tests/python/${f}`), 'scripts/release/heavy-first.mjs', 'scripts/release/progress-reporter.mjs', 'scripts/release/test-run-reaper.mjs'];
  for (const f of own) put(f, fs.readFileSync(path.join(ROOT, f), 'utf8'));
  put('package.json', '{"name":"p","type":"module"}\n'); put('src/a.js', 'export const a = 1;\n'); put('src/b.js', 'export const b = 1;\n');
  const universe = ['a', 'b'].map((n) => { put(`tests/${n}.test.js`, `import { expect, it } from 'vitest';\nimport { ${n} } from '../src/${n}.js';\nit('${n}', () => { expect(${n}).toBe(1); });\n`); return `tests/${n}.test.js`; });
  git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x'); git('add', '-A'); git('commit', '-qm', 'base'); refresh();
  return { root, universe, put, refresh };
}

describe('comparisons in which the selection chose', () => {
  it.runIf(bin)('UVE-P2 L123 L575 a source edit in a project with the test setup of this repository selects only the tests that depend on it', async () => {
    const p = project('own'); const warm = await planWithUve({ root: p.root, universe: p.universe, changed: [], runner, semanticEnabled: false });
    recordEnvironment(p.root, p.universe, { runner }); expect(await commitImpactCheckpoint(warm)).toMatchObject({ committed: true });
    p.put('src/a.js', 'export const a = 2;\n'); p.refresh(); const plan = await runBlindSelection(uve, { root: p.root, universe: p.universe, changed: ['src/a.js'] });
    expect(plan.forcedAll).toBe(null); expect(plan.authority).toBe('native-impact');
    expect(Object.fromEntries(Object.entries(plan.files).map(([f, r]) => [f, r.status]))).toEqual({ 'tests/a.test.js': 'required', 'tests/b.test.js': 'unaffected' });
    expect(vacuousPlan({ category: 'function' }, plan)).toBe(null);
    const graph = buildGraph(p.root, loadIndex(p.root)); expect(forwardClosure(graph, 'vitest.config.js').has('scripts/release/heavy-first.mjs')).toBe(true); // the setup under test is the real one
  }, 60_000);

  it('UVE-P2 L575 the harness stops at an edit of ordinary source that selects every test, and names the reason', () => {
    const all = { forcedAll: ['shared-input-uncertain: x'], files: { 'tests/a.test.js': { status: 'required', reasons: ['x'] }, 'tests/b.test.js': { status: 'required', reasons: ['x'] } } };
    for (const category of ['function', 'module', 'shared-core']) expect(vacuousPlan({ category }, all)).toMatch(/shared-input-uncertain: x.*vacuous/);
    expect(vacuousPlan({ category: 'function' }, { ...all, forcedAll: null, files: { ...all.files, 'tests/b.test.js': { status: 'unaffected' } } })).toBe(null);
    for (const category of ['test-discovery-config', 'contract', 'fixture']) expect(vacuousPlan({ category }, all)).toBe(null); // these may rightly run everything
    const harness = fs.readFileSync(path.join(ROOT, 'scripts/bench/uve-shadow.mjs'), 'utf8'); const at = (s) => { const i = harness.indexOf(s); expect(i, s).toBeGreaterThan(0); return i; };
    expect(at('uve.recordEnvironment(scratch')).toBeLessThan(at('uve.commitImpactCheckpoint(warm)')); expect(at('vacuousPlan(m, plan)')).toBeLessThan(at('const run = runVitest(DIRS, `m${m.id}`)'));
  });

  it('UVE-P2 L575 comparisons that ran everything do not count as detections: the gate stays closed on them alone', () => {
    const check = (results) => checkCriteria([{ id: 'e', rec: { schema: 2, kind: 'uve-shadow', platform: uve.prebuildKey(), rulesHash: rulesHash(), missRule: uve.SHADOW_MISS_RULE, snapshot: { head: 'a'.repeat(40), tree: 'b'.repeat(40), clean: true }, universe: 100, results } }], { nativeOk: true });
    expect(check(goodResults())).toMatchObject({ open: true }); const forced = (r) => ({ ...r, selected: r.universe, forcedAll: ['shared-input-uncertain: x'] });
    const none = check(goodResults().map(forced)); expect(none.open).toBe(false); expect(none.reasons).toEqual([expect.stringMatching(/^only 0 comparison\(s\) where a test failed and the plan chose tests/)]);
    let left = 4; expect(check(goodResults().map((r) => (r.detected && left-- > 0 ? r : forced(r)))).open).toBe(false);
    left = 5; expect(check(goodResults().map((r) => (r.detected && left-- > 0 ? r : forced(r)))).open).toBe(true);
  });
});

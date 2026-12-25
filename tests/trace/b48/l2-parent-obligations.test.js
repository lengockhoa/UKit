// @test-size large
// The obligations a heading of UVE part 2 carries itself: the invariant, the full list of environment failures, the threat model,
// the areas that must have tests, and the published speed figures. 9 cases, one small project, no network beyond a closed local port.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertInvariant, buildPlan, evaluateGate, readGate, STATUSES } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { missingNeeds, runPreflight } from '../../../template_project/.claude/ukit/index/uve-preflight.mjs';
import { nativePlatformKey, resolveNativeBackend } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { selectPrunable, TMP_MIN_AGE_MS } from '../../../scripts/release/tmp-preflight.mjs';
import { listCoreFiles } from '../../../scripts/release/run-core-batch.mjs';
import { BASIC, makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';
import { goodResults, writeShadow } from '../../helpers/uveGateLedger.mjs';
import { REPO } from './l2-project.mjs';

const ENGINE = path.join(REPO, 'template_project', '.claude', 'ukit', 'index');
const text = (...f) => fs.readFileSync(path.join(REPO, ...f), 'utf8');
const data = (...f) => JSON.parse(text('docs', 'release', ...f));
const open = []; afterAll(() => { for (const p of open) p.cleanup(); });
const make = (files) => { const p = makeProject(files); open.push(p); return p; };

describe('UVE part 2: the explicit invariant', () => {
  it('UVE-P2:L022 the invariant is written down, holds for a real plan, and any way of breaking it throws', () => {
    expect(text('docs', 'release', 'uve.md')).toMatch(/## Invariant\s+Every test file the runner lists gets exactly one status: `executed`, `cached`, `unaffected` or `required`\./);
    const p = make(BASIC); const universe = universeOf(p.root); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const plan = buildPlan({ root: p.root, universe, changed: ['src/leaf.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(universe) });
    const c = assertInvariant(universe, plan.files); expect([...STATUSES].sort()).toEqual(['cached', 'executed', 'required', 'unaffected']);
    expect(c.executed + c.cached + c.unaffected + c.required).toBe(universe.length); expect([c.required > 0, c.unaffected > 0]).toEqual([true, true]);
    const [first, ...rest] = universe; const without = Object.fromEntries(rest.map((f) => [f, plan.files[f]]));
    for (const broken of [without, { ...plan.files, 'tests/unknown.test.js': { status: 'required' } }, { ...plan.files, [first]: { status: 'skipped' } }, { ...without, 'tests/unknown.test.js': { status: 'required' } }]) expect(() => assertInvariant(universe, broken)).toThrow(/^UVE invariant broken: universe=4 sum=/);
  });
  it('UVE-P2:L022 the planner and the runner both pass through the invariant before they report', () => {
    const body = (f, name) => { const s = fs.readFileSync(path.join(ENGINE, f), 'utf8'); const at = s.indexOf(`function ${name}(`); expect(at, name).toBeGreaterThan(0); return s.slice(at, s.indexOf('\n}\n', at)); };
    expect(body('uve.mjs', 'buildPlan')).toContain('assertInvariant('); expect(body('uve.mjs', 'applyRanker')).toContain('assertInvariant(');
    expect(body('test-batches.mjs', 'uveChanged')).toContain('plan.counts = uve.assertInvariant(universe, plan.files);');
  });
});

describe('UVE part 2: environment failures, threats and areas', () => {
  let port;
  beforeAll(async () => { const s = net.createServer(); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); port = s.address().port; await new Promise((ok) => s.close(ok)); });

  it('UVE-P2:L307 all twelve known classes of environment failure are built for real and found, and the healthy project shows none', () => {
    const token = ['{', '{ project.name }', '}'].join('');
    const start = () => { const p = make({ 'package.json': '{"name":"env"}', 'tests/a.test.js': '// a\n', 'node_modules/vitest/package.json': '{"name":"vitest","version":"2.0.0"}', '.ukit/storage/config.json': '{}' }); p.at = (...f) => path.join(p.root, ...f); return p; };
    const ids = (r) => [...r.failures, ...r.warnings].map((x) => x.id);
    const look = (p, o = {}) => ids(runPreflight(p.root, { framework: 'vitest', ...o }));
    const bin = (name, manifest) => { const p = start(); const file = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'; if (manifest) { p.write(`${name}/${file}`, 'x'); p.write(`${name}/manifest.json`, JSON.stringify(manifest)); } else fs.mkdirSync(p.at(name)); return p.at(name); };
    const calm = start(); expect(look(calm, { index: true }).filter((x) => x !== 'root-in-tmp')).toEqual([]);
    const found = {
      'missing managed configuration mirror': () => { const p = start(); p.write('.claude/ukit/.ukit/install.json', JSON.stringify({ managedHashes: { '.claude/ukit/index/uve.mjs': 'x' } })); return look(p).includes('engine-missing'); },
      'nested copied source directory': () => { const p = start(); for (const f of ['package.json', 'tests/a.test.js']) p.write(`copy/${f}`, fs.readFileSync(p.at(f), 'utf8')); return look(p).includes('nested-source-copy'); },
      'incorrect worktree location': () => process.platform === 'win32' || ids(runPreflight('/tmp')).includes('root-in-tmp'),
      'missing test index': () => { const p = start(); p.write('.cache/index/meta.json', '{'); fs.mkdirSync(p.at('.cache/index/imports.json')); return look(p, { index: true }).includes('index-missing'); },
      'unexpanded managed configuration placeholders': () => { const p = start(); p.write('vitest.config.js', `export default { test: { name: '${token}' } };\n`); return look(p).includes('config-placeholder'); },
      'missing generated files': () => { const p = start(); look(p, { index: true }); fs.rmSync(p.at('.cache/index/files.json')); const r = runPreflight(p.root, { framework: 'vitest', index: true }); return r.regenerated.includes('.cache/index/files.json') && fs.existsSync(p.at('.cache/index/files.json')); },
      'invalid dependency installation': () => { const p = start(); for (const [f, v] of [['package-lock.json', '1.0.0'], ['node_modules/.package-lock.json', '1.0.1']]) p.write(f, JSON.stringify({ packages: { 'node_modules/one': { version: v } } })); return look(p).includes('dependencies-drift'); },
      'missing native executable': () => resolveNativeBackend({ env: {}, nativeDir: bin('none') }).reason === 'not-installed',
      'wrong package architecture': () => { const other = nativePlatformKey() === 'linux-x64-gnu' ? 'darwin-arm64' : 'linux-x64-gnu'; const p = start(); const r = runPreflight(p.root, { framework: 'vitest', nativeDir: bin('other', { protocol: 1, platform: other }) }); return [...r.failures, ...r.warnings].some((x) => x.id === 'native-invalid' && x.detail.startsWith('platform-mismatch')); },
      'inconsistent environment variables': () => { const p = start(); p.write('.ukit/storage/test-batches.json', '{"requires":{"env":["L2_ZONE=UTC"]}}'); return look(p, { env: { ...process.env, L2_ZONE: 'CET' } }).includes('need-missing') && !look(p, { env: { ...process.env, L2_ZONE: 'UTC' } }).includes('need-missing'); },
      'stale fixture state': () => { const now = Date.now(); return selectPrunable([{ name: 'ukit-old', mtimeMs: now - TMP_MIN_AGE_MS - 1 }, { name: 'ukit-new', mtimeMs: now }, { name: 'not-mine', mtimeMs: 0 }], { now }).join() === 'ukit-old'; },
      'missing service dependency': () => { const p = start(); p.write('.ukit/storage/test-batches.json', JSON.stringify({ needs: [{ kind: 'database', name: 'orders', tests: ['tests/'], check: { port: `127.0.0.1:${port}` } }] })); const [x] = missingNeeds(p.root, ['tests/a.test.js']); return x?.id === 'need-missing' && x.detail.includes('orders'); },
    };
    expect(Object.keys(found)).toHaveLength(12);
    expect(Object.entries(found).filter(([, build]) => !build()).map(([k]) => k)).toEqual([]);
  }, 60_000);

  it('UVE-P2:L468 the threat model covers all thirteen threats, and the code and the test it names for each one exist', () => {
    const rows = text('docs', 'release', 'uve-threat-model.md').split('\n').filter((l) => /^\| L4\d\d \|/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
    expect(rows.map((r) => r[1])).toEqual(['malicious repository content', 'prompt injection in source files', 'manipulated test metadata', 'fake test result files', 'cache poisoning', 'malicious package scripts', 'path traversal', 'symlink attacks', 'untrusted environment variables', 'secret exposure', 'test execution outside authorized scope', 'forged release evidence', 'cross-project cache contamination']);
    expect(rows.map((r) => r[0])).toEqual(rows.map((_, i) => `L${469 + i}`));
    for (const [id, , code, test, remains] of rows) {
      const named = [...code.matchAll(/`([\w./-]+\.mjs)#(\w+)`/g)]; expect(named.length, id).toBeGreaterThan(0);
      for (const [, f, name] of named) expect(fs.readFileSync(path.join(ENGINE, f), 'utf8'), `${id} ${f}`).toMatch(new RegExp(`(?:function|const) ${name}\\b`));
      const [, file, title] = /^`(tests\/[^#]+)#(.+)`$/.exec(test); const at = text(file).split('\n').filter((l) => /\bit(?:\.\w+\([^)]*\))?\(/.test(l) && l.includes(title));
      expect(at.length, `${id} ${title}`).toBe(1); expect(at[0], id).not.toMatch(/\bit\.(?:skip|todo)\b/); expect(remains.length, id).toBeGreaterThan(0);
    }
  });

  const AREAS = {
    'graph construction': 'tests/trace/b22/uveStatusAuthority.test.js', 'graph invalidation': 'tests/native/impactParity.js.test.js', 'cache identity': 'tests/index/uve/uveEvidence.test.js',
    'cache corruption': 'tests/index/uve/w191Selection.test.js', 'test classification': 'tests/index/uve/w181Classification.test.js', 'semantic impact validation': 'tests/index/uve/w191Selection.test.js',
    'LLM unavailability': 'tests/index/uve/w191Selection.test.js', 'predictive ranking fallback': 'tests/index/uve/w181RankFeatures.test.js', 'scheduler fairness': 'tests/trace/b23/laneBSlotScheduler.test.js',
    'resource budgets': 'tests/index/uve/uveResources.test.js', 'snapshot isolation': 'tests/index/uve/uveFullRunFrozenKeys.test.js', 'multi-agent concurrency': 'tests/index/uve/uveConcurrentRuns.test.js',
    'release DAG': 'tests/release/releaseDag.test.js', 'evidence invalidation': 'tests/index/uve/w55EvidenceReuse.test.js', 'npm package verification': 'tests/integration/w34PackedFidelity.test.js',
    'upgrade migration': 'tests/release/nativeImpactActivation.test.js', 'security boundaries': 'tests/index/uve/uveTrust.test.js',
  };
  it('UVE-P2:L518 all seventeen areas have a test file that the release suite runs and that passed in the recorded run', () => {
    expect(Object.keys(AREAS)).toHaveLength(17); const core = new Set(listCoreFiles(REPO)); expect(core.size).toBeGreaterThan(1000);
    const { files } = data('evidence', 'v5-b48-l2-suites.json');
    for (const [area, f] of Object.entries(AREAS)) { expect(core.has(f), `${area}: ${f}`).toBe(true); expect(files[f], `${area}: ${f}`).toMatchObject({ status: 'passed', failed: 0 }); expect(files[f].passed, area).toBeGreaterThan(0); }
  }, 150_000);
});

describe('UVE part 2: correctness before speed, and no figure without a record', () => {
  const doc = text('docs', 'release', 'uve.md').replace(/\s+/g, ' '); const ev = (f) => data('uve-evidence', f);
  const near = (value, shown, unit) => Math.abs(value - shown) <= unit / 2 + 1e-9; // the printed figure is the measured one, rounded
  it('UVE:019 the timing and benchmark figures in the UVE document are the recorded ones, with what they do not show', () => {
    const core = ev('core-2026-12-07.json'); const [, lo, hi, req, un, all, full] = /edit: ([\d.]+)-([\d.]+) s, (\d+) required \/ (\d+) unaffected of (\d+)\. `test-batches plan` \(collection only\): (\d+) s\. A full-suite run time was not measured\./.exec(doc).map(Number);
    expect([lo, hi]).toEqual([Math.min(...core.planChangedWallSeconds), Math.max(...core.planChangedWallSeconds)]); expect([req, un, all]).toEqual([core.planChangedResult.required, core.planChangedResult.unaffected, core.planChangedResult.discovered]); expect(near(core.fullPlanWallSeconds, full, 1)).toBe(true);
    const m = /(\d+)\/(\d+) faulty changes detected, (\d+) false greens, cost ratio ([\d.]+) vs select-all; end-to-end `run --changed` (\d+) runs \([^)]*\): p50 ([\d.]+) min, p95 = max ([\d.]+) min, index \+ plan ([\d.]+)–([\d.]+) s\. The 10-minute target is not met\./.exec(doc).map(Number);
    const { uve } = ev('benchmark/score-v1.json').summary; expect(m.slice(1, 4)).toEqual([uve.changeLevelDetection.k, uve.changeLevelDetection.n, uve.falseGreens]); expect(near(uve.meanCostRatio, m[4], 0.001)).toBe(true);
    const dir = path.join(REPO, 'docs/release/uve-evidence/benchmark/timing'); const runs = fs.readdirSync(dir).filter((f) => /^\d\d-.*\.json$/.test(f)).map((f) => ev(`benchmark/timing/${f}`)); expect(runs).toHaveLength(m[5]);
    const total = runs.map((r) => (r.indexMs + r.planMs + r.runWallMs) / 60_000).sort((a, b) => a - b); const prep = runs.map((r) => (r.indexMs + r.planMs) / 1000);
    expect([near((total[3] + total[4]) / 2, m[6], 0.1), near(total.at(-1), m[7], 0.1), near(Math.min(...prep), m[8], 0.1), near(Math.max(...prep), m[9], 0.1)]).toEqual([true, true, true, true]);
    expect(Math.min(...total)).toBeGreaterThan(10); // "not met" is what the records say
  });
  it('UVE:019 the recovery and measured-run figures are the recorded ones, and the runs without a record claim nothing', () => {
    const e = ev('recovery-2026-12-07.json').engines; const of = (k, name) => e[k].find((x) => x.scenario.startsWith(name)); const row = (key) => new RegExp(`\\| \\(${key}\\)[^|]*\\|([^|]*)\\|([^|]*)\\|`).exec(doc).slice(1);
    for (const [key, name, ms] of [['a', 'kill-all', (x) => x.recovery.wallMs], ['e', 'dead-owner', (x) => x.recovery.wallMs], ['b', 'delete-cache', (x) => x.recovery.wallMs], ['d', 'concurrent-writers', (x) => x.wallMs]]) row(key).forEach((cell, i) => expect(near(ms(of(['js', 'native'][i], name)), Number(/(\d+) ms/.exec(cell)[1]), 1), `${key} ${cell}`).toBe(true));
    row('c').forEach((cell, i) => { const w = of(['js', 'native'][i], 'corrupt').results; expect([w.length, w.every((x) => x.detected && x.rebuiltConsistent)]).toEqual([4, true]); const [, a, b] = /(\d+)-(\d+) ms/.exec(cell).map(Number); expect([near(Math.min(...w.map((x) => x.wallMs)), a, 1), near(Math.max(...w.map((x) => x.wallMs)), b, 1)], cell).toEqual([true, true]); });
    const stale = ev('recovery-stale-lock-native-2026-12-07.json').engines.native.find((x) => x.scenario.startsWith('kill-all')); const [, s, n, files] = /measured ([\d.]+) s, (\d+) attempts, native, (\d+) files/.exec(doc).map(Number); expect([near(stale.recovery.wallMs / 1000, s, 0.01), stale.recovery.attempts, stale.filesCount]).toEqual([true, n, files]); expect(doc).not.toMatch(/10\.01 s/);
    const run = ev('measured-run-2026-12-10.json'); const [one, two] = run.runs.map((r) => r.wallSeconds.real);
    for (const shown of [`${Math.round(one)} s wall`, `${Math.round(two)} s wall (-${((1 - two / one) * 100).toFixed(1)}%)`, `**${run.result.filesSkippedProvenUnaffected} of ${run.runs[1].universe} files unaffected`, `${run.result.testsPassed[0]} passed`, `${run.result.testsPassed[1]} passed`, 'one sample per side on one machine', 'one run per scenario, so indicative only']) expect(doc).toContain(shown);
    const plan = doc.slice(doc.indexOf('## 5.1.1 release:verify scheduling')); expect(plan.slice(0, plan.indexOf(' ## ', 5))).toMatch(/these are NOT full-suite times.*No raw record of these runs was kept, so the table is history and not a claim about speed\..*no speedup is claimed/);
  });
  it('UVE:019 no other sentence of the document gives a time or a saving than the ones checked here', () => {
    const lines = text('docs', 'release', 'uve.md').split('\n'); let section = '';
    const loose = lines.filter((l) => { if (/^## /.test(l)) section = l; return /(?:\d (?:s|min)\b(?! (?:age|timeout))|-\d+(?:\.\d+)?%|\d[x×] faster)/.test(l) && !/^## (?:Timings|Recovery bench|5\.1\.1 release|The whole corpus of the released version)/.test(section); });
    expect(loose.filter((l) => !/1829 s wall|1464 s wall/.test(l))).toEqual([]);
    // the corpus section: every time in it is the length of a recorded run, passed or failed
    const corpus = data('evidence', 'v5-b48-l7-corpus-warm.json'); const held = [...corpus.runs, ...corpus.failedRuns].map((r) => (r.wallMs / 60_000).toFixed(1));
    const part = lines.join('\n').split('\n## ').find((x) => x.startsWith('The whole corpus of the released version')); const said = [...part.matchAll(/(\d+\.\d+) min\b/g)].map((m) => m[1]);
    expect([...said].sort()).toEqual([...held].sort()); expect(part).not.toMatch(/\d[x×] faster|-\d+(?:\.\d+)?%/);
  });
  it('UVE:019 correctness decides, not speed: one missed failure closes the gate however much time the selection saves', async () => {
    const p = make({ 'package.json': '{"name":"gate"}' }); const home = path.join(p.root, 'home'); fs.mkdirSync(home); const had = ['HOME', 'USERPROFILE'].map((k) => [k, process.env[k]]); for (const [k] of had) process.env[k] = home;
    try {
      const fast = goodResults().map((r) => ({ ...r, selected: 1 })); writeShadow(p.root, fast); expect((await evaluateGate(p.root, { nativeProbe: async () => true })).open).toBe(true); expect(readGate(p.root).open).toBe(true);
      const i = fast.findIndex((r) => r.detected); const missed = fast.map((r, k) => (k === i ? { ...r, falseNegatives: ['tests/a.test.js'], failingTests: ['tests/a.test.js'] } : r));
      writeShadow(p.root, missed); expect((await evaluateGate(p.root, { nativeProbe: async () => true })).open).toBe(false); expect(readGate(p.root).open).toBe(false);
    } finally { for (const [k, v] of had) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
});

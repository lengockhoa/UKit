// @test-size heavy
// b48 lane 5: a second session continues real work on this repository from what the installed UKit recorded. The work is
// UKit's own caller inventory, native parity, prebuild matrix, profiling and cleanup checks in a disposable copy: session one
// proves some of them, session two is given nothing but the project and finishes the rest without repeating the first.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { REPO, mkBase, packPrefix, repoCopy, ukit, write } from './l5-installed.js';
import { prebuildKeyFor } from '../../../src/native/prebuilds.js';

const prebuilt = prebuildKeyFor() && fs.existsSync(path.join(REPO, 'prebuilds', prebuildKeyFor())) && process.platform !== 'win32';
const CORE = 'template_project/.claude/ukit/index/lib/index-core.mjs';
const callers = (f) => `node .claude/ukit/index/resolve-context.mjs --target ${f} callers | grep ^callers`;
const suite = (...names) => `npx vitest run ${names.map((n) => `tests/${n}.test.js`).join(' ')}`;
let base; let prefix; let root; let n = 0;
beforeAll(() => { base = mkBase('cont'); prefix = packPrefix(base); root = repoCopy(base, 'repo', prefix); }, 400_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

/**
 * cells: [what, command, inputs, what its output must show]. Session one proves all but the last; `change` then alters an
 * input of the first cell, so that its finding (and no other) has to be taken again, and `after` is what the new run shows.
 */
function handOver(title, cells, { change, after }) {
  const mission = (session, ...args) => { const r = ukit(prefix, root, ['mission', '--session', session, ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  fs.rmSync(path.join(root, '.ukit/storage/mission'), { recursive: true, force: true });
  const [one, two] = [`one-${n += 1}`, `two-${n}`];
  const close = () => closeCheck({ mission: (_, a) => mission(two, ...a) }, root);
  const runs = () => events(root, 'verify.run').map((e) => e.data);
  const prove = (session, id, command, inputs) => mission(session, 'verify', id.replace('R-', 'AC-'), 'test', command, '--run', '--files', inputs.join(','));
  expect(mission(one, 'capture', cells.map(([what, command]) => `- Check ${what} with \`${command}\``).join('\n')).code).toBe(0);
  write(root, '.ukit/plan-l5.json', JSON.stringify({ objective: title, milestones: cells.map(([what], i) => ({ id: `M${i + 1}`, title: what })) }));
  expect(mission(one, 'plan', 'set', '.ukit/plan-l5.json').code).toBe(0);
  const ids = close().unverified.map((u) => u.id); expect(ids).toHaveLength(cells.length);
  cells.slice(0, -1).forEach(([, command, inputs, shows], i) => {
    const r = prove(one, ids[i], command, inputs); expect(r.code, `${command}\n${r.out}`).toBe(0);
    expect(runs().at(-1).observed.output, command).toMatch(shows);
    expect(mission(one, 'plan', 'milestone', `M${i + 1}`, 'done').code).toBe(0);
  });
  // Session two: a new process with its own session id. What is left, and how to do it, comes from the record alone.
  const open = cells.at(-1); const told = mission(two, 'restore').out;
  expect(told).toContain(title); expect(told).toContain(`M${cells.length}`);
  const left = close().unverified; expect(left.map((u) => u.id)).toEqual([ids.at(-1)]);
  const command = /`(.+)`/.exec(JSON.parse(mission(two, 'detail', left[0].id).out).text)?.[1]; expect(command).toBe(open[1]);
  expect(prove(two, left[0].id, command, open[2]).code).toBe(0);
  expect(runs().at(-1).observed.output).toMatch(open[3]);
  expect(close()).toMatchObject({ verdict: 'closable', stale: [] });
  expect(runs().map((r) => r.command)).toEqual(cells.map((c) => c[1])); // every check ran once: the earlier findings were reused
  // An input of one finding changes: that finding is taken again and reports the change, the others stand.
  edit(root, change[0], [change[1], change[2]]);
  try {
    const stale = close(); expect(stale.verdict).toBe('not-closable');
    expect(stale.stale.map((s) => s.files)).toEqual(cells.filter((c) => c[2].includes(change[0])).map(() => [change[0]]));
    const again = prove(two, ids[0], cells[0][1], cells[0][2]); const seen = runs().at(-1);
    expect(seen.observed.output).toMatch(after.shows); expect(again.code === 0).toBe(!after.fails);
    expect(close().verdict).toBe(after.fails ? 'not-closable' : 'closable');
  } finally { edit(root, change[0], [change[2], change[1]]); }
  expect(runs()).toHaveLength(cells.length + 1);
}

describe('b48 l5: another session continues from the recorded state', () => {
  it('V5-13:054 the caller and ownership inventory of commands, runtime, hooks, adapters, generated assets and tests', () => {
    const cells = [
      ['the callers of a command', callers('src/cli/commands/diff.js'), ['src/cli/commands/diff.js', 'src/cli/index.js'], /src\/cli\/index\.js/],
      ['the callers of a runtime module', callers('template_project/.claude/ukit/index/lib/native.mjs'), ['template_project/.claude/ukit/index/lib/native.mjs'], /index-core\.mjs/],
      ['the callers of what a hook runs', callers('template_project/.claude/ukit/runtime/mission/hooks.mjs'), ['template_project/.claude/ukit/runtime/mission/hooks.mjs'], /hooks\/sol-review-gate\.mjs/],
      ['the callers of a host adapter', callers('src/core/codexPlugin.js'), ['src/core/codexPlugin.js'], /src\//],
      ['the callers of the renderer of generated assets', callers('src/render/renderTemplate.js'), ['src/render/renderTemplate.js'], /src\//],
      ['the callers of a test helper', callers('tests/native/helpers/hostBinary.js'), ['tests/native/helpers/hostBinary.js'], /scripts\/native\/bench-impact\.mjs/],
    ];
    handOver('Caller and ownership inventory', cells, { change: ['src/cli/index.js', "from './commands/diff.js'", "from './commands/diff-gone.js'"], after: { shows: /^callers: (?!.*src\/cli\/index\.js)/ } });
  }, 400_000);

  it.skipIf(!prebuilt)('V5-13:176 V5-16:158 the native replacement: parity, the rewired caller and the retirement of superseded files', () => {
    handOver('Native replacement and its callers', [
      ['that native and JavaScript stripping agree', suite('native/nativeStrip', 'native/nativeAdoptionParity'), [CORE], /12 passed/],
      ['that the index build calls the native backend', suite('native/w141NativeCaller', 'native/nativeHash'), [CORE.replace('index-core', 'native')], /11 passed/],
      ['that superseded managed files are retired', suite('core/w34ManagedRetirement', 'core/w61ManagedPruneRecovery'), ['src/core/runInstallPipeline.js'], /Tests\s+\d+ passed/],
    ], { change: [CORE, 'export function stripCommentsStringAware(content) {', 'export function stripCommentsStringAware(content) { return content;'], after: { shows: /failed/, fails: true } });
  }, 400_000);

  it.skipIf(!prebuilt)('V5-16:115 V5-15:219 the profiling work: the profile of the index build, the measured operations and the whole workflow', () => {
    const BUILD = 'template_project/.claude/ukit/index/build-index.mjs';
    handOver('End-to-end hotspot profiling', [
      ['where the index build spends its time', `node --cpu-prof --cpu-prof-dir .ukit/prof ${BUILD} --root . && ls .ukit/prof`, [BUILD, CORE], /CPU\..*\.cpuprofile/],
      ['that the measured operations agree with JavaScript', suite('native/w141NativeBench'), ['scripts/native/bench-strip.mjs'], /5 passed/],
      ['the whole build and query workflow on both backends', 'node scripts/native/bench-e2e.mjs . --runs 1', ['scripts/native/bench-e2e.mjs'], /mismatches: 0/],
    ], { change: [CORE, 'export async function discoverProjectFiles(', "throw new Error('changed input');\nexport async function discoverProjectFiles("], after: { shows: /index-core\.mjs:\d+/, fails: true } });
  }, 400_000);

  it('V5-16:176 the prebuilt matrix: manifest, installation per target and packaging', () => {
    const SUMS = 'prebuilds/SHA256SUMS'; const line = fs.readFileSync(path.join(REPO, SUMS), 'utf8').split('\n')[0];
    handOver('Prebuilt npm matrix', [
      ['the manifest and the binary of every target', suite('native/w101PrebuildMatrix'), ['prebuilds/manifest.json', SUMS], /15 passed/],
      ['what every host receives', suite('native/w183Distribution'), ['src/native/prebuilds.js'], /8 passed/],
      ['what the package carries', suite('native/prebuildsPackaging'), ['package.json'], /7 passed/],
    ], { change: [SUMS, line, `${line}x`], after: { shows: /failed/, fails: true } });
  }, 400_000);

  it.skipIf(!prebuilt)('V5-13:219 V5-16:219 the cleanup, the native tests, their harness and the batch scheduling', () => {
    handOver('Cleanup and native test runs', [
      ['that cleanup removes only unmodified managed files', suite('core/pruneHashGate', 'core/skillTombstones'), ['src/core/runInstallPipeline.js'], /16 passed/],
      ['that the native tests give the same result twice', `${suite('native/nativeHash')} && ${suite('native/nativeHash')}`, [CORE], /8 passed/],
      ['the bench harness', suite('native/w141NativeBench'), ['scripts/native/bench-strip.mjs'], /5 passed/],
      ['the same tests through the batch runner', 'node .claude/ukit/index/test-batches.mjs run -- tests/core/pruneHashGate.test.js tests/native/nativeHash.test.js', ['.claude/ukit/index/test-batches.mjs'], /passed 12 · failed 0 · error 0/],
    ], { change: ['src/core/runInstallPipeline.js', "keptModified: [] };\n  if (installMetaData?.tool !== 'ukit') {", "keptModified: [] };\n  if (installMetaData?.tool === 'ukit') {"], after: { shows: /\d+ failed/, fails: true } });
  }, 400_000);
});

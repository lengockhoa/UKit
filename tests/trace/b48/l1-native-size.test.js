// @test-size large
// b48 lane 1: the installed index build takes the native path where it was measured to pay, and JavaScript elsewhere.
// The rule is judged against docs/release/evidence/v5-b48-l1-native-size.json (raw samples from l1-native-size.mjs); no case here
// asserts a winner on its own timing. The installed cases check what the shipped choice does and says on small and large projects.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NATIVE_SIZE_RULE, chooseNativeForSize } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { PROJECTS, TOLERANCE, median, summarize } from './l1-native-size.mjs';
import { REPO, project, readJson, write } from './l5-installed.js';
import { LARGE, available, base, bin, index, prefix, setup, source, teardown } from './l5-installed-native.js';

const E = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l1-native-size.json'));
const doc = fs.readFileSync(path.join(REPO, 'docs/release/v5-16-native-boundary.md'), 'utf8');
const OPS = ['discover', 'hash', 'strip', 'grep'];
const NAMES = PROJECTS.map(([kind, n]) => `${kind}${n}`);
const sizeFor = (op, p) => (op === 'discover' || op === 'hash' ? { files: p.files } : { files: p.files, bytes: p.kb * 1024 });
/** What following `choose` costs over the better path, at each recorded size of each batch. */
const losses = (choose) => E.ops.projects.flatMap((p) => OPS.map((op) => { const m = p.medians[op]; const native = choose(op, sizeFor(op, p)); return { at: `${op} ${p.name}`, ms: (native ? m.native : m.js) - Math.min(m.js, m.native), best: Math.min(m.js, m.native) }; }));
const tooDear = (choose) => losses(choose).filter((l) => l.ms > Math.max(12, l.best * 0.1)).map((l) => l.at);
const shipped = (op, size) => chooseNativeForSize(op, size, { env: {} }).native;

describe('b48 l1: the size rule against the recorded measurement', () => {
  it('V5-16:018 V5-13:018 V5-15:018 V5-16:155 at every recorded size each batch goes the cheaper way, which neither "always native" nor "always JavaScript" does', () => {
    expect(E.ops.projects.map((p) => p.name)).toEqual(NAMES);
    for (const p of E.ops.projects) for (const op of OPS) expect(p.medians[op]).toEqual({ js: median(p.ops[op].js), native: median(p.ops[op].native) });
    expect(tooDear(shipped)).toEqual([]);
    expect(tooDear(() => true).length).toBeGreaterThan(0); expect(tooDear(() => false).length).toBeGreaterThan(0);
    // each batch is decided on its own: both answers occur for each of them
    for (const op of OPS) expect(new Set(E.ops.projects.map((p) => shipped(op, sizeFor(op, p)))).size, op).toBe(2);
  });

  it('V5-16:234 V5-13:173 the earlier "native everywhere" decision was taken again for small projects: whole builds, raw samples, one tolerance fixed in the driver', () => {
    expect(E.run.tolerance).toEqual({ ...TOLERANCE }); expect(E.run.projects.map((p) => p.name)).toEqual(NAMES);
    for (const p of E.run.projects) {
      expect(p.summary, p.name).toEqual(summarize(p.samples)); expect(p.summary.rounds).toBeGreaterThanOrEqual(9);
      expect(p.summary, p.name).toMatchObject({ sameIndex: true, withinTolerance: true });
      const m = p.summary.medians; expect(doc).toContain(`| ${p.name.replace(/\d+/, '')} | ${p.files} | ${p.kb} KB | ${m.js.wallMs} ms | ${m.native.wallMs} ms | ${m.chosen.wallMs} ms |`);
    }
    const slowerOn = E.run.projects.filter((p) => p.summary.medians.native.wallMs > p.summary.medians.js.wallMs * 1.1).map((p) => p.files);
    expect(slowerOn.length).toBeGreaterThan(0); // the finding that reopened the decision: native everywhere costs small projects more than 10 %
    expect(Math.max(...slowerOn)).toBeLessThan(NATIVE_SIZE_RULE.discover.minFiles); // and only projects below the size where the rule starts native
    expect(doc).toContain(`${NATIVE_SIZE_RULE.discover.minFiles} files`); expect(doc).toContain(`${NATIVE_SIZE_RULE.strip.minBytes / 1024} KB`); expect(doc).toContain(`${NATIVE_SIZE_RULE.grep.minFiles} files`);
  });
});

describe('b48 l1: the order of the work', () => {
  it('V5-16:034 the installed index build, a normal caller, was observed working on both paths before its boundary was changed', () => {
    const before = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-native-ab.json')); const { cold } = before.fresh;
    expect(before.candidate.package).toMatch(/^5\.2\.84 \(npm pack, installed by npm/); expect(cold.script).toBe('build-index.mjs'); expect(cold.summary.sameIndex).toBe(true); expect(new Set(cold.samples.map((x) => x.index)).size).toBe(1);
    expect(new Set(cold.samples.map((x) => x.mode))).toEqual(new Set(['js', 'native'])); expect(Date.parse(cold.startedAt)).toBeLessThan(Math.min(Date.parse(E.run.startedAt), Date.parse(E.ops.startedAt)));
    // the version observed had no size rule; the changed one answers by size
    expect(doc).toContain('That version (5.2.84) used native at every size'); expect([shipped('discover', { files: 26 }), shipped('discover', { files: 5799 })]).toEqual([false, true]);
  });
});

describe('b48 l1: the choice itself', () => {
  const at = (op, files, bytes, env = {}) => { const c = chooseNativeForSize(op, { files, bytes }, { env }); return [c.native, c.reason]; };
  it('an override wins at every size, an unknown size keeps native, and an empty batch never starts a process', () => {
    expect([at('hash', 5), at('hash', 5, null, { UKIT_NATIVE: '1' }), at('hash', 5, null, { UKIT_NATIVE_BIN: 'x' })]).toEqual([[false, 'below-native-size'], [true, 'override'], [true, 'override']]);
    expect([at('hash', 9999), at('hash', 9999, null, { UKIT_NATIVE: '0' }), at('hash', 9999, null, { UKIT_NATIVE: 'off', UKIT_NATIVE_BIN: 'x' })]).toEqual([[true, 'large-enough'], [false, 'disabled'], [false, 'disabled']]);
    expect([at('discover', null), at('strip', 0, 0)]).toEqual([[true, 'size-unknown'], [false, 'below-native-size']]);
  });
  it('text batches also need real file sizes: many tiny files stay in JavaScript', () => {
    expect([at('strip', 100, 1024 * 1024), at('strip', 6000, 6000 * 1024), at('strip', 50, 256 * 1024)].map((x) => x[0])).toEqual([true, false, false]);
    expect([at('grep', 700, 700 * 9000), at('grep', 6000, 6000 * 1024), at('grep', 100, 100 * 9000)].map((x) => x[0])).toEqual([true, false, false]);
  });
});

describe.skipIf(!available)('b48 l1: the installed commands', () => {
  let small;
  beforeAll(() => { setup(); const files = { 'package.json': '{"name":"small","type":"module"}' }; for (let i = 0; i < 10; i += 1) files[`src/m${i}.js`] = source(i); small = project(base, 'small', files, prefix); }, 240_000);
  afterAll(teardown);
  const backend = (r) => /^backend: (.*)$/m.exec(r.out)?.[1] ?? '';

  it('V5-16:002 V5-16:321 the installed index build starts native on a large project, no process on a small one, and says why; the index is the same either way', () => {
    const big = index('build-index.mjs'); expect(big.ops).toEqual(['discover', 'handshake', 'strip']); expect(new Set(big.log.filter((l) => l.start).map((l) => fs.realpathSync(l.cmd)))).toEqual(new Set([fs.realpathSync(bin)]));
    expect(backend(big)).toMatch(/discover=native \(large-enough \d+ files\).*strip=native \(large-enough \d+ files \d+ KB\)/);
    const lean = index('build-index.mjs', { dir: small }); expect([lean.code, lean.ops]).toEqual([0, []]);
    expect(backend(lean)).toMatch(/discover=js \(below-native-size \d+ files\).*strip=js \(below-native-size \d+ files \d+ KB\)/);
    const forced = index('build-index.mjs', { dir: small, env: { UKIT_NATIVE: '1' } }); expect(forced.ops).toEqual(['discover', 'handshake', 'strip']); expect(backend(forced)).toContain('discover=native (override');
    const off = index('build-index.mjs', { env: { UKIT_NATIVE: '0' } }); expect(off.ops).toEqual([]); expect(backend(off)).toContain('discover=js (disabled');
    expect(forced.content).toEqual(lean.content); expect(off.content).toEqual(big.content);
    const refreshed = index('refresh-index.mjs', { dir: small }); expect([refreshed.ops, refreshed.content]).toEqual([[], lean.content]); expect(backend(refreshed)).toContain('below-native-size');
  }, 90_000);

  it('the project size is read without a process: from the last index, else the git index, else a walk', () => {
    const count = (script = 'build-index.mjs') => { const r = spawnSync(process.execPath, [path.join(small, '.claude/ukit/index', script)], { cwd: small, env: { ...prefix.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, encoding: 'utf8' }); return Number(/discover=\w+ \(\S+ (\d+) files\)/.exec(r.stdout)?.[1]); };
    const meta = path.join(small, '.cache/index/meta.json'); fs.rmSync(path.join(small, '.cache/index'), { recursive: true, force: true });
    const walked = count(); expect(walked).toBeGreaterThanOrEqual(10); expect(walked).toBeLessThan(LARGE); // nothing tracked yet
    fs.rmSync(path.join(small, '.cache/index'), { recursive: true, force: true });
    for (let i = 0; i < 3; i += 1) write(small, `notes/n${i}.txt`, 'x'); spawnSync('git', ['add', 'notes', 'src/m0.js'], { cwd: small });
    expect(count()).toBe(4); // the header of the git index
    const known = readJson(path.join(path.dirname(meta), 'files.json')).items.length; expect(known).not.toBe(4); expect(count()).toBe(known); // the list of the last build
    // The freshness check of a refresh takes the number the last build noted.
    const m = readJson(meta); m.artifactItemCounts['files.json'] = 77; fs.writeFileSync(meta, JSON.stringify(m)); write(small, 'src/later.js', 'export const later = 1;\n'); expect(count('refresh-index.mjs')).toBe(77);
  }, 60_000);
});

// Lane 1: two worktrees of one repository are one project to the evidence store, and two sessions build one index. Real git worktrees,
// the shipped planner, recorder and index command, the built program.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildCodeIndex, inspectIndexStaleness } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { getNativeCapabilities } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { buildPlan, evidenceDir, keepProjectId, otherWorktrees, projectId, recordEnvironment, recordEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { BASIC, makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN = resolveHostBinary(); const able = (await getNativeCapabilities({ env: { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: BIN ?? 'none' } })).includes('select');
const NAMES = ['HOME', 'USERPROFILE', 'UKIT_NATIVE', 'UKIT_NATIVE_BIN']; const had = Object.fromEntries(NAMES.map((k) => [k, process.env[k]])); let home; const open = [];
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-home-')); Object.assign(process.env, { HOME: home, USERPROFILE: home, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: BIN ?? 'none' }); });
afterEach(() => { while (open.length) open.pop()(); });
afterAll(() => { for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(home, { recursive: true, force: true }); });

const RUNNER = { name: 'vitest', version: '3.0.0' }; const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((n) => `tests/${n}.test.js`);
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] });
function repo(prefix = '') {
  const p = makeProject(Object.fromEntries(Object.entries({ 'package.json': '{"type":"module"}\n', 'yarn.lock': 'a@1\n', 'vitest.config.js': 'export default {};\n', '.gitignore': '.ukit/\n.cache/\n', ...BASIC }).map(([k, v]) => [path.posix.join(prefix, k), v]))); open.push(() => p.cleanup());
  fs.rmSync(path.join(p.root, '.git'), { recursive: true, force: true }); git(p.root, 'init', '-q'); git(p.root, 'add', '-A'); git(p.root, 'commit', '-qm', 'one'); return { root: path.join(p.root, prefix), top: p.root, index: p.index };
}
const away = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-trees-')); open.push(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const worktree = (top, dir) => { git(top, 'worktree', 'add', '-q', '--detach', dir); return dir; };
const plan = (p, root) => { const universe = universeOf(root); return buildPlan({ root, universe, changed: ['src/leaf.js'], index: p.index(), lastEnv: null, runner: RUNNER, impact: nativeProvesAll(universe) }); };
const statuses = (pl) => Object.fromEntries(Object.entries(pl.files).map(([f, r]) => [f, r.status]));
function pass(p, root) { const pl = plan(p, root); const ran = Object.keys(pl.files).filter((f) => pl.files[f].status === 'required'); const ok = { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0 };
  expect(recordEvidence(root, pl, { runId: 'run-1', fileResults: Object.fromEntries(ran.map((f) => [f, ok])) }, ran, { runner: RUNNER, index: p.index() }).written).toBe(ran.length); }

describe('a worktree is the same project as its repository', () => {
  it('UVE:102 a linked worktree has the identity of its repository wherever it is, and again after it was removed and created somewhere else', () => {
    const p = repo('pkg'); const dir = away(); const id = keepProjectId(p.root); const one = worktree(p.top, path.join(dir, 'one'));
    expect(projectId(path.join(one, 'pkg'))).toBe(id); git(p.top, 'worktree', 'remove', '--force', one);
    const two = worktree(p.top, path.join(dir, 'deep', 'two')); expect(projectId(path.join(two, 'pkg'))).toBe(id); expect(projectId(two)).not.toBe(id); // another directory of the repository is another project
    // The state of the worktree keeps the same identity, and a separate clone is a project of its own.
    expect(keepProjectId(path.join(two, 'pkg'))).toBe(id); git(dir, 'clone', '-q', p.top, 'clone'); expect(projectId(path.join(dir, 'clone', 'pkg'))).not.toBe(id);
  });
  it('UVE:102 the worktrees of a bare repository share one identity too, and a submodule is not taken for a worktree', () => {
    const p = repo(); const dir = away(); git(dir, 'clone', '-q', '--bare', p.top, 'bare.git'); const bare = path.join(dir, 'bare.git');
    const ids = ['x', 'y'].map((n) => projectId(worktree(bare, path.join(dir, n)))); expect(ids[0]).toBe(ids[1]); expect(ids[0]).toMatch(/^[0-9a-f]{24}$/); expect(ids[0]).not.toBe(projectId(p.root));
    const sub = path.join(p.root, 'sub'); fs.mkdirSync(path.join(p.root, '.git', 'modules', 'sub'), { recursive: true }); fs.mkdirSync(sub); fs.writeFileSync(path.join(sub, '.git'), 'gitdir: ../.git/modules/sub\n');
    expect(projectId(sub)).not.toBe(projectId(p.root)); expect(otherWorktrees(sub)).toEqual([]);
  });
});

describe.skipIf(!able)('a pass of one worktree counts in the others', () => {
  it('UVE:104 what one worktree proved for the same contents is not run again in another, and the reason says where it comes from', () => {
    const p = repo(); const tree = worktree(p.top, path.join(away(), 'w'));
    expect(new Set(Object.values(statuses(plan(p, tree))))).toEqual(new Set(['required'])); // this worktree has no pass with the present environment yet
    expect(recordEnvironment(tree, [C, D], { runner: RUNNER, index: p.index() })).toBe(true); expect(statuses(plan(p, tree))).toEqual({ [A]: 'required', [B]: 'required', [C]: 'unaffected', [D]: 'unaffected' });
    pass(p, p.root); const pl = plan(p, tree); expect(statuses(pl)).toEqual({ [A]: 'cached', [B]: 'cached', [C]: 'unaffected', [D]: 'unaffected' });
    expect(pl.files[A].reasons[0]).toMatch(/\(run run-1, recorded in another worktree of this repository\)$/); expect(plan(p, p.root).files[A].reasons[0]).toMatch(/\(run run-1\)$/);
    fs.appendFileSync(path.join(tree, 'src/mid.js'), '// other contents\n'); expect(statuses(plan(p, tree))[A]).toBe(BASIC[A].includes('mid') ? 'required' : 'cached'); expect(plan(p, tree).files[B].status).toBe('required');
  });
  it('UVE:104 it works in both directions and between two linked worktrees, and nothing is written into the other store', () => {
    const p = repo(); const dir = away(); const [one, two] = ['one', 'two'].map((n) => worktree(p.top, path.join(dir, n))); pass(p, one);
    const store = evidenceDir(one); const old = new Date(Date.now() - 3_600_000); for (const f of fs.readdirSync(store)) fs.utimesSync(path.join(store, f), old, old);
    const seen = () => fs.readdirSync(store).map((f) => [f, Math.round(fs.statSync(path.join(store, f)).mtimeMs / 1000)]); const before = seen(); expect(before.length).toBeGreaterThan(0);
    for (const root of [two, p.root]) { expect(otherWorktrees(root)).toEqual([fs.realpathSync(one)]); expect(plan(p, root).files[A].status).toBe('cached'); }
    expect(seen()).toEqual(before); expect(otherWorktrees(one)).toEqual([]);
  });
  it('UVE:104 a stored pass that was edited in the other worktree is not believed', () => {
    const p = repo(); const tree = worktree(p.top, path.join(away(), 'w')); pass(p, p.root); expect(plan(p, tree).files[A].status).toBe('cached');
    for (const f of fs.readdirSync(evidenceDir(p.root))) { const at = path.join(evidenceDir(p.root), f); const rec = JSON.parse(fs.readFileSync(at, 'utf8')); if (rec.receipt) fs.writeFileSync(at, JSON.stringify({ ...rec, receipt: { ...rec.receipt, resultCount: 50 } })); }
    expect(plan(p, tree).files[A].status).toBe('required');
  });
});

describe('sessions that need the same index', () => {
  const published = (root) => JSON.parse(fs.readFileSync(path.join(root, '.cache/index/meta.json'), 'utf8')).generatedAt;
  it('UVE:556 a session that waited for another one to index the same sources takes that index and builds nothing', async () => {
    const p = repo(); const snap = async () => (await inspectIndexStaleness({ rootDir: p.root })).snapshot;
    const [a, b] = [await snap(), await snap()]; const [x, y] = await Promise.all([buildCodeIndex({ rootDir: p.root, discoverySnapshot: a }), buildCodeIndex({ rootDir: p.root, discoverySnapshot: b })]);
    const modes = [x.mode, y.mode]; expect(modes.filter((m) => m === 'joined')).toHaveLength(1); const [built, joined] = modes[0] === 'joined' ? [y, x] : [x, y];
    expect(joined.generatedAtMs).toBe(built.generatedAtMs); expect(joined.fileCount).toBe(built.fileCount); expect(Date.parse(published(p.root))).toBe(built.generatedAtMs);
    // Asked again afterwards, nobody else built anything meanwhile: it is a build of its own.
    expect((await buildCodeIndex({ rootDir: p.root, discoverySnapshot: await snap() })).mode).not.toBe('joined');
  });
  it('UVE:556 an index another session published for other sources is not taken for this one', async () => {
    const p = repo(); const snap = async () => (await inspectIndexStaleness({ rootDir: p.root })).snapshot;
    const before = await snap(); fs.writeFileSync(path.join(p.root, 'src/later.js'), 'export const later = 1;\n');
    await buildCodeIndex({ rootDir: p.root, discoverySnapshot: await snap() }); expect((await buildCodeIndex({ rootDir: p.root, discoverySnapshot: before })).mode).not.toBe('joined');
  });
  it('UVE:556 two refresh commands started together build the index once', async () => {
    const p = repo(); const run = () => new Promise((done, fail) => { const c = spawn(process.execPath, [path.join(REPO, 'template_project/.claude/ukit/index/refresh-index.mjs'), '--root', p.root], { cwd: p.root, timeout: 20000, env: { ...process.env, UKIT_MEMORY_TOPICS: '0' } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('error', fail); c.on('close', () => done(out)); });
    const outs = await Promise.all([run(), run()]); const built = outs.filter((o) => /^mode: (?!joined)/m.test(o) && /^parsed: [1-9]/m.test(o)); expect(built, outs.join('\n---\n')).toHaveLength(1);
  });
});

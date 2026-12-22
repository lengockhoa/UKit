// @test-size large
// b48 lane 5: which checkout, master revision, environment and session a result belongs to, in a UKit checkout and in a
// separate project that holds the same code. Everything runs through the packed CLI and the installed runtime (V5-15).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, readJson, REPO, sha256, ukit, write } from './l5-installed.js';

const IGNORE = 'node_modules\n.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n';
const CODE = {
  '.gitignore': IGNORE,
  'src/price.js': 'export const discount = (p, pct) => p - p * pct;\n',
  'src/cart.js': "import { discount } from './price.js';\nexport const total = (items, pct) => discount(items.reduce((a, b) => a + b, 0), pct);\n",
  'tests/price.test.js': "import { test } from 'node:test'; import assert from 'node:assert';\nimport { discount } from '../src/price.js';\ntest('p', () => assert.equal(discount(100, 10), 90));\n",
  'tests/cart.test.js': "import { test } from 'node:test'; import assert from 'node:assert';\nimport { total } from '../src/cart.js';\ntest('c', () => assert.equal(total([60, 40], 10), 90));\n",
};
const FIX = ['p * pct;', 'p * pct / 100;'];
const PRICE = 'node --test tests/price.test.js'; const CART = 'node --test tests/cart.test.js';
const ASK = 'Fix the discount in src/price.js: ten percent of 100 must give 90.';
let base; let prefix; let seed; let n = 0;
beforeAll(() => {
  base = mkBase('bind'); prefix = packPrefix(base);
  seed = project(base, 'seed', { ...CODE, 'package.json': '{"name":"shop","type":"module"}\n' }, prefix); commitAll(seed);
}, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const fresh = () => { const root = path.join(base, `p${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); return root; };
const mission = (root, args, env) => { const r = ukit(prefix, root, ['mission', ...args], env); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const as = (session) => (root, ...args) => mission(root, ['--session', session, ...args]);
const close = (root) => closeCheck({ mission }, root);
const prove = (root, cmd, id = 'all', env) => mission(root, ['verify', id, 'test', cmd, '--run'], env);
const runs = (root) => events(root, 'verify.run').map((e) => e.data);
const git = (root, ...a) => { const r = spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', ...a], { cwd: root, encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
/** The installed pre-edit step, given the payload every host sends it. */
const preEdit = (root, session, file) => {
  const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/index/pre-edit-backup.mjs')], { cwd: root, encoding: 'utf8', env: { ...prefix.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ tool_name: 'Edit', session_id: session, cwd: root, tool_input: { file_path: file } }) });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
// what the same command sees on a machine of another architecture
const OTHER = { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent("Object.defineProperty(process,'arch',{value:'other-arch'})")}` };

describe('b48 l5: project, master and session binding', () => {
  it('V5-15:048 V5-15:079 V5-15:231 V5-15:371 V5-15:440 the installed commands resolve to the packed CLI and the project\'s own runtime, at the packed version', () => {
    const root = fresh(); const cov = path.join(base, 'cov');
    const m = (...args) => mission(root, args, { NODE_V8_COVERAGE: cov });
    m('capture', ASK);
    write(root, 'docs/plan.json', JSON.stringify({ objective: 'fix', milestones: [{ id: 'M1', title: 'fix' }, { id: 'M2', title: 'ship' }], releaseGates: ['release-grant'] }));
    expect(m('plan', 'set', 'docs/plan.json').code).toBe(0);
    m('plan', 'candidate', git(root, 'rev-parse', 'HEAD'), '1.0.0');
    expect(m('guard', 'npm', 'publish')).toMatchObject({ code: 1, out: expect.stringContaining('missing: release-grant') });
    edit(root, 'src/price.js', FIX);
    expect(m('verify', 'all', 'test', PRICE, '--run').code).toBe(0); // independent work advances while the grant is missing
    m('worktree', 'status');
    expect(JSON.parse(m('close-check', '--json').out).verdict).toBe('closable');
    const loaded = [...new Set(fs.readdirSync(cov).flatMap((f) => readJson(path.join(cov, f)).result.map((r) => r.url)))].filter((u) => u.startsWith('file:')).map((u) => fs.realpathSync(fileURLToPath(u)))
      .filter((f) => !/[\\/]node_modules[\\/](npm|corepack)[\\/]/.test(f)); // the guard asks npm for its publish tag
    expect(loaded.filter((f) => !f.startsWith(prefix.pkg + path.sep) && !f.startsWith(root + path.sep))).toEqual([]);
    expect(loaded).toContain(path.join(prefix.pkg, 'src/cli/commands/mission.js'));
    for (const owner of ['closure', 'plan']) {
      const rel = `.claude/ukit/runtime/mission/${owner}.mjs`;
      expect(loaded.filter((f) => f.endsWith(`/mission/${owner}.mjs`)), owner).toEqual([path.join(root, rel)]);
      expect(sha256(path.join(root, rel)), owner).toBe(sha256(path.join(REPO, 'template_project', rel)));
    }
    expect(ukit(prefix, root, ['--version']).stdout).toContain(readJson(path.join(REPO, 'package.json')).version);
  }, 180_000);

  it('V5-15:241 V5-15:242 V5-15:247 V5-15:422 V5-15:049 the same code in a UKit checkout and in a separate project stays apart: claim, edits, changed paths and proof', () => {
    // a UKit checkout: the package's own tree under git, with the similar code added
    const own = path.join(base, 'checkout'); fs.cpSync(prefix.pkg, own, { recursive: true });
    for (const [rel, text] of Object.entries(CODE)) write(own, rel, text);
    git(own, 'init', '-q'); expect(ukit(prefix, own, ['install']).status).toBe(0); commitAll(own);
    const other = fresh(); const s1 = as('s1'); const s2 = as('s2');
    for (const root of [own, other]) expect(s1(root, 'capture', ASK).code).toBe(0);
    s2(own, 'capture', ASK);
    const [mine, foreign, sibling] = [[own, 'wt-own'], [other, 'wt-other'], [own, 'wt-sibling']].map(([root, name]) => { const d = path.join(base, name); git(root, 'worktree', 'add', '-q', '-b', name, d); return d; });
    expect(s1(own, 'worktree', 'claim', mine)).toMatchObject({ code: 0 });
    expect(s1(own, 'worktree', 'claim', foreign)).toMatchObject({ code: 1, out: expect.stringContaining('not-listed-by-git') });
    expect(s2(own, 'worktree', 'claim', mine)).toMatchObject({ code: 1, out: expect.stringContaining('foreign-session: s1') });
    // edits: the owned worktree is accepted, the sibling is refused, the other project's identical file is never adopted
    expect(preEdit(own, 's1', path.join(mine, 'src/price.js'))).toMatchObject({ code: 0 });
    expect(preEdit(own, 's1', path.join(sibling, 'src/price.js'))).toMatchObject({ code: 1, out: expect.stringMatching(/"permissionDecision":"deny".*sibling/) });
    expect(preEdit(own, 's1', path.join(foreign, 'src/price.js'))).toMatchObject({ code: 1, out: expect.stringContaining('escapes project root') });
    // changed paths are those of the owned worktree only
    edit(mine, 'src/price.js', FIX); commitAll(mine); write(mine, 'src/note.js', 'export {};\n');
    edit(sibling, 'src/cart.js', ['a + b', 'b + a']); edit(foreign, 'src/cart.js', ['a + b', 'b + a']);
    const rows = JSON.parse(s1(own, 'worktree', 'status', '--json').out);
    expect(rows).toEqual([expect.objectContaining({ path: mine, bound: true, base: git(own, 'rev-parse', 'HEAD'), head: git(mine, 'rev-parse', 'HEAD'), changed: ['src/price.js'], dirty: ['src/note.js'] })]);
    expect(s1(own, 'worktree', 'status').out).toMatch(/wt-sibling: unbound \(unclaimed\)/);
    // proof: a pass in the separate project closes that project's requirement and leaves the checkout's open
    edit(other, 'src/price.js', FIX);
    expect(s1(other, 'verify', 'all', 'test', PRICE, '--run').code).toBe(0);
    expect(s1(own, 'verify', 'all', 'test', PRICE, '--run').code).toBe(1); // same command, unfixed checkout
    expect([close(other).verdict, close(own).verdict]).toEqual(['closable', 'not-closable']);
    expect(runs(own).map((r) => [r.status, r.candidate.head])).toEqual([['failed', git(own, 'rev-parse', 'HEAD')]]);
    expect(runs(other).map((r) => [r.status, r.candidate.head])).toEqual([['passed', git(other, 'rev-parse', 'HEAD')]]);
  }, 240_000);

  it('V5-15:072 V5-15:194 a pass from one architecture is not proof on another; running the test there is', () => {
    const root = fresh(); mission(root, ['capture', ASK]); edit(root, 'src/price.js', FIX);
    expect(prove(root, PRICE).code).toBe(0);
    const at = (env) => JSON.parse(mission(root, ['close-check', '--json'], env).out);
    expect(at({}).verdict).toBe('closable');
    expect(at(OTHER)).toMatchObject({ verdict: 'not-closable', stale: [{ reason: 'environment-changed' }] });
    expect(prove(root, PRICE, 'all', OTHER).code).toBe(0);
    expect(at(OTHER).verdict).toBe('closable');
    expect(runs(root).map((r) => r.env)).toEqual([{ platform: process.platform, arch: process.arch }, { platform: process.platform, arch: 'other-arch' }]);
  }, 120_000);

  it('V5-15:254 V5-15:277 V5-15:429 a proof counts for the accepted master revision and the source it ran on, not for a later one', () => {
    const root = fresh(); const master = (text) => { write(root, 'docs/master.md', `# Master\n\n- AC-1: ${text}\n`); return mission(root, ['capture', '--master', 'docs/master.md']); };
    master('`src/price.js` gives 90 for ten percent of 100.');
    edit(root, 'src/price.js', FIX);
    expect(prove(root, PRICE).code).toBe(0);
    const first = close(root); expect(first.verdict).toBe('closable');
    master('`src/price.js` gives 90 for ten percent of 100 and never goes below zero.');
    const open = close(root);
    expect(open.verdict).toBe('not-closable');
    const fresh2 = open.audit.at(-1); expect(fresh2.promptId).not.toBe(first.audit[0].promptId);
    expect(open.items).toContain(`${fresh2.id}: no verified AC evidence`);
    expect(prove(root, PRICE).code).toBe(0);
    expect(runs(root).at(-1).expected.map((e) => e.text).join('\n')).toContain('never goes below zero'); // judged against the accepted text
    expect(close(root).verdict).toBe('closable');
    fs.appendFileSync(path.join(root, 'src/price.js'), '// later\n');
    expect(close(root)).toMatchObject({ verdict: 'not-closable', stale: expect.arrayContaining([expect.objectContaining({ reason: 'candidate-changed' })]) });
  }, 120_000);

  it('V5-15:253 V5-15:428 a run keeps candidate, host, environment, input and terminal result, for a pass, a failure and a crash', () => {
    const root = fresh(); mission(root, ['capture', ASK]);
    const crash = 'node -e "process.exit(7)"';
    prove(root, PRICE, 'all', { UKIT_HOST: 'codex' }); const dirty = runs(root)[0].candidate.dirtySha;
    prove(root, crash, 'all', { UKIT_HOST: 'omp' });
    edit(root, 'src/price.js', FIX); prove(root, PRICE, 'all', { UKIT_HOST: 'claude-code' });
    const head = git(root, 'rev-parse', 'HEAD');
    expect(runs(root).map((r) => [r.command, r.producer.engine, r.status, r.observed.exitCode, r.candidate.head])).toEqual([[PRICE, 'codex', 'failed', 1, head], [crash, 'omp', 'failed', 7, head], [PRICE, 'claude-code', 'passed', 0, head]]);
    expect(runs(root).map((r) => r.candidate.dirtySha === dirty)).toEqual([true, true, false]);
    for (const r of runs(root)) expect(r).toMatchObject({ env: { platform: process.platform, arch: process.arch }, expected: [{ text: expect.stringContaining('ten percent of 100') }], observed: { timedOut: false, durationMs: expect.any(Number), sha256: expect.stringMatching(/^[0-9a-f]{12}$/) } });
  }, 120_000);

  it('V5-15:255 V5-15:430 the integrated result is not accepted until its dependent has passed on it', () => {
    const root = fresh(); mission(root, ['capture', ASK]);
    git(root, 'checkout', '-q', '-b', 'fix'); edit(root, 'src/price.js', ['(p, pct) => p - p * pct;', '(p, pct) => Number(p) && 90;']); commitAll(root);
    expect(prove(root, PRICE).code).toBe(0); expect(close(root).verdict).toBe('closable'); // the slice on its own branch
    git(root, 'checkout', '-q', '-'); edit(root, 'tests/cart.test.js', ['[60, 40], 10), 90', '[60, 140], 10), 180']); commitAll(root);
    git(root, 'merge', '-q', '--no-ff', '-m', 'integrate', 'fix');
    expect(close(root)).toMatchObject({ verdict: 'not-closable', stale: [{ reason: 'candidate-changed' }] });
    expect([prove(root, `${PRICE} && ${CART}`).code, close(root).verdict]).toEqual([1, 'not-closable']); // the dependent shows the shortcut
    edit(root, 'src/price.js', ['Number(p) && 90;', 'p - p * pct / 100;']);
    expect([prove(root, `${PRICE} && ${CART}`).code, close(root).verdict]).toEqual([0, 'closable']);
  }, 120_000);

  it('V5-15:075 V5-15:439 concurrent sessions: every run is kept, and once one session holds control the others can neither prove nor plan', async () => {
    const root = fresh(); mission(root, ['capture', ASK]); edit(root, 'src/price.js', FIX);
    const bin = path.join(prefix.pkg, 'bin/ukit');
    const go = (s, cmd) => new Promise((res) => { spawn(process.execPath, [bin, 'mission', '--session', s, 'verify', 'all', 'test', cmd, '--run'], { cwd: root, env: prefix.env, stdio: 'ignore' }).on('close', res); });
    const cmds = Array.from({ length: 6 }, (_, i) => `${PRICE} --test-name-pattern=p${'.*'.repeat(i)}`);
    expect(await Promise.all(cmds.map((c, i) => go(`s${i}`, c)))).toEqual(cmds.map(() => 0));
    expect(runs(root).map((r) => r.command).sort()).toEqual([...cmds].sort());
    expect(new Set(runs(root).map((r) => r.producer.session)).size).toBe(6);
    const [owner, guest] = [as('owner'), as('guest')];
    expect(owner(root, 'controller', 'acquire').code).toBe(0);
    const before = runs(root).length;
    expect(guest(root, 'verify', 'all', 'test', PRICE, '--run').code).toBe(1);
    expect(guest(root, 'controller', 'acquire').code).toBe(1);
    expect(runs(root)).toHaveLength(before);
    expect(owner(root, 'verify', 'all', 'test', PRICE, '--run').code).toBe(0);
    expect(runs(root)).toHaveLength(before + 1);
    expect(runs(root).at(-1).producer.generation).toBe(1);
  }, 120_000);

  it('V5-15:230 V5-15:233 V5-15:236 V5-15:238 V5-15:232 the final check hands over one verdict from the recorded runs, or the exact thing still missing', () => {
    const root = fresh(); mission(root, ['capture', ASK]);
    const seen = [];
    const look = (why) => { const c = close(root); seen.push([why, c.verdict]); return c; };
    expect(look('nothing run').items).toEqual(['R-1: no verified AC evidence']);
    mission(root, ['verify', 'all', 'receipt', 'looks fine to me']); // a statement is not the canonical producer
    look('statement');
    prove(root, PRICE); look('failed run');
    edit(root, 'src/price.js', FIX); look('fixed, not run');
    prove(root, PRICE); const ok = look('passed run');
    expect(ok).toMatchObject({ items: [], requirements: { total: 1, satisfied: 1 } });
    expect(JSON.stringify(ok.audit[0])).toContain(PRICE); // the verdict points at the run that produced it
    fs.appendFileSync(path.join(root, 'src/price.js'), '// input moved\n');
    expect(look('input changed').items.join()).toMatch(/R-1: stale evidence/);
    expect(seen).toEqual([['nothing run', 'not-closable'], ['statement', 'not-closable'], ['failed run', 'not-closable'], ['fixed, not run', 'not-closable'], ['passed run', 'closable'], ['input changed', 'not-closable']]);
    // the next session receives the same outstanding item, and checking changes nothing
    const journal = events(root, 'verify.run').length;
    expect(JSON.parse(as('next')(root, 'close-check', '--json').out).items).toEqual(close(root).items);
    expect(events(root, 'verify.run')).toHaveLength(journal);
  }, 120_000);
});

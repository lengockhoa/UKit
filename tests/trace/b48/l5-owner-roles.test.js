// @test-size large
// b48 lane 5: who owns the recorded state of a workstream. In a project with a really installed UKit the controller
// session decides; another role runs the workstream's own operation, hands its scoped result over as context, and can
// move neither the plan nor a verdict (V5-13, V5-15).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, events } from './l5-cargo.js';
import { commitAll, linkDeps, mkBase, packPrefix, project, readJson, suiteFiles, ukit, write } from './l5-installed.js';

const RUNNER = 'node .claude/ukit/index/test-batches.mjs';
const PATCH = 'node .claude/ukit/index/safe-patch.mjs';
const OLD = 'export const slug = (s) => s.trim().toLowerCase().replace(/\\s+/g, "-");\n';
let base; let prefix; let seed; let n = 0;
beforeAll(() => {
  base = mkBase('roles'); prefix = packPrefix(base);
  prefix.env.UKIT_UVE_SLOTS_DIR = path.join(base, 'slots'); prefix.env.UKIT_UVE_MAX_SLOTS = '1';
  const suite = suiteFiles({ a: { cases: 2, ms: 900 }, b: { cases: 2 } });
  seed = project(base, 'seed', { ...suite, '.gitignore': `${suite['.gitignore']}.claude/\n.codex/\n.agents/\n.omp/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n`,
    'src/slug.js': OLD, 'src/title.js': 'import { slug } from "./slug.js";\nexport const title = (s) => slug(s);\n' }, prefix);
  linkDeps(seed); commitAll(seed);
}, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

function mission(task, plan = {}, files = {}) {
  const root = path.join(base, `p${n += 1}`);
  fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true });
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  commitAll(root);
  const as = (session) => (...args) => { const r = ukit(prefix, root, ['mission', ...args, '--session', session]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const owner = as('owner'); const helper = as('helper');
  owner('capture', task);
  write(root, 'docs/plan.json', JSON.stringify({ objective: task, milestones: [{ id: 'M1', title: task }], ...plan }));
  expect(owner('plan', 'set', 'docs/plan.json').code).toBe(0);
  owner('plan', 'candidate', spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(), '1.0.0');
  expect(owner('controller', 'acquire').code).toBe(0);
  const s = { mission: (r, args) => owner(...args) };
  const state = () => ({ plan: JSON.parse(owner('plan', 'json').out), close: closeCheck(s, root) });
  const sh = (command, env = {}) => { const r = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8', env: { ...prefix.env, ...env }, timeout: 120_000 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  return { root, owner, helper, state, sh, runs: () => events(root, 'verify.run').map((e) => e.data) };
}
/** The helper's result is kept as sourced context; every state-changing command of the helper is refused and changes nothing. */
function contributes(p, note, command, writes = []) {
  const before = p.state();
  write(p.root, 'docs/helper.md', note);
  expect(p.helper('handoff-context', 'docs/helper.md')).toMatchObject({ code: 0, out: expect.stringMatching(/hypothesis\/unverified, source docs\/helper\.md.*not evidence/) });
  expect(p.helper('verify', 'all', 'test', command, '--run')).toMatchObject({ code: 1, out: expect.stringContaining('only the controller may record evidence') });
  for (const w of [['plan', 'milestone', 'M1', 'done'], ...writes]) expect(p.helper(...w), w.join(' ')).toMatchObject({ code: 1, out: expect.stringContaining('only the controller may write plan state') });
  expect(p.state()).toEqual(before);
  expect(p.runs()).toEqual([]);
}
const decides = (p, command, code = 0) => { const r = p.owner('verify', 'all', 'test', command, '--run'); expect(r.code, r.out).toBe(code); const run = p.runs().at(-1); expect(run).toMatchObject({ command, status: code ? 'failed' : 'passed', producer: { generation: 1 } }); return run; };

describe('b48 l5: the owner keeps the state, other roles contribute', () => {
  it('V5-13:068 parity: a helper reports a characterization, only the owner turns it into the parity verdict', () => {
    const check = 'node parity.check.mjs';
    const p = mission('Merge the two slug helpers in src/slug.js with identical behavior.', {}, {
      'old.mjs': OLD, 'parity.check.mjs': "import * as o from './old.mjs';import * as n from './src/slug.js';\nconst bad = ['A b', ' x ', 'a\\t\\tb', ''].filter((s) => n.slug(s) !== o.slug(s));\nconsole.log('differs on', JSON.stringify(bad));process.exit(bad.length);\n" });
    fs.writeFileSync(path.join(p.root, 'src/slug.js'), OLD.replace('\\s+', ' +')); // loses tabs
    const seen = p.sh(check);
    expect(seen.code).toBe(1);
    contributes(p, 'parity holds for the inputs I tried: "A b", " x "\n', check);
    expect(decides(p, check, 1).observed.output).toContain('differs on ["a\\t\\tb"]'); // the claim did not decide it
    expect(p.state().close.verdict).toBe('not-closable');
    fs.writeFileSync(path.join(p.root, 'src/slug.js'), OLD);
    expect(decides(p, check).observed.output).toContain('differs on []');
    expect(p.state().close.verdict).toBe('closable');
  }, 120_000);

  it('V5-13:129 portfolio audit: the helper audits, the owner records which findings count', () => {
    const audit = `${RUNNER} audit --json`;
    const p = mission('Audit the test portfolio in tests/s and keep every case.');
    const seen = p.sh(audit);
    expect(seen.out).toContain('tests/s/a.test.js');
    contributes(p, 'tests/s/b.test.js duplicates a.test.js, drop it\n', audit, [['plan', 'decision', 'drop-b', 'remove b.test.js']]);
    expect(decides(p, audit).observed.sha256).toMatch(/^[0-9a-f]{12}$/);
    expect(p.owner('plan', 'decision', 'keep-b', 'b.test.js holds its own cases', '--scope', 'tests/s').code).toBe(0);
    expect(p.state().plan.decisions.map((d) => d.id)).toEqual(['keep-b']);
  }, 120_000);

  it('V5-13:160 V5-13:151 V5-15:129 the running controller keeps its slot and its record; a second role is told to wait and stays context', async () => {
    const run = `${RUNNER} run --json --workers 1`;
    const p = mission('Run the suite in tests/s within one worker.');
    contributes(p, 'raise workers to 8, it is faster here\n', run);
    const slot = path.join(base, 'slots/slot-0.slot');
    const child = spawn(process.execPath, [path.join(prefix.pkg, readJson(path.join(prefix.pkg, 'package.json')).bin.ukit), 'mission', 'verify', 'all', 'test', run, '--run', '--session', 'owner'], { cwd: p.root, env: prefix.env, stdio: 'ignore' });
    const done = new Promise((r) => { child.on('close', r); });
    for (let i = 0; i < 400 && !fs.statSync(slot, { throwIfNoEntry: false })?.size; i += 1) await new Promise((r) => { setTimeout(r, 25); });
    const held = readJson(slot);
    expect(held.project).toBe(p.root);
    const second = p.sh(`${RUNNER} run --json --workers 8`, { UKIT_UVE_SLOT_TIMEOUT_MS: '200' });
    expect(JSON.parse(second.out)).toMatchObject({ busy: true, verdict: 'INCOMPLETE' });
    expect(readJson(slot)).toMatchObject({ pid: held.pid, token: held.token }); // still the first run's
    expect(await done).toBe(0);
    expect(fs.existsSync(slot)).toBe(false);
    const [mine] = p.runs();
    expect(mine).toMatchObject({ command: run, status: 'passed', producer: { generation: 1 } });
    // accepted work stays with the controller that ran it after control moves on
    expect(p.owner('controller', 'release').code).toBe(0);
    expect(p.helper('controller', 'acquire').out).toContain('generation 2');
    expect(p.helper('verify', 'all', 'test', run, '--run').code).toBe(0);
    const [first, next] = p.runs();
    expect(first).toEqual(mine);
    expect(next.producer.generation).toBe(2);
    expect(next.producer.session).not.toBe(mine.producer.session);
  }, 120_000);

  it('V5-13:190 packaged fidelity: the helper reports a generated file, the owner checks it against the installed package', () => {
    const p = mission('Keep the generated files equal to the package.');
    const rel = '.claude/ukit/index/safe-patch.mjs';
    const check = `cmp ${rel} "${path.join(prefix.pkg, 'template_project', rel)}"`;
    contributes(p, `${rel} matches the package\n`, check);
    fs.appendFileSync(path.join(p.root, rel), '// drift\n');
    decides(p, check, 1);
    expect(p.state().close.verdict).toBe('not-closable');
    // the owner's canonical producer restores it: the installer, not the helper's copy
    expect(ukit(prefix, p.root, ['install']).status).toBe(0);
    decides(p, check);
    expect(p.state().close.verdict).toBe('closable');
  }, 120_000);

  it('V5-15:068 eligibility: the faster option a helper proposes is judged and recorded by the owner alone', () => {
    const p = mission('Choose how src/slug.js is checked; tabs must be covered.', {}, {
      'fast.mjs': "import { slug } from './src/slug.js';\nprocess.exit(slug('a\\tb') === 'a-b' ? 0 : 1);\n" });
    fs.writeFileSync(path.join(p.root, 'src/slug.js'), OLD.replace('.replace(/\\s+/g, "-")', '.split(" ").join("-")')); // quicker, loses tabs
    contributes(p, 'split/join is 3x faster, take it\n', 'node fast.mjs', [['plan', 'decision', 'slug', 'split/join']]);
    decides(p, 'node fast.mjs', 1); // ineligible whatever its speed
    p.owner('plan', 'decision', 'slug', 'split/join fails the tab requirement', '--rejected');
    fs.writeFileSync(path.join(p.root, 'src/slug.js'), OLD);
    decides(p, 'node fast.mjs');
    expect(p.state().plan.decisions).toMatchObject([{ id: 'slug', decision: 'split/join fails the tab requirement' }]);
    expect(p.state().close.verdict).toBe('closable');
  }, 120_000);

  it('V5-15:099 narrow change: the helper points at the existing code, the owner makes and records the one-line reuse', () => {
    const p = mission('Make src/title.js upper-case the first letter, reusing slug.', {}, {
      'title.check.mjs': "import { title } from './src/title.js';\nprocess.exit(title('a b') === 'A-b' ? 0 : 1);\n" });
    const found = p.sh('node .claude/ukit/index/resolve-context.mjs --target src/title.js "upper-case the first letter"');
    expect(found.code).toBe(0);
    contributes(p, 'src/slug.js already lower-cases and joins; reuse it\n', 'node title.check.mjs');
    decides(p, 'node title.check.mjs', 1);
    const edit = p.sh(`${PATCH} --json --file src/title.js --anchor 'export const title' --old '=> slug(s)' --new '=> slug(s).replace(/^./, (c) => c.toUpperCase())'`);
    expect(edit.code, edit.out).toBe(0);
    decides(p, 'node title.check.mjs');
    expect(spawnSync('git', ['diff', '--numstat'], { cwd: p.root, encoding: 'utf8' }).stdout.trim()).toBe('1\t1\tsrc/title.js');
    expect(fs.readFileSync(path.join(p.root, 'src/title.js'), 'utf8')).toContain('import { slug } from "./slug.js"');
  }, 120_000);

  it('V5-15:160 deterministic scoped operation: a helper proposes the anchored edit, the owner applies it once and exactly', () => {
    const p = mission('Rename the separator in src/slug.js to an underscore.');
    const apply = `${PATCH} --json --file src/slug.js --anchor 'export const slug' --old '"-"' --new '"_"'`;
    contributes(p, `proposed: ${apply}\n`, apply);
    expect(fs.readFileSync(path.join(p.root, 'src/slug.js'), 'utf8')).toBe(OLD); // a refused record runs nothing
    decides(p, apply);
    expect(fs.readFileSync(path.join(p.root, 'src/slug.js'), 'utf8')).toBe(OLD.replace('"-"', '"_"'));
    decides(p, apply, 1); // the same operation finds no anchor text twice
    expect(fs.readFileSync(path.join(p.root, 'src/slug.js'), 'utf8')).toBe(OLD.replace('"-"', '"_"'));
  }, 120_000);

  it('V5-15:190 developer and release verification: a helper verdict opens neither the check nor the release gate', () => {
    const p = mission('Verify src/slug.js and get 1.0.0 ready.', { releaseGates: ['release-verify'] }, { 'dev.check.mjs': "import { slug } from './src/slug.js';\nprocess.exit(slug('A b') === 'a-b' ? 0 : 1);\n" });
    const gate = () => p.owner('guard', 'npm', 'publish');
    contributes(p, 'dev check and release verification are green\n', 'node dev.check.mjs', [['plan', 'evidence', 'release-verify', 'helper-run']]);
    expect(gate()).toMatchObject({ code: 1, out: expect.stringContaining('missing: release-verify') });
    decides(p, 'node dev.check.mjs');
    expect(gate().code).toBe(1); // the developer check is not the release gate
    expect(p.owner('plan', 'evidence', 'release-verify', 'owner-run').code).toBe(0);
    expect(gate().code).toBe(0);
  }, 120_000);
});

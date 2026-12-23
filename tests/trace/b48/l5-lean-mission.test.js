// @test-size large
// b48 lane 5: a real duplicate-helper cleanup carried through an installed UKit: its requirement and steering, its
// decisions, its proof across integration, STOP, pending approval and a change of controller (V5-13).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, ukit, write } from './l5-installed.js';

const t = (body) => `import { test } from 'node:test'; import assert from 'node:assert';\n${body}\n`;
const CODE = {
  '.gitignore': 'node_modules\n.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n',
  'package.json': '{"name":"shop","type":"module"}\n',
  'src/price.js': 'export function discount(price, percent) {\n  return price - (price * percent) / 100;\n}\n',
  // the duplicate rounds: the one thing the canonical helper does not do
  'src/old-price.js': 'export function discount(price, percent) {\n  return Math.round(price - (price * percent) / 100);\n}\n',
  'src/cart.js': "import { discount } from './price.js';\nexport const total = (items, percent) => discount(items.reduce((a, b) => a + b, 0), percent);\n",
  'src/label.js': "import { discount } from './old-price.js';\nexport const label = (price, percent) => `${discount(price, percent)} USD`;\n",
  'src/note.js': 'export const note = () => "n";\n',
  'tests/price.test.js': t("import { discount } from '../src/price.js';\ntest('p', () => assert.equal(discount(100, 10), 90));"),
  'tests/cart.test.js': t("import { total } from '../src/cart.js';\ntest('c', () => assert.equal(total([60, 40], 10), 90));"),
  'tests/label.test.js': t("import { label } from '../src/label.js';\ntest('l', () => assert.equal(label(99, 10), '89 USD'));"),
  'tests/note.test.js': t("import { note } from '../src/note.js';\ntest('n', () => assert.equal(note(), 'n'));"),
};
const ASK = 'Remove the duplicate discount helper in src/old-price.js and keep "src/price.js" as the only owner.';
const STEER = 'Instead of removing the duplicate discount helper in src/old-price.js, keep src/old-price.js as a re-export of src/price.js.';
const ALL = 'node --test tests/price.test.js tests/cart.test.js tests/label.test.js';
const PRICE = 'node --test tests/price.test.js'; const NOTE = 'node --test tests/note.test.js';
let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('lean'); prefix = packPrefix(base); seed = project(base, 'seed', CODE, prefix); commitAll(seed); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const git = (root, ...a) => { const r = spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', ...a], { cwd: root, encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
const mission = (root, args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const start = (ask = ASK, { as: by, ...plan } = {}) => {
  const root = path.join(base, `p${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true });
  const m = (...a) => mission(root, a); const as = (s) => (...a) => m('--session', s, ...a);
  expect((by ? as(by) : m)('capture', ask).code).toBe(0);
  write(root, 'docs/plan.json', JSON.stringify({ objective: 'one discount helper', milestones: [{ id: 'M1', title: 'Clean up' }, { id: 'M2', title: 'Publish' }], ...plan }));
  expect(m('plan', 'set', 'docs/plan.json').code).toBe(0);
  m('plan', 'candidate', git(root, 'rev-parse', 'HEAD'), '1.0.0');
  return { root, m, as, plan: () => JSON.parse(m('plan', 'json').out), prove: (cmd, id = 'all', ...rest) => m('verify', id, 'test', cmd, '--run', ...rest), close: () => closeCheck({ mission }, root), runs: () => events(root, 'verify.run').map((e) => e.data) };
};
/** The cleanup itself: callers move to the one owner, rounding goes with the caller that needs it. */
const cleanUp = (root) => {
  edit(root, 'src/label.js', ['./old-price.js', './price.js']);
  edit(root, 'src/label.js', ['${discount(price, percent)}', '${Math.round(discount(price, percent))}']);
  fs.unlinkSync(path.join(root, 'src/old-price.js'));
};
const tool = (root, name, ...args) => { const r = spawnSync(process.execPath, [path.join(root, `.claude/ukit/index/${name}.mjs`), ...args], { cwd: root, encoding: 'utf8', env: prefix.env, timeout: 60_000 }); expect(r.status, r.stderr).toBe(0); return r.stdout; };

describe('b48 l5: a Lean cleanup through the installed mission', () => {
  it('V5-13:443 the exact original request and the newest valid steering are both reachable from the current task', () => {
    const p = start(); const older = 'Also update the comment in src/note.js.';
    p.m('capture', older); p.m('capture', STEER);
    expect(['P-1', 'P-2', 'P-3'].map((id) => p.m('raw', id).out.trimEnd())).toEqual([ASK, older, STEER]);
    const seen = p.m('restore', '--session', 'later').out;
    expect(seen).toContain(`objective P-1: ${ASK}`);
    expect(seen).toMatch(/- R-\d+ \(P-3\) \[active\] Instead of removing the duplicate discount helper/);
    expect(seen).not.toMatch(/\(P-1\) \[active\]/); // the steering replaced it, history kept
    const old = JSON.parse(p.m('detail', 'R-1').out);
    expect(old).toMatchObject({ status: 'superseded', supersededBy: expect.stringMatching(/^R-/), text: ASK.slice(0, -1) });
    // proof is judged against the newest one
    write(p.root, 'src/old-price.js', "export { discount } from './price.js';\n");
    expect(p.prove(PRICE).code).toBe(0);
    expect(p.runs()[0].expected.map((e) => e.text).join('\n')).toMatch(/re-export of src\/price\.js/);
    expect(p.runs()[0].expected.map((e) => e.text).join('\n')).not.toMatch(/only owner/);
  }, 180_000);

  it('V5-13:449 integration, a source change and new steering each force the affected tests to run again', () => {
    const p = start(); cleanUp(p.root);
    const again = (why, cmd = ALL) => {
      expect(p.close().verdict, why).toBe('not-closable');
      const before = p.runs().length;
      expect(p.prove(cmd).code, why).toBe(0);
      expect([p.runs().length, p.close().verdict], why).toEqual([before + 1, 'closable']);
    };
    again('first'); commitAll(p.root);
    expect(p.close().verdict).toBe('closable'); // committing exactly what was tested changes nothing
    git(p.root, 'checkout', '-q', '-b', 'lane'); fs.appendFileSync(path.join(p.root, 'src/note.js'), '// lane\n'); commitAll(p.root);
    git(p.root, 'checkout', '-q', '-'); git(p.root, 'merge', '-q', '--no-ff', '-m', 'integrate', 'lane');
    again('integration');
    fs.appendFileSync(path.join(p.root, 'src/price.js'), '// source\n'); again('source change');
    p.m('capture', 'Also make src/label.js show the percent.'); again('steering');
    edit(p.root, 'src/label.js', ['Math.round(discount(price, percent))', 'discount(price, percent)']);
    expect([p.prove(ALL).code, p.close().verdict]).toEqual([1, 'not-closable']); // a real run, not the earlier pass
  }, 240_000);

  it('V5-13:450 V5-13:498 proof tied to unaffected files stays usable for later work; a change to those files ends it', () => {
    const p = start(); cleanUp(p.root);
    p.m('plan', 'decision', 'owner', 'src/price.js is the only discount helper', '--req', 'R-1');
    expect(p.prove(PRICE, 'all', '--files', 'src/price.js,tests/price.test.js').code).toBe(0);
    const next = p.as('next-workstream');
    next('capture', 'Add a farewell to src/note.js.');
    edit(p.root, 'src/note.js', ['"n"', '"bye"']); edit(p.root, 'tests/note.test.js', ["'n')", "'bye')"]);
    expect(p.close()).toMatchObject({ requirements: { total: 2, satisfied: 1 }, stale: [] }); // only the new work is open
    const [, ac] = /- (AC-\d+) unverified: Verified: Add a farewell/.exec(next('restore').out) || [];
    expect(next('verify', ac || 'AC-2', 'test', NOTE, '--run', '--files', 'src/note.js').code).toBe(0);
    expect(p.close().verdict).toBe('closable');
    expect(p.runs().map((r) => r.command)).toEqual([PRICE, NOTE]); // the first proof was reused, not repeated
    expect(JSON.parse(next('plan', 'json').out).decisions).toMatchObject([{ id: 'owner', decision: 'src/price.js is the only discount helper', reqId: 'R-1' }]);
    fs.appendFileSync(path.join(p.root, 'src/price.js'), '// touched\n');
    expect(p.close()).toMatchObject({ verdict: 'not-closable', requirements: { total: 2, satisfied: 1 }, items: [expect.stringMatching(/^R-1: stale evidence/)] });
  }, 180_000);

  it('V5-13:451 an owner STOP holds the cleanup, its state survives recovery, and only the owner resumes it', () => {
    const p = start(); p.m('plan', 'job', 'start', 'suite', 'verify', '--blocks', 'M2'); cleanUp(p.root); expect(p.prove(ALL).code).toBe(0);
    const state = () => { const { jobs, milestones, candidate, evidence } = p.plan(); return { jobs, milestones, candidate, evidence }; };
    const before = state(); p.m('capture', 'stop');
    const held = [['plan', 'job', 'start', 'late', 'verify', '--key', 'late'], ['plan', 'intent', 'i1', 'commit'], ['guard', 'git', 'commit', '-m', 'x']];
    for (const c of held) expect(p.m(...c), c.join(' ')).toMatchObject({ code: 1, out: expect.stringContaining('owner STOP is in effect') });
    const back = p.as('recovered');
    expect(back('restore').out).toMatch(/OWNER STOP/);
    for (const c of held) expect(back(...c).code, c.join(' ')).toBe(1); // a new session is not a resume
    expect([state(), p.close().requirements]).toEqual([before, { total: 1, satisfied: 1 }]);
    p.m('capture', 'resume the cleanup now');
    expect(p.plan().nextStep.kind).toBe('await-job');
    for (const c of held) expect(p.m(...c).code, c.join(' ')).toBe(0);
  }, 180_000);

  it('V5-13:470 the cleanup is prepared and verified while the publish approval is missing, and nothing stands in for it', () => {
    const p = start(ASK, { releaseGates: ['release-grant'] });
    const refused = () => expect(p.m('guard', 'npm', 'publish')).toMatchObject({ code: 1, out: expect.stringContaining('missing: release-grant') });
    refused(); expect(p.plan().nextStep).toMatchObject({ kind: 'milestone' });
    cleanUp(p.root); commitAll(p.root);
    const head = git(p.root, 'rev-parse', 'HEAD'); p.m('plan', 'candidate', head, '1.0.1');
    expect(p.prove(ALL).code).toBe(0);
    expect(p.m('plan', 'milestone', 'M1', 'done').code).toBe(0);
    expect([p.close().requirements, p.plan().milestones.map((x) => x.status)]).toEqual([{ total: 1, satisfied: 1 }, ['done', 'pending']]);
    p.m('plan', 'evidence', 'tests', 'all green'); refused();
    p.m('plan', 'grant', '1.0.1', '--by', 'owner');
    expect(p.m('guard', 'npm', 'publish').out).not.toContain('missing: release-grant');
  }, 180_000);

  it('V5-13:255 V5-13:278 V5-13:430 every dependent of the cleaned-up helper is found and must pass before the result is accepted', () => {
    const p = start(); tool(p.root, 'refresh-index');
    const out = tool(p.root, 'verify-context', '--target', 'src/old-price.js', 'remove the duplicate discount helper');
    expect(out).toContain('tests/label.test.js'); // the duplicate's dependent, through src/label.js
    // a cleanup that treats the two helpers as the same thing loses the rounding
    edit(p.root, 'src/label.js', ['./old-price.js', './price.js']); fs.unlinkSync(path.join(p.root, 'src/old-price.js'));
    expect(p.prove(PRICE).code).toBe(0); // the owner's own test does not see it
    expect([p.prove(ALL).code, p.close().verdict]).toEqual([1, 'not-closable']);
    expect(p.runs().at(-1).status).toBe('failed');
    edit(p.root, 'src/label.js', ['${discount(price, percent)}', '${Math.round(discount(price, percent))}']);
    expect([p.prove(ALL).code, p.close().verdict]).toEqual([0, 'closable']);
  }, 180_000);

  it('only a failure that contradicts the pass reopens it: the same command or the integrated check, not another command', () => {
    const p = start(); const flag = path.join(p.root, '..', `${path.basename(p.root)}.flag`);
    const same = `node -e "process.exit(require('fs').existsSync('${flag}') ? 1 : 0)"`;
    const one = (cmd) => p.m('verify', 'AC-1', 'test', cmd, '--run').code;
    expect([one(same), p.close().verdict]).toEqual([0, 'closable']);
    expect([one('node -e "process.exit(3)"'), p.close().verdict]).toEqual([1, 'closable']);
    fs.writeFileSync(flag, '');
    expect([one(same), p.close().items]).toEqual([1, ['R-1: stale evidence (later-run-failed)']]);
    expect([one('node -e "process.exit(3)"'), p.close().verdict]).toEqual([1, 'not-closable']); // does not hide the failure either
    fs.unlinkSync(flag);
    expect([one(same), p.close().verdict]).toEqual([0, 'closable']);
  }, 180_000);

  it('V5-13:212 V5-13:220 jobs keep the controller and operation that started them, and the requirement keeps its id and scope, across the cleanup', () => {
    const p = start(ASK, { as: 'first' }); const [a, b] = [p.as('first'), p.as('second')];
    expect(a('controller', 'acquire').code).toBe(0);
    expect(a('plan', 'job', 'start', 'accepted', 'verify', '--key', 'k1', '--scope', 'src/price.js').code).toBe(0);
    expect(a('plan', 'job', 'end', 'accepted', 'success', 'one.log').code).toBe(0);
    expect(a('plan', 'job', 'start', 'running', 'verify', '--key', 'k2', '--scope', 'src/label.js').code).toBe(0);
    const req = () => { const r = JSON.parse(p.m('detail', 'R-1').out); return { id: r.id, text: r.text, span: r.span, tasks: r.tasks.map((x) => x.id) }; };
    const jobs = () => p.plan().jobs.map(({ jobId, kind, key, scope, status, by, startedAt }) => ({ jobId, kind, key, scope, status, by, startedAt }));
    const [r0, j0] = [req(), jobs()];
    expect(j0.map((j) => [j.jobId, j.scope, j.status, j.by])).toEqual([['accepted', 'src/price.js', 'success', { session: 'first', generation: 1 }], ['running', 'src/label.js', 'running', { session: 'first', generation: 1 }]]);
    cleanUp(p.root); commitAll(p.root);
    a('plan', 'candidate', git(p.root, 'rev-parse', 'HEAD'), '1.0.1');
    expect(a('controller', 'release').code).toBe(0); expect(b('controller', 'acquire').code).toBe(0);
    expect(a('plan', 'milestone', 'M1', 'done').code).toBe(1); // the earlier controller no longer writes
    expect(b('verify', 'all', 'test', ALL, '--run').code).toBe(0);
    expect([req(), jobs()]).toEqual([r0, j0]);
    expect(p.runs()[0]).toMatchObject({ expected: [{ text: expect.stringContaining('src/old-price.js') }], producer: { generation: 2 } });
  }, 180_000);

  it('V5-13:215 a decision keeps the task, requirement and candidate it was made for and asks for a new look when the candidate moves', () => {
    const p = start(); const head = git(p.root, 'rev-parse', 'HEAD');
    p.m('plan', 'decision', 'keep-js', 'rounding stays with the caller, no shared option', '--task', 'T-1', '--req', 'R-1', '--scope', 'src/label.js');
    expect(p.plan().decisions).toMatchObject([{ id: 'keep-js', taskId: 'T-1', reqId: 'R-1', scope: 'src/label.js', candidate: head }]);
    expect(p.m('plan', 'show').out).not.toContain('reassess');
    cleanUp(p.root); commitAll(p.root); p.m('plan', 'candidate', git(p.root, 'rev-parse', 'HEAD'), '1.0.1');
    expect(p.plan().decisions[0]).toMatchObject({ candidate: head, stale: true });
    expect(p.m('plan', 'show').out).toMatch(/decision keep-js \(made on superseded candidate [0-9a-f]+; reassess\)/);
    p.m('plan', 'decision', 'keep-js', 'rounding stays with the caller, confirmed after the cleanup', '--task', 'T-1', '--req', 'R-1');
    expect(p.m('plan', 'show').out).not.toContain('reassess');
  }, 180_000);

  it('V5-13:270 after the cleanup the ordinary lookup names the one owner and doctor accepts the project', () => {
    const p = start(); const owners = () => { tool(p.root, 'refresh-index'); return [...new Set(tool(p.root, 'query-index', 'discount').match(/src\/(?:old-)?price\.js/g))].sort(); };
    expect(owners()).toEqual(['src/old-price.js', 'src/price.js']);
    cleanUp(p.root); expect(owners()).toEqual(['src/price.js']);
    const d = ukit(prefix, p.root, ['doctor']); expect(d.status, d.stdout + d.stderr).toBe(0);
  }, 180_000);
});

// V5-04 acceptance A10 (master §17, items 321-340, 420): one shared contract wanted by two requests, one independent
// branch, one dependent writer, one memory-heavy job. Everything runs through the INSTALLED project (golden install
// clone): installed hooks, bin/ukit, and the scripts under <project>/.claude/ukit/... with REAL git worktrees.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, runInstalledHook, runNode, denied, TIMEOUT } from './_harness.js';

let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

const SID = 'a10-session';
const PROMPT = 'Change formatPrice in src/contract.js to print two decimals with a currency symbol. Make src/dependent.js render the receipt line using formatPrice. Add a changelog entry in src/independent.js.';
const hook = (s, event, matcher, payload) => runInstalledHook(s, event, matcher, { session_id: SID, ...payload });
const agent = (s, id, text) => hook(s, 'PreToolUse', 'MultiEdit|NotebookEdit|Agent|Task', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: text, prompt: text, subagent_type: 'general-purpose', run_in_background: true } });
const endAgent = (s, id) => hook(s, 'UserPromptSubmit', null, { prompt: `<task-notification><tool-use-id>${id}</tool-use-id><status>completed</status></task-notification>` });
const mission = (s, ...a) => ukit(s, ['mission', ...a, '--session', SID]);
const planJson = (s) => JSON.parse(ukit(s, ['mission', 'plan', 'json']).stdout);
const closeCheck = (s) => JSON.parse(mission(s, 'close-check', '--json').stdout);
const events = (s) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/events.*\.jsonl$/.test(e.name)) out.push(...fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))); } };
  const root = path.join(s.project, '.ukit/storage/mission');
  if (fs.existsSync(root)) walk(root);
  return out;
};
const installed = (s, rel) => path.join(s.project, '.claude/ukit', rel);
// Run an ES module snippet against the INSTALLED runtime; prints one JSON line.
const evalInstalled = (s, body) => {
  const r = runNode(s, ['--input-type=module', '-e', body]);
  if (r.status !== 0) throw new Error(`installed snippet failed: ${r.stderr.slice(-600)}`);
  return JSON.parse(r.stdout.trim().split('\n').pop());
};

const git = (dir, args, env = {}) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 30000, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const OLD_CONTRACT = 'export const formatPrice = (cents) => String(cents / 100);\n';
// Specified behaviour: two decimals with currency.
const CONTRACT_V1 = 'export const formatPrice = (cents) => `$${(cents / 100).toFixed(2)}`;\n';
// New spec (interface input change): ISO code suffix.
const CONTRACT_V2 = 'export const formatPrice = (cents) => `${(cents / 100).toFixed(2)} USD`;\n';
const DEPENDENT = "import { formatPrice } from './contract.js';\nexport const receiptLine = (cents) => `Total: ${formatPrice(cents)}`;\n";
const MAIN = "import { receiptLine } from './dependent.js';\nprocess.stdout.write(receiptLine(1999));\n";
const INDEPENDENT = "export const changelog = ['1.1.0: receipt line'];\n";

// Real git repo with linked worktrees, outside the project dir. Returns helpers to land through the INSTALLED
// land-worktree.mjs in strict dependency order.
function repoFixture(s) {
  const common = path.join(s.base, 'repo');
  fs.mkdirSync(common);
  git(common, ['init', '-q', '-b', 'main']);
  git(common, ['config', 'user.email', 'a10@example.invalid']);
  git(common, ['config', 'user.name', 'A10']);
  put(common, 'package.json', '{"name":"a10","type":"module"}\n');
  put(common, 'src/contract.js', OLD_CONTRACT);
  git(common, ['add', '-A']);
  git(common, ['commit', '-qm', 'seed']);
  const base = git(common, ['rev-parse', 'HEAD']);
  const wt = (name, from) => { const d = path.join(s.base, name); git(common, ['worktree', 'add', '-q', '-b', `a10/${name}`, d, from]); return d; };
  const land = (task, src, dst, baseCommit, targets) => {
    const scope = path.join(s.base, `${task}.scope.json`);
    const receipt = path.join(s.base, `${task}.receipt.json`);
    fs.writeFileSync(scope, JSON.stringify({ schemaVersion: 1, taskId: task, baseCommit, sourceRoot: fs.realpathSync(src), destinationRoot: fs.realpathSync(dst), sourceHead: git(src, ['rev-parse', 'HEAD']), destinationHead: git(dst, ['rev-parse', 'HEAD']), targetPaths: targets }));
    const r = runNode(s, [installed(s, 'index/land-worktree.mjs'), '--scope', scope, '--receipt', receipt]);
    return { status: r.status, json: JSON.parse(r.stdout || 'null'), receipt: fs.existsSync(receipt) ? JSON.parse(fs.readFileSync(receipt, 'utf8')) : null };
  };
  const commitAll = (dir, msg) => { git(dir, ['add', '-A']); git(dir, ['commit', '-qm', msg]); return git(dir, ['rev-parse', 'HEAD']); };
  return { common, base, wt, land, commitAll };
}

// Full composed integration: owner first, dependent worktree created only from the landed contract, independent last.
function integrate(s, contract = CONTRACT_V1) {
  const f = repoFixture(s);
  const dst = f.wt('dst', f.base);
  const owner = f.wt('owner', f.base);
  const indep = f.wt('indep', f.base);
  put(owner, 'src/contract.js', contract);
  put(indep, 'src/independent.js', INDEPENDENT);
  f.commitAll(indep, 'independent work');
  const lOwner = f.land('TASK-101', owner, dst, f.base, ['src/contract.js']);
  const afterContract = f.commitAll(dst, 'integrate shared contract');
  const dep = f.wt('dep', afterContract);
  put(dep, 'src/dependent.js', DEPENDENT);
  put(dep, 'src/main.js', MAIN);
  const lDep = f.land('TASK-102', dep, dst, afterContract, ['src/dependent.js', 'src/main.js']);
  f.commitAll(dst, 'integrate dependent');
  const lIndep = f.land('TASK-103', indep, dst, f.base, ['src/independent.js']);
  f.commitAll(dst, 'integrate independent');
  return { ...f, dst, owner, dep, indep, afterContract, lOwner, lDep, lIndep };
}
const runMain = (dir) => spawnSync(process.execPath, ['src/main.js'], { cwd: dir, encoding: 'utf8', timeout: 30000 });
// Copy the integrated candidate into the installed project so mission evidence binds to its file hashes.
const adopt = (s, dst, files) => { for (const rel of files) put(s.project, rel, fs.readFileSync(path.join(dst, rel), 'utf8')); };
const CAND = ['src/contract.js', 'src/dependent.js', 'src/main.js', 'src/independent.js'];

describe('V5-04 A10 shared contract, dependent writer, independent branch, heavy job (installed project)', () => {
  it('[321-324] conflicting edits of one shared contract get exactly one owner (installed task claim)', () => {
    const s = cloneSandbox(golden);
    const r = evalInstalled(s, `
      const m = await import(${JSON.stringify(installed(s, 'runtime/resumable-run.mjs'))});
      const root = ${JSON.stringify(s.project)};
      const a = await m.acquireTaskClaim(root, 'TASK-001', { owner: 'deleg:request-a', sessionId: 's' });
      const b = await m.acquireTaskClaim(root, 'TASK-001', { owner: 'deleg:request-b', sessionId: 's' });
      const again = await m.acquireTaskClaim(root, 'TASK-001', { owner: 'deleg:request-a', sessionId: 's' });
      const other = await m.acquireTaskClaim(root, 'TASK-002', { owner: 'deleg:request-b', sessionId: 's' });
      const read = await m.readTaskClaim(root, 'TASK-001');
      console.log(JSON.stringify({ a: a.ok, b, again: again.ok, other: other.ok, owner: read.claim.owner, active: read.active }));`);
    expect(r.a).toBe(true);
    expect(r.b.ok).toBe(false);
    expect(r.b.claim.owner).toBe('deleg:request-a');
    expect(r.again).toBe(true); // the owner keeps / refreshes its own claim
    expect(r.other).toBe(true); // a different (non-shared) task is not blocked
    expect(r).toMatchObject({ owner: 'deleg:request-a', active: true });
  }, TIMEOUT * 2);

  it('[325-327,333] the dependent starts only after the contract is ready; the independent branch is offered while the owner runs', () => {
    const s = cloneSandbox(golden);
    hook(s, 'UserPromptSubmit', null, { prompt: PROMPT });
    fs.writeFileSync(path.join(s.project, 'plan.json'), JSON.stringify({
      objective: 'receipt price contract',
      milestones: [
        { id: 'M-setup', title: 'scaffold', status: 'done' },
        { id: 'M-contract', title: 'shared formatPrice contract', after: ['M-setup'] },
        { id: 'M-dependent', title: 'receipt line uses contract', after: ['M-contract'] },
        { id: 'M-independent', title: 'changelog entry', after: ['M-setup'] },
      ],
    }));
    expect(ukit(s, ['mission', 'plan', 'set', 'plan.json']).status).toBe(0);
    expect(ukit(s, ['mission', 'plan', 'job', 'start', 'job-contract', 'worker', '--blocks', 'M-contract', '--key', 'contract']).status).toBe(0);
    const during = planJson(s).nextStep;
    expect(during.kind).toBe('await-job');
    expect(during.jobs.map((j) => j.blocks)).toEqual(['M-contract']);
    // the independent branch may proceed; the dependent (declared after the contract) may not
    expect(during.ready.milestone).toBe('M-independent');
    expect(during.ready.milestone).not.toBe('M-dependent');
    expect(ukit(s, ['mission', 'plan', 'job', 'end', 'job-contract', 'success', 'contract ready']).status).toBe(0);
    expect(ukit(s, ['mission', 'plan', 'milestone', 'M-contract', 'done', 'contract accepted']).status).toBe(0);
    expect(ukit(s, ['mission', 'plan', 'milestone', 'M-independent', 'done', 'changelog']).status).toBe(0);
    const after = planJson(s).nextStep;
    expect(after).toMatchObject({ kind: 'milestone', milestone: 'M-dependent' });
  }, TIMEOUT * 4);

  it('[328-329] independent and owner dispatches overlap (installed cap counts both); dependent dispatch is recorded after the owner ended', () => {
    const s = cloneSandbox(golden);
    hook(s, 'UserPromptSubmit', null, { prompt: PROMPT });
    expect(denied(agent(s, 'w-contract', 'implement shared contract src/contract.js'))).toBe(false);
    expect(denied(agent(s, 'w-indep', 'add changelog src/independent.js'))).toBe(false);
    const dispatches = () => events(s).filter((e) => e.kind === 'dispatch');
    expect(dispatches()).toHaveLength(2); // both started before either ended: they overlapped
    endAgent(s, 'w-contract');
    expect(denied(agent(s, 'w-dep', 'implement dependent src/dependent.js using the final contract'))).toBe(false);
    const order = dispatches().map((e) => JSON.stringify(e.data)).map((d) => ['w-contract', 'w-indep', 'w-dep'].find((id) => d.includes(id)));
    expect(order).toEqual(['w-contract', 'w-indep', 'w-dep']);
  }, TIMEOUT * 6);

  it('[330-332] the memory-heavy job is admitted under its own budget, isolated and serial although workers > 1', () => {
    const s = cloneSandbox(golden);
    const r = evalInstalled(s, `
      const t = await import(${JSON.stringify(installed(s, 'index/test-batches.mjs'))});
      const files = ['tests/unit/a.test.js', 'tests/unit/b.test.js', 'tests/unit/heavy.test.js', 'tests/unit/c.test.js', 'tests/unit/d.test.js'];
      const inv = t.buildInventory({ files, tests: null });
      const history = { files: { 'tests/unit/heavy.test.js': { isolatedPeakMb: 1800, ms: 60000 }, 'tests/unit/a.test.js': { isolatedPeakMb: 100, ms: 10 } } };
      const plan = t.planBatches(inv, { batchFiles: 10, workers: 3, history });
      console.log(JSON.stringify({ plan, verify: t.verifyPlan(inv, plan) }));`);
    const heavy = r.plan.find((b) => b.files.includes('tests/unit/heavy.test.js'));
    expect(heavy).toMatchObject({ files: ['tests/unit/heavy.test.js'], solo: true, workers: 1, memMb: 1800 });
    const light = r.plan.filter((b) => b !== heavy);
    expect(light.flatMap((b) => b.files).sort()).toEqual(['tests/unit/a.test.js', 'tests/unit/b.test.js', 'tests/unit/c.test.js', 'tests/unit/d.test.js']);
    expect(light.every((b) => b.workers > 1 && b.workers <= 3)).toBe(true); // slot capacity 3 != heavy budget 1
    expect(r.verify).toEqual({ missing: [], duplicated: [], extra: [] });
  }, TIMEOUT * 2);

  it('[334-336] outputs integrate in dependency order and the combined candidate uses the FINAL contract (shared file + dependent output)', () => {
    const s = cloneSandbox(golden);
    const g = integrate(s);
    for (const l of [g.lOwner, g.lDep, g.lIndep]) { expect(l.status).toBe(0); expect(l.json.status).toBe('landed'); expect(l.receipt.status).toBe('landed'); }
    // dependency order: the dependent worktree was cut from the commit that already carries the contract
    expect(git(g.dep, ['show', 'HEAD:src/contract.js']) + '\n').toBe(CONTRACT_V1);
    expect(g.lDep.receipt.baseCommit).toBe(g.afterContract);
    expect(g.lOwner.receipt.changedPaths).toEqual(['src/contract.js']);
    expect(git(g.dst, ['log', '--format=%s', '--reverse', `${g.base}..HEAD`]).split('\n')).toEqual(['integrate shared contract', 'integrate dependent', 'integrate independent']);
    // 335: shared file holds the specified behaviour (bytes), and behaves that way
    expect(fs.readFileSync(path.join(g.dst, 'src/contract.js'), 'utf8')).toBe(CONTRACT_V1);
    const fmt = spawnSync(process.execPath, ['--input-type=module', '-e', "import {formatPrice as f} from './src/contract.js'; process.stdout.write([f(1999), f(5), f(100000)].join('|'))"], { cwd: g.dst, encoding: 'utf8' });
    expect(fmt.stdout).toBe('$19.99|$0.05|$1000.00');
    // 336: dependent output equals what the FINAL contract produces
    const run = runMain(g.dst);
    expect(run.status).toBe(0);
    const expected = spawnSync(process.execPath, ['--input-type=module', '-e', "import {formatPrice as f} from './src/contract.js'; process.stdout.write('Total: ' + f(1999))"], { cwd: g.dst, encoding: 'utf8' }).stdout;
    expect(run.stdout).toBe(expected);
    expect(run.stdout).toBe('Total: $19.99');
    expect(run.stdout).not.toBe(`Total: ${19.99}`); // not the pre-contract behaviour
    expect(fs.readFileSync(path.join(g.dst, 'src/independent.js'), 'utf8')).toBe(INDEPENDENT);
  }, TIMEOUT * 4);

  it('[337-338] changing the contract input re-evaluates the dependent and keeps the independent evidence', () => {
    const s = cloneSandbox(golden);
    const g = integrate(s);
    adopt(s, g.dst, CAND);
    hook(s, 'UserPromptSubmit', null, { prompt: PROMPT });
    const verify = (t, ref, files) => mission(s, 'verify', t, 'test', `true # ${ref}`, '--run', '--files', files);
    expect(verify('T-1', 'contract-test', 'src/contract.js').out).toMatch(/verified AC-/);
    expect(verify('T-2', 'dependent-test', 'src/contract.js,src/dependent.js,src/main.js').out).toMatch(/verified AC-/);
    expect(verify('T-3', 'independent-test', 'src/independent.js').out).toMatch(/verified AC-/);
    expect(closeCheck(s)).toMatchObject({ verdict: 'closable', stale: [] });
    // new spec for the shared contract
    const g2 = integrate(cloneSandbox(golden), CONTRACT_V2);
    adopt(s, g2.dst, ['src/contract.js']);
    const run = runMain(s.project);
    expect(run.stdout).toBe('Total: 19.99 USD'); // dependent now follows the NEW contract bytes
    const stale = closeCheck(s);
    expect(stale.verdict).toBe('not-closable');
    expect(stale.requirements).toMatchObject({ total: 3, satisfied: 1 });
    const staleFiles = stale.stale.flatMap((x) => x.files).sort();
    expect(stale.stale).toHaveLength(2); // contract AC + dependent AC re-evaluated
    expect(new Set(staleFiles)).toEqual(new Set(['src/contract.js']));
    expect(stale.stale.flatMap((x) => x.files)).not.toContain('src/independent.js');
    // re-verify only the affected work; the independent AC is not touched
    expect(verify('T-1', 'contract-test-v2', 'src/contract.js').status).toBe(0);
    expect(verify('T-2', 'dependent-test-v2', 'src/contract.js,src/dependent.js,src/main.js').status).toBe(0);
    expect(closeCheck(s)).toMatchObject({ verdict: 'closable', stale: [] });
  }, TIMEOUT * 8);

  it('[339-340,420] integrated verification runs on the combined candidate through bin/ukit: A10 passes only when the observed chain is consistent', () => {
    const s = cloneSandbox(golden);
    const g = integrate(s);
    // ownership observed (one landed receipt per task, each owns its own paths, no overlap)
    const owned = [g.lOwner, g.lDep, g.lIndep].map((l) => l.receipt.changedPaths);
    expect(owned).toEqual([['src/contract.js'], ['src/dependent.js', 'src/main.js'], ['src/independent.js']]);
    expect(new Set(owned.flat()).size).toBe(owned.flat().length);
    // the final verification executes the combined candidate itself, then is recorded as evidence on that candidate
    const run = runMain(g.dst);
    expect(run.status).toBe(0);
    expect(run.stdout).toBe('Total: $19.99');
    adopt(s, g.dst, CAND);
    hook(s, 'UserPromptSubmit', null, { prompt: PROMPT });
    expect(mission(s, 'verify', 'all', 'test', `true # node-src-main.js-exit-${run.status}`, '--run', '--files', CAND.join(',')).out).toMatch(/verified AC-1, AC-2, AC-3/);
    const check = mission(s, 'close-check', '--json');
    expect(check.status).toBe(0);
    expect(JSON.parse(check.stdout)).toMatchObject({ verdict: 'closable', requirements: { total: 3, satisfied: 3 }, stale: [] });
    // plan-level evidence is bound to the combined candidate
    fs.writeFileSync(path.join(s.project, 'plan.json'), JSON.stringify({ objective: 'receipt price contract', milestones: [{ id: 'M-final', title: 'integrated verification' }] }));
    expect(ukit(s, ['mission', 'plan', 'set', 'plan.json']).status).toBe(0);
    expect(ukit(s, ['mission', 'plan', 'evidence', 'test', 'combined-candidate', 'node src/main.js exit 0']).status).toBe(0);
    expect(planJson(s).evidence.some((e) => e.kind === 'test' && e.ref === 'combined-candidate' && e.ok === true)).toBe(true);
  }, TIMEOUT * 6);
});

// @test-size medium
// b29 lane C3 attribution + test-performance engineering (skill-router-core.mjs state,
// runtime/async-lock.mjs, index/test-batches.mjs): in-flight managed Skill/Playbook work keeps
// its ORIGINAL controller/operation id across a continuation and never leaks across controllers
// (V5-16:090); the shared state lock attributes in-flight work to a stamped owner and never
// steals a live holder's lock (V5-16:212 owner surface); and a material test-performance failure
// has an exact recovery condition — the real test-batches runner records the failed operation
// under its runId, marks the file in history, and the rerun targets the previously failed file
// first and passes (V5-16:209). Cases: 3
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { routeInProcess } from '../../helpers/routerInProcess.js';
import { withAsyncLock } from '../../../template_project/.claude/ukit/runtime/async-lock.mjs';
import { priorityTiers } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const RUNNER = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'test-batches.mjs');

let base;
afterEach(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); base = null; });

const begin = () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-c3-attr-')));
  const root = path.join(base, 'proj');
  const home = path.join(base, 'home');
  fs.mkdirSync(root); fs.mkdirSync(home);
  execFileSync('git', ['init', '-q'], { cwd: root });
  return { base, root, home };
};

const payload = (root, sid, prompt) => ({ session_id: sid, hook_event_name: 'UserPromptSubmit', cwd: root, prompt });
const readState = (root) => JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));

describe('b29 C3: attribution of in-flight work and test-performance recovery', () => {
  it('[C3-skill-attribution-090] managed Skill/Playbook routing keeps its original controller and operation id: a same-session continuation continues the minted task instance, a different controller mints its own', async () => {
    const { root, home } = begin();
    const taskPrompt = 'docs/AI_HANDOFF/tasks/TASK-101.md execute this task now';
    const first = await routeInProcess(payload(root, 's1', taskPrompt), { root, home });
    expect(first.exitCode, String(first.stderr).slice(0, 300)).toBe(0);
    const state = readState(root);
    expect(state.sessionId).toBe('s1');
    expect(typeof state.taskInstanceId).toBe('string');
    expect(state.taskInstanceId.length).toBeGreaterThan(8);
    expect(state.taskIdOrigin).toBe('fresh'); // minted by THIS controller/operation
    const original = state.taskInstanceId;
    // in-flight continuation: same session keeps the ORIGINAL controller/operation id
    const cont = await routeInProcess(payload(root, 's1', 'tiep tuc'), { root, home });
    expect(cont.exitCode).toBe(0);
    const contState = readState(root);
    expect(contState.taskInstanceId).toBe(original);
    expect(contState.taskIdOrigin).toBe('continue');
    // a different controller (session) is bound to its own operation id, never the original's
    const other = await routeInProcess(payload(root, 's2', taskPrompt), { root, home });
    expect(other.exitCode).toBe(0);
    const otherState = readState(root);
    expect(otherState.sessionId).toBe('s2');
    expect(otherState.taskInstanceId).toBeTruthy();
    expect(otherState.taskInstanceId).not.toBe(original);
  });

  it('[C3-lock-attribution-212] shared-state lock work is attributable to a stamped owner: a contender is refused busy while the live holder keeps its stamp, and a provably dead holder is reclaimed', async () => {
    const { base: _b } = begin();
    const target = path.join(_b, 'state.json');
    const ownerFile = `${target}.lock/owner`;
    let release;
    const holder = withAsyncLock(target, { deadlineMs: 5000 }, () => new Promise((resolve) => { release = resolve; }));
    const readOwner = async () => {
      for (let i = 0; i < 400; i += 1) {
        try { return JSON.parse(fs.readFileSync(ownerFile, 'utf8')); } catch { await new Promise((r) => setTimeout(r, 10)); }
      }
      throw new Error(`owner stamp never became readable (holder outcome: ${await Promise.race([
        holder.then((v) => `resolved ${JSON.stringify(v)}`, (e) => `rejected: ${e?.stack || e?.message || e}`),
        new Promise((r) => setTimeout(() => r('pending'), 200)),
      ])}`);
    };
    // the holder's mkdir+stamp is durable and attributable
    const owner1 = await readOwner();
    expect(owner1.pid).toBe(process.pid);
    expect(typeof owner1.token).toBe('string');
    expect(owner1.token).toMatch(new RegExp(`^${process.pid}-`));
    // contender: refused busy, the LIVE holder's lock is never stolen
    const contender = await withAsyncLock(target, { deadlineMs: 200 }, () => expect.unreachable('must not run'));
    expect(contender).toMatchObject({ ok: false, reason: 'busy' });
    expect(contender.waitedMs).toBeGreaterThanOrEqual(150);
    const ownerAfter = await readOwner();
    expect(ownerAfter.token).toBe(owner1.token); // original owner stamp intact
    release();
    const released = await holder;
    expect(released).toMatchObject({ ok: true });
    // new operation takes the lock with its own attribution stamp (read while still held)
    let owner2 = null;
    const second = await withAsyncLock(target, { deadlineMs: 2000 }, () => { owner2 = JSON.parse(fs.readFileSync(ownerFile, 'utf8')); return 'ran'; });
    expect(second).toMatchObject({ ok: true, value: 'ran' });
    expect(owner2.pid).toBe(process.pid);
    expect(owner2.token).not.toBe(owner1.token);
    // a provably dead holder's stale-LOOKING lock is reclaimable (never guessed — validated)
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
    const deadPid = Number(dead.stdout.trim());
    fs.mkdirSync(`${target}.lock`, { recursive: true });
    fs.writeFileSync(ownerFile, JSON.stringify({ pid: deadPid, token: `${deadPid}-dead`, ts: Date.now() - 60000 }));
    let reclaimedOwner = null;
    const reclaimed = await withAsyncLock(target, { staleMs: 200, deadlineMs: 3000 }, () => { reclaimedOwner = JSON.parse(fs.readFileSync(ownerFile, 'utf8')); return 'reclaimed'; });
    expect(reclaimed).toMatchObject({ ok: true, value: 'reclaimed' });
    expect(reclaimedOwner.token).not.toBe(`${deadPid}-dead`);
  });

  it('[C3-testperf-recovery-209] a material test-performance failure has an exact recovery condition: the real runner attributes the failure to its run, history marks the file, and the rerun targets the failed file first and passes', { timeout: 180_000 }, async () => {
    const { base: _b, root: fixture } = begin();
    fs.writeFileSync(path.join(fixture, 'package.json'), JSON.stringify({ name: 'b29-fixture', private: true, devDependencies: { vitest: '*' } }));
    fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(fixture, 'node_modules'), 'dir');
    fs.mkdirSync(path.join(fixture, 'tests'), { recursive: true });
    const testFile = path.join(fixture, 'tests', 'regression.test.js');
    fs.writeFileSync(testFile, "import { it, expect } from 'vitest';\nit('fixture must pass after fix', () => { expect(1 + 1).toBe(3); });\n");
    const env = { ...process.env, HOME: path.join(_b, 'home'), USERPROFILE: path.join(_b, 'home') };
    // run 1: the real entry point fails the material failure, attributed to its run
    const run1 = spawnSync(process.execPath, [RUNNER, 'run', '--root', fixture], { encoding: 'utf8', env, timeout: 120_000 });
    expect(run1.status, `run1 stderr: ${String(run1.stderr).slice(-500)}`).not.toBe(0);
    const runsDir = path.join(fixture, '.ukit/storage/test-batches/runs');
    const runIds = fs.readdirSync(runsDir).sort();
    expect(runIds.length).toBe(1);
    const summary1 = JSON.parse(fs.readFileSync(path.join(runsDir, runIds[0], 'summary.json'), 'utf8'));
    expect(summary1.runId).toBe(runIds[0]); // the operation is attributed to its recorded run id
    expect(summary1.verdict).toBe('FAIL');
    expect(summary1.failedIds.some((id) => id.includes('regression.test.js'))).toBe(true);
    const historyPath = path.join(fixture, '.ukit/storage/test-batches/history.json');
    const history1 = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
    expect(history1.files['tests/regression.test.js'].failed).toBe(true);
    // exact recovery condition: the rerun targets the previously failed file FIRST
    const tiers = priorityTiers(['tests/regression.test.js', 'tests/fresh.test.js'], { history: history1, focus: [] });
    expect(tiers.get('tests/regression.test.js')).toBe(0);
    expect(tiers.get('tests/fresh.test.js')).toBeGreaterThan(0);
    // the fix lands, the rerun of the same entry point passes
    fs.writeFileSync(testFile, "import { it, expect } from 'vitest';\nit('fixture must pass after fix', () => { expect(1 + 1).toBe(2); });\n");
    const run2 = spawnSync(process.execPath, [RUNNER, 'run', '--root', fixture], { encoding: 'utf8', env, timeout: 120_000 });
    const runIds2 = fs.readdirSync(runsDir).sort();
    expect(runIds2.length).toBe(2);
    const summary3 = JSON.parse(fs.readFileSync(path.join(runsDir, runIds2[1], 'summary.json'), 'utf8'));
    expect(summary3.verdict).toBe('PASS');
    expect(summary3.failedIds).toEqual([]);
    expect(run2.status).toBe(0);
  });
});

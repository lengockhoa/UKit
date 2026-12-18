// @test-size medium
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { cloneTree } from '../helpers/fastFixture.js';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// P1 final acceptance — "continue" must resume the SAME task instance (real router state, real task-instance
// ids) and nothing else: no reactivation of a completed task, no bypass of a blocker, no read-only upgrade,
// no obligation/evidence leak into a new task or another session.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const CONTINUE = ['tiếp tục', 'tiếp tục thôi', 'continue', 'go on', 'continue the previous implementation task'];
const IMPL = 'Fix the login bug and run the tests.';
const READ_ONLY = 'Explain why this code fails. Do not change anything.';

// Golden scratch project built once; each case clones it and routes asynchronously, so cases run concurrently.
let golden;
const dirs = [];
beforeAll(() => {
  golden = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cont-gold-'));
  fs.mkdirSync(path.join(golden, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(golden, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(golden, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(golden, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(golden, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterAll(() => { for (const d of [golden, ...dirs]) fs.rmSync(d, { recursive: true, force: true }); });

function mkRoute() {
  const tmp = cloneTree(golden, fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cont-')));
  dirs.push(tmp);
  return (prompt, sessionId = 'S1') => new Promise((resolve, reject) => {
    // This suite pins continuation ownership semantics, not latency: concurrent cases under release-gate load can
    // overrun the router's 3000 ms self-deadline (exit 0 before the route is published, so the next prompt mints a
    // new task). Same headroom as historicalSemanticMetamorphic / nativePublicationRouting.
    const child = execFile(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000' }, timeout: 20000, encoding: 'utf8' }, (err) => {
      if (err) return reject(err);
      resolve(JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8')));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ session_id: sessionId, prompt }));
  });
}
// The scratch project has no resolver output: pin the lane the way a real route would.
const mutating = (s) => ({ ...s, routeSummary: { ...s.routeSummary, executionMode: 'local-fix',
  executionContract: { ...(s.routeSummary?.executionContract ?? {}), completionEvidence: ['write-evidence', 'verification-evidence'] } } });
const done = (s) => ({ taskInstanceId: s.taskInstanceId, sessionId: s.sessionId, writeSucceeded: true, writeAttempted: true, verificationSucceeded: true, verificationAttempted: true });

describe.concurrent.each(CONTINUE)('continuation "%s"', (word) => {
  it('ACTIVE: resumes the same task instance and contract, debt intact until real evidence', async () => {
    const route = mkRoute();
    const a = await route(IMPL);
    const b = await route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    expect(b.routingContext.mutationOrder).toBe(true);
    expect(evaluateCompletion({ state: mutating(b), ledger: {} }).continue).toBe(true); // no evidence yet
    expect(evaluateCompletion({ state: mutating(b), ledger: done(b) }).continue).toBe(false); // real evidence completes
  });

  it('COMPLETE: continuing a finished task asks for no new work and demands no new debt', async () => {
    const route = mkRoute();
    const a = await route(IMPL);
    const ledger = done(a);
    expect(evaluateCompletion({ state: mutating(a), ledger }).complete).toBe(true);
    const b = await route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    const r = evaluateCompletion({ state: mutating(b), ledger });
    expect(r.continue).toBe(false);
    expect(r.complete).toBe(true);
  });

  it('BLOCKED: continuing never crosses a recorded blocker or fabricates completion', async () => {
    const route = mkRoute();
    const a = await route(IMPL);
    const ledger = { ...done(a), blocker: { kind: 'verification-loop', visible: true, detail: 'yarn test failed 2 times' } };
    const b = await route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    const r = evaluateCompletion({ state: mutating(b), ledger });
    expect(r).toMatchObject({ continue: false, complete: false, outcome: 'blocked' });
  });

  it('READ_ONLY: continuing an analysis task never becomes an implementation task', async () => {
    const route = mkRoute();
    const a = await route(READ_ONLY);
    const b = await route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    expect(b.routingContext.mutationOrder).toBe(false);
    expect(b.routeSummary?.executionContract?.taskKind).toBe('READ_ONLY');
    expect(evaluateCompletion({ state: b, ledger: {} }).continue).toBe(false);
  });

  it('CROSS-SESSION: another session saying the same word inherits neither order, task id nor evidence', async () => {
    const route = mkRoute();
    const a = await route(IMPL, 'S1');
    const c = await route(word, 'S2');
    expect(c.taskInstanceId).not.toBe(a.taskInstanceId);
    expect(c.routingContext.mutationOrder).toBe(false);
    expect(evaluateCompletion({ state: c, ledger: done(a) }).continue).toBe(false); // read-only/no-order, but never satisfied BY the foreign ledger
  });
});

describe.concurrent('new task never inherits the old task\'s obligations or evidence', () => {
  it('a fresh implementation prompt gets a new task id and is NOT satisfied by the finished task\'s ledger', async () => {
    const route = mkRoute();
    const a = await route(IMPL);
    const finished = done(a);
    const b = await route('Add a retry option to the export feature and test it.');
    expect(b.taskInstanceId).not.toBe(a.taskInstanceId);
    expect(b.routingContext.mutationOrder).toBe(true);
    const r = evaluateCompletion({ state: mutating(b), ledger: finished });
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
  });

  it('a fresh read-only prompt after a blocked task is not blocked by the old blocker', async () => {
    const route = mkRoute();
    const a = await route(IMPL);
    const blocked = { ...done(a), blocker: { kind: 'verification-loop', visible: true, detail: 'old failure' } };
    const b = await route(READ_ONLY);
    expect(b.taskInstanceId).not.toBe(a.taskInstanceId);
    const r = evaluateCompletion({ state: b, ledger: blocked });
    expect(r.outcome).not.toBe('blocked');
  });

  it('"continue" with no previous task in the session does not invent an implementation order', async () => {
    const route = mkRoute();
    const b = await route('continue', 'fresh-session');
    expect(b.routingContext.mutationOrder).toBe(false);
    expect(evaluateCompletion({ state: b, ledger: {} }).continue).toBe(false);
  });
});

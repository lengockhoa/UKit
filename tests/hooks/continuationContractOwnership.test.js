import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cont-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt, sessionId = 'S1') {
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp }, input: JSON.stringify({ session_id: sessionId, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}
// The scratch project has no resolver output: pin the lane the way a real route would.
const mutating = (s) => ({ ...s, routeSummary: { ...s.routeSummary, executionMode: 'local-fix',
  executionContract: { ...(s.routeSummary?.executionContract ?? {}), completionEvidence: ['write-evidence', 'verification-evidence'] } } });
const done = (s) => ({ taskInstanceId: s.taskInstanceId, sessionId: s.sessionId, writeSucceeded: true, writeAttempted: true, verificationSucceeded: true, verificationAttempted: true });

describe.each(CONTINUE)('continuation "%s"', (word) => {
  it('ACTIVE: resumes the same task instance and contract, debt intact until real evidence', () => {
    const a = route(IMPL);
    const b = route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    expect(b.routingContext.mutationOrder).toBe(true);
    expect(evaluateCompletion({ state: mutating(b), ledger: {} }).continue).toBe(true); // no evidence yet
    expect(evaluateCompletion({ state: mutating(b), ledger: done(b) }).continue).toBe(false); // real evidence completes
  });

  it('COMPLETE: continuing a finished task asks for no new work and demands no new debt', () => {
    const a = route(IMPL);
    const ledger = done(a);
    expect(evaluateCompletion({ state: mutating(a), ledger }).complete).toBe(true);
    const b = route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    const r = evaluateCompletion({ state: mutating(b), ledger });
    expect(r.continue).toBe(false);
    expect(r.complete).toBe(true);
  });

  it('BLOCKED: continuing never crosses a recorded blocker or fabricates completion', () => {
    const a = route(IMPL);
    const ledger = { ...done(a), blocker: { kind: 'verification-loop', visible: true, detail: 'yarn test failed 2 times' } };
    const b = route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    const r = evaluateCompletion({ state: mutating(b), ledger });
    expect(r).toMatchObject({ continue: false, complete: false, outcome: 'blocked' });
  });

  it('READ_ONLY: continuing an analysis task never becomes an implementation task', () => {
    const a = route(READ_ONLY);
    const b = route(word);
    expect(b.taskInstanceId).toBe(a.taskInstanceId);
    expect(b.routingContext.mutationOrder).toBe(false);
    expect(b.routeSummary?.executionContract?.taskKind).toBe('READ_ONLY');
    expect(evaluateCompletion({ state: b, ledger: {} }).continue).toBe(false);
  });

  it('CROSS-SESSION: another session saying the same word inherits neither order, task id nor evidence', () => {
    const a = route(IMPL, 'S1');
    const c = route(word, 'S2');
    expect(c.taskInstanceId).not.toBe(a.taskInstanceId);
    expect(c.routingContext.mutationOrder).toBe(false);
    expect(evaluateCompletion({ state: c, ledger: done(a) }).continue).toBe(false); // read-only/no-order, but never satisfied BY the foreign ledger
  });
});

describe('new task never inherits the old task\'s obligations or evidence', () => {
  it('a fresh implementation prompt gets a new task id and is NOT satisfied by the finished task\'s ledger', () => {
    const a = route(IMPL);
    const finished = done(a);
    const b = route('Add a retry option to the export feature and test it.');
    expect(b.taskInstanceId).not.toBe(a.taskInstanceId);
    expect(b.routingContext.mutationOrder).toBe(true);
    const r = evaluateCompletion({ state: mutating(b), ledger: finished });
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
  });

  it('a fresh read-only prompt after a blocked task is not blocked by the old blocker', () => {
    const a = route(IMPL);
    const blocked = { ...done(a), blocker: { kind: 'verification-loop', visible: true, detail: 'old failure' } };
    const b = route(READ_ONLY);
    expect(b.taskInstanceId).not.toBe(a.taskInstanceId);
    const r = evaluateCompletion({ state: b, ledger: blocked });
    expect(r.outcome).not.toBe('blocked');
  });

  it('"continue" with no previous task in the session does not invent an implementation order', () => {
    const b = route('continue', 'fresh-session');
    expect(b.routingContext.mutationOrder).toBe(false);
    expect(evaluateCompletion({ state: b, ledger: {} }).continue).toBe(false);
  });
});

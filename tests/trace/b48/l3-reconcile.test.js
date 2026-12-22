// "Treat mismatched source identity or candidate scope at task ownership, Goal binding, and operation reservation as a condition to reconcile before using the result." Every value is read from an installed project driven through its registered hooks and CLI.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drive } from './_l3-reconcile-drive.js';

let X;
beforeAll(() => { X = drive(); }, 600_000);
afterAll(() => X?.I.clean());
const LINE = '[mission] Reconcile before using the result of worker ';
const context = (o) => { const j = o.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l).hookSpecificOutput).filter((h) => h?.additionalContext?.includes(LINE)); return j; };

describe('a result from another source or candidate is reconciled first', () => {
  it('V5-02:077 a moved task revision or candidate is named with both values before the result is used, a matching result is not, and a foreign owner or candidate never counts', () => {
    expect([X.install, X.plan]).toEqual([0, 0]);
    // Goal binding: the worker's candidate against the Goal's candidate now
    expect(X.same.end.out).not.toContain(LINE); expect(X.after.end.out).not.toContain(LINE);
    const cand = context(X.candidate.end.out); expect(cand).toHaveLength(1); expect(cand[0].hookEventName).toBe('PostToolUse');
    expect(cand[0].additionalContext).toContain(`${LINE}w-cand: the plan candidate was cand-one at launch and is cand-two now.`);
    // task ownership: the source requirement moved on, and another session cannot settle the worker
    expect(context(X.revised.end.out)[0].additionalContext).toMatch(/result of worker w-rev: T-1 was r1 at launch and is r2 now\./);
    expect(X.foreign.exit).not.toBe(0); expect(X.foreign.out).toContain('foreign-dispatch): it belongs to session rec-a');
    // a background worker reports through a host notification, Codex through the CLI
    expect(X.background.end.out).toContain(`${LINE}w-bg: the plan candidate was cand-two at launch and is cand-three now.`);
    expect(X.cliEnd.exit).toBe(0); expect(X.cliEnd.out).toContain(`${LINE}c1: the plan candidate was cand-three at launch and is cand-four now.`);
    // operation reservation: the job reserved for one candidate does not succeed with a result from another
    expect(X.jobEnd.out).toMatch(/job gate recorded as failure: .*cand-five.*cand-four/); expect(X.jobs.filter((j) => j.jobId === 'gate')).toEqual([expect.objectContaining({ jobId: 'gate', outcome: 'failure', candidateMismatch: { requested: 'cand-four', executed: 'cand-five' } })]);
    // it is advice: nothing was refused and the next step runs
    for (const o of [X.same, X.candidate, X.after, X.revised, X.background]) { expect(o.start.exit.concat(o.end.exit).every((c) => c === 0)).toBe(true); expect(o.end.out).not.toMatch(/"decision"|permissionDecision/); }
    expect(X.next.denied).toBe(false); expect(X.next.r.out.trim()).toBe('go on');
  });
});

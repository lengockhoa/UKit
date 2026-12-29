// @test-size small
// Owner decision: the mission-continuity gate decides the end of a turn on the CURRENT owner prompt only, refuses at most once per
// owner prompt, and lets a completion gate that already verified the end (strict or light) through. Older prompts' items stay
// recorded (release and close-check still enforce them). Joined orders are not closed by one check.
// Budget: small (7 cases), one temp mission per case, removed in afterEach.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { evaluateMissionGate, normalizeEvaluatorStdout } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(() => { cleanRoots(); });

const FIX = 'The exported value a in src/a.js is wrong, it must be 2. Fix it and verify.';
const JOINED = 'Two things please. 1) bin/top.js prints 2. 2) out/summary.csv with one line per number. 3) a in src/price.js becomes 2.';
const gate = (c, merged = { decision: null }) => evaluateMissionGate({ merged, projectRoot: c.projectRoot, payload: { session_id: 's1' } });

describe('the end verified by the completion gate is not asked for again', () => {
  it('a strict pass (completeVerified) releases a prompt that splits into several requirements', async () => {
    const c = await setup('s1'); await feed(c, FIX);
    const r = await gate(c, { decision: null, completeVerified: true });
    expect(r.decision).not.toBe('block');
  });
  it('a light check release does the same', async () => {
    const c = await setup('s1'); await feed(c, FIX);
    expect((await gate(c, { decision: null, gateRelease: 'light-verified' })).decision).not.toBe('block');
  });
  it('joined orders in one prompt are not closed by one strict pass', async () => {
    const c = await setup('s1'); await feed(c, JOINED);
    expect((await gate(c, { decision: null, completeVerified: true })).decision).toBe('block');
  });
  it('an earlier prompt\'s open item keeps its own gate: the release needs every live item to belong to this prompt', async () => {
    const c = await setup('s1'); await feed(c, 'Add a CSV export to the reports page.'); await feed(c, FIX);
    expect((await gate(c, { decision: null, completeVerified: true })).decision).toBe('block');
  });
});

describe('what the gate asks for when nothing verified the end', () => {
  it('only the current prompt\'s requirements are named; the earlier one stays out of the message', async () => {
    const c = await setup('s1'); await feed(c, 'Add a CSV export to the reports page.'); await feed(c, 'Also add pagination to the audit table.');
    const r = await gate(c);
    expect(r.decision).toBe('block'); expect(r.reason).toContain('pagination'); expect(r.reason).not.toContain('CSV export');
  });
  it('at most one refusal per owner prompt; a new owner prompt gets its own', async () => {
    const c = await setup('s1'); await feed(c, 'Add a CSV export to the reports page.');
    expect((await gate(c)).decision).toBe('block');
    const second = await gate(c);
    expect(second.decision).not.toBe('block'); expect(second.systemMessage).toContain('already asked once');
    await feed(c, 'Also add pagination to the audit table.');
    expect((await gate(c)).decision).toBe('block');
  });
});

describe('the evaluator output keeps the strict-pass mark', () => {
  it('completeVerified survives normalisation', () => {
    expect(normalizeEvaluatorStdout('{"completeVerified":true}')).toEqual({ kind: 'complete', completeVerified: true });
  });
});

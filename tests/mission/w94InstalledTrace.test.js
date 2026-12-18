// @test-size medium
// Wave 9 (N=4) V5-12: a real delegated task traced through the ORDINARY installed path (shipped hooks via the
// hook-chain-runner, `bin/ukit mission verify`), from the user command to integrated verification. Lifecycle spans and
// the dependency graph are derived only from the recorded mission journal, never synthesised.
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { installBase, removeTmp, project } from './w81InstalledPathHarness.js';
import { spansFromMissionEvents, lateCompletionControl, criticalPath, delegationTiming, workSplit } from '../../scripts/bench/delegation-trace.mjs';

beforeAll(installBase);
afterAll(removeTmp);

const bgStart = (p, id, task) => p.hook({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: `Command running in background with ID: ${task}` } });
const bgEnd = (p, task) => p.prompt(`<task-notification><task-id>${task}</task-id><status>completed</status></task-notification>`);

function runTask(p) {
  p.prompt('Add a CSV export to src/report.js.');
  p.agent('d1', 'Edit src/report.js');
  bgStart(p, 'b1', 'job1');
  p.done('d1');
  bgEnd(p, 'job1');
  return p.cli('verify', 'AC-1', 'test', 'true # yarn test report.test.js passed', '--run');
}

describe('installed trace of one delegated task', { timeout: 60000 }, () => {
  // V5-12 #262 #271
  it('traces the task from the user command to integrated verification through the installed runtime boundary', () => {
    const p = project();
    const v = runTask(p);
    expect(v.code).toBe(0);
    expect(v.out).toMatch(/verified AC-1 by test/);
    const spans = spansFromMissionEvents(p.events());
    expect(spans.map((s) => s.id)).toEqual(['queue:prompt', 'dispatch:d1', 'job:job1', 'verify:AC-1']);
    const prompt = p.events().find((e) => e.kind === 'prompt' && e.data.origin === 'user');
    const ac = p.events().find((e) => e.kind === 'ac.update');
    const t = delegationTiming(spans);
    expect(t.status).toBe('verified');
    expect(t.startMs).toBe(prompt.ts);
    expect(t.verifiedAtMs).toBe(ac.ts);
    expect(t.totalMs).toBe(ac.ts - prompt.ts);
  });

  // V5-12 #61 #66
  it('the dependency graph of the real spans gives a critical path that ends at the verified deliverable', () => {
    const p = project();
    runTask(p);
    const spans = spansFromMissionEvents(p.events());
    const verify = spans.find((s) => s.verified);
    expect(verify.deps.sort()).toEqual(['dispatch:d1', 'job:job1']);
    const cp = criticalPath(spans);
    expect(cp.path[0]).toBe('queue:prompt');
    expect(cp.path.at(-1)).toBe('verify:AC-1');
    for (const s of spans) { expect(s.endMs).toBeGreaterThanOrEqual(s.startMs); }
  });

  // V5-12 #263
  it('names the prerequisite that controls late completion: the longer of the two parallel branches', () => {
    const p = project();
    runTask(p);
    const spans = spansFromMissionEvents(p.events());
    const late = lateCompletionControl(spans);
    const branches = spans.filter((s) => s.kind === 'execution');
    const longest = branches.reduce((a, b) => ((b.endMs - b.startMs) > (a.endMs - a.startMs) ? b : a));
    expect(late.controller).toBe(longest.id);
    expect(late.path).toEqual(['queue:prompt', longest.id, 'verify:AC-1']);
    // stretching the other branch moves control to it: the controller is derived, not fixed
    const other = branches.find((s) => s.id !== longest.id);
    const stretched = spans.map((s) => (s.id === other.id ? { ...s, startMs: s.startMs - 100000 } : s));
    expect(lateCompletionControl(stretched).controller).toBe(other.id);
  });

  // V5-12 #263 #262
  it('without integrated verification the trace stays unverified and no late-completion controller is claimed', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/report.js');
    p.done('d1');
    const spans = spansFromMissionEvents(p.events());
    expect(spans.some((s) => s.verified)).toBe(false);
    expect(delegationTiming(spans)).toMatchObject({ status: 'unverified', totalMs: null, verifiedAtMs: null });
    expect(lateCompletionControl(spans)).toMatchObject({ controller: null, reason: 'no verified deliverable on the critical path' });
  });

  // V5-12 #67
  it('a dispatch denied by the installed file-conflict guard becomes abandoned work, separated from useful progress', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/shared.js');
    const r = p.agent('d2', 'Fix src/shared.js');
    expect(r.verdict.permissionDecision).toBe('deny');
    p.done('d1');
    p.cli('verify', 'AC-1', 'test', 'true # yarn test ok', '--run');
    const spans = spansFromMissionEvents(p.events());
    expect(spans.find((s) => s.id === 'dispatch:d2')).toMatchObject({ outcome: 'abandoned', output: false });
    expect(spans.find((s) => s.verified).deps).toEqual(['dispatch:d1']);
    expect(workSplit(spans)).toMatchObject({ abandonedCount: 1, usefulCount: 3 });
  });
});

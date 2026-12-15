// @test-size medium
// Wave 9 (N=4) V5-01: /ukit:sol-review from the installed command asset through the installed settings.json chains
// (UserPromptExpansion -> sol-review-gate + skill-router, UserPromptSubmit -> mission-capture, PreToolUse Agent) to the
// first eligible dispatch and on to `bin/ukit mission verify`. A fake Codex CLI on PATH stands in for the reviewer host.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { installBase, removeTmp, project, REPO } from './w94InstalledStopHarness.js';
import { spansFromMissionEvents, delegationTiming } from '../../scripts/bench/delegation-trace.mjs';

beforeAll(installBase);
afterAll(removeTmp);

const SETTINGS = JSON.parse(fs.readFileSync(path.join(REPO, 'template_project/.claude/settings.json'), 'utf8'));
// The UserPromptExpansion chain for sol-review exactly as the shipped settings.json resolves it.
function expansionChain() {
  const entry = SETTINGS.hooks.UserPromptExpansion.find((m) => new RegExp(m.matcher).test('ukit:sol-review'));
  return [...entry.hooks[0].command.matchAll(/hooks\/([\w.-]+)":(\d+)/g)].map((m) => `${m[1]}:${m[2]}`);
}
const GOAL = 'Add a CSV export to src/report.js';
const expand = (p, args, sid = 's1') => p.chain(expansionChain(), { session_id: sid, hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: args });
const solState = (p, sid = 's1') => JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/sol-review', `${sid}.json`), 'utf8'));

describe('V5-01 sol-review command resolution on the installed path', { timeout: 60000 }, () => {
  // V5-01 #42
  it('resolves from the shipped command asset and settings matcher to the installed gate handler', () => {
    const cmd = fs.readFileSync(path.join(REPO, 'template_project/.claude/commands/ukit/sol-review.md'), 'utf8');
    expect(cmd).toMatch(/Preflight already ran in the `UserPromptExpansion` hook/);
    expect(cmd).toMatch(/Goal: \$ARGUMENTS/);
    expect(expansionChain()).toEqual(['sol-review-gate.mjs:30', 'skill-router.sh:20']);
    const p = project({ codex: true });
    const r = expand(p, GOAL);
    expect(r.code).toBe(0);
    expect(r.raw).toMatch(/\[ukit sol-review ACTIVE — advisor mode\] Advisor: Sol unic-sol/);
    // the handler the matcher resolves to is the one that owns the state it wrote
    expect(solState(p)).toMatchObject({ schema: 'ukit-sol-review/1', sessionId: 's1' });
  });

  // V5-01 #48 #55
  it('intake binds the goal to the owning session task with its preflight; that bound task is the ready condition', () => {
    const p = project({ codex: true });
    expand(p, GOAL);
    const st = solState(p);
    const task = st.tasks[st.activeTaskId];
    expect(task.goal).toBe(GOAL);
    expect(task.goals).toEqual([{ text: GOAL, source: 'sol-review' }]);
    expect(task.preflight.details).toMatchObject({ reviewerModel: 'unic-sol', effort: 'high' });
    expect(task).toMatchObject({ cancelled: false, jobs: [], final: null });
    expect(st.worktree).toBe(fs.realpathSync(p.root));
  });

  // V5-01 #50 #249 #58
  it('a capability lost before execution blocks intake with an exact message and writes no state; restoring it admits', () => {
    const p = project({ codex: false });
    const r = expand(p, GOAL);
    expect(r.code).toBe(2);
    expect(r.raw).toMatch(/Không tìm thấy Codex CLI/);
    expect(r.raw).toMatch(/UKit tự thử lại Sol review ở lượt sau/);
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/sol-review', 's1.json'))).toBe(false);
    p.installCodex();
    const ok = expand(p, GOAL);
    expect(ok.code).toBe(0);
    expect(solState(p).tasks[solState(p).activeTaskId].goal).toBe(GOAL);
  });
});

describe('V5-01 sol-review intake to first eligible work and verification', { timeout: 60000 }, () => {
  function journey() {
    const p = project({ codex: true });
    expect(expand(p, GOAL).code).toBe(0);
    p.say(`/ukit:sol-review ${GOAL}`);
    const a = p.agent('d1');
    p.chain(['mission-capture.mjs:8'], { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd1', tool_input: {}, tool_response: { status: 'completed' } });
    const v = p.cli('verify', 'AC-1', 'test', 'true # yarn test report.test.js passed', '--run');
    return { p, a, v };
  }

  // V5-01 #342 #422
  it('the same production path goes intake, captured requirement, first dispatch, then installed CLI verification', () => {
    const { p, a, v } = journey();
    expect(a.deny).toBe(null);
    const ev = p.events();
    const order = ev.map((e) => e.kind).filter((k) => ['prompt', 'req.add', 'goal.activate', 'dispatch', 'dispatch.end', 'ac.update'].includes(k));
    expect(order).toEqual(['prompt', 'req.add', 'goal.activate', 'dispatch', 'dispatch.end', 'ac.update']);
    expect(ev.find((e) => e.kind === 'req.add').data.req.text).toBe(`/ukit:sol-review ${GOAL}`);
    expect(ev.find((e) => e.kind === 'dispatch').data).toMatchObject({ toolUseId: 'd1', host: 'claude' });
    expect(v.code).toBe(0);
    expect(v.out).toMatch(/verified AC-1 by test/);
    expect(ev.find((e) => e.kind === 'ac.update').data.evidence).toMatchObject({ kind: 'test', ref: 'true # yarn test report.test.js passed', taskId: 'T-1' });
  });

  // V5-01 #427
  it('records the end-to-end elapsed time from the journal and states the host proof scope', () => {
    const { p } = journey();
    const t = delegationTiming(spansFromMissionEvents(p.events()));
    const first = p.events().find((e) => e.kind === 'prompt');
    const acu = p.events().find((e) => e.kind === 'ac.update');
    expect(t).toMatchObject({ status: 'verified', startMs: first.ts, verifiedAtMs: acu.ts, totalMs: acu.ts - first.ts });
    expect(t.totalMs).toBeGreaterThan(0);
    // host proof scope: claude hook payloads on the installed chain, codex reviewer faked, verify via the bin/ukit CLI path
    expect(p.events().find((e) => e.kind === 'goal.activate').data.engine).toBe('claude');
    expect(p.events().find((e) => e.kind === 'dispatch').data.host).toBe('claude');
  });
});

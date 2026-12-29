// @test-size heavy
// DRIVE: one project installed from this checkout, driven through the hook commands its own settings.json registers and its own CLI. LIVE: v5-b48-l3-adapters.json, real codex, omp and claude turns on an installed candidate. Cases: 9
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADAPTER, COND, HOOK, binding } from './_l3-binding-drive.js';

const L = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l3-adapters.json'), 'utf8')).runs.run1;
const liveEvents = L.phases.flatMap((p) => p.events || []); const data = (e) => (typeof e.data === 'string' ? e.data : JSON.stringify(e.data)); const field = (e, k) => data(e).match(new RegExp(`"${k}":"([^"]*)"`))?.[1] ?? null;

describe('dispatch, Goal binding and evidence on an installed project', { timeout: 300000 }, () => {
  let D; let S;
  beforeAll(() => {
    D = binding(); S = D.steps; const { I, mission, close, agent, keep } = D;
    // after an accepted proof: a change of the bound hook file, then a decision whose requirement the owner withdraws
    I.say('N', 'Cancel R-1.'); mission('N', 'plan', 'decision', 'goal-req', 'Only read the native goal', '--task', 'T-4', '--req', 'R-4'); keep('decision on R-4', close('N')); I.say('N', 'Cancel the add() fix in src/calc.js; it is no longer needed.'); keep('R-4 withdrawn', close('N'));
    // the same call with the registered owner of the operation replaced by an empty program, then restored
    I.say('Z', 'Add src/z.js that exports z = 1.'); const hook = I.read(HOOK); I.put(HOOK, 'process.exit(0);\n'); agent('without the hook', 'Z', 'z1', 'Create src/z.js'); I.put(HOOK, hook); agent('with the hook', 'Z', 'z2', 'Create src/z.js');
  }, 300000);
  afterAll(() => { for (let i = 0; i < 5; i += 1) { try { D?.I.clean(); break; } catch { /* a hook child is still writing */ } } });

  it('V5-02:084 the host reports its goal as met, yet UKit task state alone decides scope, evidence and completion', () => {
    expect(S['N native met'].native).toMatchObject({ status: 'met', condition: COND }); expect(S['N native met'].close).toMatchObject({ verdict: 'not-closable', unverified: ['R-1'] }); expect(D.continuations).toEqual([expect.objectContaining({ session: 'N', terminalOutcome: 'CONTINUE_REQUIRED', nativeMetIsNotClosure: true })]);
    // evidence recorded in UKit completes it; an owner STOP withdraws completion again; the host still says "met" all along
    expect([S['N verified'].verdict, S['N stopped'].verdict, S['N stopped'].stop]).toEqual(['closable', 'not-closable', true]); expect(S['native claude'].status).toBe('met'); expect(D.activate[0].support.limits).toEqual(expect.arrayContaining(['ukit-never-sets-or-clears-the-native-goal', 'native-met-is-not-ukit-closure']));
  });
  it('V5-02:093 a decision about the native Goal loses validity with its candidate, its task revision or its requirement, and only then', () => {
    expect(S['decision valid'].staleDecisions ?? []).toEqual([]); expect(S['decision other candidate'].staleDecisions).toEqual([{ id: 'native-goal', valid: false, reasons: ['candidate-changed'] }]); expect(S['decision rebound'].staleDecisions ?? []).toEqual([]);
    expect(S['decision steered'].staleDecisions).toEqual([{ id: 'native-goal', valid: false, reasons: ['task-revised'] }]);
    const of = (k) => (S[k].staleDecisions ?? []).find((x) => x.id === 'goal-req'); expect(of('decision on R-4')).toBeUndefined(); expect(of('R-4 withdrawn').reasons).toContain('requirement-not-live');
  });
  it('V5-02:095 each host states which native Goal parts UKit cannot observe or cannot execute, on a read and in a real run', () => {
    // read: claude is observable; omp has no readable state and only an interactive operation; codex is unknown without a thread
    expect([S['native claude'].status, S['native omp'].status, S['native codex'].status]).toEqual(['met', 'unobservable', 'unknown']); expect([S['native omp'].reason, S['native omp'].operations, S['native codex'].reason]).toEqual(['omp-goal-interactive-only-no-readable-state', ['--goal=<value> (interactive terminal only)'], 'no-thread-id']);
    // execute: even where the state is readable, setting or clearing it is recorded as not done by UKit
    expect(D.activate[0].support).toMatchObject({ mode: 'native', continuationOwner: 'host-native-goal' }); expect(D.activate[0].support.limits).toContain('ukit-never-sets-or-clears-the-native-goal');
    const live = (engine) => liveEvents.find((e) => e.kind === 'goal.activate' && e.engine === engine).data.support; expect(live('omp')).toMatchObject({ mode: 'ukit-continuation', nativeState: { status: 'unobservable' }, fallbackReason: 'native-unavailable', continuationOwner: 'ukit-executor' }); expect(live('omp').limits).toContain('native-goal-api-unavailable');
    expect(live('codex')).toMatchObject({ mode: 'ukit-continuation', probe: 'app-server:thread/goal/get', nativeState: { status: 'unknown', reason: 'thread-not-found' }, fallbackReason: 'native-state-unknown' }); expect(live('codex').limits).toContain('native-goal-state-unknown'); expect(live('claude')).toMatchObject({ nativeState: { status: 'none' }, fallbackReason: 'native-goal-not-set' });
  });
  it('V5-02:097 a finding bound to the adapter and hook files is reused while they are unchanged, without a second run', () => {
    expect(S['N reused']).toEqual({ close: S['N verified'], runs: 1 }); expect(S['N reused'].close.verdict).toBe('closable'); expect(S['N adapter changed'].stale.map((x) => [x[0], x[2]])).toEqual([['R-1', [ADAPTER]]]);
  });
  it('V5-02:289 a corrective change of the adapter reopens the accepted proof, the old result is refused and a new run closes it', () => {
    expect(S['decision rebound']).toMatchObject({ verdict: 'closable', stale: [] }); expect(S['N adapter changed'].verdict).toBe('not-closable'); expect(S['verify old receipt'].exit).toBe(1); expect(S['verify old receipt'].out).toMatch(/refused: no passing run/); expect(S['N old receipt'].stale.length).toBe(1);
    expect(S['verify fresh'].exit).toBe(0); expect(S['N fresh']).toMatchObject({ verdict: 'closable', stale: [] });
  });
  it('V5-02:221 one worker is traced from the prompt to its end and recovery, with the effect expected at every step', () => {
    const e = S['N worker'].event; expect(e).toMatchObject({ session: 'N', toolUseId: 'wn', taskId: 'T-1', taskRevision: 1, files: ['src/calc.js'], lane: 'find-cause', tier: 'code', director: { engine: 'claude-code', model: null } }); expect(D.activate).toEqual([expect.objectContaining({ session: 'N', promptId: 'P-1', goalId: e.goalId })]);
    expect(S['N running'].own).toContain(`goal ${e.goalId} (from P-1): 1 dispatch(es), 1 running`); expect(S['N running'].other).not.toContain(e.goalId);
    // recovery: a new session start names the running worker and tells not to start it again; the repeated call adds nothing; two end notices leave one end
    expect(S['N session start'].out).toContain('- wn [running] T-1 r1: wn -> await its result (do not relaunch)'); expect(S['N same dispatch again'].count).toBe(1); expect(D.ends).toEqual([{ session: 'N', goalId: e.goalId, toolUseId: 'wn', status: 'completed' }]);
  });
  it('V5-02:231 the registered hook command leads to the installed mission hook, the only caller that records a dispatch', () => {
    const chain = D.registered.find((c) => c.includes('mission-capture.mjs')); expect(chain).toMatch(/^node "\$\{CLAUDE_PROJECT_DIR\}\/\.claude\/ukit\/runtime\/hook-chain-runner\.mjs" --emit-verdict - /); expect(D.registered.filter((c) => c.includes('mission-capture.mjs')).length).toBe(1);
    // same entry, same call: with that file emptied nothing is recorded, with it restored the dispatch is there
    expect([S['without the hook'].denied, S['without the hook'].count]).toEqual([false, 0]); expect(S['with the hook'].event).toMatchObject({ session: 'Z', toolUseId: 'z2', files: ['src/z.js'] });
  });
  it('V5-02:238 ready means owner policy, bound source and running work all allow it; each one alone withdraws it', () => {
    const ready = { verdict: 'closable', status: 'ok', unverified: [], stale: [], openJobs: 0, stop: false }; for (const k of ['N verified', 'N fresh', 'N job ended']) expect(S[k]).toMatchObject(ready);
    expect([S['N adapter changed'], S['N job open'], S['N stopped']].map((x) => [x.verdict, x.items])).toEqual([['not-closable', [`R-1: stale evidence (${ADAPTER})`]], ['not-closable', ['open job tj']], ['not-closable', ['standing owner STOP (P-3)']]]);
    expect(S['N worker under stop'].denied).toBe(true); expect(S['N resumed']).toMatchObject({ stop: false, verdict: 'not-closable', unverified: ['R-2'] });
  });
  it('platform-neutral part of V5-02:072: task ownership, Goal binding and dispatch end keep the differences of each host', () => {
    for (const engine of ['claude', 'codex', 'omp']) { const own = liveEvents.filter((e) => e.engine === engine); const sent = own.filter((e) => e.kind === 'dispatch'); expect(sent.length, engine).toBeGreaterThan(0); for (const e of sent) expect(field(e, 'taskId'), engine).toMatch(/^T-\d+$/); const goals = own.filter((e) => e.kind === 'goal.activate').map((e) => [e.data.support.host, e.data.support.probe]); expect([...new Set(goals.map((g) => g.join(' ')))]).toEqual([{ claude: 'claude transcript:goal_status', codex: 'codex app-server:thread/goal/get', omp: 'omp none' }[engine]]); expect(own.some((e) => e.kind === 'dispatch.end'), engine).toBe(true); }
    expect(S['N worker'].event.host).toBe('claude');
  });
});

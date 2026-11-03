// P0 (BAGuide incident): a direct owner STOP must not become a task, must owe no write/verification
// evidence, must not be undone by hook-originated text, and must leave NO automatic next turn.
// Layers: router (spawned skill-router.sh), ledger gate (evaluateCompletion), stop coordinator
// (runStopCoordinator) and the OMP bridge (runSessionStop). All replay/unit — not a live OMP proof.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { evaluateCompletion, readRouteState, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
const OWNER_STOP = `DỪNG THỰC THI PHIÊN NÀY.

Đây là yêu cầu pause/stop của owner, không phải yêu cầu tiếp tục Handoff,
sửa code, bổ sung evidence hoặc cập nhật tài liệu.

Không tạo thêm edit, commit, checkpoint, test hoặc archive verification
để đáp ứng completion gate. Không tự khôi phục run.

Chỉ trả lời một lần:
- Đã dừng hay chưa.
Nếu hook vẫn ép continuation sau yêu cầu dừng trực tiếp này, không tạo
công việc thay thế. Báo nguyên văn hook đó rồi chờ owner.`;
const GATE_TEXT = (task) => `UKit completion gate: missing write-evidence, verification-evidence. Pull one bounded indexed source slice, then make the requested Edit/Write in this continuation. [task=${task} contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none observed=none unmet=write-evidence,verification-evidence]`;
const MERGED_TEXT = (task) => `${GATE_TEXT(task)}\n[ukit-stop-coordinator] handoff-cursor also requested a block: UKit handoff run: Phase: blocked, but independent in-scope work is still executable (TASK-082=cancelled_superseded).\nCONTINUE IMMEDIATELY: execute the executable row(s) above.`;

let root;
const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
const shared = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-owner-stop-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(root, '.claude/ukit/index/publication-intent.mjs'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('owner STOP classification (pure)', () => {
  it('recognises a direct owner stop in either language, including the long real incident text', () => {
    for (const t of [OWNER_STOP, 'STOP.', 'Stop', 'Please pause everything now', 'Tạm dừng', 'Dừng lại', 'Hủy', 'Cancel the run']) {
      expect(classifyOwnerControl(t).kind, t.slice(0, 20)).toBe('stop');
    }
  });
  it('never treats a task, hook text, a quoted log or a tool-ish prompt as control', () => {
    for (const t of ['"STOP." was what I wrote and the hook kept going; fix src/hooks/stop.js', 'Stop. Then fix the login bug in src/auth/login.js and add tests',
      'Stop: the gate keeps firing, fix src/gate.js', '> STOP.\n> UKit completion gate: x\nFix src/hooks/stop.js',
      'Stop the service from crashing, fix it', 'stop work on foo', 'dùng yarn để build', CODING, GATE_TEXT('task-x'), MERGED_TEXT('task-x'),
      '[ukit-stop-coordinator] stop allowed', 'Why did it stop?', 'The hook said "STOP." and kept going, please investigate', '']) {
      expect(classifyOwnerControl(t).kind, t.slice(0, 30)).toBe(null);
    }
  });
});

describe('router: owner STOP is not a task', () => {
  it('keeps the SAME task id/contract, mints no CODE_IMPLEMENTATION, records the STOP marker', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: OWNER_STOP });
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.ownerControl).toMatchObject({ kind: 'stop', sessionId: 'S1' });
    expect(after.routeSummary.executionContract.completionEvidence).toEqual(first.routeSummary.executionContract.completionEvidence);
    expect(after.routingContext.lastExplicitUserPromptText).toBe(CODING);
  });

  it('hook-shaped text injected after the STOP is inert: no new task, STOP stays', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: OWNER_STOP });
    const stopped = shared();
    // the OMP branch does not contain the current continuation yet -> origin defaults to "user"
    for (const text of [GATE_TEXT('task-other'), MERGED_TEXT(first.taskInstanceId), '[ukit-stop-coordinator] handoff ownership UNKNOWN; cursor was not changed. Report BLOCKED and reconcile provenance.']) {
      route({ session_id: 'S1', prompt: text, ukit_harness: 'omp', ukit_prompt_origin: 'user' });
      const now = shared();
      expect(now.taskInstanceId).toBe(first.taskInstanceId);
      expect(now.ownerControl?.kind).toBe('stop');
      expect(now.routePersistenceRevision).toBe(stopped.routePersistenceRevision);
    }
  });

  it('a genuine new owner task ends the STOP and gets a fresh identity', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: OWNER_STOP });
    route({ session_id: 'S1', prompt: 'Add a retry option to src/net/client.js and add a unit test, then verify' });
    const next = shared();
    expect(next.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(next.ownerControl).toBeUndefined();
    expect(next.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
  });

  it('an explicit "continue" after STOP resumes the same task and drops the STOP', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: OWNER_STOP });
    route({ session_id: 'S1', prompt: 'continue' });
    const next = shared();
    expect(next.taskInstanceId).toBe(first.taskInstanceId);
    expect(next.ownerControl).toBeUndefined();
  });

  it('two-session isolation: S2 is unaffected by S1 STOP', () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S2', prompt: CODING });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    const s2 = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state/S2.json'), 'utf8'));
    expect(s2.ownerControl).toBeUndefined();
    const ledgerState = { ...s2 };
    const verdict = evaluateCompletion({ state: ledgerState, ledger: {}, cwd: root });
    expect(verdict.continue).toBe(true);
  });

  it('a STOP with no prior task creates no write/verification debt', () => {
    route({ session_id: 'S9', prompt: OWNER_STOP });
    const st = shared();
    const verdict = evaluateCompletion({ state: st, ledger: {}, cwd: root });
    expect(verdict.continue).toBe(false);
  });
});

describe('gate: STOP releases without evidence and never completes', () => {
  it('evaluateCompletion releases an owner-stopped task, complete:false, no missing evidence demanded', async () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    const state = await readRouteState(root, { session_id: 'S1' });
    const ledger = (await readExecutionLedger(root, { session_id: 'S1' })) || {};
    const verdict = evaluateCompletion({ state, ledger, cwd: root });
    expect(verdict.continue).toBe(false);
    expect(verdict.complete).toBe(false);
    expect(verdict.missingEvidence).toEqual([]);
    expect(verdict.gateRelease).toBe('owner-stop');
  });

  it('genuine unfinished work (no STOP) is still detected', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const state = await readRouteState(root, { session_id: 'S1' });
    const verdict = evaluateCompletion({ state, ledger: {}, cwd: root });
    expect(verdict.continue).toBe(true);
    expect(verdict.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
  });
});

// ── OMP bridge: STOP acceptance = no tool/mutation AND no automatic next turn (replay) ──────────
describe('OMP bridge: after a confirmed owner STOP no continuation or block is scheduled', () => {
  const bridge = () => import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
  const fakePi = () => { const sent = []; return { sent, pi: { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: (m, o) => sent.push({ m, o }), logger: { warn() {}, info() {} } } }; };
  const ctx = (id) => ({ cwd: root, sessionManager: { getSessionId: () => id, getSessionFile: () => path.join(root, `${id}.jsonl`) } });
  const stop = async (id, extra = {}) => { const { runSessionStop } = await bridge(); const f = fakePi(); return { out: await runSessionStop(f.pi, { type: 'session_stop', session_id: id }, { projectRoot: root, context: ctx(id), ...extra }), f }; };
  const writeCursor = (extra = '') => {
    fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), [`RunId: handoff-${'1'.repeat(64)}`, 'Command: handoff-fullstack', 'Goal: g', 'Base: main', 'Phase: blocked', 'Cursor: c', 'Next: TASK-082 cancelled_superseded', extra, ''].join('\n'));
  };

  it('STOP with missing write+verification evidence: no continue, no block, no extra context; duplicates/late stops stay released', async () => {
    route({ session_id: 'S1', prompt: CODING });
    expect((await stop('S1')).out).toMatchObject({ continue: true }); // control: unfinished work IS detected without STOP
    route({ session_id: 'S1', prompt: OWNER_STOP });
    for (let i = 0; i < 4; i += 1) {
      const { out, f } = await stop('S1');
      expect(out).toBeUndefined();
      expect(f.sent).toEqual([]);
    }
  });

  it('STOP over an UNKNOWN-ownership active cursor does not block and does not touch the cursor', async () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    writeCursor();
    const before = fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
    for (let i = 0; i < 3; i += 1) expect((await stop('S1')).out).toBeUndefined();
    expect(fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8')).toBe(before);
  });

  it('STOP over an OWNED cursor pauses it (Phase untouched) and schedules nothing', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    const st = shared();
    await bindHandoffRun({ projectRoot: root, runId: `handoff-${'1'.repeat(64)}`, sessionId: 'S1', taskInstanceId: st.taskInstanceId, routeGeneration: st.routeGeneration || st.taskInstanceId });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    writeCursor();
    expect((await stop('S1')).out).toBeUndefined();
    const cursor = fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
    expect(cursor).toMatch(/^Phase: blocked/m);
    expect(cursor).not.toMatch(/HANDOFF FULLSTACK COMPLETE/);
  });

  it('two-session isolation: S2 without a STOP is still gated', async () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    route({ session_id: 'S2', prompt: CODING });
    expect((await stop('S1')).out).toBeUndefined();
    expect((await stop('S2')).out).toMatchObject({ continue: true });
  });

  it('a genuine new owner task after STOP is gated again (explicit resume path)', async () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    route({ session_id: 'S1', prompt: 'Add a retry option to src/net/client.js and add a unit test, then verify' });
    expect((await stop('S1')).out).toMatchObject({ continue: true });
  });

  it('ownership UNKNOWN is finite: first stop blocks once, the continuation turn runs, an identical stop releases', async () => {
    route({ session_id: 'S9', prompt: 'Fix the typo in README.md' });
    writeCursor();
    writeCursor('x'); // active-phase cursor? keep Phase non-terminal below
    fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8').replace('Phase: blocked', 'Phase: build'));
    const before = fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
    const first = (await stop('S9')).out;
    expect(first).toMatchObject({ decision: 'block' });
    // Real turn evidence: the blocked stop's continuation turn runs (system origin),
    // so the next stop is a genuinely later stop — logical-stop identity is turn
    // evidence, not a wall-clock window.
    const { runBeforeAgentStart } = await import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
    const f = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: () => {}, logger: { warn() {}, info() {} } };
    await runBeforeAgentStart(f, { prompt: first.reason }, { projectRoot: root, context: { cwd: root, sessionManager: { getSessionId: () => 'S9', getSessionFile: () => path.join(root, 'S9.jsonl') } } });
    // dedupeWindowMs:0 skips the coordinator's own duplicate-callback cache so the
    // request actually reaches the UNKNOWN lane as a later stop.
    const second = await stop('S9', { dedupeWindowMs: 0 });
    expect(second.out === undefined || second.out.decision !== 'block').toBe(true);
    expect(fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8')).toBe(before);
  });

  it('coordinator-up: a continue:true continuation is marked like a block, and a release clears the mark', async () => {
    const { unknownOwnershipMarkForTest } = await import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
    route({ session_id: 'S7', prompt: CODING });
    const first = (await stop('S7')).out;
    expect(first).toMatchObject({ continue: true });
    // The coordinator stores this continue:true output as a replayable 'block' decision,
    // so the turn-advance override must cover it too (not only decision:'block').
    expect(unknownOwnershipMarkForTest(root, 'S7')).not.toBeNull();
    route({ session_id: 'S7', prompt: OWNER_STOP });
    expect((await stop('S7')).out).toBeUndefined();
    // A release is not replayable authority: the mark is cleared with it.
    expect(unknownOwnershipMarkForTest(root, 'S7')).toBeNull();
  });

  it('coordinator-up: a continuation turn inside the coordinator dedupe window still advances the finite exit', async () => {
    route({ session_id: 'S9', prompt: 'Fix the typo in README.md' });
    writeCursor();
    fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8').replace('Phase: blocked', 'Phase: build'));
    // Default dedupe window: the coordinator caches this block for ~2s.
    const first = (await stop('S9')).out;
    expect(first).toMatchObject({ decision: 'block' });
    const { runBeforeAgentStart } = await import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
    const f = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: () => {}, logger: { warn() {}, info() {} } };
    await runBeforeAgentStart(f, { prompt: first.reason }, { projectRoot: root, context: { cwd: root, sessionManager: { getSessionId: () => 'S9', getSessionFile: () => path.join(root, 'S9.jsonl') } } });
    // The turn is real evidence of a later stop: the cached dedupe block must NOT
    // swallow it, even though it is well inside the window.
    const second = (await stop('S9')).out;
    expect(second === undefined || second.decision !== 'block').toBe(true);
  });
});

describe('OMP bridge: callback-order replay (branch lacks the current continuation)', () => {
  it('a continuation the bridge itself emitted is routed as system origin even if the branch has no entry for it', async () => {
    const { runSessionStop, runBeforeAgentStart } = await import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const sent = [];
    const pi = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: (m) => sent.push(m), logger: { warn() {}, info() {} } };
    const context = { cwd: root, sessionManager: { getSessionId: () => 'S1', getSessionFile: () => path.join(root, 'S1.jsonl'), getBranch: () => [] } };
    const out = await runSessionStop(pi, { type: 'session_stop', session_id: 'S1' }, { projectRoot: root, context });
    expect(out.continue).toBe(true);
    await runBeforeAgentStart(pi, { prompt: out.additionalContext }, { projectRoot: root, context });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });
});

// ── Durability audit follow-ups (P0): who may end / forge / replay a STOP ───────────────────────
describe('STOP marker: only a genuine owner prompt ends it', () => {
  const standing = () => { route({ session_id: 'S1', prompt: CODING }); route({ session_id: 'S1', prompt: OWNER_STOP }); return shared(); };

  it('a compaction summary prompt keeps the same task and the STOP', () => {
    const stopped = standing();
    route({ session_id: 'S1', prompt: 'This session is being continued from a previous conversation that ran out of context. Summary: ...' });
    expect(shared().taskInstanceId).toBe(stopped.taskInstanceId);
    expect(shared().ownerControl?.kind).toBe('stop');
  });

  it('a promptless lifecycle event and a system-origin turn do not clear the STOP', () => {
    const stopped = standing();
    route({ session_id: 'S1', hook_event_name: 'SessionStart', source: 'compact' });
    route({ session_id: 'S1', prompt: 'continue', ukit_harness: 'omp', ukit_prompt_origin: 'system' });
    route({ session_id: 'S1', prompt: 'Please summarize the situation', ukit_harness: 'omp', ukit_prompt_origin: 'system' });
    expect(shared().taskInstanceId).toBe(stopped.taskInstanceId);
    expect(shared().ownerControl?.kind).toBe('stop');
  });

  it('hook-shaped gate text WITHOUT a standing STOP (expired/replayed continuation) mints no task', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: GATE_TEXT('task-gone'), ukit_harness: 'omp', ukit_prompt_origin: 'user' });
    route({ session_id: 'S1', prompt: '[ukit-stop-coordinator] handoff ownership UNKNOWN; report BLOCKED', ukit_harness: 'omp', ukit_prompt_origin: 'user' });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('a sessionless Stop payload is never released by another session\'s marker', async () => {
    const { ownerStopActive } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    expect(ownerStopActive({ sessionId: 'S1', ownerControl: { kind: 'stop', sessionId: 'S1' } }, {})).toBe(false);
    expect(ownerStopActive({ sessionId: 'S1', ownerControl: { kind: 'stop', sessionId: 'S1' } }, { session_id: 'S2' })).toBe(false);
    expect(ownerStopActive({ sessionId: 'S1', ownerControl: { kind: 'stop', sessionId: 'S1' } }, { session_id: 'S1' })).toBe(true);
  });
});

describe('route-task CLI is not an owner-control writer', () => {
  it('an interrupted publication keeps a standing STOP: the pending marker carries it and the gate still denies', async () => {
    const { persistSharedRouteState } = await import('../../template_project/.claude/ukit/index/route-task.mjs');
    const { ownerStopGovernsStart } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const { ownerStopState } = await import('../../template_project/.claude/ukit/runtime/stop-coordinator.mjs');
    const statePath = path.join(root, '.claude/ukit/skill-router-state.json');
    const sidecarPath = path.join(root, '.ukit/storage/cache/route-state/S1.json');
    fs.mkdirSync(path.dirname(sidecarPath), { recursive: true });
    const stopped = { sessionId: 'S1', taskInstanceId: 'task-A', routeGeneration: 'gen-A', ownerControl: { kind: 'stop', sessionId: 'S1', ts: Date.now() } };
    await persistSharedRouteState(statePath, stopped, { expectedRouteBytes: null });
    const observed = fs.readFileSync(sidecarPath, 'utf8');
    // Publication lands in the shared slot, then the sidecar commit fails: the marker is the only record left.
    const rename = fsp.rename.bind(fsp);
    let sidecarRenames = 0;
    const fault = vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
      if (to === sidecarPath && ++sidecarRenames === 2) throw Object.assign(new Error('injected sidecar failure'), { code: 'EIO' });
      return rename(from, to);
    });
    try { await persistSharedRouteState(statePath, { sessionId: 'S1', taskInstanceId: 'task-B', routeGeneration: 'gen-B' }, { expectedRouteBytes: observed }); }
    catch { /* expected: sidecar commit failed */ }
    finally { fault.mockRestore(); }
    const marker = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
    expect(marker.routePublicationIncomplete).toBe(true);
    expect(marker.ownerControl?.kind).toBe('stop');
    expect(await ownerStopGovernsStart(root, ['S1'])).toBe(true);
    expect((await ownerStopState({ projectRoot: root, payload: { session_id: 'S1' } })).active).toBe(true);
  });

  it('hook writer: a tool event interrupted after the shared write keeps the standing STOP on the pending marker', () => {
    // The publication fault fixture only intercepts the lowercase session file name (route-state/s1.json).
    fs.cpSync(path.resolve('template_project/.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true });
    route({ session_id: 's1', prompt: CODING });
    route({ session_id: 's1', prompt: OWNER_STOP });
    expect(shared().ownerControl?.kind).toBe('stop');
    const sidecarPath = path.join(root, '.ukit/storage/cache/route-state/s1.json');
    const fault = path.resolve('tests/hooks/fixtures/routePublicationFault.cjs');
    spawnSync(HOOK, [], {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, NODE_OPTIONS: `--require=${fault}`, LOG: path.join(root, 'fault.log'), FAULT_STEP: '2', FAULT_MODE: 'exit-after' },
      input: JSON.stringify({ session_id: 's1', tool_name: 'Edit', tool_input: { file_path: 'src/net/client.js', old_string: 'a', new_string: 'b' } }),
      encoding: 'utf8',
    });
    const marker = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
    expect(marker.routePublicationIncomplete).toBe(true);
    expect(marker.ownerControl?.kind).toBe('stop');
  });

  it('neither forges nor clears the STOP, whatever text it is given', () => {
    fs.cpSync(path.resolve('template_project/.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true });
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: OWNER_STOP });
    const sidecar = () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state/S1.json'), 'utf8'));
    expect(sidecar().ownerControl?.kind).toBe('stop');
    for (const text of ['continue', 'Add a retry option to src/net/client.js and add a unit test']) {
      spawnSync('node', [path.join(root, '.claude/ukit/index/route-task.mjs'), text, '--session-id', 'S1'], { cwd: root, encoding: 'utf8' });
      expect(sidecar().ownerControl?.kind, text).toBe('stop');
      expect(shared().ownerControl?.kind, text).toBe('stop');
    }
    // and it cannot forge one on a session that has none
    route({ session_id: 'S2', prompt: CODING });
    spawnSync('node', [path.join(root, '.claude/ukit/index/route-task.mjs'), 'STOP.', '--session-id', 'S2'], { cwd: root, encoding: 'utf8' });
    const s2 = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state/S2.json'), 'utf8'));
    expect(s2.ownerControl).toBeUndefined();
  });
});

describe('OMP bridge: own-continuation provenance is exact and single-use', () => {
  const mkPi = () => ({ exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage() {}, logger: { warn() {}, info() {} } });
  const mkCtx = () => ({ cwd: root, sessionManager: { getSessionId: () => 'S1', getSessionFile: () => path.join(root, 'S1.jsonl'), getBranch: () => [] } });

  it('a replay of the same text after it was consumed does not mint an owner task', async () => {
    const { runSessionStop, runBeforeAgentStart } = await import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const out = await runSessionStop(mkPi(), { type: 'session_stop', session_id: 'S1' }, { projectRoot: root, context: mkCtx() });
    await runBeforeAgentStart(mkPi(), { prompt: out.additionalContext }, { projectRoot: root, context: mkCtx() });
    await runBeforeAgentStart(mkPi(), { prompt: out.additionalContext }, { projectRoot: root, context: mkCtx() });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('a real owner request that quotes the gate text is a user task, not system origin', async () => {
    const { runSessionStop, runBeforeAgentStart } = await import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
    route({ session_id: 'S1', prompt: CODING });
    const out = await runSessionStop(mkPi(), { type: 'session_stop', session_id: 'S1' }, { projectRoot: root, context: mkCtx() });
    await runBeforeAgentStart(mkPi(), { prompt: `Log excerpt:\n${out.additionalContext}\nNow add a retry option to src/net/client.js and a unit test` }, { projectRoot: root, context: mkCtx() });
    expect(shared().taskIdOrigin).not.toBe('system');
  });
});

describe('handoff-resume: a standing STOP outranks the cursor on SessionStart:compact', () => {
  it('no resume injection for an OWNED active cursor while STOP stands', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    const st = shared();
    await bindHandoffRun({ projectRoot: root, runId: `handoff-${'1'.repeat(64)}`, sessionId: 'S1', taskInstanceId: st.taskInstanceId, routeGeneration: st.routeGeneration || st.taskInstanceId });
    fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), [`RunId: handoff-${'1'.repeat(64)}`, 'Command: handoff-fullstack', 'Goal: g', 'Base: main', 'Phase: build', 'Cursor: c', 'Next: TASK-001', ''].join('\n'));
    fs.mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
    for (const f of ['handoff-resume.sh']) fs.copyFileSync(path.resolve('template_project/.claude/hooks', f), path.join(root, '.claude/hooks', f));
    fs.cpSync(path.resolve('template_project/.claude/hooks'), path.join(root, '.claude/hooks'), { recursive: true });
    const run = () => spawnSync(path.join(root, '.claude/hooks/handoff-resume.sh'), [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: 'S1', cwd: root }), encoding: 'utf8' }).stdout;
    route({ session_id: 'S1', prompt: OWNER_STOP });
    expect(run()).toMatch(/owner STOP is standing/);
    expect(run()).not.toMatch(/HANDOFF RESUME/);
  });
});

// ── Queued-before-STOP delivery, explicit resume identity, long-lived STOP (supplemental round 1) ──
describe('owner STOP: order proof for queued input and same-work resume', () => {
  const bridge = () => import('../../template_project/.omp/hooks/pre/ukit-bridge.js');
  // REAL exec: deliveries must run the project's hook chain (a stub would make every assertion vacuous).
  const mkPi = () => ({
    exec: async (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { cwd: opts.cwd || root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' }); return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '', killed: false }; },
    sendMessage() {}, logger: { warn() {}, info() {} },
  });
  const ctx = (id) => ({ cwd: root, sessionManager: { getSessionId: () => id, getSessionFile: () => path.join(root, `${id}.jsonl`), getBranch: () => [] } });
  // runBeforeAgentStart executes the project's own hook chain: install it, or every delivery here is a no-op.
  beforeEach(() => { fs.cpSync(path.resolve('template_project/.claude/hooks'), path.join(root, '.claude/hooks'), { recursive: true }); fs.cpSync(path.resolve('template_project/.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true }); });
  const QUEUED = 'Also add a retry option to src/net/client.js and add a unit test, then verify';
  const RESUME = 'Tiếp tục: sửa lại lỗi trong src/auth/login.js rồi báo kết quả.';
  const input = async (id, text) => (await bridge()).observeOwnerInput({ text, session_id: id }, ctx(id));
  const deliver = async (id, text) => (await bridge()).runBeforeAgentStart(mkPi(), { prompt: text }, { projectRoot: root, context: ctx(id) });

  it('work queued BEFORE the STOP, delivered AFTER it, neither mints a task nor lifts the STOP', async () => {
    route({ session_id: 'Q1', prompt: CODING });
    const first = shared();
    await input('Q1', QUEUED);
    await input('Q1', OWNER_STOP);
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    const stopped = shared();
    await deliver('Q1', QUEUED);
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.ownerControl?.kind).toBe('stop');
    expect(after.routingContext.lastExplicitUserPromptText).toBe(stopped.routingContext.lastExplicitUserPromptText);
    // The unfinished obligations stay: the stop lane still releases, the task is NOT complete.
    const { evaluateCompletion } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    expect(evaluateCompletion({ state: after, payload: { session_id: 'Q1' }, ledger: {}, cwd: root })).toMatchObject({ complete: false, gateRelease: 'owner-stop' });
    // EXECUTION, not just identity: the queued work that the host delivered after the STOP cannot start a tool or a spawn.
    const b = await bridge();
    for (const toolName of ['bash', 'read', 'edit', 'task', 'web_fetch', 'some_new_tool']) {
      const r = await b.runToolCall(mkPi(), { toolName, input: { command: 'ls', path: 'src/net/client.js' }, toolCallId: `t-${toolName}` }, { projectRoot: root, context: ctx('Q1') });
      expect(r.block, toolName).toBe(true);
      expect(r.reason).toMatch(/Owner STOP/);
    }
    // ...while an independent session in the same repo still runs.
    const other = await b.runToolCall(mkPi(), { toolName: 'read', input: { path: 'README.md' }, toolCallId: 't-other' }, { projectRoot: root, context: ctx('Q2') });
    expect(other.block).toBe(false);
  });

  it('text the host never showed as input after a STOP is unproven and stays inert', async () => {
    route({ session_id: 'Q1', prompt: CODING });
    await input('Q1', OWNER_STOP);
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    const before = fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8');
    await deliver('Q1', 'Please also delete the build folder');
    expect(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8')).toBe(before);
  });

  it('a duplicate STOP and a late hook-shaped event after the STOP change nothing', async () => {
    route({ session_id: 'Q1', prompt: CODING });
    await input('Q1', OWNER_STOP);
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    const before = fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8');
    await input('Q1', OWNER_STOP);
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    route({ session_id: 'Q1', prompt: GATE_TEXT('task-late'), ukit_prompt_origin: 'user' });
    const st = shared();
    expect(st.ownerControl?.kind).toBe('stop');
    expect(JSON.parse(before).taskInstanceId).toBe(st.taskInstanceId);
  });

  it('a STOP joined into one delivered prompt with earlier queued work is still recognised as the STOP', async () => {
    route({ session_id: 'Q1', prompt: CODING });
    const first = shared();
    await input('Q1', QUEUED);
    await input('Q1', OWNER_STOP);
    await deliver('Q1', `${QUEUED}\n\n${OWNER_STOP}`);
    expect(shared().ownerControl?.kind).toBe('stop');
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('an explicit resume of the SAME work keeps the task identity and evidence; new work mints a new task', async () => {
    route({ session_id: 'Q1', prompt: CODING });
    const first = shared();
    await input('Q1', OWNER_STOP);
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    await input('Q1', RESUME);
    await deliver('Q1', RESUME);
    const resumed = shared();
    expect(resumed.taskInstanceId).toBe(first.taskInstanceId);
    expect(resumed.ownerControl).toBeUndefined();
    expect(resumed.routingContext.lastExplicitUserPromptText).toBe(CODING);
    expect(resumed.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    // ...and the unfinished task is gated again (the resume re-arms, it does not complete).
    const { evaluateCompletion } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const regated = evaluateCompletion({ state: resumed, payload: { session_id: 'Q1' }, ledger: {}, cwd: root });
    expect(regated.gateRelease).toBeUndefined();
    expect(regated.complete).not.toBe(true);
    expect(regated.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
    // An explicit resume of the same work re-enables execution (and a bounded deny never created a retry loop).
    const b = await bridge();
    const started = await b.runToolCall(mkPi(), { toolName: 'read', input: { path: 'src/auth/login.js' }, toolCallId: 't-resume' }, { projectRoot: root, context: ctx('Q1') });
    expect(started.block).toBe(false);
    // Different work (a target the stopped task never owned) is a new task, never a borrowed identity.
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    route({ session_id: 'Q1', prompt: 'Tiếp tục: sửa lỗi trong src/other/billing.js' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
  });

  it('a resume is not undone by the route cache: a tool event reusing a route cached during the STOP must not restore the marker', async () => {
    fs.cpSync(path.dirname(CATALOG), path.join(root, '.claude/ukit/index'), { recursive: true });
    fs.cpSync(path.resolve('template_project/.claude/skills'), path.join(root, '.claude/skills'), { recursive: true });
    const write = { session_id: 'Q1', ukit_harness: 'omp', tool_name: 'Write', tool_input: { path: 'src/auth/login.js', file_path: 'src/auth/login.js', content: 'x' } };
    route({ session_id: 'Q1', prompt: CODING });
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    route(write);
    expect(shared().ownerControl?.kind).toBe('stop');
    await input('Q1', RESUME);
    await deliver('Q1', RESUME);
    expect(shared().ownerControl).toBeUndefined();
    route(write);
    expect(shared().ownerControl).toBeUndefined();
  });

  it('a quoted or host-system "resume" never resumes: only a genuine owner prompt does', () => {
    route({ session_id: 'Q1', prompt: CODING });
    const first = shared();
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    route({ session_id: 'Q1', prompt: 'Tiếp tục: sửa lại lỗi trong src/auth/login.js', ukit_harness: 'omp', ukit_prompt_origin: 'system' });
    expect(shared().ownerControl?.kind).toBe('stop');
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('a STOP does not expire: aged marker and reloaded bridge state still hold', async () => {
    route({ session_id: 'Q1', prompt: CODING });
    route({ session_id: 'Q1', prompt: OWNER_STOP });
    for (const file of [path.join(root, '.claude/ukit/skill-router-state.json'), path.join(root, '.ukit/storage/cache/route-state/Q1.json')]) {
      const state = JSON.parse(fs.readFileSync(file, 'utf8'));
      state.ownerControl.ts = Date.now() - 400 * 24 * 3600 * 1000;
      fs.writeFileSync(file, JSON.stringify(state));
    }
    const { runSessionStop } = await bridge();
    // reload: a fresh bridge call reads only disk state (no in-memory input book needed for the stop lane)
    expect(await runSessionStop(mkPi(), { type: 'session_stop', session_id: 'Q1' }, { projectRoot: root, context: ctx('Q1') })).toBeUndefined();
    route({ session_id: 'Q1', prompt: GATE_TEXT('task-x') });
    route({ session_id: 'Q1', hook_event_name: 'SessionStart', source: 'compact' });
    expect(shared().ownerControl?.kind).toBe('stop');
  });

  it('two sessions sharing a repo: S2 input order and STOP do not leak into S1', async () => {
    route({ session_id: 'Q1', prompt: CODING });
    route({ session_id: 'Q2', prompt: CODING });
    const q2 = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state/Q2.json'), 'utf8'));
    await input('Q1', QUEUED);
    await input('Q2', OWNER_STOP);
    route({ session_id: 'Q2', prompt: OWNER_STOP });
    await deliver('Q1', QUEUED);
    const s1 = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state/Q1.json'), 'utf8'));
    const s2 = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state/Q2.json'), 'utf8'));
    expect(s1.ownerControl).toBeUndefined();
    expect(s2.ownerControl?.kind).toBe('stop');
    expect(s2.taskInstanceId).toBe(q2.taskInstanceId);
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// PreToolUse block-breaker → Stop reconciliation (task-scoped ownership).
//
// Field contract: a repeated preexecution denial with no allowed recovery must end the
// run TRUTHFULLY — BLOCKED_AND_STOP, never a fabricated COMPLETE, and never a Stop block
// that re-asks the exact denied action. Independent ready work still continues. The
// breaker state is scoped to the CURRENT per-session route task (no global fallback:
// another session's route record can never be adopted), so a changed owner task or an
// expired window is never wedged by a stale breaker. No blanket release: only the
// matching exhausted denied obligation may release a conflicting Stop block, and only
// when its PRIMARY reason (not losing-lane provenance) is that obligation.

const ROOT = path.resolve(import.meta.dirname, '../..');
const BREAKER = path.join(ROOT, 'template_project/.claude/ukit/runtime/block-breaker.mjs');
const COORDINATOR = path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs');
const RUNTIME_DIR = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const LEDGER = path.join(ROOT, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');

const PROMPT = 'fix the login bug';
const promptKey = (text) => `prompt-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 20)}`;

let dir;
beforeEach(() => {
  delete process.env.UKIT_BLOCK_BREAKER; // vitest.config disables the breaker globally; suites opt in
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pretool-stop-reconc-')));
  fs.mkdirSync(path.join(dir, '.claude/hooks'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.ukit/storage/cache/route-state'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({ blockBreaker: { threshold: 2 } }));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.UKIT_BLOCK_BREAKER;
});

function writeRouteState(sessionId, taskInstanceId, extra = {}) {
  fs.writeFileSync(
    path.join(dir, '.ukit/storage/cache/route-state', `${sessionId}.json`),
    `${JSON.stringify({ session_id: sessionId, taskInstanceId, ...extra })}\n`,
  );
}

function breakerState() {
  return JSON.parse(fs.readFileSync(path.join(dir, '.ukit/storage/cache/block-breaker.json'), 'utf8'));
}

// --- 1. breaker state: task-scoped ownership, exhaustion, staleness ----------

describe('block-breaker records task-scoped exhausted denials', () => {
  it('exhausted denial is active for the CURRENT route task with cause + count', async () => {
    const { adviseOnBlock, readActiveExhaustedBreaker } = await import(BREAKER);
    writeRouteState('s1', 'task-cur');
    const args = { projectRoot: dir, payload: { session_id: 's1' }, reason: 'BLOCKED (guard): path /x/a.md is not editable here.' };
    expect(adviseOnBlock({ ...args, reason: 'BLOCKED (guard): path /x/1.md is not editable here.' })).toBe('');
    expect(adviseOnBlock(args)).toContain('UKIT CIRCUIT BREAKER');
    const entry = Object.values(breakerState().sessions.s1)[0];
    expect(entry.taskKey).toBe('task-cur');
    expect(entry.exhaustedAt).toBeGreaterThan(0);
    const active = readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's1' }, now: Date.now() });
    expect(active).toMatchObject({ tool: 'unknown', count: 2 });
    expect(active.reason).toContain('not editable');
    expect(active.taskKey).toBe('task-cur');
    expect(active.exhaustedAt).toBeGreaterThan(0);
  });

  it('changed owner task: the old denial never blocks the new task (stale rejection)', async () => {
    const { adviseOnBlock, readActiveExhaustedBreaker } = await import(BREAKER);
    writeRouteState('s1', 'task-old');
    for (let i = 0; i < 2; i += 1) adviseOnBlock({ projectRoot: dir, payload: { session_id: 's1' }, reason: 'BLOCKED: denied' });
    writeRouteState('s1', 'task-next'); // owner task changed
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's1' }, now: Date.now() })).toBeNull();
  });

  it('no global fallback leakage: a foreign-owned route record is never adopted', async () => {
    const { adviseOnBlock, readActiveExhaustedBreaker } = await import(BREAKER);
    // A record owned by ANOTHER session sitting at THIS session's sidecar path must be
    // rejected by the owner check (same contract as execution-ledger.readSessionRouteState).
    fs.writeFileSync(
      path.join(dir, '.ukit/storage/cache/route-state', 's1.json'),
      `${JSON.stringify({ session_id: 'someone-else', taskInstanceId: 'task-foreign' })}\n`,
    );
    for (let i = 0; i < 2; i += 1) adviseOnBlock({ projectRoot: dir, payload: { session_id: 's1' }, reason: 'BLOCKED: denied' });
    // Falls back to the SESSION-scoped key (never a global/shared key), so this session's
    // own exhaustion still reads as active under session:<sid>.
    expect(Object.values(breakerState().sessions.s1)[0].taskKey).toBe('session:s1');
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's1' }, now: Date.now() }).taskKey).toBe('session:s1');
    // And another session's exhausted entry never leaks into this session's read.
    for (let i = 0; i < 2; i += 1) adviseOnBlock({ projectRoot: dir, payload: { session_id: 's2' }, reason: 'BLOCKED: denied' });
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's2' }, now: Date.now() }).taskKey).toBe('session:s2');
  });

  it('window expiry reads as conditions moved on; no-session / off / missing workspace read null', async () => {
    const { adviseOnBlock, readActiveExhaustedBreaker } = await import(BREAKER);
    writeRouteState('s1', 'task-cur');
    const t0 = 1_000_000;
    const args = { projectRoot: dir, payload: { session_id: 's1' }, reason: 'BLOCKED: denied' };
    adviseOnBlock({ ...args, now: t0 });
    adviseOnBlock({ ...args, now: t0 + 1000 });
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's1' }, now: t0 + 2000 })).not.toBeNull();
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's1' }, now: t0 + 31 * 60_000 })).toBeNull();
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: {}, now: t0 + 2000 })).toBeNull();
    process.env.UKIT_BLOCK_BREAKER = '0';
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's1' }, now: t0 + 2000 })).toBeNull();
    delete process.env.UKIT_BLOCK_BREAKER;
    expect(readActiveExhaustedBreaker({ projectRoot: path.join(dir, 'nowhere'), payload: { session_id: 's1' }, now: t0 + 2000 })).toBeNull();
  });

  it('denialMatchesStopReason: the denied obligation matches only its own cause (conservative)', async () => {
    const { denialMatchesStopReason } = await import(BREAKER);
    const entry = { reason: 'BLOCKED (handoff-model-guard): docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.' };
    expect(denialMatchesStopReason(entry, 'continue TASK-9; docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.')).toBe(true);
    expect(denialMatchesStopReason(entry, 'Independent TASK-002 is ready; continue it.')).toBe(false);
    expect(denialMatchesStopReason(entry, '')).toBe(false);
    expect(denialMatchesStopReason(null, 'anything')).toBe(false);
  });
});

// --- 2. stop-coordinator reconciliation (pure matrix) -------------------------

describe('reconcilePretoolDenial (pure merge matrix)', () => {
  it('conflict: a Stop block demanding the SAME denied obligation is released truthfully (no fake write/retry)', async () => {
    const { reconcilePretoolDenial } = await import(COORDINATOR);
    const merged = {
      decision: 'block',
      reason: 'UKit completion gate: continue the task — docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.',
      policyOwner: 'completion-gate',
      policies: ['completion-gate'],
    };
    const denial = { tool: 'Write', reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.', count: 3 };
    const out = reconcilePretoolDenial(merged, denial);
    expect(out.decision).toBeNull();
    expect(out.pretoolBlocked).toBe(true);
    expect(out.policyOwner).toBe('pretool-block-breaker');
    expect(out.systemMessage).toContain('BLOCKED/ESCALATED');
    expect(out.systemMessage).toContain('not editable');
    expect(out.systemMessage).toContain('released as unenforceable'); // the demand is quoted as released, not re-asked
  });

  it('independent work continues: a block whose primary reason is OTHER work stays a block', async () => {
    const { reconcilePretoolDenial } = await import(COORDINATOR);
    const merged = {
      decision: 'block',
      reason: 'Independent TASK-002 is ready; continue it.',
      policyOwner: 'handoff-cursor',
      policies: ['handoff-cursor'],
    };
    const denial = { tool: 'Write', reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.', count: 3 };
    const out = reconcilePretoolDenial(merged, denial);
    expect(out.decision).toBe('block');
    expect(out.reason).toBe(merged.reason);
    expect(out.pretoolBlocked).toBeUndefined();
    expect(out.policyOwner).toBe('handoff-cursor');
  });

  it('conservative: provenance of a losing lane never triggers a release; unmatchable cause keeps the block', async () => {
    const { reconcilePretoolDenial } = await import(COORDINATOR);
    const merged = {
      decision: 'block',
      reason: 'Independent TASK-002 is ready; continue it.\n[ukit-stop-coordinator] task-watchdog also requested a block: TASK-9 docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.',
      policyOwner: 'handoff-cursor',
      policies: ['handoff-cursor', 'task-watchdog'],
    };
    const denial = { tool: 'Write', reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.', count: 3 };
    const out = reconcilePretoolDenial(merged, denial);
    expect(out.decision).toBe('block');
    expect(out.pretoolBlocked).toBeUndefined();
    expect(out.reason).toBe(merged.reason);
  });

  it('RED: a fail-closed/infrastructure block is NEVER released even when its reason is the same denied cause', async () => {
    const { reconcilePretoolDenial } = await import(COORDINATOR);
    const merged = {
      decision: 'block',
      reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.',
      policyOwner: 'fail-closed',
      policies: ['completion-gate'],
    };
    const denial = { tool: 'Write', reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.', count: 3 };
    const out = reconcilePretoolDenial(merged, denial);
    expect(out.decision).toBe('block');
    expect(out.policyOwner).toBe('fail-closed');
    expect(out.pretoolBlocked).toBeUndefined();
    expect(out.reason).toBe(merged.reason);
  });

  it('RED: independent work sharing the SAME path is not released (another obligation is in the merge)', async () => {
    const { reconcilePretoolDenial } = await import(COORDINATOR);
    const merged = {
      decision: 'block',
      reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.\n[ukit-stop-coordinator] handoff-cursor also requested a block: resume TASK-9 at docs/AI_HANDOFF/tasks/TASK-9.md and write the report.',
      policyOwner: 'completion-gate',
      policies: ['completion-gate', 'handoff-cursor'],
    };
    const denial = { tool: 'Write', reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.', count: 3 };
    const out = reconcilePretoolDenial(merged, denial);
    expect(out.decision).toBe('block');
    expect(out.pretoolBlocked).toBeUndefined();
    expect(out.reason).toBe(merged.reason); // losing provenance is preserved, not discarded
  });

  it('RED: a path-only overlap with a DIFFERENT demand is not an exact full-cause match and stays a block', async () => {
    const { reconcilePretoolDenial } = await import(COORDINATOR);
    const merged = {
      decision: 'block',
      reason: 'UKit completion gate: docs/AI_HANDOFF/tasks/TASK-9.md still needs its write-evidence section filled in.',
      policyOwner: 'completion-gate',
      policies: ['completion-gate'],
    };
    const denial = { tool: 'Write', reason: 'docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.', count: 3 };
    const out = reconcilePretoolDenial(merged, denial);
    expect(out.decision).toBe('block');
    expect(out.pretoolBlocked).toBeUndefined();
    expect(out.reason).toBe(merged.reason);
  });

  it('truthful blocked stop: no block decision + active exhausted denial → pretoolBlocked, never COMPLETE', async () => {
    const { reconcilePretoolDenial } = await import(COORDINATOR);
    const merged = { decision: null, reason: undefined, policyOwner: 'none', policies: [] };
    const denial = { tool: 'Bash', reason: 'permission denied for deploy command', count: 4 };
    const out = reconcilePretoolDenial(merged, denial);
    expect(out.decision).toBeNull();
    expect(out.pretoolBlocked).toBe(true);
    expect(out.systemMessage).toContain('BLOCKED/ESCALATED');
    expect(out.systemMessage).toContain('permission denied');
  });
});

// --- 3. end-to-end: REAL ledger CLI evaluator → coordinator terminalOutcome ---

describe('blocked outcome survives the real CLI evaluator transport into the stop coordinator', () => {
  let sandbox;
  const SID = 'sess-e2e';

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'pretool-stop-e2e-'));
    fs.mkdirSync(path.join(sandbox, '.ukit/storage/cache/route-state'), { recursive: true });
    // Ship the runtime together with its manifest-declared index dependencies.
    fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(sandbox, '.claude/ukit'), { recursive: true });
  });

  afterEach(() => fs.rmSync(sandbox, { recursive: true, force: true }));

  function seedBlockedCurrentTask() {
    fs.writeFileSync(
      path.join(sandbox, '.ukit/storage/cache/route-state', `${SID}.json`),
      `${JSON.stringify({
        session_id: SID,
        taskInstanceId: 'task-e2e',
        requestKey: 'req-1',
        routingContext: { lastExplicitUserPromptText: PROMPT },
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      })}\n`,
    );
    const ledgerDir = path.join(sandbox, '.ukit/storage/cache/exec-ledger');
    fs.mkdirSync(ledgerDir, { recursive: true });
    fs.writeFileSync(
      path.join(ledgerDir, `${SID}.json`),
      `${JSON.stringify({
        taskInstanceId: 'task-e2e',
        requestKey: 'req-1',
        promptKey: promptKey(PROMPT),
        blocker: { kind: 'pretool-denial', visible: true, detail: 'the requested action was refused before execution and no recovery is allowed.' },
      })}\n`,
    );
  }

  it('the real --evaluate-stop child emits outcome:"blocked" + complete:false on the wire', () => {
    seedBlockedCurrentTask();
    const result = spawnSync(process.execPath, [path.join(sandbox, '.claude/ukit/runtime/execution-ledger.mjs'), '--evaluate-stop'], {
      cwd: sandbox,
      env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, UKIT_BLOCK_BREAKER: '1' },
      input: JSON.stringify({ hook_event_name: 'Stop', session_id: SID, cwd: sandbox }),
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect(result.status).toBe(0);
    const emitted = JSON.parse(result.stdout.trim().split('\n').find(Boolean));
    expect(emitted).toMatchObject({ outcome: 'blocked', complete: false });
    expect(emitted.systemMessage).toContain('stopped automatic recovery');
  });

  it('the coordinator turns that CLI verdict into terminalOutcome BLOCKED_AND_STOP (never COMPLETE)', async () => {
    seedBlockedCurrentTask();
    const { runStopCoordinator } = await import(COORDINATOR);
    const payload = { hook_event_name: 'Stop', session_id: SID, cwd: sandbox };
    const { skip, merged } = await runStopCoordinator({
      projectRoot: sandbox,
      payload,
      rawInput: JSON.stringify(payload),
      now: Date.now(),
    });
    expect(skip).toBeNull();
    expect(merged.decision).toBeNull();
    expect(merged.blockedOutcome).toBe(true);
    expect(merged.terminalOutcome).toBe('BLOCKED_AND_STOP');
  });
});

// --- 4. omp supported bridge: aggregate-mode wiring feeds the directive ------

describe('omp supported bridge: repeated PreToolUse denial carries the stop directive', () => {
  let bridgeDir;
  let gate;
  beforeEach(() => {
    bridgeDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pretool-omp-bridge-')));
    fs.mkdirSync(path.join(bridgeDir, '.claude/hooks'), { recursive: true });
    fs.mkdirSync(path.join(bridgeDir, '.ukit/storage'), { recursive: true });
    fs.mkdirSync(path.join(bridgeDir, '.claude/ukit/runtime'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(bridgeDir, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(bridgeDir, '.ukit/storage/config.json'), JSON.stringify({ blockBreaker: { threshold: 2 } }));
    gate = path.join(bridgeDir, '.claude/hooks/handoff-model-guard.sh');
    fs.writeFileSync(gate, '#!/usr/bin/env bash\ncat >/dev/null\necho "BLOCKED (guard): path \'$REASON_PATH\' is not editable here." >&2\nexit 2\n', { mode: 0o755 });
  });
  afterEach(() => fs.rmSync(bridgeDir, { recursive: true, force: true }));

  async function fire(reasonPath) {
    const { runScriptChain } = bridgeModule;
    const pi = {
      exec: async (command, args, options) => {
        const r = spawnSync(command, args, {
          cwd: options?.cwd || bridgeDir,
          timeout: options?.timeout || 30_000,
          encoding: 'utf8',
          env: { ...process.env, UKIT_BLOCK_BREAKER: '1', REASON_PATH: reasonPath },
        });
        return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '', killed: Boolean(r.signal) };
      },
      logger: { warn: () => {} },
      sendMessage: () => {},
      on: () => {},
    };
    return runScriptChain(pi, ['handoff-model-guard.sh'], {
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      tool_input: { file_path: '/x' },
      session_id: 'omp-s1',
      cwd: bridgeDir,
    }, { projectRoot: bridgeDir, failClosedOnTransportError: false });
  }

  let bridgeModule;
  it('2nd identical block through the bridge chain carries UKIT CIRCUIT BREAKER; state lands in the project root', async () => {
    bridgeModule = await import(path.join(ROOT, 'template_project/.omp/hooks/pre/ukit-bridge.js'));
    const first = await fire('/a/1.md');
    expect(first.block).toBe(true);
    expect(first.reason).not.toContain('CIRCUIT BREAKER');
    const second = await fire('/b/2.md');
    expect(second.block).toBe(true);
    expect(second.reason).toContain('UKIT CIRCUIT BREAKER');
    expect(second.reason).toContain('not editable'); // the original denial reason is preserved
    const state = JSON.parse(fs.readFileSync(path.join(bridgeDir, '.ukit/storage/cache/block-breaker.json'), 'utf8'));
    const entry = Object.values(state.sessions['omp-s1'])[0];
    expect(entry.exhaustedAt).toBeGreaterThan(0);
    expect(entry.taskKey).toBe('session:omp-s1'); // no route sidecar → session-scoped ownership, never global
  });
});

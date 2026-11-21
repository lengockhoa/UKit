import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

// C100 P1 — zero endless loops. Drives runStopCoordinator in-process with an advancing clock
// (so the 2 s same-session dedupe never masks a repeat) against a sandbox runtime.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const BLOCKING_LEDGER = `process.stdout.write(JSON.stringify({decision:'block',reason:'UKit completion gate: missing write-evidence.'})+'\\n');`;
const CRASH_LEDGER = 'process.exit(3);';

let sandbox;
let coordinator;
let clock;
let n;

const userTurn = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const fullstackTag = userTurn('<command-name>/ukit:handoff-fullstack</command-name>\n<command-args></command-args>');

function transcript(entries) {
  const file = path.join(sandbox, `t-${n += 1}.jsonl`);
  fs.writeFileSync(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`, 'utf8');
  return file;
}

async function setup({ ledger = '', run = null, routing = null, config = null } = {}) {
  const dir = path.join(sandbox, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-intent.mjs', 'loop-state.mjs', 'handoff-provenance.mjs']) {
    if (fs.existsSync(path.join(RUNTIME, f))) fs.copyFileSync(path.join(RUNTIME, f), path.join(dir, f));
  }
  fs.writeFileSync(path.join(dir, 'execution-ledger.mjs'), ledger, 'utf8');
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(sandbox, '.ukit', 'storage', 'config.json'), JSON.stringify(config || {}));
  if (run !== null) {
    const runId = `handoff-${'d'.repeat(64)}`;
    const { bindHandoffRun } = await import(pathToFileURL(path.join(RUNTIME, 'handoff-provenance.mjs')).href);
    await bindHandoffRun({ projectRoot: sandbox, runId, sessionId: 'sess-1', taskInstanceId: 'task-owned', routeGeneration: 'task-owned' });
    const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
    fs.mkdirSync(routeDir, { recursive: true });
    fs.writeFileSync(path.join(routeDir, 'sess-1.json'), JSON.stringify({ sessionId: 'sess-1', taskInstanceId: 'task-owned', routeGeneration: 'task-owned', handoffRunId: runId }));
    fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), run, 'utf8');
  }
  if (routing) {
    fs.writeFileSync(path.join(sandbox, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({ routingContext: routing }));
  }
  coordinator = await import(`${pathToFileURL(path.join(dir, 'stop-coordinator.mjs')).href}?s=${n}-${Math.random()}`);
}

async function stop(extra = {}, sessionId = 'sess-1') {
  clock += 10_000;
  const payload = { hook_event_name: 'Stop', session_id: sessionId, ...extra };
  const { merged } = await coordinator.runStopCoordinator({ projectRoot: sandbox, payload, rawInput: JSON.stringify(payload), now: clock });
  return merged;
}

const RUN_LIVE = `RunId: handoff-${'d'.repeat(64)}\nCommand: handoff-fullstack\nGoal: g\nPhase: I3\nCursor: c1\nNext: do step 2\n`;
const RUN_PAUSED = `RunId: handoff-${'d'.repeat(64)}\nCommand: handoff-fullstack\nGoal: g\nPhase: I3\nCursor: spawn PAUSED by user\nNext: do NOT spawn 011 until user lifts pause\n`;

async function until(maxStops, extra = {}, sid = 'sess-1') {
  const out = [];
  for (let i = 0; i < maxStops; i += 1) {
    out.push(await stop(extra, sid));
    if (!out.at(-1).decision) break;
  }
  return out;
}
const loopState = () => JSON.parse(fs.readFileSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'loop-state.json'), 'utf8'));
const metrics = () => JSON.parse(fs.readFileSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'loop-metrics.json'), 'utf8'));

beforeEach(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-loop-')));
  n = 0;
  clock = 1_800_000_000_000;
});
afterEach(() => fs.rmSync(sandbox, { recursive: true, force: true }));

describe('same-cause BLOCK repeats are bounded', () => {
  it('1 completion-gate block with no progress releases after the finite limit', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    const stops = await until(12);
    expect(stops.at(-1).decision).toBeFalsy();
    expect(stops.length).toBeLessThanOrEqual(5);
    expect(stops.at(-1).policyOwner).toBe('loop-breaker');
    expect(stops.at(-1).systemMessage).toMatch(/BLOCKED\/ESCALATED/);
    expect(stops.at(-1).systemMessage).toMatch(/NOT approval/);
  });

  it('2 stop_hook_active=true with no progress releases on the first repeat', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    expect((await stop()).decision).toBe('block');
    const again = await stop({ stop_hook_active: true });
    expect(again.decision).toBeFalsy();
    expect(again.loopBreak).toBe(true);
  });

  it('3 READ_ONLY trusted mode releases on the first no-progress repeat', async () => {
    await setup({ ledger: BLOCKING_LEDGER, routing: { mutationOrder: false } });
    expect((await stop()).decision).toBe('block');
    expect((await stop()).decision).toBeFalsy();
    expect(loopState()).toBeTruthy();
  });

  it('4 REPORT_ONLY (planOnly) valid report ends', async () => {
    await setup({ ledger: BLOCKING_LEDGER, routing: { planOnly: true } });
    const stops = await until(5);
    expect(stops.at(-1).decision).toBeFalsy();
    expect(stops.length).toBeLessThanOrEqual(2);
  });

  it('5 IMPLEMENTATION with missing evidence is still blocked first (not auto-complete)', async () => {
    await setup({ ledger: BLOCKING_LEDGER, routing: { mutationOrder: true } });
    const first = await stop();
    expect(first.decision).toBe('block');
    expect(first.reason).toMatch(/write-evidence/);
    const second = await stop();
    expect(second.decision).toBe('block'); // still bounded by the finite limit, not the first repeat
  });

  it('6 unknown task mode keeps the safe policy (blocks, then bounded)', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    expect((await stop()).decision).toBe('block');
    expect((await stop()).decision).toBe('block');
  });
});

describe('PAUSED handoff is honored', () => {
  it('7 Stop on a PAUSED run is allowed, RUN.md untouched', async () => {
    await setup({ run: RUN_PAUSED });
    const t = transcript([fullstackTag]);
    const r = await stop({ transcript_path: t });
    expect(r.decision).toBeFalsy();
    expect(r.systemMessage).toMatch(/PAUSED/);
    expect(fs.readFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8')).toBe(RUN_PAUSED);
  });

  it('8 SessionStart does not inject a resume for a PAUSED run (compact and startup)', async () => {
    await setup({ run: RUN_PAUSED });
    fs.copyFileSync(path.join(HOOKS, 'handoff-resume.sh'), path.join(sandbox, 'handoff-resume.sh'));
    for (const source of ['compact', 'resume', 'startup']) {
      const r = spawnSync('bash', [path.join(sandbox, 'handoff-resume.sh')], {
        cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
        input: JSON.stringify({ source, session_id: 'sess-1' }), encoding: 'utf8', timeout: 20_000,
      });
      expect(r.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
      if (source !== 'startup') expect(r.stdout).toMatch(/PAUSED/);
    }
    expect(fs.readFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8')).toBe(RUN_PAUSED);
  });

  it('9 live (non-paused) run still blocks and resumes (control)', async () => {
    await setup({ run: RUN_LIVE });
    const t = transcript([fullstackTag]);
    expect((await stop({ transcript_path: t })).decision).toBe('block');
  });
});

describe('interruption, hooks, safety, progress', () => {
  it('10 user interruption still allows stop', async () => {
    await setup({ ledger: BLOCKING_LEDGER, run: RUN_LIVE });
    const t = transcript([fullstackTag, userTurn('cancel')]);
    expect((await stop({ transcript_path: t })).policyOwner).toBe('user-interruption');
  });

  it('11 hook-internal exception: fail-closed owner is not swallowed by the loop detector', async () => {
    await setup({ ledger: CRASH_LEDGER });
    const r = await stop();
    expect(r.decision).toBe('block');
    expect(r.policyOwner).toBe('fail-closed');
  });

  it('12 real progress (worktree/cursor change) resets the budget', async () => {
    await setup({ ledger: BLOCKING_LEDGER, run: RUN_LIVE });
    const t = transcript([fullstackTag]);
    // handoff + completion both block; move the cursor each time → never released early.
    for (let i = 0; i < 6; i += 1) {
      fs.writeFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), RUN_LIVE.replace('c1', `c${i + 2}`));
      expect((await stop({ transcript_path: t })).decision).toBe('block');
    }
  });

  it('13 restart keeps loop state (state is on disk, not in memory)', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await stop();
    await stop();
    const dir = path.join(sandbox, '.claude', 'ukit', 'runtime');
    coordinator = await import(`${pathToFileURL(path.join(dir, 'stop-coordinator.mjs')).href}?restart=${Math.random()}`);
    const stops = await until(6);
    expect(stops.length).toBeLessThanOrEqual(3); // budget carried across the "restart"
    expect(stops.at(-1).decision).toBeFalsy();
  });

  it('14 per-record shape and bounded size; no raw prompt/response stored', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await stop();
    await stop();
    const rec = Object.values(Object.values(loopState().sessions)[0])[0];
    for (const k of ['sessionId', 'hookEvent', 'reasonCode', 'progressFingerprint', 'attemptCount', 'firstBlockedAt', 'lastBlockedAt', 'progressChanged', 'taskExecutionMode']) {
      expect(rec).toHaveProperty(k);
    }
    for (let i = 0; i < 60; i += 1) await stop({}, `many-${i}`);
    expect(Object.keys(loopState().sessions).length).toBeLessThanOrEqual(20);
    expect(JSON.stringify(loopState())).not.toMatch(/missing write-evidence/);
  }, 30_000); // 62 sequential hook spawns: ~3s alone, past the 5s default under full-suite load

  it('15 metrics are recorded without estimated waste fields', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await until(8);
    const m = metrics();
    expect(m.stop_block_count).toBeGreaterThanOrEqual(2);
    expect(m.repeated_block_count).toBeGreaterThanOrEqual(1);
    expect(m.retry_without_progress).toBeGreaterThanOrEqual(1);
    expect(m.loop_break_count).toBe(1);
    expect(m).toHaveProperty('time_to_safe_stop_ms_last');
    expect(m).not.toHaveProperty('wasted_tokens');
    expect(m).not.toHaveProperty('wasted_llm_calls');
  });

  it('16 terminal release is durable: later same-cause stops stay released, no new cycle', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    const stops = await until(8);
    expect(stops.at(-1).decision).toBeFalsy();
    for (let i = 0; i < 6; i += 1) {
      const next = await stop();
      expect(next.decision).toBeFalsy();
      expect(next.loopBreak).toBe(true);
      expect(next.systemMessage).toMatch(/NOT approval/);
    }
    expect(metrics().loop_break_count).toBe(1);
  });

  it('16b terminal state survives restart/compact and a 30+ minute gap (no time re-arm)', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await until(8);
    clock += 3 * 60 * 60_000;
    const dir = path.join(sandbox, '.claude', 'ukit', 'runtime');
    coordinator = await import(`${pathToFileURL(path.join(dir, 'stop-coordinator.mjs')).href}?restart=${Math.random()}`);
    expect((await stop()).loopBreak).toBe(true);
  });

  it('16c slow loop (one block per 40 min) is still bounded', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    let released = false;
    for (let i = 0; i < 8 && !released; i += 1) {
      clock += 40 * 60_000;
      released = !(await stop()).decision;
    }
    expect(released).toBe(true);
    clock += 40 * 60_000;
    expect((await stop()).loopBreak).toBe(true);
  });

  it('18 unrelated edits, telemetry/log writes and hook self-state are not progress', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await until(8);
    for (let i = 0; i < 4; i += 1) {
      fs.writeFileSync(path.join(sandbox, `unrelated-${i}.txt`), `x${i}`);
      fs.mkdirSync(path.join(sandbox, 'logs'), { recursive: true });
      fs.appendFileSync(path.join(sandbox, 'logs', 'telemetry.log'), `line ${i}\n`);
      fs.writeFileSync(path.join(sandbox, '.ukit', 'storage', 'self.json'), String(i));
      expect((await stop()).loopBreak).toBe(true);
    }
  });

  it('19 same blocker with different reason text is the same cause', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await until(8);
    const dir = path.join(sandbox, '.claude', 'ukit', 'runtime');
    fs.writeFileSync(path.join(dir, 'execution-ledger.mjs'), BLOCKING_LEDGER.replace('missing write-evidence.', 'missing write-evidence for "foo.js" (attempt 9) at /tmp/x.js'));
    expect((await stop()).loopBreak).toBe(true);
  });

  it('20 new banked task evidence re-arms; cursor change re-arms; then bounded again', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await until(8);
    const lf = path.join(sandbox, '.ukit', 'storage', 'cache', 'exec-ledger', 'sess-1.json');
    fs.mkdirSync(path.dirname(lf), { recursive: true });
    fs.writeFileSync(lf, JSON.stringify({ updatedAt: 1, receipts: [1], bankedWrites: {}, bankedVerifications: {} }));
    expect((await stop()).loopBreak).toBe(true); // non-banked ledger churn is not progress
    fs.writeFileSync(lf, JSON.stringify({ bankedWrites: { a1: true }, bankedVerifications: {} }));
    expect((await stop()).decision).toBe('block');
    const again = await until(8);
    expect(again.at(-1).loopBreak).toBe(true);
  });

  it('21 a new user prompt (trusted contract change) re-arms', async () => {
    await setup({ ledger: BLOCKING_LEDGER, routing: { mutationOrder: true, lastExplicitUserPromptText: 'task A' } });
    await until(8);
    expect((await stop()).loopBreak).toBe(true);
    fs.writeFileSync(path.join(sandbox, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({ routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'task B' } }));
    expect((await stop()).decision).toBe('block');
  });

  it('22 two hooks blocking each other (handoff + completion) are bounded together', async () => {
    await setup({ ledger: BLOCKING_LEDGER, run: RUN_LIVE });
    const t = transcript([fullstackTag]);
    let released = false;
    for (let i = 0; i < 10 && !released; i += 1) released = !(await stop({ transcript_path: t })).decision;
    expect(released).toBe(true);
    expect((await stop({ transcript_path: t })).loopBreak).toBe(true);
  });

  it('23 hook timeout / internal exception keep the fail-closed owner and its own cap', async () => {
    await setup({ ledger: 'await new Promise(() => {});' });
    const r = await stop();
    expect(['fail-closed', 'loop-breaker']).toContain(r.policyOwner);
    if (r.decision) expect(r.policyOwner).toBe('fail-closed');
  });

  it('24 repeated security denial is never converted into approval', async () => {
    await setup({ ledger: `process.stdout.write(JSON.stringify({decision:'block',reason:'security gate denied: destructive command'})+'\\n');` });
    const stops = await until(8);
    const last = stops.at(-1);
    expect(last.decision).toBeFalsy();
    expect(last.systemMessage).toMatch(/NOT approval/);
    expect(last.systemMessage).toMatch(/no safety\/permission denial is lifted/);
  });

  it('25 stop_hook_active reentrancy then consecutive stops stay terminal', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    await stop();
    expect((await stop({ stop_hook_active: true })).loopBreak).toBe(true);
    expect((await stop({ stop_hook_active: true })).loopBreak).toBe(true);
    expect((await stop()).loopBreak).toBe(true);
  });

  it('26 session ids with path-hostile characters keep state inside the cache dir', async () => {
    await setup({ ledger: BLOCKING_LEDGER });
    const sid = '..\\..\\evil/../C:\\x';
    await until(8, {}, sid);
    expect((await stop({}, sid)).loopBreak).toBe(true);
    const cache = path.join(sandbox, '.ukit', 'storage', 'cache');
    expect(fs.readdirSync(cache).filter((f) => f.startsWith('loop-')).sort()).toEqual(['loop-metrics.json', 'loop-state.json']);
  });

  it('16f terminal outcome contract: CONTINUE -> BLOCKED_AND_STOP; PAUSED -> WAIT_FOR_APPROVAL; clean -> COMPLETE_AND_STOP', async () => {
    await setup({ ledger: BLOCKING_LEDGER, routing: { mutationOrder: true } });
    const first = await stop();
    expect(first.terminalOutcome).toBe('CONTINUE_REQUIRED');
    const stops = await until(8);
    expect(stops.at(-1).terminalOutcome).toBe('BLOCKED_AND_STOP');
    expect(stops.at(-1).decision).toBeFalsy(); // released, but not approval
    expect(stops.at(-1).systemMessage).toMatch(/NOT approval/);
    await setup({ run: RUN_PAUSED });
    expect((await stop()).terminalOutcome).toBe('WAIT_FOR_APPROVAL');
    fs.unlinkSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'));
    await setup({ ledger: '' });
    expect((await stop()).terminalOutcome).toBe('COMPLETE_AND_STOP');
  });

  it('16g rapid duplicate Stop (<2 s) retains the block without loop state churn', async () => {
    await setup({ ledger: BLOCKING_LEDGER, routing: { mutationOrder: true } });
    const payload = { hook_event_name: 'Stop', session_id: 'sess-dup' };
    const call = (now, extra = {}) => coordinator.runStopCoordinator({ projectRoot: sandbox, payload: { ...payload, ...extra }, rawInput: '{}', now });
    const t0 = (clock += 10_000);
    const first = await call(t0);
    expect(first.merged.decision).toBe('block');
    const dup = await call(t0 + 500);
    expect(dup.merged).toEqual(first.merged); // silence would falsely authorize host Stop
    expect(dup.skip).toBeNull();
    const dupActive = await call(t0 + 900, { stop_hook_active: true });
    expect(dupActive.merged).toEqual(first.merged);
    expect(loopState().sessions['sess-dup']['Stop|completion-gate'].attemptCount).toBe(1); // dedupe does not burn the budget
    const later = await call(t0 + 5_000, { stop_hook_active: true });
    expect(later.merged.decision).toBeFalsy(); // outside the window stop_hook_active is honored
    expect(later.merged.terminalOutcome).toBe('BLOCKED_AND_STOP');
  });

  it('16d eviction cannot re-arm a released loop (session and cause caps)', async () => {
    const ls = await import(`${pathToFileURL(path.join(RUNTIME, 'loop-state.mjs')).href}?e=${Math.random()}`);
    const rec = (sessionId, cause, extra = {}) => ls.recordBlock({ projectRoot: sandbox, sessionId, reasonCode: `o:${cause}`, cause, fingerprint: 'fp', now: (clock += 1000), stopHookActive: true, ...extra });
    await rec('loopy', 'c0');
    expect((await rec('loopy', 'c0')).limitReached).toBe(true);
    for (let i = 0; i < 30; i += 1) await rec(`other-${i}`, 'x', { stopHookActive: false }); // session churn
    for (let i = 1; i < 30; i += 1) await rec('loopy', `c${i}`, { stopHookActive: false }); // cause churn
    expect(Object.keys(loopState().sessions).length).toBeLessThanOrEqual(20);
    expect(Object.keys(loopState().sessions.loopy).length).toBeLessThanOrEqual(20);
    const again = await rec('loopy', 'c0');
    expect(again.limitReached).toBe(true);
    expect(again.attemptCount).toBeGreaterThan(1); // not a fresh first block
  });

  it('16e retention: active terminal survives >20 terminal sessions; only the oldest terminal is dropped and re-bounded', async () => {
    const ls = await import(`${pathToFileURL(path.join(RUNTIME, 'loop-state.mjs')).href}?r=${Math.random()}`);
    const rec = (sessionId) => ls.recordBlock({ projectRoot: sandbox, sessionId, reasonCode: 'o:c', cause: 'c', fingerprint: 'fp', now: (clock += 1000), stopHookActive: true });
    for (let i = 0; i < 25; i += 1) { await rec(`t-${i}`); expect((await rec(`t-${i}`)).limitReached).toBe(true); }
    const ids = Object.keys(loopState().sessions);
    expect(ids.length).toBe(20);
    expect(ids).toContain('t-24');
    expect(ids).not.toContain('t-0');
    expect((await rec('t-24')).limitReached).toBe(true); // active session stays released
    expect((await rec('t-0')).limitReached).toBe(false); // evicted: fresh first block ...
    expect((await rec('t-0')).limitReached).toBe(true); // ... and bounded again immediately
  });

  it('loop-breaker feedback cannot recursively amplify previous diagnostics', async () => {
    const { applyLoopBreak } = await import(pathToFileURL(path.join(RUNTIME, 'loop-state.mjs')).href);
    let prior = 'prior escalation\n'.repeat(2000);
    for (let i = 0; i < 8; i += 1) {
      const result = await applyLoopBreak({ projectRoot: sandbox, runRoot: sandbox,
        payload: { session_id: 'feedback', stop_hook_active: true }, sessionKey: 'feedback', now: (clock += 10000),
        merged: { decision: 'block', policyOwner: 'completion-gate', reason: 'missing write-evidence', systemMessage: prior } });
      if (result.loopBreak) {
        expect(result.systemMessage.length).toBeLessThan(1200);
        expect(result.systemMessage.match(/\[ukit-loop-breaker\]/g)).toHaveLength(1);
        expect(result.systemMessage).toMatch(/NOT approval/);
      }
      prior = result.systemMessage;
    }
  });

  it('17 loop-breaker config can be disabled and no network/LLM modules are imported', async () => {
    await setup({ ledger: BLOCKING_LEDGER, config: { loopBreaker: { enabled: false } } });
    const stops = await until(5);
    expect(stops.every((s) => s.decision === 'block')).toBe(true);
    const src = fs.readFileSync(path.join(RUNTIME, 'loop-state.mjs'), 'utf8');
    expect(src).not.toMatch(/fetch\(|node:https?|node:net|anthropic|openai/i);
  });

  it('R5-5 loop-break message counts refused stops grammatically', async () => {
    const { applyLoopBreak } = await import(pathToFileURL(path.join(RUNTIME, 'loop-state.mjs')).href);
    const go = () => applyLoopBreak({ projectRoot: sandbox, runRoot: sandbox, payload: { session_id: 'g', stop_hook_active: true }, sessionKey: 'g', now: (clock += 10000),
      merged: { decision: 'block', policyOwner: 'completion-gate', reason: 'missing write-evidence' } });
    await go();
    const r = await go();
    expect(r.loopBreak).toBe(true);
    expect(r.systemMessage).toMatch(/refused this stop 1 consecutive time with/);
    expect(r.systemMessage).not.toMatch(/1 consecutive times/);
  });

  it('R5-5 a git HEAD move counts as progress (stale verdict after commit)', async () => {
    const { progressFingerprint } = await import(`${pathToFileURL(path.join(RUNTIME, 'loop-state.mjs')).href}?h=${Math.random()}`);
    fs.mkdirSync(path.join(sandbox, '.git'), { recursive: true });
    fs.writeFileSync(path.join(sandbox, '.git', 'HEAD'), 'a'.repeat(40));
    const a = await progressFingerprint(sandbox, sandbox, { session_id: 'h' });
    fs.writeFileSync(path.join(sandbox, '.git', 'HEAD'), 'b'.repeat(40));
    expect(await progressFingerprint(sandbox, sandbox, { session_id: 'h' })).not.toBe(a);
  });
});

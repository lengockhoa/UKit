import { describe, expect, it, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bindHandoffRun } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';
import { runSessionStop } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// Claude Code vs omp Stop semantics for the SAME on-disk state. The two hosts differ
// on purpose in ONE place — what an unproven owner means at an interactive turn end —
// and must agree everywhere else (owner, finished run, advisory ≠ completion).
//
//   state                         Claude (Stop coordinator)            omp (bridge)
//   ordinary session, no route    advisory, outcome blocked/incomplete  released (transcript proves no intent)
//   claimant, no authority commit advisory, outcome blocked/incomplete  hard block (continue the turn)
//   committed owner               block with the cursor Next:           continue with the cursor Next:
//   cursor Phase: done            released                              released
//
// Why: Claude creates the route in UserPromptExpansion BEFORE the turn runs, so a
// route-less Claude session is never a claimant mid-turn; omp has no turn id linking
// before_agent_start to session_stop, so a route-less session may be an interrupted
// claimant and only the host-written transcript can tell them apart. Neither host ever
// reports an unproven owner as complete.

const SRC = path.resolve('template_project');
const RID = `handoff-${'a'.repeat(64)}`;
const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

function project(phase = 'I3') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-host-sem-'));
  roots.push(d);
  fs.cpSync(path.join(SRC, '.claude'), path.join(d, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(d, 'docs/AI_HANDOFF'), { recursive: true });
  fs.mkdirSync(path.join(d, '.ukit/storage/cache/route-state'), { recursive: true });
  fs.writeFileSync(path.join(d, 'docs/AI_HANDOFF/RUN.md'), `Command: handoff-fullstack\nRunId: ${RID}\nGoal: g\nPhase: ${phase}\nNext: do wave 3\n`);
  return d;
}
const bind = (d, sessionId) => bindHandoffRun({ projectRoot: d, sessionId, taskInstanceId: 't', routeGeneration: 't', runId: RID });
const route = (d, sessionId) => fs.writeFileSync(path.join(d, '.ukit/storage/cache/route-state', `${sessionId}.json`), JSON.stringify({ sessionId, taskInstanceId: 't', routeGeneration: 't', handoffRunId: RID }));
const user = text => ({ type: 'message', message: { role: 'user', content: text } });
const transcript = (d, lines) => {
  const file = path.join(d, 't.jsonl');
  fs.writeFileSync(file, `${lines.map(l => JSON.stringify(l)).join('\n')}\n`);
  return file;
};
const claude = (d, sid) => {
  const r = spawnSync(process.execPath, [path.join(d, '.claude/ukit/runtime/stop-coordinator.mjs'), '--evaluate-stop'], {
    cwd: d, env: { ...process.env, CLAUDE_PROJECT_DIR: d }, input: JSON.stringify({ hook_event_name: 'Stop', session_id: sid }), encoding: 'utf8', timeout: 20_000,
  });
  const line = String(r.stdout || '').split('\n').find(Boolean);
  return line ? JSON.parse(line) : null;
};
const omp = (d, sid, session_file) => runSessionStop(
  { logger: { warn() {} }, sendMessage() {}, on() {} },
  { type: 'session_stop', session_id: sid, ...(session_file ? { session_file } : {}) },
  { projectRoot: d, context: { cwd: d }, state: {}, ledger: {} },
);

describe('Stop semantics: Claude Code vs omp on identical state', () => {
  it('ordinary session without a route beside another session\'s live run', async () => {
    const d = project();
    await bind(d, 'foreign');
    const file = transcript(d, [{ type: 'session', id: 's1' }, user('fix a typo')]);
    // omp: the whole transcript proves no handoff intent → not the claimant → released.
    expect(await omp(d, 's1', file)).toBeUndefined();
    // Claude: unproven owner is never released as complete — an advisory marks the outcome incomplete.
    const c = claude(d, 's1');
    expect(c.decision).toBeUndefined();
    expect(c).toMatchObject({ outcome: 'blocked', complete: false });
    expect(c.systemMessage).toContain('ownership UNKNOWN');
  });

  it('claimant that never reached the authority commit is never recognised as owner or complete', async () => {
    const d = project();
    await bind(d, 'foreign');
    const file = transcript(d, [{ type: 'session', id: 's1' }, user('<command-name>/ukit:handoff-fullstack</command-name>')]);
    expect(await omp(d, 's1', file)).toMatchObject({ decision: 'block' });
    expect(claude(d, 's1')).toMatchObject({ outcome: 'blocked', complete: false });
    // Neither host wrote ownership for the claimant.
    const { resolveCursorApplicability } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    expect((await resolveCursorApplicability({ projectRoot: d, sessionId: 's1' })).status).not.toBe('OWNED');
  });

  it('committed owner is held to the cursor Next: on both hosts', async () => {
    const d = project();
    await bind(d, 's1'); route(d, 's1');
    const c = claude(d, 's1');
    expect(c.decision).toBe('block');
    expect(c.reason).toContain('HANDOFF FULLSTACK COMPLETE');
    const o = await omp(d, 's1');
    expect(o.continue).toBe(true);
    expect(o.additionalContext).toContain('HANDOFF FULLSTACK COMPLETE');
  });

  it('a closed cursor (Phase: done) never holds an ordinary session on either host', async () => {
    const d = project('done');
    expect(await omp(d, 's1')).toBeUndefined();
    // Claude: no block decision. Field-telemetry #5 (2026-11-20): a terminal cursor no
    // longer labels every stop BLOCKED with an "ownership UNKNOWN" advisory (~2,500
    // advisories in consumer projects). It is still never read as completion evidence.
    const c = claude(d, 's1');
    expect(c?.decision).toBeUndefined();
    expect(c?.outcome).not.toBe('blocked');
    expect(c?.complete).not.toBe(true);
    expect(JSON.stringify(c ?? {})).not.toMatch(/ownership UNKNOWN/);
    // No cursor at all: nothing to hold, nothing claimed.
    fs.rmSync(path.join(d, 'docs/AI_HANDOFF/RUN.md'));
    expect(await omp(d, 's1')).toBeUndefined();
    expect(claude(d, 's1')).toBeNull();
  });

  it('the real legacy closed cursor shape (no RunId, prose ExitPredicate) does not block an ordinary session', async () => {
    const d = project('done');
    fs.writeFileSync(path.join(d, 'docs/AI_HANDOFF/RUN.md'), '# Run — C101\n\nCommand: /ukit:handoff-fullstack (closed)\nPhase: done\nExitPredicate: reached with explicit blocked dispositions\n');
    const before = fs.readFileSync(path.join(d, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
    route(d, 'ordinary');
    expect(await omp(d, 'ordinary')).toBeUndefined();
    expect(claude(d, 'ordinary')?.decision).toBeUndefined();
    expect(fs.readFileSync(path.join(d, 'docs/AI_HANDOFF/RUN.md'), 'utf8')).toBe(before);
  });

  it('interactive turn end of an owner is not completion evidence: the cursor, not the model, ends the run', async () => {
    const d = project();
    await bind(d, 's1'); route(d, 's1');
    // A second Stop in the same turn window (host re-entry) must not release either.
    expect((await omp(d, 's1')).continue).toBe(true);
    expect(claude(d, 's1').decision).toBe('block');
  });

  it('task completion and release authorization share ONE evaluator on both hosts', () => {
    const bridge = fs.readFileSync(path.join(SRC, '.omp/hooks/pre/ukit-bridge.js'), 'utf8');
    const coordinator = fs.readFileSync(path.join(SRC, '.claude/ukit/runtime/stop-coordinator.mjs'), 'utf8');
    expect(bridge).toMatch(/evaluateCompletion\(\{ state, ledger, phase, cwd: projectRoot \}\)/);
    expect(bridge).toMatch(/from '\.\.\/\.\.\/\.\.\/\.claude\/ukit\/runtime\/execution-ledger\.mjs'/);
    expect(coordinator).toMatch(/evaluateCompletionPolicy/);
    expect(coordinator).toMatch(/execution-ledger\.mjs/);
  });
});

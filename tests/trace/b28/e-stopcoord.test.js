// @test-size medium
// b28 lane E: the Stop-hook reentry valve and the handoff authority — driven over a REAL RUN.md cursor, a REAL bound
// handoff authority (bindHandoffRun) and a REAL route-state sidecar, never a synthetic fence. Proves: the first stop
// blocks, the reentrant stop is released by the exact stop_hook_active valve, and ownership gates every verdict
// (V5-09:350); a moved cursor resets the streak and blocks again under reentry, with the ownership gate unchanged for
// both reentry and normal stops (V5-09:356); the authority history keeps the original binding as history[0], refuses
// the old owner and historical replays, and leaves the binding bytes untouched (V5-17:379); and an owner STOP release
// pauses the run cursor exactly once — after the cursor's RunId changes the session no longer owns it and the cursor
// is not re-paused (V5-17:178). 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs } from '../b25/_e-helpers.js';
import { evaluateHandoffCursor, releaseForOwnerStop } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { bindHandoffRun, claimHandoffResume, currentHandoffRecovery, resolveCursorApplicability, resolveHandoffApplicability, provenancePath } from '../../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

function withRun({ runId = 'wd-run', cursor = 'c1', phase = 'in-progress', paused = false } = {}) {
  const root = mkRoot();
  fs.mkdirSync(path.join(root, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md'),
    `Command: handoff-fullstack\nGoal: g\nBase: main\nPhase: ${phase}\nCursor: ${cursor}\nNext: step\nRunId: ${runId}${paused ? '\nPaused: yes' : ''}\n`);
  return root;
}
function bindRoute(root, sid, runId, gen) {
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${sid}.json`),
    JSON.stringify({ sessionId: sid, taskInstanceId: `task-${sid}`, routeGeneration: gen, handoffRunId: runId }));
  return bindHandoffRun({ projectRoot: root, sessionId: sid, taskInstanceId: `task-${sid}`, routeGeneration: gen, runId });
}

describe('b28 E: the Stop-hook reentry valve over a real cursor and real authority', () => {
  it('[e-09-350] the first stop blocks; the reentrant stop (stop_hook_active) is released by the valve; a NOT_OWNED identity gets none and an UNKNOWN one the blocked advisory', async () => {
    const root = withRun();
    const sid = 's1';
    await bindRoute(root, sid, 'wd-run', 'g1');
    const ownership = await resolveCursorApplicability({ projectRoot: root, sessionId: sid });
    expect(ownership).toMatchObject({ status: 'OWNED' });
    const call = (stopHookActive, own = ownership) => evaluateHandoffCursor({ projectRoot: root, runRoot: root, stopHookActive, ownership: own });
    // first stop: the nonterminal cursor blocks
    const first = await call(false);
    expect(first.kind).toBe('block');
    // the reentrant stop made no cursor progress: the exact valve releases it, never as approval
    const re = await call(true);
    expect(re.kind).toBe('advisory');
    expect(re.systemMessage).toContain('released this reentrant stop (stop_hook_active)');
    expect(re.systemMessage).toContain('RUN.md is untouched');
    // identity variations flip the verdict: NOT_OWNED -> none, UNKNOWN -> the blocked advisory
    const foreign = await resolveHandoffApplicability({ projectRoot: root, sessionId: sid, taskInstanceId: 'task-s1', routeGeneration: 'g2', runId: 'wd-run' });
    expect(foreign.status).toBe('NOT_OWNED');
    expect((await call(false, foreign)).kind).toBe('none');
    const unknown = await call(false, { status: 'UNKNOWN' });
    expect(unknown).toMatchObject({ kind: 'advisory', blockedOutcome: true });
    expect(unknown.systemMessage).toContain('handoff ownership UNKNOWN; cursor was not changed. Report BLOCKED');
  });
});

describe('b28 E: the reentry matrix matches its baseline branch', () => {
  it('[e-09-356] a moved cursor resets the streak and blocks again under reentry; the ownership gate is unchanged for reentry and normal stops alike', async () => {
    const root = withRun();
    const sid = 's1';
    await bindRoute(root, sid, 'wd-run', 'g1');
    const ownership = await resolveCursorApplicability({ projectRoot: root, sessionId: sid });
    expect(ownership.status).toBe('OWNED');
    const call = (stopHookActive, own = ownership) => evaluateHandoffCursor({ projectRoot: root, runRoot: root, stopHookActive, ownership: own });
    expect((await call(false)).kind).toBe('block');
    expect((await call(true)).kind).toBe('advisory'); // release once on reentry
    // real progress: the cursor moved -> the streak resets and the reentrant stop blocks again
    fs.writeFileSync(path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md'),
      'Command: handoff-fullstack\nGoal: g\nBase: main\nPhase: in-progress\nCursor: c2\nNext: next step\nRunId: wd-run\n');
    const moved = await call(true);
    expect(moved.kind).toBe('block');
    // the ownership gate precedes the valve for BOTH reentry and normal stops
    expect((await call(true, { status: 'UNKNOWN' })).systemMessage).toContain('handoff ownership UNKNOWN');
    expect((await call(true, { status: 'NOT_OWNED' })).kind).toBe('none');
    expect((await call(false, { status: 'NOT_OWNED' })).kind).toBe('none');
  });
});

describe('b28 E: handoff authority history and original master links', () => {
  it('[e-17-379] the binding keeps its original owner at history[0]; the old owner is refused recovery; a historical identity cannot replay a claim; claiming bumps the generation without touching the binding bytes', async () => {
    const root = withRun();
    const sidA = 'sA';
    const binding = await bindRoute(root, sidA, 'wd-run', 'g1');
    expect(binding).toMatchObject({ sessionId: 'sA', taskInstanceId: 'task-sA', routeGeneration: 'g1', runId: 'wd-run' });
    // the original owner recovers at generation 0; a different identity is refused with the exact reason
    expect(await currentHandoffRecovery({ projectRoot: root, sessionId: sidA, runId: 'wd-run' })).toMatchObject({ sessionId: 'sA', generation: 0 });
    await expect(currentHandoffRecovery({ projectRoot: root, sessionId: 'sB', runId: 'wd-run' })).rejects.toThrow('recovery authority mismatch');
    // the binding file bytes before the claim
    const file = provenancePath(root, 'wd-run');
    const before = fs.readFileSync(file, 'utf8');
    // identity B claims the resume: generation bumps, history keeps the ORIGINAL owner first
    const claim = await claimHandoffResume({ projectRoot: root, sessionId: 'sB', taskInstanceId: 'task-sB', routeGeneration: 'g2', runId: 'wd-run' });
    expect(claim).toMatchObject({ runId: 'wd-run', sessionId: 'sB', generation: 1 });
    expect(await currentHandoffRecovery({ projectRoot: root, sessionId: 'sB', runId: 'wd-run' })).toMatchObject({ sessionId: 'sB', generation: 1 });
    // history: original master link preserved at [0], unique entries, length = generation + 1
    // the authority record sits beside the binding (.authority suffix)
    const rec = JSON.parse(fs.readFileSync(`${file}.authority`, 'utf8'));
    expect(rec).toMatchObject({ runId: 'wd-run', generation: 1, bindingHash: rec.bindingHash });
    expect(rec.history).toHaveLength(2);
    expect(rec.history[0]).toMatchObject({ sessionId: 'sA', taskInstanceId: 'task-sA', routeGeneration: 'g1' });
    expect(rec.history[1]).toMatchObject({ sessionId: 'sB' });
    expect(new Set(rec.history.map((h) => h.sessionId)).size).toBe(2);
    // the binding bytes are unchanged by the claim (the authority moved, not the binding)
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    // a historical identity (the original owner A) cannot replay its old generation
    await expect(claimHandoffResume({ projectRoot: root, sessionId: sidA, taskInstanceId: 'task-sA', routeGeneration: 'g1', runId: 'wd-run' })).rejects.toThrow('historical handoff generation cannot be replayed');
    expect(JSON.parse(fs.readFileSync(`${file}.authority`, 'utf8')).generation).toBe(1);
    expect(binding.version).toBe(2);
  });
});

describe('b28 E: an owner STOP release pauses the cursor once, compatibly with later state', () => {
  it('[e-17-178] the release writes Paused: yes with Phase untouched; after the cursor RunId changes the session no longer owns it and the repeat release changes nothing', async () => {
    const root = withRun();
    const sid = 's1';
    await bindRoute(root, sid, 'wd-run', 'g1');
    const runMd = path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md');
    // a REAL owner STOP stands in the mission journal for this session
    const cli = cliAs(root, sid);
    expect((await cli('capture', 'implement the export feature')).out).toContain('prompt captured');
    expect((await cli('capture', 'stop')).out).toContain('[owner STOP] state saved');
    const ownership = await resolveCursorApplicability({ projectRoot: root, sessionId: sid });
    expect(ownership.status).toBe('OWNED');
    // the release pauses the run cursor: released, paused, exact marker, Phase untouched
    const r1 = await releaseForOwnerStop({ projectRoot: root, payload: { session_id: sid }, ownership });
    expect(r1).toMatchObject({ released: true, paused: true });
    const text1 = fs.readFileSync(runMd, 'utf8');
    expect(text1).toContain('Paused: yes');
    expect(text1).toContain('Phase: in-progress');
    // the cursor's master link changes (new RunId, no authority for it): the session is no longer its owner
    fs.writeFileSync(runMd, 'Command: handoff-fullstack\nGoal: g\nBase: main\nPhase: in-progress\nCursor: c1\nNext: step\nRunId: other-run\nPaused: yes\n');
    const foreign = await resolveCursorApplicability({ projectRoot: root, sessionId: sid });
    expect(foreign.status).toBe('UNKNOWN');
    const r2 = await releaseForOwnerStop({ projectRoot: root, payload: { session_id: sid }, ownership: foreign });
    expect(r2).toMatchObject({ released: true, paused: false });
    expect(r2.systemMessage).toContain('the run cursor was not changed');
    // the pause was stamped exactly once: still one marker, Phase still untouched
    const text2 = fs.readFileSync(runMd, 'utf8');
    expect(text2.split('Paused: yes').length - 1).toBe(1);
    expect(text2).toContain('Phase: in-progress');
  });
});

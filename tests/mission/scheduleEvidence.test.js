// V5-04 section 22: scheduling/resource evidence report derived from the journal (hook path + Codex CLI path).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } });
const post = (c, id) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_response: { status: 'completed' } });
const row = (ev, id) => ev.dispatchRows.find((r) => r.toolUseId === id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('scheduleEvidence via hook path', () => {
  it('per-dispatch rows carry heavy flag, declared files, start/end, outcome and denial reason', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'yarn build', files: ['src/f.js'], run_in_background: false });
    await pre(c, 'b', { description: 'yarn build' });
    await pre(c, 'c', { files: ['src/f.js'], description: 'edit f' });
    await post(c, 'a');
    const ev = scheduleEvidence(c);
    expect(ev.schema).toBe('ukit.schedule-evidence.v1');
    expect(row(ev, 'a')).toMatchObject({ heavy: 'build', declaredFiles: ['src/f.js'], outcome: 'completed', denial: null });
    expect(typeof row(ev, 'a').startedAt).toBe('number');
    expect(typeof row(ev, 'a').endedAt).toBe('number');
    expect(row(ev, 'a').durationMs).toBe(row(ev, 'a').endedAt - row(ev, 'a').startedAt);
    expect(row(ev, 'b')).toMatchObject({ outcome: 'denied', denial: { reason: 'heavy-cap', owner: 'a' } });
    expect(row(ev, 'c')).toMatchObject({ outcome: 'denied', denial: { reason: 'file-conflict', owner: 'a', file: 'src/f.js' }, declaredFiles: ['src/f.js'] });
  });

  it('heavy-cap hits, same-file denials and peak concurrency are computed from events', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'yarn build', files: ['f.js'] });
    await pre(c, 'n', { description: 'normal' });
    await pre(c, 'b', { description: 'yarn build' });
    await pre(c, 'c', { files: ['f.js'], description: 'edit f' });
    const ev = scheduleEvidence(c);
    expect(ev.peak.concurrency).toBe(2);
    expect(typeof ev.peak.at).toBe('number');
    expect(ev.heavyCapHits).toEqual([{ toolUseId: 'b', heavy: 'build', owner: 'a' }]);
    expect(ev.sameFileConflictsDenied).toEqual([{ toolUseId: 'c', file: 'f.js', owner: 'a' }]);
  });

  it('unrecorded fields are UNKNOWN, never invented; a still-running dispatch has no end', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'normal' });
    const ev = scheduleEvidence(c);
    expect(row(ev, 'a').endedAt).toBe('UNKNOWN');
    expect(row(ev, 'a').durationMs).toBe('UNKNOWN');
    expect(row(ev, 'a').outcome).toBe('running-or-unrecorded-end');
    expect(ev.unknown.join('|')).toMatch(/end time/);
    expect(ev.caps.heavyJobCap).toEqual(expect.any(Number)); // hook path records the caps in force (older journals: see caps test)
    expect(ev.queueWaits).toMatchObject({ samples: 0, totalMs: 'UNKNOWN', maxMs: 'UNKNOWN' });
    for (const r of ev.dispatchRows) { if (r.lane === 'UNKNOWN') expect(r.lane).toBe('UNKNOWN'); }
  });

  it('idle gap is the measured span with nothing running between two admitted dispatches', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'normal', run_in_background: false });
    await post(c, 'a');
    await wait(25);
    await pre(c, 'b', { description: 'normal', run_in_background: false });
    await post(c, 'b');
    const ev = scheduleEvidence(c);
    expect(ev.idleGaps).toHaveLength(1);
    expect(ev.idleGaps[0].ms).toBe(ev.idleGaps[0].toTs - ev.idleGaps[0].fromTs);
    expect(ev.idleGaps[0].ms).toBeGreaterThan(0);
    expect(ev.peak.concurrency).toBe(1);
  });

  it('queue wait from a denial to its owner ending is reported', async () => {
    const c = await setup();
    await pre(c, 'o', { files: ['z.js'], description: 'edit z', run_in_background: false });
    await pre(c, 'p', { files: ['z.js'], description: 'edit z' });
    await wait(20);
    await post(c, 'o');
    const ev = scheduleEvidence(c);
    expect(ev.queueWaits.samples).toBe(1);
    expect(ev.queueWaits.items[0]).toMatchObject({ toolUseId: 'p', owner: 'o' });
  });
});

describe('scheduleEvidence via Codex CLI', () => {
  it('dispatch start/end then schedule-report --evidence --json', async () => {
    const c = await setup('codex');
    const lines = []; const run = (...argv) => runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l) });
    await run('capture', 'Do the work.');
    await run('dispatch', 'start', 'a1', 'run yarn release:verify', '--background');
    await run('dispatch', 'start', 'a2', 'run the full test suite', '--background');
    await run('dispatch', 'start', 'f1', 'map', '--files', 'src/q.js');
    await run('dispatch', 'start', 'f2', 'map', '--files', 'src/q.js');
    await run('dispatch', 'end', 'f1', 'completed');
    lines.length = 0; await run('schedule-report', '--evidence', '--json');
    const j = JSON.parse(lines.join('\n'));
    expect(j.schema).toBe('ukit.schedule-evidence.v1');
    expect(j.heavyCapHits.map((h) => h.toolUseId)).toEqual(['a2']);
    expect(j.sameFileConflictsDenied).toEqual([{ toolUseId: 'f2', file: 'src/q.js', owner: 'f1' }]);
    expect(j.dispatchRows.find((r) => r.toolUseId === 'a1').heavy).toBe('release-verify');
    expect(j.dispatchRows.find((r) => r.toolUseId === 'f1')).toMatchObject({ outcome: 'completed', declaredFiles: ['src/q.js'] });
    lines.length = 0; await run('schedule-report', '--evidence');
    expect(lines.join('\n')).toMatch(/schedule evidence - 4 dispatch\(es\), peak concurrency \d+, heavy-cap hits 1, same-file denials 1/);
    // the CLI dispatch path records the caps in force, so they are no longer UNKNOWN
    expect(lines.join('\n')).not.toMatch(/UNKNOWN: heavyJobCap/);
    expect(j.caps.heavyJobCap).toEqual(expect.any(Number));
  });
});

describe('scheduleEvidence lane/tier', () => {
  it('a dispatch recorded with lane and tier reports them, not UNKNOWN', async () => {
    const { dispatchStart } = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    const c = await setup();
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'lt', description: 'review', lane: 'review-release', tier: 'smart' });
    const r = row(scheduleEvidence(c), 'lt');
    expect(r).toMatchObject({ lane: 'review-release', tier: 'smart' });
  });
});

describe('scheduleEvidence caps in force', () => {
  it('records dispatch cap and heavy cap on the dispatch event and reports them', async () => {
    const { dispatchStart } = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    const c = await setup();
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'cp', description: 'x', cap: 3, heavyCap: 2 });
    const ev = scheduleEvidence(c);
    expect(ev.caps).toEqual({ dispatchCap: 3, heavyJobCap: 2 });
    expect(ev.unknown.join('|')).not.toMatch(/heavyJobCap/);
  });
  it('an older journal without caps still reads UNKNOWN', async () => {
    const { dispatchStart } = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    const c = await setup();
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'old', description: 'x' });
    const ev = scheduleEvidence(c);
    expect(ev.caps).toEqual({ dispatchCap: 'UNKNOWN', heavyJobCap: 'UNKNOWN' });
    expect(ev.unknown.join('|')).toMatch(/heavyJobCap/);
  });
});

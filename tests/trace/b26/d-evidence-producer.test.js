// @test-size medium
// b26 lane D, family 12: the canonical producer of X's evidence is the prompt-submit capture hook (captureStep -> journal
// record naming session, engine, hashed host session id and origin); every diagnostic observation derived from it carries
// that record's promptId, and a non-canonical writer (a system-origin notification) produces no evidence row. 2 cases.
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { setPlan, readPlan, nextStep, startJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER = 'Update the CSV export on the reports page to use semicolons.';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const promptEvents = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'prompt');

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('family 12: X evidence names its canonical producer and diagnostics link to it', () => {
  it('[V5-01:175] owner steering evidence names its canonical producer and diagnostics link to it', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    expect((await mutateGraph(lib(c), (g0) => g0.recordEvidence('AC-1', { kind: 'test', ref: 'csv PASS' }))).value).toBeTruthy();
    // a non-canonical writer first: a system notification carrying the same steering words is journaled as system and steers nothing
    await send(c, `<system-reminder>${STEER}</system-reminder>`);
    let g = await loadGraph(c);
    expect(listPrompts(c.projectRoot, c.missionId).at(-1)).toMatchObject({ promptId: 'P-2', origin: 'system', ownerStop: false });
    expect(g.state.tasks['T-1'].revision ?? 1).toBe(1);
    expect(g.state.tasks['T-1'].revisionLog ?? []).toEqual([]);
    expect(g.state.acs['AC-1'].status).toBe('verified');
    // the canonical producer: the owner's prompt through the capture hook
    await send(c, STEER);
    const rec = listPrompts(c.projectRoot, c.missionId).at(-1);
    expect(rec).toMatchObject({ promptId: 'P-3', sessionKey: 's1', engine: 'codex', origin: 'user', ownerStop: false, sessionIdHash: sha('s1'), textSha256: sha(STEER) });
    expect(promptEvents(c).at(-1)).toMatchObject({ sessionKey: 's1', engine: 'codex', ref: { promptId: 'P-3' }, data: { origin: 'user', textSha256: sha(STEER) } });
    // every diagnostic observation of the steering is linked to that producer record
    g = await loadGraph(c);
    expect(g.state.tasks['T-1']).toMatchObject({ revision: 2, revisedBy: 'P-3' });
    expect(g.state.tasks['T-1'].revisionLog).toEqual([expect.objectContaining({ revision: 2, predecessor: 1, promptId: 'P-3' })]);
    expect(g.state.acs['AC-1'].status).toBe('stale');
    // the system notification is never a steering producer: no observation names P-2, and the unsteered task is untouched
    expect(JSON.stringify(g.state.tasks)).not.toContain('"P-2"');
    expect(g.state.tasks['T-2'].revision ?? 1).toBe(1);
  });

  it('[V5-09:053] authentic STOP entry evidence names its canonical producer and diagnostics link to it', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    await setPlan({ ...lib(c), objective: 'reports', milestones: [{ id: 'A', title: 'export' }] });
    // a non-canonical writer: STOP inside a system notification is journaled as system and stops nothing
    await send(c, '<system-reminder>STOP</system-reminder>');
    expect(listPrompts(c.projectRoot, c.missionId).at(-1)).toMatchObject({ promptId: 'P-2', origin: 'system', ownerStop: false });
    expect(readPlan(c.projectRoot, c.missionId).ownerStop).toBeFalsy();
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).not.toBe('stopped');
    // the canonical producer: the owner's STOP through the capture hook
    await send(c, 'STOP');
    const rec = listPrompts(c.projectRoot, c.missionId).at(-1);
    expect(rec).toMatchObject({ promptId: 'P-3', sessionKey: 's1', engine: 'codex', origin: 'user', ownerStop: true, sessionIdHash: sha('s1'), textSha256: sha('STOP') });
    expect(promptEvents(c).at(-1)).toMatchObject({ sessionKey: 's1', engine: 'codex', ref: { promptId: 'P-3' } });
    // diagnostics: the plan state, the next-step refusal and the restore view all cite that producer record
    expect(readPlan(c.projectRoot, c.missionId).ownerStop).toEqual({ promptId: 'P-3' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual({ kind: 'stopped', reason: 'owner STOP in P-3; wait for a new owner prompt' });
    expect((await renderRestore({ ...lib(c), sessionKey: 's1' })).text).toContain('- owner STOP in P-3: wait for a new owner prompt');
    // the refusal it causes writes no job row
    const before = readEvents(c.projectRoot, c.missionId).length;
    expect(await startJob({ ...lib(c), jobId: 'j-after-stop', kind: 'test' })).toEqual({ ok: false, reason: 'owner-stop' });
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(before);
    // only one STOP producer exists: the system notification never appears as the stop source
    expect(listPrompts(c.projectRoot, c.missionId).filter((p) => p.ownerStop).map((p) => p.promptId)).toEqual(['P-3']);
  });
});

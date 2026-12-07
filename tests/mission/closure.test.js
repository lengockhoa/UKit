// V5-10 / V5-02: closure check over the whole master; goal closes only on verified closure.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { dispatchStart, goalStatus, stopGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, setPlanBlocker } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

// one prompt -> one requirement; verify=true attaches a task + AC with evidence
async function req(c, text, { verify = true, task = true, extra = {}, reqText } = {}) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text, ...extra });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: reqText || r.prompt.text.slice(0, 20) });
  if (task) {
    const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    if (verify) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#1' });
  }
  await persistGraph(g, c);
  return { prompt: r.prompt, rq };
}
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
const agent = (c, id, background = true) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, description: 'job', background });

describe('closureCheck', () => {
  it('closable when every requirement has verified evidence', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'closable', status: 'ok', requirements: { total: 1, satisfied: 1 } });
  });
  it('lists unverified and unmapped requirements', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    const u = await req(c, 'Add pagination to the report table.', { verify: false });
    const n = await req(c, 'Add dark mode to the settings page.', { task: false });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified).toEqual([{ id: u.rq.id, reason: 'unverified-ac' }, { id: n.rq.id, reason: 'no-task' }]);
  });
  it('refuses a requirement whose source prompt is not readable in full', async () => {
    const c = await setup();
    const big = await req(c, `Implement the importer. ${'filler words '.repeat(4000)}`);
    expect((await check(c)).verdict).toBe('closable');
    fs.unlinkSync(path.join(missionDir(c.projectRoot, c.missionId), big.prompt.fullRef));
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'not-closable', status: 'refused' });
    expect(r.refused[0]).toMatchObject({ id: big.rq.id, reason: 'source-prompt-incomplete' });
  });
  it('refuses a requirement whose text overlaps a redacted region; warns span-unknown otherwise', async () => {
    const c = await setup();
    const a = await req(c, 'Add login. password=hunter2hunter2 must work');
    expect(a.prompt.text).toContain('[REDACTED:');
    let r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.warnings).toEqual([{ id: a.rq.id, code: 'span-unknown' }]);
    await req(c, 'Second item with token=abcdef1234567890ZZ', { reqText: 'use [REDACTED:credential assignment] for login' });
    r = await check(c);
    expect(r.status).toBe('refused');
    expect(r.refused[0].reason).toBe('redacted-span');
  });
  it('a running background job blocks closure', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    await agent(c, 'toolu_1');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.openJobs).toHaveLength(1);
  });
  it('a standing owner STOP blocks closure', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    await req(c, 'stop everything now', { extra: { ownerStop: true }, task: false }).then(async (x) => { const g = await loadGraph(c); g.setReqStatus(x.rq.id, 'cancelled'); await persistGraph(g, c); });
    const r = await check(c);
    expect(r.ownerStop).toMatchObject({ promptId: 'P-2' });
    expect(r.verdict).toBe('not-closable');
  });
  it('a goal left stopped without a standing journal STOP blocks closure', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    await agent(c, 'fg1', false);
    expect((await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey })).ok).toBe(true);
    const r = await check(c);
    expect(r.ownerStop).toBeNull();
    expect(r.goalStopped).toMatchObject({ goalId: expect.any(String) });
    expect(r.items.join('\n')).toMatch(/is stopped; resume it explicitly/);
    expect(r.status).toBe('stopped');
    expect(r.verdict).toBe('not-closable');
  });
  it('an open plan blocker blocks closure', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'o', milestones: [{ id: 'M1', title: 't', status: 'done' }] });
    await setPlanBlocker({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'b1', cause: 'needs creds', prerequisite: 'token' });
    const r = await check(c);
    expect(r.blockers).toHaveLength(1);
    expect(r.verdict).toBe('not-closable');
  });
  it('no mission is not closable and never throws', async () => {
    const r = await closureCheck({ projectRoot: setup && (await setup()).projectRoot, sessionKey: 'nobody' });
    expect(r.verdict).toBe('not-closable');
  });
});

describe('ukit mission close-check', () => {
  it('exit 0 + json verdict when closable; exit 1 with items otherwise', async () => {
    const c = await setup('codex');
    await req(c, 'Add pagination to the report table.', { verify: false });
    const out = await cli(c, 'close-check');
    expect(out).toMatch(/not-closable/);
    expect(out).toMatch(/no verified AC evidence/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    const c2 = await setup('codex');
    await req(c2, 'Add the export button.');
    const j = JSON.parse(await cli(c2, 'close-check', '--json'));
    expect(j.verdict).toBe('closable');
    expect(process.exitCode).toBe(0);
  });
  it('--close closes the goal only when closable (Codex session)', async () => {
    const c = await setup('codex');
    await req(c, 'Add the export button.', { verify: false });
    await agent(c, 'toolu_9', false);
    await cli(c, 'close-check', '--close');
    expect(goalStatus(c.projectRoot, c.missionId, 'codex')).not.toBeNull();
    const g = await loadGraph(c);
    const ac = Object.values(g.state.acs)[0];
    g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#2' });
    await persistGraph(g, c);
    process.exitCode = 0;
    const out = await cli(c, 'close-check', '--close');
    expect(out).toMatch(/goal closed/);
    expect(goalStatus(c.projectRoot, c.missionId, 'codex')).toBeNull();
    expect(process.exitCode).toBe(0);
  });
  it('--session works as the first argument', async () => {
    const c = await setup('codex');
    await req(c, 'Add the export button.');
    const lines = []; process.exitCode = 0;
    await runMission({ projectRoot: c.projectRoot, argv: ['--session', 'codex', 'close-check', '--json'], log: (l) => lines.push(l), sessionKey: 'someone-else' });
    expect(JSON.parse(lines.join('\n')).verdict).toBeDefined();
    process.exitCode = 0;
  });
  it('--close with a running job leaves the goal open', async () => {
    const c = await setup('codex');
    await req(c, 'Add the export button.');
    await agent(c, 'toolu_8', true);
    await cli(c, 'close-check', '--close');
    expect(process.exitCode).toBe(1);
    expect(goalStatus(c.projectRoot, c.missionId, 'codex')).not.toBeNull();
  });
  it('help mentions close-check', async () => {
    const c = await setup('codex');
    expect(await cli(c, '--help')).toMatch(/close-check/);
  });
});

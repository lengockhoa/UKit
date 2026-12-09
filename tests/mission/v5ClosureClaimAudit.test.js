// V5-10 (A38 claim audit) + V5-15 (A25 scope): the combined closure scenarios, through closureCheck and `ukit mission close-check`.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
async function addReq(c, text, { task = true } = {}) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: r.prompt.text.slice(0, 40) });
  let ac = null;
  if (task) { const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] }); ac = g.addAc({ taskId: t.id, reqId: rq.id }); }
  await persistGraph(g, c);
  return { rq, ac };
}
const evidence = async (c, acId, ev) => { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); const rej = g.lastRejection; await persistGraph(g, c); return { ok, rej }; };

describe('V5-10 claim audit: verified / pending / unmet stay distinct', () => {
  it('a passing check, a pending check and an unmet deliverable coexist: close-check refuses and lists each distinctly', async () => {
    const c = await setup('codex');
    const done = await addReq(c, 'Add the export button to the report page.');
    const pending = await addReq(c, 'Add pagination to the report table.');
    const unmet = await addReq(c, 'Add dark mode to the settings page.', { task: false });
    expect((await evidence(c, done.ac.id, { kind: 'test', ref: 'vitest#export' })).ok).toBe(true);
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'bg-test-run', description: 'run the pagination tests', background: true });

    const rep = await check(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.requirements).toEqual({ total: 3, satisfied: 1 });
    expect(rep.unverified).toEqual([{ id: pending.rq.id, reason: 'unverified-ac' }, { id: unmet.rq.id, reason: 'no-task' }]);
    expect(rep.openJobs.map((j) => j.id)).toEqual(['bg-test-run']);
    expect(rep.items).toEqual(expect.arrayContaining([`${pending.rq.id}: no verified AC evidence`, `${unmet.rq.id}: no task`, 'open job bg-test-run']));
    expect(rep.items.some((i) => i.startsWith(done.rq.id))).toBe(false); // verified one is never listed as outstanding

    const out = await cli(c, 'close-check', '--close');
    expect(out).toMatch(/not-closable \(1\/3/);
    expect(out).toContain('no task');
    expect(out).toContain('open job bg-test-run');
    expect(process.exitCode).toBe(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).not.toBeNull(); // --close did not close it
  });

  it('a stale review and a foreign receipt do not carry forward; fresh evidence does', async () => {
    const c = await setup('codex');
    const file = path.join(c.projectRoot, 'src', 'a.js');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'v1');
    const q = await addReq(c, 'Add the export button to the report page.');
    // a review recorded on v1 of the file, and a receipt minted by another mission
    expect((await evidence(c, q.ac.id, { kind: 'review', ref: 'review-1', files: ['src/a.js'] })).ok).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
    const foreign = await evidence(c, q.ac.id, { kind: 'receipt', ref: 'other-receipt', missionId: 'M-someone-else' });
    expect(foreign).toEqual({ ok: false, rej: 'foreign-mission' });

    fs.writeFileSync(file, 'v2'); // the candidate changes after the review
    const stale = await check(c);
    expect(stale.verdict).toBe('not-closable');
    expect(stale.stale).toEqual([{ id: q.rq.id, files: ['src/a.js'] }]);
    expect(stale.items).toContain(`${q.rq.id}: stale evidence (src/a.js)`);
    expect(stale.requirements.satisfied).toBe(0);

    // the foreign receipt never gets credit, even after the stale one is superseded only by a foreign one
    expect((await evidence(c, q.ac.id, { kind: 'receipt', ref: 'other-receipt-2', missionId: 'M-someone-else' })).ok).toBe(false);
    expect((await check(c)).verdict).toBe('not-closable');
    // fresh review on the current content re-closes
    expect((await evidence(c, q.ac.id, { kind: 'review', ref: 'review-2', files: ['src/a.js'] })).ok).toBe(true);
    const g = await loadGraph(c);
    expect(g.state.acs[q.ac.id].evidence.some((e) => e.missionId && e.missionId !== c.missionId)).toBe(false);
    expect((await check(c)).stale).toEqual([]);
  });
});

describe('V5-15 scope: optional expansion does not hold the accepted scope open', () => {
  it('a scoped change closes on its requirements while the wider rewrite sits in the backlog, not the graph', async () => {
    const c = await setup('codex');
    const scoped = await addReq(c, 'Fix the off-by-one in paginate() in src/page.js.');
    expect((await evidence(c, scoped.ac.id, { kind: 'test', ref: 'vitest#paginate' })).ok).toBe(true);
    // The attractive rewrite is an optional/advisory suggestion: classified as non-binding, recorded to the backlog file.
    const sugg = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Optionally, we could rewrite the whole pagination layer to use cursors.' });
    const g = await loadGraph(c);
    const applied = g.applyPrompt(sugg.prompt);
    await persistGraph(g, c);
    const backlog = path.join(c.projectRoot, 'docs', 'BACKLOG.md');
    fs.mkdirSync(path.dirname(backlog), { recursive: true });
    fs.writeFileSync(backlog, '- cursor pagination rewrite: evidence=paginate off-by-one; modules=src/page.js; value=fewer page bugs; scope needs owner decision\n');

    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'fg-1', description: 'scoped fix' });
    const rep = await check(c);
    expect(applied).toBeDefined();
    expect(rep).toMatchObject({ verdict: 'closable', status: 'ok', unverified: [], openJobs: [] });
    expect(rep.requirements).toEqual({ total: 1, satisfied: 1 }); // the optional rewrite is not a live requirement
    const out = await cli(c, 'close-check', '--close');
    expect(out).toMatch(/goal closed/);
    expect(process.exitCode).toBe(0);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
    expect(fs.readFileSync(backlog, 'utf8')).toMatch(/cursor pagination rewrite/); // the expansion stays recorded
  });
});

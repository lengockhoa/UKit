import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { mutateGraph, OVERSIZED_GRAPH_BYTES } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { setPlan, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { preCompactStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { missionDir, readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

// A graph.json left by an older runtime is too large to parse inside a restore hook: size is checked before reading.
describe('restore over an oversized task graph', () => {
  it('answers from the last checkpoint and the latest requests, and writes no checkpoint from it', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-'));
    roots.push(root);
    const prompt = (text) => runHook({ projectRoot: root, deadlineMs: 8000, payload: { session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: text } });
    await prompt('Add a CSV export to the reports page.');
    expect(await preCompactStep({ projectRoot: root, payload: { session_id: 's' } })).toContain('checkpoint #1 saved');
    await prompt('Also add a PDF export to the invoices page.');
    const missionId = readActive(root).sessions.s.missionId;
    const dir = missionDir(root, missionId);
    // trailing blanks keep the file valid while making it oversized
    fs.appendFileSync(path.join(dir, 'graph.json'), ' '.repeat(OVERSIZED_GRAPH_BYTES));

    expect(await preCompactStep({ projectRoot: root, payload: { session_id: 's' } })).toContain('no new checkpoint');
    expect(fs.readdirSync(path.join(dir, 'checkpoints'))).toEqual(['1.json']);

    const { text } = await renderRestore({ projectRoot: root, missionId, sessionKey: 's' });
    expect(text).toContain('TASK GRAPH NOT READ');
    expect(text).toContain('from checkpoint #1');
    expect(text).toMatch(/objective P-1: Add a CSV export/);
    expect(text).toContain('Also add a PDF export to the invoices page.');
    expect(text).toMatch(/PENDING \(\d+ open tasks/);
    expect(text).toMatch(/NEXT: \S/);

    // a cap far below the whole text still leaves the goal, the open work and the next step
    const capped = await renderRestore({ projectRoot: root, missionId, sessionKey: 'other', maxChars: 900 });
    expect(capped.text).toMatch(/objective P-1: Add a CSV export/);
    expect(capped.text).toMatch(/PENDING \(\d+ open tasks/);
    expect(capped.text).toMatch(/NEXT: \S/);
  });

  it('prints only the plan step, states every cut and names what it left out', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-'));
    roots.push(root);
    await runHook({ projectRoot: root, deadlineMs: 8000, payload: { session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: 'Add a CSV export to the reports page.' } });
    const missionId = readActive(root).sessions.s.missionId;
    await mutateGraph({ projectRoot: root, missionId }, (g) => { for (let i = 1; i <= 14; i += 1) g.addRequirement({ promptId: 'P-1', kind: 'prohibition', text: `Never touch protected area number ${i}` }); });
    await setPlan({ projectRoot: root, missionId, objective: 'ship', sessionKey: 's', milestones: [{ id: 'M1', title: 'publish version one' }, { id: 'M2', title: 'write the notes' }] });
    await preCompactStep({ projectRoot: root, payload: { session_id: 's' } });
    await updateMilestone({ projectRoot: root, missionId, id: 'M1', status: 'done', sessionKey: 's' }); // after the checkpoint
    fs.appendFileSync(path.join(missionDir(root, missionId), 'graph.json'), ' '.repeat(OVERSIZED_GRAPH_BYTES));

    const { text } = await renderRestore({ projectRoot: root, missionId, sessionKey: 's' });
    expect(text).toContain('TASK GRAPH NOT READ');
    expect(text).toContain('- next (milestone): Start M2');
    expect(text).not.toContain('Start M1');
    expect(text).not.toMatch(/^NEXT:/m);
    expect(text).toContain('RESTRICTIONS (14, showing 12');
    expect(text).toMatch(/texts of \d+ active requirements \(ukit mission detail <R-id>; R-/);
    expect(text).toMatch(/acceptance criteria of the active task \(ukit mission detail T-\d+\)/);
  });

  it('reads a graph of 36 MiB in full, which fits the hook deadline', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-'));
    roots.push(root);
    await runHook({ projectRoot: root, deadlineMs: 8000, payload: { session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: 'Add a CSV export to the reports page.' } });
    const missionId = readActive(root).sessions.s.missionId;
    fs.appendFileSync(path.join(missionDir(root, missionId), 'graph.json'), ' '.repeat(36 * 1024 * 1024));
    const { text } = await renderRestore({ projectRoot: root, missionId, sessionKey: 's' });
    expect(text).not.toContain('TASK GRAPH NOT READ');
    expect(text).toContain('ACTIVE REQUIREMENTS');
  });
});

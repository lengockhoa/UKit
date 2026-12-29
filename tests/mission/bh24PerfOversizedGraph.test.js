import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { OVERSIZED_GRAPH_BYTES } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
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
});

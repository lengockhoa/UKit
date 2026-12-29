import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadGraph, mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { appendEvents, drainSpool, ensureMission, missionDir, readJsonl, withMissionLock } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

// A writer killed between its event append and the meta.json write leaves meta one batch behind the log.
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-meta-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('meta.json behind the event log', () => {
  const list = Array.from({ length: 150 }, (_, i) => `${i + 1}. Add pagination number ${i} to the audit table of module ${i}.`).join('\n');
  it.each([
    ['a small batch', 'Add pagination to the audit table.', false],
    ['a batch longer than the read window', list, false],
    ['a batch after a rotation', 'Add pagination to the audit table.', true],
  ])('a session mid-mutation keeps the requirement of a killed writer and reuses no seq: %s', async (_, killed, rotated) => {
    const { missionId } = ensureMission({ projectRoot: dir, sessionKey: 's' });
    const ctx = { projectRoot: dir, missionId };
    const meta = path.join(missionDir(dir, missionId), 'meta.json');
    const order = (g, promptId, text) => g.applyPrompt({ promptId, text });
    await mutateGraph(ctx, (g) => order(g, 'P-1', 'Add a CSV export button to the reports page.'));
    let once = true;
    await mutateGraph(ctx, async (g) => {
      if (once) {
        once = false;
        const other = await loadGraph(ctx);
        order(other, 'P-2', killed);
        const before = fs.readFileSync(meta);
        const events = path.join(missionDir(dir, missionId), 'events');
        if (rotated) fs.renameSync(`${events}.jsonl`, `${events}.0000.jsonl`);
        await appendEvents(dir, missionId, other.drainEvents().map((e) => ({ kind: e.kind, dedupeKey: e.dedupeKey, data: e.data })));
        fs.writeFileSync(meta, before);
      }
      order(g, 'P-3', 'Rename the settings tab to preferences.');
    });
    const reqs = JSON.stringify((await loadGraph(ctx)).state.reqs);
    for (const word of ['CSV export', 'pagination', 'settings tab']) expect(reqs).toContain(word);
    const seqs = readJsonl(path.join(missionDir(dir, missionId), 'events')).map((e) => e.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('a graph save that was only spooled leaves the snapshot alone until the events are in the journal', async () => {
    const { missionId } = ensureMission({ projectRoot: dir, sessionKey: 's' });
    const ctx = { projectRoot: dir, missionId };
    let saved;
    await withMissionLock(dir, missionId, async () => {
      saved = await mutateGraph(ctx, (g) => g.applyPrompt({ promptId: 'P-1', text: 'Add pagination to the audit table.' }), { attempts: 1 });
    }, { deadlineMs: 2000 });
    expect(saved.persisted.spooled).toBeGreaterThan(0);
    const reqs = async () => JSON.stringify((await loadGraph(ctx)).state.reqs);
    expect(await reqs()).not.toContain('pagination');
    await drainSpool(dir, missionId);
    expect(await reqs()).toContain('pagination');
  });
});

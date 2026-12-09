// loadGraph folds only the journal tail after the snapshot seq (a long mission journal is GBs; a full read on
// every capture cost ~10 s). The tail path must give exactly the full-read result, and fall back to the full
// read whenever the tail does not anchor at the snapshot seq.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from './_wp3-helpers.js';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { appendEvents, missionDir, readSnapshot, writeSnapshot } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const texts = (g) => Object.values(g.state.reqs).map((r) => r.text).sort();

async function appendUnsnapshotted(c, text) {
  const g = await loadGraph(c);
  g.applyPrompt({ promptId: `P-${text.length}`, text });
  const r = await appendEvents(c.projectRoot, c.missionId, g.drainEvents());
  return r.events.at(-1).seq; // graph.json intentionally NOT rewritten
}

describe('loadGraph tail read', () => {
  it('folds events appended after the snapshot (tail path) and matches a full replay', async () => {
    const c = await setup('sT');
    await feed(c, 'Add a CSV export button to the reports page.');
    const snapSeq = readSnapshot(c.projectRoot, c.missionId).lastSeq;
    expect(snapSeq).toBeGreaterThan(0);
    const lastSeq = await appendUnsnapshotted(c, 'Add pagination to the audit table.');
    const tail = await loadGraph(c);
    expect(tail.state.lastSeq).toBe(lastSeq);
    expect(texts(tail).join('\n')).toMatch(/pagination/);
    // Full replay from seq 0 (no snapshot) yields the same requirements.
    fs.renameSync(path.join(missionDir(c.projectRoot, c.missionId), 'graph.json'), path.join(missionDir(c.projectRoot, c.missionId), 'graph.bak'));
    const full = await loadGraph(c);
    expect(texts(tail)).toEqual(texts(full));
    expect(tail.state.lastSeq).toBe(full.state.lastSeq);
  });

  it('falls back to the full read when the snapshot seq has no anchor in the journal', async () => {
    const c = await setup('sT');
    await feed(c, 'Add a CSV export button to the reports page.');
    await appendUnsnapshotted(c, 'Add pagination to the audit table.');
    // Snapshot claims a seq lower than the newest event but between two journal events that are not contiguous:
    // simulate by rewinding the snapshot seq to 0.5-step gap (a seq that never existed).
    const snap = readSnapshot(c.projectRoot, c.missionId);
    writeSnapshot(c.projectRoot, c.missionId, { ...snap, lastSeq: snap.lastSeq - 0.5 });
    const g = await loadGraph(c);
    expect(texts(g).join('\n')).toMatch(/pagination/);
    expect(texts(g).join('\n')).toMatch(/CSV export/);
  });

  it('returns no extra events when the snapshot is current', async () => {
    const c = await setup('sT');
    await feed(c, 'Add a CSV export button to the reports page.');
    const snap = readSnapshot(c.projectRoot, c.missionId);
    const g = await loadGraph(c);
    expect(g.state.lastSeq).toBe(snap.lastSeq);
    expect(texts(g)).toHaveLength(Object.keys(snap.reqs || {}).length || texts(g).length);
  });
});

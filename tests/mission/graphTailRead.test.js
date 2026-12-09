// loadGraph folds only the journal tail after the snapshot seq (a long mission journal is GBs; a full read on
// every capture cost ~10 s). The tail path must give exactly the full-read result, and fall back to the full
// read whenever the tail does not anchor at the snapshot seq.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from './_wp3-helpers.js';
import { createGraph, loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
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
    expect(snap.lastId).toEqual(expect.any(String));
    expect(Object.keys(snap.reqs || {}).length).toBeGreaterThan(0);
    expect(texts(g)).toHaveLength(Object.keys(snap.reqs).length);
  });
});

// Oracle: a snapshot without lastId always takes the full-read path, so tail vs oracle must be deep-equal.
const view = (g) => ({ lastSeq: g.state.lastSeq, reqs: g.state.reqs, tasks: g.state.tasks, acs: g.state.acs, edges: g.state.edges });
async function expectTailEqualsFull(c) {
  const tail = view(await loadGraph(c));
  const snap = readSnapshot(c.projectRoot, c.missionId);
  const { lastId, ...noId } = snap;
  writeSnapshot(c.projectRoot, c.missionId, noId);
  const full = view(await loadGraph(c));
  writeSnapshot(c.projectRoot, c.missionId, snap);
  expect(tail).toEqual(full);
  return tail;
}
const mdir = (c) => missionDir(c.projectRoot, c.missionId);

describe('loadGraph tail read edge cases (deep-equal with the full read)', () => {
  it('rotated segments: the tail spans a segment boundary', async () => {
    const c = await setup('sR');
    await feed(c, 'Add a CSV export button to the reports page.');
    await appendUnsnapshotted(c, 'Add pagination to the audit table.');
    const live = path.join(mdir(c), 'events.jsonl');
    const lines = fs.readFileSync(live, 'utf8').split('\n').filter(Boolean);
    expect(lines.length).toBeGreaterThan(2);
    const cut = lines.length - 1; // last event alone in the live segment, the rest rotated
    fs.writeFileSync(path.join(mdir(c), 'events.0000.jsonl'), `${lines.slice(0, cut).join('\n')}\n`);
    fs.writeFileSync(live, `${lines.slice(cut).join('\n')}\n`);
    const g = await expectTailEqualsFull(c);
    expect(JSON.stringify(g.reqs)).toMatch(/pagination/);
  });

  it('seq regression after a lost meta.json: reused anchor seq with a different id -> full read', async () => {
    const c = await setup('sQ');
    await feed(c, 'Add a CSV export button to the reports page.');
    const snap = readSnapshot(c.projectRoot, c.missionId);
    // Events after the snapshot that the snapshot never folded (seq > snapshot seq, older in the file).
    await appendUnsnapshotted(c, 'Add pagination to the audit table.');
    // meta lost/rewound below the snapshot: new events reuse seqs, one lands exactly on the snapshot seq.
    fs.writeFileSync(path.join(mdir(c), 'meta.json'), JSON.stringify({ seq: snap.lastSeq - 1, ring: [] }));
    const g0 = createGraph();
    g0.applyPrompt({ promptId: 'P-reg', text: 'Rename the settings tab to preferences everywhere.' });
    const r = await appendEvents(c.projectRoot, c.missionId, g0.drainEvents());
    expect(r.events.length).toBeGreaterThan(1);
    expect(r.events[0].seq).toBe(snap.lastSeq);
    expect(r.events[0].id).not.toBe(snap.lastId);
    // Seq-only anchoring would accept the tail (anchor seq matches, contiguous) and drop the pagination events.
    const g = await expectTailEqualsFull(c);
    expect(JSON.stringify(g.reqs)).toMatch(/pagination/);
  });

  it('duplicate id re-appended later is folded the same way as the full read', async () => {
    const c = await setup('sD');
    await feed(c, 'Add a CSV export button to the reports page.');
    const live = path.join(mdir(c), 'events.jsonl');
    const lines = fs.readFileSync(live, 'utf8').split('\n').filter(Boolean);
    const last = JSON.parse(lines.at(-1));
    fs.appendFileSync(live, `${JSON.stringify({ ...last, seq: last.seq + 1 })}\n`);
    await expectTailEqualsFull(c);
  });

  it('snapshot ahead of the journal: no anchor match -> full read', async () => {
    const c = await setup('sA');
    await feed(c, 'Add a CSV export button to the reports page.');
    const snap = readSnapshot(c.projectRoot, c.missionId);
    writeSnapshot(c.projectRoot, c.missionId, { ...snap, lastSeq: snap.lastSeq + 5, lastId: 'not-in-journal' });
    const g = await expectTailEqualsFull(c);
    expect(g.lastSeq).toBe(snap.lastSeq + 5);
  });
});

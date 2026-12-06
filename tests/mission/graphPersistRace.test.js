// Two writers load the same graph snapshot, each persists its own change: neither change may be lost.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { loadGraph, mutateGraph, persistGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { appendEvent, appendEvents, writeSnapshot } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const texts = (g) => Object.values(g.state.reqs).map((r) => r.text).join('\n');

describe('persistGraph lost update', () => {
  it('two interleaved mutateGraph writers both keep their requirements', async () => {
    const c = await setup('sA');
    const at = { projectRoot: c.projectRoot, missionId: c.missionId };
    let injected = false;
    const first = await mutateGraph(at, async (g) => {
      g.applyPrompt({ promptId: 'P-a', text: 'Add a CSV export button to the reports page.' });
      if (!injected) { // a rival writer wins the race between our load and persist
        injected = true;
        await mutateGraph(at, (h) => { h.applyPrompt({ promptId: 'P-b', text: 'Add pagination to the audit table.' }); });
      }
    });
    expect(first.ok).toBe(true);
    const r = await loadGraph(at);
    expect(texts(r)).toMatch(/CSV export/);
    expect(texts(r)).toMatch(/pagination/);
    expect(Object.keys(r.state.reqs).length).toBe(new Set(Object.keys(r.state.reqs)).size);
  });
  it('concurrent mutateGraph calls keep both requirements with distinct ids', async () => {
    const c = await setup('sA');
    const at = { projectRoot: c.projectRoot, missionId: c.missionId };
    const [x, y] = await Promise.all([
      mutateGraph(at, (g) => { g.applyPrompt({ promptId: 'P-a', text: 'Add a CSV export button to the reports page.' }); }),
      mutateGraph(at, (g) => { g.applyPrompt({ promptId: 'P-b', text: 'Add pagination to the audit table.' }); }),
    ]);
    expect(x.ok && y.ok).toBe(true);
    const r = await loadGraph(at);
    expect(texts(r)).toMatch(/CSV export/);
    expect(texts(r)).toMatch(/pagination/);
    expect(Object.keys(r.state.reqs).length).toBeGreaterThanOrEqual(2);
  });
  it('a writer that loads between a rival\'s event append and its snapshot write keeps its requirement', async () => {
    const c = await setup('sA');
    const at = { projectRoot: c.projectRoot, missionId: c.missionId };
    // A: events land under the lock, graph.json is written later (the persistGraph gap).
    const a = await loadGraph(at);
    a.applyPrompt({ promptId: 'P-a', text: 'Add a CSV export button to the reports page.' });
    const ra = await appendEvents(c.projectRoot, c.missionId, a.drainEvents());
    for (const e of ra.events) a.state.lastSeq = Math.max(a.state.lastSeq, e.seq);
    // B: a full mutateGraph inside the gap, from the same stale snapshot counters.
    const b = await mutateGraph(at, (h) => { h.applyPrompt({ promptId: 'P-b', text: 'Add pagination to the audit table.' }); });
    expect(b.ok).toBe(true);
    expect(b.persisted.events).toBeGreaterThan(0);
    writeSnapshot(c.projectRoot, c.missionId, a.snapshot()); // A's late snapshot overwrites B's
    const r = await loadGraph(at);
    expect(texts(r)).toMatch(/CSV export/);
    expect(texts(r)).toMatch(/pagination/);
  });
  it('legacy persistGraph stays unconditional and reports ok', async () => {
    const c = await setup('sA');
    const at = { projectRoot: c.projectRoot, missionId: c.missionId };
    const a = await loadGraph(at);
    a.applyPrompt({ promptId: 'P-a', text: 'Add a CSV export button to the reports page.' });
    expect((await persistGraph(a, at)).ok).toBe(true);
  });
  it('an unrelated event appended between load and persist keeps the snapshot advancing', async () => {
    const c = await setup('sA');
    const at = { projectRoot: c.projectRoot, missionId: c.missionId };
    const a = await loadGraph(at);
    await appendEvent(c.projectRoot, c.missionId, { kind: 'goal.work', dedupeKey: 'x1', data: { n: 1 } });
    a.applyPrompt({ promptId: 'P-a', text: 'Add a CSV export button to the reports page.' });
    await persistGraph(a, at);
    const r = await loadGraph(at);
    expect(texts(r)).toMatch(/CSV export/);
    expect(Object.keys(r.state.reqs)).toHaveLength(Object.keys(a.state.reqs).length);
  });
});

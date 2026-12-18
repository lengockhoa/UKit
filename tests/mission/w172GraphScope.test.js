// @test-size medium
// V5-08 batch-8: requirement scope derived from repository paths, evidence reuse, exact requirement links and retained references
// across a persisted-state reload (a plain reload of the saved graph; no state migration is involved).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };

// Three requirements, each with a task over its own path; T-3 depends on T-1.
async function world() {
  const c = await setup();
  write(c, 'src/a/x.js', 'a1\n'); write(c, 'src/b/y.js', 'b1\n'); write(c, 'src/c/z.js', 'c1\n');
  const texts = ['Add the CSV export to the report page.', 'Add the PDF export to the invoice page.', 'Add the JSON export to the audit page.'];
  const dirs = ['src/a/x.js', 'src/b/y.js', 'src/c/z.js'];
  const g = await loadGraph(c);
  const items = [];
  for (const [i, text] of texts.entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text, scope: `scope-${i}` });
    const t = g.addTask({ reqIds: [rq.id], title: `impl ${i}`, paths: [dirs[i]] });
    items.push({ rq: rq.id, task: t.id, ac: g.addAc({ taskId: t.id, reqId: rq.id }).id, file: dirs[i] });
  }
  g.addEdge({ from: items[2].task, to: items[0].task, type: 'DEPENDS_ON' });
  await persistGraph(g, c);
  return { c, items };
}
async function verify(c, item, extra = {}) {
  const g = await loadGraph(c);
  const ok = g.recordEvidence(item.ac, { kind: 'test', ref: `vitest ${item.rq} PASS`, files: [item.file], ...extra });
  await persistGraph(g, c);
  return ok;
}

describe('affected requirements and dependencies come from the actual repository scope', () => {
  // supporting V5-08 evidence (not a ledger claim): scope derived from changed paths
  it('a changed path marks only the requirement whose task owns that path and its dependent loses readiness', async () => {
    const { c, items } = await world();
    for (const it0 of items.slice(0, 2)) expect(await verify(c, it0)).toBe(true);
    const before = await loadGraph(c);
    expect(before.readySet().map((t) => t.id)).toEqual([items[2].task]); // dependency T-1 verified -> dependent T-3 is ready
    const g = await loadGraph(c);
    expect(g.invalidateByPaths(['src/a/x.js'])).toEqual([items[0].task]);
    await persistGraph(g, c);
    const after = await loadGraph(c);
    expect(after.state.tasks[items[1].task].status).toBe('verified'); // other path untouched
    expect(after.state.acs[items[0].ac].status).toBe('stale');
    expect(after.isComplete().missing).toEqual([items[0].rq, items[2].rq]); // affected req + the never-verified one only
    expect(after.readySet().map((t) => t.id)).toEqual([items[0].task]); // dependent T-3 now waits on the re-opened predecessor
  });
  // supporting V5-08 evidence (not a ledger claim): closure derives affected requirement from disk content
  it('closure derives the affected requirement from the file content that changed on disk', async () => {
    const { c, items } = await world();
    for (const it0 of items) await verify(c, it0);
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/b/y.js', 'b2 edited\n');
    const rep = await check(c);
    expect(rep.stale).toEqual([{ id: items[1].rq, files: ['src/b/y.js'] }]);
    expect(rep.verdict).toBe('not-closable');
  });
});

describe('unchanged evidence is reused and each link names the exact requirement', () => {
  // supporting V5-08 evidence (not a ledger claim): persisted-state reload keeps unchanged evidence
  it('after a reload of persisted state evidence for unchanged files still satisfies its requirement and only the edited one reopens', async () => {
    const { c, items } = await world();
    for (const it0 of items) await verify(c, it0);
    write(c, 'src/c/z.js', 'c2 edited\n');
    const reloaded = await loadGraph(c); // fresh load of the persisted state
    expect(reloaded.state.acs[items[0].ac].status).toBe('verified');
    const rep = await check(c);
    expect(rep.requirements).toEqual({ total: 3, satisfied: 2 });
    expect(rep.audit.find((a) => a.id === items[0].rq).outcome).toBe('satisfied');
    expect(rep.audit.find((a) => a.id === items[1].rq).outcome).toBe('satisfied');
    expect(rep.audit.find((a) => a.id === items[2].rq).outcome).toBe('stale');
  });
  // supporting V5-08 evidence (not a ledger claim): evidence links only its own requirement
  it('evidence establishes exactly its own requirement and the remaining dependency stays listed as unverified', async () => {
    const { c, items } = await world();
    await verify(c, items[0]);
    const rep = await check(c);
    expect(rep.audit.find((a) => a.id === items[0].rq)).toMatchObject({ outcome: 'satisfied', results: [expect.objectContaining({ acId: items[0].ac, ref: `vitest ${items[0].rq} PASS` })] });
    expect(rep.unverified.map((u) => u.id)).toEqual([items[1].rq, items[2].rq]);
    expect(rep.unverified.every((u) => u.reason === 'unverified-ac')).toBe(true);
    expect(rep.requirements).toEqual({ total: 3, satisfied: 1 });
    expect(rep.verdict).toBe('not-closable');
    const g = await loadGraph(c);
    expect(g.state.acs[items[1].ac].evidence || []).toEqual([]); // evidence did not leak to a sibling requirement
  });
});

describe('explicit requirement and scope references are retained', () => {
  // supporting V5-08 reference-retention evidence (not a ledger claim; #220 is proven in w172PredecessorUpgrade)
  it('a steering revision and a state reload keep the requirement ids, task paths and scope of the revised task', async () => {
    const { c, items } = await world();
    const g = await loadGraph(c);
    g.apply('task.revise', { id: items[0].task, key: 'steer-1', promptId: 'P-9', reqIds: [items[0].rq] });
    await persistGraph(g, c);
    const back = await loadGraph(c);
    const t = back.state.tasks[items[0].task];
    expect(t.revision).toBe(2);
    expect(t.reqIds).toEqual([items[0].rq]);
    expect(t.paths).toEqual([items[0].file]);
    expect(t.revisionLog).toEqual([{ revision: 2, predecessor: 1, promptId: 'P-9', reqIds: [items[0].rq] }]);
    expect(back.state.reqs[items[0].rq].scope).toBe('scope-0');
    expect(back.state.tasks[items[2].task].reqIds).toEqual([items[2].rq]);
    expect(back.tasksForReq(items[0].rq).map((x) => x.id)).toEqual([items[0].task]);
  });
});

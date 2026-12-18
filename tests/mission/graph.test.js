import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGraph, loadGraph, persistGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { classifyPrompt } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-graph-')); roots.push(d); return d; };
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

function seeded() {
  const g = createGraph();
  const r = g.addRequirement({ promptId: 'P-1', text: 'Do A' });
  const t = g.addTask({ reqIds: [r.id], title: 'A', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: r.id });
  return { g, r, t, ac };
}
const ev = { kind: 'test', ref: 'vitest#1' };

describe('mission graph', () => {
  it('supersession keeps both versions', () => {
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text: 'Implement the git integration with branches' });
    g.applyPrompt({ promptId: 'P-2', text: 'Instead of the git integration with branches, implement the git integration with tags' });
    expect(g.state.reqs['R-1'].status).toBe('superseded');
    expect(g.state.reqs['R-1'].supersededBy).toBe('R-2');
    expect(g.state.reqs['R-2'].status).toBe('active');
    expect(g.edges().some((e) => e.type === 'SUPERSEDES' && e.from === 'R-2' && e.to === 'R-1')).toBe(true);
  });

  it('ambiguous keeps both with status conflict', () => {
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text: 'Implement the git integration with branches and commit history' });
    const text = 'Replace the git cache layer with something nicer';
    expect(classifyPrompt({ text, requirements: Object.values(g.state.reqs) }).relation.type).toBe('ambiguous');
    g.applyPrompt({ promptId: 'P-2', text }, { classification: { relation: { type: 'ambiguous', targets: ['R-1'], score: 0.2, method: 'test' } } });
    expect(g.state.reqs['R-1'].status).toBe('conflict');
    expect(g.state.reqs['R-2'].status).toBe('conflict');
  });

  it('ambiguous long master: tie targets bounded, conflict marks idempotent (no event fan-out)', () => {
    const g = createGraph();
    for (let i = 0; i < 40; i += 1) g.applyPrompt({ promptId: `P-${i}`, text: `Implement the cache layer widget ${i}.` });
    g.drainEvents();
    const live = Object.values(g.state.reqs);
    const master = Array.from({ length: 30 }, (_, i) => `Replace the cache layer widget ${i} instead.`).join("\n");
    const cls = classifyPrompt({ text: master, requirements: live });
    expect(cls.relation.type).toBe("ambiguous");
    expect(cls.relation.targets.length).toBeLessThanOrEqual(5);
    const targets = live.slice(0, 5).map((r) => r.id);
    g.applyPrompt({ promptId: "P-M", text: master }, { classification: { relation: { type: "ambiguous", targets, score: 0.2, method: "test" }, extracted: cls.extracted } });
    const evs = g.drainEvents();
    const newReqs = evs.filter((e) => e.kind === "req.add").length;
    const conflictMarks = evs.filter((e) => e.kind === "req.update" && e.data.patch?.status === "conflict").length;
    expect(newReqs).toBeGreaterThan(1);
    for (const id of targets) expect(g.state.reqs[id].status).toBe("conflict");
    // each req is marked at most once: targets + new reqs, not candidates x targets x 2
    expect(conflictMarks).toBeLessThanOrEqual(targets.length + newReqs);
  });

  it('system prompts are not classified', () => {
    expect(createGraph().applyPrompt({ promptId: 'P-1', text: 'stop hook says x', origin: 'system' })).toBeNull();
  });

  it('dependency ordering in readySet', () => {
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'x' });
    const a = g.addTask({ reqIds: [r.id], title: 'a' });
    const b = g.addTask({ reqIds: [r.id], title: 'b' });
    const c = g.addTask({ reqIds: [r.id], title: 'c' });
    g.addEdge({ from: b.id, to: a.id, type: 'DEPENDS_ON' });
    g.addEdge({ from: c.id, to: b.id, type: 'DEPENDS_ON' });
    expect(g.readySet().map((t) => t.id)).toEqual([a.id]);
    const acA = g.addAc({ taskId: a.id, reqId: r.id });
    g.recordEvidence(acA.id, ev);
    expect(g.readySet().map((t) => t.id)).toEqual([b.id]);
  });

  it('verified only via recordEvidence; completion needs all ACs verified', () => {
    const { g, r, t, ac } = seeded();
    expect(g.setTaskStatus(t.id, 'verified')).toBe(false);
    g.setTaskStatus(t.id, 'done_unverified');
    expect(g.isComplete().complete).toBe(false);
    const ac2 = g.addAc({ taskId: t.id, reqId: r.id, text: 'second' });
    expect(g.recordEvidence(ac.id, { kind: 'summary', ref: 'x' })).toBe(false);
    expect(g.recordEvidence(ac.id, ev)).toBe(true);
    expect(g.state.tasks[t.id].status).not.toBe('verified');
    expect(g.isComplete()).toEqual({ complete: false, missing: [r.id] });
    g.recordEvidence(ac2.id, ev);
    expect(g.state.tasks[t.id].status).toBe('verified');
    expect(g.isComplete().complete).toBe(true);
  });

  it('invalidation is scoped to paths', () => {
    const { g, r, t, ac } = seeded();
    const t2 = g.addTask({ reqIds: [r.id], title: 'B', paths: ['src/b'] });
    const ac2 = g.addAc({ taskId: t2.id, reqId: r.id });
    g.recordEvidence(ac.id, ev); g.recordEvidence(ac2.id, ev);
    expect(g.invalidateByPaths(['src/a/file.js'])).toEqual([t.id]);
    expect(g.state.tasks[t.id].status).toBe('invalidated');
    expect(g.state.acs[ac.id].status).toBe('stale');
    expect(g.state.tasks[t2.id].status).toBe('verified');
    expect(g.state.acs[ac2.id].status).toBe('verified');
  });

  it('defect invalidates verified work of its source feature', () => {
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text: 'Implement Git integration.' });
    g.recordEvidence('AC-1', ev);
    expect(g.state.tasks['T-1'].status).toBe('verified');
    g.applyPrompt({ promptId: 'P-2', text: 'Fix the bug in git integration loading.' });
    expect(g.state.tasks['T-1'].status).toBe('invalidated');
    expect(g.isComplete().complete).toBe(false);
  });

  it('bindings inherit blockers; LRU bounded', () => {
    const { g, t } = seeded();
    g.setBlocker(t.id, { code: 'auth', reason: 'needs login', deniedOps: ['git push'] });
    g.bindTaskInstance('inst-new', t.id);
    expect(g.blockerForInstance('inst-new').blocker.deniedOps).toEqual(['git push']);
    expect(g.readySet()).toEqual([]);
    for (let i = 0; i < 2100; i += 1) g.bindTaskInstance(`i${i}`, t.id);
    expect(Object.keys(g.exportBindings()).length).toBe(2000);
    expect(g.getBinding('inst-new')).toBeNull();
  });

  it('replay is idempotent for duplicate and out-of-order events', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root });
    const g = createGraph();
    for (let i = 0; i < 5; i += 1) g.applyPrompt({ promptId: `P-${i + 1}`, text: `Implement widget${i} in src/w${i}.js` });
    await persistGraph(g, { projectRoot: root, missionId });
    const a = await loadGraph({ projectRoot: root, missionId });
    expect(a.state.reqs).toEqual(g.state.reqs);
    // replay the same events on top of a loaded graph, reversed and doubled
    const { readEvents } = await import('../../template_project/.claude/ukit/runtime/mission/store.mjs');
    const events = readEvents(root, missionId);
    const b = createGraph();
    for (const e of [...events].reverse().concat(events)) if (e.kind !== 'prompt') b.apply(e.kind, e.data);
    expect(Object.keys(b.state.reqs).sort()).toEqual(Object.keys(g.state.reqs).sort());
    expect(Object.keys(b.state.tasks).length).toBe(5);
    expect(b.state.edges.length).toBe(g.state.edges.length);
  });

  it('snapshot + replay from lastSeq survives restart', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root });
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text: 'Implement login flow' });
    await persistGraph(g, { projectRoot: root, missionId });
    g.applyPrompt({ promptId: 'P-2', text: 'Implement billing report' });
    await persistGraph(g, { projectRoot: root, missionId });
    const h = await loadGraph({ projectRoot: root, missionId });
    expect(Object.keys(h.state.reqs).sort()).toEqual(['R-1', 'R-2']);
    expect(h.addRequirement({ promptId: 'P-3', text: 'next' }).id).toBe('R-3');
  });

  it('scales: 1000 tasks, snapshot < 256 KiB, ops < 50 ms', () => {
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'big' });
    let worst = 0;
    const time = (fn) => { const s = performance.now(); fn(); worst = Math.max(worst, performance.now() - s); };
    for (let i = 0; i < 1000; i += 1) {
      const t = g.addTask({ reqIds: [r.id], title: `task ${i}`, paths: [`src/m${i % 50}`] });
      g.addAc({ taskId: t.id, reqId: r.id });
      if (i > 0) g.addEdge({ from: t.id, to: `T-${i}`, type: 'DEPENDS_ON' });
    }
    time(() => g.readySet());
    time(() => g.isComplete());
    time(() => g.invalidateByPaths(['src/m3']));
    let snap;
    time(() => { snap = JSON.stringify(g.snapshot()); });
    expect(Buffer.byteLength(snap)).toBeLessThan(256 * 1024);
    expect(worst).toBeLessThan(50);
  });

  it('100 task scale', () => {
    const g = createGraph();
    for (let i = 0; i < 100; i += 1) g.applyPrompt({ promptId: `P-${i + 1}`, text: `Implement unique feature${i} thing${i}x` });
    expect(Object.keys(g.state.tasks).length).toBeGreaterThanOrEqual(100);
    expect(g.readySet().length).toBeGreaterThan(0);
  });

  it('closed items leave the snapshot', () => {
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text: 'Implement the git integration with branches' });
    g.applyPrompt({ promptId: 'P-2', text: 'Instead of the git integration with branches, implement the git integration with tags' });
    const s = g.snapshot();
    expect(s.reqs['R-1']).toBeUndefined();
    expect(s.reqs['R-2']).toBeDefined();
  });
});

describe('R8-6/R8-7 restrictions and reclassification', () => {
  it('R8-6: a pure prohibition mints no task/AC and never blocks isComplete', () => {
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text: 'Never touch src/core/a.js. đừng sửa file config' });
    expect(Object.keys(g.state.tasks)).toEqual([]);
    expect(Object.keys(g.state.acs)).toEqual([]);
    expect(g.isComplete().complete).toBe(true);
  });

  // 3.5.22 review: constraint-phrased orders and prohibitions carrying a positive order are still work.
  it.each([
    'you must implement the login feature',
    'need to add pagination to the list',
    'phải thêm nút đăng nhập',
    'needs to handle empty input',
    'The API must return 404 for missing users',
    'login must work',
    'always validate the email field in signup',
    'Must keep API stable',
    "don't forget to add tests",
    'never use var, rewrite utils.js',
    // re-review: order verbs outside any allow-list, with then/but/afterwards/rồi
    'do not delete files, then refactor auth',
    'never touch prod and then deploy to staging',
    "don't edit config, afterwards refactor auth",
    'đừng xóa file, rồi refactor auth',
    'do not delete files, but refactor auth',
    // re-review 2: connectors without punctuation
    'never push to main but open a PR',
    'đừng xóa file nhưng hãy thêm test',
    'do not edit config afterwards refactor auth',
    'do not delete files however refactor auth',
    'do not touch prod but deploy to staging',
  ])('R8-6 review: "%s" keeps a task and blocks isComplete', (text) => {
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text });
    expect(Object.keys(g.state.tasks).length).toBeGreaterThan(0);
    expect(g.isComplete().complete).toBe(false);
    expect(g.reclassifyLive()).toBe(0);
  });

  it.each([
    'do not delete files, do not touch prod',
    'đừng xóa file và đừng sửa config',
    'never commit secrets',
    'không được xóa dữ liệu',
  ])('R8-6 review: pure prohibition "%s" mints no task', (text) => {
    const g = createGraph();
    g.applyPrompt({ promptId: 'P-1', text });
    expect(Object.keys(g.state.tasks)).toEqual([]);
    expect(g.isComplete().complete).toBe(true);
  });

  it('R8-7 review: loadGraph never cancels a stored constraint-phrased work order', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'you must implement the login feature', kind: 'feature' });
    const t = g.addTask({ reqIds: [r.id], title: r.text });
    g.addAc({ taskId: t.id, reqId: r.id });
    await persistGraph(g, { projectRoot: root, missionId });
    const g2 = await loadGraph({ projectRoot: root, missionId });
    expect(g2.state.tasks[t.id].status).not.toBe('cancelled');
    expect(g2.isComplete().complete).toBe(false);
  });

  it('R8-7: loadGraph cancels open tasks of a requirement the current classifier calls a question; idempotent', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'bug đó đã fix rồi phải không', kind: 'defect' });
    const t = g.addTask({ reqIds: [r.id], title: r.text });
    g.addAc({ taskId: t.id, reqId: r.id });
    await persistGraph(g, { projectRoot: root, missionId });
    const g2 = await loadGraph({ projectRoot: root, missionId });
    expect(g2.state.reqs[r.id].kind).toBe('question');
    expect(g2.state.tasks[t.id].status).toBe('cancelled');
    expect(g2.isComplete().complete).toBe(true);
    expect(g2.reclassifyLive()).toBe(0);
    await persistGraph(g2, { projectRoot: root, missionId });
    const g3 = await loadGraph({ projectRoot: root, missionId });
    // closed items are archived (history kept in graph-archive), never revived
    expect(g3.state.tasks[t.id]?.status ?? 'cancelled').toBe('cancelled');
    expect(g3.isComplete().complete).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import { createGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { detectDrift } from '../../template_project/.claude/ukit/runtime/mission/drift.mjs';

const codes = (f) => f.map((x) => `${x.code}:${x.ref}`);

describe('mission drift', () => {
  it('flags requirement without task, orphan and duplicate tasks', () => {
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'lonely' });
    const r2 = g.addRequirement({ promptId: 'P-1', text: 'other' });
    const a = g.addTask({ reqIds: [r2.id], title: 'Same' });
    const b = g.addTask({ reqIds: [r2.id], title: 'same ' });
    const o = g.addTask({ reqIds: [], title: 'orphan' });
    const f = codes(detectDrift(g));
    expect(f).toContain(`req-without-task:${r.id}`);
    expect(f).toContain(`duplicate-task:${b.id}`);
    expect(f).toContain(`orphan-task:${o.id}`);
    expect(f).not.toContain(`duplicate-task:${a.id}`);
  });

  it('flags stale done_unverified, stale AC, missing from checkpoint', () => {
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'x' });
    const t = g.addTask({ reqIds: [r.id], title: 't', paths: ['src/x'], ts: 1000 });
    const ac = g.addAc({ taskId: t.id, reqId: r.id });
    g.apply('task.update', { id: t.id, patch: { status: 'done_unverified', ts: 1000 } });
    let f = codes(detectDrift(g, { now: 1000 + 31 * 60 * 1000, checkpoint: { activeReqIds: [] } }));
    expect(f).toContain(`stale-done-unverified:${t.id}`);
    expect(f).toContain(`req-missing-from-checkpoint:${r.id}`);
    g.recordEvidence(ac.id, { kind: 'test', ref: 'r' });
    g.invalidateByPaths(['src/x']);
    f = codes(detectDrift(g));
    expect(f).toContain(`stale-ac:${ac.id}`);
  });

  it('flags writes to verified paths without a new prompt, and priority inversion', () => {
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'x' });
    const hi = g.addRequirement({ promptId: 'P-2', text: 'urgent', priority: 'high' });
    const t = g.addTask({ reqIds: [r.id], title: 't', paths: ['src/x'] });
    const ac = g.addAc({ taskId: t.id, reqId: r.id });
    g.recordEvidence(ac.id, { kind: 'test', ref: 'r' });
    expect(codes(detectDrift(g, { writtenPaths: ['src/x/a.js'] }))).toContain(`write-to-verified-paths:${t.id}`);
    expect(detectDrift(g, { writtenPaths: ['src/x/a.js'], newPromptSinceVerify: true }).some((x) => x.code === 'write-to-verified-paths')).toBe(false);
    const lo = g.addTask({ reqIds: [r.id], title: 'lo' });
    const high = g.addTask({ reqIds: [hi.id], title: 'hi' });
    g.setTaskStatus(lo.id, 'in_progress');
    expect(codes(detectDrift(g))).toContain(`priority-inversion:${lo.id}`);
    expect(high.id).toBeTruthy();
  });

  it('never throws on garbage', () => {
    expect(detectDrift(null)).toEqual([]);
  });
});

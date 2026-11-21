import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  classifyPrompt, extractRequirements, foldText, registerReclassifier, reclassifyPrompt,
} from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { createGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

const five = JSON.parse(fs.readFileSync(new URL('../fixtures/mission/git-scenario.json', import.meta.url), 'utf8')).prompts;
const reqs = [
  { id: 'R-1', text: 'Implement the git integration with branches and commit history', kind: 'feature', status: 'active' },
  { id: 'R-2', text: 'Show the login page layout', kind: 'feature', status: 'active' },
];

describe('classify', () => {
  it('folds Vietnamese', () => { expect(foldText('Đổi giao diện')).toBe('doi giao dien'); });

  it('question without imperative is a question', () => {
    expect(classifyPrompt({ text: 'How does the git integration work?', requirements: reqs }).relation.type).toBe('question');
  });

  it('system origin is never classified', () => {
    expect(classifyPrompt({ text: 'x', origin: 'system' })).toEqual({ relation: null, extracted: null });
  });

  it('supersede cue with strong overlap supersedes', () => {
    const r = classifyPrompt({ text: 'Instead of the git integration, implement the git integration via libgit', requirements: reqs });
    expect(r.relation.type).toBe('supersedes');
    expect(r.relation.targets).toEqual(['R-1']);
  });

  it('supersede cue with sub-threshold overlap is ambiguous', () => {
    const r = classifyPrompt({ text: 'Replace the git cache layer with something nicer', requirements: reqs });
    expect(r.relation.type).toBe('ambiguous');
  });

  it('Vietnamese supersede cue works', () => {
    const r = classifyPrompt({ text: 'thay vì login page layout, dùng login page layout mới', requirements: reqs });
    expect(['supersedes', 'ambiguous']).toContain(r.relation.type);
  });

  it('extracts constraints, prohibitions, files and priority', () => {
    const e = extractRequirements('Never touch src/core/a.js. Must keep API stable.\n- urgent: add tests for lib/x.mjs\n- Không được xóa dữ liệu');
    expect(e.prohibitions.length).toBe(2);
    expect(e.constraints.length).toBe(1);
    expect(e.files).toContain('src/core/a.js');
    expect(e.files).toContain('lib/x.mjs');
    expect(e.priority).toBe('high');
    expect(e.requirements.length).toBe(4);
  });

  it('reclassifier hook can replace the result and failures are ignored', async () => {
    const off1 = registerReclassifier(() => { throw new Error('boom'); });
    const off2 = registerReclassifier(() => ({ relation: { type: 'priority', targets: [], score: 1, method: 'model' } }));
    const r = await reclassifyPrompt({ text: 'Add caching', requirements: [] });
    expect(r.relation.type).toBe('priority');
    off1(); off2();
    expect((await reclassifyPrompt({ text: 'Add caching', requirements: [] })).relation.method).not.toBe('model');
  });

  it('advisor section 9 scenario produces the expected relations', () => {
    const g = createGraph();
    const res = five.map((text, i) => g.applyPrompt({ promptId: `P-${i + 1}`, text }));
    const edges = g.edges();
    const has = (from, to, type) => edges.some((e) => e.from === from && e.to === to && e.type === type);
    expect(res[1].relation.type).toBe('extends');
    expect(has('R-2', 'R-1', 'RELATES_TO')).toBe(true);
    expect(res[2].relation.type).toBe('independent');
    expect(has('R-3', 'R-1', 'RELATES_TO')).toBe(true);
    expect(g.state.reqs['R-3'].kind).toBe('ui');
    expect(g.state.reqs['R-4'].kind).toBe('test');
    expect(has('R-4', 'R-1', 'RELATES_TO')).toBe(true);
    expect(res[4].relation.type).toBe('defect');
    expect(has('R-5', 'R-1', 'REGRESSES')).toBe(true);
    expect(g.state.reqs['R-5'].kind).toBe('defect');
    expect(g.state.reqs['R-1'].ws).toBe(g.state.reqs['R-2'].ws);
    expect(g.state.reqs['R-3'].ws).not.toBe(g.state.reqs['R-1'].ws);
  });
});

// @test-size medium
// V5-01: installed admission and requirement extraction keep in-flight work attributable to its controller and
// operation, extraction decisions bind to task/requirement/candidate, and both behave after update and resume.
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { fs, path, REPO, installBase, removeTmp, project } from './w81InstalledPathHarness.js';
import { setup, cleanRoots } from './_wp3-helpers.js';
import { afterEach } from 'vitest';
import { setPlan, setCandidate, recordDecision, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { feed } from './_wp3-helpers.js';

beforeAll(installBase);
afterAll(removeTmp);
afterEach(cleanRoots);

const as = (p, sid, payload) => p.hook({ session_id: sid, ...payload });
const promptAs = (p, sid, text, harness) => as(p, sid, { hook_event_name: 'UserPromptSubmit', prompt: text, ...(harness ? { ukit_harness: harness } : {}) });
const agentAs = (p, sid, id, text) => as(p, sid, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, prompt: text } });

describe('in-flight installed admission stays attributable', { timeout: 60000 }, () => {
  // V5-01 #60
  it('an admitted in-flight dispatch records its session, goal and operation id; another session work does not take it over', () => {
    const p = project();
    promptAs(p, 'sess-A', 'Add a CSV export to src/report.js.', 'omp');
    promptAs(p, 'sess-B', 'Add a PDF export to src/pdf.js.', 'codex');
    expect(agentAs(p, 'sess-A', 'op-A', 'Edit src/a.js').verdict).toBeNull();
    expect(agentAs(p, 'sess-B', 'op-B', 'Edit src/b.js').verdict).toBeNull();
    const ev = p.events().filter((e) => e.kind === 'dispatch');
    const a = ev.find((e) => e.data.toolUseId === 'op-A');
    const b = ev.find((e) => e.data.toolUseId === 'op-B');
    expect(a.sessionKey).toBe('sess-A');
    expect(b.sessionKey).toBe('sess-B');
    expect(a.data.goalId).not.toBe(b.data.goalId);
    // finishing A closes only A (in-flight B is untouched)
    as(p, 'sess-A', { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'op-A', tool_input: {}, tool_response: { status: 'completed' } });
    expect(p.endOf('op-A')).toMatchObject({ toolUseId: 'op-A', goalId: a.data.goalId });
    expect(p.endOf('op-B')).toBeUndefined();
  });

  // V5-01 #90
  it('requirement extraction work is attributable: every extracted requirement traces through its prompt to the session, host and operation that produced it', () => {
    const p = project();
    promptAs(p, 'sess-A', 'Add a CSV export to src/report.js.', 'omp');
    promptAs(p, 'sess-B', 'Add a PDF export to src/pdf.js. Do not touch src/legacy.js.', 'codex');
    const evs = p.events();
    const reqs = evs.filter((e) => e.kind === 'req.add').map((e) => e.data.req);
    expect(reqs.map((r) => r.promptId)).toEqual(['P-1', 'P-2', 'P-2']);
    const who = (r) => {
      const pe = evs.filter((e) => e.kind === 'prompt')[Number(r.promptId.slice(2)) - 1];
      return [pe.sessionKey, pe.engine];
    };
    expect(reqs.map(who)).toEqual([['sess-A', 'omp'], ['sess-B', 'codex'], ['sess-B', 'codex']]);
  });
});

describe('requirement extraction decisions bind to task, requirement and candidate', () => {
  // V5-01 #93
  it('a decision on an extracted requirement names its task, requirement and candidate and goes stale when the candidate changes', async () => {
    const c = await setup();
    await feed(c, 'Add a CSV export to src/report.js.');
    const g = await loadGraph(c);
    const req = Object.values(g.state.reqs)[0];
    const task = Object.values(g.state.tasks)[0];
    const lib = { projectRoot: c.projectRoot, missionId: c.missionId };
    expect(req.text).toBe('Add a CSV export to src/report.js');
    await setPlan({ ...lib, objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    await setCandidate({ ...lib, id: 'cand-1', version: '1.0.0' });
    await recordDecision({ ...lib, id: 'D-1', decision: 'export only visible rows', taskId: task.id, reqId: req.id });
    const d1 = readPlan(c.projectRoot, c.missionId).decisions.find((d) => d.id === 'D-1');
    expect(d1).toMatchObject({ taskId: task.id, reqId: req.id, candidate: 'cand-1', stale: false });
    await setCandidate({ ...lib, id: 'cand-2', version: '1.0.1' });
    const d2 = readPlan(c.projectRoot, c.missionId).decisions.find((d) => d.id === 'D-1');
    expect(d2).toMatchObject({ taskId: task.id, reqId: req.id, candidate: 'cand-1', stale: true });
  });
});

describe('installed admission and extraction after update and resume', { timeout: 60000 }, () => {
  // Update path: the runtime directories are replaced by a fresh copy of the shipped template while mission state stays.
  const update = (p) => {
    for (const d of ['hooks', 'ukit']) {
      const link = path.join(p.root, '.claude', d);
      const fresh = path.join(p.root, '.claude', `${d}-updated`);
      fs.cpSync(path.join(REPO, 'template_project', '.claude', d), fresh, { recursive: true });
      fs.rmSync(link, { recursive: true, force: true });
      fs.renameSync(fresh, link);
    }
  };
  // V5-01 #252
  it('installed admission after update keeps the in-flight dispatch, admits new work and still refuses under an owner STOP; after resume it admits again', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    expect(p.agent('d1', 'Edit src/a.js').verdict).toBeNull();
    update(p);
    expect(p.agent('d2', 'Edit src/b.js').verdict).toBeNull();
    expect(p.dispatches().map((d) => d.toolUseId)).toEqual(['d1', 'd2']);
    expect(p.dispatches()[0].goalId).toBe(p.dispatches()[1].goalId);
    p.prompt('STOP');
    expect(p.agent('d3', 'Edit src/c.js').verdict.permissionDecisionReason).toContain('Owner STOP is in effect');
    update(p);
    expect(p.agent('d4', 'Edit src/c.js').verdict.permissionDecisionReason).toContain('Owner STOP is in effect');
    p.prompt('ok, resume the export work');
    expect(p.agent('d5', 'Edit src/c.js').verdict).toBeNull();
  });
  // V5-01 #298
  it('requirement extraction after update and resume continues the same ids and extracts from the new prompt', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    update(p);
    p.prompt('Also add a PDF export to src/pdf.js. Do not touch src/legacy.js.');
    p.prompt('STOP');
    update(p);
    p.prompt('ok, resume: also add an XML export to src/xml.js.');
    const reqs = p.events().filter((e) => e.kind === 'req.add').map((e) => [e.data.req.id, e.data.req.promptId, e.data.req.kind]);
    expect(reqs.map((r) => r[0])).toEqual(['R-1', 'R-2', 'R-3', 'R-4']);
    expect(reqs[0][1]).toBe('P-1');
    expect(reqs[1][1]).toBe('P-2');
    expect(reqs[2][2]).toBe('prohibition');
    expect(reqs[3][1]).toBe('P-4');
    expect(p.events().filter((e) => e.kind === 'task.add').map((e) => e.data.task.paths[0])).toEqual(['src/report.js', 'src/pdf.js', 'src/xml.js']);
  });
});

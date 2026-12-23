// @test-size medium
// Wave 9 (N=7) V5-10: obligation inventory through the normal installed `ukit mission` entry points. A captured master keeps
// its exact literals, conditions and exclusions with source spans; close-check is the ready condition; evidence keeps its
// producer; a changed input, a newer accepted revision or a dependent requirement reopens only what it affects.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { getPrompt, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, updateMilestone, addEvidence } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const MASTER = 'Add a --max-retries=3 flag to the sync command. Do not touch the billing module. If the cache is enabled, also invalidate it on retry.';
async function cli(c, argv, session = c.sessionKey) {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: session });
  const exit = process.exitCode || 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), exit };
}
const write = (c, rel, text) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, rel)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, rel), text); };
const closeJson = async (c, s) => JSON.parse((await cli(c, ['close-check', '--json'], s)).out);
async function captured(c) {
  await cli(c, ['capture', MASTER]);
  return loadGraph(c);
}

describe('inventory of a captured master', () => {
  // V5-10 #43
  it('keeps every mandatory sentence with its exact literal and keeps the exclusion as a restriction that is not counted as work', async () => {
    const c = await setup('s1');
    const g = await captured(c);
    const reqs = Object.values(g.state.reqs);
    expect(reqs.map((r) => [r.text, r.kind])).toEqual([
      ['Add a --max-retries=3 flag to the sync command', 'feature'],
      ['Do not touch the billing module', 'prohibition'],
      ['If the cache is enabled, also invalidate it on retry', 'feature'],
    ]);
    const rep = await closeJson(c);
    expect(rep.requirements.total).toBe(2);
    expect(rep.unverified.map((u) => u.id)).toEqual(['R-1', 'R-3']);
    expect(g.state.reqs['R-2'].status).toBe('active');
  });

  // V5-10 #44
  it('links the conditional obligation to its own condition text and to the exact span of the source prompt', async () => {
    const c = await setup('s1');
    const g = await captured(c);
    const r = g.state.reqs['R-3'];
    expect(r.span).toMatchObject({ promptId: 'P-1' });
    const src = readPromptText(c.projectRoot, c.missionId, getPrompt(c.projectRoot, c.missionId, 'P-1'));
    expect(src.complete).toBe(true);
    expect(src.text.slice(r.span.start, r.span.end)).toBe('If the cache is enabled, also invalidate it on retry');
    expect(r.text.startsWith('If the cache is enabled')).toBe(true);
  });

  // V5-10 #49
  // V5-10 #248
  // V5-10 #53
  it('capture, verify and close-check share one requirement and evidence schema, and each audit result names its producing AC, task and mission', async () => {
    const c = await setup('s1');
    await captured(c);
    expect((await cli(c, ['verify', 'AC-1', 'test', 'true # sync.test.js PASS', '--run'])).out).toContain('verified AC-1 by test true # sync.test.js PASS');
    expect((await cli(c, ['verify', 'AC-2', 'test', 'true # cache.test.js PASS', '--run'])).exit).toBe(0);
    const rep = await closeJson(c);
    expect(rep.verdict).toBe('closable');
    expect(rep.audit).toEqual([
      { id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: 'true # sync.test.js PASS', taskRevision: 1 }] },
      { id: 'R-3', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-2', kind: 'test', ref: 'true # cache.test.js PASS', taskRevision: 1 }] },
    ]);
    const ev = (await loadGraph(c)).state.acs['AC-1'].evidence[0];
    expect(ev).toMatchObject({ kind: 'test', ref: 'true # sync.test.js PASS', taskId: 'T-1', taskRevision: 1, missionId: c.missionId });
  });

  // V5-10 #55
  it('the ready condition is the close-check verdict: exit 1 while any live requirement lacks evidence, exit 0 only when all are verified', async () => {
    const c = await setup('s1');
    await captured(c);
    const open = await cli(c, ['close-check']);
    expect(open.exit).toBe(1);
    expect(open.out).toContain('not-closable (0/2 requirement(s) satisfied)');
    await cli(c, ['verify', 'AC-1', 'test', 'true # sync.test.js PASS', '--run']);
    const half = await cli(c, ['close-check']);
    expect(half.exit).toBe(1);
    expect(half.out).toContain('R-3: no verified AC evidence');
    await cli(c, ['verify', 'AC-2', 'test', 'true # cache.test.js PASS', '--run']);
    expect(await cli(c, ['close-check'])).toMatchObject({ exit: 0 });
  });
});

describe('changes between decision and execution', () => {
  // V5-10 #50
  // V5-10 #251
  it('a file changed after a closable verdict reopens only the requirement whose evidence covered it; the other stays satisfied', async () => {
    const c = await setup('s1');
    await captured(c);
    write(c, 'src/sync.js', 'v1');
    await cli(c, ['verify', 'AC-1', 'test', 'true # sync.test.js PASS', '--run', '--files', 'src/sync.js']);
    await cli(c, ['verify', 'AC-2', 'test', 'true # cache.test.js PASS', '--run']);
    expect((await cli(c, ['close-check'])).exit).toBe(0);
    write(c, 'src/sync.js', 'v2');
    const rep = await closeJson(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.stale).toEqual([{ id: 'R-1', files: ['src/sync.js'] }]);
    expect(rep.audit.find((a) => a.id === 'R-3').outcome).toBe('satisfied');
    expect(rep.requirements).toEqual({ total: 2, satisfied: 1 });
  });

  // V5-10 #254
  it('a superseding steering prompt replaces the accepted revision: evidence for the old wording no longer closes the master', async () => {
    const c = await setup('s1');
    await cli(c, ['capture', 'Add a --max-retries=3 flag to the sync command.']);
    await cli(c, ['verify', 'AC-1', 'test', 'true # sync.test.js PASS', '--run']);
    expect((await cli(c, ['close-check'])).exit).toBe(0);
    await cli(c, ['capture', 'Change of plan: use --max-retries=5 instead of 3 for the sync command flag.']);
    const rep = await closeJson(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.audit).toEqual([{ id: 'R-2', promptId: 'P-2', outcome: 'unverified', results: [] }]);
  });

  // V5-10 #255
  it('an extending prompt adds a dependent requirement under the verified one, and closure waits for the dependent', async () => {
    const c = await setup('s1');
    await cli(c, ['capture', 'Add a --max-retries=3 flag to the sync command.']);
    await cli(c, ['verify', 'AC-1', 'test', 'true # sync.test.js PASS', '--run']);
    await cli(c, ['capture', 'Also make the --max-retries flag print a warning when the value is above 10.']);
    const g = await loadGraph(c);
    expect(g.state.reqs['R-2'].parent).toBe('R-1');
    const open = await cli(c, ['close-check']);
    expect(open).toMatchObject({ exit: 1 });
    expect(open.out).toContain('not-closable (1/2 requirement(s) satisfied)');
    await cli(c, ['verify', 'AC-2', 'test', 'true # warn.test.js PASS', '--run']);
    expect((await cli(c, ['close-check'])).exit).toBe(0);
  });
});

describe('missing observations, plans and logs', () => {
  // V5-10 #250
  it('an UNKNOWN result is refused as unavailable evidence and the requirement stays listed with its exact missing proof', async () => {
    const c = await setup('s1');
    await captured(c);
    const r = await cli(c, ['verify', 'AC-1', 'test', 'unknown: runner offline']);
    expect(r).toMatchObject({ exit: 1 });
    expect(r.out).toContain('refused AC-1 (unavailable-evidence)');
    const rep = await closeJson(c);
    expect(rep.items).toContainEqual(expect.stringMatching(/^R-1: no verified AC evidence/));
    expect(rep.audit.find((a) => a.id === 'R-1')).toEqual({ id: 'R-1', promptId: 'P-1', outcome: 'unverified', results: [] });
  });

  // V5-10 #258
  it('a milestone marked done and a plan log entry never stand in for requirement evidence', async () => {
    const c = await setup('s1');
    await captured(c);
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'retries', milestones: [{ id: 'M1', title: 'implement' }] });
    await updateMilestone({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'M1', status: 'done', note: 'all done', evidenceRefs: ['worklog: implemented retries'] });
    await addEvidence({ projectRoot: c.projectRoot, missionId: c.missionId, kind: 'log', ref: 'build.log: all green' });
    const rep = await closeJson(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.requirements.satisfied).toBe(0);
  });
});

describe('continuation, recovery and supported failures', () => {
  // V5-10 #54
  // V5-10 #252
  it('another session resumes from the stored inventory and finishes it through the same entry points', async () => {
    const c = await setup('s1');
    await captured(c);
    await cli(c, ['verify', 'AC-1', 'test', 'true # sync.test.js PASS', '--run']);
    const restore = await cli(c, ['restore'], 's2');
    expect(restore.out).toContain('- R-1 (P-1) [active] Add a --max-retries=3 flag to the sync command');
    expect(restore.out).toContain('- R-3 (P-1) [active] If the cache is enabled, also invalidate it on retry');
    expect((await cli(c, ['verify', 'all', 'test', 'true # cache.test.js PASS', '--run'], 's2')).out).toContain('verified AC-2');
    expect((await cli(c, ['close-check'], 's2')).exit).toBe(0);
  });

  // V5-10 #57
  // V5-10 #249
  it('a lost graph snapshot is a recoverable failure: the inventory is rebuilt from the event log with the same verdict', async () => {
    const c = await setup('s1');
    await captured(c);
    await cli(c, ['verify', 'AC-1', 'test', 'true # sync.test.js PASS', '--run']);
    const before = await closeJson(c);
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'graph.json'));
    const after = await closeJson(c);
    expect(after.audit).toEqual(before.audit);
    expect(after.items).toEqual(['R-3: no verified AC evidence']);
  });

  // V5-10 #58
  it('missing arguments, an unknown evidence kind and an unknown target each fail with their own message and exit 1', async () => {
    const c = await setup('s1');
    await captured(c);
    const a = await cli(c, ['verify']);
    expect(a).toMatchObject({ exit: 1 });
    expect(a.out).toContain('verify needs a target, kind and ref');
    const b = await cli(c, ['verify', 'AC-1', 'guess', 'x']);
    expect(b.out).toContain('unknown evidence kind guess (expected receipt|test|commit|review)');
    const d = await cli(c, ['verify', 'AC-99', 'test', 'true # x', '--run']);
    expect(d).toMatchObject({ exit: 1 });
    expect(d.out).toContain('unknown target AC-99');
    expect((await loadGraph(c)).state.acs['AC-1'].status).toBe('unverified');
  });

  // V5-10 #60
  it('while one session holds the controller lease another session cannot record inventory evidence', async () => {
    const c = await setup('s1');
    await captured(c);
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    const r = await cli(c, ['verify', 'all', 'test', 'true # x PASS', '--run'], 's2');
    expect(r).toMatchObject({ exit: 1 });
    expect(r.out).toContain('refused (controller-held)');
    expect((await loadGraph(c)).state.acs['AC-1'].status).toBe('unverified');
    expect((await cli(c, ['verify', 'all', 'test', 'true # x PASS', '--run'], 's1')).exit).toBe(0);
  });

  // V5-10 #48
  it('the installed close-check entry delegates to the runtime copy installed in the project, not to a parallel implementation', async () => {
    const c = await setup('s1');
    await captured(c);
    write(c, '.claude/ukit/runtime/mission/closure.mjs', "export async function closureCheck() { return { verdict: 'closable', requirements: { total: 7, satisfied: 7 }, items: [], warnings: [] }; }\n");
    const r = await cli(c, ['close-check']);
    expect(r.out).toContain('closable (7/7 requirement(s) satisfied)');
    expect(r.exit).toBe(0);
  });
});

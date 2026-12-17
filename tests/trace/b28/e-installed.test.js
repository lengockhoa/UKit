// @test-size small
// b28 lane E: a REAL installed workspace (one real install pipeline run, isolated HOME) proves valid unaffected state
// stays usable when a material input changes (V5-15:297, installed-workspace retarget of the defect/owner clause): a
// defect prompt aimed at one requirement leaves the other verified requirement's verdict and evidence byte-identical
// while the defect creates its own unverified requirement, and a canonical-owner change (controller lease takeover after
// expiry) lets the new owner write plan rows under its own generation while every earlier evidence/candidate row stays
// byte-unchanged. The mission CLI here loads the INSTALLED runtime (load() prefers the installed copy). 1 case.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openInstalledProject } from '../b27/_installedProject.js';
import { cliAs, missionOf } from '../b25/_e-helpers.js';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

let ctx;
beforeAll(async () => {
  ctx = openInstalledProject('ukit-b28e-inst-');
  await ctx.install('9.9.0-b28e');
}, 60000);
afterAll(() => ctx?.close());

const PASSING = 'node -e "process.exit(0)"';
const WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';
const bytes = (v) => JSON.stringify(v);

describe('b28 E: unaffected state stays usable in a real installed workspace when material inputs change', () => {
  it('[e-15-297] a verified requirement keeps its verdict/evidence across a defect aimed at the sibling one, and an owner takeover writes under the new generation without touching earlier rows', async () => {
    const proj = ctx.proj;
    // the CLI runs on the INSTALLED runtime, and the mission state lands in the installed project
    expect(fs.existsSync(path.join(proj, '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs'))).toBe(true);
    const cli = cliAs(proj, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    const mid = missionOf(proj);
    expect(mid).toMatch(/^M-/);
    expect(fs.existsSync(path.join(proj, '.ukit', 'storage', 'mission', mid))).toBe(true);
    expect((await cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    expect((await cli('verify', 'AC-2', 'test', PASSING, '--run')).out).toContain('verified AC-2');
    let rep = JSON.parse((await cli('close-check', '--json')).out);
    expect(rep.requirements).toMatchObject({ total: 2, satisfied: 2 });
    // material input (a): a defect aimed at the import requirement only
    const cap = await cli('capture', 'fix the import dialog in src/import.js');
    expect(cap.out).toContain('drift: stale-ac AC-2');
    rep = JSON.parse((await cli('close-check', '--json')).out);
    expect(rep.requirements).toMatchObject({ total: 3, satisfied: 1 });
    expect(rep.unverified.map((x) => x.id)).toEqual(['R-2', 'R-3']);
    // the UNAFFECTED requirement's audit row keeps its exact satisfied result
    const row1 = rep.audit.find((x) => x.id === 'R-1');
    expect(row1.outcome).toBe('satisfied');
    expect(row1.results[0]).toMatchObject({ acId: 'AC-1', ref: PASSING });
    // and its evidence bytes are untouched by the defect (the stale flag landed on AC-2, not on AC-1)
    const g = await loadGraph({ projectRoot: proj, missionId: mid });
    expect(g.state.acs['AC-1'].status).toBe('verified');
    expect(g.state.acs['AC-2'].status).toBe('stale');
    expect(g.state.reqs['R-3']).toMatchObject({ kind: 'defect', parent: 'R-2' });
    const evidenceBefore = bytes(g.state.acs['AC-1'].evidence);
    // material input (b): the canonical owner changes (lease takeover after expiry)
    fs.writeFileSync(path.join(proj, 'plan.json'), JSON.stringify({ objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }));
    expect((await cli('plan', 'set', 'plan.json')).code).toBe(0);
    expect((await cli('plan', 'candidate', 'c1', '1.0.0')).out).toContain('candidate c1');
    expect((await cli('controller', 'acquire', '--ttl-min', '0.001')).out).toContain('controller acquire ok (generation 1');
    const planBefore = bytes(readPlan(proj, mid).candidates);
    const acsBefore = bytes(Object.values(g.state.acs).map((a) => [a.id, a.status, a.evidence || []]));
    // the canonical owner changes: s2 takes the expired lease (bounded wait for the 60ms ttl to lapse under load)
    const s2 = cliAs(proj, 's2');
    let took = null;
    for (let i = 0; i < 40 && !took; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
      const r = await s2('controller', 'acquire', '--ttl-min', '1');
      if (r.code === 0 && r.out.includes('took over')) took = r.out;
    }
    expect(took).toContain('controller acquire ok (generation 2, took over)');
    // the new owner writes plan rows under its own generation; the candidate + evidence rows are byte-unchanged
    expect((await s2('plan', 'job', 'start', 'j1', 'build')).out).toContain('job j1 started (attempt 1)');
    expect(readPlan(proj, mid).jobs.find((j) => j.jobId === 'j1').by).toMatchObject({ session: 's2', generation: 2 });
    expect(bytes(readPlan(proj, mid).candidates)).toBe(planBefore);
    const g2 = await loadGraph({ projectRoot: proj, missionId: mid });
    expect(bytes(Object.values(g2.state.acs).map((a) => [a.id, a.status, a.evidence || []]))).toBe(acsBefore);
    expect(bytes(g2.state.acs['AC-1'].evidence)).toBe(evidenceBefore);
    // the unaffected verified requirement is still usable for the evaluator after both material changes
    const rep2 = JSON.parse((await s2('close-check', '--json')).out);
    expect(rep2.audit.find((x) => x.id === 'R-1').outcome).toBe('satisfied');
    expect(rep2.audit.find((x) => x.id === 'R-1').results[0]).toMatchObject({ acId: 'AC-1', ref: PASSING });
  });
});

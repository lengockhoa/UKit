// @test-size medium
// V5-01 w13 lane 2: the final check through the supported CLI entry points (verify, close-check --json) on the exact
// integrated candidate, with each material claim bound to its evidence and the accepted master revision.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots } from './_wp3-helpers.js';
import { MASTER, STEER, send, git, write, repoMission, loadGraph } from './w132ReevaluationHarness.js';
import { candidateOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const cli = async (c, ...argv) => {
  const lines = []; const prev = process.exitCode; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = prev;
  return { out: lines.join('\n'), code };
};
const closeJson = async (c) => { const r = await cli(c, 'close-check', '--json'); return { ...r, rep: JSON.parse(r.out) }; };

describe('final check entry points on the exact candidate', () => {
  // V5-01 #442
  it('close-check JSON binds every requirement claim to its recorded evidence and exits 0 only when all are satisfied', async () => {
    const c = await repoMission();
    const open = await closeJson(c);
    expect(open.code).toBe(1);
    expect(open.rep.audit.map((a) => [a.id, a.outcome, a.results.length])).toEqual([['R-1', 'unverified', 0], ['R-2', 'unverified', 0]]);
    await cli(c, 'verify', 'AC-1', 'test', 'true # csv export 3 passed', '--run', '--files', 'src/csv.js');
    const half = await closeJson(c);
    expect(half.code).toBe(1);
    expect(half.rep.audit.find((a) => a.id === 'R-1').results).toEqual([{ acId: 'AC-1', kind: 'test', ref: 'true # csv export 3 passed', taskRevision: 1 }]);
    await cli(c, 'verify', 'AC-2', 'test', 'true # audit viewer 2 passed', '--run', '--files', 'src/audit.js');
    const full = await closeJson(c);
    expect(full.code).toBe(0);
    expect(full.rep.verdict).toBe('closable');
    expect(full.rep.audit.every((a) => a.outcome === 'satisfied' && a.results.length === 1)).toBe(true);
  });
  // V5-01 #447
  it('the existing verify then close-check path invalidates on the candidate: a change after verify reopens and re-verify with all closes', async () => {
    const c = await repoMission();
    await cli(c, 'verify', 'all', 'test', 'true # full suite 5 passed', '--run', '--files', 'src/csv.js,src/audit.js');
    expect((await closeJson(c)).code).toBe(0);
    write(c, 'src/audit.js', 'export const audit = 2;\n');
    const stale = await closeJson(c);
    expect(stale.code).toBe(1);
    expect(stale.rep.stale.map((s) => s.id)).toEqual(['R-1', 'R-2']);
    expect(stale.out).toContain('stale evidence');
    await cli(c, 'verify', 'all', 'test', 'true # full suite 5 passed after fix', '--run', '--files', 'src/csv.js,src/audit.js');
    expect((await closeJson(c)).code).toBe(0);
  });
  // V5-01 #429
  it('reconciliation covers the accepted master text: a steering revision of the master is part of the same ledger and re-proof is needed against it', async () => {
    const c = await repoMission();
    await cli(c, 'verify', 'all', 'test', 'true # full suite 5 passed', '--run', '--files', 'src/csv.js,src/audit.js');
    expect((await closeJson(c)).rep.requirements).toEqual({ total: 2, satisfied: 2 });
    await send(c, STEER);
    const g = await loadGraph(c);
    const rev = g.state.reqs['R-3'];
    expect(rev).toMatchObject({ promptId: 'P-2', parent: 'R-1' });
    const r = (await closeJson(c)).rep;
    expect(r.requirements.total).toBe(3);
    expect(r.audit.map((a) => a.promptId)).toEqual(['P-1', 'P-1', 'P-2']);
    expect(r.audit.find((a) => a.id === 'R-3').outcome).toBe('unverified');
    expect(r.audit.find((a) => a.id === 'R-1').outcome).toBe('unverified');
    expect(r.verdict).not.toBe('closable');
  });
  // V5-01 #428
  it('verify through the CLI records the exact git candidate of the integrated tree at that moment', async () => {
    const c = await repoMission();
    write(c, 'src/csv.js', 'export const csv = 7;\n');
    const expected = candidateOf(c.projectRoot);
    expect(expected.dirtySha).not.toBeNull();
    await cli(c, 'verify', 'AC-1', 'test', 'true # csv export passed', '--run', '--files', 'src/csv.js');
    const ev = (await loadGraph(c)).state.acs['AC-1'].evidence[0];
    expect(ev.candidate).toEqual(expected);
    expect(ev.candidate.head).toBe(git(c, 'rev-parse', 'HEAD'));
  });
});

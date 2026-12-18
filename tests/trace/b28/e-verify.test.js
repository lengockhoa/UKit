// @test-size small
// b28 lane E: section-specific acceptance requirements are carried into the NORMAL verification evaluator (V5-01:206 —
// "no test carries section-specific acceptance into the verification evaluator"). A master with an explicit acceptance
// section becomes one requirement + task + AC per acceptance sentence; each AC is verified (or refused) through the same
// `mission verify` road — a failing run is logged and records no evidence, the verify.run journal record carries the
// acceptance sentence verbatim as the expected criterion — and close-check audits each acceptance requirement against
// its own evidence only. 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf } from '../b25/_e-helpers.js';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const PASSING = 'node -e "process.exit(0)"';
const FAILING = 'node -e "process.exit(1)"';
const MASTER = 'Implement the CSV exporter in src/export.js.\n\n## Acceptance\nThe exporter must skip empty rows.\nThe exporter must write a header row first.\n';
async function withMaster() {
  const root = mkRoot();
  const cli = cliAs(root, 's1');
  fs.writeFileSync(path.join(root, 'master.md'), MASTER);
  expect((await cli('capture', '--master', 'master.md')).out).toContain('prompt captured');
  return { root, cli, mid: missionOf(root) };
}
const close = async (c, ...extra) => JSON.parse((await c.cli('close-check', '--json', ...extra)).out);

describe('b28 E: section-specific acceptance carried into the normal verification evaluator', () => {
  it('[e-01-206] each acceptance sentence gets its own requirement/task/AC; only its own passing run verifies it (a failing run is logged, never evidence), the verify.run record names the acceptance verbatim, and close-check audits every acceptance against its own evidence', async () => {
    const c = await withMaster();
    // the acceptance section is not swallowed: every acceptance sentence is a separate requirement with its own task and AC
    const g = await loadGraph({ projectRoot: c.root, missionId: c.mid });
    expect(g.state.reqs['R-2']).toMatchObject({ text: 'The exporter must skip empty rows', kind: 'constraint' });
    expect(g.state.reqs['R-3']).toMatchObject({ text: 'The exporter must write a header row first', kind: 'constraint' });
    expect(g.state.tasks['T-2']).toMatchObject({ reqIds: ['R-2'], acIds: ['AC-2'] });
    expect(g.state.tasks['T-3']).toMatchObject({ reqIds: ['R-3'], acIds: ['AC-3'] });
    expect(g.state.acs['AC-2']).toMatchObject({ taskId: 'T-2', reqId: 'R-2', status: 'unverified' });
    expect(g.state.acs['AC-3']).toMatchObject({ taskId: 'T-3', reqId: 'R-3', status: 'unverified' });
    // the evaluator counts each acceptance separately and invents no results
    let rep = await close(c);
    expect(rep.requirements).toMatchObject({ total: 3, satisfied: 0 });
    expect(rep.unverified.map((x) => `${x.id}:${x.reason}`)).toEqual(['R-1:unverified-ac', 'R-2:unverified-ac', 'R-3:unverified-ac']);
    // verifying the feature AC satisfies only its own requirement
    expect((await c.cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    rep = await close(c);
    expect(rep.requirements).toMatchObject({ total: 3, satisfied: 1 });
    expect(rep.audit.find((x) => x.id === 'R-1').results[0]).toMatchObject({ acId: 'AC-1', ref: PASSING });
    expect(rep.audit.find((x) => x.id === 'R-2').outcome).toBe('unverified');
    // a FAILING run of the acceptance check is refused: no evidence, the failed run is journaled with the acceptance
    // sentence as the expected criterion (carried verbatim into the run record)
    const fail = await c.cli('verify', 'AC-2', 'test', FAILING, '--run');
    expect(fail.code).toBe(1);
    expect(fail.out).toContain('refused - `');
    expect(fail.out).toContain('exited 1');
    expect(fail.out).toContain('no evidence recorded (the failed run is logged)');
    const runEv = events(c.root, 'verify.run').at(-1);
    expect(runEv.data).toMatchObject({ target: 'AC-2', invocation: FAILING, status: 'failed', observed: { exitCode: 1 } });
    expect(runEv.data.expected).toEqual([{ ac: 'AC-2', text: 'Verified: The exporter must skip empty rows' }]);
    expect(g.state.acs['AC-2'].status).toBe('unverified');
    rep = await close(c);
    expect(rep.requirements).toMatchObject({ total: 3, satisfied: 1 });
    expect(rep.unverified.map((x) => x.id)).toEqual(['R-2', 'R-3']);
    // each acceptance verifies only through its own passing run; then the mission is closable
    expect((await c.cli('verify', 'AC-2', 'test', PASSING, '--run')).out).toContain('verified AC-2');
    expect((await c.cli('verify', 'AC-3', 'test', PASSING, '--run')).out).toContain('verified AC-3');
    rep = await close(c, '--close');
    expect(rep).toMatchObject({ verdict: 'closable', requirements: { total: 3, satisfied: 3 } });
    const row2 = rep.audit.find((x) => x.id === 'R-2');
    expect(row2.outcome).toBe('satisfied');
    expect(row2.results[0]).toMatchObject({ acId: 'AC-2', ref: PASSING });
    const row3 = rep.audit.find((x) => x.id === 'R-3');
    expect(row3.results[0]).toMatchObject({ acId: 'AC-3', ref: PASSING });
  });

  it('[e-01-206] `verify all` covers every acceptance AC, and a hash-stale acceptance proof is re-targeted by the next `verify all` instead of being skipped', async () => {
    const c = await withMaster();
    fs.writeFileSync(path.join(c.root, 'src-export.js'), 'module.exports = {};\n');
    // one call verifies all acceptance criteria, each bound to the files it proves
    const all = await c.cli('verify', 'all', 'test', PASSING, '--run', '--files', 'src-export.js');
    expect(all.out).toContain('verified AC-1, AC-2, AC-3 by test');
    let rep = await close(c);
    expect(rep).toMatchObject({ verdict: 'closable', requirements: { total: 3, satisfied: 3 } });
    // the accepted proof goes stale when its bound file changes: the requirement drops out of satisfied ...
    fs.writeFileSync(path.join(c.root, 'src-export.js'), 'module.exports = { v: 2 };\n');
    rep = await close(c);
    expect(rep.requirements.satisfied).toBeLessThan(3);
    expect(rep.stale.length).toBeGreaterThan(0);
    // ... and `verify all` re-targets exactly the stale acceptance ACs (fresh proof at the current file hash).
    // Staleness lives on the evidence, not on the AC status row: name the ACs whose every proof is hash-stale.
    const { evidenceStale } = await import('../../../template_project/.claude/ukit/runtime/mission/evidence.mjs');
    const g = await loadGraph({ projectRoot: c.root, missionId: c.mid });
    const staleIds = Object.values(g.state.acs).filter((a) => (a.evidence || []).length && a.evidence.every((e) => evidenceStale(c.root, e))).map((a) => a.id);
    expect(staleIds.length).toBeGreaterThan(0);
    const re = await c.cli('verify', 'all', 'test', PASSING, '--run', '--files', 'src-export.js');
    expect(re.out).toContain(`verified ${staleIds.join(', ')} by test`);
    rep = await close(c, '--close');
    expect(rep).toMatchObject({ verdict: 'closable', requirements: { total: 3, satisfied: 3 } });
    const g2 = await loadGraph({ projectRoot: c.root, missionId: c.mid });
    for (const a of Object.values(g2.state.acs)) {
      expect(a.status).toBe('verified');
      expect(a.evidence.at(-1).runBound).toMatchObject({ exitCode: 0, via: 'run' });
    }
  });
});

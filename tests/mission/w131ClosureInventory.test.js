// @test-size medium
// V5-01 w13 lane 1: closure invalidation causes, appendix inventory re-evaluation, accepted master revision, incomplete-state disposition.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph } from './_wp3-helpers.js';
import { cap, check, git, lib, repo, write } from './w131Harness.js';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { envOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { setPlan, intendMutation, confirmMutation, readPlan, nextStep, reconcile, startJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const acOf = async (c, reqId) => Object.values((await loadGraph(lib(c))).state.acs).find((a) => a.reqId === reqId).id;
const prove = (c, acId, ev) => mutateGraph(lib(c), (g) => g.recordEvidence(acId, { kind: 'test', ...ev }));
const MASTER = 'Add pagination to the audit table.\nAdd a CSV export to the report page.';

describe('what invalidates proof after a session change', () => {
  // V5-01 #198
  it('a candidate change, a requirement change and an environment change each reopen proof under their own reason, from a different session', async () => {
    const c = await repo('A');
    await cap(c, MASTER, 'A');
    const ac1 = await acOf(c, 'R-1'); const ac2 = await acOf(c, 'R-2');
    await prove(c, ac1, { ref: 'vitest pagination 2 passed' });
    await prove(c, ac2, { ref: 'vitest csv 3 passed', env: { ...envOf(), platform: 'other-os' } });
    expect((await check(c, 'B')).stale).toEqual([{ id: 'R-2', files: [], reason: 'environment-changed' }]);
    write(c, 'src/a.js', 'export const a = 2;\n');
    git(c, 'commit', '-qam', 'new candidate');
    const afterCandidate = await check(c, 'B');
    expect(afterCandidate.stale.find((s) => s.id === 'R-1')).toEqual({ id: 'R-1', files: [], reason: 'candidate-changed' });
    await prove(c, ac1, { ref: 'vitest pagination rerun 2 passed' });
    await mutateGraph(lib(c), (g) => g.apply('task.update', { id: 'T-1', patch: { revision: 2 } }));
    expect((await check(c, 'B')).stale.find((s) => s.id === 'R-1')).toEqual({ id: 'R-1', files: [], reason: 'revision-changed' });
    expect(raw('P-1', lib(c))).toBe(MASTER); // the original is still replayable verbatim from the new session
  });
});

describe('independent inventory including the final appendix', () => {
  // V5-01 #291
  it('an appendix arriving before final integration re-opens a closable mission with its own requirements', async () => {
    const c = await repo();
    await cap(c, 'Build the importer described in the attached appendix `appendix-a.md`.');
    for (const a of Object.keys((await loadGraph(lib(c))).state.acs)) await prove(c, a, { ref: `ok ${a}` });
    const before = await check(c);
    expect(before.requirements.total).toBe(1);
    expect(before.materials).toEqual([{ ref: 'appendix-a.md', promptId: 'P-1', reason: 'ENOENT' }]);
    expect(before.verdict).toBe('not-closable'); // missing final appendix keeps the inventory open
    write(c, 'appendix-a.md', 'Importer must reject files over 10 MB.\nImporter must report the row count.');
    await cap(c, 'Continue with the importer.');
    const after = await check(c);
    expect(after.materials).toEqual([]);
    expect(after.requirements.total).toBeGreaterThan(before.requirements.total + 1);
    const appendixReqs = Object.values((await loadGraph(lib(c))).state.reqs).filter((r) => /10 MB|row count/.test(r.text));
    expect(appendixReqs).toHaveLength(2);
    expect(after.unverified.map((u) => u.id)).toEqual(expect.arrayContaining(appendixReqs.map((r) => r.id)));
    expect(after.verdict).toBe('not-closable');
  });

  // V5-01 #299
  it('recorded proof carries the actual candidate, environment, bound input hashes and terminal result', async () => {
    const c = await repo();
    await cap(c, 'Add pagination to the audit table.');
    const head = git(c, 'rev-parse', 'HEAD');
    await prove(c, 'AC-1', { ref: 'vitest audit 4 passed', files: ['src/a.js'] });
    const ev = Object.values((await loadGraph(lib(c))).state.acs)[0].evidence[0];
    expect(ev.candidate.head).toBe(head);
    expect(ev.env).toEqual({ platform: process.platform, arch: process.arch });
    expect(ev.hashes['src/a.js']).toBe(crypto.createHash('sha1').update(fs.readFileSync(path.join(c.projectRoot, 'src/a.js'))).digest('hex'));
    expect(ev.ref).toBe('vitest audit 4 passed');
    const audit = (await check(c)).audit[0];
    expect(audit).toMatchObject({ id: 'R-1', outcome: 'satisfied' });
    expect(audit.results[0]).toMatchObject({ acId: 'AC-1', kind: 'test', ref: 'vitest audit 4 passed' });
  });
});

describe('requirement mapping follows the accepted master revision', () => {
  // V5-01 #300
  it('proof minted for the first master revision no longer satisfies the revised requirement, and the span maps back to the accepted text', async () => {
    const c = await repo();
    await cap(c, MASTER);
    await prove(c, 'AC-1', { ref: 'vitest pagination 2 passed' });
    expect((await check(c)).requirements.satisfied).toBe(1);
    await cap(c, 'Update the pagination on the audit table to 100 rows per page.');
    const g = await loadGraph(lib(c));
    const rev = Object.values(g.state.reqs).find((r) => /100 rows/.test(r.text));
    expect(rev.parent).toBe('R-1');
    expect(g.state.tasks['T-1'].revision).toBe(2);
    const r = await check(c);
    expect(r.requirements).toEqual({ total: 3, satisfied: 0 }); // the earlier pass no longer counts for the revised task
    expect(r.unverified.map((u) => u.id)).toEqual(expect.arrayContaining(['R-1', rev.id]));
    expect(r.audit.find((a) => a.id === 'R-1')).toMatchObject({ outcome: 'unverified', results: [] });
    const accepted = raw(rev.span.promptId, lib(c));
    expect(accepted.slice(rev.span.start, rev.span.end)).toBe(rev.text);
  });
});

describe('incomplete state disposition', () => {
  // V5-01 #308
  it('an unreceipted operation and a vanished job are reported under the same mission naming the observed operation', async () => {
    const c = await repo();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    await startJob({ ...lib(c), jobId: 'j1', kind: 'verify', hostId: 'host-77' });
    await intendMutation({ ...lib(c), id: 'push-1', action: 'git push', target: 'origin/main' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'push-1', action: 'git push', target: 'origin/main' }] });
    const r = reconcile(st, { liveJobIds: [] });
    expect(r.mismatches.join('\n')).toMatch(/job j1 \(verify\) recorded running but not live/);
    expect(r.mismatches.join('\n')).toMatch(/mutation push-1 \(git push\) has an intent but no receipt/);
    expect(r.actions.join('\n')).toMatch(/check origin\/main for git push; run ukit mission plan receipt push-1/);
    await confirmMutation({ ...lib(c), id: 'push-1', outcome: 'absent', ref: 'git ls-remote shows no push' });
    const done = readPlan(c.projectRoot, c.missionId).mutations[0];
    expect(done).toMatchObject({ id: 'push-1', status: 'absent', ref: 'git ls-remote shows no push' });
  });
});

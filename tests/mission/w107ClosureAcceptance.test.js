// @test-size medium
// V5-01 wave 10 (agent 7): acceptance carried into the verification evaluator, invalidation on candidate / requirement /
// environment change, and the review finding path (missed final-appendix condition -> correction -> proof on the candidate).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { evidenceStale, envOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

afterEach(cleanRoots);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const git = (c, ...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8' }).trim();
const write = (c, rel, body) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
async function repoWith(text) {
  const c = await setup();
  git(c, 'init', '-q'); git(c, 'config', 'user.email', 'w107@example.invalid'); git(c, 'config', 'user.name', 'w107');
  write(c, '.gitignore', '.ukit\n'); write(c, 'src/a.js', 'export const a = 1;\n');
  git(c, 'add', '.'); git(c, 'commit', '-qm', 'init');
  await feed(c, text);
  return c;
}
const verify = async (c, acId, ref, files = ['src/a.js']) => {
  const g = await loadGraph(c);
  expect(g.recordEvidence(acId, { kind: 'test', ref, files })).toBe(true);
  await persistGraph(g, c);
};

describe('section-specific acceptance reaches the evaluator', () => {
  // V5-01 #206
  it('each section requirement keeps its own acceptance criterion; verifying one section leaves the other open in closure', async () => {
    const c = await repoWith('Add the CSV export button to the report page.\nAdd pagination to the audit table.');
    const g = await loadGraph(c);
    const reqs = Object.values(g.state.reqs);
    expect(reqs).toHaveLength(2);
    const acs = reqs.map((r) => Object.values(g.state.acs).find((a) => a.reqId === r.id));
    expect(new Set(acs.map((a) => a.id)).size).toBe(2);
    await verify(c, acs[0].id, 'vitest export 3 passed');
    const r = await check(c);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.unverified.map((x) => x.id)).toEqual([reqs[1].id]);
    expect(r.verdict).not.toBe('closable');
    await verify(c, acs[1].id, 'vitest pagination 2 passed');
    expect((await check(c)).verdict).toBe('closable');
  });
  // V5-01 #206
  it('a custom acceptance text on an AC is what the evaluator reports for that requirement task', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    await mutateGraph(c, (g) => {
      const ac = Object.values(g.state.acs)[0];
      g.apply('ac.update', { id: ac.id, patch: { text: 'Section 4.2: page size 50, next/prev links present' } });
    });
    const g = await loadGraph(c);
    const ac = Object.values(g.state.acs)[0];
    expect(g.acText(ac)).toBe('Section 4.2: page size 50, next/prev links present');
    expect((await check(c)).unverified).toHaveLength(1);
  });
});

describe('what invalidates acceptance after a change', () => {
  // V5-01 #228
  it('a candidate change (edited bound file) invalidates the acceptance and closure reopens it', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    const ac = Object.values((await loadGraph(c)).state.acs)[0];
    await verify(c, ac.id, 'vitest pagination 2 passed');
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/a.js', 'export const a = 2;\n');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: ['src/a.js'] }]);
    expect(r.verdict).not.toBe('closable');
  });
  // V5-01 #228
  it('a requirement change (steering bumps the task revision) invalidates earlier acceptance', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    const ac = Object.values((await loadGraph(c)).state.acs)[0];
    await verify(c, ac.id, 'vitest pagination 2 passed');
    await mutateGraph(c, (g) => g.apply('task.update', { id: ac.taskId, patch: { revision: 2 } }));
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'revision-changed' }]);
  });
  // V5-01 #228
  it('an environment change (different runtime/platform than the proof was produced in) invalidates the acceptance', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    const ac = Object.values((await loadGraph(c)).state.acs)[0];
    const g = await loadGraph(c);
    const other = { ...envOf(), platform: 'other-os' };
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest pagination 2 passed', files: ['src/a.js'], env: other })).toBe(true);
    await persistGraph(g, c);
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: [], reason: 'environment-changed' }]);
    expect(r.verdict).not.toBe('closable');
  });
  // V5-01 #228
  it('proof is stamped with the current environment by default and stays valid while it is unchanged', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    const ac = Object.values((await loadGraph(c)).state.acs)[0];
    await verify(c, ac.id, 'vitest pagination 2 passed');
    const ev = Object.values((await loadGraph(c)).state.acs)[0].evidence[0];
    expect(ev.env).toEqual(envOf());
    expect(evidenceStale(c.projectRoot, ev)).toBeNull();
    expect(evidenceStale(c.projectRoot, ev, undefined, { ...envOf(), platform: 'other-os' })).toEqual({ reason: 'environment-changed', files: [] });
  });
  // V5-01 #228 (review I1): the recording CLI's Node major is not the runner's, so it is not stamped by default;
  // a runner-reported node is compared only against an env that also reports one.
  it('the default stamp omits the Node major; an explicit runner env compares only keys both sides carry', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    expect(envOf()).not.toHaveProperty('node');
    const ev = { kind: 'test', ref: 'x', env: { ...envOf(), node: '20' } };
    expect(evidenceStale(c.projectRoot, ev)).toBeNull();
    expect(evidenceStale(c.projectRoot, ev, undefined, { ...envOf(), node: '22' })).toEqual({ reason: 'environment-changed', files: [] });
  });
  // V5-01 #228 (review I2): re-running the same check after an environment change records fresh proof.
  it('re-recording the identical ref after an environment change appends fresh evidence and clears the staleness', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    const ac = Object.values((await loadGraph(c)).state.acs)[0];
    const g = await loadGraph(c);
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest pagination 2 passed', env: { ...envOf(), platform: 'other-os' } })).toBe(true);
    await persistGraph(g, c);
    expect((await check(c)).stale[0].reason).toBe('environment-changed');
    const g2 = await loadGraph(c);
    expect(g2.recordEvidence(ac.id, { kind: 'test', ref: 'vitest pagination 2 passed' })).toBe(true);
    await persistGraph(g2, c);
    expect((await loadGraph(c)).state.acs[ac.id].evidence).toHaveLength(2);
    expect((await check(c)).stale).toEqual([]);
  });
});

describe('a missed final-appendix condition becomes a finding that is corrected and re-proven', () => {
  // V5-01 #402
  // V5-01 #403
  // V5-01 #404
  it('a late appendix requirement opens as unverified, the correction is bound to the changed file, and re-proof on the new candidate closes it', async () => {
    const c = await repoWith('Add pagination to the audit table.');
    const ac1 = Object.values((await loadGraph(c)).state.acs)[0];
    await verify(c, ac1.id, 'vitest pagination 2 passed');
    expect((await check(c)).verdict).toBe('closable');
    // final appendix condition that the earlier pass missed
    await feed(c, 'Final appendix: the audit table must never show deleted rows.');
    const finding = await check(c);
    expect(finding.verdict).not.toBe('closable');
    expect(finding.unverified).toHaveLength(1);
    const lateReq = (await loadGraph(c)).state.reqs[finding.unverified[0].id];
    expect(lateReq.text).toMatch(/never show deleted rows/);
    // correction (primary agent edits the real behaviour) then proof bound to the new candidate
    write(c, 'src/a.js', 'export const a = (rows) => rows.filter((r) => !r.deleted);\n');
    const lateAc = Object.values((await loadGraph(c)).state.acs).find((a) => a.reqId === lateReq.id);
    await verify(c, lateAc.id, 'vitest hides-deleted 1 passed');
    const mid = await check(c);
    expect(mid.stale.map((x) => x.id)).toEqual(['R-1']); // the earlier proof of the other requirement saw the old file
    await verify(c, ac1.id, 'vitest pagination rerun 2 passed');
    const done = await check(c);
    expect(done.verdict).toBe('closable');
    const entry = done.audit.find((a) => a.id === lateReq.id);
    expect(entry.outcome).toBe('satisfied');
    expect(entry.results[0].ref).toBe('vitest hides-deleted 1 passed');
  });
});

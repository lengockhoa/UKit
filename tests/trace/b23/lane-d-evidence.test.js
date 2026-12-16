// @test-size medium
// b23 lane D — V5-08 drift/evidence: invalidated evidence reopens only the requirement it can establish, owner/scope checks
// (mission + task owner, task revision, files) are re-run after a corrective change, unchanged findings are reused.
// Drives the real capture hook (steering -> task revision), the real graph evidence checks and closureCheck. 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { evidenceStale } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

afterEach(cleanRoots);
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER_CSV = 'Update the CSV export on the reports page to use semicolons.';
const STEER_AUDIT = 'Update the audit log viewer on the admin page to paginate its rows.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
const rec = (c, acId, ev) => mutateGraph(c, (g) => ({ ok: g.recordEvidence(acId, { kind: 'test', ...ev }), why: g.lastRejection })).then((r) => r.value);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const owned = (c, taskId, extra = {}) => ({ missionId: c.missionId, taskId, ...extra });
async function start() {
  const c = await setup();
  write(c, 'src/csv.js', 'a'); write(c, 'src/csvfmt.js', 'b'); write(c, 'src/audit.js', 'c');
  await send(c, MASTER); // R-1/T-1/AC-1 (CSV) and R-2/T-2/AC-2 (audit viewer)
  return c;
}

describe('b23 D: evidence drift and owner/scope rechecks', () => {
  it('[b23D-349] only the invalidated evidence link reopens its own requirement; the unchanged link of the same requirement and a genuinely open requirement stay as they are', async () => {
    const c = await start();
    await mutateGraph(c, (g) => g.addAc({ taskId: 'T-1', reqId: 'R-1' })); // R-1 now also depends on AC-3
    await rec(c, 'AC-1', { ref: 'csv-core', files: ['src/csv.js'] });
    await rec(c, 'AC-3', { ref: 'csv-format', files: ['src/csvfmt.js'] });
    await rec(c, 'AC-2', { ref: 'audit', files: ['src/audit.js'] });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/csv.js', 'changed');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: ['src/csv.js'] }]); // exactly the requirement AC-1 can establish, with the file
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.audit.find((a) => a.id === 'R-2').outcome).toBe('satisfied');
    const g = await loadGraph(c);
    expect(evidenceStale(c.projectRoot, g.state.acs['AC-1'].evidence[0])).toEqual({ files: ['src/csv.js'] });
    expect(evidenceStale(c.projectRoot, g.state.acs['AC-3'].evidence[0])).toBeNull(); // the remaining dependency of R-1 keeps its proof
    expect(g.state.acs['AC-3'].status).toBe('verified');
    // re-proving only the invalidated link restores R-1; AC-3's record is retained, not redone
    await rec(c, 'AC-1', { ref: 'csv-core-rerun', files: ['src/csv.js'] });
    expect((await check(c)).verdict).toBe('closable');
    expect((await loadGraph(c)).state.acs['AC-3'].evidence.map((e) => e.ref)).toEqual(['csv-format']);
    // a genuinely remaining dependency (a requirement never proven) is retained by the same recheck
    await send(c, 'Add pagination to the audit table in the admin area.');
    const r2 = await check(c);
    expect(r2.verdict).toBe('not-closable');
    expect(r2.unverified.map((u) => u.id)).toEqual(['R-3']);
    expect(r2.stale).toEqual([]);
  });

  it('[b23D-320] a changed owner/scope input (task revision from owner steering) leaves other requirements\' proof usable, and foreign-owner receipts cannot disturb it', async () => {
    const c = await start();
    await rec(c, 'AC-1', { ref: 'csv', ...owned(c, 'T-1') });
    await rec(c, 'AC-2', { ref: 'audit', ...owned(c, 'T-2') });
    await send(c, STEER_CSV); // material input for T-1: its revision moves to 2
    const g0 = await loadGraph(c);
    expect(g0.state.tasks['T-1'].revision).toBe(2);
    expect(g0.state.tasks['T-2'].revision).toBeUndefined();
    // a receipt issued for another task / another mission is rejected by the owner check and changes nothing
    expect(await rec(c, 'AC-2', { ref: 'looks-similar', ...owned(c, 'T-1') })).toEqual({ ok: false, why: 'foreign-task' });
    expect(await rec(c, 'AC-2', { ref: 'other-mission', missionId: 'M-someone-else' })).toEqual({ ok: false, why: 'foreign-mission' });
    const g = await loadGraph(c);
    expect(g.state.acs['AC-2'].status).toBe('verified');
    expect(g.state.acs['AC-2'].evidence.map((e) => e.ref)).toEqual(['audit']);
    expect(evidenceStale(c.projectRoot, g.state.acs['AC-2'].evidence[0])).toBeNull();
    const r = await check(c);
    expect(r.audit.find((a) => a.id === 'R-2')).toMatchObject({ outcome: 'satisfied', results: [{ acId: 'AC-2', ref: 'audit', taskRevision: 1 }] });
    expect(r.unverified.map((u) => u.id)).toEqual(['R-1', 'R-3']); // only the steered requirement (and its new sibling) lost/lack proof
    expect(r.unverified.map((u) => u.id)).not.toContain('R-2');
  });

  it('[b23D-312] after a corrective change the owner/scope checks are re-run: replaying the old receipt does not revive it, a foreign receipt is rejected again, a rerun on the new revision does', async () => {
    const c = await start();
    await rec(c, 'AC-1', { ref: 'csv', ...owned(c, 'T-1') });
    await rec(c, 'AC-2', { ref: 'audit', ...owned(c, 'T-2') });
    await send(c, STEER_CSV);
    await rec(c, 'AC-3', { ref: 'semicolon-test', ...owned(c, 'T-3') }); // the steering's own requirement, proven on its own task
    // replay of the exact old receipt (proven on revision 1, task now revision 2): refused with its reason, never credited
    // again (b26/F1, V5-08:355: a bare replay after steering is not silently reported as verified); R-1 is still not satisfied
    expect(await rec(c, 'AC-1', { ref: 'csv', ...owned(c, 'T-1') })).toEqual({ ok: false, why: 'replayed-stale-evidence' });
    expect((await loadGraph(c)).state.acs['AC-1'].evidence).toHaveLength(1);
    let r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified.map((u) => u.id)).toEqual(['R-1']);
    // the owner check runs again on the recheck: another task's receipt is refused for AC-1
    expect(await rec(c, 'AC-1', { ref: 'borrowed', ...owned(c, 'T-2') })).toEqual({ ok: false, why: 'foreign-task' });
    expect((await loadGraph(c)).state.acs['AC-1'].rejected.at(-1)).toMatchObject({ reason: 'foreign-task', association: { taskId: 'T-1' } });
    // a genuine rerun on the current revision, bound to the right owner, is the only thing that restores R-1
    expect((await rec(c, 'AC-1', { ref: 'csv-rerun', ...owned(c, 'T-1', { taskRevision: 2 }) })).ok).toBe(true);
    r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.audit.find((a) => a.id === 'R-1').results).toEqual([{ acId: 'AC-1', kind: 'test', ref: 'csv-rerun', taskRevision: 2 }]);
  });

  it('[b23D-158] findings from unchanged evidence are reused across a source change and a prompt revision elsewhere, without a new proof event; the revised requirement is not reused', async () => {
    const c = await start();
    await rec(c, 'AC-1', { ref: 'csv', files: ['src/csv.js'] });
    await rec(c, 'AC-2', { ref: 'audit', files: ['src/audit.js'] });
    const before = (await check(c)).audit.find((a) => a.id === 'R-2');
    const ac2 = () => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'ac.update' && e.data?.id === 'AC-2').length;
    const nBefore = ac2();
    const evBefore = (await loadGraph(c)).state.acs['AC-2'].evidence;
    await send(c, 'what is the status of the export?'); // a prompt that revises nothing
    write(c, 'src/csv.js', 'changed'); // current source of the OTHER requirement changes
    await send(c, STEER_CSV); // prompt revision of T-1
    const r = await check(c);
    expect(r.audit.find((a) => a.id === 'R-2')).toEqual(before); // identical finding, reused
    expect(ac2()).toBe(nBefore); // no new proof was recorded for it
    expect((await loadGraph(c)).state.acs['AC-2'].evidence).toEqual(evBefore); // same record, same timestamp
    expect(r.unverified.map((u) => u.id)).toContain('R-1');
    expect(r.unverified.map((u) => u.id)).not.toContain('R-2');
    // counterfactual: a prompt revision that materially changes T-2 does NOT reuse its finding
    await send(c, STEER_AUDIT);
    const r2 = await check(c);
    expect(r2.audit.find((a) => a.id === 'R-2').outcome).not.toBe('satisfied');
    expect(r2.unverified.map((u) => u.id)).toContain('R-2');
  });
});

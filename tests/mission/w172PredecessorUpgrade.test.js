// @test-size medium
// V5-08 batch-8 (#219 #220 #42): the REAL v4.0.0 predecessor state (unfinished work: one verified task, one blocked, one pending)
// is upgraded by the current runtime through the CLI/hook entry points; findings are reused and references retained.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, seedV4, cli, V4_MID } from './w172RecoveryHarness.js';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { captureStep, sessionRestoreStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents, readActive, readJsonl } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const load = (root) => loadGraph({ projectRoot: root, missionId: V4_MID });
const capture = (root, prompt) => captureStep({ projectRoot: root, payload: { prompt, session_id: 'sess-new', ukit_harness: 'codex' }, config: { mission: { enabled: true } } });

describe('findings from unchanged predecessor evidence are reused', () => {
  // V5-08 #219 — the ordinary predecessor update path for mission state is a no-migration read: the v4.0.0 on-disk
  // format is loaded unchanged by the current runtime (schema compatibility: w83PredecessorSchema.test.js). If the
  // mission schema ever changes, this claim needs a real migration step and a migration test here.
  it('the predecessor verified evidence still satisfies R-1 after the upgrade without being re-run', async () => {
    const root = seedV4();
    const g = await load(root);
    expect(g.state.acs['AC-1'].evidence.map((e) => e.ref)).toEqual(['vitest tests/reports/export.test.js']);
    const cc = await cli(root, 'codex', 'close-check');
    expect(cc.out).toContain('not-closable (1/3 requirement(s) satisfied)');
    expect(cc.out).not.toContain('R-1:');
  });
  // V5-08 #219
  it('the reused finding is not duplicated when the same check is recorded again, and it survives new work being appended', async () => {
    const root = seedV4();
    const ledgerDir = path.join(root, '.ukit/storage/cache/exec-ledger');
    fs.mkdirSync(ledgerDir, { recursive: true });
    fs.writeFileSync(path.join(ledgerDir, 's.json'), JSON.stringify({ receipts: [{ kind: 'verification', command: 'vitest tests/reports/export.test.js', success: true, exitCode: 0 }] }));
    await cli(root, 'codex', 'verify', 'AC-1', 'test', 'vitest tests/reports/export.test.js');
    await capture(root, 'Also add an XLSX export to the reports page.');
    const g = await load(root);
    expect(g.state.acs['AC-1'].evidence).toHaveLength(1);
    expect(g.state.tasks['T-1'].status).toBe('verified');
  });
  // V5-08 #219
  it('the unfinished predecessor work is finished with one new check and closes without re-proving T-1', async () => {
    const root = seedV4();
    await cli(root, 'codex', 'verify', 'AC-2', 'test', 'true # vitest invoice pdf PASS', '--run');
    await cli(root, 'codex', 'verify', 'AC-3', 'test', 'true # vitest logo PASS', '--run');
    const cc = await cli(root, 'codex', 'close-check');
    expect(cc.out).toContain('mission close-check: closable');
    const g = await load(root);
    expect(g.state.acs['AC-1'].evidence).toHaveLength(1);
  });
  // internal graph API check (no product caller; not cited)
  it('a file the predecessor task owns that is edited after the upgrade invalidates only that finding, not the other ones', async () => {
    const root = seedV4();
    fs.mkdirSync(path.join(root, 'src/reports'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/reports/export.js'), 'x\n');
    const g = await load(root);
    expect(g.invalidateByPaths(['src/reports/export.js'])).toEqual(['T-1']);
    expect(g.state.tasks['T-2'].status).toBe('pending');
    expect(g.state.tasks['T-3'].status).toBe('pending');
  });
});

describe('requirement and scope references are retained while the predecessor state is changed', () => {
  // V5-08 #220
  it('requirement ids, source prompt ids, parent link and revisions are unchanged after a new prompt is captured', async () => {
    const root = seedV4();
    const before = await load(root);
    const refs = (g) => Object.values(g.state.reqs).slice(0, 3).map((r) => [r.id, r.promptId, r.parent ?? null, r.revisions.map((x) => x.promptId)]);
    const want = [['R-1', 'P-1', null, ['P-1']], ['R-2', 'P-1', null, ['P-1']], ['R-3', 'P-2', 'R-2', ['P-2']]];
    expect(refs(before)).toEqual(want);
    await capture(root, 'Also add an XLSX export to the reports page.');
    expect(refs(await load(root))).toEqual(want);
  });
  // V5-08 #220
  it('the RELATES_TO edge, the workstream and the task paths (scope) are retained', async () => {
    const root = seedV4();
    await capture(root, 'Also add an XLSX export to the reports page.');
    const g = await load(root);
    expect(g.state.edges).toContainEqual({ from: 'R-3', to: 'R-2', type: 'RELATES_TO', promptId: 'P-2' });
    expect(Object.keys(g.state.workstreams)).toEqual(['W-1']);
    expect(g.state.tasks['T-1'].paths).toEqual(['src/reports/export.js']);
    expect(g.state.tasks['T-3'].reqIds).toEqual(['R-3']);
  });
  // V5-08 #220
  it('the work-item binding (todo:csv -> T-1/R-1) and the blocker scope on T-2 stay attached', async () => {
    const root = seedV4();
    await cli(root, 'codex', 'verify', 'AC-3', 'test', 'true # vitest logo PASS', '--run');
    const g = await load(root);
    expect(g.getBinding('todo:csv')).toMatchObject({ taskId: 'T-1', reqIds: ['R-1'] });
    expect(g.state.blockers['T-2']).toMatchObject({ code: 'needs-owner', reason: 'logo asset missing' });
  });
  // V5-08 #220
  it('the restore of the upgraded state lists every requirement with its prompt id', async () => {
    const root = seedV4();
    const text = await sessionRestoreStep({ projectRoot: root, payload: { session_id: 'codex' } });
    expect(text).toContain('- R-1 (P-1) [active] Add CSV export to the reports page');
    expect(text).toContain('- R-3 (P-2) [active] Then make the invoice PDF include the company logo');
    expect(text).toContain('T-2 blocked [needs-owner]: logo asset missing');
  });
});

describe('canonical task store, journal and handoff entry points (#42)', () => {
  // V5-08 #42
  it('one capture writes the journal prompt, the event log entry, the graph task and the session binding that restore then reads', async () => {
    const root = seedV4();
    await capture(root, 'Also add an XLSX export to the reports page.');
    expect(listPrompts(root, V4_MID).map((p) => p.promptId)).toEqual(['P-1', 'P-2', 'P-3']);
    const ev = readEvents(root, V4_MID).filter((e) => e.kind === 'prompt');
    expect(ev.map((e) => e.ref.promptId)).toEqual(['P-1', 'P-2', 'P-3']);
    const g = await load(root);
    expect(Object.values(g.state.reqs).find((r) => r.promptId === 'P-3').text).toMatch(/XLSX/);
    expect(readActive(root).sessions['sess-new'].missionId).toBe(V4_MID);
    const text = await sessionRestoreStep({ projectRoot: root, payload: { session_id: 'sess-new' } });
    expect(text).toContain('XLSX export');
    expect(readJsonl(path.join(root, '.ukit/storage/mission', V4_MID, 'journal')).length).toBe(3);
  });
  // V5-08 #42
  it('the Codex CLI handoff entry (capture, checkpoint, restore) reaches the same canonical mission as the hook path', async () => {
    const root = seedV4();
    await cli(root, 'codex', 'capture', 'Also add an XLSX export to the reports page.');
    expect((await cli(root, 'codex', 'checkpoint')).out).toMatch(/checkpoint #\d+ saved/);
    const viaCli = await cli(root, 'codex', 'restore');
    const hook = await sessionRestoreStep({ projectRoot: root, payload: { session_id: 'codex' } }); // same canonical state: deduplicated pointer
    expect(viaCli.out).toContain(`[mission ${V4_MID}]`);
    expect(hook).toContain(`[mission ${V4_MID}] context unchanged since last restore`);
    expect(viaCli.out).toContain('XLSX export');
  });
});

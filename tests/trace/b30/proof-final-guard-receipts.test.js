// @test-size medium
// b30 lane proof (V5-09:438 / V5-10:415): the closure audit no longer rests final guard acceptance on a receipt whose
// text is free-form and carries NO run provenance. A receipt counts as acceptance evidence only when it is bound to a
// real run the mission can see: an executed-run binding (exit 0 from --run / the session execution ledger / a journaled
// verify.run of the same command on the current candidate), bound content hashes (--files), an origin (--job/--worktree),
// or a ref naming a run/job the mission actually recorded (dispatch id, plan job). A bare free-text receipt — or one
// citing provenance that does not exist in the graph — is refused with the precise reason; a bound one is accepted; and
// a bound receipt re-stales on a content change like any other evidence. Cases: 4.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mkRoot, cleanRoots, cliAs, missionOf } from '../b25/_e-helpers.js';
import { gitRepo } from '../b28/_p-helpers.js';
import { recordExecutionReceipt } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';
const PASSING = 'node -e "process.exit(0)"';
const MASTER = 'Implement the CSV exporter in src/export.js.\nAlso add the import dialog in src/import.js.\n';

const graphOf = (root) => loadGraph({ projectRoot: root, missionId: missionOf(root) });
const check = (root, sessionKey = 's1') => closureCheck({ projectRoot: root, missionId: missionOf(root), sessionKey });
const ledgerRun = (root, command) => recordExecutionReceipt({
  projectRoot: root,
  harness: 'claude-code',
  payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 's1', tool_input: { command }, tool_output: { output: 'ok', exitCode: 0 } },
});

describe('b30 proof: the closure audit refuses free-text receipts, accepts run-bound ones', () => {
  // V5-09:438 — the free-text hole b29 kept partial: `verify <AC> receipt "<free text>"` recorded a verified AC and the
  // audit accepted it with no run proof. The record still lands (a receipt is a claim), but the closure audit refuses.
  it('[proof-09-438] a free-text-only receipt is recorded but the closure audit refuses it with the precise reason; a receipt citing a job id that does not exist is refused too', async () => {
    const root = mkRoot();
    gitRepo(root);
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    const r = await cli('verify', 'AC-1', 'receipt', 'trust me: all final checks passed');
    expect(r.code).toBe(0); // recorded as a claim, never refused at the door
    expect(r.out).toContain('verified AC-1 by receipt');
    expect(r.out).toContain('carries no run provenance'); // named at the record
    let rep = await check(root);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.unverified).toEqual([
      { id: 'R-1', reason: 'receipt-without-run-proof' },
      { id: 'R-2', reason: 'unverified-ac' },
    ]);
    expect(rep.items).toContain('R-1: receipt evidence carries no run provenance (bind it: --files, --job on a recorded job, a recorded run ref or a verify-result sha) and verify again');
    expect(rep.audit.find((x) => x.id === 'R-1')).toMatchObject({ outcome: 'unverified', results: [] });
    expect(rep.audit.find((x) => x.id === 'R-2')).toMatchObject({ outcome: 'unverified', results: [] });
    // the claim cannot close: --close is refused while the receipt is the only proof
    const close = await cli('close-check', '--close');
    expect(close.code).toBe(1);
    expect(close.out).toContain('not-closable');
    expect(close.out).toContain('receipt evidence carries no run provenance');
    // a receipt that CITES provenance the graph does not store is refused the same way
    expect((await cli('verify', 'AC-1', 'receipt', 'job-404')).code).toBe(0);
    rep = await check(root);
    expect(rep.unverified[0]).toEqual({ id: 'R-1', reason: 'receipt-without-run-proof' });
    expect(rep.verdict).toBe('not-closable');
    const g = await graphOf(root);
    expect(g.state.acs['AC-1'].status).toBe('verified'); // recorded, but never accepted by the audit
  });

  it('[proof-09-438] a receipt bound to a real recorded run is accepted: a session-ledger run of the cited command, and a journaled verify.run of the same command on the current candidate', async () => {
    // ledger-backed: a real passing run of the exact command recorded in the session execution ledger
    const LEDGER_CMD = 'npx vitest run tests/a.test.js';
    const root = mkRoot();
    gitRepo(root);
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    expect((await ledgerRun(root, LEDGER_CMD)).committed).toBe(true);
    const v = await cli('verify', 'AC-1', 'receipt', LEDGER_CMD);
    expect(v.out).toContain('verified AC-1 by receipt');
    expect(v.out).not.toContain('carries no run provenance');
    const g = await graphOf(root);
    expect(g.state.acs['AC-1'].evidence[0].runBound).toMatchObject({ exitCode: 0, via: 'ledger:s1' });
    expect(g.state.acs['AC-1'].evidence[0].runBound.sha256).toBeUndefined(); // the ledger carries no output sha
    expect((await check(root)).audit.find((x) => x.id === 'R-1').outcome).toBe('satisfied');

    // journal-backed: the same command's journaled verify.run (passed, current candidate) binds the receipt
    const root2 = mkRoot();
    gitRepo(root2);
    const cli2 = cliAs(root2, 's1');
    fs.writeFileSync(path.join(root2, 'master.md'), MASTER);
    expect((await cli2('capture', '--master', 'master.md')).out).toContain('prompt captured');
    expect((await cli2('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    const vr = await cli2('verify', 'AC-2', 'receipt', PASSING);
    expect(vr.out).toContain('verified AC-2 by receipt');
    expect(vr.out).not.toContain('carries no run provenance');
    const g2 = await graphOf(root2);
    expect(g2.state.acs['AC-2'].evidence[0].runBound).toMatchObject({ exitCode: 0, via: 'journal' });
    expect(g2.state.acs['AC-2'].evidence[0].runBound.sha256).toMatch(/^[0-9a-f]{12}$/);
    const rep2 = await check(root2);
    expect(rep2.verdict).toBe('closable');
    expect(rep2.audit.find((x) => x.id === 'R-2').results[0]).toMatchObject({ acId: 'AC-2', kind: 'receipt' });
  });

  it('[proof-10-415] a receipt naming a run/job the mission actually recorded is accepted; the audit row links it, and an id with no recorded run stays refused', async () => {
    const root = mkRoot();
    gitRepo(root);
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    // a dispatch id the mission recorded (started AND settled, so no open job blocks closure)
    expect((await cli('dispatch', 'start', 'd1', 'work the exporter')).out).toContain('dispatch d1 on goal');
    expect((await cli('dispatch', 'end', 'd1', 'completed')).out).toContain('dispatch d1 completed');
    const v = await cli('verify', 'AC-1', 'receipt', 'd1');
    expect(v.out).toContain('verified AC-1 by receipt d1');
    expect(v.out).not.toContain('carries no run provenance');
    const rep = await check(root);
    expect(rep.unverified).toEqual([{ id: 'R-2', reason: 'unverified-ac' }]);
    expect(rep.audit.find((x) => x.id === 'R-1')).toMatchObject({ outcome: 'satisfied' });
    expect(rep.audit.find((x) => x.id === 'R-1').results[0]).toMatchObject({ acId: 'AC-1', kind: 'receipt', ref: 'd1' });
    // a similar-looking id that was never recorded carries no provenance: the audit refuses it
    expect((await cli('verify', 'AC-2', 'receipt', 'd1-ghost')).out).toContain('carries no run provenance');
    const rep2 = await check(root);
    expect(rep2.unverified).toEqual([
      { id: 'R-2', reason: 'receipt-without-run-proof' },
    ]);
    expect(rep2.verdict).toBe('not-closable');
  });

  // V5-10:415 — the preserved re-stale behaviour now also holds for receipts: a bound receipt re-stales on a content
  // change exactly like test evidence, and re-binding to the new content re-closes.
  it('[proof-10-415] a bound receipt re-stales on a content change and re-closes only when re-bound to the new content', async () => {
    const root = mkRoot();
    gitRepo(root);
    const cli = cliAs(root, 's1');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'export.js'), 'export const v1 = true;\n');
    expect((await cli('capture', 'implement the CSV exporter in src/export.js')).out).toContain('prompt captured');
    expect((await cli('verify', 'AC-1', 'receipt', 'reviewed on this content', '--files', 'src/export.js')).out).toContain('verified AC-1');
    let rep = await check(root);
    expect(rep.audit.find((x) => x.id === 'R-1').outcome).toBe('satisfied');
    // the content changes: the bound receipt goes stale like any other evidence
    fs.writeFileSync(path.join(root, 'src', 'export.js'), 'export const v2 = true;\n');
    rep = await check(root);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.stale).toEqual([{ id: 'R-1', files: ['src/export.js'] }]);
    expect(rep.audit.find((x) => x.id === 'R-1').outcome).toBe('stale');
    // re-binding a receipt to the NEW content re-closes
    expect((await cli('verify', 'AC-1', 'receipt', 'reviewed on the new content', '--files', 'src/export.js')).out).toContain('verified AC-1');
    rep = await check(root);
    expect(rep.stale).toEqual([]);
    expect(rep.audit.find((x) => x.id === 'R-1').outcome).toBe('satisfied');
    expect(rep.verdict).toBe('closable');
  });
});

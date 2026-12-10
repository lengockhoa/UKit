// @test-size medium
// V5-10 review disposition: findings are resolved or open on the candidate they were raised on, and the
// update/resume path (a fresh ledger read after an edit) keeps that binding. Fake codex (w62SolHarness).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeWorld, load, advice, item } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const rev = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w104rd';
let w; let tmp;
beforeEach(() => { w = makeWorld('w104rd'); tmp = w.tmp; journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text: 'Export every row.', origin: 'user' }); });
afterEach(() => { w.cleanup(); });
const ask = (q) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'review', question: q, ownerStop: () => false });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const edit = (t) => fs.writeFileSync(path.join(tmp, 'src/a.js'), t);

describe('V5-10 review disposition is bound to the right candidate', () => {
  // V5-10 #321
  // V5-10 #332
  it('a finding records the candidate it was raised on, a resolution stays on that candidate and an edit reopens it on the new one', async () => {
    advice([item('Exporter drops the last row')]);
    const r = await ask('rows kept?');
    const id = r.items[0].id;
    const first = ledger().findings[0];
    expect(first.binding.rev).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    expect(adv.markFindings(tmp, SID, 'session', [id], 'resolved', 'fixed')).toBe(1);
    expect(ledger().findings[0]).toMatchObject({ status: 'resolved' });

    edit('export const a = 2;\n');
    advice([item('Exporter drops the last row')]);
    await ask('still dropping rows?');
    const after = ledger().findings[0];
    expect(after).toMatchObject({ id, status: 'open', reopenCause: 'candidate-changed' });
    expect(after.history.map((h) => h.event)).toEqual(['raised', 'resolved', 'reopened']);
    const revs = after.history.filter((h) => h.rev).map((h) => h.rev);
    expect(new Set(revs).size).toBe(2);
    expect(revs[0]).toBe(first.binding.rev);
  });

  // V5-10 #332
  it('the ledger read after a restart returns the same dispositions without any gateway call', async () => {
    advice([item('Importer ignores the header encoding'), item('Exporter drops the last row')]);
    const r = await ask('check');
    adv.markFindings(tmp, SID, 'session', [r.items[0].id], 'resolved', 'fixed');
    const calls = w.calls().length;
    const again = adv.readAdvisorLedger(tmp, SID, 'session');
    expect(again.findings.map((f) => f.status).sort()).toEqual(['open', 'resolved']);
    expect(w.calls()).toHaveLength(calls);
  });

  // V5-10 #321
  it('the advisor never turns an open finding into a missing gate and the required gate set stays empty', async () => {
    advice([item('Exporter drops the last row', 'critical')]);
    await ask('check');
    expect(ledger().findings[0].status).toBe('open');
    const o = rev.solObligations(tmp, SID);
    expect(o.missing).toEqual([]);
    expect(o.active).toBe(false);
  });
});

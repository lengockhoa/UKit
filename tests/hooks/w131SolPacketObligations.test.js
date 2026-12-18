// @test-size medium
// V5-01 sol and verification packet obligations: the primary agent owns corrections and proof, supported input and
// failure semantics hold, in-flight work is attributable, the call record carries trigger/input/return/side effects,
// unobservable parts have a clear status, validation precedes downstream effects, decisions bind to the candidate.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeWorld, load, advice, item } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w131sol';
let w; let tmp;
beforeEach(() => { w = makeWorld('w131sol'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = (sid = SID) => adv.readAdvisorLedger(tmp, sid, 'session');
const edit = (txt) => fs.writeFileSync(path.join(tmp, 'src/a.js'), txt);
const packet = (i) => w.calls()[i].input;

describe('sol packet obligations', () => {
  // V5-01 #203
  it('the primary agent keeps responsibility: sol runs read-only, states it never approves, and only the primary can resolve a finding', async () => {
    await say('Export rows.');
    advice([item('Header row missing')]);
    const r = await ask();
    const call = w.calls()[0];
    expect(call.argv.slice(call.argv.indexOf('--sandbox'), call.argv.indexOf('--sandbox') + 2)).toEqual(['--sandbox', 'read-only']);
    expect(call.input).toContain('never approves completion');
    expect(call.input).toContain('The primary agent makes the final decision');
    expect(r.items[0].id).toMatch(/^F-/);
    // asking again with a changed question does not close the finding; only the primary's --resolve does
    await ask({ question: 'again?' });
    expect(ledger().findings.find((f) => f.id === r.items[0].id).status).toBe('open');
    await ask({ question: '', resolve: [r.items[0].id], note: 'added header' });
    const f = ledger().findings.find((x) => x.id === r.items[0].id);
    expect(f.status).toBe('resolved');
    expect(f.note).toBe('added header');
  });

  // V5-01 #210
  it('supported input and failure semantics survive: usage errors, bad stage, recursion refusal and quota are distinct, none is approval', async () => {
    expect(await ask({ question: '   ' })).toMatchObject({ status: 'usage' });
    expect(await ask({ stage: 'nonsense' })).toMatchObject({ status: 'usage' });
    expect(await ask({ env: { ...process.env, UKIT_SOL_ADVISOR: '1' } })).toMatchObject({ status: 'failed', reason: 'recursive-call-refused' });
    expect(w.calls()).toHaveLength(0);
    process.env.FAKE_MODE = 'quota';
    const q = await ask();
    expect(q).toMatchObject({ status: 'unavailable', unavailableReason: 'quota' });
    expect(adv.renderAdvice(q)).toContain('NOT approval');
  });

  // V5-01 #212
  it('an in-flight call stays attributable to its session, stage and revision, and a second ask is refused naming that call', async () => {
    await say('Export rows.');
    await ask({ question: 'first' });
    const done = ledger().calls[0];
    const file = adv.advisorStateFile(tmp, SID);
    const st = JSON.parse(fs.readFileSync(file, 'utf8'));
    st.advisor.session.calls[0].status = 'running';
    st.advisor.session.calls[0].pid = process.pid;
    fs.writeFileSync(file, JSON.stringify(st));
    const before = w.calls().length;
    const busy = await ask({ question: 'second' });
    expect(busy.status).toBe('busy');
    expect(busy.reason).toContain(done.id);
    expect(w.calls()).toHaveLength(before);
    const running = ledger().calls[0];
    expect(running).toMatchObject({ id: done.id, stage: 'implementation', rev: done.rev, promptRevs: ['P-1'] });
    // another controller (session) is not blocked by this call
    const other = await adv.runAdvise({ projectRoot: tmp, sessionId: 'sess-other-w131', stage: 'implementation', question: 'mine', ownerStop: () => false });
    expect(other.status).toBe('done');
  });

  // V5-01 #213
  it('the call record keeps the trigger, input representation, return value and side effects', async () => {
    await say('Export rows.');
    edit('export const a = 9;\n');
    advice([item('Edge case missing')]);
    const r = await ask({ stage: 'testing', question: 'Do tests cover it?', evidenceText: 'vitest: 3 passed' });
    const c = ledger().calls[0];
    expect(c).toMatchObject({ stage: 'testing', question: 'Do tests cover it?', status: 'done', assessment: 'adjust' });
    expect(c.bytes).toBe(r.contextBytes);
    expect(c.requestHash).toMatch(/^[0-9a-f]{16}$/);
    expect(c.result.items[0].id).toBe(r.items[0].id);
    expect(packet(0)).toContain('vitest: 3 passed');
    const l = ledger();
    expect(l.findings.map((f) => f.id)).toEqual([r.items[0].id]);
    expect(l.findings[0].history[0]).toMatchObject({ event: 'raised', callId: c.id });
    expect(l.attempts).toBe(1);
  });

  // V5-01 #217
  it('parts sol cannot observe carry a clear status: withheld sensitive evidence and files, unavailable reviewer with a reason', async () => {
    await say('Export rows.');
    fs.writeFileSync(path.join(tmp, '.env'), 'API_KEY=abc123\n');
    await ask({ evidenceText: 'curl -H "Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz0123456789"', files: ['.env'] });
    const p = packet(0);
    expect(p).toContain('[evidence withheld: sensitive content detected]');
    expect(p).not.toContain('sk-abcdefghij');
    expect(p).toContain('skipped: .env');
    expect(p).not.toContain('abc123');
    process.env.FAKE_MODE = 'quota';
    const q = await ask({ question: 'new question after quota' });
    expect(q.status).toBe('unavailable');
    expect(q.unavailableReason).toBe('quota');
  });

  // V5-01 #218
  it('validation happens before the downstream effect: a malformed answer records no finding, sensitive input never reaches the model', async () => {
    await say('Export rows.');
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'on-track', items: 'nope' });
    const bad = await ask();
    expect(bad).toMatchObject({ status: 'failed' });
    expect(bad.reason).toContain('malformed');
    expect(ledger().findings).toEqual([]);
    expect(ledger().calls[0]).toMatchObject({ status: 'failed', reason: 'malformed' });
    advice([item('x')]);
    await ask({ question: 'with secret', planText: 'use token ghp_abcdefghijklmnopqrstuvwxyz0123456789' });
    expect(packet(1)).toContain('[plan withheld: sensitive content detected]');
    expect(packet(1)).not.toContain('ghp_abcdefghij');
  });

  // V5-01 #215
  it('a finding is bound to the candidate and requirement revision: after either changes it is marked stale, not current', async () => {
    await say('Export rows.');
    advice([item('Header row missing')]);
    await ask({ question: 'first' });
    const raised = ledger().calls[0].rev;
    const f0 = ledger().findings[0];
    expect(f0.binding.rev).toBe(raised);
    expect(f0.binding.promptRevs).toEqual(['P-1']);
    edit('export const a = 5;\n');
    await say('Also export headers.');
    await ask({ question: 'second' });
    const now = ledger().calls[1].rev;
    expect(now).not.toBe(raised);
    expect(packet(1)).toContain(`raised on ${raised}, current ${now}: re-check — not a current finding`);
    expect(w.calls()).toHaveLength(2); // changed candidate defeated the cached answer
  });
});

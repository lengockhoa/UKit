// @test-size medium
// V5-07 wave-8 proofs: when the advisor is consulted, focused versus full review, and what one call records.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeWorld, load, advice, item } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const rev = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w85t';
let w; let tmp;
beforeEach(() => { w = makeWorld('w85t'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });
const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionId: SID, sessionKey: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const edit = (txt, f = 'src/a.js') => fs.writeFileSync(path.join(tmp, f), txt);

describe('advisor consulted at a changed candidate or a new question, not on every call', () => {
  // V5-07 #82 #291
  it('the same question on an unchanged candidate reuses the answer, a changed candidate makes a new model call', async () => {
    await say('Goal.');
    await ask();
    const again = await ask();
    expect(again.cached).toBe(true);
    expect(w.calls()).toHaveLength(1);
    edit('export const a = 2;\n');
    const changed = await ask();
    expect(changed.cached).toBeUndefined();
    expect(w.calls()).toHaveLength(2);
  });

  // V5-07 #291
  it('a new owner prompt before final integration invalidates the cached answer', async () => {
    await say('Goal.');
    await ask();
    await say('Also keep the header row.');
    const r = await ask();
    expect(r.cached).toBeUndefined();
    expect(w.calls()).toHaveLength(2);
    expect(w.calls()[1].input).toContain('Also keep the header row.');
  });

  // V5-07 #82 #283
  it('a design-stage question is sent with its stage, so the reviewer sees at which decision point it was consulted', async () => {
    await say('Goal.');
    await ask({ stage: 'planning', question: 'Should the cache be per session or global?' });
    const input = w.calls()[0].input;
    expect(input).toMatch(/Stage: planning/);
    expect(input).toContain('Should the cache be per session or global?');
    expect(ledger().calls[0].stage).toBe('planning');
  });

  // V5-07 #82
  it('an unknown stage is refused with the stage list and makes no model call', async () => {
    const r = await ask({ stage: 'whenever' });
    expect(r).toMatchObject({ status: 'usage', reason: expect.stringContaining('understanding|planning|implementation|debugging|testing|completion|review') });
    expect(w.calls()).toEqual([]);
  });
});

describe('focused critique versus full required review', () => {
  // V5-07 #86
  it('a bounded question with one named file supplies that file and no other tracked file content', async () => {
    fs.writeFileSync(path.join(tmp, 'src/other.js'), 'export const OTHER_SECRET_MARKER = 1;\n');
    execFileSync('git', ['add', '-A'], { cwd: tmp }); execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'other'], { cwd: tmp });
    await say('Goal.');
    await ask({ question: 'Is the loop bound right?', files: ['src/a.js'] });
    const input = w.calls()[0].input;
    expect(input).toContain('### src/a.js');
    expect(input).toContain('export const a = 1;');
    expect(input).not.toContain('OTHER_SECRET_MARKER');
  });

  // V5-07 #86 #246
  it('a named file outside the repository or a sensitive one is withheld from the packet', async () => {
    fs.writeFileSync(path.join(tmp, '.env'), 'API_TOKEN=abc123hidden\n');
    await say('Goal.');
    await ask({ files: ['.env', '../outside.txt', 'src/a.js'] });
    const input = w.calls()[0].input;
    expect(input).not.toContain('abc123hidden');
    expect(input).not.toContain('outside.txt\n');
    expect(input).toContain('### src/a.js');
  });

  // V5-07 #86
  it('asking about a different file set is a different question and is not served from the cache', async () => {
    fs.writeFileSync(path.join(tmp, 'src/b.js'), 'export const b = 1;\n');
    await say('Goal.');
    await ask({ files: ['src/a.js'] });
    const r = await ask({ files: ['src/b.js'] });
    expect(r.cached).toBeUndefined();
    expect(w.calls()[1].input).toContain('### src/b.js');
  });

  // V5-07 #87
  it('advisor calls never satisfy the required review: both approvals stay in wouldMiss after a done advisor call', async () => {
    await say('Goal.');
    await ask();
    const f = rev.solStateFile(tmp, SID);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-sol-review/1', sessionId: SID, activeTaskId: 't1', tasks: { t1: { goal: 'g', plan: null, final: null, jobs: [], cancelled: false } } }));
    expect(ledger().calls[0].status).toBe('done');
    expect(rev.solObligations(tmp, SID, 't1').wouldMiss).toEqual(['sol-review-plan-approval', 'sol-review-final-approval']);
  });

  // V5-07 #87
  it('the advisor request states it is not the required completion review', async () => {
    await say('Goal.');
    await ask();
    expect(w.calls()[0].input).toMatch(/not the independently required completion review and never approves completion/);
  });
});

describe('what one advisor call records', () => {
  // V5-07 #213 #299
  it('the ledger call keeps the trigger stage, the question, the input size, the candidate revision and the status', async () => {
    await say('Goal.');
    advice([item('Exporter drops the last row')]);
    const r = await ask({ question: 'Does the exporter keep every row?', stage: 'testing' });
    const c = ledger().calls.find((x) => x.id === r.callId);
    expect(c).toMatchObject({ stage: 'testing', question: 'Does the exporter keep every row?', status: 'done' });
    expect(c.bytes).toBeGreaterThan(500);
    expect(c.rev).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    expect(c.requestHash).toMatch(/^[0-9a-f]{16}$/);
  });

  // V5-07 #213
  it('the return value carries the assessment and the findings, and the cached repeat returns the same value', async () => {
    await say('Goal.');
    advice([item('Exporter drops the last row')], 'adjust');
    const first = await ask();
    const again = await ask();
    expect(first).toMatchObject({ status: 'done', assessment: 'adjust' });
    expect(again.items).toEqual(first.items);
    expect(again.callId).toBe(first.callId);
  });

  // V5-07 #213
  it('the side effects of a call are bounded to the ledger: no tracked file of the project is changed', async () => {
    await say('Goal.');
    const before = execFileSync('git', ['status', '--porcelain', '--', 'src'], { cwd: tmp, encoding: 'utf8' });
    await ask();
    expect(execFileSync('git', ['status', '--porcelain', '--', 'src'], { cwd: tmp, encoding: 'utf8' })).toBe(before);
    expect(fs.readFileSync(path.join(tmp, 'src/a.js'), 'utf8')).toBe('export const a = 1;\n');
  });

  // V5-07 #207 #74
  it('the shared packet builder supplies the project rules, the owner prompts and the diff of the exact candidate', async () => {
    await say('Export every row to CSV.');
    edit('export const a = 1; // CHANGED-MARK\n');
    await ask();
    const input = w.calls()[0].input;
    expect(input).toContain('Use yarn.');
    expect(input).toContain('Export every row to CSV.');
    expect(input).toContain('CHANGED-MARK');
  });
});

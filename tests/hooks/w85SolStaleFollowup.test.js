// @test-size medium
// V5-07 wave-8 proofs: stale candidates, targeted follow-up, capability change, concurrency and hand-off of the Sol advisor.
// Fake codex on PATH (w62SolHarness); every case runs in its own temp repo.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeWorld, load, advice, item, RT } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w85s';
const CLI = path.join(RT, 'sol-review.mjs');
let w; let tmp;
beforeEach(() => { w = makeWorld('w85s'); tmp = w.tmp; });
afterEach(() => { delete process.env.UKIT_SOL_ADVISOR_LOCK_WAIT_MS; w.cleanup(); });

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const find = (id) => ledger().findings.find((f) => f.id === id);
const edit = (txt) => fs.writeFileSync(path.join(tmp, 'src/a.js'), txt);
const cli = (args, env = {}) => {
  const e = { ...process.env, CLAUDE_CODE_SESSION_ID: SID, UKIT_HARNESS: 'claude', ...env };
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', tmp], { env: e, encoding: 'utf8', timeout: 30000 });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* not json */ }
  return { ...r, json };
};

describe('changed scope reopens only the affected findings', () => {
  // V5-07 #360 #354
  it('after a candidate change only the re-raised resolved finding reopens, the other resolved finding stays resolved', async () => {
    await say('Build the exporter.');
    advice([item('Missing null check in exporter'), item('Unbounded retry loop in uploader')]);
    const r1 = await ask();
    const [a, b] = r1.items.map((i) => i.id);
    await ask({ question: 'fixed both', resolve: [a, b] });
    expect(find(a).status).toBe('resolved');
    edit('export const a = 2;\n');
    advice([item('Missing null check in exporter')]);
    const r2 = await ask({ question: 'Changed exporter, check again' });
    expect(r2.items).toEqual([expect.objectContaining({ id: a, reopenCause: 'candidate-changed' })]);
    expect(find(a)).toMatchObject({ status: 'open', reopenCause: 'candidate-changed' });
    expect(find(b).status).toBe('resolved');
    const last = find(a).history.at(-1);
    expect(last).toMatchObject({ event: 'reopened', cause: 'candidate-changed', callId: r2.callId });
    expect(last.rev).not.toBe(find(a).history[0].rev);
  });

  // V5-07 #314 #337
  it('a requirement change reopens a resolved finding; with prompts and candidate unchanged the same finding is dropped as already resolved', async () => {
    await say('Build the exporter.');
    advice([item('Missing null check in exporter')]);
    const id = (await ask()).items[0].id;
    await ask({ question: 'fixed', resolve: [id] });
    const same = await ask({ question: 'Look again' });
    expect(same.items).toEqual([]);
    expect(same.dropped).toEqual([expect.objectContaining({ id, reason: 'already-resolved' })]);
    await say('Also support CSV output.');
    const re = await ask({ question: 'Requirement changed, look again' });
    expect(re.items).toEqual([expect.objectContaining({ id, reopenCause: 'requirement-changed' })]);
    expect(find(id).status).toBe('open');
  });

  // V5-07 #344
  it('the impacted finding stays open after reopening until the primary records a decision, and the reply names the next command', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    const id = (await ask()).items[0].id;
    await ask({ question: 'fixed', resolve: [id] });
    edit('export const a = 3;\n');
    const r = await ask({ question: 'After change' });
    expect(find(id).status).toBe('open');
    delete process.env.FAKE_ADVICE;
    await ask({ question: 'unrelated follow-up' });
    expect(find(id).status).toBe('open');
    expect(adv.renderAdvice(r)).toMatch(new RegExp(`- ${id} CONCERN[\\s\\S]*--resolve <ids>`));
  });
});

describe('targeted follow-up on the changed behaviour', () => {
  // V5-07 #346 #448
  it('the follow-up packet carries the new diff and marks the earlier finding with its old and current revision for re-check', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    const id = (await ask()).items[0].id;
    const oldRev = find(id).binding.rev;
    edit('export const a = 4; // CHANGED-LINE\n');
    delete process.env.FAKE_ADVICE;
    await ask({ question: 'Check only the changed exporter', files: ['src/a.js'] });
    const input = w.calls()[1].input;
    expect(input).toContain('CHANGED-LINE');
    expect(input).toMatch(/FILES THE PRIMARY AGENT POINTED AT[\s\S]*src\/a\.js/);
    const cur = input.match(/^rev: (\S+)$/m)[1];
    expect(cur).not.toBe(oldRev);
    expect(input).toContain(`${id} [concern] (raised on ${oldRev}, current ${cur}: re-check`);
    expect(find(id).binding.rev).toBe(oldRev);
  });

  // V5-07 #358 #289 #335
  it('a cached answer is reused only on the unchanged candidate; after a corrective change the same question makes a new call', async () => {
    await say('Goal.');
    const r1 = await ask();
    const r2 = await ask();
    expect(r2).toMatchObject({ cached: true, callId: r1.callId });
    expect(w.calls()).toHaveLength(1);
    edit('export const a = 5;\n');
    const r3 = await ask();
    expect(r3.cached).toBeUndefined();
    expect(r3.callId).not.toBe(r1.callId);
    expect(w.calls()).toHaveLength(2);
    expect(adv.renderAdvice(r3)).toMatch(/not the independently required review\/completion gate/);
  });

  // V5-07 #297
  it('a dismissal with its evidence note stays valid after the candidate changes and the same concern is not reopened', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    const id = (await ask()).items[0].id;
    await ask({ question: 'not applicable', dismiss: [id], note: 'input is validated upstream by schema' });
    edit('export const a = 6;\n');
    const r = await ask({ question: 'after change' });
    expect(r.items).toEqual([]);
    expect(r.dropped).toEqual([expect.objectContaining({ id, reason: 'already-raised' })]);
    expect(find(id)).toMatchObject({ status: 'dismissed', note: 'input is validated upstream by schema' });
    expect(w.calls()[1].input).toMatch(new RegExp(`${id} \\[concern\\].*REJECTED by primary with evidence: input is validated upstream by schema`));
  });
});

describe('records and capability change', () => {
  // V5-07 #152 #91
  it('each call records its trigger stage, scrubbed question, bound revision, return value and the finding side effect', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    const r = await ask({ stage: 'testing', question: 'Do the tests cover null input?' });
    const c = ledger().calls.find((x) => x.id === r.callId);
    expect(c).toMatchObject({ stage: 'testing', question: 'Do the tests cover null input?', status: 'done', assessment: 'adjust', promptRevs: ['P-1'] });
    expect(c.rev).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    expect(c.result.items[0].id).toBe(r.items[0].id);
    expect(Number.isFinite(c.ms)).toBe(true);
    expect(find(r.items[0].id).history[0]).toMatchObject({ event: 'raised', callId: r.callId, rev: c.rev });
  });

  // V5-07 #172 #233 #111 #357
  it('the codex CLI disappearing between calls gives unavailable no-cli, records the failure and keeps earlier findings untouched', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    const id = (await ask()).items[0].id;
    const before = JSON.stringify(find(id));
    const r = await ask({ question: 'second look', env: { ...process.env, PATH: path.join(tmp, 'no-such-bin') } });
    expect(r).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli' });
    expect(r.items).toBeUndefined();
    expect(ledger().calls.at(-1)).toMatchObject({ status: 'failed', reason: 'codex-unavailable' });
    expect(JSON.stringify(find(id))).toBe(before);
    expect(adv.renderAdvice(r)).toMatch(/unavailable \[no-cli\].*This is NOT approval/);
  });

  // V5-07 #136 #75
  it('a held ledger lock makes a concurrent resolve skip and a new call refuse as busy; after release the decision applies', async () => {
    await say('Goal.');
    advice([item('Missing null check in exporter')]);
    const id = (await ask()).items[0].id;
    const lock = `${adv.advisorStateFile(tmp, SID)}.lock`;
    fs.writeFileSync(lock, '');
    process.env.UKIT_SOL_ADVISOR_LOCK_WAIT_MS = '150';
    expect(adv.markFindings(tmp, SID, 'session', [id], 'resolved', 'n')).toBe(0);
    expect(find(id).status).toBe('open');
    const busy = await ask({ question: 'parallel question' });
    expect(busy).toMatchObject({ status: 'busy', reason: expect.stringMatching(/locked by another call/) });
    expect(w.calls()).toHaveLength(1);
    fs.rmSync(lock);
    expect(adv.markFindings(tmp, SID, 'session', [id], 'resolved', 'n')).toBe(1);
    expect(find(id).status).toBe('resolved');
  });
});

describe('hand-off to the next caller through the real CLI', () => {
  // V5-07 #108 #139
  it('a later CLI process gets the finding ids, records its decision, and a missing CLI is handed off as an exact prerequisite code', () => {
    advice([item('Missing null check in parse')]);
    const r1 = cli(['advise', '--question', 'Is parse safe?', '--json']);
    expect(r1.status).toBe(0);
    const id = r1.json.items[0].id;
    const r2 = cli(['advise', '--resolve', id, '--note', 'added guard and test']);
    expect(r2.status).toBe(0);
    expect(r2.stdout).toMatch(/Recorded \(findings updated, no advice requested\)/);
    expect(find(id)).toMatchObject({ status: 'resolved', note: 'added guard and test' });
    delete process.env.FAKE_ADVICE;
    const r3 = cli(['advise', '--question', 'Anything else?', '--json']);
    expect(w.calls().at(-1).input).toMatch(new RegExp(`${id} \\[concern, RESOLVED\\].*added guard and test`));
    expect(r3.status).toBe(0);
    const r4 = cli(['advise', '--question', 'One more', '--json'], { PATH: '/usr/bin:/bin' });
    expect(r4.status).toBe(3);
    expect(r4.json).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli' });
  });
});

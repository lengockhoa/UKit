// V5-07 wave-6 proofs: missing reviewer, bounded recovery, attempt counts, preflight prerequisites, timing. Fake codex on PATH.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeWorld, load, advice, item } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const sol = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w62r';
let w; let tmp;
beforeEach(() => { w = makeWorld('rec'); tmp = w.tmp; });
afterEach(() => w.cleanup());

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = () => adv.readAdvisorLedger(tmp, SID, 'session');
const setCfg = (c) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: c })); };

describe('missing reviewer and bounded recovery', () => {
  // V5-07 #164 #364 #361
  it('an unavailable reviewer is never an approval: status unavailable with a reason code and no verdict or items', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    const r = await ask();
    expect(r.status).toBe('unavailable');
    expect(r.unavailableReason).toBe('quota');
    expect(r.items).toBeUndefined();
    expect(r.assessment).toBeUndefined();
    const text = adv.renderAdvice(r);
    expect(text).toMatch(/unavailable \[quota\]/);
    expect(text).toMatch(/This is NOT approval/);
    expect(ledger().calls[0]).toMatchObject({ status: 'failed', reason: 'quota' });
  });

  // V5-07 #163 #209 #148
  it('recovery is bounded: three failures pause the advisor for a cooldown, and the paused result names the last failure', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    for (let i = 0; i < 3; i++) await ask({ question: `try ${i}` });
    expect(w.calls()).toHaveLength(3);
    const paused = await ask({ question: 'try 4' });
    expect(paused.status).toBe('unavailable');
    expect(paused.reason).toMatch(/failed 3 times in a row \(last: quota\)/);
    expect(w.calls()).toHaveLength(3); // no fourth model call during the cooldown
  });

  // V5-07 #163
  it('a later successful call after one failure completes normally (the failure is not sticky)', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    expect((await ask({ question: 'q1' })).status).toBe('unavailable');
    delete process.env.FAKE_MODE;
    const ok = await ask({ question: 'q2' });
    expect(ok.status).toBe('done');
    expect(ledger().calls.map((c) => c.status)).toEqual(['failed', 'done']);
  });

  // V5-07 #367
  it('records attempt counts including failed calls, and refuses beyond the per-task budget', async () => {
    await say('Goal.');
    setCfg({ advisor: { maxCallsPerTask: 2 } });
    process.env.FAKE_MODE = 'quota';
    await ask({ question: 'a' });
    delete process.env.FAKE_MODE;
    await ask({ question: 'b' });
    expect(ledger().attempts).toBe(2);
    const over = await ask({ question: 'c' });
    expect(over.status).toBe('failed');
    expect(over.reason).toMatch(/call budget reached \(2 attempts per task/);
    expect(w.calls()).toHaveLength(2);
  });

  // V5-07 #85 #365
  it('while a review call is in flight a duplicate is refused as busy and independent work still completes', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'slow';
    const first = ask({ question: 'slow one' });
    // condition wait: the fake codex logs its call before it starts its slow finish, so the first call is in flight
    for (let i = 0; i < 400 && w.calls().length === 0; i += 1) await new Promise((r) => setImmediate(r));
    const dup = await ask({ question: 'duplicate' });
    expect(dup.status).toBe('busy');
    // independent verification during the wait: a non-Sol check on the same tree completes immediately
    expect(fs.readFileSync(path.join(tmp, 'src/a.js'), 'utf8')).toContain('a = 1');
    expect((await first).status).toBe('done');
    expect(w.calls()).toHaveLength(1);
  });

  // V5-07 #164
  it('a mandatory plan or final review stays outstanding in wouldMiss while the reviewer is unavailable', () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    const o = sol.solObligations(tmp, SID, 'T1', { fingerprint: 'fp' });
    expect(o.wouldMiss).toEqual(['sol-review-plan-approval', 'sol-review-final-approval']);
    expect(o.missing).toEqual([]);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });
});

describe('preflight names the exact prerequisite instead of recording a pass', () => {
  const fakeSpawn = (script) => async (cmd, args) => {
    const key = args.join(' ');
    const hit = script.find(([m]) => key.startsWith(m));
    return { stdout: '', stderr: '', error: null, timedOut: false, status: 0, ...(hit ? hit[1] : {}) };
  };
  const HELP = { stdout: '--output-schema --sandbox' };
  const run = (script, env = {}) => sol.preflight({ projectRoot: tmp, env: { ...process.env, CODEX_HOME: path.join(tmp, 'codexhome'), UKIT_HARNESS: 'claude', ...env }, spawn: fakeSpawn(script), probe: false });

  // V5-07 #250 #273 #296
  it('each missing prerequisite yields its own code and an instruction, never ok', async () => {
    const missing = await run([['--version', { status: 1, error: new Error('x') }]]);
    expect(missing).toMatchObject({ ok: false, code: 'codex-cli-missing' });
    expect(missing.message).toMatch(/Cài Codex/);
    const old = await run([['--version', {}], ['exec --help', { stdout: 'no flags' }]]);
    expect(old).toMatchObject({ ok: false, code: 'codex-cli-unsupported' });
    const noauth = await run([['--version', {}], ['exec --help', HELP], ['login status', { status: 1 }]]);
    expect(noauth).toMatchObject({ ok: false, code: 'unauthenticated' });
    expect(noauth.message).toMatch(/codex login/);
    const noAlias = await run([['--version', {}], ['exec --help', HELP], ['login status', {}]]);
    expect(noAlias).toMatchObject({ ok: false, code: 'alias-missing', details: { alias: 'unic-sol' } });
  });

  // V5-07 #47 #42 #247
  it('present is not enough: with the alias configured the preflight is ok and records the reviewer alias and observed host model', async () => {
    fs.mkdirSync(path.join(tmp, 'codexhome'));
    fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), '[models.unic-sol]\nname = "x"\n');
    const ok = await run([['--version', {}], ['exec --help', HELP], ['login status', {}]]);
    expect(ok).toMatchObject({ ok: true, code: 'ok', details: { reviewerModel: 'unic-sol', effort: 'high', mainModel: 'unknown' } });
  });

  // V5-07 #194
  it('platform and host differences are preserved: omp and codex hosts are told sol-review runs only in Claude Code', async () => {
    for (const h of ['omp', 'codex']) {
      const r = await run([], { UKIT_HARNESS: h });
      expect(r).toMatchObject({ ok: false, code: 'not-claude-code' });
      expect(r.message).toMatch(/chỉ chạy trong Claude Code/);
    }
  });

  // V5-07 #95 #156 #217
  it('a hung codex probe is reported as a gateway error with a reason, not left unobserved', async () => {
    const r = await run([['--version', { timedOut: true }]]);
    expect(r).toMatchObject({ ok: false, code: 'gateway-error' });
    expect(r.message).toMatch(/codex --version/);
  });
});

describe('elapsed time and reviewer state come from persisted state', () => {
  // V5-07 #222 #421
  it('review time is the sum of recorded call durations and open findings are reported as unknown remediation', async () => {
    await say('Goal.');
    advice([item('Unsafe path join')]);
    await ask();
    const s = adv._readAdvisorStateForTest(tmp, SID);
    const t = sol.computeSolTiming(s);
    expect(t.rounds).toHaveLength(1);
    expect(t.rounds[0]).toMatchObject({ phase: 'implementation', status: 'done' });
    expect(t.reviewMs).toBe(s.advisor.session.calls[0].ms);
    expect(t.remediationMs).toBeNull();
    expect(t.unknown.openFindings).toBe(1);
  });

  // V5-07 #380 #334
  it('reviewerStatus names the unavailable reason and the next action when the reviewer failed', () => {
    const s = { activeTaskId: 'T', tasks: { T: { jobs: [{ id: 'j', phase: 'plan', status: 'failed' }], plan: { reviewerUnavailable: { reason: 'exit-1: 429 Too Many Requests' } } } } };
    expect(sol.reviewerStatus(s)).toMatchObject({ state: 'unavailable', nextAction: expect.stringMatching(/unavailable \(quota\): continue with your own verification/) });
  });
});

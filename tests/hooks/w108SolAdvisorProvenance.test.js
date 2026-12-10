// @test-size medium
// V5-07 wave-10: Sol advisor packet provenance, bound decisions, engine-scoped ledger, unavailable/recovery status, timing, preflight.
// Fake codex on PATH (w62SolHarness); every case runs in its own temp repo.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeWorld, load, advice, item } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const sol = await load('sol-review.mjs');
const journal = await load('mission/journal.mjs');
const SID = 'sess-w108a';
let w; let tmp;
beforeEach(() => { w = makeWorld('w108a'); tmp = w.tmp; });
afterEach(() => { w.cleanup(); });

const say = (text) => journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const ledger = (sid = SID) => adv.readAdvisorLedger(tmp, sid, 'session');

describe('packet identity and bound provenance', () => {
  // V5-07 #261 #276 #488
  it('the packet shows the owner words, the exact candidate revision, worktree and advisor config', async () => {
    await say('Build the exporter with CSV support.');
    await ask();
    const input = w.calls()[0].input;
    expect(input).toContain('Build the exporter with CSV support.');
    expect(input).toMatch(/^rev: [0-9a-f]{8}\+[0-9a-f]{12}$/m);
    expect(input).toContain(`worktree: ${tmp}`);
    expect(input).toMatch(/advisor config: model=unic-sol effort=high/);
  });

  // V5-07 #69 #100 #191
  it('each recorded call keeps the packet revision and prompt revisions it was bound to', async () => {
    await say('Goal one.');
    await ask();
    const call = ledger().calls[0];
    expect(call.rev).toMatch(/^[0-9a-f]{8}\+[0-9a-f]{12}$/);
    expect(call.promptRevs.length).toBe(1);
    expect(w.calls()[0].input).toContain(`rev: ${call.rev}`);
  });

  // V5-07 #93 #215 #303 #347
  it('a finding is bound to candidate rev, prompt revisions and the call that raised it', async () => {
    await say('Goal one.');
    advice([item('Missing null check in exporter')]);
    const r = await ask();
    const f = ledger().findings[0];
    expect(f.id).toBe(r.items[0].id);
    expect(f.callId).toBe(r.callId);
    expect(f.binding.rev).toBe(ledger().calls[0].rev);
    expect(f.binding.promptRevs).toEqual(ledger().calls[0].promptRevs);
    expect(f.history[0]).toMatchObject({ event: 'raised', callId: r.callId, rev: f.binding.rev });
  });

  // V5-07 #90
  it('another engine with the same session id uses a distinct ledger and never sees these findings', async () => {
    await say('Goal one.');
    advice([item('Missing null check in exporter')]);
    await ask();
    expect(adv.ledgerKey('codex', SID)).not.toBe(adv.ledgerKey('claude', SID));
    expect(adv.ledgerKey('claude', SID)).toBe(SID);
    const other = adv.readAdvisorLedger(tmp, adv.ledgerKey('codex', SID), 'session');
    expect(other).toBeNull();
    expect(ledger().findings).toHaveLength(1);
  });
});

describe('unavailable reviewer stays visible and recoverable', () => {
  // V5-07 #273 #296 #156 #217 #334
  it('a quota failure is reported as unavailable with its code and an explicit not-approval note', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    const r = await ask();
    expect(r.status).toBe('unavailable');
    expect(r.unavailableReason).toBe('quota');
    expect(r.items).toBeUndefined();
    const text = adv.renderAdvice(r);
    expect(text).toMatch(/unavailable \[quota\]/);
    expect(text).toMatch(/NOT approval/);
    expect(ledger().calls[0]).toMatchObject({ status: 'failed', reason: 'quota' });
  });

  // V5-07 #148 #209
  it('after three failures the refusal names the exact instant a new call is admitted again', async () => {
    await say('Goal.');
    process.env.FAKE_MODE = 'quota';
    for (let i = 0; i < 3; i++) await ask({ question: `try ${i}` });
    const r = await ask({ question: 'try 4' });
    const last = ledger().calls.at(-1);
    expect(r.status).toBe('unavailable');
    expect(r.unavailableReason).toBe('quota');
    expect(r.retryAt).toBe(new Date(Date.parse(last.at) + 10 * 60 * 1000).toISOString());
    expect(r.reason).toContain(r.retryAt);
    expect(w.calls()).toHaveLength(3);
  });
});

describe('elapsed time and reviewer status come only from persisted state', () => {
  // V5-07 #222 #260 #435
  it('review and remediation time are summed from recorded spans and never invented for unknown ones', () => {
    const s = { tasks: {}, advisor: { session: { calls: [
      { id: 'c1', stage: 'implementation', status: 'done', at: '2026-01-01T00:00:00Z', ms: 1500 },
      { id: 'c2', stage: 'testing', status: 'failed', at: '2026-01-01T00:01:00Z' },
    ], findings: [
      { id: 'F-aaaaaaaa', status: 'resolved', firstSeen: '2026-01-01T00:00:00Z', at: '2026-01-01T00:00:10Z' },
      { id: 'F-bbbbbbbb', status: 'open', firstSeen: '2026-01-01T00:00:00Z' },
    ] } } };
    const t = sol.computeSolTiming(s);
    expect(t.reviewMs).toBe(1500);
    expect(t.remediationMs).toBe(10000);
    expect(t.totalMs).toBe(11500);
    expect(t.unknown).toEqual({ rounds: 1, remediation: 0, openFindings: 1 });
    expect(sol.computeSolTiming({ tasks: {}, advisor: {} }).totalMs).toBeNull();
  });

  // V5-07 #377 #361 #497
  it('outstanding review status names the running job or the open findings and the next safe action', () => {
    const base = { activeTaskId: 'T1', tasks: { T1: { jobs: [{ id: 'j1', phase: 'plan', status: 'running', startedAt: '2026-01-01T00:00:00Z' }], review: {} } } };
    const running = sol.reviewerStatus(base);
    expect(running.state).toBe('running');
    expect(running.nextAction).toContain('j1');
    const open = { activeTaskId: 'T1', tasks: { T1: { jobs: [{ id: 'j1', status: 'done' }], review: { final: { findings: [{ id: 'R-1', status: 'OPEN' }] } } } } };
    const st = sol.reviewerStatus(open);
    expect(st.state).toBe('findings-open');
    expect(st.nextAction).toMatch(/R-1.*--resolve\/--dismiss/);
    const un = { activeTaskId: 'T1', tasks: { T1: { jobs: [{ id: 'j1', status: 'failed' }], plan: { reviewerUnavailable: { reason: 'timeout' } }, review: {} } } };
    expect(sol.reviewerStatus(un)).toMatchObject({ state: 'unavailable' });
    expect(sol.reviewerStatus(un).nextAction).toMatch(/timeout/);
    expect(sol.reviewerStatus(null).state).toBe('idle');
  });
});

describe('installed command evidence and entry point contracts', () => {
  const codexHome = () => { const h = path.join(tmp, 'codexhome'); fs.mkdirSync(h, { recursive: true }); return h; };
  const mkSpawn = (probeStatus = 0) => async (cmd, args) => ({
    status: args[0] === 'exec' && !args.includes('--help') ? probeStatus : 0,
    stdout: args.includes('--help') ? '--output-schema --sandbox' : 'ok', stderr: probeStatus ? 'error: 502 bad gateway' : '', error: null,
  });
  const pre = (env, spawn, probe) => sol.preflight({ projectRoot: tmp, env: { ...process.env, UKIT_HARNESS: 'claude', ...env }, spawn, probe });

  // V5-07 #42
  it('the configured Codex alias is resolved from the real codex config and a missing alias is reported by name', async () => {
    const home = codexHome();
    const missing = await pre({ CODEX_HOME: home }, mkSpawn(), false);
    expect(missing).toMatchObject({ ok: false, code: 'alias-missing' });
    expect(missing.details.alias).toBe('unic-sol');
    fs.writeFileSync(path.join(home, 'config.toml'), '[models.unic-sol]\nmodel = "x"\n');
    expect((await pre({ CODEX_HOME: home }, mkSpawn(), false)).ok).toBe(true);
  });

  // V5-07 #47
  it('a configured alias alone is not enough: the live probe call must actually succeed', async () => {
    const home = codexHome();
    fs.writeFileSync(path.join(home, 'config.toml'), '[models.unic-sol]\nmodel = "x"\n');
    const present = await pre({ CODEX_HOME: home }, mkSpawn(1), false);
    expect(present.ok).toBe(true);
    const probed = await pre({ CODEX_HOME: home }, mkSpawn(1), true);
    expect(probed).toMatchObject({ ok: false, code: 'gateway-error' });
  });

  // V5-07 #70
  it('preflight stops at the first unresolved dependency: missing cli before login before alias', async () => {
    const home = codexHome();
    const noCli = await pre({ CODEX_HOME: home }, async () => ({ status: null, stdout: '', stderr: '', error: new Error('ENOENT') }), false);
    expect(noCli.code).toBe('codex-cli-missing');
    const noLogin = await pre({ CODEX_HOME: home }, async (c, a) => ({ status: a[0] === 'login' ? 1 : 0, stdout: a.includes('--help') ? '--output-schema --sandbox' : '', stderr: a[0] === 'login' ? 'Not logged in' : '', error: null }), false);
    expect(noLogin.code).toBe('unauthenticated');
  });

  // V5-07 #45 #401
  it('advisor and plan or final review keep distinct schemas and the advisor refuses recursion and a gate role', async () => {
    expect(Object.keys(adv.ADVICE_SCHEMA.properties)).toEqual(['assessment', 'summary', 'items']);
    expect(Object.keys(sol.PLAN_SCHEMA.properties)).toEqual(['verdict', 'grounds', 'findings']);
    expect(sol.solObligations(tmp, SID, 'T1')).toMatchObject({ active: false, missing: [] });
    const r = await ask({ env: { ...process.env, UKIT_SOL_ADVISOR: '1' } });
    expect(r).toMatchObject({ status: 'failed', reason: 'recursive-call-refused' });
    expect(w.calls()).toHaveLength(0);
  });
});

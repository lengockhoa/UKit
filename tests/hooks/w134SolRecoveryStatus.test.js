// @test-size medium
// V5-07 wave-13 lane 4: stale recovery condition, per-adapter status, timing provenance and missing observations.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeWorld, load, SID, RT } from './w134SolHarness.js';

const adv = await load('sol-advisor.mjs');
const journal = await load('mission/journal.mjs');
let w;
beforeEach(async () => { w = await makeWorld('rs'); });
afterEach(() => w.cleanup());
const T = (s) => `2026-01-01T00:${s}Z`;

describe('stale candidate recovery condition', () => {
  // V5-07 #148
  it('a result that lands after the candidate changed is rejected with the exact rerun condition', async () => {
    w.script({ verdict: 'CẦN SỬA', grounds: ['g'], findings: [], __delayMs: 1200 });
    fs.writeFileSync(path.join(w.tmp, 'src/a.js'), 'export const a = 2;\n');
    const p = w.sol.runReview({ projectRoot: w.tmp, sessionId: SID, phase: 'final' });
    // wait for the child to have read its packet (event polling, no fixed sleep)
    for (let i = 0; i < 200 && !fs.existsSync(path.join(w.fdir, 'call-1.txt')); i++) await new Promise((r) => setTimeout(r, 25));
    fs.writeFileSync(path.join(w.tmp, 'src/a.js'), 'export const a = 3;\n');
    const r = await p;
    expect(r).toMatchObject({ status: 'rejected', reason: 'stale' });
    expect(r.recovery).toMatch(/candidate changed/);
    expect(r.recovery).toMatch(/rerun the same phase on the current candidate/);
  }, 15000);
});

describe('per-adapter status of what Sol parts a host cannot run or observe', () => {
  // V5-07 #95 #156
  it('Codex and omp hosts report plan/final review and task binding as unsupported with the reason, Claude supports them', () => {
    const claude = w.sol.adapterCapabilities({ UKIT_HARNESS: 'claude-code' });
    expect(claude).toMatchObject({ engine: 'claude', planFinalReview: { supported: true }, taskBinding: { observable: true } });
    for (const h of ['codex', 'omp']) {
      const c = w.sol.adapterCapabilities({ UKIT_HARNESS: h });
      expect(c.engine).toBe(h);
      expect(c.advisor.supported).toBe(true);
      expect(c.planFinalReview).toMatchObject({ supported: false, reason: expect.stringMatching(/Claude Code hook gate/) });
      expect(c.taskBinding.observable).toBe(false);
      expect(c.taskBinding.reason).toMatch(/router hook/);
      expect(c.timing.scope).toMatch(/advisor calls only/);
    }
  });

  it('an unidentified host is not assumed to be Claude Code: plan/final review is reported undetermined', () => {
    const u = w.sol.adapterCapabilities({});
    expect(u).toMatchObject({ engine: null, determined: false, advisor: { supported: true }, planFinalReview: { supported: false } });
    expect(u.planFinalReview.reason).toMatch(/cannot determine the host/);
    expect(u.taskBinding.observable).toBe(false);
    expect(w.sol.adapterCapabilities({ CLAUDECODE: '1' })).toMatchObject({ engine: 'claude', planFinalReview: { supported: true } });
    expect(w.sol.adapterCapabilities({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'c1', OMP_SESSION_ID: 'o1' })).toMatchObject({ engine: null, determined: false, planFinalReview: { supported: false } });
  });

  // V5-07 #95 #156
  it('the status CLI surfaces the adapter status of the calling host', () => {
    const r = spawnSync(process.execPath, [path.join(RT, 'sol-review.mjs'), 'status', '--root', w.tmp], { env: { ...process.env, UKIT_HARNESS: 'omp', OMP_SESSION_ID: 'omp-1' }, encoding: 'utf8', timeout: 20000 });
    const j = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(j.adapter).toMatchObject({ engine: 'omp', planFinalReview: { supported: false } });
  });
});

describe('timing provenance and missing observations', () => {
  const state = {
    tasks: { a: { jobs: [
      { id: 'j1', phase: 'plan', status: 'done', startedAt: T('00:00'), endedAt: T('00:30') },
      { id: 'j2', phase: 'final', status: 'failed', startedAt: T('01:00') },
    ] } },
    advisor: { k: { calls: [{ id: 'c1', stage: 'testing', status: 'done', at: T('02:00'), ms: 5000 }, { id: 'c2', stage: 'testing', status: 'running', at: T('03:00') }],
      findings: [{ id: 'F-1', status: 'open', firstSeen: T('00:30') }, { id: 'F-2', status: 'resolved', at: T('02:30') }] } },
  };

  // V5-07 #100
  it('every timing round names its producer: a review job or an advisor call', () => {
    const r = w.sol.computeSolTiming(state);
    expect(Object.fromEntries(r.rounds.map((x) => [x.id, x.source]))).toEqual({ j1: 'review-job', j2: 'review-job', c1: 'advisor-call', c2: 'advisor-call' });
  });

  // V5-07 #273 #296
  it('an unobserved duration is listed with the exact prerequisite and never counted as 0', () => {
    const r = w.sol.computeSolTiming(state);
    const m = Object.fromEntries(r.missing.map((x) => [`${x.kind}:${x.id}`, x.need]));
    expect(m['round:j2']).toMatch(/job endedAt/);
    expect(m['round:c2']).toMatch(/recorded call ms/);
    expect(m['remediation:F-1']).toMatch(/--resolve\/--dismiss/);
    expect(m['remediation:F-2']).toMatch(/firstSeen/);
    expect(r.reviewMs).toBe(35000); // only the observed rounds
    expect(w.sol.computeSolTiming({ tasks: { a: { jobs: [{ id: 'ok', phase: 'plan', status: 'done', startedAt: T('00:00'), endedAt: T('00:01') }] } } }).missing).toEqual([]);
  });
});

describe('a finding traces to the original requirement and the inspected source', () => {
  // V5-07 #303
  it('the stored finding keeps the cited source evidence and the original prompt id it was judged against', async () => {
    const first = await journal.recordPrompt({ projectRoot: w.tmp, sessionKey: SID, sessionId: SID, text: 'REQ-ORIGINAL: export must validate input.', origin: 'user' });
    process.env.FAKE_ADVICE = JSON.stringify({ assessment: 'adjust', summary: 's', items: [{ kind: 'concern', title: 'Input is never validated', why: 'w', evidence: 'src/a.js:1 exports a constant without any check', fix: 'add validation', confidence: 'confirmed' }] });
    // fake for the advisor path
    fs.writeFileSync(path.join(w.tmp, 'bin/codex'), `#!/usr/bin/env node\nconst fs=require('fs');const a=process.argv.slice(2);const i=a.indexOf('-o');let d='';process.stdin.on('data',x=>d+=x);process.stdin.on('end',()=>{fs.writeFileSync(a[i+1],process.env.FAKE_ADVICE);process.exit(0);});\n`, { mode: 0o755 });
    const r = await adv.runAdvise({ projectRoot: w.tmp, sessionId: SID, stage: 'review', question: 'Check the export', ownerStop: () => false });
    expect(r.status).toBe('done');
    const f = adv.readAdvisorLedger(w.tmp, SID, r.taskKey).findings[0];
    expect(f.evidence).toContain('src/a.js:1');
    expect(f.fix).toBe('add validation');
    expect(first.prompt.promptId).toMatch(/^P-\d+$/);
    expect(f.binding.promptRevs).toEqual([first.prompt.promptId]);
  });
});

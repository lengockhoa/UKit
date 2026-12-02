// Reviewer unavailable (quota/timeout/spawn): degraded pass, never approval. Fake codex scripted per call; temp dirs removed in afterEach.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const RTDIR = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const sol = await import(pathToFileURL(path.join(RTDIR, 'sol-review.mjs')).href);
const adv = await import(pathToFileURL(path.join(RTDIR, 'sol-advisor.mjs')).href);
const ledgerMod = await import(pathToFileURL(path.join(RTDIR, 'execution-ledger.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === 'exec') {
  const dir = process.env.FAKE_DIR; const schema = val('--output-schema'); const out = val('-o');
  const input = fs.readFileSync(0, 'utf8');
  const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1;
  fs.writeFileSync(path.join(dir, 'call-' + n + '.txt'), input);
  if (schema && fs.readFileSync(schema, 'utf8').includes('assessment')) { fs.writeFileSync(out, JSON.stringify({ assessment: 'on-track', summary: 'ok', items: [] })); process.exit(0); }
  let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8')); } catch { r = { verdict: 'PENDING' }; }
  if (r.__exit) { console.error(r.__msg || 'quota exceeded'); process.exit(1); }
  if (r.__sleep) { setTimeout(() => process.exit(0), 30000); return; }
  fs.writeFileSync(out, r.__raw !== undefined ? r.__raw : JSON.stringify(r)); process.exit(0);
}
process.exit(0);
`;

let tmp; let fdir; let saved; let n = 0;
const SID = 'conv-sess';
const calls = () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length;
const prompt = (i) => fs.readFileSync(path.join(fdir, `call-${i}.txt`), 'utf8');
const script = (...rs) => rs.forEach((r, i) => fs.writeFileSync(path.join(fdir, `r${i + 1}.json`), JSON.stringify(r)));
const F = (o = {}) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'validation layer is missing', issue: 'input validation is absent in the handler', evidence: 'src/a.js', new_evidence: '', ...o });
const V = (verdict, findings = []) => ({ verdict, grounds: ['g'], findings });
const state = () => sol.readSolState(tmp, SID);
const task = () => state().tasks.T1;
const plan = (txt, counter) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: txt, counter });
const cn = (ids, decision = 'ACCEPTED', evidence = 'verified in src/a.js line by line') => ids.map((id) => ({ id, decision, evidence, action: 'act' }));
const ids = (phase = 'plan') => task().review[phase].findings.map((f) => f.id);
const setCfg = (c) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: c })); };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solconv-')));
  fdir = path.join(tmp, 'fake'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'a.txt'), 'x\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.FAKE_DIR = fdir;
  sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
  fs.mkdirSync(path.join(tmp, '.ukit/storage/cache/route-state'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' })); // the router's committed route (E1 binds to it)
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });
const unavail = (msg = 'quota exceeded') => ({ __exit: 1, __msg: msg });

describe('classifier', () => {
  it.each([
    ['timeout', true], ['spawn-error', true], ['exit-1: 429 Too Many Requests', true], ['exit-1: insufficient_quota', true],
    ['exit-1: getaddrinfo ENOTFOUND api', true], ['exit-1: not logged in', true],
    ['exit-2: syntax error in schema', false], ['malformed', false], ['internal: x', false],
  ])('%s -> %s', (reason, exp) => { expect(sol.isReviewerUnavailable(reason)).toBe(exp); });
});

describe('unavailable reviewer', () => {
  it('quota failure: unavailable result, marker set, gate passes, verdict unset (not approval)', async () => {
    script(unavail());
    const r = await plan('p1');
    expect(r.status).toBe('unavailable');
    expect(r.note).toMatch(/not an approval/);
    expect(task().plan.reviewerUnavailable.reason).toMatch(/quota/);
    expect(task().plan.verdict).toBeNull();
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });

  it('malformed output still blocks the plan gate', async () => {
    script({ __raw: 'not json' });
    const r = await plan('p1');
    expect(r.status).toBe('rejected');
    expect(task().plan.reviewerUnavailable).toBeUndefined();
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });

  it('non-availability exit failure stays a plain failure', async () => {
    script(unavail('boom: bad flag'));
    const r = await plan('p1');
    expect(r.status).toBe('failed');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });

  it('a later successful round clears the marker and normal flow resumes', async () => {
    script(unavail(), V('PHẢN BIỆN', [F()]));
    await plan('p1');
    expect(task().plan.reviewerUnavailable).toBeTruthy();
    const r = await plan('p1');
    expect(r.status).toBe('done');
    expect(task().plan.reviewerUnavailable).toBeUndefined();
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });

  it('solObligations lists degraded phase; nothing is missing (advisor-only)', async () => {
    script(unavail());
    await plan('p1');
    const o = sol.solObligations(tmp, SID, 'T1', { fingerprint: 'fp' });
    expect(o.missing).toEqual([]);
    expect(o.wouldMiss).not.toContain('sol-review-plan-approval');
    expect(o.wouldMiss).toContain('sol-review-final-approval');
    expect(o.degraded).toEqual([{ phase: 'plan', reason: expect.stringMatching(/quota/) }]);
  });

  it('3 consecutive unavailable failures: early return says continue, not blocker', async () => {
    script(unavail(), unavail(), unavail());
    for (let i = 0; i < 3; i++) await plan('p1');
    const r = await plan('p1');
    expect(r.status).toBe('unavailable');
    expect(JSON.stringify(r)).not.toMatch(/blocker/);
    expect(r.note).toMatch(/continue/);
  });
});

// /ukit:sol-review convergence hardening (Sol cross-check): counter validation, blocker rebuttals, fresh counters, post-cap primary decision, concurrency, failure cap, goal key.
// Unit-style (<= 40 cases): a scripted fake `codex` answers call N with <dir>/r<N>.json; every temp dir is removed in afterEach.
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
  if (r.__exit) { console.error('quota exceeded'); process.exit(1); }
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
  fs.appendFileSync(path.join(tmp, '.git/info/exclude'), 'fake/\nbin/\n.ukit/\n');
  sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
  fs.mkdirSync(path.join(tmp, '.ukit/storage/cache/route-state'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' })); // the router's committed route (E1 binds to it)
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

const fin = (txt = 'FINAL') => { fs.writeFileSync(path.join(tmp, 'a.txt'), `${txt}\n`); return sol.currentFingerprint(tmp); };
const final = (fp, counter) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'final', fingerprint: fp, counter });
const blockAtCap = async (counterDecision = 'ACCEPTED') => {
  setCfg({ maxRounds: 1 });
  script(V('PHẢN BIỆN', [F()]));
  const r = await plan('p1');
  expect(r.outcome).toBe('DECISION_PENDING');
  return ids()[0];
};

describe('counter validation (1)', () => {
  it('rejects inherited keys, non-string fields and duplicate ids', () => {
    const ok = { id: 'R-1', decision: 'ACCEPTED', evidence: 'e', action: 'a' };
    expect(sol.validateCounter([ok])).toBeNull();
    expect(sol.validateCounter([{ ...ok, decision: 'toString' }])).toMatch(/decision/);
    expect(sol.validateCounter([{ ...ok, decision: 'constructor' }])).toMatch(/decision/);
    expect(sol.validateCounter([{ ...ok, decision: 5 }])).toMatch(/decision/);
    expect(sol.validateCounter([{ ...ok, evidence: 5 }])).toMatch(/evidence must be a string/);
    expect(sol.validateCounter([{ ...ok, action: {} }])).toMatch(/action must be a string/);
    expect(sol.validateCounter([{ ...ok, id: 5 }])).toMatch(/string id/);
    expect(sol.validateCounter([ok, ok])).toMatch(/duplicate id/);
  });
});

describe('blocker rebuttals (2)', () => {
  it('OUT_OF_SCOPE / OPTIONAL_IMPROVEMENT on a blocker need evidence and become DISPUTED', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    expect((await plan('p2', cn([id], 'OPTIONAL_IMPROVEMENT', 'short'))).status).toBe('usage');
    expect((await plan('p2', cn([id], 'OUT_OF_SCOPE', ''))).status).toBe('usage');
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id })]));
    const r = await plan('p2', cn([id], 'OPTIONAL_IMPROVEMENT', 'not required by any acceptance criterion'));
    expect(r.findings[0].status).toBe('DISPUTED');
    expect(r.outcome).toBe('CHANGES_REQUESTED');
  });

  it('an evidenced OUT_OF_SCOPE rebuttal kept to the cap -> PRIMARY_DECISION', async () => {
    setCfg({ maxRounds: 2 });
    script(V('PHẢN BIỆN', [F()]), V('PHẢN BIỆN'));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id })]));
    const r = await plan('p2', cn([id], 'OUT_OF_SCOPE', 'this is outside the stated acceptance criteria'));
    expect(r).toMatchObject({ outcome: 'PRIMARY_DECISION', primaryOverruled: [id] });
  });
});

describe('fresh counters (3)', () => {
  it('an identical resubmission with no change runs no round; a changed counter does', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(null, V('PHẢN BIỆN', [F({ ref: id })]), V('PHẢN BIỆN', [F({ ref: id })]));
    expect((await plan('p1', cn([id]))).round).toBe(2);
    expect((await plan('p1', cn([id]))).status).toBe('no-material-change');
    expect(calls()).toBe(2);
    expect((await plan('p1', cn([id], 'ACCEPTED', 'a different and more detailed explanation'))).round).toBe(3);
  });

  it('an identical NEEDS_EVIDENCE resubmission stays counter-review-required', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(null, V('PHẢN BIỆN', [F({ ref: id })]));
    expect((await plan('p1', cn([id], 'NEEDS_EVIDENCE'))).round).toBe(2);
    const r = await plan('p1', cn([id], 'NEEDS_EVIDENCE'));
    expect(r.status).toBe('counter-review-required'); expect(r.ids).toEqual([id]);
    expect(calls()).toBe(2);
  });

  it('counters on resolved findings are ignored and not fresh', async () => {
    script(V('PHẢN BIỆN', [F()]), V('ĐỒNG Ý', []));
    await plan('p1'); const [id] = ids();
    await plan('p2', cn([id], 'ALREADY_RESOLVED'));
    expect(task().review.plan.findings[0].status).toBe('CLOSED');
    const c0 = task().review.plan.findings[0].counter;
    expect((await plan('p2', cn([id], 'ACCEPTED'))).status).toBe('no-material-change');
    expect(task().review.plan.findings[0].counter).toEqual(c0);
  });
});

describe('approving verdict auto-close (4)', () => {
  it('an ACCEPTED, unmentioned finding stays open when nothing materially changed; closes after a change', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(null, V('ĐỒNG Ý'), V('ĐỒNG Ý'));
    const r2 = await plan('p1', cn([id], 'ACCEPTED'));
    expect(r2.outcome).toBe('CHANGES_REQUESTED');
    expect(r2.findings[0].status).toBe('ACCEPTED');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
    const r3 = await plan('p1 changed', cn([id], 'ACCEPTED', 'fixed it in the revised plan text'));
    expect(r3.outcome).toBe('APPROVED');
  });
});

describe('objection without findings (5)', () => {
  it('the synthetic finding is never deferred by targeted-final', async () => {
    setCfg({ maxRounds: 5 });
    script(V('PHẢN BIỆN', [F()]), V('PHẢN BIỆN', [F()]), V('PHẢN BIỆN', [F()]), V('PHẢN BIỆN', []));
    await plan('p1'); let [id] = ids();
    await plan('p2', cn([id]));
    await plan('p3', cn([id], 'ACCEPTED', 'second different explanation here'));
    const r = await plan('p4', cn([id], 'ACCEPTED', 'third different explanation here'));
    expect(r.mode).toBe('targeted-final');
    const syn = task().review.plan.findings.find((f) => f.synthetic);
    expect(syn).toMatchObject({ synthetic: true, blocking: true, severity: 'major', status: 'OPEN' });
    expect(r.outcome).not.toMatch(/APPROVED/);
  });

  it('CHƯA ĐỦ BẰNG CHỨNG without a blocking finding adds a synthetic blocker; never ĐẠT', async () => {
    script(V('ĐỒNG Ý'));
    await plan('p1'); // plan approved so final may run
    script(null, { verdict: 'CHƯA ĐỦ BẰNG CHỨNG', grounds: ['cannot verify behaviour'], findings: [F({ severity: 'minor', blocking: false })] });
    const fp = await fin();
    const r = await final(fp);
    expect(r.verdict).toBe('CHƯA ĐỦ BẰNG CHỨNG');
    expect(r.outcome).toBe('CHANGES_REQUESTED');
    expect(task().review.final.findings.some((f) => f.synthetic && /insufficient evidence: cannot verify behaviour/.test(f.issue))).toBe(true);
  });
});

describe('prompt consistency (6)', () => {
  it('CONVERGENCE allows new_evidence for a new critical in targeted-final', () => {
    const src = fs.readFileSync(path.join(RTDIR, 'sol-review.mjs'), 'utf8');
    expect(src).toMatch(/confirms a genuinely new critical finding in the targeted-final round/);
  });
});

describe('PRIMARY_DECISION rules (7)', () => {
  it('at the cap, Sol supplying new_evidence for the disputed finding is not a primary decision', async () => {
    setCfg({ maxRounds: 2 });
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id, new_evidence: 'reproduced: handler crashes on empty input' })]));
    const r = await plan('p2', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(r).toMatchObject({ outcome: 'DECISION_PENDING', ids: [id] });
  });

  it('post-cap: evidenced rebuttals for every blocker record PRIMARY_DECISION without codex or a round', async () => {
    const id = await blockAtCap();
    const before = calls();
    const r = await plan('p1', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(r).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', verdict: 'ĐỒNG Ý', primaryOverruled: [id], round: 1 });
    expect(r.note).toMatch(/primary agent/);
    expect(calls()).toBe(before);
    expect(task().review.plan.rounds).toBe(1);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });

  it('post-cap: NEEDS_EVIDENCE / missing / evidence-less counters stay decision-required; an ACCEPTED plan change is the primary decision', async () => {
    const before = calls();
    const id = await blockAtCap();
    expect((await plan('p1', cn([id], 'NEEDS_EVIDENCE'))).status).toBe('decision-required');
    expect((await plan('p1')).status).toBe('decision-required');
    expect((await plan('p1', [{ id, decision: 'ACCEPTED', evidence: '', action: '' }])).status).toBe('decision-required');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
    const r = await plan('p1', cn([id], 'ACCEPTED'));
    expect(r).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', primaryDecided: [id], primaryOverruled: [] });
    expect(calls()).toBe(before + 1);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });

  it('post-cap final: an accepted-but-unfixed defect is not a decision; ALREADY_RESOLVED with evidence is', async () => {
    script(V('ĐỒNG Ý'));
    await plan('p1');
    setCfg({ maxRounds: 1 });
    script(null, { verdict: 'CẦN SỬA', grounds: ['g'], findings: [F()] });
    const fp = await fin('one');
    expect((await final(fp)).outcome).toBe('DECISION_PENDING');
    const id = task().review.final.findings[0].id;
    expect((await final(fp, cn([id], 'ACCEPTED'))).status).toBe('decision-required');
    const r = await final(fp, cn([id], 'ALREADY_RESOLVED', 'fixed in a.js; covered by the new unit test'));
    expect(r).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', verdict: 'ĐẠT', primaryDecided: [id] });
  });

  it('post-cap final: PRIMARY_DECISION is bound to the current fingerprint', async () => {
    script(V('ĐỒNG Ý'));
    await plan('p1');
    setCfg({ maxRounds: 1 });
    script(null, { verdict: 'CẦN SỬA', grounds: ['g'], findings: [F()] });
    const fp = await fin('one');
    expect((await final(fp)).outcome).toBe('DECISION_PENDING');
    const id = task().review.final.findings[0].id;
    const r = await final(fp, cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(r).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', verdict: 'ĐẠT', primaryOverruled: [id] });
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: fp }).missing).toEqual([]);
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'other' }).wouldMiss).toContain('sol-review-final-approval');
  });
});

describe('merge/dedup (8)', () => {
  it('a same-response new item is not merged into an earlier new item; merging never downgrades', async () => {
    script(V('PHẢN BIỆN', [F({ root_cause: 'token refresh race condition', issue: 'refresh token race condition in session store' }), F({ root_cause: 'token refresh race condition again', issue: 'refresh token race condition in session store again' })]));
    await plan('p1');
    expect(ids()).toHaveLength(2);
    script(V('PHẢN BIỆN', [F({ ref: 'new', severity: 'minor', blocking: false, root_cause: 'token refresh race condition', issue: 'refresh token race condition in session store' })]));
    await plan('p2', cn(ids().slice(0, 1), 'NEEDS_EVIDENCE').concat(cn(ids().slice(1), 'NEEDS_EVIDENCE')));
    const f = task().review.plan.findings.find((x) => x.severity === 'major' && x.blocking);
    expect(f).toBeTruthy();
    expect(task().review.plan.findings.filter((x) => x.severity === 'major' && x.blocking)).toHaveLength(2);
  });
});

describe('concurrency (9)', () => {
  it('a live running job for the same phase returns busy without a round or spawn', async () => {
    const s = state();
    s.tasks.T1.jobs.push({ id: 'job-live', phase: 'plan', attempt: 1, pid: process.pid, startedAt: new Date().toISOString(), status: 'running' });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/sol-review', `${SID}.json`), JSON.stringify(s));
    script(V('ĐỒNG Ý'));
    expect(await plan('p1')).toEqual({ status: 'busy', job: 'job-live' });
    expect(calls()).toBe(0);
    expect(task().review).toBeUndefined();
  });

  it('a pid-less recent job is busy; a stale one is not', async () => {
    const s = state();
    s.tasks.T1.jobs.push({ id: 'job-new', phase: 'plan', attempt: 1, pid: null, startedAt: new Date().toISOString(), status: 'running' });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/sol-review', `${SID}.json`), JSON.stringify(s));
    expect((await plan('p1')).status).toBe('busy');
    s.tasks.T1.jobs[0].startedAt = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    fs.writeFileSync(path.join(tmp, '.ukit/storage/sol-review', `${SID}.json`), JSON.stringify(s));
    script(V('ĐỒNG Ý'));
    expect((await plan('p1')).status).toBe('done');
  });
});

describe('reviewer failure cap (10)', () => {
  it('three consecutive failures on an unchanged key stop spawning; a change or success resets', async () => {
    script({ __exit: true }, { __exit: true }, { __exit: true });
    for (let i = 0; i < 3; i++) expect((await plan('p1')).status).toBe('unavailable');
    expect(calls()).toBe(3);
    expect(task().review.plan.failStreak).toBe(3);
    const r = await plan('p1');
    expect(r.status).toBe('unavailable'); expect(r.reason).toMatch(/^reviewer-unavailable: 3 consecutive failures/);
    expect(calls()).toBe(3);
    expect(task().review.plan.rounds).toBe(0);
    script({ __exit: true }, { __exit: true }, { __exit: true }, V('ĐỒNG Ý'));
    expect((await plan('p1 changed')).status).toBe('done');
    expect(task().review.plan.failStreak).toBe(0);
  });
});

describe('material change key includes the user goal (11)', () => {
  it('a new owner answer is a material change', async () => {
    process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'cc');
    const dir = path.join(tmp, 'cc/projects', tmp.replace(/[^A-Za-z0-9]/g, '-')); fs.mkdirSync(dir, { recursive: true });
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(null, V('PHẢN BIỆN', [F({ ref: id })]), V('PHẢN BIỆN', [F({ ref: id })]));
    expect((await plan('p1', [])).status).toBe('counter-review-required');
    fs.writeFileSync(path.join(dir, `${SID}.jsonl`), `${JSON.stringify({ type: 'user', sessionId: SID, toolUseResult: { questions: [{}], answers: { 'Is the exception allowed?': 'Yes, allowed' } } })}\n`);
    const r = await plan('p1', cn([id], 'NEEDS_EVIDENCE'));
    expect(r.status).toBe('done'); expect(r.round).toBe(2);
    const r3 = await plan('p1', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(r3.status).toBe('done');
  });
});

describe('hardening round 3 (post-cap freshness, lock, synthetic, candidate)', () => {
  it('post-cap: resubmitting an old counter stays decision-required; a fresh one for a finding Sol just gave new_evidence on records the decision', async () => {
    setCfg({ maxRounds: 2 });
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id, new_evidence: 'reproduced: handler crashes on empty input' })]));
    expect((await plan('p2', cn([id], 'REJECTED_WITH_EVIDENCE'))).outcome).toBe('DECISION_PENDING');
    const before = calls();
    const same = await plan('p2', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(same.status).toBe('decision-required');
    expect(calls()).toBe(before);
    const fresh = await plan('p2', cn([id], 'REJECTED_WITH_EVIDENCE', 'a different, newly gathered proof in src/b.js'));
    expect(fresh).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION' });
    expect(calls()).toBe(before);
  });

  it('post-cap: a changed plan cannot inherit the primary decision — it gets one more learning round, then the decision stands', async () => {
    const id = await blockAtCap();
    const before = calls();
    script(null, V('PHẢN BIỆN', [F({ ref: id })]));
    const r = await plan('p1 changed', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(calls()).toBe(before + 1);
    expect(r).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', primaryOverruled: [id] });
    expect(task().plan.hash).not.toBe(undefined);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });

  it('post-cap: a cancelled task is not written to', async () => {
    const id = await blockAtCap();
    sol.cancelSession(tmp, SID);
    const r = await plan('p1', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(r.status).not.toBe('done');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });

  it('two concurrent runReview calls on one phase spawn codex once; the loser is busy', async () => {
    script(V('PHẢN BIỆN', [F()]));
    const [a, b] = await Promise.all([plan('p1'), plan('p1')]);
    expect([a.status, b.status].sort()).toEqual(['busy', 'done']);
    expect(calls()).toBe(1);
    expect(task().review.plan.rounds).toBe(1);
    expect(fs.existsSync(path.join(tmp, '.ukit/storage/sol-review', `${SID}.json.lock`))).toBe(false);
  });

  it('NEEDS_EVIDENCE reopens the finding: an empty approving verdict does not auto-close it', async () => {
    setCfg({ maxRounds: 5 });
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(null, V('PHẢN BIỆN', [F({ ref: id })]), V('ĐỒNG Ý'));
    await plan('p1', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(task().review.plan.findings[0].status).toBe('DISPUTED');
    const r = await plan('p1', cn([id], 'NEEDS_EVIDENCE'));
    expect(task().review.plan.findings[0].status).toBe('OPEN');
    expect(r.verdict).not.toBe('ĐỒNG Ý');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });

  it('a synthetic objection never dedups into or reopens a closed finding (also targeted-final)', async () => {
    setCfg({ maxRounds: 6 });
    const B = F({ root_cause: 'logging pipeline drops records', issue: 'unrelated logging problem in the writer' });
    script(V('PHẢN BIỆN', [F(), B]));
    await plan('p1'); const [a, b] = ids();
    script(null, V('PHẢN BIỆN', [F({ ref: a, status: 'closed' }), F({ ref: b })]), V('PHẢN BIỆN', [F({ ref: b })]),
      { verdict: 'PHẢN BIỆN', grounds: ['validation layer is missing'], findings: [] });
    await plan('p1', cn([a, b]));
    expect(task().review.plan.findings.find((f) => f.id === a).status).toMatch(/CLOSED|VERIFIED/);
    const r3 = await plan('p1', cn([b], 'ACCEPTED', 'still verified in src/a.js again'));
    expect(r3.mode).toBe('targeted-final');
    const r4 = await plan('p1', cn([b], 'ACCEPTED', 'one more verified check in src/a.js'));
    expect(r4.mode).toBe('targeted-final');
    const fs4 = task().review.plan.findings;
    expect(fs4.find((f) => f.id === a).status).toMatch(/CLOSED|VERIFIED/);
    const syn = fs4.filter((f) => f.id !== a && f.id !== b);
    expect(syn).toHaveLength(1);
    expect(syn[0]).toMatchObject({ status: 'OPEN', blocking: true, severity: 'major' });
  });

  it('goal-only change does not auto-close an unmentioned ACCEPTED blocker on an approving verdict', async () => {
    process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'cc');
    const dir = path.join(tmp, 'cc/projects', tmp.replace(/[^A-Za-z0-9]/g, '-')); fs.mkdirSync(dir, { recursive: true });
    setCfg({ maxRounds: 6 });
    const B = F({ root_cause: 'logging pipeline drops records', issue: 'unrelated logging problem in the writer' });
    script(V('PHẢN BIỆN', [F(), B]));
    await plan('p1'); const [a, b] = ids();
    script(null, V('PHẢN BIỆN', [F({ ref: b })]), V('ĐỒNG Ý'));
    await plan('p1', [...cn([a], 'ACCEPTED'), ...cn([b], 'REJECTED_WITH_EVIDENCE')]);
    expect(task().review.plan.findings.find((f) => f.id === a).status).toBe('ACCEPTED');
    fs.writeFileSync(path.join(dir, `${SID}.jsonl`), `${JSON.stringify({ type: 'user', sessionId: SID, toolUseResult: { questions: [{}], answers: { 'Is the exception allowed?': 'Yes, allowed' } } })}\n`);
    const r = await plan('p1');
    expect(r.status).toBe('done'); expect(r.round).toBe(3);
    expect(task().review.plan.findings.find((f) => f.id === a).status).toBe('ACCEPTED');
    expect(r.verdict).not.toBe('ĐỒNG Ý');
  });

  it('a newline-only difference in a counter is not fresh', async () => {
    setCfg({ maxRounds: 5 });
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(null, V('PHẢN BIỆN', [F({ ref: id })]));
    await plan('p1', cn([id], 'NEEDS_EVIDENCE', 'verified in src/a.js line by line'));
    const before = calls();
    const r = await plan('p1', cn([id], 'NEEDS_EVIDENCE', '  verified in src/a.js\nline   by line '));
    expect(r.status).toBe('counter-review-required');
    expect(calls()).toBe(before);
  });
});

// /ukit:sol-review convergence: finding ledger, mandatory counter-review, bounded rounds, legacy migration, owner answers.
// Unit-style (<= 40 cases): a scripted fake `codex` answers call N with <dir>/r<N>.json; every temp dir is removed in afterEach.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';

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
  seedGitRepo(tmp);
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.FAKE_DIR = fdir;
  sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
  fs.mkdirSync(path.join(tmp, '.ukit/storage/cache/route-state'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' })); // the router's committed route (E1 binds to it)
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

describe('ledger application', () => {
  it('a correct finding accepted + fixed is closed (VERIFIED) and approves; rounds survive a plan-hash change', async () => {
    script(V('PHẢN BIỆN', [F()]), V('ĐỒNG Ý'));
    const r1 = await plan('p1');
    expect(r1).toMatchObject({ outcome: 'CHANGES_REQUESTED', verdict: 'PHẢN BIỆN', round: 1, mode: 'independent' });
    const [id] = ids();
    expect(id).toMatch(/^R-[0-9a-f]{8}$/);
    script(V('PHẢN BIỆN', [F()]), V('ĐỒNG Ý', [F({ ref: id, status: 'closed' })]));
    const r2 = await plan('p2', cn([id]));
    expect(r2).toMatchObject({ outcome: 'APPROVED', verdict: 'ĐỒNG Ý', round: 2, mode: 'resolution' });
    expect(task().review.plan.findings[0].status).toBe('VERIFIED');
    expect(task().review.plan.rounds).toBe(2);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });

  it('a false positive rejected with evidence is withdrawn by Sol -> REJECTED', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN', [F()]), V('ĐỒNG Ý', [F({ ref: id, status: 'withdrawn' })]));
    const r = await plan('p1b', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(r.outcome).toBe('APPROVED');
    expect(task().review.plan.findings[0]).toMatchObject({ status: 'REJECTED', counter: { decision: 'REJECTED_WITH_EVIDENCE' } });
    expect(prompt(2)).toMatch(/REJECTED_WITH_EVIDENCE/);
  });

  it('a wrong counter-review (Sol keeps and re-asserts) -> DISPUTED, still blocking', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id })]));
    const r = await plan('p2', cn([id], 'REJECTED_WITH_EVIDENCE'));
    expect(r.outcome).toBe('CHANGES_REQUESTED');
    expect(task().review.plan.findings[0].status).toBe('DISPUTED');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });

  it('Sol repeating the same finding as "new" is merged into the existing id', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ issue: 'The input validation is absent in the handler (src/a.js:42)' })]));
    const r = await plan('p2', cn([id]));
    expect(ids()).toEqual([id]);
    expect(r.dropped).toEqual(expect.arrayContaining([expect.objectContaining({ id, reason: 'merged' })]));
  });

  it('a rephrased already-closed finding without new evidence is dropped', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('ĐỒNG Ý', [F({ ref: id, status: 'closed' }), F({ issue: 'handler input validation is absent' })]));
    const r = await plan('p2', cn([id]));
    expect(r.dropped).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'reopen-without-new-evidence' })]));
    expect(task().review.plan.findings).toHaveLength(1);
    expect(r.outcome).toBe('APPROVED');
  });

  it('closed finding reopens with new evidence only on a material change', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('ĐỒNG Ý', [F({ ref: id, status: 'closed' })]), V('PHẢN BIỆN', [F({ new_evidence: 'new repro: curl -d x returns 500 on the handler' })]));
    await plan('p2', cn([id]));
    const r = await plan('p3 changed');
    expect(task().review.plan.findings[0].id).toBe(id);
    expect(r.findings[0].status).toBe('OPEN');
    expect(r.mode).toBe('resolution');
  });

  it('a new non-critical finding in the targeted-final round is DEFERRED and non-blocking', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN', [F({ ref: id })]), V('PHẢN BIỆN', [F({ ref: id })]), V('PHẢN BIỆN', [F({ ref: id, status: 'closed' }), F({ root_cause: 'caching strategy', issue: 'add a distributed cache tier for scalability', severity: 'major' })]));
    await plan('p2', cn([id], 'NEEDS_EVIDENCE', 'please show the failing path'));
    const r = await plan('p3', cn([id], 'ALREADY_RESOLVED'));
    expect(r.mode).toBe('targeted-final');
    expect(r.findings.find((f) => f.issue.includes('cache'))).toMatchObject({ status: 'DEFERRED', blocking: false });
    expect(r.outcome).toBe('APPROVED_WITH_NON_BLOCKING_FINDINGS');
  });

  it('only minor items left while Sol says PHẢN BIỆN -> APPROVED_WITH_NON_BLOCKING_FINDINGS, stored verdict ĐỒNG Ý', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id, status: 'closed' }), F({ severity: 'minor', blocking: true, root_cause: 'naming', issue: 'rename helper for clarity' })]));
    const r = await plan('p2', cn([id]));
    expect(r).toMatchObject({ outcome: 'APPROVED_WITH_NON_BLOCKING_FINDINGS', verdict: 'ĐỒNG Ý', solVerdict: 'PHẢN BIỆN' });
    expect(task().plan).toMatchObject({ verdict: 'ĐỒNG Ý', solVerdict: 'PHẢN BIỆN' });
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });

  it('an approving verdict closes un-mentioned FIXED/DISPUTED findings', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('ĐỒNG Ý'));
    const r = await plan('p2', cn([id], 'ALREADY_RESOLVED'));
    expect(r.outcome).toBe('APPROVED');
    expect(task().review.plan.findings[0].status).toBe('CLOSED');
  });
});

describe('bounded rounds', () => {
  const disagree = async (counter) => {
    script(V('PHẢN BIỆN', [F({ severity: 'critical' })]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('PHẢN BIỆN', [F({ ref: id, severity: 'critical' })]), V('PHẢN BIỆN', [F({ ref: id, severity: 'critical' })]));
    return id;
  };
  it('undecided critical at the cap -> DECISION_PENDING (never an owner tie); a NEEDS_EVIDENCE retry is refused without spawning codex; the primary decision then records', async () => {
    const id = await disagree();
    await plan('p2', cn([id], 'NEEDS_EVIDENCE'));
    const r3 = await plan('p3', cn([id], 'NEEDS_EVIDENCE', 'still gathering the reproduction'));
    expect(r3).toMatchObject({ outcome: 'DECISION_PENDING', round: 3, ids: [id] });
    expect(r3.note).toMatch(/You decide; never ask the owner/);
    const before = calls();
    const r4 = await plan('p3', cn([id], 'NEEDS_EVIDENCE', 'still gathering the reproduction again'));
    expect(r4).toMatchObject({ status: 'decision-required', outcome: 'DECISION_PENDING', ids: [id] });
    expect(r4.findings[0].id).toBe(id);
    expect(calls()).toBe(before);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
    const r5 = await plan('p3', cn([id], 'ACCEPTED', 'adopted: plan section 2 now adds the guard Sol proposed'));
    expect(r5).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', verdict: 'ĐỒNG Ý', primaryDecided: [id], primaryOverruled: [] });
    expect(r5.decisions[0]).toMatchObject({ id, primaryDecision: 'ACCEPTED' });
    expect(calls()).toBe(before);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });

  it('evidenced rebuttal kept to the cap -> PRIMARY_DECISION: the main agent decides, Sol objection stays on record', async () => {
    const id = await disagree();
    await plan('p2', cn([id], 'REJECTED_WITH_EVIDENCE'));
    const r3 = await plan('p3', cn([id], 'REJECTED_WITH_EVIDENCE', 'second rebuttal with different evidence'));
    expect(r3).toMatchObject({ outcome: 'PRIMARY_DECISION', verdict: 'ĐỒNG Ý', primaryOverruled: [id] });
    expect(r3.note).toMatch(/Sol's view, your decision and why, and what each side learned/);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
    expect(task().review.plan.findings.find((f) => f.id === id).status).toBe('DISPUTED');
    expect(prompt(2)).toMatch(/primary agent makes the final decision/);
  });

  it('maxRounds is configurable and caps prolonged disagreement', async () => {
    setCfg({ maxRounds: 2 });
    expect(sol.readSolReviewConfig(tmp).maxRounds).toBe(2);
    const id = await disagree();
    const r2 = await plan('p2', cn([id], 'NEEDS_EVIDENCE'));
    expect(r2.outcome).toBe('DECISION_PENDING');
    expect(calls()).toBe(2);
  });

  it('maxRounds defaults to 3 and ignores invalid values', () => {
    expect(sol.readSolReviewConfig(tmp).maxRounds).toBe(3);
    setCfg({ maxRounds: -1 }); expect(sol.readSolReviewConfig(tmp).maxRounds).toBe(3);
    setCfg({ maxRounds: 2.5 }); expect(sol.readSolReviewConfig(tmp).maxRounds).toBe(3);
  });

  it('a plan change after approval runs in resolution mode and rounds keep counting', async () => {
    script(V('ĐỒNG Ý'), V('ĐỒNG Ý'));
    const a = await plan('p1'); expect(a.outcome).toBe('APPROVED');
    const b = await plan('p1 edited');
    expect(b).toMatchObject({ mode: 'resolution', round: 2 });
    expect(task().review.plan.roundsSinceApproval).toBe(0);
  });
});

describe('guards', () => {
  it('missing counter-review -> counter-review-required, no spawn, no round consumed', async () => {
    script(V('PHẢN BIỆN', [F(), F({ root_cause: 'logging gap', issue: 'errors are never logged anywhere' })]));
    await plan('p1'); const all = ids();
    const r = await plan('p2');
    expect(r).toMatchObject({ status: 'counter-review-required' });
    expect(r.ids.sort()).toEqual([...all].sort());
    expect(calls()).toBe(1);
    expect(task().review.plan.rounds).toBe(1);
    const part = await plan('p2', cn([all[0]]));
    expect(part).toMatchObject({ status: 'counter-review-required', ids: [all[1]] });
  });

  it('NEEDS_EVIDENCE keeps the finding OPEN and it needs a fresh counter next round', async () => {
    script(V('PHẢN BIỆN', [F()]), V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    const r = await plan('p2', cn([id], 'NEEDS_EVIDENCE', ''));
    expect(r.round).toBe(2);
    expect(task().review.plan.findings[0].status).toBe('OPEN');
    expect((await plan('p3')).status).toBe('counter-review-required');
  });

  it('no plan change and no new counter -> no-material-change, no spawn', async () => {
    script(V('ĐỒNG Ý'));
    await plan('p1');
    expect(await plan('p1')).toMatchObject({ status: 'no-material-change' });
    expect(calls()).toBe(1);
  });

  it('counter evidence rules: short evidence and unknown ids are usage errors', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    for (const d of ['REJECTED_WITH_EVIDENCE', 'ALREADY_RESOLVED', 'OUT_OF_SCOPE']) expect((await plan('p2', cn([id], d, 'short'))).status).toBe('usage');
    expect((await plan('p2', [{ id, decision: 'MAYBE', evidence: '', action: '' }])).status).toBe('usage');
    expect((await plan('p2', cn(['R-deadbeef']))).status).toBe('usage');
    expect(calls()).toBe(1);
  });

  it('OUT_OF_SCOPE / OPTIONAL_IMPROVEMENT defer a non-blocking finding', async () => {
    script(V('PHẢN BIỆN', [F({ severity: 'minor', blocking: false })]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('ĐỒNG Ý'));
    const r = await plan('p2', cn([id], 'OPTIONAL_IMPROVEMENT', 'not required by any acceptance criterion'));
    expect(r.findings[0].status).toBe('DEFERRED');
    expect(r.outcome).toBe('APPROVED_WITH_NON_BLOCKING_FINDINGS');
  });

  it('the ledger and counter decision are sent to Sol in the round prompt', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1'); const [id] = ids();
    script(V('PHẢN BIỆN'), V('ĐỒNG Ý'));
    await plan('p2', cn([id], 'ALREADY_RESOLVED', 'fixed in plan section 3 with a guard'));
    const p = prompt(2);
    expect(p).toContain(id); expect(p).toContain('RESOLUTION'); expect(p).toMatch(/ALREADY_RESOLVED — evidence: fixed in plan section 3/);
    expect(p).toMatch(/advisor, not the absolute authority/); expect(p).toMatch(/empty diff/);
  });

  it('malformed or old-schema output is rejected, never approval, no round counted', async () => {
    script({ __raw: '{bad' });
    expect(await plan('p1')).toMatchObject({ status: 'rejected', reason: 'malformed' });
    script({ __raw: '{bad' }, { verdict: 'ĐỒNG Ý', grounds: [], risks: [] });
    expect((await plan('p1b')).reason).toBe('malformed');
    expect(task().review.plan.rounds).toBe(0);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
    expect(sol.validateVerdict('plan', { verdict: 'ĐỒNG Ý', grounds: [], findings: [{ ...F(), extra: 1 }] })).toBe(false);
    expect(sol.validateVerdict('final', V('ĐẠT', [F()]))).toBe(true);
  });

  it('quota failure is unavailable (degraded pass), never approval', async () => {
    script({ __exit: 1 });
    const r = await plan('p1');
    expect(r.status).toBe('unavailable');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true); expect(task().plan.verdict).not.toBe('ĐỒNG Ý');
  });

  it('owner STOP cancels a running round', async () => {
    script({ __sleep: 1 });
    const p = plan('p1');
    await new Promise((r) => setTimeout(r, 600));
    const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1', ownerControl: { kind: 'stop', sessionId: SID } }));
    expect((await p).status).toBe('cancelled');
    expect(task().plan.verdict).toBeNull();
  }, 30000);
});

describe('persistence, reset path, legacy, advisor isolation', () => {
  it('state survives a fresh module read; only the owner re-activation resets the ledger', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1');
    const fresh = await import(`${pathToFileURL(path.join(RTDIR, 'sol-review.mjs')).href}?fresh=${++n}`);
    expect(fresh.readSolState(tmp, SID).tasks.T1.review.plan.rounds).toBe(1);
    sol.writeActivation(tmp, { sessionId: SID, goal: 'again', details: {} });
    expect(state().tasks.pending.review).toBeUndefined();
    expect(state().tasks.T1.review.plan.rounds).toBe(1);
  });

  it('legacy 17-attempt state: counter-review first, exactly one adjudication round, then the outcome is final', async () => {
    const s = state();
    s.tasks.T1.plan = { version: 1, hash: 'old', attempts: 17, verdict: 'PHẢN BIỆN', grounds: ['production isolation is not fail-closed', 'rollback path is undefined'], text: 'old', at: null };
    fs.writeFileSync(path.join(tmp, '.ukit/storage/sol-review', `${SID}.json`), JSON.stringify(s));
    const first = await plan('new plan');
    expect(first.status).toBe('counter-review-required'); expect(first.ids).toHaveLength(2);
    expect(calls()).toBe(0);
    script(V('PHẢN BIEN'.replace('BIEN', 'BIỆN'), first.ids.map((ref) => F({ ref }))));
    const r = await plan('new plan', cn(first.ids, 'ACCEPTED'));
    // accepted blockers with a concrete action are the primary agent's decision at the cap
    expect(r).toMatchObject({ mode: 'targeted-final', outcome: 'PRIMARY_DECISION', round: 18 });
    expect(r.primaryDecided.sort()).toEqual([...first.ids].sort());
    expect(calls()).toBe(1);
  });

  it('many advisor calls (distinct questions) never create review rounds or verdicts', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await adv.runAdvise({ projectRoot: tmp, sessionId: SID, question: `distinct question number ${i} about topic ${'x'.repeat(i + 1)}`, ownerStop: () => false });
      expect(r.status).toBe('done');
    }
    expect(task().review).toBeUndefined();
    expect(task().plan).toBeNull(); expect(task().final).toBeNull();
  }, 30000);

  it('advisor guard drops semantic duplicates unless escalated', () => {
    const ledger = [{ id: 'F-aaaaaaaa', kind: 'concern', status: 'open', title: 'Production isolation is not fail-closed in src/a.js:12' }];
    const out = adv.guardItems([{ kind: 'concern', title: 'Isolation of production is not fail-closed (a.js:99)' }, { kind: 'critical', title: 'production isolation not fail-closed' }], ledger);
    expect(out.dropped).toEqual([expect.objectContaining({ id: 'F-aaaaaaaa', reason: 'already-raised' })]);
    expect(out.items).toEqual([expect.objectContaining({ id: 'F-aaaaaaaa', escalated: true })]);
  });
});

describe('gate + owner answers', () => {
  it('solObligations reports legacyDecisionPending + advisory and the completion gate never waits or hands back for Sol (advisor-only)', async () => {
    script(V('PHẢN BIỆN', [F({ severity: 'critical' })]));
    setCfg({ maxRounds: 1 });
    const r = await plan('p1');
    expect(r.outcome).toBe('DECISION_PENDING');
    const o = sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' });
    expect(o.decisionPending).toBeNull();
    expect(o.legacyDecisionPending).toEqual([{ phase: 'plan', ids: [ids()[0]] }]);
    expect(o.advisory).toEqual([expect.objectContaining({ phase: 'plan', id: ids()[0], severity: 'critical' })]);
    const g = ledgerMod.evaluateCompletion({ state: { taskInstanceId: 'T1', sessionId: SID }, payload: { session_id: SID }, ledger: {}, cwd: tmp });
    expect(g.gateRelease).not.toBe('sol-review-decision-pending');
    expect(g.outcome).not.toBe('handback');
    expect(g.missingEvidence.filter((m) => m.startsWith('sol-review'))).toEqual([]);
  });

  it('pending counter-reviews are listed in the obligations and the gate never blocks on them (advisor-only)', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1');
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' }).counterPending).toEqual(ids());
    const g = ledgerMod.evaluateCompletion({ state: { taskInstanceId: 'T1', sessionId: SID }, payload: { session_id: SID }, ledger: {}, cwd: tmp });
    expect(g.missingEvidence.filter((m) => m.startsWith('sol-review'))).toEqual([]);
    expect(g.continue).not.toBe(true);
  });

  it('ownerAnswers reads AskUserQuestion answers (non-sidechain only) and appears in userGoalSection', async () => {
    process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'cc');
    const dir = path.join(tmp, 'cc/projects', tmp.replace(/[^A-Za-z0-9]/g, '-')); fs.mkdirSync(dir, { recursive: true });
    const line = (o) => JSON.stringify(o);
    fs.writeFileSync(path.join(dir, 'sid1.jsonl'), [
      line({ type: 'user', sessionId: 'sid1', toolUseResult: { questions: [{ question: 'Q1' }], answers: { 'Allow production exception?': 'Yes, exception approved' } } }),
      line({ type: 'user', sessionId: 'sid1', isSidechain: true, toolUseResult: { questions: [{}], answers: { 'Sub question': 'SIDE' } } }),
      line({ type: 'user', toolUseResult: { stdout: 'nope' } }), 'not json',
      line({ type: 'user', sessionId: 'sid1', toolUseResult: { questions: [{}], answers: { 'Leaky?': `key ${['sk', 'ant', 'api03', 'A'.repeat(40)].join('-')}` } } }),
    ].join('\n'));
    const oa = adv.ownerAnswers(tmp, 'sid1');
    expect(oa).toContain('Q: Allow production exception? → A: Yes, exception approved');
    expect(oa).not.toContain('SIDE'); expect(oa).not.toMatch(/A{20}/);
    expect(adv.ownerAnswers(tmp, '../sid1')).toBe('');
    expect(adv.ownerAnswers(tmp, 'missing')).toBe('');
    expect(await adv.userGoalSection(tmp, 'sid1')).toMatch(/# OWNER ANSWERS[\s\S]*exception approved/);
  });
});

describe('Sol completeness — no drip-feeding', () => {
  it('round 1 demands one exhaustive pass; objections list all blockers; advisor gives complete advice', () => {
    const src = fs.readFileSync(path.join(RTDIR, 'sol-review.mjs'), 'utf8');
    expect(src).toMatch(/complete view in this single pass — every real blocking problem/);
    expect(src).toMatch(/at most 5 of the most valuable non-blocking suggestions/);
    expect(src).toMatch(/do not drip-feed/);
    expect(src).toMatch(/list all blocking problems together with what would satisfy each/);
    expect(adv.ADVISOR_PROMPT).toMatch(/COMPLETE advice in this one reply/);
    expect(adv.ADVISOR_PROMPT).not.toMatch(/At most a few non-critical items/);
    const items = Array.from({ length: 10 }, (_, i) => ({ kind: 'concern', title: `distinct concern number ${i} about module ${String.fromCharCode(97 + i)}`, detail: 'd', evidence: 'e', confidence: 'confirmed' }));
    const { items: kept } = adv.guardItems(items, []);
    expect(kept.length).toBe(8);
  });

  it('a decision on a plan finding sent with the next final call lands on that finding', async () => {
    script(V('ĐỒNG Ý', [F({ severity: 'minor', blocking: false })]), V('ĐẠT'));
    await plan('plan one'); const [id] = ids();
    fs.writeFileSync(path.join(tmp, '.gitignore'), 'fake\nbin\n.ukit\n'); // the fake reviewer's own files are not the candidate
    fs.writeFileSync(path.join(tmp, 'a.txt'), 'y\n');
    const fin = (counter) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'final', evidenceText: 'npm test exit 0', counter });
    const bad = await fin(cn(['R-00000000']));
    expect(bad).toMatchObject({ status: 'usage', reason: 'unknown finding id(s) in counter: R-00000000' });
    expect(calls()).toBe(1);
    expect(await fin(cn([id]))).toMatchObject({ status: 'done', verdict: 'ĐẠT' });
    expect(task().review.plan.findings[0]).toMatchObject({ id, status: 'ACCEPTED', counter: { decision: 'ACCEPTED', action: 'act' } });
    expect(task().review.final.findings).toEqual([]);
  });
});

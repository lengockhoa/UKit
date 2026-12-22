// Part 2 sections 16 and 17: the main agent decides, the reviewer advises. One real review ledger (the shipped sol-review
// runtime in a git repository) goes through a real disagreement; only the `codex` binary is a stand-in that returns scripted
// answers and counts its calls. Category: integration. 1 scenario, every state change comes from the product.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { seedGitRepo } from '../../helpers/gitSeed.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const sol = await import(pathToFileURL(path.join(REPO, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
const SID = 'l2-director';
const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path'); const a = process.argv.slice(2);
if (a[0] !== 'exec') process.exit(0);
const dir = process.env.FAKE_DIR; const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1;
fs.writeFileSync(path.join(dir, 'call-' + n), fs.readFileSync(0, 'utf8'));
fs.writeFileSync(a[a.indexOf('-o') + 1], fs.readFileSync(path.join(dir, 'answer.json'), 'utf8'));
`;
const REAL = { ref: 'new', status: 'open', severity: 'critical', blocking: true, root_cause: 'rounding is lost', issue: 'manday drops the second decimal', evidence: 'src/manday.js:3', new_evidence: '' };
const WRONG = { ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'permission check missing', issue: 'approve has no role check', evidence: 'src/approve.js', new_evidence: '' };

describe.skipIf(process.platform === 'win32')('UVE part 2: director and reviewer', () => {
  let base; let tmp; let dir; let saved; const s = {};
  const calls = () => fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length;
  const answer = (verdict, findings) => fs.writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ verdict, grounds: ['g'], findings }));
  const plan = (planText, counter) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText, counter });
  const final = (fingerprint, counter) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'final', fingerprint, counter });
  const ledger = (phase) => sol.readSolState(tmp, SID).tasks.T1.review[phase];
  const c = (id, decision, evidence, action = '') => ({ id, decision, evidence, action });

  beforeAll(async () => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l2-director-')));
    tmp = path.join(base, 'repo'); dir = path.join(base, 'fake'); for (const d of [tmp, dir, path.join(base, 'bin')]) fs.mkdirSync(d);
    fs.writeFileSync(path.join(base, 'bin/codex'), FAKE, { mode: 0o755 }); fs.writeFileSync(path.join(tmp, 'a.txt'), 'x\n');
    seedGitRepo(tmp);
    saved = { PATH: process.env.PATH, FAKE_DIR: process.env.FAKE_DIR };
    process.env.PATH = `${path.join(base, 'bin')}${path.delimiter}${saved.PATH}`; process.env.FAKE_DIR = dir;
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    const rs = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(rs, { recursive: true });
    fs.writeFileSync(path.join(rs, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' }));

    answer('PHẢN BIỆN', [REAL, WRONG]);
    s.r1 = await plan('p1');
    s.real = s.r1.findings.find((f) => f.severity === 'critical').id; s.wrong = s.r1.findings.find((f) => f.severity === 'major').id;
    s.ignored = await plan('p2'); s.callsAfterIgnored = calls();
    s.noEvidence = await plan('p2', [c(s.real, 'ACCEPTED', 'reproduced', 'round to 2'), c(s.wrong, 'REJECTED_WITH_EVIDENCE', 'no')]).catch((e) => ({ status: 'error', reason: e.message }));
    s.callsAfterNoEvidence = calls();
    answer('PHẢN BIỆN', [{ ...REAL, ref: s.real }, { ...WRONG, ref: s.wrong }]);
    s.r2 = await plan('p2', [c(s.real, 'ACCEPTED', 'reproduced with manday(12.34)', 'round to 2 decimals'), c(s.wrong, 'REJECTED_WITH_EVIDENCE', 'src/approve.js:4 calls canApprove; tests/permission.test.js covers it')]);
    s.dispute = ledger('plan').findings.find((f) => f.id === s.wrong).status;
    s.missingWhileDisputed = sol.solObligations(tmp, SID, 'T1', {}).missing;
    s.r3 = await plan('p3', [c(s.real, 'ACCEPTED', 'reproduced with manday(12.34)', 'plan step 2 rounds to 2 decimals'), c(s.wrong, 'REJECTED_WITH_EVIDENCE', 'the permission test fails when canApprove is removed')]);
    s.callsAtCap = calls();
    s.again = await plan('p3'); s.callsAfterCap = calls();
    s.kept = ledger('plan').findings;

    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { maxRounds: 1 } }));
    fs.writeFileSync(path.join(tmp, 'a.txt'), 'broken\n'); const fp = await sol.currentFingerprint(tmp);
    answer('CẦN SỬA', [REAL]);
    s.f1 = await final(fp); const id = s.f1.findings[0].id;
    s.promised = await final(fp, [c(id, 'ACCEPTED', 'agreed, this is a defect', 'will fix it')]);
    s.fixed = await final(fp, [c(id, 'ALREADY_RESOLVED', 'fixed in a.txt; the regression test passes')]);
    s.otherCandidate = sol.solObligations(tmp, SID, 'T1', { fingerprint: 'other' }).wouldMiss;
  }, 180_000);
  afterAll(() => { for (const k of Object.keys(saved)) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; fs.rmSync(base, { recursive: true, force: true }); });

  it('UVE-P2:L364 review rounds are bounded: after the third answer an unchanged candidate starts no further review', () => {
    expect([s.r1.round, s.r2.round, s.r3.round]).toEqual([1, 2, 3]);
    // The reviewer never agreed, yet the third round is the last one: the cap turns it into the main agent's decision.
    expect([s.r1.outcome, s.r2.outcome, s.r3.outcome]).toEqual(['CHANGES_REQUESTED', 'CHANGES_REQUESTED', 'PRIMARY_DECISION']);
    expect(s.callsAtCap).toBe(3);
    expect(s.callsAfterCap).toBe(3);
  });
  it('UVE-P2:L365 leaving the loop needs an answer to every finding: silence and a promise are both refused', () => {
    expect(s.ignored.status).toBe('counter-review-required');
    expect([...s.ignored.ids].sort()).toEqual([s.real, s.wrong].sort());
    expect(s.callsAfterIgnored).toBe(1);
    expect(s.f1.outcome).toBe('DECISION_PENDING');
    expect(s.promised.status).toBe('decision-required');
  });
  it('UVE-P2:L367 the main agent decides: its evidenced decision stands although the reviewer still objects', () => {
    expect(s.r3).toMatchObject({ solVerdict: 'PHẢN BIỆN', outcome: 'PRIMARY_DECISION', verdict: 'ĐỒNG Ý', primaryOverruled: [s.wrong] });
    expect([...s.r3.primaryDecided].sort()).toEqual([s.real, s.wrong].sort());
  });
  it('UVE-P2:L369 an open disagreement blocks nobody: every answer is advisory and no completion obligation is missing', () => {
    for (const r of [s.r1, s.r2, s.r3]) expect(r).toMatchObject({ advisory: true, gate: 'none' });
    expect(s.dispute).toBe('DISPUTED');
    expect(s.missingWhileDisputed).toEqual([]);
  });
  it('UVE-P2:L371 both sides of a disagreement are preserved: the finding, its evidence and each answer stay on disk', () => {
    expect(s.kept.map((f) => f.id).sort()).toEqual([s.real, s.wrong].sort());
    const w = s.kept.find((f) => f.id === s.wrong);
    expect(w).toMatchObject({ status: 'DISPUTED', issue: WRONG.issue, evidence: WRONG.evidence, counter: { decision: 'REJECTED_WITH_EVIDENCE' } });
    expect(w.history.filter((h) => h.note === 'counter:REJECTED_WITH_EVIDENCE')).toHaveLength(2);
  });
  it('UVE-P2:L372 the disputed claim is named: one row holds what the reviewer claims and what the main agent answers', () => {
    const row = s.r3.decisions.find((d) => d.id === s.wrong);
    expect(row).toMatchObject({ solView: WRONG.issue, primaryDecision: 'REJECTED_WITH_EVIDENCE', primaryReason: expect.stringContaining('the permission test fails when canApprove is removed') });
  });
  it('UVE-P2:L373 a claim is contested with evidence only: a bare rejection is refused before any reviewer call', () => {
    expect(JSON.stringify(s.noEvidence)).toMatch(/REJECTED_WITH_EVIDENCE requires evidence/);
    expect(s.callsAfterNoEvidence).toBe(1);
  });
  it('UVE-P2:L374 a confirmed defect is closed by the correction, not by agreeing with it, and only for that candidate', () => {
    expect(s.promised.status).toBe('decision-required');
    expect(s.fixed).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', verdict: 'ĐẠT' });
    expect(s.otherCandidate).toContain('sol-review-final-approval');
  });
});

// V5-07 wave-6 proofs: finding model validation, primary disposition evidence, stale final candidate. Pure functions plus fake codex.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from './w62SolHarness.js';

const sol = await load('sol-review.mjs');
const adv = await load('sol-advisor.mjs');

const F = (o = {}) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'rc', issue: 'iss', evidence: 'src/a.js', new_evidence: '', ...o });

describe('review response schema', () => {
  // V5-07 #101 #109 #110
  it('accepts a well formed verdict, with or without the verify field, and rejects extra keys', () => {
    const ok = { verdict: 'PHẢN BIỆN', grounds: ['g'], findings: [F()] };
    expect(sol.validateVerdict('plan', ok)).toBe(true);
    expect(sol.validateVerdict('plan', { ...ok, findings: [F({ verify: 'run tests' })] })).toBe(true);
    expect(sol.validateVerdict('plan', { ...ok, extra: 1 })).toBe(false);
    expect(sol.validateVerdict('plan', { ...ok, findings: [{ ...F(), surprise: 1 }] })).toBe(false);
  });

  // V5-07 #114 #101
  it('rejects a finding with an unknown severity or status and a verdict from the other phase', () => {
    expect(sol.validateVerdict('plan', { verdict: 'ĐỒNG Ý', grounds: [], findings: [F({ severity: 'huge' })] })).toBe(false);
    expect(sol.validateVerdict('plan', { verdict: 'ĐỒNG Ý', grounds: [], findings: [F({ status: 'maybe' })] })).toBe(false);
    expect(sol.validateVerdict('plan', { verdict: 'ĐẠT', grounds: [], findings: [] })).toBe(false);
    expect(sol.validateVerdict('final', { verdict: 'ĐẠT', grounds: [], findings: [] })).toBe(true);
  });

  // V5-07 #101
  it('the response schema requires the verify field so a finding names the check that confirms it', () => {
    expect(sol.FINAL_SCHEMA.properties.findings.items.required).toContain('verify');
    expect(sol.PLAN_SCHEMA.properties.findings.items.required).toEqual(expect.arrayContaining(['ref', 'severity', 'blocking', 'root_cause', 'issue', 'evidence']));
  });
});

describe('primary disposition needs evidence', () => {
  // V5-07 #123 #122
  it('a rejection, an already-resolved claim and an out-of-scope claim must carry at least 15 characters of evidence', () => {
    for (const decision of ['REJECTED_WITH_EVIDENCE', 'ALREADY_RESOLVED', 'OUT_OF_SCOPE']) {
      expect(sol.validateCounter([{ id: 'R-1', decision, evidence: 'short' }])).toMatch(/requires evidence/);
      expect(sol.validateCounter([{ id: 'R-1', decision, evidence: 'verified in src/a.js line 12' }])).toBeNull();
    }
    expect(sol.validateCounter([{ id: 'R-1', decision: 'ACCEPTED' }])).toBeNull();
  });

  // V5-07 #128 #189
  it('malformed counters are refused with the exact reason: non array, missing id, unknown decision, duplicate id', () => {
    expect(sol.validateCounter({})).toMatch(/JSON array/);
    expect(sol.validateCounter([{ decision: 'ACCEPTED' }])).toMatch(/string id/);
    expect(sol.validateCounter([{ id: 'R-1', decision: 'MAYBE' }])).toMatch(/decision must be one of/);
    expect(sol.validateCounter([{ id: 'R-1', decision: 'ACCEPTED' }, { id: 'R-1', decision: 'ACCEPTED' }])).toMatch(/duplicate id/);
  });
});

describe('closure is bound to the candidate', () => {
  // V5-07 #147 #184 #224
  it('a final approval counts only for the exact fingerprint it was given on', () => {
    // no task active -> nothing outstanding; the fingerprint comparison itself is covered through a stored final verdict
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w62-fp-'));
    try {
      sol.writeActivation(root, { sessionId: 'S', goal: 'g', details: {} });
      sol.bindActivation(root, { sessionId: 'S', taskInstanceId: 'T1' });
      const file = sol.solStateFile(root, 'S');
      const st = JSON.parse(fs.readFileSync(file, 'utf8'));
      st.tasks.T1.plan = { verdict: 'ĐỒNG Ý' };
      st.tasks.T1.final = { verdict: 'ĐẠT', fingerprint: 'fp-A' };
      fs.writeFileSync(file, JSON.stringify(st));
      expect(sol.solObligations(root, 'S', 'T1', { fingerprint: 'fp-A' }).wouldMiss).toEqual([]);
      expect(sol.solObligations(root, 'S', 'T1', { fingerprint: 'fp-B' }).wouldMiss).toEqual(['sol-review-final-approval']);
      expect(sol.planApprovedFor(root, 'S', 'T1')).toBe(true);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('advisor finding identity', () => {
  // V5-07 #114 #101
  it('the same finding worded differently keeps one id, and noise answers are dropped as not actionable', () => {
    const a = { kind: 'concern', title: 'Missing null check in exporter at src/a.js:12' };
    const b = { kind: 'concern', title: 'missing null check in exporter at src/a.js:99' };
    const led = [{ id: adv.findingId(a), title: a.title, kind: 'concern', status: 'open', binding: { rev: 'r' } }];
    const r = adv.guardItems([b], led, { rev: 'r' });
    expect(r.items).toEqual([]);
    expect(r.dropped[0]).toMatchObject({ reason: 'already-raised' });
    expect(adv.guardItems([{ kind: 'advice', title: 'LGTM' }]).dropped[0].reason).toBe('nothing-actionable');
  });

  // V5-07 #306
  it('the note budget keeps critical findings and drops the lowest severity first', () => {
    const items = [{ kind: 'advice', title: 'alpha unrelated wording one' }, { kind: 'critical', title: 'zeta data loss on delete' }, { kind: 'concern', title: 'beta race in writer queue' }];
    const r = adv.guardItems(items, [], { maxNotes: 1 });
    expect(r.items.map((i) => i.kind)).toEqual(['critical', 'concern']);
    expect(r.dropped).toEqual([expect.objectContaining({ reason: 'budget' })]);
  });
});

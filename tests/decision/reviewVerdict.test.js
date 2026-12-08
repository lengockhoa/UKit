// S2 / UNIC_DECISION_MIGRATION: review-verdict producer —
// template_project/.claude/ukit/index/review-verdict.mjs builds the bounded review.* batch (verdict +
// per-finding buckets) from whitelisted finding fields only, folds answers
// back, and carries the deterministic severity fallback that stays
// authoritative while decisionPlane.families.review.stage is 'off'.
import { describe, it, expect } from 'vitest';
import { parseBatchResponse } from '../../src/decision/protocol.js';
import {
  MAX_FINDINGS,
  MAX_CLAIM_LENGTH,
  buildReviewVerdictBatch,
  parseVerdictAnswer,
  deriveDeterministicVerdict,
  deriveDeterministicBucket,
} from '../../template_project/.claude/ukit/index/review-verdict.mjs';

const FINDINGS = [
  { id: 'F1', severity: 'critical', file: 'src/a.js', line: 12, claim: 'Null deref on empty list' },
  { id: 'F2', severity: 'important', file: 'src/b.js', line: 40, claim: 'Missing edge-case test' },
  { id: 'F3', severity: 'minor', file: 'src/c.js', line: 7, claim: 'Naming nit' },
];

function toolCall(name, args) {
  return {
    id: `call_${name}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  };
}

function okResponse(calls) {
  return {
    choices: [
      {
        finish_reason: 'tool_calls',
        message: { role: 'assistant', content: null, tool_calls: calls },
      },
    ],
  };
}

describe('buildReviewVerdictBatch', () => {
  it('builds one verdict question plus one bucket question per finding (solo mode)', () => {
    const { questions, verdictDecisionKey, findings } = buildReviewVerdictBatch({ findings: FINDINGS });
    expect(verdictDecisionKey).toBe('review.verdict.v1');
    expect(questions).toHaveLength(1 + FINDINGS.length);
    expect(questions[0].decisionKey).toBe('review.verdict.v1');
    expect(questions[0].kind).toBe('choice');
    expect(questions[0].candidates).toEqual(['APPROVED', 'APPROVED-WITH-MINOR', 'CHANGES-REQUESTED', 'CRITICAL']);
    const bucketKeys = questions.slice(1).map((q) => q.decisionKey);
    expect(bucketKeys).toEqual([
      'review.finding-bucket.v1#F1',
      'review.finding-bucket.v1#F2',
      'review.finding-bucket.v1#F3',
    ]);
    expect(findings.map((f) => f.id)).toEqual(['F1', 'F2', 'F3']);
  });

  it('panel mode swaps the verdict key to review.panel-verdict.v1', () => {
    const { questions, verdictDecisionKey } = buildReviewVerdictBatch({ findings: FINDINGS, mode: 'panel' });
    expect(verdictDecisionKey).toBe('review.panel-verdict.v1');
    expect(questions[0].decisionKey).toBe('review.panel-verdict.v1');
  });

  it('caps the batch at MAX_FINDINGS findings / 1+MAX questions', () => {
    const many = Array.from({ length: MAX_FINDINGS + 10 }, (_, i) => ({
      id: `F${i}`, severity: 'minor', file: 'x.js', line: i, claim: `c${i}`,
    }));
    const { questions, findings } = buildReviewVerdictBatch({ findings: many });
    expect(findings).toHaveLength(MAX_FINDINGS);
    expect(questions).toHaveLength(1 + MAX_FINDINGS);
  });

  it('whitelists finding fields — diff hunks, prose, and extras never reach the packet', () => {
    const dirty = [{
      id: 'F1',
      severity: 'critical',
      file: 'src/a.js',
      line: 5,
      claim: 'Real claim',
      diff: '- secret\n+ leaked',
      hunk: '@@ -1,3 @@',
      rationale: 'long reasoning prose',
      secret: 'AKIAIOSFODNN7EXAMPLE',
      nested: { raw: 'payload' },
    }];
    const { statePacket, findings } = buildReviewVerdictBatch({ findings: dirty });
    expect(Object.keys(findings[0]).sort()).toEqual(['claim', 'id', 'location', 'severity']);
    const serialized = JSON.stringify(statePacket);
    for (const leaked of ['secret', 'hunk', 'rationale', 'AKIAIOSFODNN7EXAMPLE', '@@ -1,3 @@', 'long reasoning prose']) {
      expect(serialized.includes(leaked)).toBe(false);
    }
    expect(findings[0].location).toBe('src/a.js:5');
  });

  it('truncates claim text at MAX_CLAIM_LENGTH with a marker', () => {
    const { findings } = buildReviewVerdictBatch({
      findings: [{ id: 'F1', severity: 'minor', file: 'a.js', line: 1, claim: 'x'.repeat(500) }],
    });
    expect(findings[0].claim.length).toBe(MAX_CLAIM_LENGTH);
    expect(findings[0].claim.endsWith('…')).toBe(true);
  });

  it('never leaves a lone surrogate when the cut lands inside an emoji pair', () => {
    for (let pad = MAX_CLAIM_LENGTH - 4; pad <= MAX_CLAIM_LENGTH; pad += 1) {
      const { findings } = buildReviewVerdictBatch({
        findings: [{ id: 'F1', severity: 'minor', file: 'a.js', line: 1, claim: 'x'.repeat(pad) + '😀'.repeat(40) }],
      });
      const body = findings[0].claim.slice(0, -1);
      expect(findings[0].claim.endsWith('…')).toBe(true);
      expect(/[\ud800-\udbff]$/.test(body)).toBe(false);
      expect(/^[\udc00-\udfff]/.test(body)).toBe(false);
    }
  });

  it('is byte-deterministic — same findings produce the same batchId and packet', () => {
    const a = buildReviewVerdictBatch({ findings: FINDINGS });
    const b = buildReviewVerdictBatch({ findings: FINDINGS });
    expect(a.batch.batchId).toBe(b.batch.batchId);
    expect(JSON.stringify(a.batch)).toBe(JSON.stringify(b.batch));
  });

  it('never throws on garbage input — sanitizes to an empty finding set', () => {
    for (const input of [
      undefined,
      { findings: 'not-an-array' },
      { findings: [null, 42, 'x', { severity: {} }] },
      { findings: null, mode: {} },
    ]) {
      const result = buildReviewVerdictBatch(input);
      expect(result.questions.length).toBeGreaterThanOrEqual(1);
      expect(result.questions[0].kind).toBe('choice');
    }
    const { findings } = buildReviewVerdictBatch({ findings: [null, 42, 'x'] });
    expect(findings).toHaveLength(3); // placeholders still get stable ids
    expect(findings.map((f) => f.id)).toEqual(['F1', 'F2', 'F3']);
    expect(findings.every((f) => f.severity === 'unknown')).toBe(true);
  });
});

describe('deterministic fallback (authoritative while stage is off)', () => {
  it('any critical finding → CHANGES-REQUESTED', () => {
    expect(deriveDeterministicVerdict(FINDINGS)).toBe('CHANGES-REQUESTED');
  });
  it('≥1 important (no critical) → APPROVED-WITH-MINOR', () => {
    expect(deriveDeterministicVerdict(FINDINGS.slice(1))).toBe('APPROVED-WITH-MINOR');
  });
  it('only minor findings → APPROVED', () => {
    expect(deriveDeterministicVerdict([FINDINGS[2]])).toBe('APPROVED');
  });
  it('empty findings → APPROVED', () => {
    expect(deriveDeterministicVerdict([])).toBe('APPROVED');
    expect(deriveDeterministicVerdict(null)).toBe('APPROVED');
  });
  it('unclassified severity counts conservatively → APPROVED-WITH-MINOR', () => {
    expect(deriveDeterministicVerdict([{ severity: 'weird' }])).toBe('APPROVED-WITH-MINOR');
  });
  it('bucket: minor → Noted; critical/important/unknown → Act on', () => {
    expect(deriveDeterministicBucket({ severity: 'minor' })).toBe('Noted');
    expect(deriveDeterministicBucket({ severity: 'critical' })).toBe('Act on');
    expect(deriveDeterministicBucket({ severity: 'important' })).toBe('Act on');
    expect(deriveDeterministicBucket({ severity: '??' })).toBe('Act on');
    expect(deriveDeterministicBucket(null)).toBe('Act on');
  });
});

describe('parseVerdictAnswer', () => {
  it('folds a valid batch into verdict + per-finding buckets', () => {
    const { questions, findings } = buildReviewVerdictBatch({ findings: FINDINGS });
    const parsed = parseBatchResponse(okResponse([
      toolCall('review.verdict.v1', { value: 'CHANGES-REQUESTED', confidence: 0.9 }),
      toolCall('review.finding-bucket.v1#F1', { value: 'Act on' }),
      toolCall('review.finding-bucket.v1#F2', { value: 'Act on' }),
      toolCall('review.finding-bucket.v1#F3', { value: 'Dismissed' }),
    ]), questions);
    const folded = parseVerdictAnswer(parsed, { findings });
    expect(folded.status).toBe('accepted');
    expect(folded.verdict).toBe('CHANGES-REQUESTED');
    expect(folded.verdictStatus).toBe('valid');
    expect(folded.buckets).toEqual([
      { findingId: 'F1', bucket: 'Act on', bucketStatus: 'valid' },
      { findingId: 'F2', bucket: 'Act on', bucketStatus: 'valid' },
      { findingId: 'F3', bucket: 'Dismissed', bucketStatus: 'valid' },
    ]);
  });

  it('out-of-enum verdict is rejected → verdict null, verdictStatus invalid', () => {
    const { questions, findings } = buildReviewVerdictBatch({ findings: FINDINGS });
    const parsed = parseBatchResponse(okResponse([
      toolCall('review.verdict.v1', { value: 'LGTM' }),
    ]), questions);
    const folded = parseVerdictAnswer(parsed, { findings });
    expect(folded.verdict).toBeNull();
    expect(folded.verdictStatus).toBe('invalid');
    // unanswered bucket questions were answered invalid (missing-answer) by
    // the batch — they stay at their deterministic bucket value, flagged.
    expect(folded.buckets.every((b) => b.bucketStatus === 'invalid')).toBe(true);
  });

  it('malformed arguments / abstained responses degrade to null verdict', () => {
    const { questions, findings } = buildReviewVerdictBatch({ findings: FINDINGS });
    const malformed = parseBatchResponse(okResponse([
      { id: 'x', type: 'function', function: { name: 'review.verdict.v1', arguments: '{bad' } },
    ]), questions);
    expect(parseVerdictAnswer(malformed, { findings }).verdict).toBeNull();

    const abstained = parseBatchResponse(okResponse([]), questions);
    const folded = parseVerdictAnswer(abstained, { findings });
    expect(folded.status).toBe('abstained');
    expect(folded.verdict).toBeNull();
    expect(folded.verdictStatus).toBe('invalid');
  });

  it('invalid bucket answers keep the finding but mark bucketStatus invalid', () => {
    const { questions, findings } = buildReviewVerdictBatch({ findings: FINDINGS });
    const parsed = parseBatchResponse(okResponse([
      toolCall('review.verdict.v1', { value: 'APPROVED' }),
      toolCall('review.finding-bucket.v1#F1', { value: 'Whatever' }),
    ]), questions);
    const folded = parseVerdictAnswer(parsed, { findings });
    expect(folded.verdict).toBe('APPROVED');
    const f1 = folded.buckets.find((b) => b.findingId === 'F1');
    expect(f1.bucketStatus).toBe('invalid');
    expect(f1.bucket).toBe('Act on'); // conservative default, never dropped
  });

  it('never throws on garbage input — null, string, cyclic result', () => {
    for (const garbage of [null, undefined, 'x', 42, { answers: 'nope' }, { answers: [null, 'x'] }]) {
      const folded = parseVerdictAnswer(garbage);
      expect(folded).toMatchObject({ verdict: null, buckets: [] });
    }
    const cyclic = {};
    cyclic.self = cyclic;
    expect(() => parseVerdictAnswer(cyclic)).not.toThrow();
  });
});

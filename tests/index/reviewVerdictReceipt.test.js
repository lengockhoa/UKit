// Decision-plane audit receipts for the review-verdict boundary (decisions.tsv).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const FINDINGS = [
  { id: 'F1', severity: 'critical', file: 'src/a.js', line: 1, claim: 'SECRET-CLAIM-TEXT' },
  { id: 'F2', severity: 'minor', file: 'src/b.js', line: 2, claim: 'nit' },
];
const mod = () => import('../../template_project/.claude/ukit/index/review-verdict.mjs');
const srcMod = () => import('../../src/decision/reviewVerdict.js');
const cfg = (stage) => ({ decisionPlane: { enabled: true, stage: 'off', families: { review: { stage } } } });
const answers = (verdict) => ({
  status: 'accepted', checkpoint: 'cp1', latencyClass: 'fast',
  answers: [{ decisionKey: 'review.verdict.v1', kind: 'choice', value: verdict, validationStatus: 'valid' }],
});

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'rv-receipt-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
const rows = async () => {
  const raw = await fs.readFile(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8').catch(() => '');
  return raw.split('\n').filter(Boolean).slice(1).map((l) => l.split('\t'));
};

describe('review-verdict receipts', () => {
  it('applied row when the model verdict is used', async () => {
    const { runReviewVerdict } = await mod();
    const out = await runReviewVerdict({ findings: FINDINGS, config: cfg('default'), projectRoot: root,
      requestBatchImpl: async () => answers('CRITICAL') });
    expect(out.verdictSource).toBe('model');
    const r = await rows();
    expect(r).toHaveLength(1);
    expect(r[0][1]).toBe('decision-plane');
    expect(r[0][2]).toBe('review-verdict-applied');
    expect(r[0][3]).toBe('stage=default');
    expect(r[0][5]).toContain('agree=disagree');
    expect(r[0].join('\t')).not.toContain('SECRET-CLAIM-TEXT');
  });

  it('shadow stage writes a shadow row', async () => {
    const { runReviewVerdict } = await mod();
    await runReviewVerdict({ findings: FINDINGS, config: cfg('shadow'), projectRoot: root,
      requestBatchImpl: async () => answers('CHANGES-REQUESTED') });
    const r = await rows();
    expect(r).toHaveLength(1);
    expect(r[0][2]).toBe('review-verdict-shadow');
    expect(r[0][5]).toContain('agree=agree');
  });

  it('fallback row carries code and http status', async () => {
    const calls = [];
    const { runReviewVerdict } = await mod();
    await runReviewVerdict({ findings: FINDINGS, config: cfg('default'), projectRoot: root,
      requestBatchImpl: async () => ({ status: 'unavailable', fallbackCode: 'http-error', httpStatus: 503, answers: [] }),
      appendDecisionImpl: (_r, receipt) => { calls.push(receipt); } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ kind: 'fallback', boundary: 'review-verdict', fallbackCode: 'http-error:503',
      agreement: 'unknown', checkpoint: 'no-checkpoint' });
  });

  it('stage off writes no row and no projectRoot skips writer', async () => {
    const { runReviewVerdict } = await mod();
    await runReviewVerdict({ findings: FINDINGS, config: cfg('off'), projectRoot: root });
    expect(await rows()).toHaveLength(0);
    const calls = [];
    await runReviewVerdict({ findings: FINDINGS, config: cfg('default'),
      requestBatchImpl: async () => answers('CRITICAL'), appendDecisionImpl: (...a) => { calls.push(a); } });
    expect(calls).toHaveLength(0);
  });

  it('writer throwing or rejecting leaves the verdict unchanged', async () => {
    const { runReviewVerdict } = await mod();
    const base = await runReviewVerdict({ findings: FINDINGS, config: cfg('default'), projectRoot: root,
      requestBatchImpl: async () => answers('CRITICAL'), appendDecisionImpl: () => {} });
    const thrown = await runReviewVerdict({ findings: FINDINGS, config: cfg('default'), projectRoot: root,
      requestBatchImpl: async () => answers('CRITICAL'), appendDecisionImpl: () => { throw new Error('boom'); } });
    const rejected = await runReviewVerdict({ findings: FINDINGS, config: cfg('default'), projectRoot: root,
      requestBatchImpl: async () => answers('CRITICAL'), appendDecisionImpl: async () => { throw new Error('boom'); } });
    expect(thrown).toEqual(base);
    expect(rejected).toEqual(base);
  });

  it('receipt fields match between mjs and src twin', async () => {
    const cli = await mod();
    const src = await srcMod();
    for (const [stage, verdict] of [['default', 'CRITICAL'], ['default', 'APPROVED'], ['shadow', 'CRITICAL']]) {
      const built = cli.buildReviewVerdictBatch({ findings: FINDINGS });
      const result = { ...answers(verdict), httpStatus: 200 };
      const emitted = cli.foldBatchResult
        ? cli.foldBatchResult(result, built, 'solo', stage)
        : null;
      const a = cli.buildReviewVerdictReceipt({ emitted: emitted ?? { stage, verdictSource: 'model', outcomeClass: 'accepted' }, batchResult: result, built });
      const b = src.buildReviewVerdictReceipt({ emitted: emitted ?? { stage, verdictSource: 'model', outcomeClass: 'accepted' }, batchResult: result, built });
      expect(a).toEqual(b);
    }
  });
});

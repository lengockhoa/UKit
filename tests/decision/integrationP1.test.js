import { describe, it, expect } from 'vitest';
import { encodeQuestion, parseBatchResponse } from '../../src/decision/protocol.js';
import { createDecisionClient } from '../../src/decision/client.js';
import * as adapter from '../../template_project/.claude/ukit/index/unic-decision.mjs';
import { runFixture } from '../../template_project/.claude/ukit/index/review-verdict.mjs';

const response = calls => ({ choices: [{ message: { tool_calls: calls }, finish_reason: 'tool_calls' }] });
const call = (name, args) => ({ function: { name, arguments: JSON.stringify(args) } });

describe('P1 lossless ordinal contract', () => {
  for (const api of [{ encodeQuestion, parseBatchResponse }, adapter]) {
    for (const n of [3, 5]) {
      it(`round trips every ${n}-level ordinal as explicit choice`, () => {
        const q = { decisionKey: `score.${n}`, kind: 'score', instruction: 'Select depth', candidates: Array.from({ length: n }, (_, i) => `depth-${i}`) };
        expect(api.encodeQuestion(q).function.parameters.properties.value.enum).toEqual(q.candidates);
        q.candidates.forEach((label, i) => {
          const result = api.parseBatchResponse(response([call(q.decisionKey, { choice: label })]), [q]);
          expect(result.answers[0].value).toBe(i + 1);
          expect(result.answers[0].kind).toBe('score');
        });
        for (const value of [0, 1, 2, 0.5, 'unknown']) {
          expect(api.parseBatchResponse(response([call(q.decisionKey, { score: value })]), [q]).answers[0].validationStatus).toBe('invalid');
        }
        expect(api.parseBatchResponse(response([]), [q]).status).toBe('abstained');
        expect(api.parseBatchResponse(response([call(q.decisionKey, { choice: q.candidates[0] }), call(q.decisionKey, { choice: q.candidates[1] })]), [q]).status).toBe('invalid');
        expect(() => api.encodeQuestion({ ...q, candidates: ['same', 'same'] })).toThrow();
      });
    }
  }
});

describe('P1 configured request limits', () => {
  for (const config of [{ maxBatchQuestions: 1 }, { maxEnumLabels: 1 }]) {
    it(`fails closed without transport ${JSON.stringify(config)}`, async () => {
      let calls = 0;
      const transport = () => { calls++; throw new Error('network prohibited'); };
      const batch = { statePacket: {}, questions: [1, 2].map(i => ({ decisionKey: `q${i}`, kind: 'choice', candidates: ['yes', 'no'] })) };
      const source = createDecisionClient({ config: { decisionPlane: config }, transport });
      for (const result of [await source.requestBatch(batch), await adapter.requestBatch(batch, { config: { decisionPlane: config }, transport })]) {
        expect(result.status).toBe('unsupported');
        expect(result.answers).toEqual([]);
      }
      expect(calls).toBe(0);
    });
  }
});

it('critical full finding cannot be approved or dismissed', () => {
  const findings = [{ id: 'critical-1', severity: 'critical', summary: 'Unsafe change' }];
  const built = runFixture({ findings });
  const result = runFixture({ findings, response: response(built.questions.map(q => call(q.decisionKey, { value: q.candidates.includes('APPROVED') ? 'APPROVED' : 'Dismissed' }))) });
  expect(result.verdict).toBe('CHANGES-REQUESTED');
  expect(result.buckets[0].bucket).toBe('Act on');
});

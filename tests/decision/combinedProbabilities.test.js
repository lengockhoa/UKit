// V5-03 #460: the combined `decide` tool asks for an OPTIONAL per-label distribution on every
// choice question, so the accept policy (selected-label probability >= threshold) can apply a
// confident answer instead of always refusing with 'no-confidence'. The distribution is validated
// fail-closed: anything inconsistent drops it (answer kept, probabilities null).
import { describe, expect, it } from 'vitest';
import { COMBINED_TOOL, encodeBatch, parseBatchResponse, PROBABILITY_SUFFIX } from '../../template_project/.claude/ukit/index/unic-decision.mjs';
import { decideAcceptance } from '../../template_project/.claude/ukit/index/decision-accept.mjs';

const KIND = { decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick.', candidates: ['fix', 'feature', 'docs'], askProbabilities: true };
const NOUL = { decisionKey: 'capability.impact.v1', kind: 'noul', instruction: 'High impact?' };
const P = `${KIND.decisionKey}${PROBABILITY_SUFFIX}`;
const resp = (args) => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [
  { id: 'c1', type: 'function', function: { name: COMBINED_TOOL, arguments: JSON.stringify(args) } },
] } }] });
const parse = (args) => parseBatchResponse(resp(args), [KIND, NOUL]);

describe('combined decide: optional per-label probabilities', () => {
  it('requests an optional distribution for choice questions only; required fields are unchanged', () => {
    const params = encodeBatch({ model: 'm', statePacket: {}, questions: [KIND, NOUL] }).tools[0].function.parameters;
    expect(params.required).toEqual([KIND.decisionKey, NOUL.decisionKey]);
    expect(Object.keys(params.properties[P].properties)).toEqual(KIND.candidates);
    expect(params.properties[`${NOUL.decisionKey}${PROBABILITY_SUFFIX}`]).toBeUndefined();
    // a choice question that did not opt in (e.g. review findings, capped at 8 fields) is unchanged
    const plain = encodeBatch({ model: 'm', statePacket: {}, questions: [{ ...KIND, askProbabilities: undefined }] }).tools[0].function.parameters;
    expect(Object.keys(plain.properties)).toEqual([KIND.decisionKey]);
    // gateway constraint is on the TOOL name, which stays 'decide'
    expect(COMBINED_TOOL).toMatch(/^[a-zA-Z0-9_-]+$/);
  });

  it('a consistent distribution is kept (uncalibrated) and is not counted as an ignored field', () => {
    const r = parse({ [KIND.decisionKey]: 'fix', [P]: { fix: 0.9, feature: 0.07, docs: 0.03 }, [NOUL.decisionKey]: false });
    expect(r.status).toBe('accepted');
    expect(r.ignoredFields).toBe(0);
    const a = r.answers.find((x) => x.decisionKey === KIND.decisionKey);
    expect(a).toMatchObject({ value: 'fix', probabilities: { fix: 0.9, feature: 0.07, docs: 0.03 }, calibration: 'uncalibrated', confidence: null });
  });

  it('omitted distribution: answer still valid, probabilities null (backward compatible)', () => {
    const a = parse({ [KIND.decisionKey]: 'docs', [NOUL.decisionKey]: true }).answers[0];
    expect(a).toMatchObject({ validationStatus: 'valid', value: 'docs', probabilities: null, calibration: 'unknown' });
  });

  for (const [name, dist] of [
    ['top label differs from the chosen value', { fix: 0.2, feature: 0.8 }],
    ['tie with the chosen value', { fix: 0.5, feature: 0.5 }],
    ['label outside the candidates', { fix: 0.9, other: 0.1 }],
    ['out-of-range number', { fix: 1.4 }],
    ['sum far from 1', { fix: 0.5, feature: 0.1 }],
    ['not an object', [0.9, 0.1]],
    ['chosen value missing', { feature: 0.4, docs: 0.6 }],
  ]) {
    it(`fails closed (null, answer kept) when: ${name}`, () => {
      const a = parse({ [KIND.decisionKey]: 'fix', [P]: dist, [NOUL.decisionKey]: true }).answers[0];
      expect(a.validationStatus).toBe('valid');
      expect(a.probabilities).toBeNull();
    });
  }

  it('end to end with the accept policy: a stated (uncalibrated) distribution never crosses the hard threshold (spec §7/§11)', () => {
    const accept = (dist) => {
      const args = { [KIND.decisionKey]: 'fix', [NOUL.decisionKey]: true };
      if (dist) args[P] = dist;
      return decideAcceptance({
        result: { ...parse(args), status: 'accepted' },
        decisionKey: KIND.decisionKey, candidates: KIND.candidates, deterministicValue: 'feature',
        policy: { enabled: true, threshold: 0.8 },
      });
    };
    const high = accept({ fix: 0.92, feature: 0.05, docs: 0.03 });
    expect(high).toMatchObject({ applied: false, value: 'feature', reason: 'uncalibrated' });
    // the stated probability stays on the receipt as shadow evidence for held-out calibration
    expect(high.receipt).toMatchObject({ applied: false, appliedValue: 'feature', confidence: 0.92 });
    expect(accept({ fix: 0.6, feature: 0.3, docs: 0.1 })).toMatchObject({ applied: false, reason: 'uncalibrated' });
    expect(accept(null)).toMatchObject({ applied: false, reason: 'no-confidence' });
  });

  it('a near-tied stated distribution is not an owner choice list: no equivalent-options from uncalibrated output', () => {
    const args = { [KIND.decisionKey]: 'fix', [NOUL.decisionKey]: true, [P]: { fix: 0.5, feature: 0.47, docs: 0.03 } };
    const o = decideAcceptance({
      result: { ...parse(args), status: 'accepted' },
      decisionKey: KIND.decisionKey, candidates: KIND.candidates, deterministicValue: 'feature',
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 },
    });
    expect(o).toMatchObject({ applied: false, value: 'feature', reason: 'uncalibrated' });
    expect(o.choice).toBeUndefined();
    expect(o.receipt.choice).toBeUndefined();
  });

  it('calibration-eligible probabilities keep the existing threshold behaviour', () => {
    const result = { status: 'accepted', answers: [{ decisionKey: KIND.decisionKey, value: 'fix', validationStatus: 'valid', calibration: 'eligible', probabilities: { fix: 0.9, feature: 0.1 }, confidence: null }] };
    expect(decideAcceptance({ result, decisionKey: KIND.decisionKey, candidates: KIND.candidates, deterministicValue: 'feature', policy: { enabled: true, threshold: 0.8 } }))
      .toMatchObject({ applied: true, value: 'fix' });
  });
});

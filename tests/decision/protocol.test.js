import { describe, it, expect } from 'vitest';
import * as templateProtocol from '../../template_project/.claude/ukit/index/unic-decision.mjs';
import {
  COMBINED_TOOL,
  encodeQuestion,
  encodeBatch,
  parseBatchResponse,
  classifyLanguage,
} from '../../src/decision/protocol.js';

const QUESTIONS = [
  {
    decisionKey: 'route.intent-kind.v1',
    kind: 'choice',
    instruction: 'Pick the intent kind.',
    candidates: ['fix', 'feature', 'docs'],
  },
  {
    decisionKey: 'route.rigor.v1',
    kind: 'choice',
    instruction: 'Pick the rigor level.',
    candidates: ['r0', 'r1', 'r2'],
  },
  {
    decisionKey: 'capability.impact.v1',
    kind: 'noul',
    instruction: 'Is the change high impact?',
  },
];

function toolCall(name, args) {
  return {
    id: `call_${name}`,
    type: 'function',
    function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
  };
}

function fixtureResponse(calls) {
  return {
    choices: [
      {
        finish_reason: 'tool_calls',
        message: { role: 'assistant', content: null, tool_calls: calls },
      },
    ],
  };
}

describe('encodeQuestion', () => {
  it('encodes a choice question as a string-enum function tool', () => {
    const tool = encodeQuestion(QUESTIONS[0]);
    expect(tool.type).toBe('function');
    expect(tool.function.name).toBe('route.intent-kind.v1');
    expect(tool.function.description).toContain('intent kind');
    const value = tool.function.parameters.properties.value;
    expect(value.type).toBe('string');
    expect(value.enum).toEqual(['fix', 'feature', 'docs']);
    // exactly one decision-bearing property
    expect(Object.keys(tool.function.parameters.properties)).toEqual(['value']);
  });

  it('encodes a noul question as a boolean property', () => {
    const tool = encodeQuestion(QUESTIONS[2]);
    expect(tool.function.parameters.properties.value.type).toBe('boolean');
  });

  it('encodes a score question as an integer with an ordered legend', () => {
    const tool = encodeQuestion({
      decisionKey: 'verify.depth.v1',
      kind: 'score',
      instruction: 'Rate required verification depth.',
      candidates: ['shallow', 'standard', 'deep'],
    });
    const value = tool.function.parameters.properties.value;
    expect(value.type).toBe('string');
    expect(value.enum).toEqual(['shallow', 'standard', 'deep']);
    expect(tool.function.description).toContain('1="shallow"');
    expect(tool.function.description).toContain('3="deep"');
  });
});

describe('encodeBatch', () => {
  it('builds an OpenAI-compatible chat/completions body', () => {
    const body = encodeBatch({
      model: 'unic-decision/laya-multilingual',
      statePacket: { stateVersion: 1, taskClass: 'fix' },
      questions: QUESTIONS,
    });
    expect(body.model).toBe('unic-decision/laya-multilingual');
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe('user');
    expect(typeof body.messages[0].content).toBe('string');
    expect(JSON.parse(body.messages[0].content).taskClass).toBe('fix');
    // Multi-question batches go out as ONE combined tool (the current decision
    // model returns one tool call per response): one required field per question.
    expect(body.tools).toHaveLength(1);
    expect(body.tools[0].function.name).toBe(COMBINED_TOOL);
    const params = body.tools[0].function.parameters;
    expect(params.required).toEqual(QUESTIONS.map((q) => q.decisionKey));
    expect(params.properties['route.intent-kind.v1'].enum).toEqual(QUESTIONS[0].candidates);
  });

  it('sends a single question through the combined tool too (gateway tool names must match ^[a-zA-Z0-9_-]+$)', () => {
    const body = encodeBatch({ model: 'm', statePacket: {}, questions: [QUESTIONS[0]] });
    expect(body.tools).toHaveLength(1);
    expect(body.tools[0].function.name).toBe(COMBINED_TOOL);
    expect(body.tools[0].function.name).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(body.tools[0].function.parameters.required).toEqual(['route.intent-kind.v1']);
  });
});

describe('parseBatchResponse — combined decide call', () => {
  const combined = (args) => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [
    { id: 'c1', type: 'function', function: { name: COMBINED_TOOL, arguments: typeof args === 'string' ? args : JSON.stringify(args) } },
  ] } }] });

  it('splits one combined call into per-question answers with the usual validation', () => {
    const first = QUESTIONS[0];
    const args = Object.fromEntries(QUESTIONS.map((q) => [q.decisionKey, q.kind === 'noul' ? true : q.candidates[0]]));
    args[first.decisionKey] = 'not-in-enum';
    const r = parseBatchResponse(combined(args), QUESTIONS);
    expect(r.answers).toHaveLength(QUESTIONS.length);
    expect(r.answers[0]).toMatchObject({ decisionKey: first.decisionKey, validationStatus: 'invalid', fallbackCode: 'out-of-enum' });
    expect(r.answers.slice(1).every((a) => a.validationStatus === 'valid')).toBe(true);
    expect(r.status).toBe('partial');
  });

  it('a missing field is missing-answer; malformed arguments invalidate every question; extra keys are ignored', () => {
    const [a, b] = QUESTIONS;
    const partial = parseBatchResponse(combined({ [a.decisionKey]: a.candidates[0], extra: 'x' }), [a, b]);
    expect(partial.answers.find((x) => x.decisionKey === b.decisionKey).fallbackCode).toBe('missing-answer');
    expect(partial.answers.find((x) => x.decisionKey === 'extra')).toBeUndefined();
    const bad = parseBatchResponse(combined('not-json'), [a, b]);
    expect(bad.status).toBe('invalid');
  });
});

describe('parseBatchResponse', () => {
  it('parses a well-formed 3-question batch into normalized answers', () => {
    const response = fixtureResponse([
      toolCall('route.intent-kind.v1', {
        value: 'fix',
        probabilities: { fix: 0.8, feature: 0.1, docs: 0.1 },
        confidence: 0.8,
        actProbability: 0.9,
      }),
      toolCall('route.rigor.v1', { value: 'r1' }),
      toolCall('capability.impact.v1', { value: true }),
    ]);
    const result = parseBatchResponse(response, QUESTIONS);
    expect(result.status).toBe('accepted');
    expect(result.finishReason).toBe('tool_calls');
    expect(result.answers).toHaveLength(3);

    const [intent, rigor, impact] = result.answers;
    expect(intent).toMatchObject({
      decisionKey: 'route.intent-kind.v1',
      kind: 'choice',
      value: 'fix',
      probabilities: { fix: 0.8, feature: 0.1, docs: 0.1 },
      confidence: 0.8,
      actProbability: 0.9,
      calibration: 'eligible',
      validationStatus: 'valid',
    });
    expect(rigor).toMatchObject({
      decisionKey: 'route.rigor.v1',
      value: 'r1',
      calibration: 'unknown',
      validationStatus: 'valid',
    });
    // noul boolean normalizes to P(true)
    expect(impact).toMatchObject({
      decisionKey: 'capability.impact.v1',
      kind: 'noul',
      value: 1,
      validationStatus: 'valid',
    });
  });

  it('invalidates only the affected questions on malformed/duplicate/out-of-enum answers', () => {
    const questions = [
      ...QUESTIONS,
      {
        decisionKey: 'verify.depth.v1',
        kind: 'choice',
        instruction: 'Pick depth.',
        candidates: ['shallow', 'deep'],
      },
    ];
    const response = fixtureResponse([
      toolCall('route.intent-kind.v1', '{not json'),
      toolCall('route.rigor.v1', { value: 'r1' }),
      toolCall('route.rigor.v1', { value: 'r2' }), // duplicate name
      toolCall('capability.impact.v1', { value: 'r9' }), // out-of-enum for noul
      toolCall('verify.depth.v1', { value: 'deep' }),
    ]);
    const result = parseBatchResponse(response, questions);
    expect(result.status).toBe('partial');

    const byKey = Object.fromEntries(result.answers.map((a) => [a.decisionKey, a]));
    expect(byKey['route.intent-kind.v1'].validationStatus).toBe('invalid');
    expect(byKey['route.intent-kind.v1'].fallbackCode).toBe('malformed-arguments');
    expect(byKey['route.rigor.v1'].validationStatus).toBe('invalid');
    expect(byKey['route.rigor.v1'].fallbackCode).toBe('duplicate-answer');
    expect(byKey['capability.impact.v1'].validationStatus).toBe('invalid');
    expect(byKey['verify.depth.v1'].validationStatus).toBe('valid');
    expect(byKey['verify.depth.v1'].value).toBe('deep');
  });

  it('marks missing answers invalid and reports partial', () => {
    const response = fixtureResponse([toolCall('route.intent-kind.v1', { value: 'fix' })]);
    const result = parseBatchResponse(response, QUESTIONS);
    expect(result.status).toBe('partial');
    const missing = result.answers.find((a) => a.decisionKey === 'route.rigor.v1');
    expect(missing.validationStatus).toBe('invalid');
    expect(missing.fallbackCode).toBe('missing-answer');
  });

  it('reports abstained when the model returns no tool calls', () => {
    const result = parseBatchResponse(fixtureResponse([]), QUESTIONS);
    expect(result.status).toBe('abstained');
    expect(result.answers.every((a) => a.validationStatus === 'invalid')).toBe(true);
  });

  it('reports invalid on a malformed response envelope', () => {
    const result = parseBatchResponse({ nope: true }, QUESTIONS);
    expect(result.status).toBe('invalid');
  });

  it('never dispatches tool calls — answers are pure data', () => {
    // A hostile name must be treated as data: no execution, no lookup side effects.
    const response = fixtureResponse([
      toolCall('process.exit', { value: 'fix' }),
      toolCall('route.intent-kind.v1', { value: 'fix' }),
      toolCall('route.rigor.v1', { value: 'r1' }),
      toolCall('capability.impact.v1', { value: false }),
    ]);
    const result = parseBatchResponse(response, QUESTIONS);
    const hostile = result.answers.find((a) => a.decisionKey === 'process.exit');
    expect(hostile.validationStatus).toBe('invalid');
    expect(hostile.fallbackCode).toBe('unknown-answer');
    expect(result.status).toBe('partial');
  });

  it('reports out-of-enum — never TypeErrors — when a choice question lacks candidates', () => {
    const questions = [
      { decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick.' },
    ];
    const result = parseBatchResponse(
      fixtureResponse([toolCall('route.intent-kind.v1', { value: 'fix' })]),
      questions,
    );
    expect(result.status).toBe('invalid');
    expect(result.answers[0]).toMatchObject({
      validationStatus: 'invalid',
      fallbackCode: 'out-of-enum',
    });
  });
});

describe('classifyLanguage', () => {
  it('routes Vietnamese diacritics to multilingual', () => {
    expect(classifyLanguage('Sửa lỗi đăng nhập cho người dùng')).toBe('multilingual');
  });

  it('routes mixed-language text to multilingual', () => {
    expect(classifyLanguage('Fix lỗi đăng nhập')).toBe('multilingual');
  });

  it('proves all-English ASCII text as english', () => {
    expect(classifyLanguage('Fix the login bug for users')).toBe('english');
  });

  it('returns unknown for unclassifiable input', () => {
    expect(classifyLanguage('')).toBe('unknown');
    expect(classifyLanguage('12345 !!!')).toBe('unknown');
    expect(classifyLanguage(null)).toBe('unknown');
  });
});

const SCORE_Q = { decisionKey: 'cap.score.v1', kind: 'score', instruction: 'rate', candidates: ['low', 'mid', 'high'] };
const ALL_Q = [...QUESTIONS, SCORE_Q];
const wrap = (name, args) => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [
  { id: 'c1', type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } },
] } }] });
const good = { 'route.intent-kind.v1': 'fix', 'route.rigor.v1': 'r2', 'capability.impact.v1': true, 'cap.score.v1': 'mid' };

const CASES = {
  primitive: wrap(COMBINED_TOOL, good),
  noulProb: wrap(COMBINED_TOOL, { ...good, 'capability.impact.v1': 0.25 }),
  noulOutOfRange: wrap(COMBINED_TOOL, { ...good, 'capability.impact.v1': 1.5 }),
  wrapped: wrap(COMBINED_TOOL, { ...good, 'route.rigor.v1': { value: 'r1' } }),
  wrongType: wrap(COMBINED_TOOL, { ...good, 'route.rigor.v1': 5, 'capability.impact.v1': 'yes' }),
  missing: wrap(COMBINED_TOOL, { 'route.intent-kind.v1': 'fix' }),
  extra: wrap(COMBINED_TOOL, { ...good, bogus: 'x' }),
  unparseable: wrap(COMBINED_TOOL, '{nope'),
  arrayArgs: wrap(COMBINED_TOOL, '["a"]'),
  legacy: { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [
    { id: 'a', type: 'function', function: { name: 'route.intent-kind.v1', arguments: '{"value":"fix"}' } },
    { id: 'b', type: 'function', function: { name: 'route.rigor.v1', arguments: '{"choice":"r1"}' } },
    { id: 'c', type: 'function', function: { name: 'capability.impact.v1', arguments: '{"noul":true}' } },
    { id: 'd', type: 'function', function: { name: 'cap.score.v1', arguments: '{"score":"high"}' } },
  ] } }] },
};

describe('strict combined decide format', () => {
  const run = (key) => parseBatchResponse(CASES[key], ALL_Q);
  const by = (r, k) => r.answers.find((a) => a.decisionKey === k);

  it('accepts primitive choice, score (ordinal) and noul boolean/probability', () => {
    const r = run('primitive');
    expect(r.status).toBe('accepted');
    expect(r.answers.map((a) => a.value)).toEqual(['fix', 'r2', 1, 2]);
    expect(by(run('noulProb'), 'capability.impact.v1').value).toBe(0.25);
  });
  it('rejects object-wrapped values with type-mismatch', () => {
    expect(by(run('wrapped'), 'route.rigor.v1').fallbackCode).toBe('type-mismatch');
  });
  it('rejects wrong primitive types and out-of-range noul', () => {
    const r = run('wrongType');
    expect(by(r, 'route.rigor.v1').fallbackCode).toBe('type-mismatch');
    expect(by(r, 'capability.impact.v1').fallbackCode).toBe('type-mismatch');
    expect(by(run('noulOutOfRange'), 'capability.impact.v1').fallbackCode).toBe('type-mismatch');
  });
  it('missing field -> missing-answer; extra key ignored', () => {
    expect(by(run('missing'), 'route.rigor.v1').fallbackCode).toBe('missing-answer');
    const r = run('extra');
    expect(r.status).toBe('accepted');
    expect(r.answers).toHaveLength(4);
  });
  it('unparseable or non-object arguments -> malformed-arguments for all', () => {
    for (const key of ['unparseable', 'arrayArgs']) {
      const r = run(key);
      expect(r.answers.every((a) => a.fallbackCode === 'malformed-arguments')).toBe(true);
    }
  });
  it('legacy per-question tool names still accept value/choice/noul/score objects', () => {
    const r = run('legacy');
    expect(r.status).toBe('accepted');
    expect(r.answers.map((a) => a.value)).toEqual(['fix', 'r1', 1, 3]);
  });
  it('template unic-decision.mjs is behaviour-identical on every case', () => {
    for (const key of Object.keys(CASES)) {
      expect(templateProtocol.parseBatchResponse(CASES[key], ALL_Q)).toEqual(run(key));
    }
  });
});

describe('combined flag cannot be spoofed by provider data', () => {
  it('a legacy tool_call carrying its own combined key is treated as a plain call', () => {
    const q = QUESTIONS[0];
    const resp = { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [
      { id: 'x', type: 'function', function: { name: q.decisionKey, arguments: JSON.stringify({ value: q.candidates[0] }) }, combined: { value: q.candidates[1] } },
    ] } }] };
    for (const parse of [parseBatchResponse, templateProtocol.parseBatchResponse]) {
      const r = parse(resp, [q]);
      expect(r.answers[0].value).toBe(q.candidates[0]); // legacy arguments win; spoofed combined value ignored
      const m = parse({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [
        { id: 'x', type: 'function', function: { name: q.decisionKey, arguments: '{}' }, combined: { malformed: true } },
      ] } }] }, [q]);
      expect(m.answers[0].fallbackCode).not.toBe('malformed-arguments');
    }
  });
});

describe('mixed / duplicate combined responses and ignored-field count (parity)', () => {
  const resp = (calls) => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: calls.map((c, i) => ({ id: `c${i}`, type: 'function', function: c })) } }] });
  const [q0, q1] = QUESTIONS;
  const both = (r, fn) => { for (const parse of [parseBatchResponse, templateProtocol.parseBatchResponse]) fn(parse(r, [q0, q1])); };

  it('combined field + legacy call for the same key -> duplicate-answer (fail closed); other key unaffected', () => {
    both(resp([
      { name: 'decide', arguments: JSON.stringify({ [q0.decisionKey]: q0.candidates[0], [q1.decisionKey]: q1.candidates[0] }) },
      { name: q0.decisionKey, arguments: JSON.stringify({ value: q0.candidates[0] }) },
    ]), (r) => {
      expect(r.answers.find((a) => a.decisionKey === q0.decisionKey).fallbackCode).toBe('duplicate-answer');
      expect(r.answers.find((a) => a.decisionKey === q1.decisionKey).validationStatus).toBe('valid');
      expect(r.status).toBe('partial');
    });
  });
  it('two combined calls answering the same key -> duplicate-answer', () => {
    both(resp([
      { name: 'decide', arguments: JSON.stringify({ [q0.decisionKey]: q0.candidates[0] }) },
      { name: 'decide', arguments: JSON.stringify({ [q0.decisionKey]: q0.candidates[0], [q1.decisionKey]: q1.candidates[0] }) },
    ]), (r) => {
      expect(r.answers.find((a) => a.decisionKey === q0.decisionKey).fallbackCode).toBe('duplicate-answer');
    });
  });
  it('unknown extra keys are counted, never echoed, and do not invalidate known answers', () => {
    both(resp([
      { name: 'decide', arguments: JSON.stringify({ [q0.decisionKey]: q0.candidates[0], [q1.decisionKey]: q1.candidates[0], secretish: 'sk-should-not-leak', other: 1 }) },
    ]), (r) => {
      expect(r.status).toBe('accepted');
      expect(r.ignoredFields).toBe(2);
      expect(JSON.stringify(r)).not.toContain('sk-should-not-leak');
      expect(JSON.stringify(r)).not.toContain('secretish');
    });
  });
  it('pure legacy responses report zero ignored fields', () => {
    both(resp([
      { name: q0.decisionKey, arguments: JSON.stringify({ value: q0.candidates[0] }) },
      { name: q1.decisionKey, arguments: JSON.stringify({ value: q1.candidates[0] }) },
    ]), (r) => { expect(r.status).toBe('accepted'); expect(r.ignoredFields).toBe(0); });
  });
});

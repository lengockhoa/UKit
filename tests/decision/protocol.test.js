import { describe, it, expect } from 'vitest';
import {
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
    expect(body.tools).toHaveLength(3);
    expect(body.tools[0].function.name).toBe('route.intent-kind.v1');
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

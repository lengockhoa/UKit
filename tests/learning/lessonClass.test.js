import { describe, it, expect } from 'vitest';
import {
  classifyPattern, classifyReedit, refineWithDecision, resolveLessonStage, LESSON_DECISION_KEY,
} from '../../src/learning/lessonClass.js';
import { getDecision, listDecisions, validateRegistry } from '../../src/decision/registry.js';

describe('deterministic floor', () => {
  it('labels verification runners as lessons, shell trivia as noise, the rest ambiguous', () => {
    expect(classifyPattern({ signature: 'yarn test' })).toBe('lesson');
    expect(classifyPattern({ signature: 'npx vitest' })).toBe('lesson');
    expect(classifyPattern({ signature: 'cd <arg>' })).toBe('noise');
    expect(classifyPattern({ signature: 'ls <arg>' })).toBe('noise');
    expect(classifyPattern({ signature: 'node -e' })).toBe('ambiguous');
    expect(classifyPattern({ signature: 'python3 -' })).toBe('ambiguous');
  });
  it('labels source files as lessons, data files as noise, other paths ambiguous', () => {
    expect(classifyReedit({ file: 'src/core/a.js' })).toBe('lesson');
    expect(classifyReedit({ file: 'template_project/.claude/hooks/x.sh' })).toBe('lesson');
    expect(classifyReedit({ file: 'config/app.json' })).toBe('noise');
    expect(classifyReedit({ file: 'scripts/release/x.mjs' })).toBe('lesson');
    expect(classifyReedit({ file: 'bin/ukit.js' })).toBe('lesson');
    expect(classifyReedit({ file: 'vitest.config.js' })).toBe('ambiguous');
    expect(classifyReedit({ file: 'docs/notes.rst' })).toBe('ambiguous');
  });
});

const item = (id, cls) => ({ id, text: `lesson ${id}`, cls });
const answer = (i, value, validationStatus = 'valid') => ({ decisionKey: `${LESSON_DECISION_KEY}#c${i}`, value, validationStatus });

describe('refineWithDecision', () => {
  it('stage off never calls the client and changes nothing', async () => {
    let calls = 0;
    const client = { requestBatch: async () => { calls += 1; return { status: 'ok', answers: [] }; } };
    const out = await refineWithDecision([item('a', 'ambiguous')], { client, stage: 'off' });
    expect(calls).toBe(0);
    expect(out.items[0].cls).toBe('ambiguous');
    expect(out.meta).toMatchObject({ asked: 0, answered: 0, changed: 0 });
  });

  it('asks only ambiguous items; a low answer downgrades to noise, never promotes', async () => {
    let batch;
    const client = { requestBatch: async (b) => { batch = b; return { status: 'ok', answers: [answer(1, 0.1), answer(2, 0.9)] }; } };
    const items = [item('l', 'lesson'), item('a1', 'ambiguous'), item('a2', 'ambiguous'), item('n', 'noise')];
    const out = await refineWithDecision(items, { client, stage: 'default' });
    expect(batch.questions).toHaveLength(2);
    expect(batch.questions[0].family).toBe('learn');
    expect(out.items.map((i) => i.cls)).toEqual(['lesson', 'noise', 'ambiguous', 'noise']);
    expect(out.meta).toMatchObject({ asked: 2, answered: 2, changed: 1, applied: true });
  });

  it('shadow stage asks and counts but applies nothing', async () => {
    const client = { requestBatch: async () => ({ status: 'ok', answers: [answer(1, 0.0)] }) };
    const out = await refineWithDecision([item('a', 'ambiguous')], { client, stage: 'shadow' });
    expect(out.items[0].cls).toBe('ambiguous');
    expect(out.meta).toMatchObject({ asked: 1, answered: 1, changed: 0, applied: false });
  });

  it('unreachable, malformed, throwing or timed out provider leaves the floor result', async () => {
    const mk = (fn) => ({ requestBatch: fn });
    const cases = [
      mk(async () => ({ status: 'unavailable', answers: [] })),
      mk(async () => ({ status: 'ok', answers: [answer(1, Number.NaN), answer(1, 0.1, 'invalid'), { decisionKey: 'x' }] })),
      mk(async () => { throw new Error('boom'); }),
      mk(() => new Promise(() => {})),
    ];
    for (const client of cases) {
      const out = await refineWithDecision([item('a', 'ambiguous')], { client, stage: 'default', timeoutMs: 20 });
      expect(out.items[0].cls).toBe('ambiguous');
      expect(out.meta.changed).toBe(0);
      expect(out.meta.answered).toBe(0);
    }
  });

  it('no client leaves the floor result', async () => {
    const out = await refineWithDecision([item('a', 'ambiguous')], { client: null, stage: 'default' });
    expect(out.items[0].cls).toBe('ambiguous');
  });
});

describe('stage and registry', () => {
  it('reads decisionPlane.families.learn.stage, absent or malformed is off', () => {
    expect(resolveLessonStage(null)).toBe('off');
    expect(resolveLessonStage({ decisionPlane: { families: { learn: { stage: 'bogus' } } } })).toBe('off');
    expect(resolveLessonStage({ decisionPlane: { families: { learn: { stage: 'shadow' } } } })).toBe('shadow');
  });
  it('registers the learn key owned by lessonClass, staged off, and the family validates', () => {
    expect(getDecision(LESSON_DECISION_KEY)).toMatchObject({ family: 'learn', owner: 'lessonClass', kind: 'noul', rolloutStage: 'off' });
    expect(listDecisions({ family: 'learn' })).toHaveLength(1);
    expect(validateRegistry().valid).toBe(true);
  });
});

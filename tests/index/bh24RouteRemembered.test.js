// @test-size small
// Text passes over a long prompt are remembered; an answer must not leak between different arguments.
import { describe, expect, it } from 'vitest';
import {
  analyzeTaskIntent, classifyTaskSemantics, declaredReadOnly, neutralizeNonOrders, ordersPublication,
} from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const filler = 'The build log below is pasted for context only.\n'.repeat(8);

describe('remembered text passes', () => {
  it('keeps the release policy apart from the same text without one', () => {
    const prompt = `${filler}explain only, do not change anything`;
    expect(declaredReadOnly(prompt, null)).toBe(true);
    expect(declaredReadOnly(prompt, { kind: 'conditional-release' })).toBe(false);
    expect(declaredReadOnly(prompt, null)).toBe(true);
  });

  it('gives the same text back on a second read', () => {
    const prompt = `${filler}fix the login bug, then publish it`;
    expect(neutralizeNonOrders(prompt)).toBe(neutralizeNonOrders(prompt));
    expect(ordersPublication(prompt)).toBe(true);
    expect(ordersPublication(prompt)).toBe(true);
  });

  it('hands out copies, so a changed result does not reach the next reader', () => {
    const prompt = `${filler}fix the login bug`;
    analyzeTaskIntent({ promptText: prompt });
    const first = classifyTaskSemantics({ promptText: prompt });
    const kind = first.taskKind;
    first.taskKind = 'changed';
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe(kind);
  });
});

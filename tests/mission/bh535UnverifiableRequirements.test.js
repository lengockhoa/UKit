import { describe, it, expect } from 'vitest';
import { extractRequirements, isAcknowledgement } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

const texts = (p) => extractRequirements(p).requirements.map((r) => r.text);

describe('acknowledgements are not requirements', () => {
  it('drops "Thanks! That worked." and keeps the real order', () => {
    expect(texts('Thanks! That worked. Now add a dark mode toggle.')).toEqual(['Now add a dark mode toggle']);
  });
  it('a lone acknowledgement has no requirements', () => {
    expect(texts('Thanks!')).toEqual([]);
    expect(texts('Perfect, thank you.')).toEqual([]);
  });
  it('only whole acknowledgement segments are dropped', () => {
    expect(isAcknowledgement('Thanks!')).toBe(true);
    expect(isAcknowledgement('Thanks, now fix the footer')).toBe(false);
    expect(isAcknowledgement('That worked but the footer is broken')).toBe(false);
  });
});

describe('abbreviation full stops do not split an order', () => {
  it('keeps "e.g." inside one requirement', () => {
    expect(texts('Fix the login bug, e.g. when the password is empty.')).toEqual(['Fix the login bug, e.g. when the password is empty']);
  });
});

describe('pasted stack traces are evidence, not orders', () => {
  it('ignores frames in an untagged fence', () => {
    const p = 'Fix this:\n```\nTypeError: x is undefined\n    at render (src/List.tsx:42:18)\n    at run (src/a.js:3:1)\n```\nIt crashes.';
    expect(texts(p)).toEqual(['Fix this:', 'It crashes']);
  });
});

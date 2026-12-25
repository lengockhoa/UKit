// A refused verification must still name its reason when the runner prints a long line before it.
import { describe, expect, it } from 'vitest';
import { shortTail } from '../../src/cli/commands/mission.js';

describe('shortTail', () => {
  const reason = 'DEFERRED: available memory 900 MB stayed below 1200 MB';
  it('keeps the last line whole and shortens the long one before it', () => {
    const out = shortTail(`start\n${'timing '.repeat(80)}\n${reason}\n`);
    expect(out.endsWith(` | ${reason}`)).toBe(true);
    expect(out).toContain('…');
    expect(out.length).toBeLessThanOrEqual(240);
  });
  it('leaves short output as it is, drops what has no room and never passes the limit', () => {
    expect(shortTail('a\nb\nc\nd')).toBe('b | c | d');
    expect(shortTail('')).toBe('');
    expect(shortTail(`before\n${'x'.repeat(230)}`)).toBe(`before | ${'x'.repeat(230)}`);
    expect(shortTail(`${'long '.repeat(9)}\n${'x'.repeat(230)}`)).toBe('x'.repeat(230));
    expect(shortTail('y'.repeat(500))).toHaveLength(240);
  });
});

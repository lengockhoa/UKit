import { describe, expect, it } from 'vitest';
import { outputTail } from '../../src/cli/commands/mission.js';

describe('the output kept with a check', () => {
  const notes = ['  workers 1', '  duration 3 s', `  time 3.0 s: ${'finding dependencies 0.0 s, '.repeat(12)}`, '  warn environment node-modules-symlink: node_modules is a symlink'];
  it('keeps the counts of a runner that prints notes after them', () => {
    const kept = outputTail(['[test-batches] PASS', '  passed 12 · failed 0 · error 0', ...notes].join('\n'));
    expect(kept).toMatch(/^passed 12 · failed 0 · error 0 \| … /);
    expect(kept).toMatch(/node_modules is a symlink$/);
    expect(kept.length).toBeLessThanOrEqual(240);
  });
  it('names the first failure next to the counts when both are above the notes', () => {
    const kept = outputTail(['  passed 6 · failed 1 · error 0', '  FAILED tests/label.test.js::rounds', '  FAILED tests/z.test.js::later', ...notes].join('\n'));
    expect(kept).toMatch(/^passed 6 · failed 1 · error 0 \| FAILED tests\/label\.test\.js::rounds \| … /);
    expect(kept).not.toContain('z.test.js'); expect(kept.length).toBeLessThanOrEqual(240);
  });
  it('takes the last counts, and leaves output without counts or with them in the tail as it was', () => {
    expect(outputTail(['Tests 1 failed', 'Tests 2 passed', ...notes].join('\n'))).toMatch(/^Tests 2 passed \| /);
    expect(outputTail('a\nb\nc\nd')).toBe('b | c | d');
    expect(outputTail('x\nTests  8 passed (8)\ntime')).toBe('x | Tests  8 passed (8) | time');
  });
  it('keeps the line that counted cases when cargo ends with an empty doc-test run', () => {
    const cargo = ['running 1 test', 'test tests::n ... ok', '', 'test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s', '', '   Doc-tests solo', '', 'running 0 tests', '', 'test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s'].join('\n');
    expect(outputTail(cargo)).toMatch(/^test result: ok\. 1 passed; 0 failed.* \| … /);
    expect(outputTail(cargo).length).toBeLessThanOrEqual(240);
    expect(outputTail('test result: ok. 0 passed; 0 failed')).toBe('test result: ok. 0 passed; 0 failed');
  });
});

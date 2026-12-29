// Which lines count as a reported failure when the exit code is hidden by a pipe (35 cases, unit).
import { describe, expect, it } from 'vitest';
import { failureLineTest } from '../../template_project/.claude/ukit/runtime/failure-lines.mjs';

const named = (line, others = []) => failureLineTest([line, ...others])(line);

describe('failure lines', () => {
  it.each([
    'src/a.js: error TS2304: missing', 'ERROR: relation "x" does not exist', '[ERROR] COMPILATION ERROR', '--- FAIL: TestLogin (0.01s)',
    'test auth::login ... FAILED', "thread 'main' panicked at src/a.rs:3", 'E   assert 1 == 2', 'FAILED tests/test_a.py::test_x - assert 1 == 2',
    'ERROR in ./src/a.ts', '\u001b[31mFAIL\u001b[0m tests/a.test.js', '  \u2717 should log in', ' \u276f tests/a.test.js (3 tests | 1 failed)',
    'Tests:       1 failed, 200 passed', 'npm error code ELIFECYCLE', 'CRITICAL: disk', 'Segmentation fault: 11', 'make: *** [all] Error 2',
    'Failed to compile.', '  1) login works:', 'TypeError: x is not a function', 'fatal: not a git repository',
  ])('%j is named', (line) => { expect(named(line)).toBe(true); });

  it.each([
    'const error = null;', 'error: result.error,', 'parseError: null,', 'Tests: 0 failed, 200 passed', '\u2713 shows ERROR: in red', 'ok 3 - reports a FAILED test',
    'const ERROR = 1;', 'failed: 0', 'if (error) return;', '  throw new Error(message);', 'PASS tests/error.test.js', '',
  ])('%j is not', (line) => { expect(named(line)).toBe(false); });

  it('a bullet is a failed test only next to the totals of its runner', () => {
    expect(named('\u25cf nginx.service - web server')).toBe(false);
    expect(named('\u25cf login works', ['Tests: 1 failed, 2 total'])).toBe(true);
  });

  it('a very long line costs little', () => {
    const start = performance.now();
    for (const part of ['*** ', 'a.', "thread '", 'Uncaught ', 'a: ', '[x']) named(part.repeat(100_000));
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

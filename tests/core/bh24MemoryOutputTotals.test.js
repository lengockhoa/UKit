import { describe, expect, it } from 'vitest';
import { compressToolOutput } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const many = (make) => Array.from({ length: 200 }, (_, i) => make(i));

describe('run totals survive compression', () => {
  it.each([
    ['pytest -q', many((i) => `${'.'.repeat(60)} [ ${i % 100}%]`), '200 passed, 2 skipped in 1.23s'],
    ['python -m unittest', [...many((i) => `test_case_${i} (tests.T) ... ok`), 'Ran 200 tests in 0.1s', ''], 'OK'],
    ['go test ./...', many((i) => `--- PASS: TestX${i} (0.00s)`), 'ok  \texample.com/pkg\t0.5s'],
    ['yarn build', many((i) => `compiled chunk ${i} in module graph`), 'Found 3 errors in 2 files.'],
    ['npm test', many((i) => `✔ does thing number ${i} (0.1ms)`), 'ℹ pass 200'],
  ])('%s keeps its total line', (command, lines, total) => {
    const { summary } = compressToolOutput({ command, stdout: `${[...lines, total].join('\n')}\n` });
    expect(summary.replace(/\s+/g, ' ')).toContain(`- ${total.replace(/\s+/g, ' ')}`);
  });
});

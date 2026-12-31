// @test-size small
// `grep -C2` / `rg -B2` print each hit with the lines around it, groups split by `--`. The search summary kept two hit
// lines and anchors for the rest, so the lines the command asked for (and the `--` separators) never reached the model.
import { describe, expect, it } from 'vitest';
import { compressToolOutput, searchContextRequested } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const group = (f) => {
  const p = `src/mod${f}.js`;
  return [`${p}-${10 * f}-function before${f}() {`, `${p}-${10 * f + 1}-  const a = ${f};`, `${p}:${10 * f + 2}:  throw new Error('TODO fix ${f}');`, `${p}-${10 * f + 3}-  return a;`, `${p}-${10 * f + 4}-}`];
};
const stdout = `${[1, 2, 3, 4, 5, 6].map(group).map((g) => g.join('\n')).join('\n--\n')}\n`;
const run = (command) => compressToolOutput({ command, stdout, exitCode: 0 }).summary;

describe('context search keeps the lines around each hit', () => {
  it.each(['grep -rn -C2 TODO src', 'grep -rn -A2 TODO src', 'rg -n -B2 TODO src', 'rg -C 2 -n TODO src', 'grep -rnC2 TODO src', 'grep -rn --context=2 TODO src', 'git grep -n -A2 TODO'])('%s', (command) => {
    const summary = run(command);
    expect(summary).toContain('src/mod3.js-30-function before3() {');
    expect(summary).toContain('src/mod3.js-34-}');
    expect(summary.split('\n').filter((line) => line === '- --').length).toBeGreaterThanOrEqual(2);
    expect(summary).toContain('Match anchors:');
  });

  it('a plain search is still summarized to hits and anchors', () => {
    const summary = run('grep -rn TODO src');
    expect(summary).not.toContain('before3');
    expect(summary).toContain('Match anchors:');
  });
});

describe('searchContextRequested reads only the search stage', () => {
  it.each([
    ['grep -C3 foo f', true], ['grep -rn -A 2 foo .', true], ['rg --after-context 2 foo', true], ['grep -5 foo f', true], ['cat x | grep -B1 foo', true],
    ['grep -rn foo .', false], ['git -C repo grep -n foo', false], ['grep foo f | sort -C', false], ['rg --files', false], ['grep -rn -e "-A3" .', false],
  ])('%s', (command, expected) => {
    expect(searchContextRequested(command)).toBe(expected);
  });
});

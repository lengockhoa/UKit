// @test-size small
// Second review of searchContextRequested: value-taking short options are not context flags, and independent commands
// (`;`, `&&`, `||`) each write to stdout while only the last stage of a `|` pipeline does.
import { describe, expect, it } from 'vitest';
import { compressToolOutput, searchContextRequested } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

describe('searchContextRequested: value-taking options and command lists', () => {
  it.each([
    ['rg -j4 foo src', false], ['rg -M100 foo src', false], ["rg -g'*.CSS' foo src", false], ['rg -j4 -C2 foo src', true], ['rg -nC2 foo', true],
    ['grep -m5 foo f', false], ['grep -5 foo f', true], ['grep -rnC2 x .', true],
    ['grep -C2 foo a; grep bar b', true], ['grep -C2 foo a && grep bar b', true], ['grep -C2 foo a || echo x', true], ['grep bar b; grep -C2 foo a', true],
    ['grep -C2 foo a | grep bar', false], ['grep -C2 foo a |\n grep bar', false], ['grep -C2 foo a |& grep bar', false], ['grep -C2 foo a\ngrep bar b', true], ['grep -C2 foo f 2>&1 | grep bar', false], ['grep -C2 foo f 2>&1', true],
  ])('%s', (command, expected) => {
    expect(searchContextRequested(command)).toBe(expected);
  });

  it('compressed output of `grep -C2 foo a; grep bar b` keeps the context groups', () => {
    const group = ['  if (x) {', '  // TODO', '  }'].join('\n');
    const stdout = `${Array.from({ length: 40 }, () => group).join('\n--\n')}\n`;
    const lines = compressToolOutput({ command: 'grep -C2 TODO a; grep bar b', stdout, exitCode: 0 }).summary.split('\n');
    expect(lines.filter((line) => line === '- --').length).toBeGreaterThanOrEqual(2);
    expect(lines.filter((line) => line === '- // TODO').length).toBeGreaterThanOrEqual(3);
  });
});

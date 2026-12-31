// @test-size small
// Review findings on the context-search fix: identical lines in different groups must all survive, and the flag
// detector must read the last grep/rg stage with quote- and `--`-aware tokenizing.
import { describe, expect, it } from 'vitest';
import { compressToolOutput, searchContextRequested } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const group = ['  if (x) {', '  // TODO', '  }'].join('\n');
const stdout = `${Array.from({ length: 40 }, () => group).join('\n--\n')}\n`;

describe('context groups keep repeated lines', () => {
  it('two groups with the same hit and closing lines both keep every line, in order', () => {
    const lines = compressToolOutput({ command: 'grep -C1 TODO file', stdout, exitCode: 0 }).summary.split('\n');
    expect(lines[0]).toContain('Recent command');
    expect(lines.slice(1, 8)).toEqual(['- if (x) {', '- // TODO', '- }', '- --', '- if (x) {', '- // TODO', '- }']);
    expect(lines.filter((line) => line === '- // TODO').length).toBeGreaterThanOrEqual(3);
    expect(lines.filter((line) => line === '- --').length).toBeGreaterThanOrEqual(2);
  });

  it('a plain search still dedupes identical hits', () => {
    const plain = Array.from({ length: 200 }, () => 'src/a.js:3:  // TODO').join('\n');
    const lines = compressToolOutput({ command: 'grep -rn TODO src', stdout: plain, exitCode: 0 }).summary.split('\n');
    expect(lines.filter((line) => line.includes('src/a.js:3:  // TODO')).length).toBeLessThanOrEqual(1);
  });
});

describe('searchContextRequested tokenizes the producing search stage', () => {
  it.each([
    ["rg 'foo|bar' -C2 src", true], ['grep foo f | grep -C2 bar', true], ['grep -- -C2 file', false], ['grep -e -A3 -C2 f', true],
    ['grep -e -A3 f', false], ['grep -f -C2 pats f', false], ['grep -C2 foo f | grep bar', false], ['grep -nC2 "a|b" f', true],
    ['grep foo f | sort -C', false], ['xargs grep -A1 x', true],
  ])('%s', (command, expected) => {
    expect(searchContextRequested(command)).toBe(expected);
  });
});

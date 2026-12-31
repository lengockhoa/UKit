// @test-size small
// A ban ends at "just <change verb>" for every verb the shared change-order predicate knows, not a second hand list.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const kind = (promptText) => classifyTaskSemantics({ promptText }).taskKind;

describe('ban followed by "just <shared change verb>" orders that change', () => {
  it.each([
    'Do not rename anything, just extract the validation into a new helper',
    'Do not delete anything, just move src/a.js to src/b.js',
    'Do not change anything, just split the file into two modules',
    'Do not touch anything, just convert it to TypeScript',
    'Do not edit anything, just port the parser to Rust',
    'Do not modify anything, just rewrite the loop',
    'Do not change anything, just enable the flag',
    'Do not change anything, just disable the cache',
    'Do not remove anything, just swap the two args',
    'Do not delete anything, just replace foo with bar in src/a.js',
  ])('%s', (prompt) => {
    expect(kind(prompt)).toBe('CODE_IMPLEMENTATION');
  });
});

describe('bans and read-only follow-ups stay read-only', () => {
  it.each([
    'Do not delete anything, just read src/a.js',
    'Do not touch anything, just read',
    'Do not bump anything, just read the changelog',
    'Do not change anything. Extract the tables from the report',
    'Do not rename anything, just extract the tables from the report',
    'Do not move anything',
    'Do not move anything, just look at the layout',
    'Do not delete anything',
  ])('%s', (prompt) => {
    expect(kind(prompt)).toBe('READ_ONLY');
  });
});

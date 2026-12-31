// @test-size small
// Review findings on "an English delete order is not read-only": a qualified "anything" is still an order, only a
// bare negation is not, and a leading "do not delete anything" ban followed by a read order is read-only.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics, ordersAdditiveChange } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const kind = (promptText) => classifyTaskSemantics({ promptText }).taskKind;

describe('"anything <qualifier>" stays an order', () => {
  it.each(['remove anything unused', 'delete anything older than 30 days', 'replace anything deprecated', 'Read src/a.js and remove anything unused'])('%s', (prompt) => {
    expect(ordersAdditiveChange(prompt)).toBe(true);
    expect(kind(prompt)).not.toBe('READ_ONLY');
  });

  it.each(['remove nothing', 'delete none', 'drop me a line', 'drop me a summary'])('%s is not a change order', (prompt) => {
    expect(ordersAdditiveChange(prompt)).toBe(false);
  });
});

describe('a leading ban followed by a read order is read-only', () => {
  it.each(['Do not delete anything, just read src/a.js', 'Never remove anything, only review src/a.js', "Don't delete anything. Read src/a.js"])('%s', (prompt) => {
    expect(kind(prompt)).toBe('READ_ONLY');
  });

  it.each(['Do not delete anything, just read src/a.js and delete the old file', 'Do not delete anything, add a test for src/a.js', 'Never remove anything. Fix the typo in README'])('%s keeps its affirmative order', (prompt) => {
    expect(kind(prompt)).not.toBe('READ_ONLY');
  });
});

describe('a narrow ban does not make an unrelated order read-only', () => {
  it.each([
    'Do not rename anything. Optimize the loop in src/a.js', 'Do not rename anything. Read src/a.js and uninstall lodash', 'Do not remove anything. Extract the validation into a new helper',
    'Do not touch anything. Optimize the loop in src/a.js', 'Do not delete anything, optimize the loop in src/a.js',
  ])('%s is an order', (prompt) => {
    expect(kind(prompt)).toBe('CODE_IMPLEMENTATION');
  });

  it.each(['Do not delete anything, just read src/a.js', 'Do not touch anything, just read src/a.js', 'Do not delete anything', 'Do not change anything. Extract the tables from the report'])('%s stays READ_ONLY', (prompt) => {
    expect(kind(prompt)).toBe('READ_ONLY');
  });
});

describe('a ban followed by "just <change verb>" orders that change', () => {
  it.each(["Don't change anything, just bump the version", "Don't change anything, just upgrade lodash", 'Do not touch anything, just revert the last change'])('%s', (prompt) => {
    expect(kind(prompt)).toBe('CODE_IMPLEMENTATION');
  });

  it.each(['Do not bump anything, just read the changelog', 'Do not bump the version'])('%s stays READ_ONLY', (prompt) => {
    expect(kind(prompt)).toBe('READ_ONLY');
  });

  it('a question about bumping is not an additive order', () => {
    expect(ordersAdditiveChange('should we bump the version?')).toBe(false);
  });
});

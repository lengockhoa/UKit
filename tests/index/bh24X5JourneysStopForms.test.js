// bh24 x5: a one-sentence "stop, do not ..." is a STOP; a stop with an object, a condition or more orders is not.
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('one-sentence stop with a ban', () => {
  it.each(['stop, do not touch the docs', 'Stop and do not touch the docs', 'stop - do not touch the docs', 'dừng lại, không được sửa docs/usage.md',
    'dừng lại và đừng sửa docs/usage.md', 'Dừng lại nhé, đừng push lên main'])('is a STOP: %s', (text) => {
    expect(classifyOwnerControl(text).kind).toBe('stop');
  });

  it.each(['stop using lodash', 'stop the server and do not delete logs', "don't stop, do not touch docs", 'stop when the tests pass, do not push',
    'stop, do not touch the docs but fix a.js', "stop, don't worry, keep going", 'stop, do not stop', 'stop, do not touch docs and run tests'])('is not: %s', (text) => {
    expect(classifyOwnerControl(text).kind).not.toBe('stop');
  });
});

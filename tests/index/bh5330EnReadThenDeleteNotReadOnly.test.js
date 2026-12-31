// @test-size small
// "Read src/a.js and delete the old file" asks for a deletion. The read word "read" made it READ_ONLY (delete/remove/rename
// were no clause-lead change verbs), so the Stop gate released a turn that deleted a file with nothing verified.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics, ordersAdditiveChange } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const kind = (promptText) => classifyTaskSemantics({ promptText }).taskKind;

describe('a deletion or rename ordered after a read is not read-only', () => {
  it.each([
    'Read src/a.js and delete the old file',
    'Read src/a.js then delete src/old.js',
    'Read src/a.js and remove the unused helper',
    'Review src/a.js and delete dead code',
    'Check src/a.js and rename foo to bar',
    'Read src/a.js and drop the old column',
    'Read src/a.js and optimize the loop',
    'Read src/a.js and replace the old helper',
  ])('%s', (text) => {
    expect(kind(text)).not.toBe('READ_ONLY');
    expect(ordersAdditiveChange(text)).toBe(true);
  });
});

describe('reads, bans and questions stay read-only', () => {
  it.each([
    'Read src/a.js',
    'Read src/a.js and tell me whether to delete the old file',
    'Read src/a.js, do not delete anything',
    'Should I delete the old file? Read src/a.js',
    'Review the diff, remove nothing',
    'Audit src and report what to remove',
    'Read-only audit: list the files to delete',
    'Read src/a.js, then drop me a summary',
  ])('%s', (text) => {
    expect(kind(text)).toBe('READ_ONLY');
  });
});

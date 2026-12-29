import { describe, expect, it } from 'vitest';

import { redactString } from '../../../src/core/observability/privacy/redaction.js';

const key = ['pass', 'word'].join('');
const value = `${['hun', 'ter'].join('')} two`;
const redact = (text) => redactString(text, { maxChars: 500 });

describe('redaction reaches past quotes and spaces', () => {
  it.each([
    ['an escaped quote', `${key}="ab\\"cd ef"`],
    ['a missing closing quote', `${key}="${value}`],
    ['a missing closing quote in an env line', `DB_${key.toUpperCase()}='${value}`],
  ])('hides the whole value with %s', (_, text) => {
    expect(redact(text)).toBe('[REDACTED:secret]');
  });

  it.each([
    ['a home folder', 'open /Users/jane/My Client Name/notes.md', 'open [REDACTED:path]'],
    ['a volume', '/Volumes/My Disk/Big Project/src/a.js', '[REDACTED:path]'],
    ['a Windows profile', 'C:\\Users\\Jane Doe\\My Files\\a.txt', '[REDACTED:path]'],
  ])('hides folder names with spaces under %s', (_, text, expected) => {
    expect(redact(text)).toBe(expected);
  });

  it('keeps the words after a path outside a home or volume root', () => {
    expect(redact('ran /usr/bin/env then read docs/a.md')).toBe('ran [REDACTED:path] then read docs/a.md');
  });
});

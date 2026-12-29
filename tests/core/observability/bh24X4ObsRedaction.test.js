import { describe, expect, it } from 'vitest';

import { redactString } from '../../../src/core/observability/privacy/redaction.js';
import { redactSecrets } from '../../../template_user/codex/skills/ukit-advisor/scripts/claude-session-reader.mjs';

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

  it('hides a quoted value that continues after a backslash and a line break', () => {
    const text = `DB_${key.toUpperCase()}="line1\\\n${value}"`;
    expect(redact(text)).toBe('[REDACTED:secret]');
    expect(redactSecrets(text)).not.toContain(value);
  });

  it('hides both values when the first quoted one ends in a backslash', () => {
    const name = ['TOK', 'EN'].join('');
    const text = `set ${name}="C:\\dir\\" && set ${key.toUpperCase()}="my ${value}"`;
    expect(redact(text)).toBe('set [REDACTED:secret]');
    expect(redactSecrets(text)).not.toContain(value);
  });

  it('ends an unclosed quoted value at the line end in the session reader', () => {
    const rest = 'a harmless line\n'.repeat(3);
    const out = redactSecrets(`grep -n "${key}='" src/a.js\n${rest}`);
    expect(out.endsWith(`\n${rest}`)).toBe(true);
  });

  it.each([
    ['/Users/me/a.txt to build/out.js', '[REDACTED:path] to build/out.js'],
    ['C:\\Users\\me\\a.txt to build\\out.js', '[REDACTED:path] to build\\out.js'],
  ])('keeps the prose after a file path: %s', (text, expected) => {
    expect(redact(`Copied ${text}`)).toBe(`Copied ${expected}`);
  });

  // A few milliseconds when linear, over ten seconds when a KEY= rule rescans the name, so the limit has wide room.
  it('reads a very long key-like name once', () => {
    const text = 'a_KEY'.repeat(40_000);
    const started = Date.now();
    expect(redactString(text, { maxChars: text.length })).toBe(text);
    expect(redactSecrets(text)).toBe(text);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('keeps the words after a path outside a home or volume root', () => {
    expect(redact('ran /usr/bin/env then read docs/a.md')).toBe('ran [REDACTED:path] then read docs/a.md');
  });
});

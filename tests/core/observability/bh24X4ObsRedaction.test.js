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
    ['a Windows profile', String.raw`C:\Users\Jane Doe\My Files\a.txt`, '[REDACTED:path]'],
  ])('hides folder names with spaces under %s', (_, text, expected) => {
    expect(redact(text)).toBe(expected);
  });

  it('hides a quoted value that continues after a backslash and a line break', () => {
    const text = `DB_${key.toUpperCase()}="line1\\\n${value}"`;
    // a value with a line break collapses whole to the multiline marker before any rule runs; the secret stays hidden
    expect(redact(text)).toBe('[REDACTED:multiline]');
    expect(redactSecrets(text)).not.toContain(value);
  });

  it('hides both values when the first quoted one ends in a backslash', () => {
    const name = ['TOK', 'EN'].join('');
    const dir = `C:${'\\dir\\'}`;
    const text = `set ${name}="${dir}" && set ${key.toUpperCase()}="my ${value}"`;
    expect(redact(text)).toBe('set [REDACTED:secret]');
    expect(redactSecrets(text)).not.toContain(value);
  });

  it('ends an unclosed quoted value at the line end in the session reader', () => {
    const rest = 'a harmless line\n'.repeat(3);
    const out = redactSecrets(`grep -n "${key}='" src/a.js\n${rest}`);
    expect(out.endsWith(`\n${rest}`)).toBe(true);
  });

  it.each([
    [['/Users', 'me/a.txt to build/out.js'].join('/'), '[REDACTED:path] to build/out.js'],
    [String.raw`C:\Users\me\a.txt to build\out.js`, '[REDACTED:path] to build\\out.js'],
  ])('keeps the prose after a file path: %s', (text, expected) => {
    expect(redact(`Copied ${text}`)).toBe(`Copied ${expected}`);
  });

  it('keeps the lines before a complete key block in the session reader', () => {
    const edge = (word) => `-----${word} ${['PRIVATE', 'KEY'].join(' ')}-----`;
    const out = redactSecrets(`npm error 401\n${edge('BEGIN')}\nMIIEow\n${edge('END')}`);
    expect(out).toBe('npm error 401\n[đã ẩn]');
  });

  it.each([
    [String.raw`C:\src\App\Startup.cs(12,5): error CS1002: ; expected [C:\src\App\App.csproj]`, '[REDACTED:path] error CS1002: ; expected [[REDACTED:path]'],
    [String.raw`C:\src\a.ts:3:5 - error TS2322 in C:\src\b.ts`, '[REDACTED:path] - error TS2322 in [REDACTED:path]'],
    [String.raw`C:\src\test.py FAILED - see src\log.txt`, '[REDACTED:path] FAILED - see src\\log.txt'],
    [String.raw`C:\bin\tool.exe exited 1, log at D:\x.log`, '[REDACTED:path] exited 1, log at [REDACTED:path]'],
    [String.raw`C:\src\app is missing src\x.js`, '[REDACTED:path] is missing src\\x.js'],
    [['/Users', 'me/app build failed at src/x.js'].join('/'), '[REDACTED:path] build failed at src/x.js'],
  ])('keeps the error text between two paths: %s', (text, expected) => {
    expect(redact(text)).toBe(expected);
  });

  it('keeps the lines after a quoted value that ends in a backslash', () => {
    const rest = `${'a harmless line\n'.repeat(3)}it don't matter`;
    const out = redactSecrets(`${key} = '${['C:', 'tmp', ''].join('\\')}'\n${rest}`);
    expect(out.endsWith(`\n${rest}`)).toBe(true);
  });

  // Milliseconds when linear, several seconds when the URL or e-mail rule rescans the name.
  it('reads a very long dashed name once', () => {
    const text = 'a-KEY-'.repeat(40_000);
    const started = Date.now();
    expect(redactString(text, { maxChars: text.length })).toBe(text);
    expect(Date.now() - started).toBeLessThan(5000);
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

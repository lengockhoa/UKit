import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relativePath) => readFileSync(path.join(repoRoot, relativePath), 'utf8');

// Locks three audited defects (2026-09-10 audit) so the same drift cannot silently return:
// 1. `ukit install|diff --with-codegraph` crashed 100% (parseToolsArg ran before the flag
//    was consumed and threw "Unknown option" on it).
// 2. The shipped route-task.mjs twin of buildHelperCommand used JSON.stringify instead of
//    POSIX shell escaping — printed helper commands were open to $(...)/`...`/$VAR expansion.
// 3. The route-task.mjs twin of normalizeRelativeFile returned absolute outside-root paths
//    instead of null, letting foreign-file outlines into routed context.

describe('CLI flag parsing owns only --tools', () => {
  for (const commandFile of ['src/cli/commands/install.js', 'src/cli/commands/diff.js']) {
    it(`${commandFile} strips --with-codegraph before parseToolsArg`, () => {
      const source = read(commandFile);
      const pattern = commandFile.endsWith('install.js')
        ? /parseToolsArg\(argv\.filter\(\(arg\) => arg !== '--with-codegraph'( && arg !== '--no-rea')?\)\)/
        : /parseToolsArg\(argv\.filter\(\(arg\) => arg !== '--with-codegraph'\)\)/;
      expect(source).toMatch(pattern);
    });
  }
});

describe('route-task.mjs helper commands are shell-safe', () => {
  const source = read('template_project/.claude/ukit/index/route-task.mjs');

  it('buildHelperCommand shell-escapes intent and target (no JSON.stringify quoting)', () => {
    expect(source).toContain('function shellEscape(str)');
    const buildHelperCommand = source.slice(
      source.indexOf('function buildHelperCommand'),
      source.indexOf('function buildHelperCommand') + 500,
    );
    expect(buildHelperCommand).toContain('shellEscape(intent)');
    expect(buildHelperCommand).toContain('shellEscape(targetFile)');
    expect(buildHelperCommand).not.toContain('JSON.stringify(intent)');
    expect(buildHelperCommand).not.toContain('JSON.stringify(targetFile)');
  });

  it('normalizeRelativeFile rejects absolute targets outside the project root', () => {
    const normalizeRelativeFile = source.slice(
      source.indexOf('function normalizeRelativeFile'),
      source.indexOf('function normalizeRelativeFile') + 900,
    );
    expect(normalizeRelativeFile).toContain('return null;');
    expect(normalizeRelativeFile).not.toContain('return trimmed.replaceAll');
  });
});

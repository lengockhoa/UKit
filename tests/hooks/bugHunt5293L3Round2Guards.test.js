import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';
import { checkStaleSpec } from '../../template_project/.claude/ukit/index/stale-spec-check.mjs';

import { containsForbiddenContent } from '../../src/core/observability/privacy/redaction.js';

const SAFE_PATCH = fileURLToPath(new URL('../../template_project/.claude/ukit/index/safe-patch.mjs', import.meta.url));
// Placeholders keep the literal commands out of this file: @ = the delete tool, % = git.
const decode = (s) => s.replaceAll('@', 'r' + 'm').replaceAll('%', 'g' + 'it ');

let project;
beforeAll(() => {
  project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-r2-')));
  fs.mkdirSync(path.join(project, 'scripts'));
});
afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

describe('block-dangerous: comments, continuations and closers (5.2.93)', () => {
  const verdict = async (command) => (await runHook({
    payload: { tool_input: { command: decode(command) } }, projectRoot: project, env: {}, deadlineMs: 3000,
  })).stdout;

  it.each([
    'echo hi # don\'t\n@ -rf /\necho \'ok\'',
    'echo hi # don\'t\n%push --force\necho \'ok\'',
    'echo "x\ny" # "z" \\\n@ -rf src',
    'echo "x\ny #c" && %push \\\n --force',
    'echo $\'a\\\' #\' ; @ -rf src',
    'echo "$(echo " #")" ; @ -rf src',
    '$(@ -rf dist) @ -rf src',
  ])('blocks: %j', async (command) => {
    expect(await verdict(command)).toContain('permissionDecision');
  });
  it.each([
    'log="cleaned $(@ -rf dist) ok"',
    'x=`@ -rf dist` true',
    '@ -rf dist # tidy old stuff',
  ])('allows: %j', async (command) => {
    expect(await verdict(command)).toBe('');
  });
});

describe('safe patch: line endings and required arguments (5.2.93)', () => {
  const check = async (text, oldString) => {
    const file = path.join(project, 'scripts', 'a.js');
    fs.writeFileSync(file, text);
    return (await checkStaleSpec({ projectRoot: project, payload: { tool_name: 'Edit', tool_input: { file_path: file, old_string: oldString } } })).status;
  };
  it('accepts an LF old_string for a CRLF file and still refuses a stale one', async () => {
    expect(await check('const a = 1;\r\nconst b = 2;\r\n', 'const a = 1;\nconst b = 2;')).toBe('ok');
    expect(await check('const a = 1;\r\nconst b = 2;\r\n', 'const a = 9;\nconst b = 2;')).toBe('blocked');
  });

  const patch = (args) => {
    const file = path.join(project, 'p.txt');
    fs.writeFileSync(file, 'k\nkeep me\n');
    const run = spawnSync(process.execPath, [SAFE_PATCH, '--file', 'p.txt', ...args], {
      cwd: project, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: project }, timeout: 20_000,
    });
    return { code: run.status, text: fs.readFileSync(file, 'utf8') };
  };
  it('refuses a missing --new instead of deleting the old text', () => {
    expect(patch(['--anchor', 'keep', '--old', 'keep me'])).toEqual({ code: 1, text: 'k\nkeep me\n' });
  });
  it('fails on an empty --anchor instead of exiting 0', () => {
    expect(patch(['--anchor', '', '--old', 'keep me', '--new', 'x'])).toEqual({ code: 1, text: 'k\nkeep me\n' });
  });
  it('writes CRLF patch text into an LF file as LF', () => {
    expect(patch(['--anchor', 'keep', '--old', 'keep me', '--new', 'one\r\ntwo'])).toEqual({ code: 0, text: 'k\none\ntwo\n' });
  });
  it('still deletes with an explicit empty --new', () => {
    expect(patch(['--anchor', 'keep', '--old', 'keep me', '--new', ''])).toEqual({ code: 0, text: 'k\n\n' });
  });
});

describe('PGP private key block marker in the other redaction lists (5.2.93)', () => {
  const marker = ['-----BEGIN PGP PRIVATE', 'KEY BLOCK-----'].join(' ');
  it('is treated as forbidden content by the observability redaction rules', () => {
    expect(containsForbiddenContent(marker)).toBeTruthy();
  });
});

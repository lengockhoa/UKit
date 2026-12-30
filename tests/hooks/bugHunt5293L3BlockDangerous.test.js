import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';

// Placeholders keep the literal commands out of this file: @ = the delete tool, % = git, ^ = pipe.
const decode = (s) => s.replaceAll('@', 'r' + 'm').replaceAll('%', 'g' + 'it ').replaceAll('^', '|');

const BLOCK = [
  '(@ -rf src)',
  'echo `@ -rf src`',
  '%-C repo reset --hard',
  '%-c a=b push -f origin main',
  '%checkout HEAD -- .',
  '%restore --worktree --staged .',
  '%push \\\n --force',
  '@ -rf dist; sudo @ -rf src',
  'sudo @ -rf dist src',
  'echo x && bash -c \'@ -rf src\'',
  'echo "$(@ -rf src)"',
  'dd of=/dev/sda if=x',
  'mkfs -t ext4 /dev/sda1',
  'mkfs /dev/sdb',
  'sudo mkfs ext4 /dev/sdb1',
  '@ -rf dist # note \\\n@ -rf src',
  '%checkout .*',
  '%commit -m "fix #12" && %push \\\n --force',
];
const ALLOW = [
  '(cd pkg && @ -rf dist)',
  '%restore .gitignore',
  '%checkout ./README.md',
  '%restore --staged .',
  '@ -rf dist 2>/dev/null',
  'mkfs --help',
  '@ -rf dist > /dev/null 2>&1',
  '@ -rf dist # clean',
  '@ -f a.txt && tar -xrf x.tar',
  'cat > x.md <<\'EOF\'\n@ -rf /\nsee a ^ sh b\nEOF',
];

describe('block-dangerous: bypasses and false positives (5.2.93)', () => {
  let project;
  beforeAll(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-bd-'));
    fs.mkdirSync(path.join(project, 'dist'));
  });
  afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

  const verdict = async (command) => (await runHook({
    payload: { tool_input: { command: decode(command) } }, projectRoot: project, env: {}, deadlineMs: 3000,
  })).stdout;

  it.each(BLOCK)('blocks: %j', async (command) => {
    expect(await verdict(command)).toContain('permissionDecision');
  });
  it.each(ALLOW)('allows: %j', async (command) => {
    expect(await verdict(command)).toBe('');
  });
});

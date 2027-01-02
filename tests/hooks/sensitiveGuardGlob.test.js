import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const hook = path.resolve(__dirname, '..', '..', 'template_project', '.claude', 'hooks', 'sensitive-data-guard.sh');
// Isolated project dir: the hook writes latency/cache files under its project root.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdg-glob-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const run = (tool_name, tool_input) => spawnSync('bash', [hook], {
  cwd: root,
  env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: root, tool_name, tool_input }),
  encoding: 'utf8',
  timeout: 60_000,
}).status;

describe('sensitive-data-guard Glob', () => {
  it('treats a Glob .env* pattern like Grep with that glob', () => {
    const grep = run('Grep', { pattern: 'x', glob: '**/.env*' });
    expect(run('Glob', { pattern: '**/.env*' })).toBe(grep);
    expect(grep).toBe(2);
  });
  it('blocks Glob on a secret file path like Grep does', () => {
    expect(run('Glob', { pattern: '*', path: '.env' })).toBe(2);
    expect(run('Grep', { pattern: '*', path: '.env' })).toBe(2);
  });
  it('keeps the directory of a path-dependent secret', () => {
    expect(run('Glob', { pattern: '**/.aws/credentials' })).toBe(2);
    expect(run('Grep', { pattern: 'x', glob: '**/.aws/credentials' })).toBe(2);
  });
  it('fails closed on a leading * that can select a dotfile', () => {
    expect(run('Grep', { pattern: 'x', glob: '*.env' })).toBe(2);
    expect(run('Glob', { pattern: '*.env' })).toBe(2);
    expect(run('Glob', { pattern: '*.pem' })).toBe(2);
  });
  it('allows a benign Glob', () => {
    expect(run('Glob', { pattern: 'src/**/*.ts' })).toBe(0);
  });
});

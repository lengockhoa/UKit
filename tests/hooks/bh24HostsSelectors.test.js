import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

// omp names files in more ways than Claude Code's `file_path`: selectors, lists, `paths` arrays and glob paths.
let root;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-sel-'));
  for (const dir of ['src', 'tests']) fs.mkdirSync(path.join(root, dir));
  for (const file of ['.env', 'src/cart.js', 'my notes.txt']) fs.writeFileSync(path.join(root, file), 'x');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const verdict = async (toolName, toolInput) => (await runHook({
  payload: { hook_event_name: 'PreToolUse', tool_name: toolName, tool_input: toolInput },
  projectRoot: root,
  env: { PROJECT_ROOT: root, CLAUDE_PROJECT_DIR: root },
})).code;

describe('secret files named the omp way', () => {
  it.each([
    '.env#L1', '.env#L1-L5', '.env:L1', '.env:L1-L5', '.env:1..5', '.env:-5', '.env:img', '.env:raw:L2',
    'src,.env', 'src .env', 'src/cart.js .env:L1', '".env"',
  ])('blocks read %s', async (target) => {
    expect(await verdict('Read', { path: target })).toBe(2);
  });

  it.each([
    ['Read', { paths: ['.env'] }],
    ['Grep', { paths: ['src', '.env#L1'] }],
    ['Grep', { paths: '.env' }],
    ['Grep', { path: '**/.env*' }],
    ['Grep', { path: '**/{.env,x}' }],
  ])('blocks %s %j', async (toolName, toolInput) => {
    expect(await verdict(toolName, { pattern: 'KEY', ...toolInput })).toBe(2);
  });

  it.each([
    '.env.example:L1', '.env.example#L1', 'src/cart.js:L1', 'src/cart.js#L3-L9', 'src,tests', 'src tests',
    'my notes.txt', 'docs/how to use .env files.md', 'notes#1.md', 'agent://1', `${'1'.repeat(5000)}x:1`,
  ])('allows read %s', async (target) => {
    expect(await verdict('Read', { path: target })).toBe(0);
  });

  it.each([['**/*.js'], ['src/**/*.{ts,tsx}'], ['.github/**'], ['**/.env.example']])('allows grep in %s', async (target) => {
    expect(await verdict('Grep', { pattern: 'KEY', path: target })).toBe(0);
  });
});

// The guard runs under a hook deadline and a timeout lets the call through, so a long name must still get an answer.
describe('long selector-like names', () => {
  it.each([
    ['many selectors before a letter', `.env;f${':1'.repeat(45)}x`],
    ['many ranges before a letter', `.env;f:1${',1'.repeat(45)}x`],
    ['many commas', `.env;${'a,'.repeat(5000)}b`],
  ])('still blocks .env beside %s', async (_label, target) => {
    expect(await verdict('Read', { path: target })).toBe(2);
    expect(await verdict('Grep', { pattern: 'KEY', path: target })).toBe(2);
  });

  it('answers for a glob with a long run of stars', async () => {
    expect(await verdict('Grep', { pattern: 'KEY', glob: `.${'*'.repeat(40)}x`, path: 'src' })).toBe(0);
  });
});

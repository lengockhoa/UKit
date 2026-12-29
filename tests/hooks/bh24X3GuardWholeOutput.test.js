// What a command printed reaches the model whole when it is a file's text, a picture, or cannot be stored.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compressHookPayload, isVerbatimOutputCommand } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const text = Array.from({ length: 220 }, (_, i) => `  const value${i} = compute(${i}) + offset * ${i * 7};`).join('\n');
const project = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x3-whole-'));
const run = (root, command, response = {}, more = {}) => compressHookPayload({
  tool_name: 'Bash', session_id: 's', tool_input: { command }, tool_response: { stdout: text, stderr: '', ...response }, ...more,
}, { projectRoot: root });

describe('reading a file prints it whole', () => {
  it.each([
    "# check what's in the file\ncat src/app.js",
    "cd src # it's here\ncat app.js",
    "# don't touch\ngit diff src/app.js",
    "find src -name '*.js' | xargs cat",
    "rg -l foo src | xargs -n 1 sed -n '1,80p'",
    "find src -name app.js -exec cat {} +",
    'timeout 5 cat src/app.js',
    'timeout -k 5 10s cat src/app.js',
    '(cat src/app.js)',
  ])('%s', (command) => {
    expect(isVerbatimOutputCommand(command)).toBe(true);
  });

  it.each([
    'npm test',
    "npm test # it's slow",
    'timeout 60 npm test',
    '(npm test)',
    "find src -name '*.js'",
    'rg -l foo src | xargs npx eslint',
    'find src -name cat',
  ])('%s is still summarised', (command) => {
    expect(isVerbatimOutputCommand(command)).toBe(false);
  });
});

describe('output that a summary would lose', () => {
  it('a picture stays a picture', async () => {
    const stdout = `data:image/png;base64,${'iVBORw0KGgoAAAANSUhEUg'.repeat(400)}`;
    expect(await run(project(), 'python3 plot.py', { stdout, isImage: true })).toBe('');
  });

  it('on omp the output stays when its log cannot be stored, and is summarised when it can', async () => {
    const root = project();
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/tee'), 'a file, not a folder');
    expect(await run(root, 'npm test', {}, { ukit_harness: 'omp' })).toBe('');
    expect(await run(project(), 'npm test', {}, { ukit_harness: 'omp' })).toContain('Tee log: ');
  });
});

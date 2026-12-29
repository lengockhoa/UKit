import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const dirs = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const KEY = `ghp_${'a1B2c3D4'.repeat(5)}`; // built here: no key-shaped literal in the source
const wide = (text) => [...text].map((char) => `${char}\0`).join('');

async function storedText(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const texts = await Promise.all(entries.map((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? storedText(full) : fs.readFile(full, 'utf8');
  }));
  return texts.join('\n');
}

describe('secret values in stored UTF-16 output', () => {
  it('masks a value written with a NUL after every character', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-utf16-secret-'));
    dirs.push(dir);
    const lines = Array.from({ length: 900 }, (_, i) => `error row ${i} failed to load module number ${i}`);
    lines[3] = `export GITHUB_TOKEN=${KEY}`;
    await compressHookPayload({
      tool_name: 'Bash',
      tool_input: { command: 'npm run build' },
      tool_response: { stdout: wide(`${lines.join('\n')}\n`), stderr: '' },
    }, { projectRoot: dir });
    const stored = (await storedText(path.join(dir, '.ukit'))).replaceAll('\0', '');
    expect(stored).toContain('[REDACTED:');
    expect(stored).not.toContain(KEY);
  });
});

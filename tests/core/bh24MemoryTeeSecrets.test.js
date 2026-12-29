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
const stdout = Array.from({ length: 300 }, (_, i) => (i === 7
  ? `FAIL auth with token ${KEY} rejected`
  : `line ${i} of ordinary build output here`)).join('\n');
const payload = {
  tool_name: 'Bash',
  tool_input: { command: `curl -H "Authorization: token ${KEY}" https://example.test` },
  tool_response: { stdout, stderr: '', exitCode: 1 },
};

async function storedText(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const texts = await Promise.all(entries.map((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? storedText(full) : fs.readFile(full, 'utf8').then((text) => `${full}\n${text}`);
  }));
  return texts.join('\n');
}

async function project(config) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-secret-'));
  dirs.push(dir);
  if (config) {
    await fs.mkdir(path.join(dir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  }
  return dir;
}

describe('secret values in stored tool output', () => {
  it('writes none of them under .ukit, and answers a repeat the same way', async () => {
    const dir = await project();
    const first = await compressHookPayload(payload, { projectRoot: dir });
    const second = await compressHookPayload(payload, { projectRoot: dir });
    const stored = await storedText(path.join(dir, '.ukit'));
    expect(stored).toContain('[REDACTED:GitHub token]');
    expect(stored).not.toContain(KEY);
    expect(second).toBe(first);
  });

  it('keeps the output as it was when the sensitive data gate is off', async () => {
    const dir = await project({ security: { sensitiveDataGate: false } });
    await compressHookPayload(payload, { projectRoot: dir });
    expect(await storedText(path.join(dir, '.ukit'))).toContain(KEY);
  });
});

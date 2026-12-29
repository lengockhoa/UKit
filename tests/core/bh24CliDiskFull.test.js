import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { writeFileExclusive } from '../../src/core/fileOps.js';
import { applyGatewayResilienceEnv } from '../../src/core/gatewayResilienceEnv.js';

const created = [];
const realWrite = fs.writeFile;
let spy = null;

async function mktemp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24cli-'));
  created.push(dir);
  return dir;
}

// Writes to a matching path store half the data and fail, like a full disk.
function diskFullFor(matches) {
  spy = vi.spyOn(fs, 'writeFile').mockImplementation(async (file, data, options) => {
    if (!matches(String(file))) return realWrite(file, data, options);
    await realWrite(file, data.slice(0, Math.floor(data.length / 2)), options);
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  });
}

afterEach(async () => {
  spy?.mockRestore();
  spy = null;
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe('a full disk during install', () => {
  it('leaves no half-written new file for the next run to keep', async () => {
    const file = path.join(await mktemp(), 'docs', 'MEMORY.md');
    diskFullFor((name) => name.endsWith('MEMORY.md'));
    await expect(writeFileExclusive(file, 'template content')).rejects.toThrow('ENOSPC');
    await expect(fs.access(file)).rejects.toThrow();
  });

  it('does not truncate settings.json while adding the gateway env', async () => {
    const root = await mktemp();
    const file = path.join(root, '.claude', 'settings.json');
    const original = '{\n  "custom": "mine",\n  "env": { "ANTHROPIC_BASE_URL": "https://gw.example.test" }\n}\n';
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, original);
    diskFullFor((name) => /settings\.json(\.tmp-[^/\\]*)?$/.test(name));
    await expect(applyGatewayResilienceEnv({ projectRoot: root, homeDir: root, env: {} })).rejects.toThrow('ENOSPC');
    expect(await fs.readFile(file, 'utf8')).toBe(original);
  });
});

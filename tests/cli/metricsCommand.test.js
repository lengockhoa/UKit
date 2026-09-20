import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-metrics-cli-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('ukit metrics', () => {
  it('exits 0 and prints zeroed table on an empty repo', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
    expect(stdout).toMatch(/route-outcomes/i);
    expect(stdout).toMatch(/memory/i);
  });

  it('--json output parses with routeOutcomes/failurePatterns/memory keys', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'metrics', '--json'], { cwd: tmpDir });
    const parsed = JSON.parse(stdout);
    expect(parsed).toHaveProperty('routeOutcomes');
    expect(parsed).toHaveProperty('failurePatterns');
    expect(parsed).toHaveProperty('memory');
  });

  it('unknown flag exits non-zero', async () => {
    await expect(
      execFileAsync('node', [binPath, 'metrics', '--bogus'], { cwd: tmpDir }),
    ).rejects.toMatchObject({ code: 1 });
  });
});

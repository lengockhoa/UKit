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
const manualPath = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');

async function readManualLines() {
  try {
    const raw = await fs.readFile(manualPath(), 'utf8');
    return raw.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-feedback-cli-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('ukit feedback', () => {
  it('appends a {ts,text} line and prints "feedback recorded"', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'feedback', 'wrong route'], { cwd: tmpDir });
    expect(stdout).toMatch(/feedback recorded/);
    const lines = await readManualLines();
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toBe('wrong route');
    expect(typeof lines[0].ts).toBe('number');
    expect(lines[0]).not.toHaveProperty('sessionId');
  });

  it('records --target and UKIT_SESSION_ID env sessionId', async () => {
    await execFileAsync(
      'node',
      [binPath, 'feedback', 'bad pick', '--target', 'src/x.js'],
      { cwd: tmpDir, env: { ...process.env, UKIT_SESSION_ID: 'sess-42' } },
    );
    const lines = await readManualLines();
    expect(lines[0].targetFile).toBe('src/x.js');
    expect(lines[0].sessionId).toBe('sess-42');
  });

  it('missing text exits 1 with usage on stderr', async () => {
    await expect(
      execFileAsync('node', [binPath, 'feedback'], { cwd: tmpDir }),
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringMatching(/usage/i) });
    expect(await readManualLines()).toHaveLength(0);
  });

  it('unknown flag exits 1 with usage on stderr', async () => {
    await expect(
      execFileAsync('node', [binPath, 'feedback', '--bogus'], { cwd: tmpDir }),
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringMatching(/usage/i) });
  });

  it('--list prints byKind roll-up and writes nothing', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'feedback', '--list'], { cwd: tmpDir });
    expect(stdout).toMatch(/rescue/);
    expect(stdout).toMatch(/re-route/);
    expect(await readManualLines()).toHaveLength(0);
  });

  it('--help prints usage', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'feedback', '--help'], { cwd: tmpDir });
    expect(stdout).toMatch(/Usage: ukit feedback/);
  });
});

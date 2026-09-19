import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');

// Preloaded into the spawned CLI: makes the runtime-config fs read never
// resolve, simulating a wedged filesystem mount (pending promise, free loop).
const WEDGE_STUB = `import fs from 'node:fs';
const origReadFile = fs.promises.readFile;
fs.promises.readFile = (target, ...rest) => {
  if (String(target).endsWith('config.json')) {
    // Keep the event loop alive like a real wedged mount would (a pending
    // syscall holds a handle); without it the process would just exit.
    setInterval(() => {}, 60_000);
    return new Promise(() => {});
  }
  return origReadFile(target, ...rest);
};
`;

let tmpDir;
let stubPath;

beforeEach(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-cli-deadline-'));
  // `ukit status` requires the shared runtime dir to exist before it reads config.
  await fsp.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
  stubPath = path.join(tmpDir, 'wedge-stub.mjs');
  await fsp.writeFile(stubPath, WEDGE_STUB);
});

afterEach(async () => {
  await fsp.rm(tmpDir, { recursive: true, force: true });
});

describe('runCli deadline (BUG-C23-14)', () => {
  it('exits bounded with a message when the filesystem wedges', async () => {
    const child = spawn(process.execPath, ['--import', pathToFileURL(stubPath).href, binPath, 'status'], {
      cwd: tmpDir,
      env: { ...process.env, UKIT_CLI_DEADLINE_MS: '300' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });

    const result = await new Promise((resolve) => {
      const bail = setTimeout(() => {
        child.kill('SIGKILL');
        resolve({ timedOut: true, code: null });
      }, 15_000);
      child.on('close', (code) => {
        clearTimeout(bail);
        resolve({ timedOut: false, code });
      });
    });

    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(1);
    expect(stderr).toMatch(/timed out after 300ms/i);
  }, 20_000);

  it('still completes normally when nothing wedges', async () => {
    const child = spawn(process.execPath, [binPath, '--version'], {
      cwd: tmpDir,
      env: { ...process.env, UKIT_CLI_DEADLINE_MS: '2000' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });

    const code = await new Promise((resolve) => child.on('close', resolve));
    expect(code).toBe(0);
    expect(stdout).toMatch(/ukit \d+\.\d+\.\d+/);
  }, 10_000);
});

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

describe('resolveCliDeadlineMs (C79-07)', () => {
  let savedDeadlineEnv;
  beforeEach(() => {
    savedDeadlineEnv = process.env.UKIT_CLI_DEADLINE_MS;
  });
  afterEach(() => {
    if (savedDeadlineEnv === undefined) delete process.env.UKIT_CLI_DEADLINE_MS;
    else process.env.UKIT_CLI_DEADLINE_MS = savedDeadlineEnv;
  });

  it('case 1: a plain subcommand gets the 120s default', async () => {
    delete process.env.UKIT_CLI_DEADLINE_MS;
    const { resolveCliDeadlineMs } = await import('../../src/cli/deadline.js');
    expect(resolveCliDeadlineMs(['status'])).toBe(120_000);
  });

  it('case 2: `update` gets a 10-minute budget matching npm install', async () => {
    delete process.env.UKIT_CLI_DEADLINE_MS;
    const { resolveCliDeadlineMs } = await import('../../src/cli/deadline.js');
    expect(resolveCliDeadlineMs(['update'])).toBe(10 * 60 * 1000);
  });

  it('case 3: UKIT_CLI_DEADLINE_MS still wins over the update budget', async () => {
    process.env.UKIT_CLI_DEADLINE_MS = '5000';
    const { resolveCliDeadlineMs } = await import('../../src/cli/deadline.js');
    expect(resolveCliDeadlineMs(['update'])).toBe(5000);
  });

  it('parity: `update` deadline never under-budgets the npm install timeout', async () => {
    delete process.env.UKIT_CLI_DEADLINE_MS;
    const { resolveCliDeadlineMs } = await import('../../src/cli/deadline.js');
    const { NPM_INSTALL_TIMEOUT_MS } = await import('../../src/core/update.js');
    // Guard against drift: deadline.js duplicates NPM_INSTALL_TIMEOUT_MS inline
    // (dependency-free for audit stub packages). Shrinking one without the other
    // re-introduces the killed-mid-`npm install` bug this task fixes.
    expect(resolveCliDeadlineMs(['update'])).toBe(NPM_INSTALL_TIMEOUT_MS);
  });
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
    expect(stderr).toContain("'ukit status' timed out after 300ms");
  }, 20_000);

  it('case 4: watchdog names the subcommand when `update` wedges', async () => {
    // Wedge the package.json read only for the `update` invocation so the
    // watchdog fires mid-run — the diagnostic must name 'ukit update'.
    const pkgWedgeStub = path.join(tmpDir, 'pkg-wedge-stub.mjs');
    await fsp.writeFile(pkgWedgeStub, `import fs from 'node:fs';
const origReadFile = fs.promises.readFile;
fs.promises.readFile = (target, ...rest) => {
  if (process.argv.includes('update') && String(target).endsWith('package.json')) {
    setInterval(() => {}, 60_000); // keep the event loop alive like a wedged mount (pending syscall holds a handle); the bin/ukit watchdog is ref'd, but this mirrors the real-world stall shape
    return new Promise(() => {});
  }
  return origReadFile(target, ...rest);
};
`);

    const child = spawn(process.execPath, ['--import', pathToFileURL(pkgWedgeStub).href, binPath, 'update'], {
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
    expect(stderr).toContain("'ukit update' timed out after 300ms");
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

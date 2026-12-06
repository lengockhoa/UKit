// TASK-001 audit tests — CLI surface (bin/ukit, src/cli/**).
// Cases 1–4 from the task Test Cases table + one regression per defect fixed.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// runCli routing check needs install stubbed; every other test uses the real
// modules (importActual where the mocked module itself is under test).
vi.mock('../../src/cli/commands/install.js', () => ({
  runInstall: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/core/update.js', () => ({
  updateUkit: vi.fn(),
  runAdvisorRefreshAfterUpdate: vi.fn(() => ({ ran: true, reason: null })),
  runInstallAfterUpdate: vi.fn(() => ({ ran: false, reason: 'not-a-ukit-project' })),
  readInstalledGlobalVersion: vi.fn(() => null),
  verifyInstalledPackage: vi.fn(() => ({ ok: true, problems: [], notes: [] })),
  isGlobalUkitLinked: vi.fn(() => false),
  isPublishedVersion: vi.fn(() => false),
  rollbackGlobalPackage: vi.fn(() => ({ ok: false })),
  UKIT_PACKAGE_NAME: '@ngockhoale/ukit',
}));
vi.mock('../../src/index/buildIndex.js', () => ({
  buildCodeIndex: vi.fn().mockResolvedValue({ fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '/tmp/x' }),
  buildDerivedIndexArtifacts: vi.fn().mockResolvedValue(undefined),
  isIndexStale: vi.fn().mockResolvedValue(false),
  DEFAULT_INDEX_CACHE_MAX_AGE_MS: 60_000,
  getIndexArtifactGeneratedAt: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../src/index/taskRouting.js', () => ({
  deriveTaskRoute: vi.fn().mockResolvedValue({
    activeSkills: [],
    routeSummary: { line: 'task=simple' },
    routingContext: { taskType: 'simple' },
  }),
}));
vi.mock('../../src/core/codeintel/compiler.js', () => ({
  compileContext: vi.fn().mockResolvedValue({
    schema: 'context-packet/v1',
    mode: 'peek',
    budget: { requested: null, used: 0 },
    anchors: [],
    evidence: [],
    relations: [],
    tests: [],
    memory: [],
    omitted: [],
    next_actions: [],
  }),
}));

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');
const cliIndexPath = path.join(repoRoot, 'src', 'cli', 'index.js');
const cliDeadlinePath = path.join(repoRoot, 'src', 'cli', 'deadline.js');

const { runCli } = await import('../../src/cli/index.js');
const { runInstall } = await import('../../src/cli/commands/install.js');
const { resolveOptionalToolKeys } = await import('../../src/cli/adapters.js');
const { parseIndexArgs, CONTEXT_FLAG_DEFINITIONS } = await import('../../src/cli/commands/indexArgs.js');
const { runCode } = await import('../../src/cli/commands/code.js');
const { runMemory } = await import('../../src/cli/commands/memory.js');
const { runStatus } = await import('../../src/cli/commands/status.js');
const { runUpdate } = await import('../../src/cli/commands/update.js');
const { runIndexTools } = await import('../../src/cli/commands/indexTools.js');
const { updateUkit } = await import('../../src/core/update.js');
const { deriveTaskRoute } = await import('../../src/index/taskRouting.js');

function spawnNode(args, { cwd, env = {}, timeoutMs = 15_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    const bail = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ timedOut: true, code: null, stdout, stderr });
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(bail);
      resolve({ timedOut: false, code, stdout, stderr });
    });
  });
}

// A minimal package root: real bin/ukit + a stub src/cli/index.js so the entry
// script's own behavior (watchdog, package.json read, error path) is exercised
// without running the real install pipeline.
async function makeStubPackage({ packageJson, cliSource }) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-cli-'));
  await fsp.mkdir(path.join(dir, 'bin'), { recursive: true });
  await fsp.mkdir(path.join(dir, 'src', 'cli'), { recursive: true });
  await fsp.copyFile(binPath, path.join(dir, 'bin', 'ukit'));
  await fsp.copyFile(cliDeadlinePath, path.join(dir, 'src', 'cli', 'deadline.js'));
  await fsp.writeFile(path.join(dir, 'src', 'cli', 'index.js'), cliSource);
  if (packageJson !== null) {
    await fsp.writeFile(path.join(dir, 'package.json'), packageJson);
  }
  return dir;
}

let tmpDir;
beforeEach(() => { vi.clearAllMocks(); });
afterEach(async () => {
  if (tmpDir) {
    await fsp.rm(tmpDir, { recursive: true, force: true });
    tmpDir = undefined;
  }
});

describe('task test cases', () => {
  it('case 1: bare `ukit` routes to the default install command (documented default)', async () => {
    // SPEC/task wording says "prints help/usage" but the shipped contract is
    // "install is the default command" (see runCli comment + tests/cli/index.test.js).
    // The observable contract asserted here: bare invocation does not error and
    // reaches install.
    await runCli({ argv: [], packageRoot: '/pkg', projectRoot: '/proj', packageVersion: '1.0.0' });
    expect(runInstall).toHaveBeenCalledOnce();
  });

  it('case 2: `ukit frobnicate` exits non-zero with a [UKit] message, not a silent exit', async () => {
    const result = await spawnNode([binPath, 'frobnicate'], { cwd: repoRoot });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('[UKit]');
    expect(result.stderr).toContain('Unknown command');
  });

  it('case 3: importing src/cli/index.js arms no deadline timer and does not exit', async () => {
    const result = await spawnNode(
      ['-e', `import(${JSON.stringify(pathToFileURL(cliIndexPath).href)}).then(() => console.log('IMPORT_OK'))`],
      { cwd: repoRoot, timeoutMs: 10_000 },
    );
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('IMPORT_OK');
  });

  it('case 4: corrupt package.json at packageRoot → exit 1 with the file named, not a silent exit', async () => {
    // NOTE: Node's ESM loader parses the nearest package.json to pick the module
    // type BEFORE bin/ukit executes, so a corrupt file exits 1 with
    // ERR_INVALID_PACKAGE_CONFIG naming the path — the [UKit] prefix is
    // unreachable on this path. The contract asserted: non-zero exit + the
    // offending file named in the error (parse context), no stack-less exit 0.
    tmpDir = await makeStubPackage({
      packageJson: '{invalid',
      cliSource: 'export async function runCli() {}\n',
    });
    const result = await spawnNode([path.join(tmpDir, 'bin', 'ukit'), 'status'], { cwd: tmpDir });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('package.json');
    expect(result.stderr).toMatch(/ERR_INVALID_PACKAGE_CONFIG|Failed to parse/);
  });
});

describe('audit defect regressions', () => {
  it('watchdog fires (exit 1) when runCli hangs with no event-loop handles — no silent exit 0', async () => {
    tmpDir = await makeStubPackage({
      packageJson: '{"name":"stub","version":"9.9.9"}',
      // Never settles and holds no handles — the BUG-C21-13 EOF class.
      cliSource: 'export async function runCli() { return new Promise(() => {}); }\n',
    });
    const result = await spawnNode([path.join(tmpDir, 'bin', 'ukit'), 'status'], {
      cwd: tmpDir,
      env: { UKIT_CLI_DEADLINE_MS: '300' },
    });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/timed out after 300ms/i);
  });

  it('ukit install --help prints usage instead of an Unknown option error', async () => {
    const { runInstall: realRunInstall } = await vi.importActual('../../src/cli/commands/install.js');
    const output = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a) => output.push(a.join(' ')));
    try {
      await realRunInstall({ packageRoot: '/pkg', projectRoot: '/proj', packageVersion: '1.0.0', argv: ['--help'] });
    } finally {
      spy.mockRestore();
    }
    expect(output.join('\n')).toContain('Usage: ukit install');
  });

  it('--tools= (empty value) throws instead of silently deselecting every adapter', () => {
    expect(() => resolveOptionalToolKeys('')).toThrow(/--tools/);
    expect(() => resolveOptionalToolKeys('   ')).toThrow(/--tools/);
  });

  it('parseIndexArgs keeps the full --flag=a=b value instead of truncating at the second =', () => {
    const { flags } = parseIndexArgs(['--target=foo=bar.js', 'intent'], CONTEXT_FLAG_DEFINITIONS);
    expect(flags.get('--target')).toBe('foo=bar.js');
  });

  it('code extractFlag: --mode followed by another flag throws Missing value instead of swallowing it', async () => {
    await expect(
      runCode({ projectRoot: '/proj', argv: ['context', 'task', '--mode', '--budget', '5'] }),
    ).rejects.toThrow(/Missing value for --mode/);
  });

  it('memory extractFlag: --project followed by another flag throws instead of corrupting projectId', async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-mem-'));
    await fsp.mkdir(path.join(tmpDir, '.ukit'), { recursive: true });
    await expect(
      runMemory({ projectRoot: tmpDir, argv: ['propose', 'some text', '--project', '--category', 'bug'] }),
    ).rejects.toThrow(/Missing value for --project/);
  });

  it('ukit status rejects unknown arguments instead of ignoring them', async () => {
    await expect(runStatus({ projectRoot: '/proj', argv: ['--bogus'] })).rejects.toThrow(/Unknown option/);
  });

  it('ukit update rejects positional arguments instead of running the upgrade', async () => {
    await expect(
      runUpdate({ packageVersion: '1.0.0', argv: ['bogus-positional'], cwd: '/proj' }),
    ).rejects.toThrow(/Unexpected argument/);
    expect(updateUkit).not.toHaveBeenCalled();
  });

  it('ukit index route warns + falls back to claude on an unknown --adapter', async () => {
    const warnings = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => warnings.push(a.join(' ')));
    try {
      await runIndexTools({
        projectRoot: '/proj',
        argv: ['route', 'fix the bug', '--adapter', 'opencode'],
      });
    } finally {
      spy.mockRestore();
    }
    expect(warnings.join('\n')).toMatch(/unknown --adapter "opencode"/i);
    expect(deriveTaskRoute).toHaveBeenCalledWith(
      expect.objectContaining({ commandNamespace: '.claude' }),
    );
  });

  it('memory episode tolerates a null receipt entry instead of crashing', async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-ep-'));
    const ledgerDir = path.join(tmpDir, '.ukit', 'storage', 'cache', 'exec-ledger');
    await fsp.mkdir(ledgerDir, { recursive: true });
    await fsp.writeFile(path.join(ledgerDir, 'sess-1.json'), JSON.stringify({
      sessionId: 'sess-1',
      writeSucceeded: true,
      verificationAttempted: false,
      receipts: [null],
    }));
    const output = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a) => output.push(a.join(' ')));
    try {
      await runMemory({ projectRoot: tmpDir, argv: ['episode', '--dry-run', '--session', 'sess-1'] });
    } finally {
      spy.mockRestore();
    }
    // No real project file in the receipts: nothing verifiable to record (no content-free episode).
    expect(output.join('\n')).toContain('episode (dry-run): no successful write');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  captureCompressedToolOutput,
  compressToolOutput,
  summarizeOutputHistory,
} from '../../src/core/output/index.js';
import { estimateTokenCount } from '../../src/core/token/index.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-output-core-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('output compression', () => {
  it('compresses noisy terminal output while preserving failures, files, and final summaries', () => {
    const raw = [
      ' RUN  v2.1.9 /repo',
      ' ✓ tests/a.test.js (3 tests) 10ms',
      ' ✓ tests/a.test.js (3 tests) 10ms',
      'stdout | tests/auth/login.test.js > login flow > prints debug noise',
      'DEBUG request payload size=18231',
      'DEBUG request payload size=18231',
      'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
      'Error: invalid token',
      '    at src/auth/login.js:41:13',
      ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
      'AssertionError: expected 401 to be 403',
      ' Test Files  1 failed | 5 passed (6)',
      '      Tests  1 failed | 42 passed (43)',
      '   Start at  10:00:00',
      '   Duration  1.23s',
    ].join('\n');

    const result = compressToolOutput({
      command: 'npx vitest run',
      stdout: raw,
      stderr: '',
      exitCode: 1,
      maxTokens: 120,
    });

    expect(result.summary).toContain('npx vitest run');
    expect(result.summary).toContain('invalid token');
    expect(result.summary).toContain('src/auth/login.js:41:13');
    expect(result.summary).toContain('1 failed | 42 passed');
    expect(result.summary).not.toContain('DEBUG request payload size=18231\nDEBUG request payload size=18231');
    expect(result.savedTokens).toBeGreaterThan(0);
  });

  it('keeps package-manager install summaries and hard failure anchors while dropping progress noise', () => {
    const stdout = [
      'Progress: resolved 1, reused 0, downloaded 0, added 0',
      'Progress: resolved 214, reused 0, downloaded 126, added 0',
      ' WARN  deprecated inflight@1.0.6: This module is not supported, and leaks memory.',
      ' WARN  Issues with peer dependencies found',
      '.',
      '└─┬ eslint-config-next 14.2.0',
      '  └── ✕ unmet peer eslint@^8.57.0: found 9.1.0',
      'Packages: +342',
      '++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++',
      'Progress: resolved 342, reused 0, downloaded 342, added 342, done',
      'dependencies:',
      '+ next 14.2.0',
      '+ react 18.3.1',
      '',
      '╭ Warning ─────────────────────────────────────────────────────────────────────╮',
      '│                                                                              │',
      '│   Ignored build scripts: sharp.                                              │',
      '│   Run "pnpm approve-builds" to pick which dependencies should be allowed     │',
      '│   to run scripts.                                                            │',
      '│                                                                              │',
      '╰──────────────────────────────────────────────────────────────────────────────╯',
      '',
      'Done in 18.4s',
    ].join('\n');

    const result = compressToolOutput({
      command: 'pnpm install',
      stdout,
      stderr: '',
      exitCode: 0,
      maxTokens: 110,
    });

    expect(result.summary).toContain('pnpm install');
    expect(result.summary).toContain('deprecated inflight@1.0.6');
    expect(result.summary).toContain('unmet peer eslint@^8.57.0');
    expect(result.summary).toContain('Packages: +342');
    expect(result.summary).toContain('Done in 18.4s');
    expect(result.summary).not.toContain('resolved 214, reused 0, downloaded 126');
    expect(result.savedTokens).toBeGreaterThan(0);
  });

  it('falls back to anchor-first compression when the token budget is too tight for the default ordering', () => {
    const stdout = [
      'WARN retrying request to registry mirror #1',
      'WARN retrying request to registry mirror #2',
      'WARN retrying request to registry mirror #3',
      'WARN retrying request to registry mirror #4',
      'WARN retrying request to registry mirror #5',
      'ERROR build failed for service api',
      'src/server/api/auth.ts:88:12',
      'AssertionError: expected status 401 to equal 403',
      'Tests  1 failed | 12 passed (13)',
      'Duration  4.51s',
    ].join('\n');

    const result = compressToolOutput({
      command: 'pnpm vitest run tests/auth.test.ts',
      stdout,
      stderr: '',
      exitCode: 1,
      maxTokens: 26,
    });

    expect(result.summary).toContain('pnpm vitest run tests/auth.test.ts');
    expect(result.summary).toContain('ERROR build failed for service api');
    expect(result.summary).toContain('src/server/api/auth.ts:88:12');
    expect(result.summary).toContain('AssertionError: expected status 401 to equal 403');
    expect(result.summary).not.toContain('WARN retrying request to registry mirror #1');
  });

  it('bounds forced anchor output when important lines are too large', () => {
    const hugeError = `ERROR ${'failure detail '.repeat(120)}`;
    const result = compressToolOutput({
      command: 'yarn test tests/huge.test.js',
      stdout: [
        hugeError,
        `src/huge.js:12:1 ${'trace '.repeat(120)}`,
        `AssertionError: ${'expected value '.repeat(120)}`,
        'Tests 1 failed | 0 passed (1)',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      maxTokens: 40,
    });

    expect(estimateTokenCount(result.summary)).toBeLessThanOrEqual(80);
    expect(result.summary).toContain('ERROR');
  });

  it('shortens project-root absolute paths in compressed command output', () => {
    const projectRoot = path.join(tmpDir, 'demo-project');
    const absoluteScript = path.join(projectRoot, '.claude', 'ukit', 'index', 'triage.mjs');
    const absoluteSource = path.join(projectRoot, 'src', 'auth', 'login.js');

    const result = compressToolOutput({
      projectRoot,
      command: `node ${absoluteScript} "invalid token"`,
      stdout: [
        'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
        'Error: invalid token',
        `    at ${absoluteSource}:41:13`,
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      maxTokens: 120,
    });

    expect(result.summary).toContain('node .claude/ukit/index/triage.mjs "invalid token"');
    expect(result.summary).toContain('src/auth/login.js:41:13');
    expect(result.summary).not.toContain(projectRoot);
    expect(result.command).toBe('node .claude/ukit/index/triage.mjs "invalid token"');
  });

  it('summarizes output history into status-friendly metrics', () => {
    const summary = summarizeOutputHistory({
      entries: [
        { timestamp: Date.UTC(2026, 3, 21, 10, 0, 0), profile: 'test-runner', tokensBefore: 500, tokensAfter: 200, savedTokens: 300, rawSaved: true },
        { timestamp: Date.UTC(2026, 3, 21, 11, 0, 0), profile: 'search', tokensBefore: 300, tokensAfter: 180, savedTokens: 120, rawSaved: false },
      ],
    });

    expect(summary.lastCompressedAt).toBe('2026-04-21T11:00:00.000Z');
    expect(summary.savingsLabel).toBe('52% avg');
    expect(summary.entryCount).toBe(2);
    expect(summary.recoveryCount).toBe(1);
    expect(summary.byProfile[0]).toMatchObject({ profile: 'test-runner', recoveryCount: 1 });
  });

  it('dedupes repeated output-history entries when different raw logs compress to the same summary', async () => {
    const projectRoot = path.join(tmpDir, 'demo-project');

    const first = await captureCompressedToolOutput(projectRoot, {
      command: 'npx vitest run',
      stdout: [
        'DEBUG retry attempt=1',
        'DEBUG payload bytes=18230',
        'Error: invalid token',
        `    at ${path.join(projectRoot, 'src', 'auth', 'login.js')}:41:13`,
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
      maxTokens: 180,
    });

    const second = await captureCompressedToolOutput(projectRoot, {
      command: 'npx vitest run',
      stdout: [
        'DEBUG retry attempt=2',
        'DEBUG payload bytes=18231',
        'Error: invalid token',
        `    at ${path.join(projectRoot, 'src', 'auth', 'login.js')}:41:13`,
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
      maxTokens: 180,
    });

    expect(second.summary.replace(/tee\/.+\.log/g, 'tee/<raw>.log')).toBe(
      first.summary.replace(/tee\/.+\.log/g, 'tee/<raw>.log'),
    );

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );

    expect(outputHistory.entries).toHaveLength(1);
    expect(outputHistory.entries[0]?.rawPath).toBe(second.rawPath);
    expect(second.rawPath).not.toBe(first.rawPath);
  });

  it('refreshes recent output history timestamps when a prompt-cache hit reuses the same compressed summary', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-21T10:00:00Z'));

    const projectRoot = path.join(tmpDir, 'demo-project');
    const payload = {
      command: 'npx vitest run',
      stdout: [
        ' RUN  v2.1.9 /repo',
        'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
        'Error: invalid token',
        `    at ${path.join(projectRoot, 'src', 'auth', 'login.js')}:41:13`,
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
        '      Tests  1 failed | 42 passed (43)',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: true,
      maxTokens: 120,
    };

    const first = await captureCompressedToolOutput(projectRoot, payload);
    const firstHistory = JSON.parse(
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    const firstTimestamp = firstHistory.entries[0]?.timestamp;

    vi.setSystemTime(new Date('2026-04-21T10:05:00Z'));

    const second = await captureCompressedToolOutput(projectRoot, payload);
    const secondHistory = JSON.parse(
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );

    expect(first.fromCache).toBe(false);
    expect(second.fromCache).toBe(true);
    expect(second.summary).toBe(first.summary);
    expect(secondHistory.entries).toHaveLength(1);
    expect(secondHistory.entries[0]?.timestamp).toBe(Date.parse('2026-04-21T10:05:00Z'));
    expect(secondHistory.entries[0]?.timestamp).toBeGreaterThan(firstTimestamp);
  });

  it('does not serve a stale cached summary when only the exit code changes', async () => {
    const projectRoot = path.join(tmpDir, 'demo-project');
    const basePayload = {
      command: 'npx vitest run',
      stdout: [
        ' RUN  v2.1.9 /repo',
        'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
        'Error: invalid token',
        `    at ${path.join(projectRoot, 'src', 'auth', 'login.js')}:41:13`,
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
        '      Tests  1 failed | 42 passed (43)',
      ].join('\n'),
      stderr: '',
      promptCache: true,
      maxTokens: 120,
    };

    const failed = await captureCompressedToolOutput(projectRoot, { ...basePayload, exitCode: 1 });
    const passed = await captureCompressedToolOutput(projectRoot, { ...basePayload, exitCode: 0 });

    expect(failed.fromCache).toBe(false);
    expect(passed.fromCache).toBe(false);
    expect(passed.requestKey).not.toBe(failed.requestKey);
    expect(passed.summary).toContain('(exit 0)');
    expect(passed.summary).not.toContain('(exit 1)');
  });

  it('writes distinct recovery files for repeated identical command failures', async () => {
    const projectRoot = path.join(tmpDir, 'demo-project');
    const payload = {
      command: 'npx vitest run tests/auth/login.test.js',
      stdout: [
        'Error: invalid token',
        ' FAIL tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
      maxTokens: 120,
    };

    const first = await captureCompressedToolOutput(projectRoot, payload);
    const second = await captureCompressedToolOutput(projectRoot, payload);

    expect(second.rawPath).not.toBe(first.rawPath);
    await expect(fs.readFile(path.join(projectRoot, first.rawPath), 'utf8')).resolves.toContain('invalid token');
    await expect(fs.readFile(path.join(projectRoot, second.rawPath), 'utf8')).resolves.toContain('invalid token');
  });

  it('keeps the recovery hint when multiple summary lines must be removed', async () => {
    const projectRoot = path.join(tmpDir, 'demo-project');
    const result = await captureCompressedToolOutput(projectRoot, {
      command: 'npx vitest run tests/huge.test.js',
      stdout: [
        `Error: ${'very long failure '.repeat(80)}`,
        ` FAIL tests/huge.test.js > huge failure ${'details '.repeat(80)}`,
        `AssertionError: ${'expected '.repeat(80)}`,
        `Tests 1 failed | ${'summary '.repeat(80)}`,
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
      maxTokens: 90,
    });

    expect(result.summary).toContain('Tee log: .ukit/storage/cache/tee/');
    expect(result.rawSaved).toBe(true);
  });

  it('preserves raw failure output in tee storage and records recovery metadata without creating a second history system', async () => {
    const projectRoot = path.join(tmpDir, 'demo-project');

    const result = await captureCompressedToolOutput(projectRoot, {
      command: 'npx vitest run tests/auth/login.test.js',
      stdout: [
        ' RUN  v2.1.9 /repo',
        'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
        'Error: invalid token',
        `    at ${path.join(projectRoot, 'src', 'auth', 'login.js')}:41:13`,
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
        '      Tests  1 failed | 42 passed (43)',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
      maxTokens: 120,
    });

    expect(result.summary).toContain('Tee log: .ukit/storage/cache/tee/');

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    expect(outputHistory.entries).toHaveLength(1);
    expect(outputHistory.entries[0]?.rawSaved).toBe(true);
    expect(outputHistory.entries[0]?.recoveryReason).toBe('failure');
    expect(outputHistory.entries[0]?.rawPath).toMatch(/^\.ukit\/storage\/cache\/tee\/.+\.log$/);
    expect(outputHistory.entries[0]?.rawBytes).toBeGreaterThan(0);

    const rawFailureOutput = await fs.readFile(
      path.join(projectRoot, outputHistory.entries[0].rawPath),
      'utf8',
    );
    expect(rawFailureOutput).toContain('Error: invalid token');
    expect(rawFailureOutput).toContain('AssertionError: expected 401 to be 403');
  });

  it('compresses ripgrep-style search output while preserving top match details and remaining anchors', () => {
    const result = compressToolOutput({
      command: 'rg "invalid token" src tests',
      stdout: [
        'src/auth/login.js:41:throw new Error("invalid token");',
        'src/auth/login.js:57:return formatError("invalid token");',
        'src/auth/tokenStore.js:12:const INVALID_TOKEN = "invalid token";',
        'src/auth/tokenStore.js:28:logger.warn("invalid token");',
        'tests/auth/login.test.js:33:expect(error.message).toContain("invalid token");',
        'tests/auth/tokenStore.test.js:12:expect(validate("bad")).toBe(false);',
      ].join('\n'),
      stderr: '',
      exitCode: 0,
      maxTokens: 120,
    });

    expect(result.summary).toContain('rg "invalid token" src tests');
    expect(result.summary).toContain('src/auth/login.js:41:throw new Error("invalid token");');
    expect(result.summary).toContain('src/auth/tokenStore.js:12:const INVALID_TOKEN = "invalid token";');
    expect(result.summary).toContain('Match anchors:');
    expect(result.summary).toContain('tests/auth/login.test.js:33');
    expect(result.summary).toContain('+1 more');
    expect(result.summary).not.toContain('src/auth/login.js:57:return formatError("invalid token");');
    expect(result.summary).not.toContain('tests/auth/tokenStore.test.js:12:expect(validate("bad")).toBe(false);');
  });

  it('compresses long file-list output while preserving representative path anchors', () => {
    const result = compressToolOutput({
      command: 'find src tests docs -type f',
      stdout: [
        'src/auth/login.js',
        'src/auth/tokenStore.js',
        'src/core/fileOps.js',
        'src/core/router.js',
        'tests/auth/login.test.js',
        'tests/auth/tokenStore.test.js',
        'docs/MEMORY.md',
        'docs/WORKLOG.md',
      ].join('\n'),
      stderr: '',
      exitCode: 0,
      maxTokens: 120,
    });

    expect(result.summary).toContain('find src tests docs -type f');
    expect(result.summary).toContain('src/auth/login.js');
    expect(result.summary).toContain('tests/auth/login.test.js');
    expect(result.summary).toContain('docs/MEMORY.md');
    expect(result.summary).toContain('Path anchors:');
    expect(result.summary).toContain('src/core/fileOps.js');
    expect(result.summary).toContain('+2 more');
    expect(result.summary).not.toContain('src/core/router.js');
    expect(result.summary).not.toContain('docs/WORKLOG.md');
  });

  it('compresses tree-style directory output into representative path anchors', () => {
    const result = compressToolOutput({
      command: 'tree src tests docs',
      stdout: [
        'src',
        '├── auth',
        '│   ├── login.js',
        '│   └── tokenStore.js',
        '├── core',
        '│   ├── fileOps.js',
        '│   └── router.js',
        'tests',
        '└── auth',
        '    ├── login.test.js',
        '    └── tokenStore.test.js',
        'docs',
        '├── MEMORY.md',
        '└── WORKLOG.md',
        '',
        '5 directories, 8 files',
      ].join('\n'),
      stderr: '',
      exitCode: 0,
      maxTokens: 120,
    });

    expect(result.summary).toContain('tree src tests docs');
    expect(result.summary).toContain('src/auth/login.js');
    expect(result.summary).toContain('src/core/fileOps.js');
    expect(result.summary).toContain('tests/auth/login.test.js');
    expect(result.summary).toContain('docs/MEMORY.md');
    expect(result.summary).toContain('Path anchors:');
    expect(result.summary).toContain('+2 more');
    expect(result.summary).not.toContain('├── login.js');
    expect(result.summary).not.toContain('src/core/router.js');
    expect(result.summary).not.toContain('docs/WORKLOG.md');
  });

  it('compresses long git diff --stat output while preserving key file stats and final change summary', () => {
    const result = compressToolOutput({
      command: 'git diff --stat',
      stdout: [
        ' src/auth/login.js | 12 ++++++++----',
        ' src/auth/tokenStore.js | 8 ++++++--',
        ' src/core/router.js | 7 ++++---',
        ' tests/auth/login.test.js | 11 ++++++++++-',
        ' docs/MEMORY.md | 4 ++--',
        ' docs/WORKLOG.md | 3 ++-',
        ' 6 files changed, 29 insertions(+), 16 deletions(-)',
      ].join('\n'),
      stderr: '',
      exitCode: 0,
      maxTokens: 120,
    });

    expect(result.summary).toContain('git diff --stat');
    expect(result.summary).toContain('src/auth/login.js | 12');
    expect(result.summary).toContain('tests/auth/login.test.js | 11');
    expect(result.summary).toContain('6 files changed, 29 insertions(+), 16 deletions(-)');
    expect(result.summary).toContain('Changed paths:');
    expect(result.summary).toContain('docs/MEMORY.md');
    expect(result.summary).toContain('+2 more');
    expect(result.summary).not.toContain('src/core/router.js | 7');
    expect(result.summary).not.toContain('docs/WORKLOG.md | 3');
  });
});

describe('output compression — unwritable tee storage (TASK-003)', () => {
  // case 2 — EACCES-equivalent edge: a non-directory entry sits where the tee
  // dir should be, so mkdir fails (deterministic on every platform/user).
  it('returns zeroed raw-output metadata instead of rejecting when the tee dir is unwritable', async () => {
    const projectRoot = path.join(tmpDir, 'blocked-tee');
    const teeCacheDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'tee');
    await fs.mkdir(path.dirname(teeCacheDir), { recursive: true });
    await fs.writeFile(teeCacheDir, 'not a directory', 'utf8');

    const result = await captureCompressedToolOutput(projectRoot, {
      command: 'npm run build',
      stdout: [
        'error in src/app.js',
        'FAIL build failed',
        '  at src/app.js:3:1',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
    });

    expect(result.rawSaved).toBe(false);
    expect(result.rawPath).toBe('');
    expect(result.rawBytes).toBe(0);
    expect(result.recoveryReason).toBe('failure');
    expect(result.summary).toContain('FAIL build failed');
  });

  // case 3 — ENOSPC edge: the tee writeFile itself rejects.
  it('returns zeroed raw-output metadata instead of rejecting when the tee write hits ENOSPC', async () => {
    const projectRoot = path.join(tmpDir, 'enospc-tee');
    const enospc = Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    const spy = vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(enospc);

    let result;
    try {
      result = await captureCompressedToolOutput(projectRoot, {
        command: 'npm run build',
        stdout: [
          'error in src/app.js',
          'FAIL build failed',
          '  at src/app.js:3:1',
        ].join('\n'),
        stderr: '',
        exitCode: 1,
        promptCache: false,
      });
    } finally {
      spy.mockRestore();
    }

    expect(result.rawSaved).toBe(false);
    expect(result.rawPath).toBe('');
    expect(result.rawBytes).toBe(0);

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    expect(outputHistory.entries).toHaveLength(1);
    expect(outputHistory.entries[0]?.rawSaved).toBe(false);
    expect(outputHistory.entries[0]?.recoveryReason).toBe('failure');
  });

  // case 4 — regression: the full captureCompressedToolOutput chain resolves
  // with its compression result and records history even when raw persist fails.
  it('resolves with the compression result and records history when the tee dir is unwritable', async () => {
    const projectRoot = path.join(tmpDir, 'blocked-tee-chain');
    const teeCacheDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'tee');
    await fs.mkdir(path.dirname(teeCacheDir), { recursive: true });
    await fs.writeFile(teeCacheDir, 'not a directory', 'utf8');

    const result = await captureCompressedToolOutput(projectRoot, {
      command: 'npx vitest run tests/auth/login.test.js',
      stdout: [
        ' RUN  v2.1.9 /repo',
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
        '      Tests  1 failed | 42 passed (43)',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
      maxTokens: 120,
    });

    expect(result.summary).toContain('AssertionError: expected 401 to be 403');
    expect(result.rawSaved).toBe(false);

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    expect(outputHistory.entries).toHaveLength(1);
    expect(outputHistory.entries[0]?.rawSaved).toBe(false);
    expect(outputHistory.entries[0]?.rawPath).toBe('');
    expect(outputHistory.entries[0]?.rawBytes).toBe(0);
  });

  // fix-round-1 regression (reviewer verdict): when the tee persist fails,
  // rawPath='' must NOT leave a dangling `- Tee log: ` line in the summary.
  it('does not append a dangling Full-output hint when the tee persist fails', async () => {
    const projectRoot = path.join(tmpDir, 'blocked-tee-hint');
    const teeCacheDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'tee');
    await fs.mkdir(path.dirname(teeCacheDir), { recursive: true });
    await fs.writeFile(teeCacheDir, 'not a directory', 'utf8');

    const result = await captureCompressedToolOutput(projectRoot, {
      command: 'npx vitest run tests/auth/login.test.js',
      stdout: [
        ' RUN  v2.1.9 /repo',
        'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
        'Error: invalid token',
        `    at ${path.join(projectRoot, 'src', 'auth', 'login.js')}:41:13`,
        ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
        'AssertionError: expected 401 to be 403',
        '      Tests  1 failed | 42 passed (43)',
      ].join('\n'),
      stderr: '',
      exitCode: 1,
      promptCache: false,
      maxTokens: 120,
    });

    expect(result.rawSaved).toBe(false);
    expect(result.rawPath).toBe('');
    expect(result.summary).not.toMatch(/(?:Full output|Tee log):/i);
    expect(result.summary).toContain('AssertionError: expected 401 to be 403');
  });

});

describe('output compression — budget options (TASK-001)', () => {
  // case 5 — regression: default budget is 600/40, not 180/10
  it('keeps a ~300-token output intact under the new 600-token default', () => {
    const stdout = Array.from({ length: 30 }, (_, i) => `error in src/mod-${i}.js ${'y'.repeat(20)}`).join('\n');
    const result = compressToolOutput({ command: 'run', stdout });

    // 30 anchor lines ≈ 300 tokens — under the 600/40 default, the summary
    // keeps every line instead of truncating at the old 180/10 budget.
    expect(result.keptLineCount).toBe(31); // header + 30 lines
    expect(result.tokensAfter).toBeLessThanOrEqual(600);
  });

  it('honors an explicit maxLines option in compressToolOutput', () => {
    const stdout = Array.from({ length: 30 }, (_, i) => `error in src/mod-${i}.js ${'y'.repeat(10)}`).join('\n');
    const result = compressToolOutput({ command: 'run', stdout, maxTokens: 600, maxLines: 5 });

    expect(result.keptLineCount).toBeLessThanOrEqual(5);
  });

  it('honors an explicit maxTokens option in compressToolOutput', () => {
    const stdout = Array.from({ length: 30 }, (_, i) => `error in src/mod-${i}.js ${'y'.repeat(20)}`).join('\n');
    const tight = compressToolOutput({ command: 'run', stdout, maxTokens: 60 });
    const loose = compressToolOutput({ command: 'run', stdout, maxTokens: 600 });

    expect(tight.keptLineCount).toBeLessThan(loose.keptLineCount);
  });
});

describe('output compression — runtime mirror unwritable tee (TASK-004)', () => {
  // The shipped mirror (template_project/.claude/ukit/runtime/output-compression.mjs)
  // exports no library API — persistRawOutput is private to its CLI main(). The
  // execution path can therefore only be exercised by running the script the way
  // the PostToolUse hook does: `node output-compression.mjs` with hook JSON on
  // stdin and CLAUDE_PROJECT_DIR pointing at the project root.
  const PROJECT_ROOT = path.resolve(process.cwd());
  const MIRROR_SCRIPT = path.join(
    PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'output-compression.mjs');
  // Outputs must clear the 600-token skip-small fast path; ~800 tokens of filler
  // keeps every payload over budget so persistRawOutput is always reached.
  const OVER_BUDGET_PAD = '\n' + Array.from({ length: 200 }, () => 'total 9999').join('\n');

  function buildPayload(overrides = {}) {
    return JSON.stringify({
      tool_input: { command: 'npx vitest run tests/auth/login.test.js' },
      tool_output: {
        stdout: [
          ' RUN  v2.1.9 /repo',
          'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
          'Error: invalid token',
          ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
          'AssertionError: expected 401 to be 403',
          '      Tests  1 failed | 42 passed (43)',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 1,
        ...overrides,
      },
    });
  }

  function runMirror(cwd, input = buildPayload()) {
    return execFileSync(process.execPath, [MIRROR_SCRIPT], {
      cwd,
      env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }

  async function writeMirrorConfig(projectRoot) {
    await fs.mkdir(path.join(projectRoot, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(projectRoot, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ tokenPipeline: { outputCompression: true, promptCache: false } }, null, 2) + '\n',
      'utf8',
    );
  }

  async function readHistoryEntries(projectRoot) {
    return JSON.parse(
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    ).entries;
  }

  // case 1 — happy: a writable tee dir persists the raw log and the compressed
  // summary reaches stdout with the recovery hint.
  it('persists raw failure output to the tee dir and prints the compact summary', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-happy');
    await writeMirrorConfig(projectRoot);

    const output = runMirror(projectRoot);

    expect(output).toContain('AssertionError: expected 401 to be 403');
    expect(output).toContain('Tee log: .ukit/storage/cache/tee/');

    const entries = await readHistoryEntries(projectRoot);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.rawSaved).toBe(true);
    expect(entries[0]?.rawBytes).toBeGreaterThan(0);
    expect(entries[0]?.rawPath).toMatch(/^\.ukit\/storage\/cache\/tee\/.+\.log$/);
    expect(entries[0]?.recoveryReason).toBe('failure');
  });

  // case 2 — regression (mkdir fails): a non-directory entry sits where the tee
  // dir should be. Pre-fix persistRawOutput rethrows, main().catch exits 1 and
  // the compressed output is LOST — execFileSync throws on the non-zero exit.
  it('exits 0 with the compressed summary when the tee dir is blocked by a file', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-blocked-tee');
    await writeMirrorConfig(projectRoot);
    await fs.writeFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'tee'), 'not a directory', 'utf8');

    const output = runMirror(projectRoot);

    expect(output).toContain('AssertionError: expected 401 to be 403');
    expect(output).not.toMatch(/(?:Full output|Tee log):/i);

    const entries = await readHistoryEntries(projectRoot);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.rawSaved).toBe(false);
    expect(entries[0]?.rawPath).toBe('');
    expect(entries[0]?.rawBytes).toBe(0);
    expect(entries[0]?.recoveryReason).toBe('failure');
  });

  // case 3 — edge (writeFile fails): tee dir exists but is chmod-0, so mkdir
  // succeeds and the raw writeFile itself hits EACCES.
  it('exits 0 with the compressed summary when the tee dir is not writable', async (t) => {
    if (process.platform === 'win32') {
      return t.skip('chmod-based EACCES fixture is POSIX-only');
    }
    if (process.geteuid && process.geteuid() === 0) {
      return t.skip('running as root — chmod 0 does not produce EACCES');
    }
    const projectRoot = path.join(tmpDir, 'mirror-chmod-tee');
    await writeMirrorConfig(projectRoot);
    const teeDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'tee');
    await fs.mkdir(teeDir, { recursive: true });
    await fs.chmod(teeDir, 0o000);

    let output;
    try {
      output = runMirror(projectRoot);
    } finally {
      await fs.chmod(teeDir, 0o700).catch(() => {});
    }

    expect(output).toContain('AssertionError: expected 401 to be 403');
    expect(output).not.toMatch(/(?:Full output|Tee log):/i);

    const entries = await readHistoryEntries(projectRoot);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.rawSaved).toBe(false);
    expect(entries[0]?.rawPath).toBe('');
    expect(entries[0]?.rawBytes).toBe(0);
  });

  // case 4 — C90-05 regression: the recovery filename must bind to the raw
  // bytes it stores. Identical command/profile/exitCode AND identical summary
  // (the differing DEBUG lines are dropped by compression, exactly like the
  // src dedupe case above) used to collide on `<slug>-<fingerprint>.log`, so
  // the second writeFile overwrote the first and both history hints served
  // the newest bytes.
  it('keeps distinct recovery files when identical commands produce different output', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-distinct');
    await writeMirrorConfig(projectRoot);

    // Only noise lines differ — the compressed summary is byte-identical for
    // both runs, so pre-fix the fingerprint inputs (command+summary+profile+
    // exitCode) collide and the second run overwrites the first's .log.
    const important = [
      'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
      'Error: invalid token',
      ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
      'AssertionError: expected 401 to be 403',
      '      Tests  1 failed | 42 passed (43)',
    ].join('\n');
    const pad = `\n${Array.from({ length: 200 }, () => 'total 9999').join('\n')}`;
    const stdoutA = `${important}\nDEBUG marker-alpha payload bytes=18230${pad}`;
    const stdoutB = `${important}\nDEBUG marker-beta payload bytes=18231${pad}`;

    const outA = runMirror(projectRoot, buildPayload({ stdout: stdoutA }));
    // The identical summary means run B would dedupe onto run A's history
    // entry and never reach persistRawOutput — the real-world collision is a
    // concurrent/reset history (two parallel hooks both miss the lookup),
    // modeled deterministically by dropping the history file.
    await fs.rm(path.join(projectRoot, '.ukit', 'storage', 'cache', 'output-history.json'), { force: true });
    const outB = runMirror(projectRoot, buildPayload({ stdout: stdoutB }));

    const teeDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'tee');
    const logFiles = (await fs.readdir(teeDir)).filter((name) => name.endsWith('.log'));
    expect(logFiles).toHaveLength(2);

    const hintRe = /Tee log: (\S+\.log)/;
    const pathA = path.join(projectRoot, outA.match(hintRe)?.[1] ?? 'missing-a');
    const pathB = path.join(projectRoot, outB.match(hintRe)?.[1] ?? 'missing-b');
    expect(pathA).not.toBe(pathB);
    // Each hinted file must serve the bytes produced by ITS run, not the
    // last writer's bytes under a colliding name.
    expect(await fs.readFile(pathA, 'utf8')).toContain('marker-alpha');
    expect(await fs.readFile(pathB, 'utf8')).toContain('marker-beta');
  });

  // 3.5.10 context-budget fix: on Claude Code the summary must REPLACE the tool
  // output (hookSpecificOutput.updatedToolOutput), not just add context.
  function claudePayload(stdout, { exitCode, ...extra } = {}) {
    return JSON.stringify({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'npx vitest run tests/auth/login.test.js' },
      tool_response: { stdout, stderr: 'warn: noisy', interrupted: false, isImage: false, ...extra },
      ...(exitCode !== undefined ? { exit_code: exitCode } : {}),
    });
  }
  const FAILING_STDOUT = [
    ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
    'AssertionError: expected 401 to be 403',
    '      Tests  1 failed | 42 passed (43)',
  ].join('\n') + OVER_BUDGET_PAD;

  it('Claude Code payload (tool_response) → JSON updatedToolOutput with the tee recovery line', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-claude-json');
    await writeMirrorConfig(projectRoot);

    const output = runMirror(projectRoot, claudePayload(FAILING_STDOUT, { exitCode: 1, noOutputExpected: false }));
    const parsed = JSON.parse(output);
    const updated = parsed.hookSpecificOutput.updatedToolOutput;
    expect(parsed.hookSpecificOutput.hookEventName).toBe('PostToolUse');
    expect(updated.stdout).toContain('AssertionError: expected 401 to be 403');
    expect(updated.stdout).toMatch(/- Tee log: \.ukit\/storage\/cache\/tee\/.+\.log/);
    expect(updated.stdout).not.toContain('total 9999\ntotal 9999');
    expect(updated.stderr).toBe('');
    expect(updated.interrupted).toBe(false);
    expect(updated.isImage).toBe(false);
    // Unknown keys from the real tool_response are preserved.
    expect(updated.noOutputExpected).toBe(false);
    const teePath = updated.stdout.match(/Tee log: (\S+\.log)/)[1];
    expect(await fs.readFile(path.join(projectRoot, teePath), 'utf8')).toContain('total 9999');
  });

  it('omp payload → plain-text summary (bridge replaces Bash content itself)', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-omp-plain');
    await writeMirrorConfig(projectRoot);

    const input = JSON.parse(buildPayload());
    input.ukit_harness = 'omp';
    const output = runMirror(projectRoot, JSON.stringify(input));
    expect(() => JSON.parse(output)).toThrow();
    expect(output).toContain('AssertionError: expected 401 to be 403');
    expect(output).toContain('Tee log: .ukit/storage/cache/tee/');
  });

  it('small output → no hook output at all', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-small');
    await writeMirrorConfig(projectRoot);
    const output = runMirror(projectRoot, claudePayload('ok\n', { exitCode: 0 }));
    expect(output).toBe('');
  });

  it('failing command with an unwritable tee dir falls back to plain add-context (never replaces)', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-claude-no-tee');
    await writeMirrorConfig(projectRoot);
    await fs.writeFile(path.join(projectRoot, '.ukit', 'storage', 'cache', 'tee'), 'not a directory', 'utf8');

    const output = runMirror(projectRoot, claudePayload(FAILING_STDOUT, { exitCode: 1 }));
    expect(output).not.toContain('updatedToolOutput');
    expect(output).toContain('AssertionError: expected 401 to be 403');
  });

  it('history-match path also emits updatedToolOutput on Claude Code', async () => {
    const projectRoot = path.join(tmpDir, 'mirror-claude-history');
    await writeMirrorConfig(projectRoot);
    runMirror(projectRoot, claudePayload(FAILING_STDOUT, { exitCode: 1 }));
    const second = JSON.parse(runMirror(projectRoot, claudePayload(FAILING_STDOUT, { exitCode: 1 })));
    expect(second.hookSpecificOutput.updatedToolOutput.stdout).toMatch(/Tee log: /);
  });
});

// @test-size large
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const PROJECT_ROOT = path.resolve(process.cwd());
const OUTPUT_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'compress-output.sh');
let tmpDir;
// 3.5.10: on Claude Code (default harness) a recoverable summary is emitted as
// hookSpecificOutput.updatedToolOutput JSON; these tests assert the summary text,
// so unwrap it. Plain-text output (no tee, omp) passes through untouched.
function runHook(opts) {
  const raw = runHookRaw(opts);
  if (!raw.startsWith('{')) return raw;
  try {
    const stdout = JSON.parse(raw)?.hookSpecificOutput?.updatedToolOutput?.stdout;
    return typeof stdout === 'string' ? stdout : raw;
  } catch {
    return raw;
  }
}
// The hook stages stdin under a 2 s production bound (UKIT_HOOK_STAGE_MS, left at its default here). Feeding the
// payload through a pipe made the test depend on the parent node process being scheduled in time under load (the
// hook then printed its documented "stalled during stdin staging" degrade message, or nothing). A regular-file stdin is
// complete before the hook starts, so staging never waits on the producer and the outcome is deterministic.
function runHookRaw({ cwd, input }) {
  const inFile = path.join(cwd, '.hook-input.json');
  fsSync.writeFileSync(inFile, input);
  const fd = fsSync.openSync(inFile, 'r');
  try {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: cwd };
    delete env.UKIT_HOOK_STAGE_MS;
    return execFileSync(OUTPUT_HOOK, [], { cwd, env, encoding: 'utf8', stdio: [fd, 'pipe', 'pipe'] });
  } finally { fsSync.closeSync(fd); }
}
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-output-hook-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'config.json'),
    JSON.stringify({
      compact: { enabled: true },
      tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true, outputMaxTokens: 180, outputMaxLines: 10 },
      memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
    }, null, 2) + '\n',
    'utf8',
  );
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});
describe('compress-output hook', () => {
  // TASK-001: outputs must exceed the 600-token skip-small fast path to exercise
  // compression; ~700 tokens of filler keeps every legacy payload over budget.
  const OVER_BUDGET_PAD = '\n' + Array.from({ length: 200 }, () => 'total 9999').join('\n');
it('stores compressed bash output into shared runtime caches and reuses prompt cache on repeats', async () => {
    const payload = JSON.stringify({
      tool_input: { command: 'npx vitest run' },
      tool_output: {
        stdout: [
          ' RUN  v2.1.9 /repo',
          ' ✓ tests/a.test.js (3 tests) 10ms',
          'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
          'Error: invalid token',
          ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
          'AssertionError: expected 401 to be 403',
          '      Tests  1 failed | 42 passed (43)',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 1,
      },
    });

    const first = runHook({ cwd: tmpDir, input: payload });
    const firstHistory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    const firstTimestamp = firstHistory.entries[0]?.timestamp;

    await new Promise((resolve) => setTimeout(resolve, 20));

    const second = runHook({ cwd: tmpDir, input: payload });

    expect(first).toContain('Recent command');
    expect(first).toContain('invalid token');
    expect(second).toBe(first);

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    expect(outputHistory.entries.length).toBe(1);
    expect(outputHistory.entries[0]?.command).toBe('npx vitest run');
    expect(outputHistory.entries[0]?.savedTokens).toBeGreaterThan(0);
    expect(outputHistory.entries[0]?.timestamp).toBeGreaterThan(firstTimestamp);
    expect(outputHistory.entries[0]?.rawSaved).toBe(true);
    expect(outputHistory.entries[0]?.rawPath).toMatch(/^\.ukit\/storage\/cache\/tee\/.+\.log$/);

    const promptCache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'), 'utf8'),
    );
    expect(promptCache.entries[0]?.kind).toBe('tool-output');
    expect(promptCache.entries[0]?.hitCount).toBe(1);
    expect(promptCache.entries[0]?.metadata?.rawPath).toMatch(/^\.ukit\/storage\/cache\/tee\/.+\.log$/);
  });
it('applies package-manager-aware compression and preserves install anchors in the runtime hook', async () => {
    const payload = JSON.stringify({
      tool_input: { command: 'pnpm install' },
      tool_output: {
        stdout: [
          'Progress: resolved 1, reused 0, downloaded 0, added 0',
          'Progress: resolved 214, reused 0, downloaded 126, added 0',
          ' WARN  deprecated inflight@1.0.6: This module is not supported, and leaks memory.',
          ' WARN  Issues with peer dependencies found',
          '└─┬ eslint-config-next 14.2.0',
          '  └── ✕ unmet peer eslint@^8.57.0: found 9.1.0',
          'Packages: +342',
          'Done in 18.4s',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 0,
      },
    });

    const output = runHook({ cwd: tmpDir, input: payload });

    expect(output).toContain('pnpm install');
    expect(output).toContain('deprecated inflight@1.0.6');
    expect(output).toContain('unmet peer eslint@^8.57.0');
    expect(output).toContain('Packages: +342');
    expect(output).toContain('Done in 18.4s');
    expect(output).not.toContain('resolved 214, reused 0, downloaded 126');
  });
it('stores raw failure output in tee storage and surfaces a recovery hint in the compact summary', async () => {
    const payload = JSON.stringify({
      tool_input: { command: 'npx vitest run tests/auth/login.test.js' },
      tool_output: {
        stdout: [
          ' RUN  v2.1.9 /repo',
          'stderr | tests/auth/login.test.js > login flow > should reject invalid token',
          'Error: invalid token',
          `    at ${path.join(tmpDir, 'src', 'auth', 'login.js')}:41:13`,
          ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
          'AssertionError: expected 401 to be 403',
          '      Tests  1 failed | 42 passed (43)',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 1,
      },
    });

    const output = runHook({ cwd: tmpDir, input: payload });
    expect(output).toContain('Tee log: .ukit/storage/cache/tee/');

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    expect(outputHistory.entries[0]?.rawSaved).toBe(true);
    expect(outputHistory.entries[0]?.recoveryReason).toBe('failure');
    expect(outputHistory.entries[0]?.rawPath).toMatch(/^\.ukit\/storage\/cache\/tee\/.+\.log$/);

    const rawFailureOutput = await fs.readFile(
      path.join(tmpDir, outputHistory.entries[0].rawPath),
      'utf8',
    );
    expect(rawFailureOutput).toContain('Error: invalid token');
    expect(rawFailureOutput).toContain('AssertionError: expected 401 to be 403');
  });
  // TASK-004: when the tee dir is unwritable the shipped mirror used to rethrow
  // from persistRawOutput → hook exits 1 → execFileSync throws and the model
  // loses the compressed output entirely. The hook must still resolve with the
  // summary; only the raw-file metadata degrades.
  it('still returns the compressed summary when the tee dir is unwritable', async () => {
    const payload = JSON.stringify({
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
      },
    });

    // A non-directory entry where the tee dir belongs → mkdir fails (EEXIST-class).
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'tee'), 'not a directory', 'utf8');

    const output = runHook({ cwd: tmpDir, input: payload });

    expect(output).toContain('AssertionError: expected 401 to be 403');
    expect(output).not.toMatch(/(?:Full output|Tee log):/i);

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    expect(outputHistory.entries).toHaveLength(1);
    expect(outputHistory.entries[0]?.rawSaved).toBe(false);
    expect(outputHistory.entries[0]?.rawPath).toBe('');
    expect(outputHistory.entries[0]?.rawBytes).toBe(0);
    expect(outputHistory.entries[0]?.recoveryReason).toBe('failure');
  });
it('shortens project-root absolute paths and dedupes repeated compressed history entries when prompt cache is off', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: false },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
      'utf8',
    );

    const absoluteSource = path.join(tmpDir, 'src', 'auth', 'login.js');
    const payloadA = JSON.stringify({
      tool_input: { command: `node ${path.join(tmpDir, '.claude', 'ukit', 'index', 'triage.mjs')} "invalid token"` },
      tool_output: {
        stdout: [
          'DEBUG retry attempt=1',
          'Error: invalid token',
          `    at ${absoluteSource}:41:13`,
          ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
          'AssertionError: expected 401 to be 403',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 1,
      },
    });
    const payloadB = JSON.stringify({
      tool_input: { command: `node ${path.join(tmpDir, '.claude', 'ukit', 'index', 'triage.mjs')} "invalid token"` },
      tool_output: {
        stdout: [
          'DEBUG retry attempt=2',
          'DEBUG payload bytes=18231',
          'Error: invalid token',
          `    at ${absoluteSource}:41:13`,
          ' FAIL  tests/auth/login.test.js > login flow > should reject invalid token',
          'AssertionError: expected 401 to be 403',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 1,
      },
    });

    const first = runHook({ cwd: tmpDir, input: payloadA });
    const second = runHook({ cwd: tmpDir, input: payloadB });

    expect(first).toContain('node .claude/ukit/index/triage.mjs "invalid token"');
    expect(first).toContain('src/auth/login.js:41:13');
    expect(first).not.toContain(tmpDir);
    // Each run cites the log of its own output; everything else of the two messages is the same.
    const teeLog = /\.ukit\/storage\/cache\/tee\/[^\s"\\)]+/g;
    expect(second.replace(teeLog, 'LOG')).toBe(first.replace(teeLog, 'LOG'));
    const logOf = (message) => fs.readFile(path.join(tmpDir, message.match(teeLog)[0]), 'utf8');
    expect(await logOf(first)).toContain('DEBUG retry attempt=1');
    expect(await logOf(second)).toContain('DEBUG retry attempt=2');

    const outputHistory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
    );
    expect(outputHistory.entries).toHaveLength(1);
    expect(outputHistory.entries[0]?.summary).toBe(second);
  });
it('applies search-aware compression for ripgrep-style output without dropping key anchors', async () => {
    const payload = JSON.stringify({
      tool_input: { command: 'rg "invalid token" src tests' },
      tool_output: {
        stdout: [
          'src/auth/login.js:41:throw new Error("invalid token");',
          'src/auth/login.js:57:return formatError("invalid token");',
          'src/auth/tokenStore.js:12:const INVALID_TOKEN = "invalid token";',
          'src/auth/tokenStore.js:28:logger.warn("invalid token");',
          'tests/auth/login.test.js:33:expect(error.message).toContain("invalid token");',
          'tests/auth/tokenStore.test.js:12:expect(validate("bad")).toBe(false);',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 0,
      },
    });

    const output = runHook({ cwd: tmpDir, input: payload });

    expect(output).toContain('rg "invalid token" src tests');
    expect(output).toContain('src/auth/login.js:41:throw new Error("invalid token");');
    expect(output).toContain('src/auth/tokenStore.js:12:const INVALID_TOKEN = "invalid token";');
    expect(output).toContain('Match anchors:');
    expect(output).toContain('tests/auth/login.test.js:33');
    expect(output).toContain('+1 more');
    expect(output).not.toContain('src/auth/login.js:57:return formatError("invalid token");');
  });
it('applies file-list-aware compression for long find output without dropping representative path anchors', async () => {
    const payload = JSON.stringify({
      tool_input: { command: 'find src tests docs -type f' },
      tool_output: {
        stdout: [
          'src/auth/login.js',
          'src/auth/tokenStore.js',
          'src/core/fileOps.js',
          'src/core/router.js',
          'tests/auth/login.test.js',
          'tests/auth/tokenStore.test.js',
          'docs/MEMORY.md',
          'docs/WORKLOG.md',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 0,
      },
    });

    const output = runHook({ cwd: tmpDir, input: payload });

    expect(output).toContain('find src tests docs -type f');
    expect(output).toContain('src/auth/login.js');
    expect(output).toContain('tests/auth/login.test.js');
    expect(output).toContain('docs/MEMORY.md');
    expect(output).toContain('Path anchors:');
    expect(output).toContain('src/core/fileOps.js');
    expect(output).toContain('+2 more');
    expect(output).not.toContain('src/core/router.js');
  });
it('applies recursive directory-list compression for ls -R output without dropping representative path anchors', async () => {
    const payload = JSON.stringify({
      tool_input: { command: 'ls -R src tests docs' },
      tool_output: {
        stdout: [
          'src:',
          'auth',
          'core',
          '',
          'src/auth:',
          'login.js',
          'tokenStore.js',
          '',
          'src/core:',
          'fileOps.js',
          'router.js',
          '',
          'tests:',
          'auth',
          '',
          'tests/auth:',
          'login.test.js',
          'tokenStore.test.js',
          '',
          'docs:',
          'MEMORY.md',
          'WORKLOG.md',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 0,
      },
    });

    const output = runHook({ cwd: tmpDir, input: payload });

    expect(output).toContain('ls -R src tests docs');
    expect(output).toContain('src/auth/login.js');
    expect(output).toContain('src/core/fileOps.js');
    expect(output).toContain('tests/auth/login.test.js');
    expect(output).toContain('docs/MEMORY.md');
    expect(output).toContain('Path anchors:');
    expect(output).toContain('+2 more');
    expect(output).not.toContain('src/auth:');
    expect(output).not.toContain('src/core/router.js');
    expect(output).not.toContain('docs/WORKLOG.md');
  });
it('applies git-aware compression for long status output without dropping key changed-file anchors', async () => {
    const payload = JSON.stringify({
      tool_input: { command: 'git status --short' },
      tool_output: {
        stdout: [
          'M  src/auth/login.js',
          'M  src/auth/tokenStore.js',
          'M  src/core/router.js',
          'A  tests/auth/login.test.js',
          'A  docs/MEMORY.md',
          '?? scratch/debug.txt',
        ].join('\n') + OVER_BUDGET_PAD,
        stderr: '',
        exitCode: 0,
      },
    });

    const output = runHook({ cwd: tmpDir, input: payload });

    expect(output).toContain('git status --short');
    expect(output).toContain('M  src/auth/login.js');
    expect(output).toContain('A  tests/auth/login.test.js');
    expect(output).toContain('A  docs/MEMORY.md');
    expect(output).toContain('Changed paths:');
    expect(output).toContain('M src/auth/tokenStore.js');
    expect(output).toContain('+2 more');
    expect(output).not.toContain('M  src/core/router.js');
  });
});

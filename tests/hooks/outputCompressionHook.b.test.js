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
describe('compress-output hook — output budget (TASK-001)', () => {
function payloadForStdout(stdout, { command = 'run-tests', exitCode = 0 } = {}) {
    return JSON.stringify({
      tool_input: { command },
      tool_output: { stdout, stderr: '', exitCode },
    });
  }
async function cacheEntries(name) {
    try {
      return await fs.readdir(path.join(tmpDir, '.ukit', 'storage', 'cache', name));
    } catch {
      return [];
    }
  }
async function readHistory() {
    try {
      return JSON.parse(
        await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'), 'utf8'),
      );
    } catch {
      return null;
    }
  }
async function writeConfig(tokenPipeline) {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true, ...tokenPipeline },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
      'utf8',
    );
  }
  // 3.5.11: content-read / bounded / chained commands are never replaced by a summary.
  it.each(['sed -n 25,120p src/a.mjs'])('passes a large %s output through raw', async (command) => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => `line ${i} const value${i} = compute(${i});`).join('\n');
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command }) });
    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
  });
  // 3.5.11: content-read / bounded / chained commands are never replaced by a summary.
  it.each(['cat src/a.mjs'])('passes a large %s output through raw', async (command) => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => `line ${i} const value${i} = compute(${i});`).join('\n');
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command }) });
    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
  });
  // 3.5.11: content-read / bounded / chained commands are never replaced by a summary.
  it.each(['cd /repo; head -60 docs/STATUS.md'])('passes a large %s output through raw', async (command) => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => `line ${i} const value${i} = compute(${i});`).join('\n');
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command }) });
    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
  });
  // 3.5.11: content-read / bounded / chained commands are never replaced by a summary.
  it.each(['git show HEAD'])('passes a large %s output through raw', async (command) => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => `line ${i} const value${i} = compute(${i});`).join('\n');
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command }) });
    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
  });
  // 3.5.11: content-read / bounded / chained commands are never replaced by a summary.
  it.each(['git diff src/a.mjs'])('passes a large %s output through raw', async (command) => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => `line ${i} const value${i} = compute(${i});`).join('\n');
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command }) });
    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
  });
  // 3.5.11: content-read / bounded / chained commands are never replaced by a summary.
  it.each(['grep -n foo src/a.mjs | head -40'])('passes a large %s output through raw', async (command) => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => `line ${i} const value${i} = compute(${i});`).join('\n');
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command }) });
    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
  });
  // 3.5.11: content-read / bounded / chained commands are never replaced by a summary.
  it.each(['node -p 1; git log --oneline -5; git status --short'])('passes a large %s output through raw', async (command) => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => `line ${i} const value${i} = compute(${i});`).join('\n');
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command }) });
    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
  });
it('still compresses listing-only git diff --stat and plain test runs', async () => {
    await writeConfig({});
    const stdout = Array.from({ length: 200 }, (_, i) => ` src/file${i}.js | 4 ++--`).join('\n');
    expect(runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command: 'git diff --stat' }) })).not.toBe('');
    expect(runHook({ cwd: tmpDir, input: payloadForStdout(stdout, { command: 'npx vitest run' }) })).not.toBe('');
  });
  // case 1 — happy: ~400-token output passes through uncompressed
  it('passes through a ~400-token Bash output uncompressed (no tee, no history)', async () => {
    // rawText = 'run-tests\n' + stdout → 10 + stdout.length chars; ~400 tokens ≈ 1600 chars.
    await writeConfig({});
    const stdout = 'x'.repeat(1590);
    const out = runHook({ cwd: tmpDir, input: payloadForStdout(stdout) });

    expect(out).toBe('');
    expect(await readHistory()).toBeNull();
    expect(await cacheEntries('tee')).toEqual([]);
  });
});

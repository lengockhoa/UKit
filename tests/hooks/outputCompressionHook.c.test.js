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
  // case 2 — boundary: exactly outputMaxTokens passes through, +1 token compresses
  it('passes through at exactly outputMaxTokens and compresses one token over', async () => {
    // 600 tokens → 2400 chars → stdout 2390 chars; 601 tokens → 2404 chars → stdout 2394.
    await writeConfig({});
    const atBudget = runHook({ cwd: tmpDir, input: payloadForStdout('x'.repeat(2390)) });
    expect(atBudget).toBe('');
    expect(await readHistory()).toBeNull();

    const overBudget = runHook({ cwd: tmpDir, input: payloadForStdout('x'.repeat(2394)) });
    expect(overBudget).not.toBe('');
    const history = await readHistory();
    expect(history?.entries?.length).toBe(1);
    expect(await cacheEntries('tee')).not.toEqual([]);
  });
  // case 3 — invalid input: malformed outputMaxTokens falls back to 600, never throws
  it('falls back to the 600-token default when outputMaxTokens is malformed', async () => {
    for (const bad of ['abc', -5]) {
      await writeConfig({ outputMaxTokens: bad });
      const out = runHook({ cwd: tmpDir, input: payloadForStdout('x'.repeat(1590)) });
      expect(out).toBe('');
      expect(await readHistory()).toBeNull();
    }
  });
  // case 4 — config honored: a custom 50-token budget compresses a ~100-token output
  it('compresses a ~100-token output when outputMaxTokens is set to 50', async () => {
    await writeConfig({ outputMaxTokens: 50 });
    const out = runHook({ cwd: tmpDir, input: payloadForStdout('x'.repeat(390)) });

    expect(out).toContain('Recent command');
    const history = await readHistory();
    expect(history?.entries?.length).toBe(1);
  });
});
// Field telemetry #11 (2026-11-20): a numerically ranked cluster list came back reordered with its
// middle lines dropped. A count-ranked table is content whose order matters.
describe('compress-output hook: ranked tables pass through (field-telemetry #11)', () => {
it('a ranked table (count-sorted, 80 lines) is returned untouched', () => {
    const stdout = Array.from({ length: 80 }, (_, i) => `${1000 - i * 7} cluster-${i} continuation cannot progress since block ${i}`).join('\n');
    const out = runHookRaw({ cwd: tmpDir, input: JSON.stringify({ tool_input: { command: 'node /tmp/streak.mjs' }, tool_output: { stdout, stderr: '', exitCode: 0 } }) });
    expect(out).toBe('');
  });
  // R6-10 (live): field-telemetry prints rank-prefixed sections (`  1.     38  class`) with a header
  // line, then a second numbered section; the report came back reordered (header after its rows).
  it('a multi-section rank-prefixed report (`N.` prefix, numbering restarts per section) is returned untouched', () => {
    const sec = (n, w) => Array.from({ length: n }, (_, i) => `${String(i + 1).padStart(2)}.  ${String(400 - i * 3).padStart(5)}  PostToolUse | hook_system_message | ${w} class number ${i} ${'detail '.repeat(10)}`).join('\n');
    const stdout = `field-telemetry: 3 transcript(s), 460 hook message(s)\n\n## Top classes (hookEvent | kind | class)\n${sec(30, 'top')}\n\n## Per day\n${sec(15, 'day')}\n`;
    const out = runHookRaw({ cwd: tmpDir, input: JSON.stringify({ tool_input: { command: 'node scripts/audit/field-telemetry.mjs --since 2026-11-21' }, tool_output: { stdout, stderr: '', exitCode: 0 } }) });
    expect(out).toBe('');
  });
it('a numbered section that is not monotonic still compresses', () => {
    const stdout = Array.from({ length: 200 }, (_, i) => `${(i * 37) % 101}. item ${i} ${'pad '.repeat(4)}`).join('\n');
    const out = runHookRaw({ cwd: tmpDir, input: JSON.stringify({ tool_input: { command: 'node report.mjs' }, tool_output: { stdout, stderr: '', exitCode: 0 } }) });
    expect(out).not.toBe('');
  });
it('an unsorted long numeric listing is still compressed', () => {
    const stdout = Array.from({ length: 200 }, (_, i) => `${(i * 37) % 101} item ${i} ${'pad '.repeat(4)}`).join('\n');
    const out = runHookRaw({ cwd: tmpDir, input: JSON.stringify({ tool_input: { command: 'node report.mjs' }, tool_output: { stdout, stderr: '', exitCode: 0 } }) });
    expect(out).not.toBe('');
  });
});

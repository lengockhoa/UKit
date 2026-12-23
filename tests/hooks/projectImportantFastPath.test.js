// @test-serial: it asserts a wall-clock limit of a few hundred ms
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'project-important.sh');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const RUNTIME_FILES = ['project-important.mjs', 'sensitive-value-scanner.mjs'];
const PROJECT_FILE = 'PROJECT_IMPORTANT.md';
const CACHE_RELATIVE = path.join('.ukit', 'storage', 'cache', 'project-important.cache');

let tmpRoot;

function seedFixture(body = 'Owner rule: keep the first run deterministic.\n') {
  fs.mkdirSync(path.join(tmpRoot, '.claude', 'ukit', 'runtime'), { recursive: true });
  for (const file of RUNTIME_FILES) {
    fs.copyFileSync(
      path.join(TEMPLATE_RUNTIME, file),
      path.join(tmpRoot, '.claude', 'ukit', 'runtime', file),
    );
  }
  fs.writeFileSync(path.join(tmpRoot, PROJECT_FILE), body, 'utf8');
}

function runHook(input = '{}') {
  return spawnSync('bash', [HOOK], {
    cwd: tmpRoot,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: tmpRoot,
      UKIT_HOOK_STAGE_MS: '250',
    },
    input,
    encoding: 'utf8',
    timeout: 5_000,
  });
}

// Producer harness: opens the pipe, writes a valid SessionStart prefix, then keeps
// the pipe OPEN (never EOF). It reports the HOOK CHILD's lifetime — the producer's
// deliberate hold is not a hook cost (same convention as hookInputBounds.test.js).
const HELD_STDIN_PRODUCER = [
  "const { spawn } = require('child_process');",
  'const [, script, holdMs] = process.argv;',
  'const started = Date.now();',
  "const child = spawn('bash', [script], { stdio: ['pipe', 'pipe', 'pipe'] });",
  "child.stdin.on('error', () => {});",
  "try { child.stdin.write('{\"hook_event_name\":\"SessionStart\",\"source\":\"startup\"}'); } catch {}",
  'const holder = setTimeout(() => { try { child.stdin.end(); } catch {} }, Number(holdMs));',
  "let out = ''; let err = '';",
  "child.stdout.on('data', (d) => { out += d; });",
  "child.stderr.on('data', (d) => { err += d; });",
  'child.on("close", (code) => {',
  '  clearTimeout(holder);',
  "  process.stdout.write(JSON.stringify({ code, elapsed: Date.now() - started, stdout: out, stderr: err }) + '\\n');",
  '  process.exit(0);',
  '});',
].join('\n');

function runHookWithHeldStdin(holdMs = 25_000) {
  const result = spawnSync('node', ['-e', HELD_STDIN_PRODUCER, HOOK, String(holdMs)], {
    cwd: tmpRoot,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: tmpRoot,
      UKIT_HOOK_STAGE_MS: '250',
    },
    encoding: 'utf8',
    timeout: holdMs + 5_000,
    killSignal: 'SIGKILL',
  });
  const lines = String(result.stdout ?? '').trim().split('\n');
  let report = null;
  try { report = JSON.parse(lines[lines.length - 1]); } catch { report = null; }
  return {
    status: Number(report?.code ?? 1),
    stdout: report?.stdout ?? '',
    stderr: report?.stderr ?? '',
    elapsedMs: Number(report?.elapsed ?? Number.POSITIVE_INFINITY),
  };
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-project-important-cache-'));
  seedFixture();
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('project-important.sh exact-invalidation fast path', () => {
  it('keeps first-run output byte-identical and makes a held-input repeat fast', () => {
    const first = runHook();
    const baseline = spawnSync(
      'node',
      [path.join(tmpRoot, '.claude', 'ukit', 'runtime', 'project-important.mjs')],
      { cwd: tmpRoot, env: { ...process.env, UKIT_PROJECT_ROOT: tmpRoot }, encoding: 'utf8' },
    );
    expect(first.status).toBe(0);
    expect(first.stdout).toBe(baseline.stdout);
    expect(first.stderr).toBe('');
    expect(fs.existsSync(path.join(tmpRoot, CACHE_RELATIVE))).toBe(true);

    const repeat = runHookWithHeldStdin();
    expect(repeat.status).toBe(0);
    expect(repeat.stdout).toBe(first.stdout);
    expect(repeat.elapsedMs).toBeLessThan(200);
  });

  it('reruns and refreshes the cache when PROJECT_IMPORTANT.md changes', () => {
    const first = runHook();
    const cachePath = path.join(tmpRoot, CACHE_RELATIVE);
    const firstCache = fs.readFileSync(cachePath, 'utf8');
    fs.writeFileSync(
      path.join(tmpRoot, PROJECT_FILE),
      'Owner rule: changed content invalidates the previous result.\n',
      'utf8',
    );

    const changed = runHook();
    expect(changed.status).toBe(0);
    expect(changed.stdout).not.toBe(first.stdout);
    expect(changed.stdout).toContain('changed content invalidates');
    expect(fs.readFileSync(cachePath, 'utf8')).not.toBe(firstCache);
  });

  it('treats a missing or corrupt cache as a cold run without an error', () => {
    const cachePath = path.join(tmpRoot, CACHE_RELATIVE);
    const cold = runHook();
    fs.rmSync(cachePath);
    const missing = runHook();
    expect(missing.status).toBe(0);
    expect(missing.stdout).toBe(cold.stdout);
    expect(fs.existsSync(cachePath)).toBe(true);

    fs.writeFileSync(cachePath, 'garbage cache with no metadata\n', 'utf8');
    const corrupt = runHook();
    expect(corrupt.status).toBe(0);
    expect(corrupt.stdout).toBe(cold.stdout);
    expect(fs.readFileSync(cachePath, 'utf8')).not.toBe('garbage cache with no metadata\n');
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'session-episode.sh');
const CONFIG_RELATIVE = path.join('.ukit', 'storage', 'config.json');

let tmpRoot;

function writeConfig(json) {
  const cfgPath = path.join(tmpRoot, CONFIG_RELATIVE);
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, json, 'utf8');
}

// Producer harness: opens the pipe, writes a SessionEnd payload, then keeps the
// pipe OPEN (never EOF). Reports the HOOK CHILD's lifetime — the producer's
// deliberate hold is not a hook cost (same convention as hookInputBounds.test.js
// and projectImportantFastPath.test.js).
const HELD_STDIN_PRODUCER = [
  "const { spawn } = require('child_process');",
  'const [, script, holdMs] = process.argv;',
  'const started = Date.now();',
  "const child = spawn('bash', [script], { stdio: ['pipe', 'pipe', 'pipe'], env: process.env });",
  "child.stdin.on('error', () => {});",
  "try { child.stdin.write('{\"session_id\":\"s1\",\"hook_event_name\":\"SessionEnd\"}'); } catch {}",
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

function runHookWithHeldStdin(holdMs = 25_000, extraEnv = {}) {
  const result = spawnSync('node', ['-e', HELD_STDIN_PRODUCER, HOOK, String(holdMs)], {
    cwd: tmpRoot,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: tmpRoot,
      ...extraEnv,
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

function runHook(input = '{"session_id":"s1"}', extraEnv = {}) {
  return spawnSync('bash', [HOOK], {
    cwd: tmpRoot,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: tmpRoot,
      ...extraEnv,
    },
    input,
    encoding: 'utf8',
    timeout: 10_000,
  });
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-session-episode-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('session-episode.sh gate-first ordering (TASK-001)', () => {
  it('exits fast when learning.episodes.autoWrite is off while stdin is held open', () => {
    writeConfig(JSON.stringify({ learning: { episodes: { autoWrite: false } } }));
    const held = runHookWithHeldStdin();
    expect(held.status).toBe(0);
    expect(held.elapsedMs).toBeLessThan(500);
  });

  it('exits 0 fast when .ukit/storage/config.json is missing entirely', () => {
    const binDir = path.join(tmpRoot, 'fakebin');
    fs.mkdirSync(binDir, { recursive: true });
    // A stub `ukit` that would record invocations — it must never be called.
    const marker = path.join(tmpRoot, 'ukit-called.txt');
    fs.writeFileSync(
      path.join(binDir, 'ukit'),
      `#!/bin/bash\necho called >> "${marker}"\nexit 0\n`,
      { mode: 0o755 },
    );
    const held = runHookWithHeldStdin(25_000, { PATH: `${binDir}:${process.env.PATH}` });
    expect(held.status).toBe(0);
    expect(held.elapsedMs).toBeLessThan(500);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('exits 0 when config exists but is corrupt JSON', () => {
    writeConfig('{{not json');
    const result = runHook();
    expect(result.status).toBe(0);
  });

  it('stages stdin and spawns `ukit memory episode` with UKIT_SESSION_ID when gate is on', () => {
    writeConfig(JSON.stringify({ learning: { episodes: { autoWrite: true } } }));
    const binDir = path.join(tmpRoot, 'fakebin');
    fs.mkdirSync(binDir, { recursive: true });
    const logFile = path.join(tmpRoot, 'ukit-argv.log');
    fs.writeFileSync(
      path.join(binDir, 'ukit'),
      [
        '#!/bin/bash',
        `printf '%s|%s\\n' "$*" "$UKIT_SESSION_ID" >> "${logFile}"`,
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
    const result = runHook('{"session_id":"sess-42"}', {
      PATH: `${binDir}:${process.env.PATH}`,
    });
    expect(result.status).toBe(0);
    const log = fs.readFileSync(logFile, 'utf8');
    expect(log).toContain('memory episode|sess-42');
  });
});

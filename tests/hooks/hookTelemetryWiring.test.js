import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

// TASK-009 (O1): these four hooks deliberately stage NO stdin (SPEC §14), so they
// never reach hook-input.sh's shared cleanup path that emits a latency row for the
// 18 staging hooks. Each arms the no-staging start marker and traps
// ukit_hook_telemetry_finish on EXIT itself. This suite is the contract for that
// wiring:
//   * one row per invocation, `hook` = the script's basename (the BASH_SOURCE[1]
//     derivation UKIT_TEL_HOOK uses for every other hook),
//   * nothing observable changes when the telemetry target is broken or the
//     runtime is missing (pre-install tree),
//   * the gate-first fast paths still short-circuit BEFORE arming, and
//   * all four keep their always-exit-0 / no-decision-JSON posture.
//
// These hooks have no staged payload to read an envelope from, so the row's event
// comes from UKIT_TEL_EVENT and the session stays unset — rows land in the shared
// `unknown.jsonl` bucket. The assertions therefore read the whole latency dir
// instead of guessing a file name.

const ROOT = process.cwd();
const TEMPLATE_HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');

const tmpDirs = [];
function makeTmpDir(prefix = 'ukit-wiring-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    try { fs.chmodSync(dir, 0o755); } catch {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

// A hook plus the runtime it resolves at `$SCRIPT_DIR/../ukit/runtime`:
//   'full'         — an installed tree.
//   'no-telemetry' — a pre-install tree: the same tree minus hook-telemetry.sh.
// Every other runtime module is present in both, so the only difference between
// the two runs of one fixture is whether the hook could arm.
function stageHook(name, { runtime = 'full' } = {}) {
  const dir = makeTmpDir();
  const hooksDir = path.join(dir, 'hooks');
  const runtimeDir = path.join(dir, 'ukit', 'runtime');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE_HOOKS, name), path.join(hooksDir, name));
  fs.cpSync(TEMPLATE_RUNTIME, runtimeDir, { recursive: true });
  if (runtime === 'no-telemetry') {
    fs.rmSync(path.join(runtimeDir, 'hook-telemetry.sh'), { force: true });
  }
  const root = path.join(dir, 'proj');
  fs.mkdirSync(root, { recursive: true });
  return { dir, root, hookPath: path.join(hooksDir, name) };
}

// `ukit` is on PATH on a dev machine, so session-episode would really run
// `ukit memory episode` against the fixture. Stub it and record the calls.
function fakeUkitBin(dir) {
  const binDir = path.join(dir, 'fakebin');
  fs.mkdirSync(binDir, { recursive: true });
  const log = path.join(dir, 'ukit-calls.log');
  fs.writeFileSync(
    path.join(binDir, 'ukit'),
    ['#!/bin/bash', `printf '%s\\n' "$*" >> "${log}"`, 'exit 0', ''].join('\n'),
    { mode: 0o755 },
  );
  return { binDir, log };
}

function hookEnv(staged, binDir) {
  return {
    ...process.env,
    CLAUDE_PROJECT_DIR: staged.root,
    PATH: `${binDir}:${process.env.PATH}`,
    // The surrounding suite's env must never decide this suite's outcome.
    UKIT_TEL_ARMED: '',
    UKIT_TEL_HOOK: '',
    UKIT_TEL_SESSION_ID: '',
    UKIT_TEL_EVENT: '',
    UKIT_TEL_START_MS: '',
    UKIT_TEL_START_FILE: '',
    UKIT_INPUT_FILE: '',
  };
}

function runHook(hookPath, { env = {}, stdin = '', deadlineMs = 15000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn('bash', [hookPath], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    const killer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ status: null, timedOut: true, stdout, stderr });
    }, deadlineMs);
    child.on('close', (code) => {
      clearTimeout(killer);
      resolve({ status: code, timedOut: false, stdout, stderr });
    });
    // A hook may exit on its fast path before reading stdin; that EPIPE is not a hook failure.
    child.stdin.on('error', (e) => { if (e.code !== 'EPIPE') throw e; });
    if (stdin) child.stdin.write(stdin);
    child.stdin.end();
  });
}

// session-episode.sh's TASK-002 watchdog is killed before its `sleep` returns, so bash
// prints a job-control notice naming the fixture path and the watchdog's PID. That line
// appears with or without telemetry wired and differs on every run — normalize it (and
// any other pid-bearing job notice) so the comparison is about the hook's own noise.
function normalizeStderr(text) {
  return text
    .split('\n')
    .filter((line) => !/Terminated: \d+/.test(line))
    .join('\n');
}

function latencyDir(root) {
  return path.join(root, '.ukit', 'storage', 'cache', 'hook-latency');
}

function readAllRows(root) {
  const dir = latencyDir(root);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
  const rows = [];
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
    for (const line of fs.readFileSync(path.join(dir, name), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { rows.push(JSON.parse(line)); } catch { rows.push({ malformed: line }); }
    }
  }
  return rows;
}

// One minimal, realistic invocation per hook: the event it is registered on plus
// the state its fast path needs to reach the (new) arming point.
const CASES = [
  {
    name: 'reinject-context.sh',
    event: 'PreCompact',
    payload: JSON.stringify({ hook_event_name: 'PreCompact' }),
    seed: () => {},
  },
  {
    name: 'auto-prune-bash.sh',
    event: 'SessionStart',
    payload: JSON.stringify({ hook_event_name: 'SessionStart' }),
    seed: (root) => {
      writeJson(path.join(root, '.claude', 'settings.local.json'), {
        permissions: { allow: ['Bash(ls:*)'] },
      });
      writeJson(path.join(root, '.claude', 'ukit', 'permission-usage.json'), { managedRules: {} });
    },
  },
  {
    name: 'reset-compact-pressure.sh',
    event: 'SessionStart',
    payload: JSON.stringify({ session_id: 'wiring-session', hook_event_name: 'SessionStart' }),
    seed: (root) => {
      writeJson(path.join(root, '.ukit', 'storage', 'cache', 'compact-pressure.json'), {
        v: 2,
        sessions: { 'wiring-session': { sessionTokens: 10 } },
      });
    },
  },
  {
    name: 'session-episode.sh',
    event: 'SessionEnd',
    payload: JSON.stringify({ session_id: 'wiring-session', hook_event_name: 'SessionEnd' }),
    seed: (root) => {
      writeJson(path.join(root, '.ukit', 'storage', 'config.json'), {
        learning: { episodes: { autoWrite: true } },
      });
    },
  },
];

async function runFixture(c, { runtime = 'full', seed = c.seed, stdin = c.payload } = {}) {
  const staged = stageHook(c.name, { runtime });
  if (seed) seed(staged.root);
  const { binDir, log } = fakeUkitBin(staged.dir);
  const result = await runHook(staged.hookPath, { env: hookEnv(staged, binDir), stdin });
  return { staged, result, log, rows: readAllRows(staged.root) };
}

describe('no-staging telemetry wiring (TASK-009 / O1)', () => {
  it('happy: each of the four hooks writes exactly one telemetry row naming its basename', async () => {
    for (const c of CASES) {
      const { result, rows } = await runFixture(c);
      expect(result.timedOut, `${c.name} timed out — stderr: ${result.stderr}`).toBe(false);
      expect(result.status, `${c.name} exit ${result.status} — stderr: ${result.stderr}`).toBe(0);
      expect(rows, `${c.name} rows: ${JSON.stringify(rows)}`).toHaveLength(1);
      expect(rows[0].hook).toBe(c.name);
      expect(rows[0].hookEvent).toBe(c.event);
      expect(Number.isFinite(rows[0].elapsedMs)).toBe(true);
    }
  });

  // On a loaded Linux machine the watchdog of the stdin staging was killed before its copy of the shell had
  // dropped the EXIT trap, and the copy wrote a second row.
  it('the cleanup runs once, in the hook itself, never in the copy that becomes the watchdog', async () => {
    const dir = makeTmpDir();
    const log = path.join(dir, 'rows');
    const script = path.join(dir, 'loop.sh');
    fs.writeFileSync(script, [
      `source "${path.join(TEMPLATE_RUNTIME, 'hook-input.sh')}"`,
      'UKIT_TEL_ARMED=1',
      `ukit_hook_telemetry_finish() { echo row >> "${log}"; }`,
      'trap ukit_cleanup_hook_input EXIT',
      'for i in $(seq 1 100); do ukit_stage_hook_input 1000 truncate </dev/null; ukit_drop="$UKIT_INPUT_FILE"; rm -f "$ukit_drop"; rmdir "${ukit_drop%/*}"; done',
      '( UKIT_HOOK_FORKING=1; ukit_cleanup_hook_input )',
      'exit 0',
    ].join('\n'));
    const result = await runHook(script, { env: process.env });
    expect(result.status, result.stderr).toBe(0);
    expect(fs.readFileSync(log, 'utf8')).toBe('row\n');
  });

  it('edge: a broken telemetry dir leaves hook exit code and stdout identical to the unarmed run', async () => {
    for (const c of CASES) {
      const runs = [];
      for (const runtime of ['full', 'no-telemetry']) {
        const staged = stageHook(c.name, { runtime });
        c.seed(staged.root);
        const { binDir } = fakeUkitBin(staged.dir);
        const broken = latencyDir(staged.root);
        fs.mkdirSync(path.dirname(broken), { recursive: true });
        fs.writeFileSync(broken, 'not a directory');
        const result = await runHook(staged.hookPath, {
          env: hookEnv(staged, binDir),
          stdin: c.payload,
        });
        runs.push({ runtime, result, broken, root: staged.root });
      }
      const [armed, unarmed] = runs;
      expect(armed.result.timedOut, `${c.name} timed out`).toBe(false);
      expect(armed.result.status, `${c.name} exit — stderr: ${armed.result.stderr}`)
        .toBe(unarmed.result.status);
      expect(armed.result.stdout, `${c.name} stdout changed with telemetry armed`)
        .toBe(unarmed.result.stdout);
      // The failure is contained: the placeholder file is still there, untouched.
      expect(fs.readFileSync(armed.broken, 'utf8')).toBe('not a directory');
      expect(readAllRows(armed.root)).toEqual([]);
    }
  });

  it('edge: a tree without hook-telemetry.sh leaves the hook silently unarmed', async () => {
    for (const c of CASES) {
      const armed = await runFixture(c);
      const unarmed = await runFixture(c, { runtime: 'no-telemetry' });
      expect(unarmed.result.timedOut, `${c.name} timed out`).toBe(false);
      expect(unarmed.result.status, `${c.name} exit — stderr: ${unarmed.result.stderr}`)
        .toBe(armed.result.status);
      expect(unarmed.result.stdout, `${c.name} stdout changed without the runtime`)
        .toBe(armed.result.stdout);
      // No new stderr noise: sourcing a missing runtime is silenced, exactly like
      // the 18 hooks that source hook-input.sh with `|| true`.
      expect(
        normalizeStderr(unarmed.result.stderr),
        `${c.name} stderr changed without the runtime`,
      ).toBe(normalizeStderr(armed.result.stderr));
      expect(unarmed.rows, `${c.name} wrote rows without the runtime`).toEqual([]);
      // Control: the very same fixture IS measured when the runtime is present.
      expect(armed.rows, `${c.name} wrote no row with the runtime present`).toHaveLength(1);
    }
  });

  it('regression: the gate-first fast path still short-circuits before arming', async () => {
    const gateOff = await runFixture(CASES[3], {
      seed: (root) => {
        writeJson(path.join(root, '.ukit', 'storage', 'config.json'), {
          learning: { episodes: { autoWrite: false } },
        });
      },
    });
    expect(gateOff.result.timedOut).toBe(false);
    expect(gateOff.result.status).toBe(0);
    expect(gateOff.rows, 'a gate-off run is not measured — arming happens past the gate')
      .toEqual([]);
    expect(fs.existsSync(gateOff.log), 'gate off must never invoke the CLI').toBe(false);

    // Control: the same hook, same fixture shape, gate ON — measured.
    const gateOn = await runFixture(CASES[3]);
    expect(gateOn.result.status).toBe(0);
    expect(gateOn.rows).toHaveLength(1);
    expect(gateOn.rows[0].hook).toBe('session-episode.sh');
  });

  it('regression: all four hooks keep their always-exit-0 posture and emit no decision', async () => {
    for (const c of CASES) {
      const { result } = await runFixture(c, { stdin: '{}' });
      expect(result.timedOut, `${c.name} timed out — stderr: ${result.stderr}`).toBe(false);
      expect(result.status, `${c.name} exit ${result.status} — stderr: ${result.stderr}`).toBe(0);
      expect(result.stdout).not.toMatch(/"hookSpecificOutput"/);
      expect(result.stdout).not.toMatch(/"decision"\s*:/);
    }
  });
});

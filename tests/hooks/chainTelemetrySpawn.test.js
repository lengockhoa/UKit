import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// TASK-003 (BUG-3, SPEC FR-003): inside a hook chain the runner is the single
// telemetry owner for `.sh` steps. Every runner child carries
// UKIT_HOOK_TELEMETRY_BY_RUNNER=1, which makes hook-telemetry.sh stay unarmed (no
// mktemp / `node hook-telemetry.mjs --finish` / sleep watchdog), and the runner
// writes the per-step hook-latency row itself. Direct invocation is unchanged.
//
// RED discriminator: `--finish` spawn count (read from a `node` shim log), and rows
// filtered by `hook` — the runner's aggregate `hook-chain-runner` row exists both
// before and after the fix, so a total row count would prove nothing.

const ROOT = process.cwd();
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const SESSION = 'sess-spawn';

const tmpDirs = [];
const restore = [];
afterEach(() => {
  while (restore.length) {
    try { restore.pop()(); } catch {}
  }
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    try { fs.chmodSync(dir, 0o755); } catch {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

const PROBE_BODY = (extra = '') => `#!/bin/bash
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
  source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  ukit_stage_hook_input 2097152 truncate
fi
${extra}
exit 0
`;

function stageProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-chaintel-'));
  tmpDirs.push(dir);
  const root = path.join(dir, 'proj');
  const hooksDir = path.join(root, '.claude', 'hooks');
  const runtimeDir = path.join(root, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.cpSync(TEMPLATE_RUNTIME, runtimeDir, { recursive: true });
  // `node` shim: log every spawn's argv, then exec the real node.
  const binDir = path.join(dir, 'shim');
  fs.mkdirSync(binDir, { recursive: true });
  const spawnLog = path.join(dir, 'node-spawns.log');
  fs.writeFileSync(
    path.join(binDir, 'node'),
    `#!/bin/bash\nprintf '%s\\n' "$*" >> "${spawnLog}"\nexec "${process.execPath}" "$@"\n`,
    { mode: 0o755 },
  );
  const writeHook = (name, body) => {
    const p = path.join(hooksDir, name);
    fs.writeFileSync(p, body, { mode: 0o755 });
    return p;
  };
  return { dir, root, hooksDir, runtimeDir, binDir, spawnLog, writeHook };
}

const PAYLOAD = JSON.stringify({
  session_id: SESSION,
  hook_event_name: 'PreToolUse',
  tool_name: 'Edit',
});

function childEnv(p, extra = {}) {
  const env = {
    ...process.env,
    CLAUDE_PROJECT_DIR: p.root,
    PATH: `${p.binDir}:${process.env.PATH}`,
    // The surrounding suite's env must never decide this suite's outcome.
    UKIT_TEL_ARMED: '',
    UKIT_TEL_HOOK: '',
    UKIT_TEL_START_MS: '',
    UKIT_TEL_START_FILE: '',
    UKIT_INPUT_FILE: '',
    UKIT_HOOK_TELEMETRY_BY_RUNNER: '',
    // Direct hooks bound their --finish child with a 250ms watchdog; a freshly
    // written shim under a loaded host can miss it and drop the row. Use the cap.
    UKIT_HOOK_TELEMETRY_TIMEOUT_MS: '1000',
    ...extra,
  };
  delete env.UKIT_HOOK_CHAIN_RUNNER; // absent, not empty: the probe distinguishes unset
  return env;
}

function runChain(p, scripts, { emitVerdict = true, extraEnv = {} } = {}) {
  const args = [path.join(p.runtimeDir, 'hook-chain-runner.mjs')];
  if (emitVerdict) args.push('--emit-verdict');
  args.push('-', ...scripts);
  return spawnSync(process.execPath, args, {
    input: PAYLOAD,
    encoding: 'utf8',
    timeout: 60000,
    env: childEnv(p, extraEnv),
  });
}

function runDirect(p, script, extraEnv = {}) {
  return spawnSync('bash', [script], {
    input: PAYLOAD,
    encoding: 'utf8',
    timeout: 60000,
    env: childEnv(p, extraEnv),
  });
}

function finishCount(p) {
  if (!fs.existsSync(p.spawnLog)) return 0;
  return fs.readFileSync(p.spawnLog, 'utf8').split('\n')
    .filter((l) => l.includes('hook-telemetry.mjs --finish')).length;
}

function rowsFor(p, hook) {
  const file = path.join(p.root, '.ukit', 'storage', 'cache', 'hook-latency', `${SESSION}.jsonl`);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
    .map((l) => JSON.parse(l)).filter((r) => r.hook === hook);
}

describe('chained .sh telemetry ownership (BUG-3)', () => {
  it('a chained .sh step spawns no hook-telemetry --finish and gets exactly one runner row', () => {
    const p = stageProject();
    const probe = p.writeHook('probe-hook.sh', PROBE_BODY());
    const res = runChain(p, [probe]);
    expect(res.status).toBe(0);
    expect(finishCount(p)).toBe(0);
    const rows = rowsFor(p, 'probe-hook.sh');
    expect(rows).toHaveLength(1);
    expect(rows[0].hookEvent).toBe('PreToolUse');
    expect(rows[0].toolName).toBe('Edit');
  });

  it('the same .sh invoked directly (no runner) still writes exactly one --finish row', () => {
    const p = stageProject();
    const probe = p.writeHook('probe-hook.sh', PROBE_BODY());
    const res = runDirect(p, probe);
    expect(res.status).toBe(0);
    expect(finishCount(p)).toBe(1);
    expect(rowsFor(p, 'probe-hook.sh')).toHaveLength(1);
  });

  it.each([['0'], ['']])('UKIT_HOOK_TELEMETRY_BY_RUNNER=%j leaves a direct hook armed', (value) => {
    const p = stageProject();
    const probe = p.writeHook('probe-hook.sh', PROBE_BODY());
    const res = runDirect(p, probe, { UKIT_HOOK_TELEMETRY_BY_RUNNER: value });
    expect(res.status).toBe(0);
    expect(finishCount(p)).toBe(1);
    expect(rowsFor(p, 'probe-hook.sh')).toHaveLength(1);
  });

  it('chain verdict, stdout and exit code are byte-identical to the pre-fix contract for a denying .sh step', () => {
    const deny = JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'probe says no',
      },
    });
    const p = stageProject();
    const denier = p.writeHook('deny-hook.sh', PROBE_BODY(`printf '%s' '${deny}'`));
    const res = runChain(p, [denier]);
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout)).toEqual(JSON.parse(deny));
    expect(res.stdout.trim()).toBe(deny);

    const p2 = stageProject();
    const blocker = p2.writeHook(
      'block-hook.sh',
      PROBE_BODY("echo 'blocked by probe' >&2").replace('exit 0', 'exit 2'),
    );
    const res2 = runChain(p2, [blocker]);
    expect(res2.status).toBe(2);
    // A PreToolUse refusal is also a JSON deny with the same reason, so it holds if the exit status is lost.
    expect(JSON.parse(res2.stdout)).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: res2.stderr.trim() } });
    expect(res2.stderr).toContain('blocked by probe');
  });

  it('marker is exported in chain-marker mode too (no --emit-verdict)', () => {
    const p = stageProject();
    const envFile = path.join(p.dir, 'env.txt');
    const probe = p.writeHook(
      'probe-hook.sh',
      PROBE_BODY(`printf 'chain=%s by=%s\\n' "\${UKIT_HOOK_CHAIN_RUNNER-unset}" "\${UKIT_HOOK_TELEMETRY_BY_RUNNER-unset}" > "${envFile}"`),
    );
    const res = runChain(p, [probe], { emitVerdict: false });
    expect(res.status).toBe(0);
    expect(fs.readFileSync(envFile, 'utf8').trim()).toBe('chain=1 by=1');
    expect(finishCount(p)).toBe(0);
    expect(rowsFor(p, 'probe-hook.sh')).toHaveLength(1);

    // Under --emit-verdict the CHAIN marker stays withheld; telemetry marker is set.
    const p2 = stageProject();
    const envFile2 = path.join(p2.dir, 'env.txt');
    const probe2 = p2.writeHook(
      'probe-hook.sh',
      PROBE_BODY(`printf 'chain=%s by=%s\\n' "\${UKIT_HOOK_CHAIN_RUNNER-unset}" "\${UKIT_HOOK_TELEMETRY_BY_RUNNER-unset}" > "${envFile2}"`),
    );
    expect(runChain(p2, [probe2]).status).toBe(0);
    expect(fs.readFileSync(envFile2, 'utf8').trim()).toBe('chain=unset by=1');
  });

  it('unwritable hook-latency dir leaves chain verdict and exit code unchanged', () => {
    const run = (lock) => {
      const p = stageProject();
      const probe = p.writeHook('probe-hook.sh', PROBE_BODY("echo 'ctx line'"));
      const cache = path.join(p.root, '.ukit', 'storage', 'cache');
      fs.mkdirSync(cache, { recursive: true });
      if (lock) {
        fs.chmodSync(cache, 0o555);
        restore.push(() => fs.chmodSync(cache, 0o755));
      }
      return runChain(p, [probe]);
    };
    const ok = run(false);
    const locked = run(true);
    expect(locked.status).toBe(ok.status);
    expect(locked.stdout).toBe(ok.stdout);
  });
});

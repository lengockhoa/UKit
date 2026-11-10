import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Resolved from THIS file's location (not process.cwd()): the worktree runner invokes
// vitest with --root from the main repo, so cwd-based roots would read another tree's
// templates and silently test the wrong implementation.
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks');
const GATE_TEMPLATE = path.join(TEMPLATE_DIR, 'completion-gate.sh');
const RECORD_TEMPLATE = path.join(TEMPLATE_DIR, 'record-execution.sh');

let sandbox;
let runtimeDir;

function installWrapper(template, name) {
  const hooksDir = path.join(sandbox, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  const dest = path.join(hooksDir, name);
  fs.copyFileSync(template, dest);
  return dest;
}

function writeRuntime(source) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  // TASK-025: completion-gate.sh is a thin delegate to the Stop coordinator now —
  // the wrapper's runtime contract is stop-coordinator.mjs, which in turn evaluates
  // the completion ledger and the task watchdog and emits at most one decision.
  fs.writeFileSync(path.join(runtimeDir, 'stop-coordinator.mjs'), source);
}

function runHook(hookPath, payload, env = {}) {
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, ...env },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 20_000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-gate-'));
  runtimeDir = path.join(sandbox, '.claude', 'ukit', 'runtime');
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('completion-gate.sh / record-execution.sh fail-loud wrappers', () => {
  it('completion-gate.sh passes the runtime decision through unchanged', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    writeRuntime(`process.stdout.write('{"decision":"block","reason":"x"}\\n');\n`);

    const result = runHook(hookPath, { session_id: 'session-a', stop_hook_active: false });

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"decision":"block","reason":"x"}\n');
  });

  it('completion-gate.sh is loud when the runtime script is missing', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    // No runtime installed: the wrapper must announce the remedy, not exit silently.
    const result = runHook(hookPath, { session_id: 'session-a' });

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.systemMessage).toMatch(/ukit install/);
  });

  it('record-execution.sh is loud when the runtime script is missing', () => {
    const hookPath = installWrapper(RECORD_TEMPLATE, 'record-execution.sh');
    const result = runHook(hookPath, { session_id: 'session-a', tool_name: 'Edit' });

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.systemMessage).toMatch(/ukit install/);
  });

  it('wrapper blocks fail-closed with a redacted reason when the coordinator crashes', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    // TASK-025: a crashed Stop coordinator must not silently release the stop. The
    // reason stays redacted — the crash detail must never leak into the decision.
    writeRuntime('process.stderr.write("COORDINATOR_CRASH_DETAIL_SHOULD_NOT_LEAK");\nprocess.exit(1);\n');

    const result = runHook(hookPath, { session_id: 'session-a' });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).not.toBe('');
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/ukit install/);
    expect(parsed.reason).not.toContain('COORDINATOR_CRASH_DETAIL_SHOULD_NOT_LEAK');
  });

  it('a crashed coordinator leaves a bounded private diagnostic (exit status, elapsed, stderr head) outside the decision', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    writeRuntime('process.stderr.write("CRASH_HEAD_" + "x".repeat(2000));\nprocess.exit(3);\n');
    const result = runHook(hookPath, { session_id: 'session-a' });
    expect(JSON.parse(result.stdout.trim()).reason).not.toContain('CRASH_HEAD_');
    const diag = fs.readFileSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'completion-gate-crash.last'), 'utf8');
    expect(diag).toMatch(/^status=3 elapsed_s=\d+ deadline_ms=\d+/);
    expect(diag).toContain('CRASH_HEAD_');
    expect(diag.length).toBeLessThan(600);
  });

  // Field report (BAGuide, 3.4.81): 170+ consecutive "completion evaluator failed … Run: ukit install" blocks
  // on a loaded machine. The coordinator exits 0 on that path, so the crash breaker never counted it and the
  // session burned a turn per block with nothing it could do.
  describe('evaluator-failure blocks have a per-session, time-spanned breaker', () => {
    const FAIL_CLOSED = '{"decision":"block","reason":"UKit stop coordinator: fixed text","policyOwner":"fail-closed"}';
    const cacheDir = () => path.join(sandbox, '.ukit', 'storage', 'cache');
    const crashFile = () => path.join(cacheDir(), 'completion-gate-crash.streak');
    const infraFile = (session = 'session-a') => path.join(cacheDir(), `completion-gate-infra.${session}.streak`);
    const streakFile = infraFile;
    const stamps = (session) => { try { return fs.readFileSync(infraFile(session), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
    // Move the recorded failures into the past: the breaker measures wall clock from the first one.
    const age = (seconds, session) => fs.writeFileSync(infraFile(session), `${stamps(session).map((t) => Number(t) - seconds).join('\n')}\n`);
    const emit = (line) => writeRuntime(`process.stdout.write(${JSON.stringify(`${line}\n`)});\n`);
    const stop = (hookPath, session = 'session-a') => JSON.parse(runHook(hookPath, { session_id: session }).stdout.trim());

    it('rapid repeated stops never release: the failures must span real time', () => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      emit(FAIL_CLOSED);
      for (let i = 1; i <= 8; i += 1) {
        expect(stop(hookPath)).toEqual(JSON.parse(FAIL_CLOSED));
        expect(stamps()).toHaveLength(i);
      }
      expect(fs.existsSync(crashFile())).toBe(false);
    });

    it('past the cap AND past the time span it releases as a blocked, non-complete outcome, then re-arms', () => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      emit(FAIL_CLOSED);
      for (let i = 0; i < 3; i += 1) expect(stop(hookPath).decision).toBe('block');
      age(300);
      const released = stop(hookPath);
      expect(released.decision).toBeUndefined();
      expect(released.outcome).toBe('blocked');
      expect(released.complete).toBe(false);
      expect(released.systemMessage).toMatch(/could not finish/);
      expect(released.systemMessage).toMatch(/NOT verified/);
      expect(released.systemMessage).not.toMatch(/Nothing needs to be re-sent/);
      expect(stamps()).toHaveLength(0);
      expect(stop(hookPath).decision).toBe('block');
    });

    it('time alone is not enough: under the cap an old first failure still blocks', () => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      emit(FAIL_CLOSED);
      expect(stop(hookPath).decision).toBe('block');
      age(300);
      expect(stop(hookPath).decision).toBe('block');
      expect(stop(hookPath).decision).toBe('block');
    });

    // Review finding: one failure hours ago, never cleared by a real verdict, lent its age to a later
    // burst of quick stops (count > cap, span >= 120s from the stale stamp) and released it.
    it('a failure left over from an earlier burst does not lend its age to a new burst of quick stops', () => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      emit(FAIL_CLOSED);
      expect(stop(hookPath).decision).toBe('block');
      age(3600);
      for (let i = 1; i <= 8; i += 1) {
        expect(stop(hookPath)).toEqual(JSON.parse(FAIL_CLOSED));
        expect(stamps()).toHaveLength(i);
      }
    });

    it("one session's failures never count toward releasing another session", () => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      emit(FAIL_CLOSED);
      for (let i = 0; i < 5; i += 1) expect(stop(hookPath, 'session-a').decision).toBe('block');
      age(300, 'session-a');
      expect(stop(hookPath, 'session-b')).toEqual(JSON.parse(FAIL_CLOSED));
      expect(stamps('session-b')).toHaveLength(1);
      // A hostile session id cannot escape the cache directory.
      expect(stop(hookPath, '../../../etc/x').decision).toBe('block');
      const files = fs.readdirSync(cacheDir()).filter((f) => f.startsWith('completion-gate-infra.')).sort();
      expect(files).toHaveLength(3);
      expect(files).toEqual(expect.arrayContaining(['completion-gate-infra.session-a.streak', 'completion-gate-infra.session-b.streak']));
      for (const f of files) expect(f).toMatch(/^completion-gate-infra\.[A-Za-z0-9_-]+\.streak$/);
    });

    it('a real verdict in between resets the count, so only consecutive failures release', () => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      for (let round = 0; round < 3; round += 1) {
        emit(FAIL_CLOSED);
        for (let i = 0; i < 3; i += 1) expect(stop(hookPath).decision).toBe('block');
        age(300);
        emit('{"decision":"block","reason":"UKit completion gate: missing write-evidence","policyOwner":"completion-gate"}');
        expect(stop(hookPath).policyOwner).toBe('completion-gate');
        expect(stamps()).toHaveLength(0);
      }
    });

    it.each([
      ['completion-gate owner', '{"decision":"block","reason":"missing verification-evidence","policyOwner":"completion-gate"}'],
      ['marker quoted inside a reason', JSON.stringify({ decision: 'block', reason: 'ran `echo \'"policyOwner":"fail-closed"\'`', policyOwner: 'completion-gate' })],
      ['evaluator failure carrying a handoff-cursor block', JSON.stringify({ decision: 'block', reason: 'UKit stop coordinator: fixed text\n[ukit-stop-coordinator] handoff-cursor also requested a block: Next: TASK-002', policyOwner: 'fail-closed' })],
      ['evaluator failure carrying a task-watchdog block', JSON.stringify({ decision: 'block', reason: 'UKit stop coordinator: fixed text\n[ukit-stop-coordinator] task-watchdog also requested a block: budget', policyOwner: 'fail-closed' })],
      ['handoff cursor owner', '{"decision":"block","reason":"Next: TASK-002","policyOwner":"handoff-cursor"}'],
    ])('an evidence block is never counted or released, however often it repeats: %s', (_name, line) => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      emit(line);
      for (let i = 0; i < 6; i += 1) {
        expect(stop(hookPath)).toEqual(JSON.parse(line));
        expect(fs.existsSync(streakFile())).toBe(false);
      }
    });

    it('honours stopGateMaxCrashStreaks and keeps the crash breaker separate and unchanged', () => {
      const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
      fs.mkdirSync(path.join(sandbox, '.ukit', 'storage'), { recursive: true });
      fs.writeFileSync(path.join(sandbox, '.ukit', 'storage', 'config.json'), JSON.stringify({ handoff: { fullstack: { stopGateMaxCrashStreaks: 2 } } }));
      emit(FAIL_CLOSED);
      expect(stop(hookPath).decision).toBe('block');
      expect(stop(hookPath).decision).toBe('block');
      // Evaluator failures never feed the crash streak: a real crash starts at 1.
      writeRuntime('process.exit(1);\n');
      expect(stop(hookPath).reason).toMatch(/crash streak 1\/2/);
      expect(stop(hookPath).reason).toMatch(/crash streak 2\/2/);
      expect(stop(hookPath).systemMessage).toMatch(/crashed every Stop/);
      // ...and crashes never feed the evaluator-failure streak: cap 2, third aged failure releases.
      emit(FAIL_CLOSED);
      age(300);
      const released = stop(hookPath);
      expect(released.outcome).toBe('blocked');
      expect(released.systemMessage).toMatch(/could not finish/);
    });
  });

  it('wrapper blocks fail-closed when the coordinator hits its hook deadline (end-to-end)', () => {
    // Fix round 1 (reviewer critical), end-to-end through the REAL wrapper + REAL
    // coordinator. The hook wrapper is what turns the coordinator's output into a Stop
    // decision, and it reads "exit 0 with empty stdout" as a clean release — so a
    // coordinator that died on its own deadline without emitting a decision RELEASED
    // Stop instead of blocking it.
    //
    // The env-gated deadline (400ms) is set BELOW the coordinator's per-child ledger
    // budget (LEDGER_BUDGET_MS = 1500ms) on purpose: that is the only ordering in which
    // the coordinator's own deadline, not the ledger child's budget, ends the run.
    const runtimeDirName = path.join('.claude', 'ukit', 'runtime');
    const templateRuntime = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
    for (const name of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs']) {
      const dest = path.join(sandbox, runtimeDirName, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(templateRuntime, name), dest);
    }
    // A ledger stub that hangs forever: no output, no exit.
    fs.writeFileSync(
      path.join(sandbox, runtimeDirName, 'execution-ledger.mjs'),
      'setInterval(() => {}, 1_000);\n',
    );

    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    const result = runHook(hookPath, { session_id: 'session-deadline' }, { UKIT_HOOK_DEADLINE_MS: '400' });

    expect(result.status).toBe(0);
    // Non-negotiable: a coordinator that blew its deadline must not release the stop.
    expect(result.stdout.trim()).not.toBe('');
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/ukit install/);
    // Redaction holds on this path too.
    expect(parsed.reason).not.toContain('execution-ledger');
  });
});

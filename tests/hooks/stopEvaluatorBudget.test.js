// Field telemetry (3.4.81 audit): healthy sessions were blocked with "the fail-closed completion evaluator
// failed … Run: ukit install" when the evaluator was merely killed at its 1500ms slice on a slow volume.
// Two root causes pinned here:
//   1. One Stop evaluation spawned the same git probes repeatedly (HEAD, status, fingerprints) — each a
//      process spawn on a loaded disk. The evaluator now memoizes them for the single evaluation only.
//   2. The timeout was reported as a broken install. It is still a fail-closed block, with its own fixed text.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { makeGitRepo } from '../fixtures/gitRepo.js';

const TEMPLATE = path.resolve('template_project/.claude');
const RUNTIME = path.join(TEMPLATE, 'ukit/runtime');
const RAW = 'RAW-DETAIL-/secret/path';

describe('evaluator timeout is a distinct, still fail-closed, redacted block', () => {
  it('merge: a timed-out evaluator blocks fail-closed without telling a healthy install to reinstall first', async () => {
    const { coordinateStopDecisions, redactEvaluatorTimeoutReason, redactInfrastructureReason } = await import(pathToFileURL(path.join(RUNTIME, 'stop-coordinator.mjs')).href);
    const timedOut = coordinateStopDecisions({ failures: { completion: `exceeded ${RAW}`, completionTimedOut: true } });
    expect(timedOut.decision).toBe('block');
    expect(timedOut.policyOwner).toBe('fail-closed');
    expect(timedOut.reason).toBe(redactEvaluatorTimeoutReason(RAW));
    expect(timedOut.reason).toMatch(/ran out of time/);
    expect(timedOut.reason).not.toContain(RAW);
    // Any other evaluator failure keeps the original text; the flag alone never releases a stop.
    const crashed = coordinateStopDecisions({ failures: { completion: `spawn ENOENT ${RAW}` } });
    expect(crashed.reason).toBe(redactInfrastructureReason());
    expect(coordinateStopDecisions({ failures: { completionTimedOut: true } }).decision).not.toBe('block');
  });

  describe('real coordinator process', () => {
    let sandbox;
    beforeEach(() => {
      sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-eval-budget-'));
      const dest = path.join(sandbox, '.claude/ukit/runtime');
      fs.mkdirSync(dest, { recursive: true });
      for (const name of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-provenance.mjs']) {
        fs.copyFileSync(path.join(RUNTIME, name), path.join(dest, name));
      }
    });
    afterEach(() => fs.rmSync(sandbox, { recursive: true, force: true }));
    const run = (stub, extra = {}, deadline = '6000') => {
      fs.writeFileSync(path.join(sandbox, '.claude/ukit/runtime/execution-ledger.mjs'), stub);
      const r = spawnSync(process.execPath, [path.join(sandbox, '.claude/ukit/runtime/stop-coordinator.mjs'), '--evaluate-stop'], {
        cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, UKIT_HOOK_DEADLINE_MS: deadline },
        input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'budget', ...extra }), encoding: 'utf8', timeout: 20_000 });
      return JSON.parse(r.stdout.trim().split('\n')[0]);
    };

    // Field telemetry #2 (2026-11-20): the first failure blocks fail-closed; a re-entered stop
    // (host stop_hook_active) whose evaluator fails AGAIN is released as unverified, never complete.
    it.each([
      ['evaluator timeout', 'await new Promise((r) => setTimeout(r, 5000));\n', '6000'],
      ['evaluator crash', 'process.exit(3);\n', '6000'],
      ['hook deadline overrun', 'await new Promise((r) => setTimeout(r, 5000));\n', '1200'],
    ])('reentrant stop + %s releases unverified instead of blocking again', (_n, stub, deadline) => {
      const first = run(stub, {}, deadline);
      expect(first.decision).toBe('block');
      // A distinct session: two stops of one session inside the 2 s dedupe window are one Stop (double registration).
      const again = run(stub, { stop_hook_active: true, session_id: `re-${deadline}-${_n.length}` }, deadline);
      expect(again.decision).toBeUndefined();
      expect(again).toMatchObject({ outcome: 'blocked', complete: false, policyOwner: 'fail-closed' });
      expect(again.systemMessage).toMatch(/WITHOUT verification/);
    }, 30_000);

    it('an evaluator killed at its slice blocks with the timeout text', () => {
      const d = run('await new Promise((r) => setTimeout(r, 5000));\n');
      expect(d.decision).toBe('block');
      expect(d.reason).toMatch(/ran out of time/);
    }, 30_000);

    it('a slow but healthy evaluator (2s) is heard under the wrapper deadline instead of being killed at 1500ms', () => {
      const d = run(`await new Promise((r) => setTimeout(r, 2000));
        process.stdout.write(JSON.stringify({ decision: 'block', reason: 'UKit completion gate: missing proof' }));`);
      expect(d.decision).toBe('block');
      expect(d.reason).toContain('missing proof');
    }, 30_000);

    // Review finding: the kill can land after the verdict is already on stdout (the evaluator was still
    // flushing state). Downgrading that real block to "evaluator failed" fed the wrapper's failure breaker.
    it('a block verdict already written when the slice kill lands is honoured, not reported as a timeout', () => {
      const d = run(`process.stdout.write(JSON.stringify({ decision: 'block', reason: 'UKit completion gate: missing write-evidence' }) + '\\n');
        await new Promise((r) => setTimeout(r, 5000));`);
      expect(d.decision).toBe('block');
      expect(d.reason).toContain('missing write-evidence');
      expect(d.policyOwner).not.toBe('fail-closed');
    }, 30_000);

    it.each([
      ['a release line', `process.stdout.write(JSON.stringify({ systemMessage: 'all good' }) + '\\n');`],
      ['a partial block line', `process.stdout.write('{"decision":"block","reason":"UKit completion gate: miss');`],
      ['a non-JSON line', `process.stdout.write('decision block\\n');`],
    ])('%s followed by a hang is still the fail-closed timeout block (a cut-short release is never trusted)', (_n, head) => {
      const d = run(`${head}\n await new Promise((r) => setTimeout(r, 5000));`);
      expect(d.decision).toBe('block');
      expect(d.policyOwner).toBe('fail-closed');
      expect(d.reason).toMatch(/ran out of time/);
    }, 30_000);

    it('the evaluator slice scales with the deadline and always leaves room for the decision write', async () => {
      const { resolveLedgerBudgetMs } = await import(pathToFileURL(path.join(RUNTIME, 'stop-coordinator.mjs')).href);
      expect([undefined, NaN, 400, 3000].map(resolveLedgerBudgetMs)).toEqual([1500, 1500, 1500, 1500]);
      expect([4000, 5000, 6000, 60000].map(resolveLedgerBudgetMs)).toEqual([2500, 3000, 3000, 8000]); expect(resolveLedgerBudgetMs(10000)).toBe(7000);
      const gate = fs.readFileSync(path.join(TEMPLATE, 'hooks/completion-gate.sh'), 'utf8');
      const wrapperMs = Number(gate.match(/UKIT_HOOK_DEADLINE_MS:-(\d+)\}" node "\$SCRIPT"/)[1]);
      expect(resolveLedgerBudgetMs(wrapperMs)).toBeGreaterThan(1500);
      // wrapper killer (deadline + 1500ms) must land well inside the chain runner's slot for this hook: a runner
      // timeout of the wrapper is a silent release, so keep >= 4s for bash start-up, staging and the decision write
      const settingsText = fs.readFileSync(path.join(TEMPLATE, 'settings.json'), 'utf8');
      const slotMs = Number(settingsText.match(/completion-gate\.sh\\":(\d+)/)[1]) * 1000;
      expect(slotMs - (wrapperMs + 1500)).toBeGreaterThanOrEqual(4000);
      // ...and the slot stays under the host's own Stop timeout
      const stop = JSON.parse(settingsText).hooks.Stop[0].hooks[0];
      expect(slotMs).toBeLessThan(stop.timeout * 1000);
    });

    it('an evaluator that crashes keeps the generic infrastructure text', () => {
      const d = run('process.exit(3);\n');
      expect(d.decision).toBe('block');
      expect(d.reason).toMatch(/completion evaluator failed/);
      expect(d.reason).not.toMatch(/ran out of time/);
    }, 30_000);
  });
});

describe('one Stop evaluation never repeats a git probe', () => {
  let repo; let root; let shimDir; let log; let env;
  const SESSION = 'memo';
  beforeEach(async () => {
    repo = makeGitRepo('ukit-eval-memo-');
    root = repo.root;
    fs.mkdirSync(path.join(root, 'src'));
    repo.commitFile('src/a.js', 'export const a = 1;\n', 'init');
    fs.cpSync(TEMPLATE, path.join(root, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(root, '.git/info/exclude'), '.claude/\n.ukit/\n');
    shimDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-git-shim-'));
    log = path.join(shimDir, 'calls.log');
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(shimDir, 'git'), `#!/bin/sh\nprintf '%s\\n' "$PWD :: $*" >> "${log}"\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
    env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    spawnSync('bash', [path.join(root, '.claude/hooks/skill-router.sh')], { cwd: root, env, encoding: 'utf8',
      input: JSON.stringify({ session_id: SESSION, hook_event_name: 'UserPromptSubmit', prompt: 'Sửa hàm a trong src/a.js rồi chạy test' }) });
  });
  afterEach(() => { repo.cleanup(); fs.rmSync(shimDir, { recursive: true, force: true }); });
  const receipt = async (tool_name, tool_input) => {
    const { recordExecutionReceipt } = await import(pathToFileURL(path.join(root, '.claude/ukit/runtime/execution-ledger.mjs')).href);
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
      payload: { hook_event_name: 'PostToolUse', tool_name, session_id: SESSION, tool_input, tool_output: { output: 'ok', exitCode: 0 } } });
  };
  const evaluate = () => {
    fs.writeFileSync(log, '');
    const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/execution-ledger.mjs'), '--evaluate-stop'], {
      cwd: root, env: { ...env, PATH: `${shimDir}${path.delimiter}${process.env.PATH}` },
      input: JSON.stringify({ session_id: SESSION, hook_event_name: 'Stop' }), encoding: 'utf8', timeout: 20_000 });
    const calls = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
    let decision = {};
    try { decision = JSON.parse(String(r.stdout).trim().split('\n')[0] || '{}'); } catch { /* no line = allow */ }
    return { status: r.status, decision, calls };
  };

  it('verdicts are unchanged (block without evidence, allow with it, block again when stale) and probes are unique', async () => {
    const empty = evaluate();
    expect(empty.decision.decision).toBe('block');
    expect(empty.decision.reason).toMatch(/write-evidence/);

    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 2;\n');
    await receipt('Edit', { file_path: path.join(root, 'src/a.js') });
    await receipt('Bash', { command: 'npx vitest run tests/a.test.js' });
    const done = evaluate();
    expect(done.status).toBe(0);
    expect(done.decision.decision).not.toBe('block');
    expect(done.calls.length).toBeGreaterThan(0); // the shim really observed the evaluator
    const repeated = done.calls.filter((c, i) => done.calls.indexOf(c) !== i);
    expect(repeated).toEqual([]);

    // A fresh evaluation re-reads git: the memo never outlives its process.
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 3;\n');
    repo.git(['add', '-A']); repo.git(['commit', '-q', '-m', 'more source']);
    const stale = evaluate();
    expect(stale.decision.decision).toBe('block');
  }, 60_000);
});

// C7 (C42, SPEC §FR-005): the chain failure taxonomy maps every failure kind onto
// the single-command `--emit-verdict` contract, but only the plain exit-2/killed
// cases were pinned. The three unpinned surfaces are:
//   - `output-overflow` on a fail-closed gate (the truncated capture must never
//     leave the process, and the gate must still fail CLOSED),
//   - `budget-exhausted` mid-chain with a fail-closed gate still unrun,
//   - `signal` death of a fail-closed script (classification + exit 2).
// The two fail-OPEN edges keep the posture honest: a signal-killed or overflowed
// ADVISORY script must not block the tool call.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');

// A decision-shaped marker. If a truncated capture were replayed it would read
// as the verdict, so its absence from stdout is the real assertion.
const MARKER_JSON =
  '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"overflow probe"}}';
// MAX_BUFFER_BYTES in the runner is 2 MiB — overflow well past it.
const OVERFLOW_BYTES = 3 * 1024 * 1024;

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'chain-surface-'));
}

function writeScript(dir, name, body) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return p;
}

function runRunner(args, { input = '{}' } = {}) {
  return spawnSync('node', [RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 90000,
    env: process.env,
  });
}

// Marker FIRST, then a flood past the capture bound: the retained (truncated)
// buffer begins with the marker, which is exactly what must not leak.
function overflowBody() {
  return `printf '%s' '${MARKER_JSON}'\nhead -c ${OVERFLOW_BYTES} /dev/zero | tr '\\0' 'x'`;
}

// SIGKILL the caller's own process group. The runner spawns chain children
// detached as group leaders, so this mimics an externally SIGKILLed hook.
const SELF_GROUP_KILL = 'kill -9 0';

// A step that overruns its own `:N` deadline and then, on the runner's SIGTERM,
// exits 0 after a delay long enough to put the CHAIN past its total budget. The
// next step therefore starts with no budget left — the exact mid-chain
// `budget-exhausted` surface, reached without any kill being recorded.
const BUDGET_SPENDER = "trap 'sleep 0.25; exit 0' TERM\nsleep 30";

describe('hook-chain-runner failure surfaces (C7)', () => {
  it('output-overflow on a fail-closed gate exits 2 and never leaks the truncated capture', () => {
    const dir = tmpDir();
    const gate = writeScript(dir, 'protect-files.sh', overflowBody());
    const res = runRunner(['--emit-verdict', '{}', `${gate}:10`]);
    expect(res.status).toBe(2);
    expect(res.stdout).toBe('');
    expect(res.stdout).not.toContain('hookSpecificOutput');
    expect(res.stderr).toContain('protect-files.sh');
    expect(res.stderr).toContain('output-overflow');
  });

  it('budget-exhausted mid-chain with a fail-closed gate unrun exits 2', () => {
    const dir = tmpDir();
    const probe = path.join(dir, 'gate-ran.txt');
    const spender = writeScript(dir, 'auto-prune-bash.sh', BUDGET_SPENDER);
    const mid = writeScript(dir, 'skill-router.sh', 'echo mid-ran >&2');
    const gate = writeScript(dir, 'context-hardcap-gate.sh', `echo gate-ran >&2; echo ran > ${probe}`);
    const args = ['{}', `${spender}:1`, `${mid}:0.01`, `${gate}:0.01`];

    const res = runRunner(['--emit-verdict', ...args]);
    expect(res.status).toBe(2);
    // The unrun gate is named as the reason the chain failed closed...
    expect(res.stderr).toContain('broke before fail-closed gate');
    expect(res.stderr).toContain('context-hardcap-gate.sh');
    // ...and it genuinely never executed (its side effect never happened).
    expect(fs.existsSync(probe)).toBe(false);

    // Bridge mode exposes the per-script classification the verdict only implies.
    const out = JSON.parse(runRunner(args).stdout);
    expect(out.budgetExhausted).toBe(true);
    expect(out.skippedFailClosed).toBe(true);
    expect(out.results.map((r) => r.scriptName)).toEqual(['auto-prune-bash.sh', 'skill-router.sh']);
    expect(out.results[1].failureKind).toBe('budget-exhausted');
  });

  it('a real exit-2 block mid-chain surfaces its own reason, not "chain broke"', () => {
    const dir = tmpDir();
    const probe = path.join(dir, 'gate-ran.txt');
    // handoff-model-guard shape: exit 2 + systemMessage on stdout, no decision JSON.
    const blocker = writeScript(
      dir,
      'handoff-model-guard.sh',
      `echo 'BLOCKED (handoff model-tier guard): PLANNER_MODEL missing' >&2
echo '{"systemMessage":"guard refused: PLANNER_MODEL missing"}'
exit 2`,
    );
    const gate = writeScript(dir, 'context-hardcap-gate.sh', `echo ran > ${probe}`);
    const args = ['{}', `${blocker}:8`, `${gate}:8`];

    const res = runRunner(['--emit-verdict', ...args]);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('PLANNER_MODEL missing');
    expect(res.stderr).not.toContain('broke before fail-closed gate');
    expect(res.stdout).toContain('guard refused');
    // The block is the verdict: later gates stay unrun.
    expect(fs.existsSync(probe)).toBe(false);

    const out = JSON.parse(runRunner(args).stdout);
    expect(out.skippedFailClosed).toBe(false);
  });

  it('signal death of a fail-closed script is classified and exits 2', () => {
    const dir = tmpDir();
    const gate = writeScript(dir, 'protect-files.sh', SELF_GROUP_KILL);
    const res = runRunner(['--emit-verdict', '{}', `${gate}:8`]);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('protect-files.sh');
    expect(res.stderr).toMatch(/signal|timeout/);

    const bridge = runRunner(['{}', `${gate}:8`]);
    const out = JSON.parse(bridge.stdout);
    expect(['signal', 'timeout']).toContain(out.results[0].failureKind);
    expect(out.results[0].killed).toBe(true);
  });

  it('a signal-killed ADVISORY script still fails open (exit 0)', () => {
    const dir = tmpDir();
    const advisory = writeScript(dir, 'skill-router.sh', SELF_GROUP_KILL);
    const res = runRunner(['--emit-verdict', '{}', `${advisory}:8`]);
    expect(res.status).toBe(0);
  });

  it('an overflowed ADVISORY script exits 0 and its capture is dropped', () => {
    const dir = tmpDir();
    const advisory = writeScript(dir, 'skill-router.sh', overflowBody());
    const res = runRunner(['--emit-verdict', '{}', `${advisory}:10`]);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
    expect(res.stdout).not.toContain('hookSpecificOutput');
  });

  it('the taxonomy still names every failure kind the tests rely on', () => {
    // Pins the DECLARED kinds, not wording: the taxonomy block is the contract
    // these tests (and every downstream consumer) read kinds from, so a rename
    // or a dropped kind must fail here. Each entry is `'<kind>' — <meaning>`.
    const source = fs.readFileSync(RUNNER, 'utf8');
    const declared = new Set(
      [...source.matchAll(/^\s*\/\/\s*'([a-z][a-z-]+)'\s+—/gm)].map((m) => m[1]),
    );
    for (const kind of [
      'ok',
      'exit-code',
      'output-overflow',
      'timeout',
      'signal',
      'error',
      'budget-exhausted',
    ]) {
      expect(declared.has(kind), `taxonomy no longer declares '${kind}'`).toBe(true);
    }
  });
});

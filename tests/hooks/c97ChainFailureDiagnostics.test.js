// C97 (SPEC §FR-002): the runner's `--emit-verdict` skippedFailClosed branch
// named the unrun fail-closed gates but dropped the triggering step's
// already-captured diagnostic entirely, so an exit-1 gate's cause never
// reached the operator. These tests pin the repaired provenance WITHOUT
// weakening the fail-closed posture: exit 2 stays, decision/real-block
// priority stays, output-overflow captures never leave the process, prior
// stdout is never turned into a two-document stream, and the synthetic
// budget-exhausted result is labelled unattempted (that script never
// launched) instead of crashed.
//
// Fixture honesty: every chain below is a SYNTHETIC bash fixture spawned by
// the runner in a temporary directory. None of these runs are a live
// Claude Code / Codex / omp host smoke; they exercise the runner CLI only.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEMPLATE_RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const ACTIVE_RUNNER = path.join(ROOT, '.claude/ukit/runtime/hook-chain-runner.mjs');

// Unique cause string: counting its occurrences pins "replayed once".
const CAUSE = 'U-CAUSE-C97-002 stale anchor "<spec §001>" unique-9f31';
// MAX_BUFFER_BYTES in the runner is 2 MiB — flood well past it.
const OVERFLOW_BYTES = 3 * 1024 * 1024;
// Overflow capture probe: written to BOTH child streams before the flood. If
// any truncated capture were replayed it would surface here.
const CAPTURE_MARKER = 'C97-OVERFLOW-CAPTURE-MARKER';
// FR-002 bound for the replayed cause excerpt.
const CAUSE_EXCERPT_MAX_BYTES = 4096;

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'c97-chain-diag-'));
}

function writeScript(dir, name, body) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return p;
}

function runRunner(args, { input = '{}' } = {}) {
  return spawnSync('node', [TEMPLATE_RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 90000,
    env: process.env,
  });
}

function countSubstrings(haystack, needle) {
  return haystack.split(needle).length - 1;
}

// Marker FIRST on each stream, then a flood past the capture bound: the
// retained (truncated) buffers begin with the marker, which is exactly what
// must never be disclosed.
function overflowBody() {
  return `printf '%s' '${CAPTURE_MARKER}' >&2\nprintf '%s' '${CAPTURE_MARKER}'\nhead -c ${OVERFLOW_BYTES} /dev/zero | tr '\\0' 'x'`;
}

describe('hook-chain-runner skippedFailClosed provenance (C97-002)', () => {
  it('happy: successful chain exits 0, original stdout retained, no chain-failure message', () => {
    const dir = tmpDir();
    const first = writeScript(dir, 'skill-router.sh', "echo 'router context'");
    const gate = writeScript(dir, 'context-hardcap-gate.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', `${first}:8`, `${gate}:8`]);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('router context\n');
    expect(res.stderr).not.toContain('chain broke');
    expect(res.stdout).not.toContain('systemMessage');
  });

  it('regression: exit-1 gate before a later gate exits 2 with cause once, step/kind/gates named, gate unrun', () => {
    const dir = tmpDir();
    const probe = path.join(dir, 'gate-ran.txt');
    const guard = writeScript(dir, 'stale-spec-guard.sh', `printf '%s\\n' '${CAUSE}' >&2\nexit 1`);
    const gate = writeScript(dir, 'context-hardcap-gate.sh', `echo ran > ${probe}`);
    const res = runRunner(['--emit-verdict', '{}', `${guard}:8`, `${gate}:8`]);
    expect(res.status).toBe(2);
    // The original unique cause reaches the operator exactly once.
    expect(countSubstrings(res.stderr, CAUSE)).toBe(1);
    expect(res.stderr).toContain('stale-spec-guard.sh');
    expect(res.stderr).toContain('exit-code');
    expect(res.stderr).toContain('attempted step');
    expect(res.stderr).toContain('broke before fail-closed gate');
    expect(res.stderr).toContain('context-hardcap-gate.sh');
    // The skipped gate genuinely never executed.
    expect(fs.existsSync(probe)).toBe(false);
    // Otherwise-empty stdout: exactly one parseable JSON document naming
    // step/kind/gates, never the raw cause.
    const doc = JSON.parse(res.stdout);
    expect(doc.systemMessage).toContain('stale-spec-guard.sh');
    expect(doc.systemMessage).toContain('exit-code');
    expect(doc.systemMessage).toContain('context-hardcap-gate.sh');
    expect(res.stdout.includes(CAUSE)).toBe(false);
  });

  it('empty edge: failure without stdout/cause emits exactly one generic systemMessage, no undefined', () => {
    const dir = tmpDir();
    const guard = writeScript(dir, 'stale-spec-guard.sh', 'exit 1');
    const gate = writeScript(dir, 'context-hardcap-gate.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', `${guard}:8`, `${gate}:8`]);
    expect(res.status).toBe(2);
    // Parsing the WHOLE stdout proves it is exactly one JSON document.
    const doc = JSON.parse(res.stdout);
    expect(typeof doc.systemMessage).toBe('string');
    expect(doc.systemMessage).toContain('stale-spec-guard.sh');
    expect(doc.systemMessage).toContain('exit-code');
    expect(doc.systemMessage).toContain('context-hardcap-gate.sh');
    expect(res.stdout + res.stderr).not.toContain('undefined');
  });

  it('security edge: output-overflow before a later gate exits 2 and never discloses the capture', () => {
    const dir = tmpDir();
    const probe = path.join(dir, 'gate-ran.txt');
    const guard = writeScript(dir, 'protect-files.sh', overflowBody());
    const gate = writeScript(dir, 'context-hardcap-gate.sh', `echo ran > ${probe}`);
    const res = runRunner(['--emit-verdict', '{}', `${guard}:10`, `${gate}:8`]);
    expect(res.status).toBe(2);
    expect(res.stdout).not.toContain(CAPTURE_MARKER);
    expect(res.stderr).not.toContain(CAPTURE_MARKER);
    expect(res.stdout).not.toContain('hookSpecificOutput');
    // Generic step/kind provenance only — no capture content anywhere.
    expect(res.stderr).toContain('protect-files.sh');
    expect(res.stderr).toContain('output-overflow');
    expect(fs.existsSync(probe)).toBe(false);
  });

  it('boundary edge: multibyte stderr excerpt is bounded to 4096 UTF-8 bytes with an explicit marker', () => {
    const dir = tmpDir();
    // 3000 × '漢' = 9000 UTF-8 bytes on STDERR, no trailing newline: far past
    // the bound, and every cut position except a code-point boundary would be
    // invalid UTF-8.
    const guard = writeScript(dir, 'stale-spec-guard.sh', "printf '漢%.0s' {1..3000} >&2\nexit 1");
    const gate = writeScript(dir, 'context-hardcap-gate.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', `${guard}:8`, `${gate}:8`]);
    expect(res.status).toBe(2);
    const excerptLine = res.stderr.split('\n').find((line) => /^漢+$/.test(line));
    expect(excerptLine).toBeTruthy();
    const excerptBytes = Buffer.byteLength(excerptLine, 'utf8');
    expect(excerptBytes).toBeLessThanOrEqual(CAUSE_EXCERPT_MAX_BYTES);
    expect(excerptBytes).toBeGreaterThan(4000);
    expect(res.stderr).toContain('truncated');
    // A mid-code-point cut would decode to U+FFFD here.
    expect(res.stderr).not.toContain('�');
  });

  it('regression: a real exit-2 block keeps its own reason and short-circuits (no chain-broke substitution)', () => {
    const dir = tmpDir();
    const probe = path.join(dir, 'gate-ran.txt');
    const blocker = writeScript(
      dir,
      'handoff-model-guard.sh',
      `echo 'BLOCKED (handoff model-tier guard): PLANNER_MODEL missing' >&2
echo '{"systemMessage":"guard refused: PLANNER_MODEL missing"}'
exit 2`,
    );
    const gate = writeScript(dir, 'context-hardcap-gate.sh', `echo ran > ${probe}`);
    const res = runRunner(['--emit-verdict', '{}', `${blocker}:8`, `${gate}:8`]);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('PLANNER_MODEL missing');
    expect(res.stderr).not.toContain('broke before fail-closed gate');
    expect(res.stdout).toContain('guard refused');
    expect(fs.existsSync(probe)).toBe(false);
  });

  it('regression: a deny decision owns the verdict — original reason kept, no extra JSON document', () => {
    const dir = tmpDir();
    const probe = path.join(dir, 'gate-ran.txt');
    const deny = writeScript(
      dir,
      'protect-files.sh',
      `printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"protect-files deny reason"}}'\nexit 0`,
    );
    const gate = writeScript(dir, 'context-hardcap-gate.sh', `echo ran > ${probe}`);
    const res = runRunner(['--emit-verdict', '{}', `${deny}:8`, `${gate}:8`]);
    expect(res.status).toBe(0);
    const doc = JSON.parse(res.stdout);
    expect(doc.hookSpecificOutput.permissionDecisionReason).toBe('protect-files deny reason');
    expect(res.stderr).not.toContain('broke before fail-closed gate');
    expect(fs.existsSync(probe)).toBe(false);
  });

  it('integration: prior stdout is not concatenated with the new systemMessage JSON', () => {
    const dir = tmpDir();
    const context = writeScript(dir, 'skill-router.sh', "echo 'C97-CONTEXT-STDOUT'");
    const guard = writeScript(dir, 'stale-spec-guard.sh', 'exit 1');
    const gate = writeScript(dir, 'context-hardcap-gate.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', `${context}:8`, `${guard}:8`, `${gate}:8`]);
    expect(res.status).toBe(2);
    expect(res.stdout).toBe('C97-CONTEXT-STDOUT\n');
    expect(res.stdout).not.toContain('systemMessage');
  });

  it('integration: bridge envelope unchanged and runner twins byte-identical', () => {
    const dir = tmpDir();
    const guard = writeScript(dir, 'stale-spec-guard.sh', 'exit 1');
    const gate = writeScript(dir, 'context-hardcap-gate.sh', 'exit 0');
    const out = JSON.parse(runRunner(['{}', `${guard}:8`, `${gate}:8`]).stdout);
    expect(Object.keys(out).sort()).toEqual(
      ['budgetExhausted', 'budgetMs', 'elapsedMs', 'results', 'skippedFailClosed'],
    );
    expect(out.skippedFailClosed).toBe(true);
    expect(out.results.map((r) => r.scriptName)).toEqual(['stale-spec-guard.sh']);
    expect(out.results[0].failureKind).toBe('exit-code');
    // Byte parity is the twins contract (also verified via cmp in the task).
    expect(fs.readFileSync(TEMPLATE_RUNNER).equals(fs.readFileSync(ACTIVE_RUNNER))).toBe(true);
  });

  it('budget edge: budget spent before the first launch names the synthetic step unattempted, gate unrun, bridge result preserved', () => {
    const dir = tmpDir();
    const probeStep = path.join(dir, 'step-ran.txt');
    const probeGate = path.join(dir, 'gate-ran.txt');
    // `:0.0001` rounds to a 0ms per-step budget; with EVERY step declared the
    // chain total is 0ms, so the loop's first budget check fails before ANY
    // child launches — deterministic, no sleeping-clock race, and no change
    // to production budget defaults (per-step declared fixture arg only).
    const step = writeScript(dir, 'skill-router.sh', `echo ran > ${probeStep}`);
    const gate = writeScript(dir, 'context-hardcap-gate.sh', `echo ran > ${probeGate}`);
    const args = ['{}', `${step}:0.0001`, `${gate}:0.0001`];
    const res = runRunner(['--emit-verdict', ...args]);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('skill-router.sh');
    expect(res.stderr).toContain('budget-exhausted');
    expect(res.stderr).toContain('unattempted');
    expect(res.stderr).toContain('budget exhausted before launch');
    expect(res.stderr).toContain('broke before fail-closed gate');
    expect(res.stderr).toContain('context-hardcap-gate.sh');
    expect(res.stdout + res.stderr).not.toContain('undefined');
    // Neither the scheduled step nor the later gate ever launched.
    expect(fs.existsSync(probeStep)).toBe(false);
    expect(fs.existsSync(probeGate)).toBe(false);
    // Bridge keeps the synthetic result exactly as before: elapsedMs 0 and
    // killed true identify a script that never ran.
    const out = JSON.parse(runRunner(args).stdout);
    expect(out.results[0].scriptName).toBe('skill-router.sh');
    expect(out.results[0].failureKind).toBe('budget-exhausted');
    expect(out.results[0].elapsedMs).toBe(0);
    expect(out.results[0].killed).toBe(true);
    expect(out.budgetExhausted).toBe(true);
    expect(out.skippedFailClosed).toBe(true);
  });
});

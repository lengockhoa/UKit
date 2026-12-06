#!/usr/bin/env node
/**
 * worktree-hook-bypass.test.mjs — TASK-001
 * Worktree early-exit guard for the two node-spawning hooks (skill-router.sh,
 * stale-spec-guard.sh): they must exit 0 immediately when the tool call is scoped
 * to a `.worktrees/task-*` tree, and fail OPEN (fall through to the normal hook
 * path) on any parse problem.
 *
 * Spawns the real .sh files with a PreToolUse JSON payload on stdin, with
 * CLAUDE_PROJECT_DIR pointed at an fs.mkdtempSync sandbox. Per PLAN §7.4, the
 * WHOLE template_project/.claude/ukit/index/ and template_project/.claude/ukit/runtime/
 * trees are copied into each sandbox, so a partial-copy fail-open cannot masquerade
 * as a pass. Plain node:assert/strict script, NOT a vitest spec.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const ROUTER_HOOK = path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const STALE_HOOK = path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'stale-spec-guard.sh');
const PROTECT_HOOK = path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'protect-files.sh');
// v4: stale-spec-guard.sh / protect-files.sh were retired; their .mjs steps run through the
// test-only hook-cli stand-ins (same stdin + CLAUDE_PROJECT_DIR contract, one node process).
const HOOK_CLI_DIR = path.join(worktreeRoot, 'tests', 'helpers', 'hook-cli');
function hookCommand(hookPath) {
  if (fs.existsSync(hookPath)) return ['bash', [hookPath]];
  return ['node', [path.join(HOOK_CLI_DIR, path.basename(hookPath).replace(/\.sh$/, '.mjs'))]];
}
const TEMPLATE_UKIT_INDEX = path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'index');
const TEMPLATE_UKIT_RUNTIME = path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'runtime');

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL - ${name}`);
    console.error(err && err.stack ? err.stack : err);
  }
}

/** Fresh sandbox with the full template .claude/ukit tree copied in (PLAN §7.4). */
function makeSandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-worktree-bypass-'));
  const ukitDir = path.join(root, '.claude', 'ukit');
  fs.cpSync(TEMPLATE_UKIT_INDEX, path.join(ukitDir, 'index'), { recursive: true });
  fs.cpSync(TEMPLATE_UKIT_RUNTIME, path.join(ukitDir, 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
  fs.copyFileSync(path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'stale-spec-guard.mjs'), path.join(root, '.claude', 'hooks', 'stale-spec-guard.mjs'));
  return root;
}

function runHook(hookPath, input, cwd) {
  const result = spawnSync(...hookCommand(hookPath), {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    input,
    encoding: 'utf8',
    timeout: 30000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function runHookJson(hookPath, payload, cwd) {
  return runHook(hookPath, JSON.stringify(payload), cwd);
}

function stateFileExists(cwd) {
  return fs.existsSync(path.join(cwd, '.claude', 'ukit', 'skill-router-state.json'));
}

function markerExists(cwd) {
  return fs.existsSync(path.join(cwd, 'marker.txt'));
}

/**
 * Runs the hook with a `node` wrapper on PATH that logs one line per invocation
 * before exec'ing the real node, so we can assert HOW MANY node child processes
 * a run actually spawns (fix-round-1 perf regression: the worktree guard must not
 * spawn node when the payload carries no ".worktrees/" substring at all).
 */
function countNodeInvocations(hookPath, payload, cwd) {
  const realNode = process.execPath;
  const binDir = path.join(cwd, '.node-call-bin');
  fs.mkdirSync(binDir, { recursive: true });
  const counterFile = path.join(cwd, 'node-call-count.txt');
  const wrapperPath = path.join(binDir, 'node');
  fs.writeFileSync(wrapperPath, [
    '#!/bin/bash',
    `echo x >> "${counterFile}"`,
    `exec "${realNode}" "$@"`,
    '',
  ].join('\n'));
  fs.chmodSync(wrapperPath, 0o755);
  const result = spawnSync(...hookCommand(hookPath), {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, PATH: `${binDir}:${process.env.PATH}` },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 30000,
  });
  const count = fs.existsSync(counterFile)
    ? fs.readFileSync(counterFile, 'utf8').split('\n').filter(Boolean).length
    : 0;
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    count,
    stderr: result.stderr ?? '',
  };
}

/** Replace the copied stale-spec-check.mjs with a stub that drops marker.txt. */
function installStaleSpecStub(cwd) {
  const stubPath = path.join(cwd, '.claude', 'ukit', 'index', 'stale-spec-check.mjs');
  fs.writeFileSync(stubPath, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    "// v4 .mjs step imports this module, then calls runStaleSpecHook only for non-worktree paths.",
    "export async function runStaleSpecHook({ projectRoot }) {",
    "  fs.writeFileSync(path.join(projectRoot || process.cwd(), 'marker.txt'), 'ran');",
    "  return { code: 0, stdout: '', stderr: '' };",
    "}",
    "export const staleSpecLateMessage = () => 'late';",
    "export const staleSpecCrashMessage = () => 'crash';",
    '',
  ].join('\n'));
  return stubPath;
}

// ---------------------------------------------------------------------------
// Cases 1–3: happy path — worktree-scoped calls are skipped (no state file)
// ---------------------------------------------------------------------------
check('1: skips relative worktree Edit path', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Edit', tool_input: { file_path: '.worktrees/task-001/src/foo.js' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(!stateFileExists(cwd), 'state file must NOT be written');
});

check('2: skips absolute worktree Edit path', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Edit', tool_input: { file_path: `${cwd}/.worktrees/task-001/src/foo.js` } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(!stateFileExists(cwd), 'state file must NOT be written');
});

check('3: skips Bash call that cds into a worktree', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Bash', tool_input: { command: 'cd .worktrees/task-001 && yarn test' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(!stateFileExists(cwd), 'state file must NOT be written');
});

// ---------------------------------------------------------------------------
// Cases 4b–4d: the Read|Grep|Glob matcher is actually covered
// ---------------------------------------------------------------------------
check('4b: skips a Read scoped to a worktree', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Read', tool_input: { file_path: '.worktrees/task-001/src/foo.js' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(!stateFileExists(cwd), 'state file must NOT be written');
});

check('4c: skips a Grep whose search root is a worktree', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Grep', tool_input: { pattern: 'foo', path: '.worktrees/task-001/src' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(!stateFileExists(cwd), 'state file must NOT be written');
});

check('4d: skips a Glob whose search root is a worktree', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Glob', tool_input: { pattern: '**/*.js', path: '.worktrees/task-001' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(!stateFileExists(cwd), 'state file must NOT be written');
});

// ---------------------------------------------------------------------------
// Cases 4, 4e, 6, 7: controls — the guard did not disable the hook wholesale
// ---------------------------------------------------------------------------
check('4: still routes normally for a non-worktree path', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Edit', tool_input: { file_path: 'src/foo.js' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(stateFileExists(cwd), 'state file MUST be written');
});

check('4e: still routes a Grep in the main tree', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Grep', tool_input: { pattern: 'foo', path: 'src' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(stateFileExists(cwd), 'state file MUST be written');
});

check('6: filename containing .worktrees is not skipped', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Edit', tool_input: { file_path: 'docs/notes-about-.worktrees.md' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(stateFileExists(cwd), 'state file MUST be written');
});

check('7: directory suffixed with .worktrees is not skipped', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Edit', tool_input: { file_path: 'docs/about-.worktrees/readme.md' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(stateFileExists(cwd), 'state file MUST be written');
});

// ---------------------------------------------------------------------------
// Case 5 + 8a–8c: fail-open edges — guard survives and falls THROUGH
// ---------------------------------------------------------------------------
check('5: guard survives empty stdin', () => {
  const cwd = makeSandbox();
  const res = runHook(ROUTER_HOOK, '', cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.doesNotMatch(res.stderr, /line \d+:/, 'no bash syntax error');
  assert.doesNotMatch(res.stderr, /at Object|at Module|\.js:\d+:\d+/, 'no node stack trace');
});

check('8a: truncated stdin still reaches the normal path', () => {
  const cwd = makeSandbox();
  const res = runHook(ROUTER_HOOK, '{"tool_name":"Edit","tool_in', cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(stateFileExists(cwd), 'state file MUST be written (guard fell through)');
});

check('8b: file_path: null still reaches the normal path', () => {
  const cwd = makeSandbox();
  const res = runHookJson(ROUTER_HOOK, { tool_name: 'Edit', tool_input: { file_path: null } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(stateFileExists(cwd), 'state file MUST be written');
});

check('8c: absent tool_input and a Grep pattern mentioning .worktrees both reach the normal path', () => {
  {
    const cwd = makeSandbox();
    const res = runHookJson(ROUTER_HOOK, { tool_name: 'Edit' }, cwd);
    assert.equal(res.status, 0, `stderr=${res.stderr}`);
    assert.ok(stateFileExists(cwd), 'state file MUST be written for absent tool_input');
  }
  {
    const cwd = makeSandbox();
    const res = runHookJson(ROUTER_HOOK, { tool_name: 'Grep', tool_input: { pattern: '.worktrees/', path: 'src' } }, cwd);
    assert.equal(res.status, 0, `stderr=${res.stderr}`);
    assert.ok(stateFileExists(cwd), 'state file MUST be written — the guard must never read `pattern`');
  }
});

// ---------------------------------------------------------------------------
// Case 9: protect-files.sh stays active inside worktrees (PLAN §3 D1)
// ---------------------------------------------------------------------------
check('9: protect-files.sh still blocks protected targets (.git internals) inside a worktree (node_modules is no longer protected in v4)', () => {
  const cwd = makeSandbox();
  const res = runHookJson(PROTECT_HOOK, { tool_name: 'Write', tool_input: { file_path: '.worktrees/task-001/.git/config' } }, cwd);
  // TASK-223 exit matrix: direct host exits 0 with a `deny` permissionDecision
  // on stdout (non-zero would discard it); the omp chain-runner lane exits 2
  // with `ask`. Both lanes must still print BLOCKED on stderr.
  assert.equal(res.status, 0, `expected exit 0 on the direct host, got ${res.status}, stderr=${res.stderr}`);
  assert.match(res.stderr, /BLOCKED/);
  const decision = JSON.parse(res.stdout.trim().split('\n').find((l) => l.includes('permissionDecision')) || '{}');
  assert.equal(decision?.hookSpecificOutput?.permissionDecision, 'deny',
    `direct host must emit deny (ask auto-approves under bypassPermissions); got ${res.stdout}`);

  // Chain lane: UKIT_HOOK_CHAIN_RUNNER set → exit 2 with `ask`.
  const chained = spawnSync(...hookCommand(PROTECT_HOOK), {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, UKIT_HOOK_CHAIN_RUNNER: '1' },
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: '.worktrees/task-001/.git/config' } }),
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(chained.status, 2, `chain-runner lane must exit 2, got ${chained.status}, stderr=${chained.stderr}`);
  assert.match(chained.stderr, /BLOCKED/);
});

// ---------------------------------------------------------------------------
// Case 12: fix-round-1 perf regression (reviewer "important" finding) — the
// worktree guard must not spawn node at all when the payload has no
// ".worktrees/" substring, so the common main-tree path pays no extra cost.
// ---------------------------------------------------------------------------
check('12: skill-router guard spawns no extra node process for a non-worktree payload', () => {
  const cwd = makeSandbox();
  const res = countNodeInvocations(ROUTER_HOOK, { tool_name: 'Edit', tool_input: { file_path: 'src/foo.js' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  // Normal (non-worktree) path spawns node twice regardless of this guard: the
  // main router heredoc, then the advisory telemetry finish marker (TASK-019).
  // The compact-threshold spawn is skipped for tool payloads (they carry
  // tool_name). A guard that spawns node unconditionally adds a THIRD call.
  assert.equal(res.count, 2, `expected exactly 2 node invocations (router + telemetry finish, no guard spawn), got ${res.count} — guard is spawning node unconditionally again`);
});

// ---------------------------------------------------------------------------
// Cases 10–11: stale-spec-guard — same guard, stub proves invocation
// ---------------------------------------------------------------------------
check('10: stale-spec-guard skips worktree Edit path', () => {
  const cwd = makeSandbox();
  installStaleSpecStub(cwd);
  const res = runHookJson(STALE_HOOK, { tool_name: 'Edit', tool_input: { file_path: '.worktrees/task-001/src/foo.js' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(!markerExists(cwd), 'stale-spec-check.mjs must NOT be invoked');
});

check('11: stale-spec-guard still runs for a normal path', () => {
  const cwd = makeSandbox();
  installStaleSpecStub(cwd);
  const res = runHookJson(STALE_HOOK, { tool_name: 'Edit', tool_input: { file_path: 'src/foo.js' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.ok(markerExists(cwd), 'stale-spec-check.mjs MUST be invoked');
});

check('13: stale-spec-guard spawns no extra node process for a non-worktree payload', () => {
  const cwd = makeSandbox();
  installStaleSpecStub(cwd);
  const res = countNodeInvocations(STALE_HOOK, { tool_name: 'Edit', tool_input: { file_path: 'src/foo.js' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  // v4 .mjs step: the guard and stale-spec-check run in-process, so the only node process is the
  // launcher itself. Any extra spawn (guard or check as a child) would raise the count above 1.
  assert.equal(res.count, 1, `expected exactly 1 node invocation (in-process guard + check), got ${res.count}`);
});

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('worktree-hook-bypass OK');

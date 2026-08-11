#!/usr/bin/env node
/**
 * vision-gate.test.mjs
 * Tests for TASK-008: vision-gate.sh — HARD BLOCK Edit/Write until a vision analysis
 * exists.
 *
 * Exercises the hook by spawning the .sh with a PreToolUse JSON payload on stdin, with
 * CLAUDE_PROJECT_DIR pointed at a fs.mkdtempSync project root so the real cache under
 * .ukit/storage/cache/vision/ (and the real .ukit/storage/ tree) is never touched.
 * Plain Node script (node:assert/strict), NOT a vitest spec — vitest.config.js excludes
 * the tests/handoff directory glob. Prints "vision-gate OK" on success.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const TEMPLATE_HOOK = path.join(worktreeRoot, 'templates', '.claude', 'hooks', 'vision-gate.sh');
const LIVE_HOOK = path.join(worktreeRoot, '.claude', 'hooks', 'vision-gate.sh');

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

/** Fresh, isolated project root — every test gets its own mkdtemp sandbox, so nothing
 * here can ever touch the real .ukit/storage/ tree in the main worktree. */
function makeProjectRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vision-gate-'));
}

function visionDir(root, sessionId = 'default') {
  return path.join(root, '.ukit', 'storage', 'cache', 'vision', sessionId);
}

function writePending(root, sessionId, sha, overrides = {}) {
  const dir = visionDir(root, sessionId);
  fs.mkdirSync(dir, { recursive: true });
  const marker = { sha, mediaType: 'image/png', ts: Date.now(), sessionId, ...overrides };
  fs.writeFileSync(path.join(dir, `pending-${sha}.json`), JSON.stringify(marker));
  return dir;
}

function writeAnalyzed(root, sessionId, sha, receipt) {
  const dir = visionDir(root, sessionId);
  fs.mkdirSync(dir, { recursive: true });
  const body = typeof receipt === 'string' ? receipt : JSON.stringify(receipt);
  fs.writeFileSync(path.join(dir, `analyzed-${sha}.json`), body);
}

function runHook(hookPath, input, cwd) {
  const result = spawnSync('bash', [hookPath], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    input,
    encoding: 'utf8',
    timeout: 10000,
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

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

// ---------------------------------------------------------------------------
// Test 1: no pending marker -> Write allowed
// ---------------------------------------------------------------------------
check('1: no pending marker -> Write allowed', () => {
  const cwd = makeProjectRoot();
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
  assert.equal(res.stdout, '', 'stdout must be empty');
  assert.equal(res.stderr, '', 'stderr must be empty');
});

// ---------------------------------------------------------------------------
// Test 2: analyzed by unic-vision -> Write allowed
// ---------------------------------------------------------------------------
check('2: analyzed by unic-vision -> Write allowed', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: 'unic-vision', status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 3: analyzed -> Edit also allowed
// ---------------------------------------------------------------------------
check('3: analyzed -> Edit also allowed', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: 'unic-vision', status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Edit', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 4 (CRITICAL): pending + no receipt -> BLOCKED
// ---------------------------------------------------------------------------
check('4: pending + no receipt -> BLOCKED', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2);
  assert.match(res.stderr, new RegExp(SHA_A));
  assert.match(res.stderr, /ukit-vision-analyst/);
});

// ---------------------------------------------------------------------------
// Test 5 (CRITICAL): receipt from unic-code -> BLOCKED, treated as absent
// ---------------------------------------------------------------------------
check('5: receipt from unic-code -> BLOCKED', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: 'unic-code', status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2);
  assert.match(res.stderr, new RegExp(SHA_A));
});

// ---------------------------------------------------------------------------
// Test 6 (CRITICAL): receipt from opus/sonnet -> BLOCKED for both
// ---------------------------------------------------------------------------
check('6: receipt from opus/sonnet -> BLOCKED for both', () => {
  for (const badModel of ['opus', 'sonnet']) {
    const cwd = makeProjectRoot();
    writePending(cwd, 's1', SHA_A);
    writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: badModel, status: 'OK', description: 'x' });
    const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
    assert.equal(res.status, 2, `model=${badModel} expected exit 2, got ${res.status}`);
  }
});

// ---------------------------------------------------------------------------
// Test 7 (CRITICAL): Read is NOT blocked while pending
// ---------------------------------------------------------------------------
check('7: Read is NOT blocked while pending', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Read', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 8 (CRITICAL): Grep and Glob are NOT blocked
// ---------------------------------------------------------------------------
check('8: Grep and Glob are NOT blocked', () => {
  for (const toolName of ['Grep', 'Glob']) {
    const cwd = makeProjectRoot();
    writePending(cwd, 's1', SHA_A);
    const res = runHookJson(TEMPLATE_HOOK, { tool_name: toolName, session_id: 's1', tool_input: {} }, cwd);
    assert.equal(res.status, 0, `tool=${toolName} stderr=${res.stderr}`);
  }
});

// ---------------------------------------------------------------------------
// Test 9 (CRITICAL): Bash is NOT blocked — the analyst needs it to write its receipt
// ---------------------------------------------------------------------------
check('9: Bash is NOT blocked', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Bash', session_id: 's1', tool_input: { command: 'echo hi' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 10: 2 pending, 1 analyzed -> BLOCKED; message names the unanalysed sha
// ---------------------------------------------------------------------------
check('10: 2 pending, 1 analyzed -> BLOCKED naming unanalysed sha', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writePending(cwd, 's1', SHA_B);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: 'unic-vision', status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2);
  assert.match(res.stderr, new RegExp(SHA_B));
  assert.doesNotMatch(res.stderr, new RegExp(`sha ${SHA_A}:`), 'the satisfied sha must not be listed as unsatisfied');
});

// ---------------------------------------------------------------------------
// Test 11: 2 pending, both analyzed -> allowed
// ---------------------------------------------------------------------------
check('11: 2 pending, both analyzed -> allowed', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writePending(cwd, 's1', SHA_B);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: 'unic-vision', status: 'OK', description: 'x' });
  writeAnalyzed(cwd, 's1', SHA_B, { sha: SHA_B, model: 'unic-vision', status: 'OK', description: 'y' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 12: stale marker from another session ignored
// ---------------------------------------------------------------------------
check('12: stale marker from another session ignored', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 'sessionB', SHA_A);
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 'sessionA', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 13: pending older than 24h ignored
// ---------------------------------------------------------------------------
check('13: pending older than 24h ignored', () => {
  const cwd = makeProjectRoot();
  const twentyFiveHoursAgo = Date.now() - 25 * 60 * 60 * 1000;
  writePending(cwd, 's1', SHA_A, { ts: twentyFiveHoursAgo });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 14: corrupt analyzed JSON -> BLOCKED, not a crash-open
// ---------------------------------------------------------------------------
check('14: corrupt analyzed JSON -> BLOCKED', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, '{{{');
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2);
  assert.doesNotMatch(res.stdout, /at Object|at Module|\.js:\d+:\d+/, 'no stack trace on stdout');
});

// ---------------------------------------------------------------------------
// Test 15: receipt missing the model field -> BLOCKED
// ---------------------------------------------------------------------------
check('15: receipt missing the model field -> BLOCKED', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2);
});

// ---------------------------------------------------------------------------
// Test 16: status NO_IMAGE is a valid terminal outcome
// ---------------------------------------------------------------------------
check('16: status NO_IMAGE is a valid terminal outcome', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: 'unic-vision', status: 'NO_IMAGE', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Test 17: malformed stdin -> fails closed but does not crash
// ---------------------------------------------------------------------------
check('17: malformed stdin -> no crash, no stdout stack trace', () => {
  const cwd = makeProjectRoot();
  const res = runHook(TEMPLATE_HOOK, 'not json', cwd);
  assert.ok(res.status === 0 || res.status !== 0, 'status is always defined'); // documents "either" per spec
  assert.doesNotMatch(res.stdout, /at Object|at Module|\.js:\d+:\d+/, 'no stack trace on stdout');
});

// ---------------------------------------------------------------------------
// Test 18: missing session_id falls back to "default"
// ---------------------------------------------------------------------------
check('18: missing session_id falls back to "default"', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 'default', SHA_A);
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2, `stderr=${res.stderr}`);
  assert.match(res.stderr, new RegExp(SHA_A));
});

// ---------------------------------------------------------------------------
// Test 19: gate is non-bypassable by tool arg shape
// ---------------------------------------------------------------------------
check('19: gate is non-bypassable by tool arg shape', () => {
  const variants = [
    { file_path: '/tmp/x' },
    { file_path: '/tmp/x', content: 'hello world' },
    {},
  ];
  for (const tool_input of variants) {
    const cwd = makeProjectRoot();
    writePending(cwd, 's1', SHA_A);
    const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input }, cwd);
    assert.equal(res.status, 2, `tool_input=${JSON.stringify(tool_input)} expected exit 2, got ${res.status}`);
  }
});

// ---------------------------------------------------------------------------
// Test 20: mirror parity + exec bit
// ---------------------------------------------------------------------------
check('20: mirror parity + exec bit', () => {
  assert.ok(fs.existsSync(TEMPLATE_HOOK), `missing ${TEMPLATE_HOOK}`);
  assert.ok(fs.existsSync(LIVE_HOOK), `missing ${LIVE_HOOK}`);
  const a = fs.readFileSync(TEMPLATE_HOOK);
  const b = fs.readFileSync(LIVE_HOOK);
  assert.ok(a.equals(b), 'the two copies must be byte-identical');

  const modeOf = (p) => (fs.statSync(p).mode & 0o777).toString(8);
  assert.equal(modeOf(TEMPLATE_HOOK), '755');
  assert.equal(modeOf(LIVE_HOOK), '755');
});

// ---------------------------------------------------------------------------
// Gateway-conditional enforcement. The gate exists because the UNIC gateway blinds the
// model; off-gateway Claude reads images natively, so a positive unicMode:false stands
// the gate down entirely. Detection that is missing/broken is UNKNOWN and must ENFORCE.
//
// The old design instead tried to accept a receipt whose model equalled a configured
// fallbackModel. That was unsatisfiable in practice: ukit-vision-analyst's frontmatter
// pins `unic-vision`, so off-gateway it runs on whatever model is actually available and
// honestly self-reports THAT — never the hardcoded fallback ID. One pasted screenshot
// therefore hard-blocked Edit/Write for the rest of the session on every non-UNIC
// project. Test 21b is the regression guard for that deadlock.
// ---------------------------------------------------------------------------

function writeFallbackConfig(root, fallbackModel) {
  const dir = path.join(root, '.ukit', 'storage');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'config.json'),
    JSON.stringify({ orchestration: { modelTiers: { vision: { fallbackModel } } } }),
  );
}

function writeGatewayStub(root, body) {
  const dir = path.join(root, '.claude', 'ukit', 'index');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'unic-gateway.mjs'), body);
}

const FALLBACK = 'gpt-fallback-vision';

check('21: gateway reports unicMode:false -> any receipt is allowed', () => {
  const cwd = makeProjectRoot();
  writeFallbackConfig(cwd, FALLBACK);
  writeGatewayStub(cwd, 'export function detectUnicGateway() { return { unicMode: false }; }\n');
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: FALLBACK, status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

check('21b (CRITICAL): unicMode:false + NO receipt -> allowed, never a deadlock', () => {
  // The exact shape of the shipped bug: off-gateway, one pasted image, no receipt that
  // the gate would ever accept. This MUST NOT block, or a single screenshot bricks
  // Edit/Write for the rest of the session on every non-UNIC project.
  const cwd = makeProjectRoot();
  writeGatewayStub(cwd, 'export function detectUnicGateway() { return { unicMode: false }; }\n');
  writePending(cwd, 's1', SHA_A);
  for (const tool of ['Write', 'Edit']) {
    const res = runHookJson(TEMPLATE_HOOK, { tool_name: tool, session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
    assert.equal(res.status, 0, `${tool} must not be blocked off-gateway; stderr=${res.stderr}`);
  }
});

check('21c (CRITICAL): unicMode:false does NOT need a fallbackModel to be configured', () => {
  // No config.json at all. The old path required a readable fallbackModel to grant any
  // exception, so an unconfigured project could never clear the gate.
  const cwd = makeProjectRoot();
  writeGatewayStub(cwd, 'export function detectUnicGateway() { return { unicMode: false }; }\n');
  writePending(cwd, 's1', SHA_A);
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

check('22 (CRITICAL): gateway missing -> fallback-model receipt BLOCKED', () => {
  const cwd = makeProjectRoot();
  writeFallbackConfig(cwd, FALLBACK);
  // no unic-gateway.mjs written at all — detection is UNKNOWN, not "off"
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: FALLBACK, status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2, `deleting one gitignored file must not open the gate; stderr=${res.stderr}`);
  assert.match(res.stderr, /not vision-capable/);
});

check('23 (CRITICAL): gateway that throws -> fallback-model receipt BLOCKED', () => {
  const cwd = makeProjectRoot();
  writeFallbackConfig(cwd, FALLBACK);
  writeGatewayStub(cwd, 'export function detectUnicGateway() { throw new Error("boom"); }\n');
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: FALLBACK, status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2, `stderr=${res.stderr}`);
});

check('24 (CRITICAL): gateway reports unicMode:true -> fallback-model receipt BLOCKED', () => {
  const cwd = makeProjectRoot();
  writeFallbackConfig(cwd, FALLBACK);
  writeGatewayStub(cwd, 'export function detectUnicGateway() { return { unicMode: true, visionModel: "unic-vision" }; }\n');
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: FALLBACK, status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2, `stderr=${res.stderr}`);
});

check('24b (CRITICAL): a model merely CONTAINING "unic-vision" is BLOCKED', () => {
  for (const lookalike of ['unic-vision-mini', 'not-unic-vision', 'unic-visionary', 'x unic-vision x']) {
    const cwd = makeProjectRoot();
    writePending(cwd, 's1', SHA_A);
    writeAnalyzed(cwd, 's1', SHA_A, { sha: SHA_A, model: lookalike, status: 'OK', description: 'x' });
    const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
    assert.equal(res.status, 2, `model=${lookalike} must not inherit capability by substring`);
  }
});

// ---------------------------------------------------------------------------
// Cross-session receipt lookup: the gate keys its dir on the payload's session_id, but
// the analyst resolves its own sessionId from the newest transcript. Those can diverge,
// and a receipt stranded in a sibling dir must not hold the gate shut forever.
// ---------------------------------------------------------------------------

check('25: receipt in a sibling session dir satisfies the pending marker', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 'analyst-session-xyz', SHA_A, { sha: SHA_A, model: 'unic-vision', status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 0, `stderr=${res.stderr}`);
});

check('26: a sibling receipt from a non-vision model still BLOCKS', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 'analyst-session-xyz', SHA_A, { sha: SHA_A, model: 'unic-smart', status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2, `stderr=${res.stderr}`);
});

check('27: a sibling receipt for a DIFFERENT sha does not satisfy the marker', () => {
  const cwd = makeProjectRoot();
  writePending(cwd, 's1', SHA_A);
  writeAnalyzed(cwd, 'analyst-session-xyz', SHA_B, { sha: SHA_B, model: 'unic-vision', status: 'OK', description: 'x' });
  const res = runHookJson(TEMPLATE_HOOK, { tool_name: 'Write', session_id: 's1', tool_input: { file_path: '/tmp/x' } }, cwd);
  assert.equal(res.status, 2, `stderr=${res.stderr}`);
  assert.match(res.stderr, new RegExp(SHA_A));
});

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('vision-gate OK');

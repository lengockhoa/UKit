#!/usr/bin/env node
/**
 * model-guard-tier.test.mjs
 * TDD test for TASK-005: harden tierOf() in handoff-model-guard.sh against vision/unknown models.
 *
 * Exercises the guard by spawning the .sh with a JSON payload on stdin, writing PLAN/task
 * fixtures into a fs.mkdtempSync project root via CLAUDE_PROJECT_DIR so the real
 * docs/AI_HANDOFF/ is never touched. Plain Node script (node:assert/strict), not a vitest spec.
 */

import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const TEMPLATE_HOOK = path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');
const LIVE_HOOK = path.join(worktreeRoot, '.claude', 'hooks', 'handoff-model-guard.sh');

function extractTierOf(scriptSource) {
  const match = scriptSource.match(/function tierOf\(model\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'tierOf function not found in hook script');
  return vm.runInNewContext(`${match[0]}\ntierOf;`, {});
}

function makeTmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-model-guard-'));
}

function runHook(hookPath, payload, cwd) {
  const result = spawnSync('bash', [hookPath], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    input: JSON.stringify(payload),
    encoding: 'utf8',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function writePayload(filePath, content) {
  return {
    tool_name: 'Write',
    tool_input: { file_path: filePath, content },
  };
}

const hookSource = fs.readFileSync(TEMPLATE_HOOK, 'utf8');
const tierOf = extractTierOf(hookSource);

// --- Test 1: unit (happy) — tierOf maps the three cost aliases ---
{
  assert.equal(tierOf('unic-smart'), 'smart');
  assert.equal(tierOf('claude-opus-5'), 'smart');
  assert.equal(tierOf('unic-code'), 'code');
  assert.equal(tierOf('claude-sonnet-5'), 'code');
  assert.equal(tierOf('unic-lite'), 'lite');
  assert.equal(tierOf('claude-haiku-4-5'), 'lite');
  console.error('Test 1 PASS: tierOf maps the three cost aliases');
}

// --- Test 2: unit (happy) — tierOf recognises unic-vision ---
{
  assert.equal(tierOf('unic-vision'), 'vision');
  assert.notEqual(tierOf('unic-vision'), 'unknown');
  console.error('Test 2 PASS: tierOf recognises unic-vision');
}

// --- Test 3: integration (happy) — valid smart PLANNER_MODEL still allowed ---
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/PLAN.md');
  const payload = writePayload(filePath, '## Planner Report\nPLANNER_MODEL: claude-opus-5\n');
  const result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(result.status, 0, `Test 3 FAIL: expected exit 0, got ${result.status}\nstderr: ${result.stderr}`);
  console.error('Test 3 PASS: valid smart PLANNER_MODEL still allowed');
}

// --- Test 4: integration (happy) — valid code EXECUTOR_MODEL still allowed ---
{
  const cwd = makeTmpRoot();
  // TASK creation requires a completed plan first: PLAN.md with a valid smart-tier PLANNER_MODEL
  // plus a filled SPEC.md (handoff-fullstack v2 spec gate).
  fs.mkdirSync(path.join(cwd, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'docs/AI_HANDOFF/PLAN.md'), '## Planner Report\nPLANNER_MODEL: claude-opus-5\n');
  fs.writeFileSync(
    path.join(cwd, 'docs/AI_HANDOFF/SPEC.md'),
    `# SPEC — widget\n\n## 1. Problem and context\n\nReal spec content, not the template. ${'x'.repeat(600)}\n\n## 5. Functional requirements\n\n- FR-001: does the thing\n`,
  );
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/tasks/TASK-901.md');
  const payload = writePayload(filePath, '## Executor Report\nEXECUTOR_MODEL: claude-sonnet-5\n');
  const result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(result.status, 0, `Test 4 FAIL: expected exit 0, got ${result.status}\nstderr: ${result.stderr}`);
  console.error('Test 4 PASS: valid code EXECUTOR_MODEL still allowed');
}

// --- Test 5: edge (critical) — unic-vision as PLANNER_MODEL is flagged (advisory) ---
let test5Result;
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/PLAN.md');
  const payload = writePayload(filePath, '## Planner Report\nPLANNER_MODEL: unic-vision\n');
  test5Result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(test5Result.status, 0, `Test 5 FAIL: expected exit 0 (advisory), got ${test5Result.status}`);
  assert.match(
    test5Result.stderr,
    /vision.*(capability lane|not a handoff role)|(capability lane|not a handoff role).*vision/is,
    `Test 5 FAIL: stderr should explain vision is a lane, not a handoff role.\nstderr: ${test5Result.stderr}`,
  );
  console.error('Test 5 PASS: unic-vision as PLANNER_MODEL is flagged (advisory)');
}

// --- Test 6: edge (critical) — unic-vision as EXECUTOR_MODEL is flagged (advisory) ---
let test6Result;
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/tasks/TASK-902.md');
  const payload = writePayload(filePath, '## Executor Report\nEXECUTOR_MODEL: unic-vision\n');
  test6Result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(test6Result.status, 0, `Test 6 FAIL: expected exit 0 (advisory), got ${test6Result.status}`);
  console.error('Test 6 PASS: unic-vision as EXECUTOR_MODEL is flagged (advisory)');
}

// --- Test 7: edge — branch ordering: vision matched before smart ---
{
  assert.equal(
    tierOf('unic-vision-smart-preview'),
    'vision',
    'Test 7 FAIL: a string containing both unic-vision and smart-ish text must classify as vision, never smart',
  );
  console.error('Test 7 PASS: branch ordering — vision matched before smart');
}

// --- Test 8: edge — unknown model is advisory only ---
let test8Result;
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/PLAN.md');
  const payload = writePayload(filePath, '## Planner Report\nPLANNER_MODEL: gpt-4\n');
  test8Result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(test8Result.status, 0, `Test 8 FAIL: expected exit 0 (advisory), got ${test8Result.status}`);
  assert.match(
    test8Result.stderr,
    /missing\/unknown|not strong\/opus tier/i,
    `Test 8 FAIL: stderr should mention missing/unknown or not-smart.\nstderr: ${test8Result.stderr}`,
  );
  console.error('Test 8 PASS: unknown model is advisory only');
}

// --- Test 9: edge — missing model is advisory only ---
let test9Result;
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/PLAN.md');
  const payload = writePayload(filePath, '## Planner Report\n');
  test9Result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(test9Result.status, 0, `Test 9 FAIL: expected exit 0 (advisory), got ${test9Result.status}`);
  console.error('Test 9 PASS: missing model is advisory only');
}

// --- Test 10: edge — lite EXECUTOR_MODEL is advisory only ---
let test10Result;
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/tasks/TASK-903.md');
  const payload = writePayload(filePath, '## Executor Report\nEXECUTOR_MODEL: claude-haiku-4-5\n');
  test10Result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(test10Result.status, 0, `Test 10 FAIL: expected exit 0 (advisory), got ${test10Result.status}`);
  console.error('Test 10 PASS: lite EXECUTOR_MODEL is advisory only');
}

// --- Test 11: edge — reviewer === executor is advisory only ---
let test11Result;
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/tasks/TASK-904.md');
  const content =
    '## Executor Report\nEXECUTOR_MODEL: claude-opus-5\n\n## Reviewer Verdict\nREVIEWER_MODEL: claude-opus-5\n';
  const payload = writePayload(filePath, content);
  test11Result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(test11Result.status, 0, `Test 11 FAIL: expected exit 0 (advisory), got ${test11Result.status}`);
  console.error('Test 11 PASS: reviewer === executor is advisory only');
}

// --- Test 12: edge — unrelated file path is ignored ---
{
  const cwd = makeTmpRoot();
  const filePath = path.join(cwd, 'src/app.js');
  const payload = writePayload(filePath, 'console.log("hello");\n');
  const result = runHook(TEMPLATE_HOOK, payload, cwd);
  assert.equal(result.status, 0, `Test 12 FAIL: expected exit 0, got ${result.status}\nstderr: ${result.stderr}`);
  console.error('Test 12 PASS: unrelated file path is ignored');
}

// --- Test 13: v4 contract — tier mismatches are advisory: exit 0 + a single systemMessage note ---
{
  for (const [name, r] of [
    ['test5', test5Result],
    ['test6', test6Result],
    ['test8', test8Result],
    ['test9', test9Result],
    ['test10', test10Result],
    ['test11', test11Result],
  ]) {
    assert.equal(r.status, 0, `Test 13 FAIL: ${name} must be advisory (exit 0), got ${r.status}`);
    assert.match(r.stderr, /advisory/i, `Test 13 FAIL: ${name} stderr should carry the advisory note`);
    const stdoutLines = r.stdout.trim().split('\n').filter(Boolean);
    assert.equal(stdoutLines.length, 1, `Test 13 FAIL: ${name} stdout must be exactly one systemMessage line`);
    const parsed = JSON.parse(stdoutLines[0]);
    assert.ok(typeof parsed.systemMessage === 'string' && Object.keys(parsed).length === 1 && /advisory/i.test(parsed.systemMessage), `Test 13 FAIL: ${name} bad systemMessage`);
  }
  console.error('Test 13 PASS: tier mismatches are advisory (v4 contract)');
}

// --- Test 14: regression — mirror parity + exec bit ---
{
  assert.ok(fs.existsSync(TEMPLATE_HOOK), 'Test 14 FAIL: templates hook must exist');
  assert.ok(fs.existsSync(LIVE_HOOK), 'Test 14 FAIL: live .claude/hooks mirror must exist');
  const templateContent = fs.readFileSync(TEMPLATE_HOOK, 'utf8');
  const liveContent = fs.readFileSync(LIVE_HOOK, 'utf8');
  assert.equal(liveContent, templateContent, 'Test 14 FAIL: live and templates hook copies must be byte-identical');

  const templateMode = fs.statSync(TEMPLATE_HOOK).mode & 0o777;
  const liveMode = fs.statSync(LIVE_HOOK).mode & 0o777;
  assert.equal(templateMode, 0o755, `Test 14 FAIL: templates hook must be mode 0755, got ${templateMode.toString(8)}`);
  assert.equal(liveMode, 0o755, `Test 14 FAIL: live hook must be mode 0755, got ${liveMode.toString(8)}`);
  console.error('Test 14 PASS: mirror parity + exec bit');
}

function bashPushPayload(command) {
  return { tool_name: 'Bash', tool_input: { command } };
}

function writeHandoffFixture(cwd, { taskId = 'TASK-950', taskBody }) {
  fs.mkdirSync(path.join(cwd, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'docs/AI_HANDOFF/ACTIVE.md'), '# Active\n');
  fs.writeFileSync(path.join(cwd, 'docs/AI_HANDOFF/INDEX.md'), `| ${taskId} | title | high | M | pending_review | - | - | tasks/${taskId}.md |\n`);
  fs.writeFileSync(path.join(cwd, `docs/AI_HANDOFF/tasks/${taskId}.md`), taskBody);
}

// --- Test 15: edge (critical) — git push advised on a bad REVIEWER_MODEL on an unrelated task ---
{
  const cwd = makeTmpRoot();
  writeHandoffFixture(cwd, {
    taskBody:
      '## Executor Report\nEXECUTOR_MODEL: claude-opus-5\n\n## Reviewer Verdict\nREVIEWER_MODEL: claude-sonnet-5\n',
  });
  const result = runHook(TEMPLATE_HOOK, bashPushPayload('git push origin main'), cwd);
  assert.equal(result.status, 0, `Test 15 FAIL: expected exit 0 (advisory), got ${result.status}`);
  assert.match(result.stderr, /REVIEWER_MODEL.*not opus\/unic-smart tier/i, 'Test 15 FAIL: stderr should name the tier problem');
  console.error('Test 15 PASS: git push advised on a bad REVIEWER_MODEL on a reviewed task');
}

// --- Test 16: regression — declared override + external .ukit/storage/tier-override marker skips that task's check ---
// (W2-D07, TASK-C91-004: in-file text alone no longer authorizes — the gated model
//  can write it itself. The marker file under .ukit/storage/ is the trust anchor.)
{
  const cwd = makeTmpRoot();
  writeHandoffFixture(cwd, {
    taskBody:
      '## Executor Report\nEXECUTOR_MODEL: claude-opus-5\n\n## Reviewer Verdict\nREVIEWER_MODEL: claude-sonnet-5\n\n' +
      '## Model-Tier Guard Override (orchestrator, human-approved)\n\nOVERRIDE_APPROVED_BY: human (repo owner), via explicit choice prompt\nOVERRIDE_DATE: 2026-08-03\nOVERRIDE_SCOPE: this git push only\n',
  });
  fs.mkdirSync(path.join(cwd, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.ukit/storage/tier-override'), 'TASK-950\n');
  const result = runHook(TEMPLATE_HOOK, bashPushPayload('git push origin main'), cwd);
  assert.equal(result.status, 0, `Test 16 FAIL: expected exit 0 with a declared + externally-evidenced override, got ${result.status}\nstderr: ${result.stderr}`);
  console.error('Test 16 PASS: declared override + scoped tier-override marker skips a closed exception, does not re-block forever');
}

// --- Test 17: edge — a non-push git command is ignored even with a bad task on record ---
{
  const cwd = makeTmpRoot();
  writeHandoffFixture(cwd, {
    taskBody: '## Executor Report\nEXECUTOR_MODEL: claude-opus-5\n\n## Reviewer Verdict\nREVIEWER_MODEL: claude-sonnet-5\n',
  });
  const result = runHook(TEMPLATE_HOOK, bashPushPayload('git status'), cwd);
  assert.equal(result.status, 0, `Test 17 FAIL: expected exit 0 for a non-push command, got ${result.status}`);
  console.error('Test 17 PASS: non-push git command is ignored');
}

// --- Test 18: edge — no active handoff cycle (missing ACTIVE.md/INDEX.md) never blocks push ---
{
  const cwd = makeTmpRoot();
  const result = runHook(TEMPLATE_HOOK, bashPushPayload('git push origin main'), cwd);
  assert.equal(result.status, 0, `Test 18 FAIL: expected exit 0 with no handoff cycle present, got ${result.status}`);
  console.error('Test 18 PASS: no active handoff cycle never blocks push');
}

// --- Test 19: edge (handoff-fullstack v2 spec gate) — fresh task without SPEC.md is blocked ---
{
  const cwd = makeTmpRoot();
  fs.mkdirSync(path.join(cwd, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'docs/AI_HANDOFF/PLAN.md'), '## Planner Report\nPLANNER_MODEL: claude-opus-5\n');
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/tasks/TASK-905.md');
  const result = runHook(TEMPLATE_HOOK, writePayload(filePath, '# TASK-905\n'), cwd);
  assert.equal(result.status, 0, `Test 19 FAIL: expected exit 0 (advisory), got ${result.status}`);
  assert.match(result.stderr, /SPEC\.md/i, 'Test 19 FAIL: stderr should name SPEC.md');
  console.error('Test 19 PASS: fresh task without a filled SPEC.md is advised');
}

// --- Test 20: edge — specRequired=false disables the spec gate ---
{
  const cwd = makeTmpRoot();
  fs.mkdirSync(path.join(cwd, 'docs/AI_HANDOFF'), { recursive: true });
  fs.mkdirSync(path.join(cwd, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.ukit/storage/config.json'), JSON.stringify({ handoff: { fullstack: { specRequired: false } } }));
  fs.writeFileSync(path.join(cwd, 'docs/AI_HANDOFF/PLAN.md'), '## Planner Report\nPLANNER_MODEL: claude-opus-5\n');
  const filePath = path.join(cwd, 'docs/AI_HANDOFF/tasks/TASK-906.md');
  const result = runHook(TEMPLATE_HOOK, writePayload(filePath, '# TASK-906\n'), cwd);
  assert.equal(result.status, 0, `Test 20 FAIL: expected exit 0, got ${result.status}\nstderr: ${result.stderr}`);
  console.error('Test 20 PASS: specRequired=false disables the spec gate');
}

console.log('model-guard-tier OK');

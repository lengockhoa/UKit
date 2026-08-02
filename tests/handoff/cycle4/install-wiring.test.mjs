#!/usr/bin/env node
/**
 * install-wiring.test.mjs
 * TDD tests for TASK-010 (Cycle 4, Wave 4): activation of the Wave 1-3 vision lane.
 * Covers cases 1-12 + 21 from the task's Test Cases table:
 *   1  manifest parses; entry count = baseline + new-ids-this-task
 *   2  5 named ids present with correct type/sourceTemplate===targetPath/packs
 *   3  every sourceTemplate resolves under templates/
 *   4  both vision hooks declare requires on the extractor + gateway scripts
 *   5  vision-router wired to UserPromptSubmit, both settings copies
 *   6  vision-gate wired to PreToolUse Edit|Write, both settings copies
 *   7  vision-gate NOT wired to Read|Grep|Glob (CRITICAL)
 *   8  vision-gate NOT wired to Bash (CRITICAL)
 *   9  vision-gate is the LAST hook in Edit|Write (after handoff-model-guard.sh)
 *   10 every pre-existing hook command is still present
 *   11 no manifest id collisions
 *   12 settings.json copies agree on the hooks subtree
 *   21 installer smoke: manifest still passes the repo's own validateManifest()
 *      (the full "yarn test green" half of case 21 is exercised by the
 *      Verification Commands block, same convention as case 20)
 *
 * Plain Node script (node:assert/strict), NOT a vitest spec. Prints
 * "install-wiring OK" on success, non-zero exit on failure.
 *
 * --- Deviation from the task doc's literal wording -----------------------------------------
 * The task's manifest table lists 5 ids as "new": ukit-index-extract-image-script,
 * ukit-index-unic-gateway-script, agent-ukit-vision-analyst, hook-vision-router,
 * hook-vision-gate. In the real manifest (verified against `manifests/platform.full.yaml`
 * before this task touched it), the first two already exist — they were added in Cycle4
 * Wave 2 (TASK-002/TASK-003) with `type: config` (there is no `type: script` in the
 * manifest schema; see `VALID_ITEM_TYPES` in src/manifest/validateManifest.js — only
 * command/skill/agent/hook/config/link are valid). This task only adds the remaining 3:
 * agent-ukit-vision-analyst, hook-vision-router, hook-vision-gate. Case 1's "entry count"
 * check below reflects that reality (baseline + 3), and case 2 asserts `type: config` for
 * the two pre-existing script ids rather than the doc's literal (invalid) `type: script`.
 */

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));
const worktreeRoot = resolve(__dirname, '../../..');
const manifestPath = resolve(worktreeRoot, 'manifests/platform.full.yaml');
const templatesRoot = resolve(worktreeRoot, 'templates');
const liveSettingsPath = resolve(worktreeRoot, '.claude/settings.json');
const templateSettingsPath = resolve(worktreeRoot, 'templates/.claude/settings.json');

// --- Test 1: manifest parses; entry count = baseline + new-ids-this-task -------------------
const manifestRaw = readFileSync(manifestPath, 'utf8');
let manifest;
try {
  manifest = yaml.parse(manifestRaw);
} catch (e) {
  console.error('FAIL: manifests/platform.full.yaml is not valid YAML:', e.message);
  process.exit(1);
}
assert.ok(Array.isArray(manifest?.items), 'manifest.items must be an array');

const BASELINE_ITEM_COUNT = 124; // captured from HEAD before this task touched the manifest
const NEW_IDS_ADDED_THIS_TASK = 3; // agent-ukit-vision-analyst, hook-vision-router, hook-vision-gate
assert.equal(
  manifest.items.length,
  BASELINE_ITEM_COUNT + NEW_IDS_ADDED_THIS_TASK,
  `manifest.items.length must be baseline(${BASELINE_ITEM_COUNT}) + ${NEW_IDS_ADDED_THIS_TASK}, got ${manifest.items.length}`
);

const byId = new Map(manifest.items.map((item) => [item.id, item]));

// --- Test 2: 5 named ids present with correct type/sourceTemplate===targetPath/packs ------
const EXPECTED = [
  { id: 'ukit-index-extract-image-script', type: 'config', path: '.claude/ukit/index/extract-image.mjs' },
  { id: 'ukit-index-unic-gateway-script', type: 'config', path: '.claude/ukit/index/unic-gateway.mjs' },
  { id: 'agent-ukit-vision-analyst', type: 'agent', path: '.claude/agents/ukit-vision-analyst.md' },
  { id: 'hook-vision-router', type: 'hook', path: '.claude/hooks/vision-router.sh' },
  { id: 'hook-vision-gate', type: 'hook', path: '.claude/hooks/vision-gate.sh' },
];

for (const expected of EXPECTED) {
  const item = byId.get(expected.id);
  assert.ok(item, `manifest must contain id "${expected.id}"`);
  assert.equal(item.type, expected.type, `${expected.id}.type must be "${expected.type}"`);
  assert.equal(item.sourceTemplate, expected.path, `${expected.id}.sourceTemplate must be "${expected.path}"`);
  assert.equal(item.targetPath, expected.path, `${expected.id}.targetPath must be "${expected.path}"`);
  assert.equal(item.sourceTemplate, item.targetPath, `${expected.id}: sourceTemplate must equal targetPath`);
  assert.ok(Array.isArray(item.packs) && item.packs.includes('core'), `${expected.id}.packs must include "core"`);
}

// --- Test 3: every sourceTemplate resolves under templates/ --------------------------------
for (const expected of EXPECTED) {
  const item = byId.get(expected.id);
  const resolved = resolve(templatesRoot, item.sourceTemplate);
  assert.ok(existsSync(resolved), `sourceTemplate for "${expected.id}" must exist on disk: ${resolved}`);
}

// --- Test 4: both vision hooks declare requires on extractor + gateway scripts -------------
for (const hookId of ['hook-vision-router', 'hook-vision-gate']) {
  const item = byId.get(hookId);
  assert.ok(Array.isArray(item.requires), `${hookId}.requires must be an array`);
  assert.ok(
    item.requires.includes('ukit-index-extract-image-script'),
    `${hookId}.requires must include ukit-index-extract-image-script`
  );
  assert.ok(
    item.requires.includes('ukit-index-unic-gateway-script'),
    `${hookId}.requires must include ukit-index-unic-gateway-script`
  );
}

// --- Test 11: no manifest id collisions -----------------------------------------------------
{
  const ids = manifest.items.map((item) => item.id);
  assert.equal(ids.length, new Set(ids).size, 'manifest ids must be unique');
}

// --- settings.json helpers -------------------------------------------------------------------
function loadSettings(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function findGroup(hooksArray, matcher) {
  return (hooksArray || []).find((group) => group.matcher === matcher);
}

function hookCommands(group) {
  return (group?.hooks || []).map((h) => h.command);
}

const liveSettings = loadSettings(liveSettingsPath);
const templateSettings = loadSettings(templateSettingsPath);

const ROUTER_CMD = '"$CLAUDE_PROJECT_DIR/.claude/hooks/vision-router.sh"';
const GATE_CMD = '"$CLAUDE_PROJECT_DIR/.claude/hooks/vision-gate.sh"';
const MODEL_GUARD_CMD = '"$CLAUDE_PROJECT_DIR/.claude/hooks/handoff-model-guard.sh"';

// Pre-existing hooks captured before this task's edit (Edit|Write group), used by test 10.
const PRE_EXISTING_EDIT_WRITE_HOOKS = [
  '"$CLAUDE_PROJECT_DIR/.claude/hooks/protect-files.sh"',
  '"$CLAUDE_PROJECT_DIR/.claude/hooks/stale-spec-guard.sh"',
  '"$CLAUDE_PROJECT_DIR/.claude/hooks/pre-edit-backup.sh"',
  '"$CLAUDE_PROJECT_DIR/.claude/hooks/skill-router.sh"',
  MODEL_GUARD_CMD,
];
const PRE_EXISTING_USER_PROMPT_SUBMIT_HOOKS = [
  '"$CLAUDE_PROJECT_DIR/.claude/hooks/skill-router.sh"',
];

for (const [label, settings] of [['live', liveSettings], ['template', templateSettings]]) {
  // --- Test 5: vision-router wired to UserPromptSubmit ---------------------------------------
  const ups = settings.hooks.UserPromptSubmit;
  assert.ok(Array.isArray(ups) && ups.length > 0, `${label}: hooks.UserPromptSubmit must be a non-empty array`);
  const upsCommands = ups.flatMap((group) => hookCommands(group));
  assert.ok(
    upsCommands.includes(ROUTER_CMD),
    `${label}: hooks.UserPromptSubmit must include vision-router.sh`
  );

  // --- Test 6: vision-gate wired to PreToolUse Edit|Write -------------------------------------
  const editWriteGroup = findGroup(settings.hooks.PreToolUse, 'Edit|Write');
  assert.ok(editWriteGroup, `${label}: PreToolUse must have an "Edit|Write" matcher group`);
  const editWriteCommands = hookCommands(editWriteGroup);
  assert.ok(
    editWriteCommands.includes(GATE_CMD),
    `${label}: Edit|Write group must include vision-gate.sh`
  );

  // --- Test 7 (CRITICAL): vision-gate NOT wired to Read|Grep|Glob -----------------------------
  const readGroup = findGroup(settings.hooks.PreToolUse, 'Read|Grep|Glob');
  assert.ok(readGroup, `${label}: PreToolUse must have a "Read|Grep|Glob" matcher group`);
  assert.ok(
    !hookCommands(readGroup).includes(GATE_CMD),
    `${label}: vision-gate.sh must NOT be wired to Read|Grep|Glob (deadlocks the analyst lane)`
  );

  // --- Test 8 (CRITICAL): vision-gate NOT wired to Bash ----------------------------------------
  const bashGroup = findGroup(settings.hooks.PreToolUse, 'Bash');
  assert.ok(bashGroup, `${label}: PreToolUse must have a "Bash" matcher group`);
  assert.ok(
    !hookCommands(bashGroup).includes(GATE_CMD),
    `${label}: vision-gate.sh must NOT be wired to Bash (deadlocks the analyst lane)`
  );

  // --- Test 9: vision-gate is the LAST hook in Edit|Write, after handoff-model-guard.sh -------
  const gateIndex = editWriteCommands.indexOf(GATE_CMD);
  const modelGuardIndex = editWriteCommands.indexOf(MODEL_GUARD_CMD);
  assert.equal(gateIndex, editWriteCommands.length - 1, `${label}: vision-gate.sh must be the last hook in Edit|Write`);
  assert.ok(modelGuardIndex >= 0, `${label}: handoff-model-guard.sh must still be present in Edit|Write`);
  assert.ok(gateIndex > modelGuardIndex, `${label}: vision-gate.sh index must be after handoff-model-guard.sh`);

  // --- Test 10: every pre-existing hook command is still present ------------------------------
  for (const cmd of PRE_EXISTING_EDIT_WRITE_HOOKS) {
    assert.ok(editWriteCommands.includes(cmd), `${label}: Edit|Write group must still include ${cmd}`);
  }
  for (const cmd of PRE_EXISTING_USER_PROMPT_SUBMIT_HOOKS) {
    assert.ok(upsCommands.includes(cmd), `${label}: UserPromptSubmit must still include ${cmd}`);
  }
}

// --- Test 12: settings.json copies agree on the hooks subtree ------------------------------
assert.deepStrictEqual(
  liveSettings.hooks,
  templateSettings.hooks,
  '.claude/settings.json and templates/.claude/settings.json must agree on the "hooks" subtree'
);

// --- Test 21 (partial): installer smoke — manifest still passes the repo's own validator ---
{
  const { validateManifest } = await import(resolve(worktreeRoot, 'src/manifest/validateManifest.js'));
  const result = validateManifest(manifest);
  assert.equal(result.valid, true, `manifest must still pass validateManifest(): ${JSON.stringify(result.errors)}`);
  assert.deepEqual(result.errors, [], 'validateManifest() must report no errors');
}

console.log('install-wiring OK');

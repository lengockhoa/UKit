/**
 * config-tiers.test.mjs
 * Tests for TASK-001: modelTier on contracts + modelTiers resolver map.
 * Reads .ukit/storage/config.json (relative to CWD = worktree root).
 * Uses node:assert/strict, exits non-zero on failure, prints "config-tiers OK" on success.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const configPath = resolve(__dirname, '../../../.ukit/storage/config.json');

// Test 6 (from task): raw JSON must parse without throwing
const rawBytes = readFileSync(configPath, 'utf8');
let cfg;
try {
  cfg = JSON.parse(rawBytes);
} catch (e) {
  console.error('FAIL: config.json is not valid JSON:', e.message);
  process.exit(1);
}

const contracts = cfg?.orchestration?.contracts;
const modelTiers = cfg?.orchestration?.modelTiers;

const VALID_TIERS = new Set(['lite', 'code', 'smart']);

// Test 1: every contract has modelTier in {lite, code, smart}
assert.ok(contracts, 'orchestration.contracts must exist');
for (const [name, contract] of Object.entries(contracts)) {
  assert.ok(
    VALID_TIERS.has(contract.modelTier),
    `contract "${name}" must have modelTier in {lite,code,smart}, got: ${JSON.stringify(contract.modelTier)}`
  );
}

// Test 2: tier assignment correctness
assert.equal(contracts['tiny-fix'].modelTier, 'lite', 'tiny-fix must be lite');
assert.equal(contracts['local-fix'].modelTier, 'code', 'local-fix must be code');
assert.equal(contracts['local-build'].modelTier, 'code', 'local-build must be code');
assert.equal(contracts['shared-edit'].modelTier, 'code', 'shared-edit must be code');
assert.equal(contracts['find-cause'].modelTier, 'smart', 'find-cause must be smart');
assert.equal(contracts['map-impact'].modelTier, 'smart', 'map-impact must be smart');
assert.equal(contracts['review-release'].modelTier, 'smart', 'review-release must be smart');

// Test 3: orchestration.modelTiers map completeness
assert.ok(modelTiers, 'orchestration.modelTiers must exist');
for (const tier of ['lite', 'code', 'smart']) {
  assert.ok(modelTiers[tier], `modelTiers.${tier} must exist`);
  assert.ok(
    typeof modelTiers[tier].claudeModel === 'string' && modelTiers[tier].claudeModel.length > 0,
    `modelTiers.${tier}.claudeModel must be a non-empty string`
  );
  assert.ok(
    typeof modelTiers[tier].genericModel === 'string' && modelTiers[tier].genericModel.length > 0,
    `modelTiers.${tier}.genericModel must be a non-empty string`
  );
}

// Test 3b: specific model values
assert.equal(modelTiers.lite.claudeModel, 'claude-haiku-4-5', 'lite.claudeModel must be claude-haiku-4-5');
assert.equal(modelTiers.lite.genericModel, 'unic-lite', 'lite.genericModel must be unic-lite');
assert.equal(modelTiers.code.claudeModel, 'claude-sonnet-4-6', 'code.claudeModel must be claude-sonnet-4-6');
assert.equal(modelTiers.code.genericModel, 'unic-code', 'code.genericModel must be unic-code');
assert.equal(modelTiers.smart.claudeModel, 'claude-opus-4-6', 'smart.claudeModel must be claude-opus-4-6');
assert.equal(modelTiers.smart.genericModel, 'unic-smart', 'smart.genericModel must be unic-smart');

// Test 5: regression — handoff.reviewer.model unchanged
assert.equal(
  cfg?.handoff?.reviewer?.model,
  'unic-smart',
  'handoff.reviewer.model must remain "unic-smart"'
);

// TASK-002 assertions — escalation block
const escalation = cfg?.orchestration?.escalation;

// Test 7: escalation block exists and enabled === true
assert.ok(escalation, 'orchestration.escalation must exist');
assert.strictEqual(escalation.enabled, true, 'orchestration.escalation.enabled must be true');

// Test 8: debugLoopThreshold === 2
assert.strictEqual(escalation.debugLoopThreshold, 2, 'orchestration.escalation.debugLoopThreshold must be 2');

// Test 9: tierOrder deep-equals ["lite","code","smart"]
assert.deepEqual(
  escalation.tierOrder,
  ['lite', 'code', 'smart'],
  'orchestration.escalation.tierOrder must deep-equal ["lite","code","smart"]'
);

console.log('config-tiers OK');

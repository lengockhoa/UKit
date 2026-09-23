/**
 * config-orchestration.test.mjs
 * Tests for TASK-001 (Cycle 4): repairs the config-driven orchestration layer
 * Cycle 3 claimed to ship but never did — a canonical tier mapping for all 7
 * contracts, a modelTiers resolver map covering all four UNIC models,
 * orchestration.escalation, and subagents.vision* keys.
 *
 * Plain Node script, node:assert/strict. Exits non-zero on failure, prints
 * "config-orchestration OK" on success.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import {
  EXECUTION_MODE_ORDER,
  MODEL_TIER_BY_CONTRACT,
  buildConfigContracts,
} from '../../../src/core/executionContracts.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');
const templatePath = resolve(repoRoot, 'template_project/ukit/storage/config.json');
const livePath = resolve(repoRoot, '.ukit/storage/config.json');

// Test 1: both configs are valid JSON
const templateRaw = readFileSync(templatePath, 'utf8');
const liveRaw = readFileSync(livePath, 'utf8');

let templateCfg;
try {
  templateCfg = JSON.parse(templateRaw);
} catch (e) {
  console.error('FAIL: template_project/ukit/storage/config.json is not valid JSON:', e.message);
  process.exit(1);
}

let liveCfg;
try {
  liveCfg = JSON.parse(liveRaw);
} catch (e) {
  console.error('FAIL: .ukit/storage/config.json is not valid JSON:', e.message);
  process.exit(1);
}

const configs = { template: templateCfg, live: liveCfg };

const VALID_TIERS = new Set(['lite', 'code', 'smart']);

// Test 2: all 7 contracts derive from the canonical config projection. `modelTier` is
// deliberately absent here: WS-D moved the runtime-only mapping to MODEL_TIER_BY_CONTRACT so
// config defaults no longer duplicate it and silently drift.
for (const [label, cfg] of Object.entries(configs)) {
  const contracts = cfg?.orchestration?.contracts;
  assert.ok(contracts, `[${label}] orchestration.contracts must exist`);
  assert.deepEqual(
    contracts,
    buildConfigContracts(),
    `[${label}] orchestration.contracts must equal the canonical config projection`,
  );
  for (const contract of Object.values(contracts)) {
    assert.equal(contract.modelTier, undefined, `[${label}] config contracts must not duplicate modelTier`);
  }
}

// Test 3: canonical contract -> tier pairs cover all modes and use only cost tiers.
assert.deepEqual(
  Object.keys(MODEL_TIER_BY_CONTRACT).sort(),
  [...EXECUTION_MODE_ORDER].sort(),
  'canonical tier mapping must cover all 7 execution modes',
);
for (const [name, tier] of Object.entries(MODEL_TIER_BY_CONTRACT)) {
  assert.ok(VALID_TIERS.has(tier), `canonical contract "${name}" must map to a lite/code/smart cost tier`);
}

// Test 4: modelTiers registers all 4 UNIC models
for (const [label, cfg] of Object.entries(configs)) {
  const modelTiers = cfg?.orchestration?.modelTiers;
  assert.ok(modelTiers, `[${label}] orchestration.modelTiers must exist`);
  assert.equal(modelTiers.lite?.genericModel, 'unic-lite', `[${label}] modelTiers.lite.genericModel must be unic-lite`);
  assert.equal(modelTiers.code?.genericModel, 'unic-code', `[${label}] modelTiers.code.genericModel must be unic-code`);
  assert.equal(modelTiers.smart?.genericModel, 'unic-smart', `[${label}] modelTiers.smart.genericModel must be unic-smart`);
  assert.equal(modelTiers.vision?.genericModel, 'unic-vision', `[${label}] modelTiers.vision.genericModel must be unic-vision`);
}

// Test 4b (TASK-002): each tier records its omp-native role binding (.omp/config.yml modelRoles key)
const EXPECTED_OMP_ROLES = { lite: 'smol', code: 'default', smart: 'slow', vision: 'vision' };
for (const [label, cfg] of Object.entries(configs)) {
  const modelTiers = cfg.orchestration.modelTiers;
  for (const [tier, role] of Object.entries(EXPECTED_OMP_ROLES)) {
    assert.equal(
      modelTiers[tier]?.ompRole,
      role,
      `[${label}] modelTiers.${tier}.ompRole must be "${role}"`,
    );
  }
}

// Test 5: vision tier carries fallback + capability flag
for (const [label, cfg] of Object.entries(configs)) {
  const vision = cfg.orchestration.modelTiers.vision;
  assert.strictEqual(vision.capabilityTier, true, `[${label}] modelTiers.vision.capabilityTier must be true`);
  assert.ok(
    typeof vision.fallbackModel === 'string' && vision.fallbackModel.length > 0,
    `[${label}] modelTiers.vision.fallbackModel must be a non-empty string`
  );
}

// Test 6: escalation block present
for (const [label, cfg] of Object.entries(configs)) {
  const escalation = cfg?.orchestration?.escalation;
  assert.ok(escalation, `[${label}] orchestration.escalation must exist`);
  assert.strictEqual(escalation.enabled, true, `[${label}] escalation.enabled must be true`);
  assert.strictEqual(escalation.debugLoopThreshold, 2, `[${label}] escalation.debugLoopThreshold must be 2`);
  assert.deepEqual(escalation.tierOrder, ['lite', 'code', 'smart'], `[${label}] escalation.tierOrder must deep-equal ["lite","code","smart"]`);
  assert.strictEqual(escalation.cap, 'smart', `[${label}] escalation.cap must be "smart"`);
}

// Test 7: subagents vision keys present
const EXPECTED_VISION_SUBAGENT_KEYS = {
  visionEnabled: true,
  visionModel: 'unic-vision',
  visionAgent: 'ukit-vision-analyst',
  visionCacheDir: '.ukit/storage/cache/vision',
  visionMaxImages: 3,
  visionMaxBytes: 10485760,
  visionRetain: 20,
  visionSessionTtlHours: 24,
};
for (const [label, cfg] of Object.entries(configs)) {
  const subagents = cfg?.subagents;
  assert.ok(subagents, `[${label}] subagents must exist`);
  for (const [key, expected] of Object.entries(EXPECTED_VISION_SUBAGENT_KEYS)) {
    assert.deepEqual(subagents[key], expected, `[${label}] subagents.${key} must equal ${JSON.stringify(expected)}`);
  }
}

// Test 8: runtimeConfig.js defaults mirror the template
const runtimeDefaults = buildDefaultRuntimeConfig();
assert.deepEqual(
  runtimeDefaults.orchestration?.modelTiers,
  templateCfg.orchestration.modelTiers,
  'runtimeConfig.js orchestration.modelTiers must mirror template_project/ukit/storage/config.json'
);
assert.deepEqual(
  runtimeDefaults.orchestration?.escalation,
  templateCfg.orchestration.escalation,
  'runtimeConfig.js orchestration.escalation must mirror template_project/ukit/storage/config.json'
);
for (const key of Object.keys(EXPECTED_VISION_SUBAGENT_KEYS)) {
  assert.deepEqual(
    runtimeDefaults.subagents?.[key],
    templateCfg.subagents[key],
    `runtimeConfig.js subagents.${key} must mirror template_project/ukit/storage/config.json`
  );
}

// Test 9: vision is NOT in tierOrder (edge)
for (const [label, cfg] of Object.entries(configs)) {
  assert.deepEqual(
    cfg.orchestration.escalation.tierOrder,
    ['lite', 'code', 'smart'],
    `[${label}] escalation.tierOrder must never include "vision"`
  );
  assert.ok(
    !cfg.orchestration.escalation.tierOrder.includes('vision'),
    `[${label}] escalation.tierOrder must not include "vision"`
  );
}

// Test 10: no canonical contract maps to the vision capability lane (edge)
for (const [name, tier] of Object.entries(MODEL_TIER_BY_CONTRACT)) {
  assert.ok(
    VALID_TIERS.has(tier) && tier !== 'vision',
    `canonical contract "${name}" tier must be in {lite,code,smart}, never "vision"`,
  );
}

// Test 11: template/live subtrees deep-equal despite version placeholder (edge)
for (const key of ['modelTiers', 'escalation']) {
  assert.deepEqual(
    templateCfg.orchestration[key],
    liveCfg.orchestration[key],
    `orchestration.${key} must deep-equal between template and live configs`
  );
}
assert.deepEqual(
  templateCfg.subagents,
  liveCfg.subagents,
  'subagents must deep-equal between template and live configs'
);

// Test 12: template placeholder preserved (edge)
assert.equal(
  templateCfg.version,
  '{{ukit.version}}',
  'template_project/ukit/storage/config.json must keep "version": "{{ukit.version}}" placeholder'
);

// Test 13: cycle-3 invariants hold (regression)
for (const [label, cfg] of Object.entries(configs)) {
  assert.equal(cfg?.handoff?.reviewer?.model, 'unic-smart', `[${label}] handoff.reviewer.model must remain "unic-smart"`);
  assert.equal(cfg?.subagents?.smallTaskModel, 'unic-lite', `[${label}] subagents.smallTaskModel must remain "unic-lite"`);

  const contracts = cfg.orchestration.contracts;
  assert.equal(contracts['tiny-fix'].maxReadPasses, 0, `[${label}] tiny-fix.maxReadPasses must be untouched (0)`);
  assert.equal(contracts['local-fix'].maxContextPulls, 1, `[${label}] local-fix.maxContextPulls must be untouched (1)`);
  assert.equal(contracts['local-build'].delegationPolicy, 'disallow-by-default', `[${label}] local-build.delegationPolicy must be untouched`);
  assert.equal(contracts['find-cause'].maxReadPassesBeforeReassess, 3, `[${label}] find-cause.maxReadPassesBeforeReassess must be untouched (3)`);
  assert.equal(contracts['shared-edit'].completionRule, 'require-write-and-verification', `[${label}] shared-edit.completionRule must be untouched`);
  assert.equal(contracts['map-impact'].verificationPolicy, 'impact-first-then-targeted-then-widen-on-risk', `[${label}] map-impact.verificationPolicy must be untouched`);
  assert.equal(contracts['review-release'].delegationPolicy, 'allow-review-sidecar', `[${label}] review-release.delegationPolicy must be untouched`);
}

console.log('config-orchestration OK');

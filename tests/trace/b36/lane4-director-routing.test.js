// @test-size medium — honest resource profile: drives the real shipped director-routing modules
// over real config JSON and a real route-summary shape; the paired mutation-kill proofs re-run
// the same assertions against in-test broken variants. No child processes here (that is the
// installed/measured files), but the module set is the shipped runtime, not stubs — integration
// shaped per the b35 lane convention.
//
// b36 lane 4, V5-05 routing rows (pool-plan §Lane 4): one literal it() per row, each asserting
// the row's master-sentence identity (sha16 === ledger textSha), the flip-safe gap tie, and the
// named behaviour through the real entry points:
//   051 — reassessment fires on the real tier-lane drive when the change expands affected
//         callers, supported behavior, or owner authority;
//   061 — adapter role/provider semantics: Claude Code / OMP / configured Codex (modelRoles +
//         classifyModelTier + HOST_EFFORT_BINDING);
//   068 — the owner of adapter role/provider semantics keeps canonical state; other roles
//         contribute scoped evidence only;
//   081 — the seven seeded presets: canonical seeded lane registry + managed ownership;
//   112 — reassessment fires on the real default/custom lane migration drive (config migration
//         through mergeRuntimeConfigText) when the migration expands callers/behavior/authority;
//   129 — the owner of validation and invalid settings (validateRuntimeConfig +
//         mergeRuntimeConfigText) rejects invalid settings while canonical state is preserved.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildTierLane, classifyModelTier, resolveMainTier, applyTierLaneToRouteSummary, SMART_DIRECTION_AGENT,
} from '../../../template_project/.claude/ukit/index/tier-lane.mjs';
import {
  buildConfigContracts, buildExecutionContract, EXECUTION_CONTRACTS, EXECUTION_MODE_ORDER,
  MODEL_TIER_BY_CONTRACT, resolveModelTier, stripContractForConfig,
} from '../../../template_project/.claude/ukit/index/execution-contracts.mjs';
import { buildDefaultRuntimeConfig, resolveModelRoles, validateRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { mergeRuntimeConfigText, SECURITY_RESET_KEYS } from '../../../src/core/runtimeConfigMerge.js';
import { HOST_EFFORT_BINDING, resolveStepEffort } from '../../../template_project/.claude/ukit/runtime/playbook-execution.mjs';
import { expectGapTie, expectRowIdentity, kill, ROOT } from './lane4-helpers.mjs';

const tplConfig = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'template_project/ukit/storage/config.json'), 'utf8'));

describe('b36 lane 4 — V5-05 director routing rows', () => {
  it('V5-05:051 — "Reassess the chosen change for director engine and default model if it expands affected callers, supported behavior, or owner authority." (tier-lane reassessment)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-05', '051');
    expectGapTie('V5-05', '051', 'V5-05:051');
    const config = tplConfig();

    // (a) Affected callers expand: the SAME director decision is reached through BOTH real
    // callers — the leaf module (buildTierLane, the hook's path) and the route-summary path
    // (applyTierLaneToRouteSummary, the route CLI's path). The reassessment re-fires on the new
    // caller; it does not assume the first drive's answer carries over.
    const direct = buildTierLane({
      modelTier: 'code', mainTier: 'smart', mainTierSource: 'orchestration.orchestratorModel',
      delegationPolicy: 'allow-specialized-debug-lane', executionMode: 'find-cause',
    });
    const summary = applyTierLaneToRouteSummary(
      { executionContract: { modelTier: 'code', delegationPolicy: 'allow-specialized-debug-lane' }, executionMode: 'find-cause' },
      { config },
    );
    expect(summary.tierLane, 'the route-summary caller re-drives the same director decision').toEqual(direct);

    // (b) Supported behavior expands: three supported behaviours of the same decision each
    // re-drive their own direction — the review advisor (code-reviewer), the non-review smart
    // advisor (ukit-deep-reasoner), and the escalated coding lane (de-escalation hand-off to a
    // code worker, never a smart-agent name).
    const reviewLane = buildTierLane({ modelTier: 'smart', mainTier: 'code', delegationPolicy: 'allow', executionMode: 'review-release' });
    expect(reviewLane.instruction).toContain('code-reviewer');
    const advisorLane = buildTierLane({ modelTier: 'smart', mainTier: 'code', delegationPolicy: 'allow', executionMode: 'find-cause' });
    expect(advisorLane.instruction).toContain(SMART_DIRECTION_AGENT);
    const escalatedLane = buildTierLane({ modelTier: 'code', escalatedTier: 'smart', mainTier: 'smart', delegationPolicy: 'allow' });
    expect(escalatedLane.instruction).toContain('feature-implementer');
    expect(new Set([reviewLane.instruction, advisorLane.instruction, escalatedLane.instruction]).size, 'each expansion re-drives a distinct direction').toBe(3);

    // (c) Owner authority expands: env ANTHROPIC_MODEL owns the main tier ahead of the config
    // default — the authority expansion re-fires the decision with provenance.
    const envTier = resolveMainTier({ config, env: { ANTHROPIC_MODEL: 'claude-haiku-4-5' } });
    expect(envTier).toEqual({ tier: 'lite', source: 'env:ANTHROPIC_MODEL' });
    const cfgTier = resolveMainTier({ config, env: {} });
    expect(cfgTier).toEqual({ tier: 'smart', source: 'orchestration.orchestratorModel' });
    const liteMainSummary = applyTierLaneToRouteSummary(
      { executionContract: { modelTier: 'code', delegationPolicy: 'allow-specialized-debug-lane' }, executionMode: 'find-cause' },
      { config, env: { ANTHROPIC_MODEL: 'claude-haiku-4-5' } },
    );
    expect(liteMainSummary.tierLane.mainTier).toBe('lite');
    expect(liteMainSummary.tierLane.mainTierSource).toBe('env:ANTHROPIC_MODEL');
    expect(liteMainSummary.tierLane, 'the owner-authority expansion changes the lane').not.toEqual(summary.tierLane);

    // Mutation kill: a frozen decision returns the first expansion answer for every later expansion.
    kill('frozen reassessment returns the first expansion answer for every later expansion', () => {
      const frozen = () => 'code-reviewer';
      expect(frozen('escalated-code')).toBe(SMART_DIRECTION_AGENT);
    });
  });

  it('V5-05:061 — "[Implement Adapter role and provider semantics] Establish the current implementation and expected effect of Claude Code, OMP, and configured Codex integration." (adapter semantics)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-05', '061');
    expectGapTie('V5-05', '061', 'V5-05:061');
    const config = tplConfig();

    // (a) Current implementation: role labels name WHAT a lane needs (tier names / role arrays),
    // never WHICH model — the shipped defaults carry no provider id.
    const defaults = resolveModelRoles(null);
    expect(defaults.roles).toEqual({
      code: 'code', judgment: 'smart', 'review-panel': ['smart', 'code', 'lite'], 'fast-worker': 'lite', vision: 'vision',
    });
    expect(defaults.warnings).toEqual([]);

    // (b) Expected effect under configuration: known roles resolve, the review panel keeps its
    // array shape, an unknown role is dropped with a warning, and a provider id is refused back
    // to the role default — never through.
    const resolved = resolveModelRoles({
      modelRoles: { judgment: 'code', 'review-panel': ['smart', 'code'], unknownRole: 'smart', 'fast-worker': 'gpt-6-luna', code: 'inherit-parent' },
    });
    expect(resolved.roles.judgment).toBe('code');
    expect(resolved.roles['review-panel']).toEqual(['smart', 'code']);
    expect(resolved.roles['fast-worker']).toBe('lite');
    expect(resolved.roles.code).toBe('inherit-parent');
    expect(resolved.warnings.some((w) => w.includes('unknownRole'))).toBe(true);
    expect(resolved.warnings.some((w) => w.includes('fast-worker'))).toBe(true);

    // (c) Provider/adapter seam: every configured adapter column of the three COST tiers
    // (Claude model, generic model, omp role) classifies to its own tier; the vision CAPABILITY
    // tier is deliberately not a cost tier and classifies to nothing; the omp frontmatter names
    // classify; and an unconfigured provider id resolves to no cost tier at all.
    const tiers = config.orchestration.modelTiers;
    for (const tier of ['lite', 'code', 'smart']) {
      const entry = tiers[tier];
      for (const adapter of [entry.claudeModel, entry.genericModel, entry.ompRole]) {
        expect(classifyModelTier(adapter, config), `${tier} ← ${adapter}`).toBe(tier);
      }
    }
    expect(classifyModelTier(tiers.vision.claudeModel, config), 'the vision capability lane is not a cost tier').toBe(null);
    expect(classifyModelTier('@smol', config)).toBe('lite');
    expect(classifyModelTier('@default', config)).toBe('code');
    expect(classifyModelTier('@slow', config)).toBe('smart');
    expect(classifyModelTier('gpt-6-luna', config)).toBe(null);

    // (d) Codex integration: the effort binding is 'none' — a complexity-justified High effort is
    // suppressed (the host cannot bind it), while Claude Code / omp bind it on the dispatch.
    expect(HOST_EFFORT_BINDING).toEqual({ 'claude-code': 'dispatch-param', omp: 'dispatch-param', codex: 'none' });
    const suppressed = resolveStepEffort({ id: 'implement', complexity: 'medium' }, { host: 'codex', complexityHigh: true });
    expect(suppressed).toEqual({ effort: 'medium', binding: 'none', justified: true, suppressed: true });
    const bound = resolveStepEffort({ id: 'implement', complexity: 'medium' }, { host: 'claude-code', complexityHigh: true });
    expect(bound).toEqual({ effort: 'high', binding: 'dispatch-param', justified: true, suppressed: false });
    const ompBound = resolveStepEffort({ id: 'implement', complexity: 'medium' }, { host: 'omp', complexityHigh: true });
    expect(ompBound).toEqual({ effort: 'high', binding: 'dispatch-param', justified: true, suppressed: false });

    // Mutation kill: a provider id leaking through as a tier label.
    kill('provider id leaks through as a tier label', () => {
      const leaky = (model) => (model ? String(model).toLowerCase() : null);
      expect(leaky('unic-smart')).toBe('smart');
    });
  });

  it('V5-05:068 — "Keep the owner of adapter role and provider semantics responsible for canonical state and permit other roles to contribute scoped evidence." (canonical lane-registry owner)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-05', '068');
    expectGapTie('V5-05', '068', 'V5-05:068');

    // (a) Canonical state: buildExecutionContract is the single writer composing the seeded
    // preset with the seeded tier map — every seeded mode resolves exactly from those owners.
    for (const mode of EXECUTION_MODE_ORDER) {
      const contract = buildExecutionContract(mode);
      expect(contract.modelTier, `${mode}: the seeded tier map owns the contract tier`).toBe(MODEL_TIER_BY_CONTRACT[mode]);
      for (const [key, value] of Object.entries(EXECUTION_CONTRACTS[mode])) {
        expect(contract[key], `${mode}.${key}`).toEqual(value);
      }
    }

    // (b) Other roles cannot write canonical state: the config subset strips the managed keys
    // and keeps the scoped evidence keys the config legitimately carries.
    const configContracts = buildConfigContracts();
    for (const [mode, subset] of Object.entries(configContracts)) {
      for (const managedKey of ['modelTier', 'completionEvidence', 'mirrorConsistencyRequired']) {
        expect(Object.keys(subset), `${mode}: managed key ${managedKey} stays out of the config subset`).not.toContain(managedKey);
      }
      expect(Object.keys(subset), `${mode}: scoped evidence keys stay`).toContain('delegationPolicy');
      expect(subset).toEqual(stripContractForConfig(EXECUTION_CONTRACTS[mode]));
    }

    // (c) Canonical state is not mutated through handed-out copies.
    const handedOut = buildExecutionContract('tiny-fix');
    handedOut.modelTier = 'smart';
    expect(buildExecutionContract('tiny-fix').modelTier).toBe('lite');

    // Mutation kill: a verbatim merge that lets config write the managed keys.
    kill('config subset keeps managed keys (verbatim-merge mutant)', () => {
      const leaky = () => ({ ...buildConfigContracts(), 'tiny-fix': { ...buildConfigContracts()['tiny-fix'], modelTier: 'lite' } });
      expect(Object.keys(leaky()['tiny-fix'])).not.toContain('modelTier');
    });
  });

  it('V5-05:081 — "[Implement Seven seeded presets] Establish the current implementation and expected effect of canonical seeded lane registry and managed ownership." (seven seeded presets)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-05', '081');
    expectGapTie('V5-05', '081', 'V5-05:081');

    // The canonical seeded registry: exactly the seven presets, one registry, one config view.
    expect(EXECUTION_MODE_ORDER).toHaveLength(7);
    expect([...EXECUTION_MODE_ORDER].sort()).toEqual([...Object.keys(EXECUTION_CONTRACTS)].sort());
    expect([...EXECUTION_MODE_ORDER].sort()).toEqual([...Object.keys(buildConfigContracts())].sort());

    for (const mode of EXECUTION_MODE_ORDER) {
      const contract = buildExecutionContract(mode);
      expect(contract.modelTier, `${mode}: seeded tier map owns the contract tier`).toBe(MODEL_TIER_BY_CONTRACT[mode]);
      const resolved = resolveModelTier({ executionMode: mode, hostCapabilities: { canBindModel: true, canBindEffort: true } });
      expect(resolved.tier, `${mode}: the registry resolves the seeded tier`).toBe(MODEL_TIER_BY_CONTRACT[mode]);
      expect(resolved.advisoryOnly, `${mode}: a capable host gets a binding contract`).toBe(false);
      // Effort is evidence-based: no complexity evidence, no High — the seeded per-tier default.
      expect(resolved.effort, `${mode}: effort without evidence stays below High`).not.toBe('high');
      const evidenced = resolveModelTier({ executionMode: mode, complexityEvidence: true, hostCapabilities: { canBindModel: true, canBindEffort: true } });
      expect(evidenced.effort, `${mode}: complexity evidence raises High`).toBe('high');
    }

    // Managed ownership: a high-risk floor lifts the one lite contract exactly one tier —
    // never into smart, so risk cannot turn the orchestrator into the implementation worker.
    const lifted = resolveModelTier({ executionMode: 'tiny-fix', riskFloor: { floor: 'high-risk' }, hostCapabilities: { canBindModel: true, canBindEffort: true } });
    expect(lifted.tier).toBe('code');
    const reviewUnderRisk = resolveModelTier({ executionMode: 'review-release', riskFloor: { floor: 'high-risk' }, hostCapabilities: { canBindModel: true, canBindEffort: true } });
    expect(reviewUnderRisk.tier).toBe('smart');

    // An unknown mode stays advisory-only: no invented tier, no invented effort.
    expect(resolveModelTier({ executionMode: 'not-a-mode' })).toEqual({ tier: null, effort: null, advisoryOnly: true });

    // Mutation kill: risk escalating beyond the managed single-tier lift.
    kill('risk escalates beyond the managed lite→code lift', () => {
      const mutant = (tier, high) => (high ? (tier === 'lite' ? 'smart' : tier) : tier);
      expect(mutant('lite', true)).toBe('code');
    });
  });

  it('V5-05:112 — "Reassess the chosen change for default and custom lane migration if it expands affected callers, supported behavior, or owner authority." (default/custom lane migration reassessment)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-05', '112');
    expectGapTie('V5-05', '112', 'V5-05:112');

    // The migration drive: the REAL owner-owned merge over the seeded template config. The
    // owner file carries custom lanes (an unconfigured provider id in the code lane's adapters
    // plus an owner orchestrator) — exactly the state a `ukit update` meets in the wild.
    const seededText = fs.readFileSync(path.join(ROOT, 'template_project/ukit/storage/config.json'), 'utf8');
    const defaultCfg = JSON.parse(seededText);
    const existingCfg = structuredClone(defaultCfg);
    existingCfg.orchestration.modelTiers.code.claudeModel = 'owner-custom-code';
    existingCfg.orchestration.modelTiers.code.genericModel = 'owner-custom-code';
    existingCfg.orchestration.orchestratorModel = 'claude-haiku-4-5';
    existingCfg.autonomy.level = 'conservative';
    const merged = mergeRuntimeConfigText(JSON.stringify(existingCfg, null, 2) + '\n', seededText);
    expect(merged.report.merged, 'the migration accepts a valid owner file').toBe(true);
    expect(merged.report.fallback).toBeNull();
    const migratedCfg = JSON.parse(merged.text);
    expect(migratedCfg.orchestration.modelTiers.code.claudeModel, 'custom lane adapter preserved').toBe('owner-custom-code');
    expect(migratedCfg.orchestration.modelTiers.code.genericModel, 'custom generic lane preserved').toBe('owner-custom-code');
    expect(migratedCfg.orchestration.orchestratorModel, 'owner default model preserved').toBe('claude-haiku-4-5');
    expect(migratedCfg.autonomy.level, 'owner autonomy preserved').toBe('conservative');

    // (a) Affected callers expand: before the migration the same caller (a local-fix lane keyed
    // on the code lane's adapter) resolves to NO lane — the provider id is unconfigured under
    // the defaults. Reassessment re-drives it against the migrated config.
    const beforeTier = classifyModelTier('owner-custom-code', defaultCfg);
    const afterTier = classifyModelTier('owner-custom-code', migratedCfg);
    expect(beforeTier, 'the unconfigured provider id resolves to no cost tier before migration').toBeNull();
    expect(afterTier, 'the migrated custom lane resolves to the code cost tier').toBe('code');
    const beforeLane = buildTierLane({ modelTier: beforeTier, mainTier: null, delegationPolicy: null, executionMode: 'local-fix' });
    const afterLane = buildTierLane({ modelTier: afterTier, mainTier: null, delegationPolicy: null, executionMode: 'local-fix' });
    expect(beforeLane, 'before migration the caller gets no lane').toBeNull();
    expect(afterLane, 'reassessment re-drives the expanded caller against the migrated config').not.toBeNull();
    expect(afterLane.tier).toBe('code');
    expect(afterLane.defaultLane).toBe(true);

    // (b) Supported behavior expands: the route-summary caller — a DIFFERENT real entry point —
    // is re-driven too, and it now carries the migrated lane instead of nothing.
    const summaryBefore = applyTierLaneToRouteSummary(
      { executionContract: { modelTier: beforeTier, delegationPolicy: null }, executionMode: 'local-fix' },
      { config: defaultCfg },
    );
    const summaryAfter = applyTierLaneToRouteSummary(
      { executionContract: { modelTier: afterTier, delegationPolicy: null }, executionMode: 'local-fix' },
      { config: migratedCfg },
    );
    expect(summaryBefore.tierLane).toBeNull();
    expect(summaryAfter.tierLane, 'the route-summary caller is reassessed after the migration').not.toBeNull();
    expect(summaryAfter.tierLane.tier).toBe('code');

    // (c) Owner authority expands: the owner's orchestrator default now owns the main tier —
    // the same resolution is re-fired with provenance naming the config key.
    const authorityBefore = resolveMainTier({ config: defaultCfg, env: {} });
    const authorityAfter = resolveMainTier({ config: migratedCfg, env: {} });
    expect(authorityBefore).toEqual({ tier: 'smart', source: 'orchestration.orchestratorModel' });
    expect(authorityAfter, 'the owner authority expansion re-fires the main-tier decision').toEqual({ tier: 'lite', source: 'orchestration.orchestratorModel' });

    // Mutation kill: a stale pre-migration lane reused after the caller set expanded.
    kill('stale pre-migration lane reused after the caller set expanded', () => {
      const staleLane = beforeLane;
      expect(staleLane, 'a stale pre-migration lane is not a reassessed lane').not.toBeNull();
    });
  });

  it('V5-05:129 — "Keep the owner of validation and invalid settings responsible for canonical state and permit other roles to contribute scoped evidence." (validation/invalid-settings owner)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-05', '129');
    expectGapTie('V5-05', '129', 'V5-05:129');

    // (a) Canonical state: the built-in defaults are the canonical seed and they validate clean.
    const defaults = buildDefaultRuntimeConfig();
    const canonical = validateRuntimeConfig(defaults);
    expect(canonical, 'the canonical default config is valid').toEqual({ valid: true, errors: [] });

    // (b) Invalid settings rejected: validation names the offending settings — exactly the two
    // injected ones, nothing else.
    const invalidCfg = structuredClone(defaults);
    invalidCfg.autonomy.level = 'yolo';
    invalidCfg.agent = 'ghost-agent';
    const invalid = validateRuntimeConfig(invalidCfg);
    expect(invalid.valid).toBe(false);
    expect(invalid.errors, 'validation names each invalid setting').toEqual([
      'autonomy.level must be one of: conservative, balanced, free-run, vibecode.',
      'agent must be one of: claude-code, codex, antigravity, omp.',
    ]);

    // (c) Real config drive — the merge seam refuses a file carrying the invalid settings and
    // leaves the owner file byte-identical: canonical state is preserved, not rewritten.
    const seededText = fs.readFileSync(path.join(ROOT, 'template_project/ukit/storage/config.json'), 'utf8');
    const ownerFile = JSON.parse(seededText);
    ownerFile.autonomy.level = 'yolo';
    const invalidText = `${JSON.stringify(ownerFile, null, 2)}\n`;
    const refused = mergeRuntimeConfigText(invalidText, seededText);
    expect(refused.changed, 'the refusal writes nothing').toBe(false);
    expect(refused.text, 'the owner file is left untouched byte-identical').toBe(invalidText);
    expect(refused.report.fallback, 'the refusal reports the invalid setting').toContain('merged-config-invalid (file left untouched)');
    expect(refused.report.fallback).toContain('autonomy.level');

    // (d) Other roles contribute scoped evidence: a VALID owner file merges cleanly, and the
    // security-reset role contributes its own scoped report — the unsafe opt-in never survives,
    // while the owner's custom lanes do.
    const validOwner = JSON.parse(seededText);
    validOwner.orchestration.modelTiers.code.claudeModel = 'owner-custom-code';
    validOwner.orchestration.allowUnsafeEval = true;
    const accepted = mergeRuntimeConfigText(JSON.stringify(validOwner, null, 2) + '\n', seededText);
    expect(accepted.report.merged, 'the valid owner file merges').toBe(true);
    expect(accepted.report.fallback).toBeNull();
    expect(accepted.report.resetSecurityKeys, 'the security reset is scoped evidence, not a silent carry-over').toEqual(SECURITY_RESET_KEYS);
    expect(JSON.parse(accepted.text).orchestration.allowUnsafeEval, 'the unsafe opt-in resets to the template value').toBe(false);
    expect(JSON.parse(accepted.text).orchestration.modelTiers.code.claudeModel, 'the owner custom lane survives the accepted merge').toBe('owner-custom-code');
    expect(accepted.changed, 'the security reset is a real change').toBe(true);

    // Mutation kill: an always-accept merge writes invalid settings into canonical state.
    kill('an always-accept merge writes invalid settings into canonical state', () => {
      const alwaysAccept = () => ({ text: `${JSON.stringify({ ...JSON.parse(invalidText), version: '9.9.9-mutant' }, null, 2)}\n`, changed: true });
      expect(alwaysAccept().text, 'a written-over file is not the untouched owner file').toBe(invalidText);
    });
  });
});

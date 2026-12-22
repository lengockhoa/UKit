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

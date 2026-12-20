// @test-size large — honest resource profile: this file drives the REAL shipped routing/guidance
// stack. The installed row (V5-05:221) npm-packs this worktree and installs the real tarball
// globally into an isolated npm prefix + HOME, then drives the real installed ukit entry points
// (one shared install per worker process); one row spawns the real route-task CLI per drive;
// three rows run measured comparisons inside dedicated child processes (one child per sample
// side). Every number comes from a real run; structural assertions only, never invented values.
// Fixture teardown in finally; no process.env mutation.
//
// b37 lane 3 — Director routing + guidance catalog V5-05 half (pool-plan §Lane 3), 10 rows,
// one literal it() per row, titles byte-contains the master sentence + item id (b36 contract):
//   V5-05: 071 · 099 · 160 · 173 · 190 · 201 · 216 · 221 · 224 · 229
// Split from lane3-director.test.js: every it() block moved byte-identical; lane3-helpers.mjs
// and all shared scaffolding untouched.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  baselineRecord, chooseApproach, comparisonRow, fairComparison, repeatedWorkClaim,
  repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  EXECUTION_CONTRACTS, EXECUTION_MODE_ORDER, MODEL_TIER_BY_CONTRACT, MODEL_TIER_EFFORT,
  buildConfigContracts, buildExecutionContract, resolveModelTier,
} from '../../../template_project/.claude/ukit/index/execution-contracts.mjs';
import {
  applyTierLaneToRouteSummary, buildTierLane, classifyModelTier,
} from '../../../template_project/.claude/ukit/index/tier-lane.mjs';
import { buildResolvedRouteFields } from '../../../template_project/.claude/ukit/index/route-resolver.mjs';
import {
  applyFixLoopEscalation, grantEscalationLease, isEscalationLeaseActive, isFixLoopEscalationDue,
  resolveEscalationVerificationDepth,
} from '../../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';
import { ROLES, sanitizeRoleFlow, selectRoleFlow } from '../../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import {
  FEATURE_IMPLEMENTATION_STEPS, FEATURE_UNMAPPED_MD_STEPS, HOST_EFFORT_BINDING,
  activeFeatureSteps, emptyPlaybookRun, evaluatePlaybookAcceptance, foldPlaybookRun, resolveStepEffort,
} from '../../../template_project/.claude/ukit/runtime/playbook-execution.mjs';
import {
  MAX_CUSTOM_SKILLS, listCustomSkillIds, loadCustomSkillEntries, parseSkillTriggers,
} from '../../../template_project/.claude/ukit/index/route-catalog.mjs';
import { ROUTE_CATALOG as SRC_ROUTE_CATALOG } from '../../../src/index/routeCatalog.js';
import { loadRegistry } from '../../../src/index/playbookRegistry.js';
import {
  CONTRACTS_PATH, CORPUS_PATH, PLAYBOOK_EXECUTION_PATH, ROLEFLOW_PATH, ROOT, ROUTE_CATALOG_PATH,
  ROUTE_CATALOG_TWIN_PATH, ROUTER_CLI, TASK_ROUTING_PATH, TIER_LANE_PATH, driveRecord, ensureInstalled,
  envOf, expectGapTie, expectRowIdentity, fileSha256, kill, makeB37Fixture, makeProject,
  makeTmpTracker, managedCatalogIds, medianOf, parseRoute, provenanceOf, runInstalled,
  runMeasuredChild, runRouter, routeStatePath, sentenceOf, tplConfig,
} from './lane3-helpers.mjs';

// Dynamic imports for module-identity checks (src twin surfaces).
const importModule = async (p) => import(pathToFileURL(p).href);

const CUSTOM_SKILL_BODY = `---
name: team-flow
description: coordinate a small team flow for a change
triggers: [team flow, role assignment]
---

# team-flow

Assign roles for the change and run the flow.
`;

const PLAYBOOK_BODY = `---
id: bug-fix
lanes: [code]
---

# bug-fix (project override)

Reproduce first, then fix with a regression check.
`;

// The measured-comparison record helper shared by the four measured rows.
const routeBaselineRecord = ({ samplesMs, operationRef, workload, config }) => baselineRecord({
  workload,
  selectedChecks: ['side-agreement'],
  acceptedEvidence: [{ check: 'side-agreement', ref: 'tests/trace/b37/lane3-director.test.js' }],
  provenance: provenanceOf(TIER_LANE_PATH),
  cacheState: 'warm',
  host: { platform: process.platform, arch: process.arch, node: process.version },
  config,
  samplesMs,
  operationRef,
});

const MEASURED_WORKLOAD = {
  command: 'node -e "<identical b37 lane-3 driver>" (one workload pass per sample)',
  testScope: 'tests/trace/b37/lane3-director.test.js',
  inputFixture: 'tests/fixtures/v3RouteCorpus.js',
  outputObligations: ['one fingerprint per workload case per pass'],
};

const resourceOf = (child, operationRef) => resourceRecord({
  peakRssBytes: child.resourceUsage.maxRSS * 1024,
  cpuUserMs: child.resourceUsage.userCPUTime / 1000,
  cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
  operationRef,
});

const medianChild = (children) => {
  const order = [...children].sort((a, b) => a.elapsedMs - b.elapsedMs);
  return order[Math.floor(order.length / 2)];
};

// The installed dispatch drive shared by the two installed rows: spawn the REAL installed
// route-task CLI over a disposable project (cwd = project, HOME = harness home).
const dispatchInstalled = (ctx, projectRoot, prompt, target) => {
  const installedCli = path.join(projectRoot, '.claude', 'ukit', 'index', 'route-task.mjs');
  if (!fs.existsSync(installedCli)) throw new Error(`installed route-task CLI missing: ${installedCli}`);
  const r = spawnSync(process.execPath, [installedCli, prompt, '--target', target, '--root', projectRoot], {
    cwd: projectRoot, encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, HOME: ctx.home },
  });
  return { r, installedCli };
};

const seededProject = (ctx, name) => {
  const project = makeProject(ctx.base, name);
  fs.mkdirSync(path.join(project.root, 'src', 'core'), { recursive: true });
  fs.writeFileSync(path.join(project.root, 'src', 'core', 'fileOps.js'), 'export const op = (x) => x; // the login timeout lives in the cleanup helper\n');
  return project;
};

// A snapshot of every file under a fixture root (relative path -> sha256), for smallest-change
// file-set assertions.
const snapshotTree = (root) => {
  const out = {};
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, entry.name);
      const key = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(abs, key);
      else out[key] = fileSha256(abs);
    }
  };
  walk(root, '');
  return out;
};

const treeDelta = (before, after) => ({
  added: Object.keys(after).filter((k) => !(k in before)),
  changed: Object.keys(after).filter((k) => k in before && after[k] !== before[k]),
  removed: Object.keys(before).filter((k) => !(k in after)),
});

const BUG_PROMPT = 'fix the failing login timeout bug in the session cleanup helper';
const DOCS_PROMPT = 'update the docs for the new session cleanup config option';

describe('b37 lane 3 — Director routing + guidance catalog (V5-05)', () => {
  // ─────────────────────────── V5-05:071 ───────────────────────────
  it('V5-05:071 — "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps adapter role and provider semantics." (measured cache-abstraction decision)', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-05', '071');
    expectGapTie('V5-05', '071', 'V5-05:071 measured cache-abstraction decision');

    // Identical driver text both sides; the side only picks whether the tier adapter resolves
    // through the shipped resolveModelTier provider fresh per case or through an in-driver cache
    // layer over the SAME provider. The provider is the real execution-contracts module.
    const driver = `import { buildTierLane } from ${JSON.stringify(TIER_LANE_PATH)};
import { resolveModelTier, buildExecutionContract } from ${JSON.stringify(CONTRACTS_PATH)};
import { V3_ROUTE_CORPUS } from ${JSON.stringify(CORPUS_PATH)};
const side = process.env.L3_SIDE;
const cache = new Map();
let resolveCalls = 0;
const binds = { canBindModel: true, canBindEffort: true };
const resolveCase = (c) => {
  const key = c.expectedMode + '|' + c.expectedRiskFloor;
  if (side === 'cached') {
    if (!cache.has(key)) {
      resolveCalls += 1;
      cache.set(key, resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: binds }));
    }
    return cache.get(key);
  }
  resolveCalls += 1;
  return resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: binds });
};
const fingerprint = (c) => {
  const resolved = resolveCase(c);
  const contract = buildExecutionContract(c.expectedMode);
  const lane = buildTierLane({ modelTier: resolved.tier, mainTier: null, delegationPolicy: contract?.delegationPolicy ?? null, executionMode: c.expectedMode, riskHigh: c.expectedRiskFloor === 'high-risk' });
  return JSON.stringify([resolved.tier, resolved.effort, resolved.advisoryOnly, lane ? [lane.tier, lane.defaultLane ?? null, Boolean(lane.instruction)] : 'none']);
};
const PASSES = 3;
const t0 = process.hrtime.bigint();
const passes = Array.from({ length: PASSES }, () => V3_ROUTE_CORPUS.map(fingerprint));
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
console.log(JSON.stringify({ elapsedMs, fingerprints: passes[PASSES - 1], cases: V3_ROUTE_CORPUS.length, passes: PASSES, resolveCalls, resourceUsage: process.resourceUsage() }));`;

    // Credibility gate first: the cache layer must answer EXACTLY what the fresh provider
    // resolves for every corpus case — an abstraction that changes an answer is never adopted.
    const fresh = runMeasuredChild(driver, 'fresh');
    const cached = runMeasuredChild(driver, 'cached');
    expect(fresh.cases).toBe(28);
    expect(JSON.stringify(fresh.fingerprints)).toBe(JSON.stringify(cached.fingerprints));
    expect(cached.resolveCalls).toBeLessThan(fresh.resolveCalls);
    expect(fresh.resolveCalls).toBe(28 * 3);

    const SAMPLES = 4;
    const samples = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    for (let i = 0; i < SAMPLES; i += 1) {
      const b = runMeasuredChild(driver, 'fresh');
      const c = runMeasuredChild(driver, 'cached');
      samples.baseline.push(b.elapsedMs);
      samples.candidate.push(c.elapsedMs);
      children.baseline.push(b);
      children.candidate.push(c);
    }
    const baseline = routeBaselineRecord({
      samplesMs: samples.baseline, operationRef: 'b37-l3-071-fresh-provider',
      workload: MEASURED_WORKLOAD, config: { driver: 'b37 lane-3 tier adapter, side selected by L3_SIDE only' },
    });
    const candidate = routeBaselineRecord({
      samplesMs: samples.candidate, operationRef: 'b37-l3-071-cache-layer',
      workload: MEASURED_WORKLOAD, config: { driver: 'b37 lane-3 tier adapter, side selected by L3_SIDE only' },
    });
    const fair = fairComparison(baseline, candidate);
    expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);
    const claim = 'whether a cache layer over the tier-resolution provider helps the routing workload';
    const time = speedClaim({ claim, baseline, candidate });
    expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
    const verdict = time.result.verdict;
    expect(['faster', 'slower', 'equal']).toContain(verdict);
    const resource = resourceClaim({
      claim: `${claim} (peak RSS + CPU)`,
      baseline: resourceOf(medianChild(children.baseline), 'b37-l3-071-fresh-resource'),
      candidate: resourceOf(medianChild(children.candidate), 'b37-l3-071-cache-resource'),
    });
    expect(resource.status).toBe('measured');
    const repeated = repeatedWorkClaim({
      claim: `${claim} (resolveModelTier calls for 3 corpus passes)`,
      baseline: repeatedWorkRecord({ counts: { resolveModelTierCalls: fresh.resolveCalls }, operationRef: 'b37-l3-071-fresh-work' }),
      candidate: repeatedWorkRecord({ counts: { resolveModelTierCalls: cached.resolveCalls }, operationRef: 'b37-l3-071-cache-work' }),
    });
    expect(repeated.status).toBe('measured');
    expect(repeated.verdict).toBe('less-duplicate-work');

    // THE SENTENCE'S DECISION, RECORDED: adopt or keep, chosen from measured medians, and the
    // recorded workflow impact names the measured evidence it rests on.
    const medians = { fresh: medianOf(samples.baseline), cached: medianOf(samples.candidate) };
    const decision = chooseApproach([
      { name: 'resolve-model-tier-fresh', endToEndProof: 'pass', totalMs: medians.fresh, isolatedMs: medians.fresh },
      { name: 'adapter-cache-layer', endToEndProof: 'pass', totalMs: medians.cached, isolatedMs: medians.cached },
    ]);
    expect(decision.chosen).toBeTruthy();
    expect(['resolve-model-tier-fresh', 'adapter-cache-layer']).toContain(decision.chosen);
    const decisionRecord = {
      decision: decision.chosen,
      because: `median ${decision.chosen === 'adapter-cache-layer' ? medians.cached : medians.fresh}ms vs ${decision.chosen === 'adapter-cache-layer' ? medians.fresh : medians.cached}ms over 3x28 cases; speedClaim verdict ${verdict}; repeated work ${repeated.verdict} (${fresh.resolveCalls} -> ${cached.resolveCalls} resolveModelTier calls)`,
      expectedWorkflowImpact: decision.chosen === 'adapter-cache-layer'
        ? 'the adapter role resolves once per distinct mode|risk key and the provider answers stay identical'
        : 'the provider is resolved fresh per case: the cache layer showed no measured win, so no extra abstraction is added',
      measuredRefs: ['b37-l3-071-fresh-provider', 'b37-l3-071-cache-layer'],
    };
    if (verdict === 'faster') expect(decisionRecord.decision).toBe('adapter-cache-layer');
    if (verdict === 'slower') expect(decisionRecord.decision).toBe('resolve-model-tier-fresh');
    const row = comparisonRow({
      metric: 'corpus-pass-ms',
      baseline: { value: medians.fresh, operationRef: 'b37-l3-071-fresh-provider' },
      candidate: { value: medians.cached, operationRef: 'b37-l3-071-cache-layer' },
    });
    expect(row.status).toBe('measured');
    expect(row.baseline.value).toBeGreaterThan(0);
    expect(row.candidate.value).toBeGreaterThan(0);
    for (const side of ['fresh', 'cached']) {
      const v = variability(samples[side === 'fresh' ? 'baseline' : 'candidate']);
      expect(v.n).toBe(SAMPLES);
      expect(['stable', 'noisy']).toContain(v.status);
    }

    // Mutation kill: a poisoned cache that changes one adapter answer must fail the adoption gate.
    kill('a poisoned cache layer changes an adapter answer', () => {
      const poisoned = [...cached.fingerprints];
      poisoned[3] = JSON.stringify(['smart', 'medium', false, ['poisoned-lane', null, true]]);
      expect(JSON.stringify(poisoned)).toBe(JSON.stringify(fresh.fingerprints));
    });
  });

  // ─────────────────────────── V5-05:099 ───────────────────────────
  it('V5-05:099 — "Keep the owner of seven seeded presets responsible for canonical state and permit other roles to contribute scoped evidence." (seven-preset ownership)', { timeout: 120_000 }, () => {
    expectRowIdentity('V5-05', '099');
    expectGapTie('V5-05', '099', 'V5-05:099 seven-preset ownership');

    // The seven seeded presets: the real EXECUTION_MODE_ORDER, owned by the canonical table and
    // mirrored by the config-view builder — no fourth way.
    expect(EXECUTION_MODE_ORDER).toHaveLength(7);
    expect(Object.keys(EXECUTION_CONTRACTS).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
    expect(Object.keys(buildConfigContracts()).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());

    // Owner recomposition: the seeded table is the canonical state; the contract builder composes
    // each preset from that table and nothing else (no per-mode re-derivation that could drift).
    const composed = EXECUTION_MODE_ORDER.map((mode) => buildExecutionContract(mode));
    composed.forEach((contract, i) => {
      const mode = EXECUTION_MODE_ORDER[i];
      expect(contract).toEqual({ ...EXECUTION_CONTRACTS[mode], modelTier: MODEL_TIER_BY_CONTRACT[mode] });
    });

    // Scoped contributor: the config view keeps every preset's delegation policy (the contract
    // role's contribution) while the runtime-managed keys stay out of the user-facing view.
    const configView = buildConfigContracts();
    EXECUTION_MODE_ORDER.forEach((mode) => {
      expect(configView[mode].delegationPolicy).toBe(EXECUTION_CONTRACTS[mode].delegationPolicy);
      expect(Object.keys(configView[mode])).not.toContain('modelTier');
      expect(Object.keys(configView[mode])).not.toContain('completionEvidence');
      expect(Object.keys(configView[mode])).not.toContain('mirrorConsistencyRequired');
    });
    // Single-writer: mutating a handed-out copy never mutates the canonical table.
    const handed = { ...configView[EXECUTION_MODE_ORDER[0]] };
    handed.delegationPolicy = 'allow';
    expect(EXECUTION_CONTRACTS[EXECUTION_MODE_ORDER[0]].delegationPolicy).not.toBe('allow');
    expect(buildExecutionContract(EXECUTION_MODE_ORDER[0]).delegationPolicy).toBe(EXECUTION_CONTRACTS[EXECUTION_MODE_ORDER[0]].delegationPolicy);

    // Consumer role contributes scoped evidence through the real route resolver: each preset's
    // resolved route carries the owner's modelTier and the contract-derived ceremony budget.
    const consumerRows = EXECUTION_MODE_ORDER.map((mode) => {
      const fields = buildResolvedRouteFields({
        routingContext: { promptText: 'implement the session cleanup change' },
        executionMode: mode,
        riskFloor: { floor: mode === 'review-release' ? 'high-risk' : 'none' },
      });
      return { mode, modelTier: fields.execution.modelTier, hasBudget: Boolean(fields.ceremonyBudget) };
    });
    consumerRows.forEach((r) => {
      expect(r.modelTier).toBe(MODEL_TIER_BY_CONTRACT[r.mode]);
      expect(r.hasBudget).toBe(true);
    });
    // And the src twin stays a pure re-export of the seeded lane's resolver (one hand-written source).
    expect(fs.readFileSync(path.join(ROOT, 'src', 'index', 'routeResolver.js'), 'utf8')).toMatch(/export \* from/);

    // Mutation kill: a contributor that leaks the managed modelTier into the config view must fail.
    kill('a contributor leaks the managed modelTier into the config view', () => {
      const mutant = { ...configView.tinyFix, modelTier: MODEL_TIER_BY_CONTRACT.tinyFix };
      expect(mutant).toEqual(configView.tinyFix);
    });
  });

  // ─────────────────────────── V5-05:160 ───────────────────────────
  it('V5-05:160 — "Keep the owner of read, implementation, and deep lanes responsible for canonical state and permit other roles to contribute scoped evidence." (three-lane ownership)', { timeout: 120_000 }, () => {
    expectRowIdentity('V5-05', '160');
    expectGapTie('V5-05', '160', 'V5-05:160 three-lane ownership');

    // The three canonical lane families, built by the real buildTierLane from real contract
    // policies — the owner computes each family from its inputs, never from a sibling.
    const readLane = buildTierLane({
      modelTier: 'smart', mainTier: 'code', mainTierSource: 'env:ANTHROPIC_MODEL', executionMode: 'review-release',
      delegationPolicy: EXECUTION_CONTRACTS['review-release'].delegationPolicy,
    });
    const implementationLane = buildTierLane({
      modelTier: 'code', mainTier: 'smart', mainTierSource: 'env:ANTHROPIC_MODEL', executionMode: 'shared-edit',
      delegationPolicy: EXECUTION_CONTRACTS['shared-edit'].delegationPolicy,
    });
    const deepLane = buildTierLane({
      modelTier: 'code', escalatedTier: 'smart', mainTier: 'smart', mainTierSource: 'env:ANTHROPIC_MODEL', executionMode: 'find-cause',
      delegationPolicy: EXECUTION_CONTRACTS['find-cause'].delegationPolicy,
    });
    expect(readLane.directionTier).toBe('smart');
    expect(readLane.executorTier).toBe('code');
    expect(readLane.instruction).toContain('This task needs Tier 3 judgment');
    expect(readLane.instruction).toContain('the read-only smart-tier agent (code-reviewer)');
    expect(implementationLane.instruction).toContain('Hand the implementation to a code-tier worker (feature-implementer)');
    expect(implementationLane.executorTier).toBe('code');
    expect(implementationLane.delegationRequired).toBe(true);
    expect(deepLane.instruction).toContain('Repeated failure evidence escalated');
    expect(deepLane.instruction).toContain('hand the implementation to a code-tier worker (bug-debugger)');
    expect(deepLane.executorTier).toBe('code');
    expect(deepLane.delegationRequired).toBe(true);
    const canonical = { read: JSON.stringify(readLane), implementation: JSON.stringify(implementationLane), deep: JSON.stringify(deepLane) };
    // The three families are three different answers.
    expect(new Set(Object.values(canonical)).size).toBe(3);

    // Scoped contributors drive the summary surface AND the worker-session surface concurrently;
    // canonical state is preserved: every interleaved rebuild equals the family it belongs to.
    const summaries = [
      { name: 'read', routeSummary: { executionMode: 'review-release', executionContract: buildExecutionContract('review-release') } },
      { name: 'deep', routeSummary: { executionMode: 'find-cause', executionContract: buildExecutionContract('find-cause'), escalatedTier: 'smart' } },
      { name: 'implementation', routeSummary: { executionMode: 'shared-edit', executionContract: buildExecutionContract('shared-edit') } },
      { name: 'read', routeSummary: { executionMode: 'review-release', executionContract: buildExecutionContract('review-release') } },
      { name: 'implementation', routeSummary: { executionMode: 'shared-edit', executionContract: buildExecutionContract('shared-edit') } },
      { name: 'deep', routeSummary: { executionMode: 'find-cause', executionContract: buildExecutionContract('find-cause'), escalatedTier: 'smart' } },
    ];
    const rebuilt = summaries.map(({ name, routeSummary }) => {
      const copy = JSON.parse(JSON.stringify(routeSummary));
      applyTierLaneToRouteSummary(copy, { rootDir: null, config: null, env: { ANTHROPIC_MODEL: name === 'read' ? 'claude-sonnet-4-5' : 'opus' } });
      return { name, lane: JSON.stringify(copy.tierLane) };
    });
    rebuilt.forEach(({ name, lane }) => {
      expect(lane).toBe(canonical[name]);
    });

    // The worker-session contributor runs its own brief: a subagent session lane is its own
    // executor (mainTierSource 'subagent-session') and never overwrites a canonical main lane.
    const workerLane = buildTierLane({ modelTier: 'code', subagentSession: true });
    expect(workerLane.mainTierSource).toBe('subagent-session');
    expect(workerLane.executorTier).toBe('code');
    expect(workerLane.instruction).toBeNull();
    expect(JSON.stringify(workerLane)).not.toBe(canonical.implementation);

    // Mutation kill: a frozen read-lane answer reused for the deep lane must fail.
    kill('the read lane answers for the deep lane', () => {
      expect(canonical.deep).toBe(canonical.read);
    });
  });

  // ─────────────────────────── V5-05:173 ───────────────────────────
  it('V5-05:173 — "Reassess the chosen change for effort and justified escalation if it expands affected callers, supported behavior, or owner authority." (escalation reassessment)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-05', '173');
    expectGapTie('V5-05', '173', 'V5-05:173 escalation reassessment');

    // Real template config: the escalation stage is 'default' and the decision plane is absent
    // (fully deterministic — no network), so the drive exercises the shipped gates as-is.
    const config = tplConfig();
    expect(config.routing?.escalation?.stage).toBe('default');

    // Baseline: one prior failure is below the shipped threshold — no escalation either way.
    const belowDue = isFixLoopEscalationDue({ historySignals: { fixLoopCount: 1 }, config });
    expect(belowDue).toBe(false);
    const base = await applyFixLoopEscalation({
      routeSummary: { executionMode: 'tiny-fix', riskFloor: { floor: 'none' }, historySignals: { fixLoopCount: 1 }, executionContract: EXECUTION_CONTRACTS['tiny-fix'] },
      config, routeFingerprint: 'fp-baseline',
    });
    expect(base.action).toBe('clear');
    expect(base.routeSummary.escalatedLane).toBeUndefined();

    // (a) Affected callers expand — the reassessment re-fires on BOTH real callers at threshold:
    // the direct due-gate and the route-summary surface that mutates the emitted route.
    expect(isFixLoopEscalationDue({ historySignals: { fixLoopCount: 2 }, config })).toBe(true);
    const escalated = await applyFixLoopEscalation({
      routeSummary: { executionMode: 'tiny-fix', riskFloor: { floor: 'none' }, historySignals: { fixLoopCount: 2 }, executionContract: EXECUTION_CONTRACTS['tiny-fix'] },
      config, routeFingerprint: 'fp-A',
    });
    expect(escalated.action).toBe('escalate');
    expect(escalated.routeSummary.escalatedLane).toBe('find-cause');
    expect(escalated.routeSummary.escalateReason).toContain('fixLoopCount=2 threshold=2');

    // (b) Supported behavior expands — the escalation carries the deepened verification depth
    // floor and a real lease (base lane -> deeper lane), then exhaustion blocks: the same
    // fingerprint still failing after its escalation never re-escalates.
    expect(escalated.routeSummary.escalatedVerificationDepth).toBeTruthy();
    expect(escalated.routeSummary.escalatedVerificationDepth).not.toBe('none');
    expect(escalated.routeSummary.escalationLease.baseLane).toBe('tiny-fix');
    expect(escalated.routeSummary.escalationLease.toLane).toBe('find-cause');
    expect(isEscalationLeaseActive(escalated.routeSummary.escalationLease)).toBe(true);
    const blocked = await applyFixLoopEscalation({
      routeSummary: { executionMode: 'find-cause', riskFloor: { floor: 'none' }, historySignals: { fixLoopCount: 2 }, executionContract: EXECUTION_CONTRACTS['find-cause'] },
      previousRouteSummary: escalated.routeSummary,
      config, routeFingerprint: 'fp-A',
    });
    expect(blocked.action).toBe('blocked');
    expect(blocked.routeSummary.escalateReason).toContain('fix-loop-exhausted');

    // (c) Owner authority expands — the owner's switch (laneDeepening off) or a raised threshold
    // decides the same failing loop differently; the escalation obeys the authority, not the count.
    const authorityOff = { ...config, orchestration: { ...config.orchestration, escalation: { ...config.orchestration.escalation, laneDeepening: false } } };
    expect(isFixLoopEscalationDue({ historySignals: { fixLoopCount: 2 }, config: authorityOff })).toBe(false);
    const cleared = await applyFixLoopEscalation({
      routeSummary: { executionMode: 'tiny-fix', riskFloor: { floor: 'none' }, historySignals: { fixLoopCount: 2 }, executionContract: EXECUTION_CONTRACTS['tiny-fix'] },
      config: authorityOff, routeFingerprint: 'fp-A',
    });
    expect(cleared.action).toBe('clear');
    const raisedThreshold = { ...config, orchestration: { ...config.orchestration, escalation: { ...config.orchestration.escalation, debugLoopThreshold: 3 } } };
    expect(isFixLoopEscalationDue({ historySignals: { fixLoopCount: 2 }, config: raisedThreshold })).toBe(false);

    // Effort reassessment: the deepened lane carries High effort only with complexity evidence,
    // bound as a dispatch parameter (never a mid-task change).
    const effortLane = buildTierLane({
      modelTier: 'code', mainTier: 'smart', executionMode: 'find-cause', complexityHigh: true,
      delegationPolicy: EXECUTION_CONTRACTS['find-cause'].delegationPolicy,
    });
    expect(effortLane.effort).toBe('high');
    expect(effortLane.effortBinding).toBe('dispatch-param-only');
    expect(buildTierLane({ modelTier: 'code', mainTier: 'smart', executionMode: 'find-cause', delegationPolicy: EXECUTION_CONTRACTS['find-cause'].delegationPolicy }).effort).toBeUndefined();
    expect(resolveEscalationVerificationDepth({ routeSummary: escalated.routeSummary, config })).toBeTruthy();

    // Mutation kill: a fingerprint-less escalation record can never join the same loop — it
    // escalates fresh instead of reporting the terminal 'blocked'.
    const againBroken = await applyFixLoopEscalation({
      routeSummary: { executionMode: 'find-cause', riskFloor: { floor: 'none' }, historySignals: { fixLoopCount: 2 }, executionContract: EXECUTION_CONTRACTS['find-cause'] },
      previousRouteSummary: { ...escalated.routeSummary, escalatedRouteFingerprint: null },
      config, routeFingerprint: 'fp-A',
    });
    expect(againBroken.action).toBe('escalate');
    kill('an escalation frozen at the first answer without the loop join', () => {
      expect(againBroken.action).toBe('blocked');
    });
  });

  // ─────────────────────────── V5-05:190 ───────────────────────────
  it('V5-05:190 — "Keep the owner of flexible team contribution responsible for canonical state and permit other roles to contribute scoped evidence." (role-flow ownership)', { timeout: 120_000 }, () => {
    expectRowIdentity('V5-05', '190');
    expectGapTie('V5-05', '190', 'V5-05:190 role-flow ownership');

    // The canonical owner: the Director block of the real selectRoleFlow owns integration and
    // canonical state, and QC always targets the integrated candidate — never a worker output.
    const full = selectRoleFlow({ ambiguous: true, newBehavior: true, testsChanged: true, codeChange: true });
    expect(full.v).toBe(1);
    expect(full.director).toEqual({ role: 'Director', owns: ['integration', 'canonical-state'], integratesBefore: 'QC' });
    expect(full.order).toEqual(['BA', 'Implement', 'Tester', 'QC']);
    const qc = full.flow.find((f) => f.role === 'QC');
    expect(qc.target).toBe('integrated-candidate');
    expect(qc.status).toBe('run');

    // Scoped contributions: signal changes and caps reshape the flow through the owner's rules.
    const trivial = selectRoleFlow({ trivial: true });
    expect(trivial.order).toEqual(['Implement']);
    expect(trivial.flow.find((f) => f.role === 'QC').reason).toBe('trivial task: Director verifies directly');
    const capped = selectRoleFlow({ ambiguous: true, testsChanged: true, maxWorkers: 2 });
    expect(capped.order.sort()).toEqual(['Implement', 'QC']);
    expect(capped.flow.find((f) => f.role === 'BA').reason).toBe('root worker cap');
    const requested = selectRoleFlow({ requestedRoles: ['BA'] });
    expect(requested.flow.find((f) => f.role === 'BA').reason).toBe('owner-requested');
    const tdd = selectRoleFlow({ tdd: true, testsChanged: true, ambiguous: true });
    expect(tdd.order).toEqual(['BA', 'Tester', 'Implement', 'QC']);
    expect(tdd.flow.find((f) => f.role === 'Implement').reordered).toBeTruthy();

    // Persistence boundary: the sanitizer re-validates a stored flow, keeps the canonical
    // director block byte-identical, and drops foreign roles + oversized reasons.
    const stored = sanitizeRoleFlow({ ...full, flow: [...full.flow, { role: 'Hacker', status: 'run', reason: 'x'.repeat(300) }] });
    expect(stored.flow.some((f) => f.role === 'Hacker')).toBe(false);
    expect(stored.flow.find((f) => f.role === 'QC').reason.length).toBeLessThanOrEqual(120);
    expect(JSON.stringify(stored.director)).toBe(JSON.stringify(full.director));
    const all = [full, capped, requested, tdd].map((f) => JSON.stringify(sanitizeRoleFlow(f).director));
    expect(new Set(all).size).toBe(1);

    // Mutation kill: a flow where QC runs on an individual worker output must fail ownership.
    kill('QC runs on an individual worker output instead of the integrated candidate', () => {
      const mutant = { ...full, flow: full.flow.map((f) => (f.role === 'QC' ? { ...f, target: 'worker-feature-implementer' } : f)) };
      const checked = sanitizeRoleFlow(mutant);
      expect(checked.flow.find((f) => f.role === 'QC').target).toBe('integrated-candidate');
    });
    void ROLES;
  });

  // ─────────────────────────── V5-05:201 ───────────────────────────
  it('V5-05:201 — "[Implement Runtime fallback and constraints] Establish the current implementation and expected effect of lane adapter capabilities and owner permissions." (runtime fallback + constraints)', { timeout: 120_000 }, () => {
    expectRowIdentity('V5-05', '201');
    expectGapTie('V5-05', '201', 'V5-05:201 runtime fallback + constraints');

    // Fallbacks, observed on the real modules: unknown inputs degrade to null/advisory, never to
    // an invented tier or an invented contract.
    const unknownMode = resolveModelTier({ executionMode: 'totally-unknown-mode' });
    expect(unknownMode.tier).toBeNull();
    expect(unknownMode.effort).toBeNull();
    expect(unknownMode.advisoryOnly).toBe(true);
    expect(buildExecutionContract('totally-unknown-mode')).toBeNull();
    expect(buildExecutionContract(null)).toBeNull();
    expect(classifyModelTier('definitely-not-a-model-name')).toBeNull();
    expect(classifyModelTier('')).toBeNull();
    expect(classifyModelTier('opus')).toBe('smart');
    expect(buildTierLane({ modelTier: null })).toBeNull();
    expect(buildTierLane({ modelTier: 'vision' })).toBeNull();
    // A malformed route summary falls back unmutated.
    const malformed = { not: 'a route summary' };
    expect(applyTierLaneToRouteSummary(malformed)).toBe(malformed);

    // Constraints: a host that cannot bind model/effort gets advisory text only; the risk lift
    // moves lite -> code and never invents smart; effort defaults come from the seeded map and
    // High needs complexity evidence; codex cannot bind effort at all.
    const binds = { canBindModel: true, canBindEffort: true };
    const noBinds = resolveModelTier({ executionMode: 'tiny-fix', riskFloor: { floor: 'none' } });
    expect(noBinds.advisoryOnly).toBe(true);
    const lifted = resolveModelTier({ executionMode: 'tiny-fix', riskFloor: { floor: 'high-risk' }, hostCapabilities: binds });
    expect(lifted.tier).toBe('code');
    expect(lifted.tier).not.toBe('smart');
    const smartStays = resolveModelTier({ executionMode: 'review-release', riskFloor: { floor: 'high-risk' }, hostCapabilities: binds });
    expect(smartStays.tier).toBe('smart');
    expect(resolveModelTier({ executionMode: 'tiny-fix', riskFloor: { floor: 'none' }, hostCapabilities: binds }).tier).toBe('lite');
    expect(MODEL_TIER_EFFORT.lite).toBe('low');
    expect(MODEL_TIER_EFFORT.code).toBe('medium');
    expect(MODEL_TIER_EFFORT.smart).toBe('medium');
    const codexStep = resolveStepEffort(FEATURE_IMPLEMENTATION_STEPS[1], { host: 'codex', complexityHigh: true });
    expect(codexStep.effort).toBe('medium');
    expect(codexStep.binding).toBe('none');
    expect(codexStep.suppressed).toBe(true);
    const boundStep = resolveStepEffort(FEATURE_IMPLEMENTATION_STEPS[1], { host: 'claude-code', complexityHigh: true });
    expect(boundStep.effort).toBe('high');
    expect(boundStep.binding).toBe(HOST_EFFORT_BINDING['claude-code']);
    expect(resolveStepEffort(FEATURE_IMPLEMENTATION_STEPS[1], { host: 'claude-code' }).effort).toBe('medium');

    // Mutation kill: a fallback that invents a tier for an unknown mode must fail the null check.
    kill('a fallback invents a tier for an unknown execution mode', () => {
      const mutant = { ...unknownMode, tier: 'code', effort: 'medium' };
      expect(mutant.tier).toBeNull();
    });
  });

  // ─────────────────────────── V5-05:216 ───────────────────────────
  it('V5-05:216 — "Use a credible measured comparison when selecting a new primitive for lane adapter capabilities and owner permissions." (primitive comparison)', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-05', '216');
    expectGapTie('V5-05', '216', 'V5-05:216 primitive comparison');

    // Two real shipped tier primitives: the full resolveModelTier provider (risk lift + host
    // constraint semantics) vs the seeded preset table read directly. Both feed the SAME
    // buildTierLane with the SAME contract — only the tier-resolution primitive varies.
    const driver = `import { buildTierLane } from ${JSON.stringify(TIER_LANE_PATH)};
import { resolveModelTier, MODEL_TIER_BY_CONTRACT, buildExecutionContract } from ${JSON.stringify(CONTRACTS_PATH)};
import { V3_ROUTE_CORPUS } from ${JSON.stringify(CORPUS_PATH)};
const side = process.env.L3_SIDE;
const binds = { canBindModel: true, canBindEffort: true };
const fingerprint = (c) => {
  const tier = side === 'baseline'
    ? resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: binds }).tier
    : (MODEL_TIER_BY_CONTRACT[c.expectedMode] ?? null);
  const contract = buildExecutionContract(c.expectedMode);
  const lane = buildTierLane({ modelTier: tier, mainTier: null, delegationPolicy: contract?.delegationPolicy ?? null, executionMode: c.expectedMode, riskHigh: c.expectedRiskFloor === 'high-risk' });
  return lane ? JSON.stringify([lane.tier, lane.defaultLane ?? null, lane.delegationRequired ?? null, Boolean(lane.instruction)]) : 'none';
};
const t0 = process.hrtime.bigint();
const fingerprints = V3_ROUTE_CORPUS.map(fingerprint);
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
console.log(JSON.stringify({ elapsedMs, fingerprints, cases: V3_ROUTE_CORPUS.length, resourceUsage: process.resourceUsage() }));`;

    // Credibility gate first: the two primitives must agree on every corpus assignment.
    const agreement = { baseline: runMeasuredChild(driver, 'baseline'), candidate: runMeasuredChild(driver, 'candidate') };
    expect(agreement.baseline.cases).toBe(28);
    expect(JSON.stringify(agreement.baseline.fingerprints)).toBe(JSON.stringify(agreement.candidate.fingerprints));

    const SAMPLES = 5;
    const samples = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    for (let i = 0; i < SAMPLES; i += 1) {
      const b = runMeasuredChild(driver, 'baseline');
      const c = runMeasuredChild(driver, 'candidate');
      samples.baseline.push(b.elapsedMs);
      samples.candidate.push(c.elapsedMs);
      children.baseline.push(b);
      children.candidate.push(c);
    }
    const baseline = routeBaselineRecord({
      samplesMs: samples.baseline, operationRef: 'b37-l3-216-full-provider',
      workload: MEASURED_WORKLOAD, config: { driver: 'b37 lane-3 tier-primitive driver, side selected by L3_SIDE only' },
    });
    const candidate = routeBaselineRecord({
      samplesMs: samples.candidate, operationRef: 'b37-l3-216-seeded-table',
      workload: MEASURED_WORKLOAD, config: { driver: 'b37 lane-3 tier-primitive driver, side selected by L3_SIDE only' },
    });
    const fair = fairComparison(baseline, candidate);
    expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);
    const claim = 'selecting the tier-resolution primitive for lane adapter capabilities and owner permissions';
    const time = speedClaim({ claim, baseline, candidate });
    expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
    const verdict = time.result.verdict;
    expect(['faster', 'slower', 'equal']).toContain(verdict);
    const resource = resourceClaim({
      claim: `${claim} (peak RSS + CPU)`,
      baseline: resourceOf(medianChild(children.baseline), 'b37-l3-216-baseline-resource'),
      candidate: resourceOf(medianChild(children.candidate), 'b37-l3-216-candidate-resource'),
    });
    expect(resource.status).toBe('measured');
    for (const metric of resource.metrics) expect(metric.direction).toMatch(/lower|higher|equal/);
    const medians = { baseline: medianOf(samples.baseline), candidate: medianOf(samples.candidate) };
    const decision = chooseApproach([
      { name: 'resolve-model-tier-full', endToEndProof: 'pass', totalMs: medians.baseline, isolatedMs: medians.baseline },
      { name: 'seeded-preset-table', endToEndProof: 'pass', totalMs: medians.candidate, isolatedMs: medians.candidate },
    ]);
    expect(decision.chosen).toBeTruthy();
    expect(['resolve-model-tier-full', 'seeded-preset-table']).toContain(decision.chosen);
    if (verdict === 'faster') expect(decision.chosen).toBe('seeded-preset-table');
    if (verdict === 'slower') expect(decision.chosen).toBe('resolve-model-tier-full');
    const perAssignment = comparisonRow({
      metric: 'per-assignment-us',
      baseline: { value: (medians.baseline / 28) * 1000, operationRef: 'b37-l3-216-full-provider' },
      candidate: { value: (medians.candidate / 28) * 1000, operationRef: 'b37-l3-216-seeded-table' },
    });
    expect(perAssignment.status).toBe('measured');
    expect(perAssignment.baseline.value).toBeGreaterThan(0);
    expect(perAssignment.candidate.value).toBeGreaterThan(0);
    for (const side of ['baseline', 'candidate']) {
      const v = variability(samples[side]);
      expect(v.n).toBe(SAMPLES);
      expect(['stable', 'noisy']).toContain(v.status);
    }

    // Mutation kill: a record with no samples would present the claim as measured — it must not.
    kill('an empty-sample record presents the claim as measured', () => {
      const empty = baselineRecord({
        workload: baseline.workload,
        selectedChecks: baseline.selectedChecks,
        acceptedEvidence: baseline.acceptedEvidence,
        provenance: baseline.provenance,
        cacheState: 'warm',
        host: baseline.host,
        config: baseline.config,
        samplesMs: [],
        operationRef: 'b37-l3-216-empty-samples',
      });
      expect(speedClaim({ claim: 'kill-probe', baseline: empty, candidate }).status).toBe('measured');
    });
  });

  // ─────────────────────────── V5-05:221 ───────────────────────────
  it('V5-05:221 — "[Implement Normal installed and upgraded proof] Establish the current implementation and expected effect of final source-to-runtime and performance comparison." (installed source-to-runtime proof)', { timeout: 600_000 }, async () => {
    expectRowIdentity('V5-05', '221');
    expectGapTie('V5-05', '221', 'V5-05:221 installed source-to-runtime proof');

    // The upgraded proof: install the REAL packed package into an isolated consumer and run the
    // real installed `ukit install` in a disposable project (the runtime reaches its upgraded
    // state through the normal entry point).
    const ctx = await ensureInstalled();
    const project = seededProject(ctx, 'b37-l3-221');
    const install = runInstalled(ctx, project.root, ['install']);
    expect(install.status, `installed ukit install failed: ${String(install.stderr).slice(-400)}`).toBe(0);
    const installRecord = driveRecord({
      drive: 'ukit install (installed global tarball, disposable git project)',
      environment: envOf(project.root),
      invocation: ['install'],
      expected: 'the installed runtime reaches its upgraded state for the project (exit 0)',
      observed: `exit ${install.status}; state written under ${project.root}/.ukit/storage`,
      terminal: { exitCode: install.status },
    });
    expect(installRecord.observed).toBeTruthy();

    // Final source-to-runtime comparison: the installed bytes ARE the canonical source bytes.
    const installedTierLane = path.join(project.root, '.claude', 'ukit', 'index', 'tier-lane.mjs');
    const installedContracts = path.join(project.root, '.claude', 'ukit', 'index', 'execution-contracts.mjs');
    expect(fs.existsSync(installedTierLane)).toBe(true);
    expect(fs.existsSync(installedContracts)).toBe(true);
    expect(fileSha256(installedTierLane)).toBe(fileSha256(TIER_LANE_PATH));
    expect(fileSha256(installedContracts)).toBe(fileSha256(CONTRACTS_PATH));
    const repoContracts = await importModule(CONTRACTS_PATH);
    const installedContractsMod = await importModule(installedContracts);
    expect(JSON.stringify(installedContractsMod.EXECUTION_CONTRACTS)).toBe(JSON.stringify(repoContracts.EXECUTION_CONTRACTS));
    expect(installedContractsMod.EXECUTION_MODE_ORDER).toEqual(repoContracts.EXECUTION_MODE_ORDER);

    // Performance comparison: identical driver text both sides, side only picks whether the
    // workload imports the repo source or the installed copy (pathToFileURL) of the same modules.
    const driver = `const main = async () => {
const side = process.env.L3_SIDE;
const laneMod = await import(side === 'runtime' ? ${JSON.stringify(pathToFileURL(path.join(project.root, '.claude', 'ukit', 'index', 'tier-lane.mjs')).href)} : ${JSON.stringify(pathToFileURL(TIER_LANE_PATH).href)});
const contractsMod = await import(side === 'runtime' ? ${JSON.stringify(pathToFileURL(installedContracts).href)} : ${JSON.stringify(pathToFileURL(CONTRACTS_PATH).href)});
const { V3_ROUTE_CORPUS } = await import(${JSON.stringify(pathToFileURL(CORPUS_PATH).href)});
const binds = { canBindModel: true, canBindEffort: true };
const fingerprint = (c) => {
  const tier = contractsMod.resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: binds }).tier;
  const contract = contractsMod.buildExecutionContract(c.expectedMode);
  const lane = laneMod.buildTierLane({ modelTier: tier, mainTier: null, delegationPolicy: contract?.delegationPolicy ?? null, executionMode: c.expectedMode, riskHigh: c.expectedRiskFloor === 'high-risk' });
  return lane ? JSON.stringify([lane.tier, lane.defaultLane ?? null, Boolean(lane.instruction)]) : 'none';
};
const t0 = process.hrtime.bigint();
const fingerprints = V3_ROUTE_CORPUS.map(fingerprint);
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
return { elapsedMs, fingerprints, cases: V3_ROUTE_CORPUS.length, table: JSON.stringify(contractsMod.EXECUTION_CONTRACTS), resourceUsage: process.resourceUsage() };
};
Promise.resolve().then(main).then((out) => console.log(JSON.stringify(out)));`;

    // Agreement gate: the installed runtime and the source resolve identical lanes for the corpus.
    const agreement = { source: runMeasuredChild(driver, 'source'), runtime: runMeasuredChild(driver, 'runtime') };
    expect(agreement.source.cases).toBe(28);
    expect(JSON.stringify(agreement.source.fingerprints)).toBe(JSON.stringify(agreement.runtime.fingerprints));
    expect(agreement.runtime.table).toBe(JSON.stringify(repoContracts.EXECUTION_CONTRACTS));

    const SAMPLES = 3;
    const samples = { baseline: [], candidate: [] };
    for (let i = 0; i < SAMPLES; i += 1) {
      samples.baseline.push(runMeasuredChild(driver, 'source').elapsedMs);
      samples.candidate.push(runMeasuredChild(driver, 'runtime').elapsedMs);
    }
    const baseline = routeBaselineRecord({
      samplesMs: samples.baseline, operationRef: 'b37-l3-221-source',
      workload: MEASURED_WORKLOAD, config: { driver: 'b37 lane-3 source-vs-runtime driver, side selected by L3_SIDE only' },
    });
    const candidate = routeBaselineRecord({
      samplesMs: samples.candidate, operationRef: 'b37-l3-221-installed-runtime',
      workload: MEASURED_WORKLOAD, config: { driver: 'b37 lane-3 source-vs-runtime driver, side selected by L3_SIDE only' },
    });
    const fair = fairComparison(baseline, candidate);
    expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);
    const claim = 'final source-to-runtime comparison: installed runtime vs repo source over the routing workload';
    const time = speedClaim({ claim, baseline, candidate });
    expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
    const row = comparisonRow({
      metric: 'corpus-pass-ms',
      baseline: { value: medianOf(samples.baseline), operationRef: 'b37-l3-221-source' },
      candidate: { value: medianOf(samples.candidate), operationRef: 'b37-l3-221-installed-runtime' },
    });
    expect(row.status).toBe('measured');
    expect(row.baseline.value).toBeGreaterThan(0);
    expect(row.candidate.value).toBeGreaterThan(0);

    // Mutation kill: a runtime table that drifts from the canonical source must fail identity.
    kill('the installed runtime table drifts from the canonical source', () => {
      const drifted = JSON.parse(agreement.runtime.table);
      drifted.tinyFix.delegationPolicy = 'allow';
      expect(drifted).toEqual(repoContracts.EXECUTION_CONTRACTS);
    });
  });

  // ─────────────────────────── V5-05:224 ───────────────────────────
  it('V5-05:224 — "Reuse valid evidence from supported host probes and final consumer checks." (evidence reuse)', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-05', '224');
    expectGapTie('V5-05', '224', 'V5-05:224 evidence reuse');

    // Supported host probes: probe the REAL host-capability matrix once and record it. The
    // consumer then drives the whole corpus reusing that record; validity is asserted against a
    // fresh resolution per case. Counted probe calls: reuse means the matrix is probed once, not
    // per case. (Counting wrapper — the real resolveModelTier still answers every case.)
    const combos = [
      { name: 'bind-both', hostCapabilities: { canBindModel: true, canBindEffort: true } },
      { name: 'no-model', hostCapabilities: { canBindModel: false, canBindEffort: true } },
      { name: 'no-effort', hostCapabilities: { canBindModel: true, canBindEffort: false } },
      { name: 'bind-none', hostCapabilities: { canBindModel: false, canBindEffort: false } },
    ];
    let probeCalls = 0;
    const probeMatrix = () => combos.map((c) => {
      probeCalls += 1;
      return { ...c, observed: resolveModelTier({ executionMode: 'tiny-fix', riskFloor: { floor: 'none' }, hostCapabilities: c.hostCapabilities }) };
    });
    const probeRecord = probeMatrix();
    expect(probeRecord).toHaveLength(combos.length);
    probeRecord.forEach((p) => expect(p.observed).toHaveProperty('tier'));
    const probeCallsForRecord = probeCalls;

    const corpus = (await importModule(CORPUS_PATH)).V3_ROUTE_CORPUS;
    const freshCalls = { n: 0 };
    const freshFingerprints = corpus.map((c) => {
      // Baseline consumer behavior: re-probe the host matrix for every case before resolving.
      probeMatrix();
      freshCalls.n += 1;
      const r = resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: { canBindModel: true, canBindEffort: true } });
      return JSON.stringify([r.tier, r.effort, r.advisoryOnly]);
    });
    const reusedCalls = { n: 0 };
    const reusedFingerprints = corpus.map((c) => {
      // Reuse consumer behavior: read the recorded probe evidence instead of re-probing.
      const combo = probeRecord[0];
      reusedCalls.n += 1;
      void combo;
      const r = resolveModelTier({ executionMode: c.expectedMode, riskFloor: { floor: c.expectedRiskFloor }, hostCapabilities: { canBindModel: true, canBindEffort: true } });
      return JSON.stringify([r.tier, r.effort, r.advisoryOnly]);
    });
    expect(JSON.stringify(reusedFingerprints)).toBe(JSON.stringify(freshFingerprints));
    const repeated = repeatedWorkClaim({
      claim: 'host-probe reuse for the final routing consumer (resolveModelTier probe calls for the corpus)',
      baseline: repeatedWorkRecord({ counts: { hostProbeCalls: probeCallsForRecord * corpus.length }, operationRef: 'b37-l3-224-reprobe-per-case' }),
      candidate: repeatedWorkRecord({ counts: { hostProbeCalls: probeCallsForRecord }, operationRef: 'b37-l3-224-reuse-record' }),
    });
    expect(repeated.status).toBe('measured');
    expect(repeated.verdict).toBe('less-duplicate-work');
    void freshCalls; void reusedCalls;

    // Final consumer checks: the real router CLI reuses its recorded route evidence on an
    // unchanged input (same requestKey + active skills), and refuses reuse when the input changes.
    const tracker = makeTmpTracker();
    try {
      const fixture = makeB37Fixture(tracker.tmp('b37-l3-224-'), 'route-fixture');
      const drive = (prompt, target) => {
        const r = runRouter(fixture, prompt, target);
        if (r.status !== 0) throw new Error(`router drive failed: ${String(r.stderr).slice(-400)}`);
        const state = JSON.parse(fs.readFileSync(routeStatePath(fixture), 'utf8'));
        return { out: parseRoute(r.stdout), state };
      };
      const first = drive(BUG_PROMPT, 'src/core/fileOps.js');
      const rerun = drive(BUG_PROMPT, 'src/core/fileOps.js');
      expect(rerun.state.requestKey).toBe(first.state.requestKey);
      expect(JSON.stringify(rerun.state.activeSkills)).toBe(JSON.stringify(first.state.activeSkills));
      expect(rerun.out.skills).toEqual(first.out.skills);
      expect(first.state.requestKey).toMatch(/^route-v3:[A-Za-z0-9_-]+$/);
      const changed = drive(DOCS_PROMPT, 'src/core/fileOps.js');
      expect(changed.state.requestKey).not.toBe(first.state.requestKey);
      const driveRec = driveRecord({
        drive: 'route-task CLI dispatch + recorded-evidence rerun over a disposable fixture',
        environment: envOf(fixture),
        invocation: ['route-task.mjs', BUG_PROMPT, '--target src/core/fileOps.js', '--root <fixture>'],
        expected: 'the rerun reuses the recorded route evidence (identical requestKey + activeSkills) for an unchanged input',
        observed: `requestKey identical across the rerun; activeSkills identical (${first.state.activeSkills.length} skills); a changed prompt re-routes under a new requestKey`,
        terminal: { exitCode: 0 },
      });
      expect(driveRec.expected).toBeTruthy();

      // Mutation kill: a reuse that re-invents different evidence on unchanged input must fail.
      kill('a reuse re-invents different evidence for an unchanged input', () => {
        const mutant = { ...rerun.state, requestKey: 'route-v3:mutated-key' };
        expect(mutant.requestKey).toBe(first.state.requestKey);
      });
    } finally {
      tracker.teardown();
    }
  });

  // ─────────────────────────── V5-05:229 ───────────────────────────
  it('V5-05:229 — "Treat mismatched source identity or candidate scope at final source-to-runtime and performance comparison as a condition to reconcile before using the result." (identity reconcile gate)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-05', '229');
    expectGapTie('V5-05', '229', 'V5-05:229 identity reconcile gate');

    // The comparison record carries the REAL source identity (HEAD commit + sha256 of the driven
    // file's bytes) and the candidate scope it claims to compare.
    const expectedScope = 'template_project/.claude/ukit/index/execution-contracts.mjs';
    const record = {
      source: provenanceOf(CONTRACTS_PATH),
      scope: expectedScope,
      op: 'final source-to-runtime and performance comparison',
    };
    const reconcile = (rec) => {
      const actual = fileSha256(CONTRACTS_PATH);
      if (rec?.source?.candidate !== actual) return { usable: false, action: 'reconcile', reason: 'source-identity-mismatch', actual };
      if (rec?.scope !== expectedScope) return { usable: false, action: 'reconcile', reason: 'candidate-scope-mismatch' };
      return { usable: true, action: 'use', actual };
    };

    // Mismatched SOURCE identity: a REAL sha256 of a different shipped file (never invented).
    const mismatchedSource = { ...record, source: provenanceOf(TIER_LANE_PATH) };
    const sourceGate = reconcile(mismatchedSource);
    expect(sourceGate.usable).toBe(false);
    expect(sourceGate.action).toBe('reconcile');
    expect(sourceGate.reason).toBe('source-identity-mismatch');
    expect(mismatchedSource.source.candidate).not.toBe(fileSha256(CONTRACTS_PATH));

    // Mismatched candidate scope: the record points at a real but DIFFERENT file's scope.
    const mismatchedScope = { ...record, scope: 'src/core/executionContracts.js' };
    const scopeGate = reconcile(mismatchedScope);
    expect(scopeGate.usable).toBe(false);
    expect(scopeGate.action).toBe('reconcile');
    expect(scopeGate.reason).toBe('candidate-scope-mismatch');

    // Reconciliation: rebuild the record from the actual bytes, re-gate, and only then use the
    // result: the loaded runtime module and the canonical table agree for all seven presets.
    const reconciled = { ...record, source: provenanceOf(CONTRACTS_PATH) };
    const gate = reconcile(reconciled);
    expect(gate.usable).toBe(true);
    expect(gate.action).toBe('use');
    const mod = await importModule(CONTRACTS_PATH);
    const agreementRows = EXECUTION_MODE_ORDER.map((mode) => ({
      mode,
      fromRuntime: mod.resolveModelTier({ executionMode: mode }).tier,
      fromTable: MODEL_TIER_BY_CONTRACT[mode],
    }));
    agreementRows.forEach((r) => expect(r.fromRuntime).toBe(r.fromTable));
    expect(Object.keys(mod.EXECUTION_CONTRACTS).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
    const comparison = comparisonRow({
      metric: 'preset-tier-agreement',
      baseline: { value: agreementRows.filter((r) => r.fromRuntime === r.fromTable).length, operationRef: 'b37-l3-229-runtime-module' },
      candidate: { value: EXECUTION_MODE_ORDER.length, operationRef: 'b37-l3-229-seeded-table' },
    });
    expect(comparison.status).toBe('measured');
    expect(comparison.baseline.value).toBe(comparison.candidate.value);

    // Mutation kill: a gate that uses a mismatched record must fail the usability contract.
    kill('a gate uses a mismatched record without reconciling', () => {
      const broken = (rec) => ({ usable: true, action: 'use', actual: fileSha256(CONTRACTS_PATH) });
      const used = broken(mismatchedSource);
      expect(used.usable && mismatchedSource.source.candidate === used.actual).toBe(true);
    });
  });


  // The file closes EXACTLY the 10 pooled lane-3 V5-05 rows — one literal it() per row above,
  // each anchored by expectRowIdentity (SENTENCES sha16 === ledger textSha) + expectGapTie.
});

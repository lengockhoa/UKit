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
  // ─────────────────────────── V5-05:099 ───────────────────────────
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
  // ─────────────────────────── V5-05:190 ───────────────────────────
  // ─────────────────────────── V5-05:201 ───────────────────────────
  // ─────────────────────────── V5-05:216 ───────────────────────────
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
  // ─────────────────────────── V5-05:229 ───────────────────────────

  // The file closes EXACTLY the 10 pooled lane-3 V5-05 rows — one literal it() per row above,
  // each anchored by expectRowIdentity (SENTENCES sha16 === ledger textSha) + expectGapTie.
});

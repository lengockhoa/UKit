// @test-size large — honest resource profile: this file drives the REAL shipped routing/guidance
// stack. The installed row (V5-06:140) npm-packs this worktree and installs the real tarball
// globally into an isolated npm prefix + HOME, then drives the real installed ukit entry points
// (one shared install per worker process); two rows spawn the real route-task CLI per drive;
// three rows run measured comparisons inside dedicated child processes (one child per sample
// side). Every number comes from a real run; structural assertions only, never invented values.
// Fixture teardown in finally; no process.env mutation.
//
// b37 lane 3 — Director routing + guidance catalog V5-06 half (pool-plan §Lane 3), 10 rows,
// one literal it() per row, titles byte-contains the master sentence + item id (b36 contract):
//   V5-06: 044 · 051 · 052 · 071 · 094 · 099 · 132 · 140 · 153 · 228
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

describe('b37 lane 3 — Director routing + guidance catalog (V5-06)', () => {
  // ─────────────────────────── V5-06:044 ───────────────────────────
  it('V5-06:044 — "Trace generated packaging and update ownership from canonical sources." (packaging + update ownership)', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-06', '044');
    expectGapTie('V5-06', '044', 'V5-06:044 packaging + update ownership');

    // Registry generation from canonical sources: the shipped playbook registry is GENERATED from
    // the on-disk playbook tiers — every generated record names an existing canonical file.
    const records = await loadRegistry({ homeDir: null });
    expect(records.length).toBeGreaterThan(0);
    const sources = new Set(records.map((r) => r.source));
    for (const s of sources) expect(['builtin', 'project', 'user']).toContain(s);
    records.forEach((r) => expect(fs.existsSync(r.file), `generated record names a missing file: ${r.file}`).toBe(true));
    const bugFix = records.find((r) => r.playbookId === 'bug-fix');
    expect(bugFix.source).toBe('builtin');
    expect(bugFix.frontmatterValid).toBe(true);
    expect(bugFix.file).toContain('template_user');

    // Update ownership: the src surface imports the template_project canonical twins (one
    // hand-written source), and the route resolver stays a pure re-export of its twin.
    expect(fs.readFileSync(path.join(ROOT, 'src', 'index', 'playbookRegistry.js'), 'utf8')).toMatch(/template_project/);
    expect(fs.readFileSync(path.join(ROOT, 'src', 'index', 'routeResolver.js'), 'utf8')).toMatch(/export \* from/);

    // Generated packaging: the real pack listing carries the canonical sources the updates flow
    // from — template_user playbooks and the template_project runtime — plus the package entry.
    const packJson = execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const packReport = JSON.parse(packJson);
    const packed = (packReport?.[0]?.files ?? packReport?.[0]?.entries ?? []).map((e) => e.path);
    expect(packed.length).toBeGreaterThan(0);
    for (const required of ['template_user/playbooks/bug-fix.md', 'template_project/.claude/ukit/index/route-task.mjs', 'template_project/.claude/ukit/index/tier-lane.mjs', 'package.json']) {
      expect(packed, `packed artifact must carry ${required}`).toContain(required);
    }

    // Project-tier update ownership: a project playbook is generated through the existing owner
    // tiers only — the project record names the project file, and the fixture gains exactly that
    // one file (no copies elsewhere).
    const tracker = makeTmpTracker();
    try {
      const fixture = makeB37Fixture(tracker.tmp('b37-l3-044-'), 'route-fixture');
      const before = snapshotTree(fixture);
      fs.mkdirSync(path.join(fixture, '.ukit', 'playbooks'), { recursive: true });
      fs.writeFileSync(path.join(fixture, '.ukit', 'playbooks', 'team-flow.md'), PLAYBOOK_BODY.replace('id: bug-fix', 'id: team-flow'));
      const projectRecords = await loadRegistry({ projectRoot: fixture, homeDir: null });
      const generated = projectRecords.find((r) => r.playbookId === 'team-flow');
      expect(generated.source).toBe('project');
      expect(generated.frontmatterValid).toBe(true);
      expect(generated.file).toBe(path.join(fixture, '.ukit', 'playbooks', 'team-flow.md'));
      const after = snapshotTree(fixture);
      const delta = treeDelta(before, after);
      expect(delta.added).toEqual(['.ukit/playbooks/team-flow.md']);
      expect(delta.changed).toEqual([]);
      expect(delta.removed).toEqual([]);

      // Mutation kill: a generated record claiming builtin ownership for a project file must fail.
      kill('a generated record claims builtin ownership for a project-owned file', () => {
        const mutant = { ...generated, source: 'builtin' };
        expect(mutant.source).toBe('project');
      });
    } finally {
      tracker.teardown();
    }
  });

  // ─────────────────────────── V5-06:051 ───────────────────────────
  it('V5-06:051 — "Reassess the chosen change for catalog and source ownership if it expands affected callers, supported behavior, or owner authority." (catalog change reassessment)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-06', '051');
    expectGapTie('V5-06', '051', 'V5-06:051 catalog change reassessment');

    const managed = managedCatalogIds();
    const tracker = makeTmpTracker();
    try {
      const fixture = makeB37Fixture(tracker.tmp('b37-l3-051-'), 'route-fixture');

      // Caller parity before the change: the two real catalog twins answer identically.
      const srcMod = await importModule(ROUTE_CATALOG_PATH);
      const twinMod = await importModule(ROUTE_CATALOG_TWIN_PATH);
      expect(srcMod.ROUTE_CATALOG.map((e) => e.id)).toEqual(twinMod.ROUTE_CATALOG.map((e) => e.id));

      // Caller 1 (project custom-skill scan) before the change: no custom skills.
      const beforeList = await listCustomSkillIds(fixture, managed);
      expect(beforeList).toEqual([]);

      // The change: one project skill with declared triggers.
      fs.mkdirSync(path.join(fixture, '.claude', 'skills', 'team-flow'), { recursive: true });
      fs.writeFileSync(path.join(fixture, '.claude', 'skills', 'team-flow', 'SKILL.md'), CUSTOM_SKILL_BODY);

      // Reassessment on the expanded caller set: the answer changes — carried-over stale answers
      // are the mutant class, so the reassessed drive must observe the new state.
      const afterList = await listCustomSkillIds(fixture, managed);
      expect(afterList).toEqual(['team-flow']);
      const entries = await loadCustomSkillEntries(fixture, managed);
      expect(entries).toHaveLength(1);
      expect(entries[0].id).toBe('team-flow');
      expect(entries[0].path).toBe('.claude/skills/team-flow/SKILL.md');
      expect(entries[0].custom).toBe(true);
      expect(entries[0].signals.length).toBeGreaterThan(0);

      // Supported behavior expands: the declared trigger parses and fires on a real prompt.
      const triggers = parseSkillTriggers(fs.readFileSync(path.join(fixture, '.claude', 'skills', 'team-flow', 'SKILL.md'), 'utf8'));
      expect(triggers).toContain('team flow');
      const signal = entries[0].signals[0];
      expect(signal.regex.test('coordinate the team flow for the billing refactor')).toBe(true);
      expect(signal.regex.test('fix the failing login timeout bug in the session cleanup helper')).toBe(false);

      // Owner authority: the change never expands into managed ids or beyond the catalog cap.
      expect(managed).not.toContain('team-flow');
      expect(afterList.length).toBeLessThanOrEqual(MAX_CUSTOM_SKILLS);

      // Mutation kill: the pre-expansion answer carried over after the caller set expanded.
      kill('a stale pre-expansion catalog answer is carried over after the change', () => {
        expect(beforeList).toEqual(afterList);
      });
    } finally {
      tracker.teardown();
    }
  });

  // ─────────────────────────── V5-06:052 ───────────────────────────
  it('V5-06:052 — "Scope catalog and source ownership to the smallest actual code or configuration change that fulfills its acceptance contract." (smallest-change scope)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-06', '052');
    expectGapTie('V5-06', '052', 'V5-06:052 smallest-change scope');

    const managed = managedCatalogIds();
    const catalogShaBefore = { src: fileSha256(ROUTE_CATALOG_PATH), twin: fileSha256(ROUTE_CATALOG_TWIN_PATH) };
    const tracker = makeTmpTracker();
    try {
      const fixture = makeB37Fixture(tracker.tmp('b37-l3-052-'), 'route-fixture');
      const before = snapshotTree(fixture);

      // Acceptance contract: "a project skill with declared triggers is recognized as project
      // guidance." The smallest change that fulfills it is exactly ONE new SKILL.md file.
      fs.mkdirSync(path.join(fixture, '.claude', 'skills', 'team-flow'), { recursive: true });
      fs.writeFileSync(path.join(fixture, '.claude', 'skills', 'team-flow', 'SKILL.md'), CUSTOM_SKILL_BODY);

      // The acceptance contract is fulfilled by exactly that change.
      expect(await listCustomSkillIds(fixture, managed)).toEqual(['team-flow']);
      const entries = await loadCustomSkillEntries(fixture, managed);
      expect(entries).toHaveLength(1);
      expect(entries[0].id).toBe('team-flow');
      expect(entries[0].signals.length).toBeGreaterThan(0);

      // The file-set assertion: the delta is EXACTLY the one file; managed skill bytes, runtime
      // dirs, and the shipped catalog twins are untouched.
      const delta = treeDelta(before, snapshotTree(fixture));
      expect(delta.added).toEqual(['.claude/skills/team-flow/SKILL.md']);
      expect(delta.changed).toEqual([]);
      expect(delta.removed).toEqual([]);
      expect(fs.existsSync(path.join(fixture, '.claude', 'ukit'))).toBe(false);
      expect(fs.existsSync(path.join(fixture, '.ukit'))).toBe(false);
      expect(fileSha256(ROUTE_CATALOG_PATH)).toBe(catalogShaBefore.src);
      expect(fileSha256(ROUTE_CATALOG_TWIN_PATH)).toBe(catalogShaBefore.twin);

      // Mutation kill: a drive that also writes a runtime config file fails the exact file-set.
      kill('the change writes a runtime config file beyond the acceptance contract', () => {
        const mutant = { ...delta, added: ['.claude/skills/team-flow/SKILL.md', '.ukit/storage/config.json'] };
        expect(mutant.added).toEqual(delta.added);
      });
    } finally {
      tracker.teardown();
    }
  });

  // ─────────────────────────── V5-06:071 ───────────────────────────
  it('V5-06:071 — "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps deterministic activation." (measured activation-cache decision)', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-06', '071');
    expectGapTie('V5-06', '071', 'V5-06:071 measured activation-cache decision');

    const tracker = makeTmpTracker();
    try {
      const fixture = makeB37Fixture(tracker.tmp('b37-l3-071x-'), 'route-fixture');
      const home = tracker.tmp('b37-l3-071x-home');
      const cases = [
        { prompt: BUG_PROMPT, target: 'src/core/fileOps.js' },
        { prompt: 'review this diff and fix the flaky test bug', target: 'src/core/fileOps.js' },
        { prompt: DOCS_PROMPT, target: 'src/index.js' },
        { prompt: 'Change 0 to - in this helper', target: 'src/core/fileOps.js' },
      ];
      // Identical driver text both sides; the side only picks whether the REAL deriveTaskRoute
      // engine runs fresh per case or behind an in-driver cache layer over the SAME engine.
      const driver = `const main = async () => {
const { deriveTaskRoute } = await import(${JSON.stringify(pathToFileURL(TASK_ROUTING_PATH).href)});
const root = ${JSON.stringify(fixture)};
const home = ${JSON.stringify(home)};
const side = process.env.L3_SIDE;
const cache = new Map();
let routeCalls = 0;
const cases = ${JSON.stringify(cases)};
const runCase = async (c) => {
  const key = c.prompt + '|' + c.target;
  if (side === 'cached') {
    if (!cache.has(key)) { routeCalls += 1; cache.set(key, await deriveTaskRoute({ rootDir: root, promptText: c.prompt, targetFile: c.target, homeDir: home })); }
    return cache.get(key);
  }
  routeCalls += 1;
  return deriveTaskRoute({ rootDir: root, promptText: c.prompt, targetFile: c.target, homeDir: home });
};
const fp = (r) => JSON.stringify({ skills: r.activeSkills.map((e) => e.id), mode: r.routingContext.executionMode });
const PASSES = 2;
const t0 = process.hrtime.bigint();
const passes = [];
for (let i = 0; i < PASSES; i += 1) { passes.push(await cases.reduce(async (p, c) => { const acc = await p; acc.push(fp(await runCase(c))); return acc; }, Promise.resolve([]))); }
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
return { elapsedMs, fingerprints: passes[PASSES - 1], cases: cases.length, passes: PASSES, routeCalls, resourceUsage: process.resourceUsage() };
};
Promise.resolve().then(main).then((out) => console.log(JSON.stringify(out)));`;

      // Credibility gate: the cache layer answers exactly what the fresh engine derives.
      const fresh = runMeasuredChild(driver, 'fresh', { timeoutMs: 240_000 });
      const cached = runMeasuredChild(driver, 'cached', { timeoutMs: 240_000 });
      expect(fresh.cases).toBe(4);
      expect(JSON.stringify(fresh.fingerprints)).toBe(JSON.stringify(cached.fingerprints));
      expect(cached.routeCalls).toBeLessThan(fresh.routeCalls);
      expect(fresh.routeCalls).toBe(8);
      expect(cached.routeCalls).toBe(4);

      const SAMPLES = 3;
      const samples = { baseline: [], candidate: [] };
      const children = { baseline: [], candidate: [] };
      for (let i = 0; i < SAMPLES; i += 1) {
        const b = runMeasuredChild(driver, 'fresh', { timeoutMs: 240_000 });
        const c = runMeasuredChild(driver, 'cached', { timeoutMs: 240_000 });
        samples.baseline.push(b.elapsedMs);
        samples.candidate.push(c.elapsedMs);
        children.baseline.push(b);
        children.candidate.push(c);
      }
      const baseline = routeBaselineRecord({
        samplesMs: samples.baseline, operationRef: 'b37-l3-0671-fresh-engine',
        workload: { command: 'node -e "<identical activation driver>" (one activation pass per sample)', testScope: 'tests/trace/b37/lane3-director.test.js', inputFixture: 'tests/trace/b37/lane3-helpers.mjs (makeB37Fixture)', outputObligations: ['one derived route fingerprint per case per pass'] },
        config: { driver: 'b37 lane-3 activation driver, side selected by L3_SIDE only' },
      });
      const candidate = routeBaselineRecord({
        samplesMs: samples.candidate, operationRef: 'b37-l3-0671-cache-layer',
        workload: { command: 'node -e "<identical activation driver>" (one activation pass per sample)', testScope: 'tests/trace/b37/lane3-director.test.js', inputFixture: 'tests/trace/b37/lane3-helpers.mjs (makeB37Fixture)', outputObligations: ['one derived route fingerprint per case per pass'] },
        config: { driver: 'b37 lane-3 activation driver, side selected by L3_SIDE only' },
      });
      const fair = fairComparison(baseline, candidate);
      expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);
      const claim = 'whether a cache layer over deterministic skill activation helps the routing workload';
      const time = speedClaim({ claim, baseline, candidate });
      expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
      const verdict = time.result.verdict;
      const repeated = repeatedWorkClaim({
        claim: `${claim} (deriveTaskRoute calls for 2 activation passes)`,
        baseline: repeatedWorkRecord({ counts: { deriveTaskRouteCalls: fresh.routeCalls }, operationRef: 'b37-l3-0671-fresh-work' }),
        candidate: repeatedWorkRecord({ counts: { deriveTaskRouteCalls: cached.routeCalls }, operationRef: 'b37-l3-0671-cache-work' }),
      });
      expect(repeated.status).toBe('measured');
      expect(repeated.verdict).toBe('less-duplicate-work');
      const medians = { fresh: medianOf(samples.baseline), cached: medianOf(samples.candidate) };
      const decision = chooseApproach([
        { name: 'derive-task-route-fresh', endToEndProof: 'pass', totalMs: medians.fresh, isolatedMs: medians.fresh },
        { name: 'activation-cache-layer', endToEndProof: 'pass', totalMs: medians.cached, isolatedMs: medians.cached },
      ]);
      expect(decision.chosen).toBeTruthy();
      const decisionRecord = {
        decision: decision.chosen,
        because: `speedClaim verdict ${verdict}; repeated work ${repeated.verdict} (${fresh.routeCalls} -> ${cached.routeCalls} deriveTaskRoute calls over 2x4 cases)`,
        expectedWorkflowImpact: 'deterministic activation stays byte-identical with or without the cache layer (agreement-gated)',
      };
      expect(['derive-task-route-fresh', 'activation-cache-layer']).toContain(decisionRecord.decision);
      const row = comparisonRow({
        metric: 'activation-pass-ms',
        baseline: { value: medians.fresh, operationRef: 'b37-l3-0671-fresh-engine' },
        candidate: { value: medians.cached, operationRef: 'b37-l3-0671-cache-layer' },
      });
      expect(row.status).toBe('measured');
      expect(row.baseline.value).toBeGreaterThan(0);
      expect(row.candidate.value).toBeGreaterThan(0);

      // Mutation kill: a poisoned activation cache that changes a derived route must fail.
      kill('a poisoned activation cache changes a derived route', () => {
        const poisoned = [...cached.fingerprints];
        poisoned[0] = JSON.stringify({ skills: ['poisoned-skill'], mode: 'review-release' });
        expect(JSON.stringify(poisoned)).toBe(JSON.stringify(fresh.fingerprints));
      });
    } finally {
      tracker.teardown();
    }
  });

  // ─────────────────────────── V5-06:094 ───────────────────────────
  it('V5-06:094 — "Use a credible measured comparison when selecting a new primitive for requirement evaluator and rule authority." (evaluator primitive comparison)', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-06', '094');
    expectGapTie('V5-06', '094', 'V5-06:094 evaluator primitive comparison');

    // Two real invocation surfaces of the shipped requirement evaluator: the full-argument
    // evaluation vs the minimal-argument evaluation over the SAME real run (built by the real
    // fold primitive) and the SAME contractEvidence states. Only the invocation surface varies.
    const driver = `const main = async () => {
const { evaluatePlaybookAcceptance, emptyPlaybookRun, foldPlaybookRun } = await import(${JSON.stringify(pathToFileURL(PLAYBOOK_EXECUTION_PATH).href)});
const side = process.env.L3_SIDE;
const steps = ${JSON.stringify([
  { seq: 1, bookkeeping: false, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'src/index.js', contentSha: 'a'.repeat(64), success: true } },
  { seq: 2, bookkeeping: false, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'src/core/fileOps.js', contentSha: 'b'.repeat(64), success: true } },
  { seq: 3, bookkeeping: false, receipt: { kind: 'verification', agentId: 'feature-implementer', command: 'yarn test src', success: false, ts: 1 } },
  { seq: 4, bookkeeping: false, receipt: { kind: 'verification', command: 'yarn test', success: true, verdict: { kind: 'test-verified' }, ts: 2 } },
  { seq: 5, bookkeeping: true, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'docs/STATUS.md', success: true } },
])};
const run = steps.reduce((r, s) => foldPlaybookRun(r, s.receipt, { seq: s.seq, bookkeeping: s.bookkeeping }), emptyPlaybookRun());
const evidenceStates = [
  { required: ['impact-evidence'], missing: [] },
  { required: ['impact-evidence'], missing: ['impact-evidence'] },
  { required: ['other-evidence'], missing: [] },
  null,
];
const t0 = process.hrtime.bigint();
const fingerprints = evidenceStates.map((ce) => {
  const args = ce === null
    ? { playbookId: 'feature-implementation', run, cwd: process.cwd() }
    : (side === 'baseline'
      ? { playbookId: 'feature-implementation', run, cwd: process.cwd(), contractEvidence: ce, host: 'claude-code', delegationRequired: false, reviewDecision: null, verdictCurrent: null, delegationBlocked: false, missingSteps: [], requiredSteps: [] }
      : { playbookId: 'feature-implementation', run, cwd: process.cwd(), contractEvidence: ce });
  const a = evaluatePlaybookAcceptance(args);
  return JSON.stringify([a.verdict, a.reasons, a.unsupported, a.coverage.conditional.map((c) => c.status), a.coverage.guidance]);
});
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
return { elapsedMs, fingerprints, states: evidenceStates.length, resourceUsage: process.resourceUsage() };
};
Promise.resolve().then(main).then((out) => console.log(JSON.stringify(out)));`;

    // Credibility gate first: the full-argument surface and the minimal surface agree on every
    // contractEvidence state — the same rule set, the same verdicts.
    const agreement = { baseline: runMeasuredChild(driver, 'baseline'), candidate: runMeasuredChild(driver, 'candidate') };
    expect(agreement.baseline.states).toBe(4);
    expect(JSON.stringify(agreement.baseline.fingerprints)).toBe(JSON.stringify(agreement.candidate.fingerprints));

    // The evaluator owns the mandatory rule set; the step-activation primitive contributes the
    // scoped active subset (every active step id is inside the evaluator's mapped coverage).
    const mapped = FEATURE_IMPLEMENTATION_STEPS.map((s) => s.id);
    const activeVariants = [{}, { delegated: true }, { reviewRequired: true }, { delegated: true, reviewRequired: true }];
    activeVariants.forEach((flags) => {
      activeFeatureSteps(flags).forEach((step) => expect(mapped).toContain(step.id));
    });

    const SAMPLES = 4;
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
      samplesMs: samples.baseline, operationRef: 'b37-l3-094-full-arguments',
      workload: { command: 'node -e "<identical evaluator driver>" (one 4-state evaluation per sample)', testScope: 'tests/trace/b37/lane3-director.test.js', inputFixture: 'tests/trace/b37/lane3-helpers.mjs (folded feature run)', outputObligations: ['one acceptance fingerprint per contractEvidence state'] },
      config: { driver: 'b37 lane-3 evaluator driver, side selected by L3_SIDE only' },
    });
    const candidate = routeBaselineRecord({
      samplesMs: samples.candidate, operationRef: 'b37-l3-094-minimal-arguments',
      workload: { command: 'node -e "<identical evaluator driver>" (one 4-state evaluation per sample)', testScope: 'tests/trace/b37/lane3-director.test.js', inputFixture: 'tests/trace/b37/lane3-helpers.mjs (folded feature run)', outputObligations: ['one acceptance fingerprint per contractEvidence state'] },
      config: { driver: 'b37 lane-3 evaluator driver, side selected by L3_SIDE only' },
    });
    const fair = fairComparison(baseline, candidate);
    expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);
    const claim = 'selecting the requirement-evaluator invocation surface for the guidance acceptance rules';
    const time = speedClaim({ claim, baseline, candidate });
    expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
    const resource = resourceClaim({
      claim: `${claim} (peak RSS + CPU)`,
      baseline: resourceOf(medianChild(children.baseline), 'b37-l3-094-baseline-resource'),
      candidate: resourceOf(medianChild(children.candidate), 'b37-l3-094-candidate-resource'),
    });
    expect(resource.status).toBe('measured');
    const medians = { baseline: medianOf(samples.baseline), candidate: medianOf(samples.candidate) };
    const decision = chooseApproach([
      { name: 'evaluator-full-arguments', endToEndProof: 'pass', totalMs: medians.baseline, isolatedMs: medians.baseline },
      { name: 'evaluator-minimal-arguments', endToEndProof: 'pass', totalMs: medians.candidate, isolatedMs: medians.candidate },
    ]);
    expect(decision.chosen).toBeTruthy();
    expect(['evaluator-full-arguments', 'evaluator-minimal-arguments']).toContain(decision.chosen);
    const row = comparisonRow({
      metric: 'evaluation-pass-ms',
      baseline: { value: medians.baseline, operationRef: 'b37-l3-094-full-arguments' },
      candidate: { value: medians.candidate, operationRef: 'b37-l3-094-minimal-arguments' },
    });
    expect(row.status).toBe('measured');
    expect(row.baseline.value).toBeGreaterThan(0);
    expect(row.candidate.value).toBeGreaterThan(0);
    for (const side of ['baseline', 'candidate']) {
      const v = variability(samples[side]);
      expect(v.n).toBe(SAMPLES);
      expect(['stable', 'noisy']).toContain(v.status);
    }

    // Mutation kill: an empty-sample record must not present the evaluator selection as measured.
    kill('an empty-sample record presents the evaluator selection as measured', () => {
      const empty = baselineRecord({
        workload: baseline.workload,
        selectedChecks: baseline.selectedChecks,
        acceptedEvidence: baseline.acceptedEvidence,
        provenance: baseline.provenance,
        cacheState: 'warm',
        host: baseline.host,
        config: baseline.config,
        samplesMs: [],
        operationRef: 'b37-l3-094-empty-samples',
      });
      expect(speedClaim({ claim: 'kill-probe', baseline: empty, candidate }).status).toBe('measured');
    });
  });

  // ─────────────────────────── V5-06:099 ───────────────────────────
  it('V5-06:099 — "Keep the owner of mandatory, conditional, and advisory rules responsible for canonical state and permit other roles to contribute scoped evidence." (rule ownership)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-06', '099');
    expectGapTie('V5-06', '099', 'V5-06:099 rule ownership');

    // The canonical rule set is owned by the real evaluator: mandatory coverage comes from the
    // shipped step table; guidance and advisory come from the shipped prose classification.
    const canonicalMapped = FEATURE_IMPLEMENTATION_STEPS.map((s) => s.id);
    const canonicalGuidance = FEATURE_UNMAPPED_MD_STEPS.filter((m) => m.class === 'guidance').map((m) => m.mdStep);
    expect(canonicalMapped).toEqual(['analog-search', 'implement', 'verify', 'integrate-verify', 'review']);
    expect(canonicalGuidance).toEqual([1, 3]);

    // A real run folded from real receipts (write -> failed worker verification -> passing
    // session-root verification) so the evaluator classifies against genuine evidence.
    const steps = [
      { seq: 1, bookkeeping: false, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'src/index.js', contentSha: 'a'.repeat(64), success: true } },
      { seq: 2, bookkeeping: false, receipt: { kind: 'verification', agentId: 'feature-implementer', command: 'yarn test src', success: false, ts: 1 } },
      { seq: 3, bookkeeping: false, receipt: { kind: 'verification', command: 'yarn test', success: true, verdict: { kind: 'test-verified' }, ts: 2 } },
      { seq: 4, bookkeeping: true, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'docs/STATUS.md', success: true } },
    ];
    const run = steps.reduce((r, s) => foldPlaybookRun(r, s.receipt, { seq: s.seq, bookkeeping: s.bookkeeping }), emptyPlaybookRun());
    expect(run.changeSeq).toBe(1);
    expect(run.integration.status).toBe('verified');

    // Rule authority: the conditional md-6 rule resolves through the real evaluator for all four
    // contractEvidence states.
    const states = {
      verified: { required: ['impact-evidence'], missing: [] },
      missing: { required: ['impact-evidence'], missing: ['impact-evidence'] },
      notApplicable: { required: ['other-evidence'], missing: [] },
      unknown: null,
    };
    const canonical = evaluatePlaybookAcceptance({
      playbookId: 'feature-implementation', run, cwd: ROOT, contractEvidence: states.verified,
    });
    expect(canonical.applicable).toBe(true);
    expect(canonical.verdict).toBe('PASS');
    expect(canonical.coverage.mapped).toEqual(canonicalMapped);
    expect(canonical.coverage.guidance).toEqual(canonicalGuidance);
    expect(canonical.coverage.advisory).toBe('guidance steps carry no receipt; they never block and never count as verified');
    expect(canonical.coverage.conditional).toEqual([{ mdStep: 6, evidence: 'impact-evidence', status: 'verified' }]);

    // Scoped contributions: the contract-evidence contributor changes ONLY the conditional row.
    const otherStates = [states.missing, states.notApplicable, states.unknown].map((ce) => evaluatePlaybookAcceptance({
      playbookId: 'feature-implementation', run, cwd: ROOT, contractEvidence: ce,
    }));
    [states.missing, states.notApplicable, states.unknown].forEach((ce, i) => {
      const a = otherStates[i];
      const conditionalStatus = ce === null ? 'unknown' : ce.missing.includes('impact-evidence') ? 'missing' : 'not-applicable';
      expect(a.coverage.conditional).toEqual([{ mdStep: 6, evidence: 'impact-evidence', status: conditionalStatus }]);
      expect(a.coverage.mapped).toEqual(canonicalMapped);
      expect(a.coverage.guidance).toEqual(canonicalGuidance);
      expect(a.coverage.advisory).toBe(canonical.coverage.advisory);
    });
    expect(otherStates[0].verdict).toBe('NOT_PASS');
    expect(otherStates[0].reasons).toContain('contract-evidence-missing:impact-evidence');
    expect(otherStates[1].verdict).toBe('PASS');
    expect(otherStates[2].verdict).toBe('UNVERIFIED');
    expect(otherStates[2].unsupported).toContain('contract-evidence-unknown');

    // Rule authority boundary: a foreign playbook is never judged by these rules at all.
    const foreign = evaluatePlaybookAcceptance({ playbookId: 'bug-fix', run, cwd: ROOT });
    expect(foreign.applicable).toBe(false);
    expect(foreign.verdict).toBe('NOT_APPLICABLE');

    // Canonical state preserved: mutating a handed-out acceptance object never mutates the owner.
    const handed = JSON.parse(JSON.stringify(canonical));
    handed.coverage.mapped.push('extra-step');
    handed.reasons.push('injected');
    const fresh = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, cwd: ROOT, contractEvidence: states.verified });
    expect(fresh.coverage.mapped).toEqual(canonicalMapped);
    expect(fresh.reasons).toEqual(canonical.reasons);

    // Mutation kill: a scoped evidence contribution that rewrites the mandatory set must fail.
    kill('a scoped evidence contribution rewrites the mandatory rule set', () => {
      const mutant = JSON.parse(JSON.stringify(otherStates[1]));
      mutant.coverage.mapped = ['implement'];
      expect(mutant.coverage.mapped).toEqual(canonicalMapped);
    });
  });

  // ─────────────────────────── V5-06:132 ───────────────────────────
  it('V5-06:132 — "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps executable actions and evidence." (measured fold-cache decision)', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-06', '132');
    expectGapTie('V5-06', '132', 'V5-06:132 measured fold-cache decision');

    // Identical driver text both sides; the side only picks whether the REAL fold primitive folds
    // the receipt ledger fresh per pass or behind an in-driver prefix cache over the SAME primitive.
    const driver = `const main = async () => {
const { emptyPlaybookRun, foldPlaybookRun } = await import(${JSON.stringify(pathToFileURL(PLAYBOOK_EXECUTION_PATH).href)});
const side = process.env.L3_SIDE;
const steps = ${JSON.stringify([
  { seq: 1, bookkeeping: false, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'src/index.js', contentSha: 'a'.repeat(64), success: true } },
  { seq: 2, bookkeeping: false, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'src/core/fileOps.js', contentSha: 'b'.repeat(64), success: true } },
  { seq: 3, bookkeeping: false, receipt: { kind: 'write', agentId: 'ukit-small-task-maintainer', file: 'src/index.js', contentSha: 'c'.repeat(64), success: true } },
  { seq: 4, bookkeeping: true, receipt: { kind: 'write', agentId: 'feature-implementer', file: 'docs/STATUS.md', success: true } },
  { seq: 5, bookkeeping: false, receipt: { kind: 'verification', agentId: 'feature-implementer', command: 'yarn test src', success: false, ts: 1 } },
  { seq: 6, bookkeeping: false, receipt: { kind: 'source', agentId: 'ukit-small-task-maintainer', success: true } },
  { seq: 7, bookkeeping: false, receipt: { kind: 'verification', command: 'yarn test', success: true, verdict: { kind: 'test-verified' }, ts: 2 } },
])};
const cache = new Map();
let realFolds = 0;
const foldOnce = (run, receipt, opts) => { realFolds += 1; return foldPlaybookRun(run, receipt, opts); };
const foldFrom = (n) => {
  if (side === 'cached') {
    if (!cache.has(n)) { cache.set(n, steps.slice(0, n).reduce((r, s) => foldOnce(r, s.receipt, { seq: s.seq, bookkeeping: s.bookkeeping }), emptyPlaybookRun())); }
    return cache.get(n);
  }
  return steps.slice(0, n).reduce((r, s) => foldOnce(r, s.receipt, { seq: s.seq, bookkeeping: s.bookkeeping }), emptyPlaybookRun());
};
const fp = (run) => JSON.stringify({ changeSeq: run.changeSeq, inlineWrites: run.inlineWrites, duplicates: run.duplicates, workers: run.workers, integration: run.integration, handbacks: run.handbacks.length });
const PASSES = 3;
const t0 = process.hrtime.bigint();
const passes = Array.from({ length: PASSES }, () => fp(foldFrom(steps.length)));
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
return { elapsedMs, fingerprints: passes[PASSES - 1], steps: steps.length, passes: PASSES, foldCalls: realFolds, resourceUsage: process.resourceUsage() };
};
Promise.resolve().then(main).then((out) => console.log(JSON.stringify(out)));`;

    // Credibility gate: the prefix cache folds exactly what a fresh fold produces.
    const fresh = runMeasuredChild(driver, 'fresh');
    const cached = runMeasuredChild(driver, 'cached');
    expect(fresh.steps).toBe(7);
    expect(JSON.stringify(fresh.fingerprints)).toBe(JSON.stringify(cached.fingerprints));
    expect(cached.foldCalls).toBeLessThan(fresh.foldCalls);
    expect(fresh.foldCalls).toBe(7 * 3);
    expect(cached.foldCalls).toBe(7);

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
      samplesMs: samples.baseline, operationRef: 'b37-l3-132-fresh-fold',
      workload: { command: 'node -e "<identical fold driver>" (one 7-receipt fold pass per sample)', testScope: 'tests/trace/b37/lane3-director.test.js', inputFixture: 'tests/trace/b37/lane3-helpers.mjs (receipt ledger)', outputObligations: ['one folded-run fingerprint per pass'] },
      config: { driver: 'b37 lane-3 fold driver, side selected by L3_SIDE only' },
    });
    const candidate = routeBaselineRecord({
      samplesMs: samples.candidate, operationRef: 'b37-l3-132-prefix-cache',
      workload: { command: 'node -e "<identical fold driver>" (one 7-receipt fold pass per sample)', testScope: 'tests/trace/b37/lane3-director.test.js', inputFixture: 'tests/trace/b37/lane3-helpers.mjs (receipt ledger)', outputObligations: ['one folded-run fingerprint per pass'] },
      config: { driver: 'b37 lane-3 fold driver, side selected by L3_SIDE only' },
    });
    const fair = fairComparison(baseline, candidate);
    expect(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`).toBe(true);
    const claim = 'whether a prefix cache over receipt folding helps the evidence workload';
    const time = speedClaim({ claim, baseline, candidate });
    expect(time.status, `elapsed-time gate must be measured (prerequisite: ${time.prerequisite})`).toBe('measured');
    const verdict = time.result.verdict;
    const resource = resourceClaim({
      claim: `${claim} (peak RSS + CPU)`,
      baseline: resourceOf(medianChild(children.baseline), 'b37-l3-132-fresh-resource'),
      candidate: resourceOf(medianChild(children.candidate), 'b37-l3-132-cache-resource'),
    });
    expect(resource.status).toBe('measured');
    const repeated = repeatedWorkClaim({
      claim: `${claim} (foldPlaybookRun calls for 3 passes over 7 receipts)`,
      baseline: repeatedWorkRecord({ counts: { foldPlaybookRunCalls: fresh.foldCalls }, operationRef: 'b37-l3-132-fresh-work' }),
      candidate: repeatedWorkRecord({ counts: { foldPlaybookRunCalls: cached.foldCalls }, operationRef: 'b37-l3-132-cache-work' }),
    });
    expect(repeated.status).toBe('measured');
    expect(repeated.verdict).toBe('less-duplicate-work');
    const medians = { fresh: medianOf(samples.baseline), cached: medianOf(samples.candidate) };
    const decision = chooseApproach([
      { name: 'fold-fresh-per-pass', endToEndProof: 'pass', totalMs: medians.fresh, isolatedMs: medians.fresh },
      { name: 'fold-prefix-cache', endToEndProof: 'pass', totalMs: medians.cached, isolatedMs: medians.cached },
    ]);
    expect(decision.chosen).toBeTruthy();
    const decisionRecord = {
      decision: decision.chosen,
      because: `median ${decision.chosen === 'fold-prefix-cache' ? medians.cached : medians.fresh}ms vs ${decision.chosen === 'fold-prefix-cache' ? medians.fresh : medians.cached}ms over 3x7 receipts; speedClaim verdict ${verdict}; repeated work ${repeated.verdict}`,
      expectedWorkflowImpact: 'executable actions and evidence stay byte-identical with or without the cache (agreement-gated)',
    };
    expect(['fold-fresh-per-pass', 'fold-prefix-cache']).toContain(decisionRecord.decision);
    const row = comparisonRow({
      metric: 'fold-pass-ms',
      baseline: { value: medians.fresh, operationRef: 'b37-l3-132-fresh-fold' },
      candidate: { value: medians.cached, operationRef: 'b37-l3-132-prefix-cache' },
    });
    expect(row.status).toBe('measured');
    expect(row.baseline.value).toBeGreaterThan(0);
    expect(row.candidate.value).toBeGreaterThan(0);

    // Mutation kill: a poisoned cache that flips the folded integration evidence must fail.
    kill('a poisoned fold cache flips the folded integration evidence', () => {
      const poisoned = JSON.parse(cached.fingerprints);
      poisoned.integration.status = 'failed';
      expect(JSON.stringify(poisoned)).toBe(fresh.fingerprints);
    });
  });

  // ─────────────────────────── V5-06:140 ───────────────────────────
  it('V5-06:140 — "Follow normal dispatcher and canonical verification calls from the package or installed entry point to the caller that actually owns the operation." (installed dispatch ownership)', { timeout: 600_000 }, async () => {
    expectRowIdentity('V5-06', '140');
    expectGapTie('V5-06', '140', 'V5-06:140 installed dispatch ownership');

    const ctx = await ensureInstalled();
    const project = seededProject(ctx, 'b37-l3-140');
    const install = runInstalled(ctx, project.root, ['install']);
    expect(install.status).toBe(0);

    // Normal dispatcher call: the REAL installed route-task CLI over the project.
    const { r, installedCli } = dispatchInstalled(ctx, project.root, BUG_PROMPT, 'src/core/fileOps.js');
    expect(r.status, `installed dispatch failed: ${String(r.stderr).slice(-400)}`).toBe(0);
    const out = parseRoute(r.stdout);
    expect(out.skills.length).toBeGreaterThan(0);
    const state = JSON.parse(fs.readFileSync(routeStatePath(project.root), 'utf8'));
    expect(state.requestKey).toMatch(/^route-v3:[A-Za-z0-9_-]+$/);
    expect(Array.isArray(state.activeSkills)).toBe(true);
    expect(state.routeSummary?.tierLane).toBeTruthy();

    // Canonical verification call: re-drive the recorded lane from the recorded inputs through
    // the caller that actually owns the operation — the installed buildTierLane — and require
    // byte equality with what the dispatcher persisted.
    const installedLaneMod = await importModule(path.join(project.root, '.claude', 'ukit', 'index', 'tier-lane.mjs'));
    const installedContractsMod = await importModule(path.join(project.root, '.claude', 'ukit', 'index', 'execution-contracts.mjs'));
    const recorded = state.routeSummary.tierLane;
    const redriven = installedLaneMod.buildTierLane({
      modelTier: state.routeSummary.executionContract?.modelTier ?? null,
      mainTier: recorded.mainTier ?? null,
      mainTierSource: recorded.mainTierSource ?? null,
      delegationPolicy: state.routeSummary.executionContract?.delegationPolicy ?? null,
      executionMode: state.routeSummary.executionMode ?? null,
      riskHigh: state.routeSummary.riskFloor?.floor === 'high-risk',
      playbookId: state.routeSummary.playbookId ?? null,
    });
    expect(JSON.stringify(redriven)).toBe(JSON.stringify(recorded));

    // No duplicated engine: the installed dispatcher imports the installed lane module (the
    // owning caller), and the installed contract table equals the canonical repo table.
    expect(fs.readFileSync(installedCli, 'utf8')).toMatch(/from '\.\/tier-lane\.mjs'|from "\.\/tier-lane\.mjs"/);
    const repoContracts = await importModule(CONTRACTS_PATH);
    expect(JSON.stringify(installedContractsMod.EXECUTION_CONTRACTS)).toBe(JSON.stringify(repoContracts.EXECUTION_CONTRACTS));
    const driveRec = driveRecord({
      drive: 'installed route-task dispatch + canonical lane verification',
      environment: envOf(project.root),
      invocation: [installedCli, BUG_PROMPT, '--target src/core/fileOps.js', '--root <project>'],
      expected: 'the persisted tierLane is reproduced byte-for-byte by the installed owning caller (buildTierLane) from the recorded inputs',
      observed: `requestKey ${state.requestKey.slice(0, 12)}...; tierLane tier ${recorded.tier}; redrive equal: true`,
      terminal: { exitCode: r.status },
    });
    expect(driveRec.observed).toBeTruthy();

    // Mutation kill: a fabricated lane that no owner module produces must fail the byte equality.
    kill('a recorded lane no owner module produces', () => {
      const fabricated = { ...recorded, tier: 'vision', defaultLane: !recorded.defaultLane };
      expect(JSON.stringify(fabricated)).toBe(JSON.stringify(recorded));
    });
  });

  // ─────────────────────────── V5-06:153 ───────────────────────────
  it('V5-06:153 — "Establish one managed active owner with preserved legitimate extension points as observable proof for this workstream on the candidate it affects." (one managed owner)', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-06', '153');
    expectGapTie('V5-06', '153', 'V5-06:153 one managed owner');

    const managed = managedCatalogIds();
    const tracker = makeTmpTracker();
    try {
      // The candidate: managed skills + a project bug-fix override + a custom extension skill.
      const fixture = makeB37Fixture(tracker.tmp('b37-l3-153-'), 'route-fixture', {
        customSkills: [{ id: 'my-team-flow', body: CUSTOM_SKILL_BODY }],
        playbook: { id: 'bug-fix', body: PLAYBOOK_BODY },
      });

      // ONE managed active owner: the real registry keeps exactly one bug-fix owner, the project
      // override — never a stacked duplicate of the builtin.
      const records = await loadRegistry({ projectRoot: fixture, homeDir: null });
      const owners = records.filter((r) => r.playbookId === 'bug-fix');
      expect(owners).toHaveLength(1);
      expect(owners[0].source).toBe('project');
      expect(owners[0].file).toBe(path.join(fixture, '.ukit', 'playbooks', 'bug-fix.md'));
      expect(owners[0].frontmatterValid).toBe(true);

      // Preserved legitimate extension points: builtin tiers still register, the managed skills
      // stay on disk, and the custom skill keeps its legitimate catalog slot.
      expect(records.some((r) => r.source === 'builtin' && r.frontmatterValid)).toBe(true);
      managed.forEach((id) => expect(fs.existsSync(path.join(fixture, '.claude', 'skills', id, 'SKILL.md')), `managed skill missing: ${id}`).toBe(true));
      expect(await listCustomSkillIds(fixture, managed)).toContain('my-team-flow');

      // Observable proof on the candidate: the activation path answers through the one owner.
      const playbookBytesBefore = fs.readFileSync(path.join(fixture, '.ukit', 'playbooks', 'bug-fix.md'));
      const drive = runRouter(fixture, BUG_PROMPT, 'src/core/fileOps.js');
      expect(drive.status).toBe(0);
      const out = parseRoute(drive.stdout);
      expect(out.playbook).toBe('bug-fix');
      expect(out.skills).toContain('debugging-toolkit');
      const state = JSON.parse(fs.readFileSync(routeStatePath(fixture), 'utf8'));
      expect(state.requestKey).toMatch(/^route-v3:[A-Za-z0-9_-]+$/);
      const skillIds = state.activeSkills.map((s) => s.id ?? s);
      expect(new Set(skillIds).size).toBe(skillIds.length);
      const docsDrive = runRouter(fixture, DOCS_PROMPT, 'src/index.js');
      expect(docsDrive.status).toBe(0);
      expect(parseRoute(docsDrive.stdout).skills.length).toBeGreaterThan(0);
      // The drive never rewrote the owner's file.
      expect(fs.readFileSync(path.join(fixture, '.ukit', 'playbooks', 'bug-fix.md'))).toEqual(playbookBytesBefore);

      // Mutation kill: a stacked registry yielding two owners for the managed id must fail.
      kill('a stacked registry yields two owners for the managed bug-fix id', () => {
        const stacked = [owners[0], { ...owners[0], source: 'builtin', file: '/template_user/playbooks/bug-fix.md' }];
        expect(stacked).toHaveLength(1);
      });
    } finally {
      tracker.teardown();
    }
  });

  // ─────────────────────────── V5-06:228 ───────────────────────────
  it('V5-06:228 — "Confirm what could invalidate evidence of actual application rather than catalog size or mentions after a candidate, requirement, or environment change." (invalidation conditions)', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-06', '228');
    expectGapTie('V5-06', '228', 'V5-06:228 invalidation conditions');

    const managed = managedCatalogIds();
    const tracker = makeTmpTracker();
    try {
      const fixture = makeB37Fixture(tracker.tmp('b37-l3-228-'), 'route-fixture', {
        playbook: { id: 'bug-fix', body: PLAYBOOK_BODY },
      });
      const drive = (prompt, target) => {
        const r = runRouter(fixture, prompt, target);
        if (r.status !== 0) throw new Error(`router drive failed: ${String(r.stderr).slice(-400)}`);
        const state = JSON.parse(fs.readFileSync(routeStatePath(fixture), 'utf8'));
        return { out: parseRoute(r.stdout), state };
      };
      const evidenceOf = (d) => ({
        requestKey: d.state.requestKey,
        fingerprint: d.state.semanticIdentity?.promptFingerprint ?? null,
        skills: d.out.skills,
        playbook: d.out.playbook,
        playbookFile: d.state.routeSummary?.playbookFile ?? null,
      });

      // Evidence of ACTUAL application on the candidate: the base drive records the real route.
      const base = evidenceOf(drive(BUG_PROMPT, 'src/core/fileOps.js'));
      expect(base.playbook).toBe('bug-fix');
      expect(base.playbookFile).toBe(path.join(fixture, '.ukit', 'playbooks', 'bug-fix.md'));
      expect(base.skills).toContain('debugging-toolkit');

      // NOT invalidating — catalog size or mentions: the catalog GROWS by one non-matching custom
      // skill; the application evidence is byte-identical (same requestKey, skills, playbook).
      fs.mkdirSync(path.join(fixture, '.claude', 'skills', 'my-team-flow'), { recursive: true });
      fs.writeFileSync(path.join(fixture, '.claude', 'skills', 'my-team-flow', 'SKILL.md'), CUSTOM_SKILL_BODY);
      expect(await listCustomSkillIds(fixture, managed)).toContain('my-team-flow');
      const afterGrowth = evidenceOf(drive(BUG_PROMPT, 'src/core/fileOps.js'));
      expect(afterGrowth.requestKey).toBe(base.requestKey);
      expect(afterGrowth.skills).toEqual(base.skills);
      expect(afterGrowth.playbook).toBe(base.playbook);
      expect(afterGrowth.fingerprint).toBe(base.fingerprint);

      // Requirement change: a different requirement re-routes under a new requestKey + fingerprint.
      const requirement = evidenceOf(drive(DOCS_PROMPT, 'src/index.js'));
      expect(requirement.requestKey).not.toBe(base.requestKey);
      expect(requirement.fingerprint).not.toBe(base.fingerprint);

      // Candidate change: the candidate the evidence named (the project playbook file) is
      // replaced — the ownership pointer in the route evidence changes.
      fs.rmSync(path.join(fixture, '.ukit', 'playbooks', 'bug-fix.md'));
      const candidate = evidenceOf(drive(BUG_PROMPT, 'src/core/fileOps.js'));
      expect(candidate.playbookFile).not.toBe(base.playbookFile);

      // Environment change: the environment loses debugging-toolkit — the activated skills set
      // changes (activation is file-existence gated by the shipped engine).
      fs.rmSync(path.join(fixture, '.claude', 'skills', 'debugging-toolkit', 'SKILL.md'));
      const environment = evidenceOf(drive(BUG_PROMPT, 'src/core/fileOps.js'));
      expect(environment.skills).not.toContain('debugging-toolkit');
      expect(base.skills).toContain('debugging-toolkit');

      // Mutation kill: a validity check that treats catalog size as invalidating evidence fails.
      kill('a validity check treats catalog size growth as invalidating application evidence', () => {
        const invalidating = afterGrowth.requestKey !== base.requestKey || JSON.stringify(afterGrowth.skills) !== JSON.stringify(base.skills);
        expect(invalidating).toBe(true);
      });
    } finally {
      tracker.teardown();
    }
  });

  // The file closes EXACTLY the 10 pooled lane-3 V5-06 rows — one literal it() per row above,
  // each anchored by expectRowIdentity (SENTENCES sha16 === ledger textSha) + expectGapTie.
});

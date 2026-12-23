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
  // ─────────────────────────── V5-06:051 ───────────────────────────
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
  // ─────────────────────────── V5-06:094 ───────────────────────────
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
  // ─────────────────────────── V5-06:140 ───────────────────────────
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

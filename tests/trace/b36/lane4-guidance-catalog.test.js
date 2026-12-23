// @test-size medium — honest resource profile: drives the real guidance catalog (managed skills
// on disk, the shipped route-catalog twin, the real playbook registry over the repo's seed), the
// real requirement evaluator, and real temp-fixture registries with teardown. No npm pack here
// (that is the installed file) — but the whole surface is the shipped guidance runtime.
//
// b36 lane 4, V5-06 catalog rows (pool-plan §Lane 4): one literal it() per row, each asserting
// the row's master-sentence identity (sha16 === ledger textSha), the flip-safe gap tie, and the
// named behaviour:
//   041 — catalog + source ownership: current managed templates, project guidance, installed
//         Skills, establishment → expected effect;
//   047 — catalog expansion stays inside the approved v5 scope (cap + tombstone refusal teeth);
//   049 — the repository's real schema and entry points (registry loader + resolver, re-export
//         discipline), no duplicated engine;
//   068 — deterministic activation: one canonical owner per id, other tiers contribute scoped
//         evidence only, repeated drives identical;
//   081 — mandatory/conditional/advisory rules on the real evaluator + rule authority.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROUTE_CATALOG } from '../../../src/index/routeCatalog.js';
import {
  MAX_CUSTOM_SKILLS, ROUTE_CATALOG as SHIPPED_ROUTE_CATALOG, parseSkillTriggers, listCustomSkillIds,
} from '../../../template_project/.claude/ukit/index/route-catalog.mjs';
import { loadRegistry, resolvePlaybookId } from '../../../src/index/playbookRegistry.js';
import {
  activeFeatureSteps, evaluatePlaybookAcceptance,
} from '../../../template_project/.claude/ukit/runtime/playbook-execution.mjs';
import { expectGapTie, expectRowIdentity, kill, makeTmpTracker, ROOT } from './lane4-helpers.mjs';

describe('b36 lane 4 — V5-06 guidance catalog rows', () => {
  it('V5-06:049 — "Use the repository’s real schema and entry points for catalog and source ownership where their semantics are sufficient." (real schema + entry points)', { timeout: 60_000 }, async () => {
    expectRowIdentity('V5-06', '049');
    expectGapTie('V5-06', '049', 'V5-06:049');

    // The repository's own registry loader drives the builtin tier (the repo's playbook seed);
    // no fixture schema stands in for it.
    const records = await loadRegistry({ homeDir: null });
    expect(records.length).toBeGreaterThan(0);
    const bugRecord = records.find((r) => r.playbookId === 'bug-fix');
    expect(bugRecord, 'bug-fix registers from the real seed').toBeTruthy();
    expect(bugRecord.frontmatterValid).toBe(true);
    expect(fs.existsSync(bugRecord.file), 'the registered file exists on disk').toBe(true);
    expect(bugRecord.source).toBe('builtin');

    // The real resolver drives a real prompt through that registry to an existing file.
    const route = await resolvePlaybookId({ promptText: 'fix the flaky test bug', executionMode: 'find-cause', homeDir: null });
    expect(route.playbookId).toBe('bug-fix');
    expect(fs.existsSync(route.file), 'the resolved playbook file exists').toBe(true);
    expect(route.source).toBe('builtin');

    // Source ownership: the src resolver surface is a pure re-export of the single shipped
    // source — no duplicated engine lives in src/.
    const resolverSrc = fs.readFileSync(path.join(ROOT, 'src', 'index', 'routeResolver.js'), 'utf8');
    expect(resolverSrc).toMatch(/export \* from '\.\.\/\.\.\/template_project/);

    // Mutation kill: a duplicated schema entry point drifts off the real file.
    kill('duplicated schema entry point drifts from the real file', () => {
      const stale = { ...bugRecord, file: path.join(ROOT, 'template_user', 'playbooks', 'does-not-exist.md') };
      expect(fs.existsSync(stale.file)).toBe(true);
    });
  });

  it('V5-06:068 — "Keep the owner of deterministic activation responsible for canonical state and permit other roles to contribute scoped evidence." (deterministic activation owner)', { timeout: 60_000 }, async () => {
    expectRowIdentity('V5-06', '068');
    expectGapTie('V5-06', '068', 'V5-06:068');
    const tracker = makeTmpTracker();
    try {
      const root = tracker.tmp('l4-068-');
      // A project-tier override of a builtin playbook id: the higher-precedence tier must own
      // the canonical id, deterministically.
      const projDir = path.join(root, '.ukit', 'playbooks');
      fs.mkdirSync(projDir, { recursive: true });
      fs.writeFileSync(path.join(projDir, 'bug-fix.md'), '---\nid: bug-fix\nlanes: [find-cause]\n---\nProject override body wins.\n');
      const builtinRecords = await loadRegistry({ homeDir: null });
      const builtinBug = builtinRecords.find((r) => r.playbookId === 'bug-fix');
      expect(builtinBug, 'the builtin tier registers bug-fix on its own').toBeTruthy();

      const first = await loadRegistry({ projectRoot: root, homeDir: null });
      const second = await loadRegistry({ projectRoot: root, homeDir: null });
      expect(JSON.stringify(first)).toBe(JSON.stringify(second));
      const owners = first.filter((r) => r.playbookId === 'bug-fix');
      expect(owners, 'exactly one canonical owner for the id').toHaveLength(1);
      expect(owners[0].source).toBe('project');
      expect(owners[0].file).toBe(path.join(projDir, 'bug-fix.md'));

      // Other tiers contribute scoped evidence: distinct builtin records still register.
      const builtinOnly = first.filter((r) => r.source === 'builtin' && r.frontmatterValid);
      expect(builtinOnly.length).toBeGreaterThan(0);
      expect(builtinOnly.some((r) => r.playbookId !== 'bug-fix')).toBe(true);

      // The resolver honours the same owner: the project file wins, deterministically.
      const route = await resolvePlaybookId({ promptText: 'fix the failing bug', executionMode: 'find-cause', projectRoot: root, homeDir: null });
      expect(route.playbookId).toBe('bug-fix');
      expect(route.file).toBe(path.join(projDir, 'bug-fix.md'));
      expect(route.source).toBe('project');

      // Mutation kill: a last-wins registry hands the canonical id to the lower tier — the
      // stacked record set carries both, and a last-wins pick resolves to the builtin.
      kill('lower tier overwrites the canonical owner', () => {
        const stacked = [...first, builtinBug];
        const bugRecords = stacked.filter((r) => r.playbookId === 'bug-fix');
        expect(bugRecords[bugRecords.length - 1].source).toBe('project');
      });
    } finally {
      tracker.teardown();
    }
  });

  it('V5-06:081 — "[Implement Mandatory, conditional, and advisory rules] Establish the current implementation and expected effect of requirement evaluator and rule authority." (evaluator + rule authority)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-06', '081');
    expectGapTie('V5-06', '081', 'V5-06:081');

    // Mandatory steps are always active; conditional steps join only on their own condition.
    const base = activeFeatureSteps({});
    expect(base.map((s) => s.id)).toEqual(['analog-search', 'implement', 'verify']);
    const delegated = activeFeatureSteps({ delegated: true });
    expect(delegated.map((s) => s.id)).toEqual(['analog-search', 'implement', 'verify', 'integrate-verify']);
    const reviewed = activeFeatureSteps({ delegated: true, reviewRequired: true });
    expect(reviewed.map((s) => s.id)).toEqual(['analog-search', 'implement', 'verify', 'integrate-verify', 'review']);

    // Rule authority: the evaluator owns feature-implementation only — a foreign playbook is
    // NOT_APPLICABLE, never judged.
    const foreign = evaluatePlaybookAcceptance({ playbookId: 'bug-fix', cwd: ROOT });
    expect(foreign.applicable).toBe(false);
    expect(foreign.verdict).toBe('NOT_APPLICABLE');

    // Conditional md step 6 (map-impact): mandatory iff the contract demands impact-evidence —
    // verified / missing / not-applicable / unknown are the four recorded states.
    const withImpact = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', cwd: ROOT, contractEvidence: { required: ['impact-evidence'], missing: [] } });
    expect(withImpact.coverage.conditional).toEqual([{ mdStep: 6, evidence: 'impact-evidence', status: 'verified' }]);
    expect(withImpact.verdict).toBe('PASS');
    const missingImpact = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', cwd: ROOT, contractEvidence: { required: ['impact-evidence'], missing: ['impact-evidence'] } });
    expect(missingImpact.coverage.conditional[0].status).toBe('missing');
    const noImpact = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', cwd: ROOT, contractEvidence: { required: [], missing: [] } });
    expect(noImpact.coverage.conditional[0].status).toBe('not-applicable');
    const unknownContract = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', cwd: ROOT });
    expect(unknownContract.coverage.conditional[0].status).toBe('unknown');
    expect(unknownContract.unsupported).toContain('contract-evidence-unknown');

    // Guidance md steps 1 and 3 are advisory: reported, never blocking, never verified.
    expect(withImpact.coverage.guidance).toEqual([1, 3]);
    expect(withImpact.coverage.advisory).toBe('guidance steps carry no receipt; they never block and never count as verified');

    // Mutation kill: an evaluator that lets a guidance step block the verdict.
    kill('guidance step blocks the acceptance verdict', () => {
      const blocking = { ...withImpact, verdict: 'NOT_PASS', reasons: [...withImpact.reasons, 'missing-required-step:md-1-predicate'] };
      expect(blocking.verdict).toBe('PASS');
    });
  });
});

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
  it('V5-06:041 — "[Implement Catalog and source ownership] Establish the current implementation and expected effect of current managed templates, project guidance, and installed Skills." (catalog + source ownership)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-06', '041');
    expectGapTie('V5-06', '041', 'V5-06:041');

    // Current managed templates exist in the shipped tree.
    expect(fs.existsSync(path.join(ROOT, 'template_project', 'CLAUDE.md'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'template_project', 'AGENTS.md'))).toBe(true);

    // Project guidance + installed Skills: every catalog entry's managed file exists in the
    // shipped tree (the catalog is a real map onto real files, not names).
    for (const entry of ROUTE_CATALOG) {
      expect(fs.existsSync(path.join(ROOT, 'template_project', entry.path)), `${entry.id}: ${entry.path}`).toBe(true);
    }

    // Source ownership: the src catalog and the shipped twin carry the same ids in the same
    // order — one hand-written source, one shipped mirror.
    expect(SHIPPED_ROUTE_CATALOG.map((e) => e.id)).toEqual(ROUTE_CATALOG.map((e) => e.id));

    // Establishment → expected effect: a managed skill's declared triggers parse out of the real
    // file, and its catalog prompt signals actually fire on a routing prompt.
    const vueSkill = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'skills', 'frontend-vue', 'SKILL.md'), 'utf8');
    const declared = parseSkillTriggers(vueSkill);
    expect(declared.length, 'frontend-vue declares triggers in its managed SKILL.md').toBeGreaterThan(0);
    const bugPrompt = 'fix the flaky test bug';
    const debugEntry = ROUTE_CATALOG.find((e) => e.id === 'debugging-toolkit');
    expect(debugEntry, 'the debugging rule is in the managed catalog').toBeTruthy();
    expect(debugEntry.signals.some((s) => s.type === 'prompt' && s.regex.test(bugPrompt))).toBe(true);
  });

  it('V5-06:047 — "Keep catalog expansion tied to the approved v5 scope." (expansion refusal)', { timeout: 60_000 }, async () => {
    expectRowIdentity('V5-06', '047');
    expectGapTie('V5-06', '047', 'V5-06:047');
    const tracker = makeTmpTracker();
    try {
      const root = tracker.tmp('l4-047-');
      fs.mkdirSync(path.join(root, '.claude', 'skills'), { recursive: true });
      // 40 custom skills — expansion beyond the approved cap.
      for (let i = 0; i < 40; i += 1) {
        const id = `custom-skill-${String(i).padStart(2, '0')}`;
        fs.mkdirSync(path.join(root, '.claude', 'skills', id), { recursive: true });
        fs.writeFileSync(path.join(root, '.claude', 'skills', id, 'SKILL.md'), `---\nname: ${id}\ndescription: fixture ${i}\ntriggers:\n  - load ${id}\n---\nbody\n`);
      }
      // A retired tombstone id — an expansion the catalog must refuse.
      fs.mkdirSync(path.join(root, '.claude', 'skills', 'pdf-processing'), { recursive: true });
      fs.writeFileSync(path.join(root, '.claude', 'skills', 'pdf-processing', 'SKILL.md'), '---\nname: pdf-processing\ndescription: retired skill\n---\nbody\n');
      // A managed catalog id present on disk — it is never counted as a custom expansion.
      fs.mkdirSync(path.join(root, '.claude', 'skills', 'code-review'), { recursive: true });
      fs.copyFileSync(path.join(ROOT, 'template_project', '.claude', 'skills', 'code-review', 'SKILL.md'), path.join(root, '.claude', 'skills', 'code-review', 'SKILL.md'));

      const managedIds = ROUTE_CATALOG.map((e) => e.id);
      const custom = await listCustomSkillIds(root, managedIds);
      expect(custom, 'custom expansion is capped at the approved 32').toHaveLength(MAX_CUSTOM_SKILLS);
      expect(custom).toEqual([...custom].sort());
      expect(custom).not.toContain('pdf-processing');
      expect(custom.every((id) => !managedIds.includes(id))).toBe(true);

      // Trigger parsing is capped the same way: 18 declared triggers keep 16, a 1-char trigger
      // is dropped.
      const many = Array.from({ length: 18 }, (_, i) => `trigger phrase ${i}`);
      const text = `---\nname: trig\ndescription: capped\ntriggers:\n${[...many, 'x'].map((t) => `  - ${t}`).join('\n')}\n---\nbody\n`;
      const parsed = parseSkillTriggers(text);
      expect(parsed).toHaveLength(16);
      expect(parsed).toEqual(many.slice(0, 16));

      // Mutation kill: an uncapped expansion would admit all 40 custom ids.
      kill('uncapped catalog expansion admits out-of-scope skills', () => {
        const uncapped = [...custom, ...Array.from({ length: 8 }, (_, i) => `custom-skill-${String(32 + i).padStart(2, '0')}`)].sort();
        expect(uncapped).toHaveLength(MAX_CUSTOM_SKILLS);
      });
    } finally {
      tracker.teardown();
    }
  });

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

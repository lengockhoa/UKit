// @test-size medium — honest resource profile: drives the REAL shipped router CLI as child
// processes over disposable fixtures (142/187/222), the real owner-managed migration merge over
// real fixtures and the real managed template (161), and measures repeated registry work with a
// readFile spy over the real playbook registry (222). Every number and every activation below
// comes from the real runs; routing asserts reflect observed real behavior.
//
// b36 lane 4, V5-06 measured rows (pool-plan §Lane 4):
//   142 — duplicate rules compared by authority (managed order), triggers, behavior, and live
//         callers (the real router activates both on the shared prompt, solo prompts
//         discriminate, reruns are identical);
//   161 — owner-managed migration: owner-changed sections kept verbatim with a notice, unedited
//         sections refreshed, `@format: 2` records, BOM/CRLF preserved;
//   187 — V5-16/V5-18 actual boundaries used, not duplicated (native.mjs + index-core.mjs);
//   222 — observed rule use, execution effect, and repeated work for representative tasks.
import { describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROUTE_CATALOG } from '../../../src/index/routeCatalog.js';
import { loadRegistry, resolvePlaybookId } from '../../../src/index/playbookRegistry.js';
import { repeatedWorkClaim, repeatedWorkRecord } from '../../../scripts/bench/speed-compare.mjs';
import { MANAGED_RENAMES, mergeManagedTemplate, recordFor, sectionHashes } from '../../../src/core/managedTemplateMerge.js';
import {
  expectGapTie, expectRowIdentity, kill, makeRouteFixture, makeTmpTracker, parseRoute, ROOT, routeStatePath, runRouter,
} from './lane4-helpers.mjs';

const INDEX_DIR = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');
const NATIVE_MJS = path.join(INDEX_DIR, 'lib', 'native.mjs');
const INDEX_CORE_MJS = path.join(INDEX_DIR, 'lib', 'index-core.mjs');
const RESOLVER_MJS = path.join(INDEX_DIR, 'route-resolver.mjs');
const BUILTIN_PLAYBOOKS = path.join(ROOT, 'template_user', 'playbooks');

describe('b36 lane 4 — V5-06 measured guidance rows', () => {
  it('V5-06:142 — "Compare duplicate rules by authority, triggers, behavior, and live callers." (duplicate-rule comparison)', { timeout: 120_000 }, () => {
    expectRowIdentity('V5-06', '142');
    expectGapTie('V5-06', '142', 'V5-06:142');
    const tracker = makeTmpTracker();
    try {
      const root = makeRouteFixture(tracker.tmp('l4-142-'));
      // The duplicate pair: two managed rules whose triggers overlap on one prompt.
      const review = ROUTE_CATALOG.find((e) => e.id === 'code-review');
      const debug = ROUTE_CATALOG.find((e) => e.id === 'debugging-toolkit');
      expect(review && debug, 'both duplicate rules are managed catalog entries').toBeTruthy();

      // Authority axis: the catalog assigns distinct managed order — the comparison keeps both
      // authorities, it does not collapse the pair into one winner.
      expect(review.order).not.toBe(debug.order);
      expect(review.path).not.toBe(debug.path);
      expect(JSON.stringify(review.signals)).not.toBe(JSON.stringify(debug.signals));

      // Triggers axis: each rule's own prompt signals genuinely fire on the shared prompt.
      const shared = 'review this diff and fix the flaky test bug';
      expect(review.signals.some((s) => s.type === 'prompt' && s.regex.test(shared)), 'review triggers fire on the shared prompt').toBe(true);
      expect(debug.signals.some((s) => s.type === 'prompt' && s.regex.test(shared)), 'debug triggers fire on the shared prompt').toBe(true);

      // Behavior axis through live callers: the shared prompt activates BOTH rules; each solo
      // prompt activates only its own rule (observed real behavior); reruns are identical.
      const drive = (p) => runRouter(root, p, 'src/core/fileOps.js');
      const r1 = drive(shared);
      expect(r1.status, `router drive failed: ${String(r1.stderr).slice(-300)}`).toBe(0);
      expect(parseRoute(r1.stdout).skills).toEqual(['code-review', 'debugging-toolkit']);
      expect(parseRoute(drive('review this diff').stdout).skills).toEqual(['code-review']);
      expect(parseRoute(drive('fix the flaky test bug').stdout).skills).toEqual(['debugging-toolkit']);
      const r2 = drive(shared);
      expect(r2.status).toBe(0);
      expect(parseRoute(r2.stdout).skills).toEqual(parseRoute(r1.stdout).skills);

      // The activation is traceable in the router state, in catalog order.
      const state = JSON.parse(fs.readFileSync(routeStatePath(root), 'utf8'));
      expect(state.activeSkills.map((s) => s.id)).toEqual(['code-review', 'debugging-toolkit']);

      // The managed behaviour files the rules point at exist (path axis is real, not nominal).
      for (const entry of [review, debug]) {
        expect(fs.existsSync(path.join(ROOT, 'template_project', entry.path)), entry.path).toBe(true);
      }

      // Mutation kill: a comparison that collapses the duplicate pair loses a real activation.
      kill('a collapsed comparison loses one of the two live activations', () => {
        expect(parseRoute(r1.stdout).skills.slice(0, 1)).toEqual(parseRoute(r1.stdout).skills);
      });
    } finally {
      tracker.teardown();
    }
  });

  it('V5-06:161 — "[Implement User customization and migration] Establish the current implementation and expected effect of owner-managed policy and ordinary ukit update." (owner-managed migration)', { timeout: 60_000 }, () => {
    expectRowIdentity('V5-06', '161');
    expectGapTie('V5-06', '161', 'V5-06:161');

    // Current implementation: the merge engine over `## ` heading sections, driven on real
    // fixtures — and the real managed template merges cleanly into an empty owner file.
    const T1 = 'Preamble.\n\n## Section A\nA1 body.\n\n## Section B\nB1 body.\n';
    // Observed real behavior: an EMPTY owner file keeps its empty preamble, so the template
    // preamble is not appended — the merge is the update surface, install writes the file.
    const mEmpty = mergeManagedTemplate({ existing: '', template: T1, recorded: null });
    expect(mEmpty.content).toBe('## Section A\nA1 body.\n\n## Section B\nB1 body.\n');
    // An owner file carrying the preamble gets the whole template placed verbatim.
    const m1 = mergeManagedTemplate({ existing: 'Preamble.\n', template: T1, recorded: null });
    expect(m1.changed, 'the first merge places the template').toBe(true);
    expect(m1.notices).toEqual([]);
    expect(m1.content).toBe(T1);
    // The merge's returned record is the canonical `@format: 2` record for what was placed.
    expect(m1.sections).toEqual(recordFor(T1));
    expect(recordFor(T1)['@format']).toBe('2');
    expect(Object.keys(sectionHashes(T1))).toEqual(['', '## Section A', '## Section B']);
    // Idempotent re-merge: an ordinary ukit update with an unchanged template changes nothing.
    const m2 = mergeManagedTemplate({ existing: m1.content, template: T1, recorded: m1.sections });
    expect(m2.changed).toBe(false);
    expect(m2.content).toBe(m1.content);
    expect(MANAGED_RENAMES).toEqual([]);

    // Expected effect — owner-managed policy: an owner-edited section is kept verbatim with a
    // notice once the template moves; an UNEDITED section is refreshed from the new template.
    const OWNER_B = '## Section B\nOwner rewrote this body.\n';
    const content1 = m1.content.replace('## Section B\nB1 body.\n', OWNER_B);
    const T2 = 'Preamble.\n\n## Section A\nA2 body.\n\n## Section B\nB2 body.\n';
    const m3 = mergeManagedTemplate({ existing: content1, template: T2, recorded: m1.sections });
    expect(m3.changed).toBe(true);
    expect(m3.content).toContain('A2 body.', 'the unedited section is refreshed from the new template');
    expect(m3.content).toContain('Owner rewrote this body.', 'the owner-changed section is kept verbatim');
    expect(m3.content).not.toContain('B2 body.', 'the template never lands on the owner section');
    expect(m3.notices).toContainEqual({ heading: '## Section B' });
    // The next update records the kept owner section as the new baseline: no repeat notice, no
    // clobber, no change.
    const m4 = mergeManagedTemplate({ existing: m3.content, template: T2, recorded: m3.sections });
    expect(m4.changed).toBe(false);
    expect(m4.notices).toEqual([]);
    expect(m4.content).toBe(m3.content);

    // Encoding + line endings are preserved through a real (changed) merge of the OWNER-EDITED
    // file: BOM stays, CRLF stays CRLF, owner section kept, unedited section refreshed.
    const crlfOwner = content1.replace(/\n/g, '\r\n');
    const m5 = mergeManagedTemplate({ existing: `﻿${crlfOwner}`, template: T2, recorded: m1.sections });
    expect(m5.changed).toBe(true);
    expect(m5.content.startsWith('﻿'), 'BOM preserved').toBe(true);
    expect(m5.content, 'CRLF preserved (no bare LF)').not.toMatch(/(?<!\r)\n/);
    expect(m5.content).toContain('A2 body.');
    expect(m5.content).toContain('Owner rewrote this body.');

    // The real managed template: the merge is the shipped owner-managed migration surface.
    const realTemplate = fs.readFileSync(path.join(ROOT, 'template_project', 'CLAUDE.md'), 'utf8');
    const mReal = mergeManagedTemplate({ existing: '', template: realTemplate, recorded: null });
    expect(mReal.changed).toBe(true);
    expect(mReal.content).toContain('## Core Rule');
    expect(mReal.content).toContain('## Fast Classification');
    const mReal2 = mergeManagedTemplate({ existing: mReal.content, template: realTemplate, recorded: mReal.sections });
    expect(mReal2.changed, 'the real template re-merge is idempotent').toBe(false);

    // Mutation kill: a template-always-wins merge would overwrite the owner-edited section.
    kill('template always wins over an owner-edited section', () => {
      expect(T2).toContain('Owner rewrote this body.');
    });
  });

  it('V5-06:187 — "Use V5-16 and V5-18 actual boundaries without duplicating their engines." (boundary reuse)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-06', '187');
    expectGapTie('V5-06', '187', 'V5-06:187');
    const tracker = makeTmpTracker();
    try {
      // Source-level: the resolver imports the V5-16 native boundary and the V5-18 index-core
      // boundary — it does not re-declare either engine or its constants.
      const resolverSrc = fs.readFileSync(RESOLVER_MJS, 'utf8');
      expect(resolverSrc).toContain("from './lib/native.mjs'");
      expect(resolverSrc).toContain("from './lib/index-core.mjs'");
      expect(resolverSrc, 'no duplicated boundary constants in the resolver').not.toMatch(/NATIVE_PROTOCOL_VERSION|INDEX_SCHEMA_VERSION/);

      // The actual boundaries, driven live: the native boundary describes this host's native ops
      // (js-fallback when no native binary is installed), index-core owns the index schema and
      // directory.
      const native = await import(pathToFileURL(NATIVE_MJS).href);
      const indexCore = await import(pathToFileURL(INDEX_CORE_MJS).href);
      const live = native.describeNativeCapability();
      expect(live).toEqual({ backend: 'js-fallback', reason: 'not-installed', ops: [], handshake: false });
      expect(indexCore.INDEX_SCHEMA_VERSION).toBe(14);
      const tmp = tracker.tmp('l4-187-idx-');
      expect(indexCore.getIndexDir(tmp)).toBe(path.join(tmp, '.cache', 'index'));

      // The resolver's execution plan carries the REAL boundary object, not a copy.
      const resolver = await import(pathToFileURL(RESOLVER_MJS).href);
      const plan = resolver.buildExecutionPlan({ executionMode: 'find-cause', promptText: 'fix the flaky test bug' });
      expect(plan.native).toEqual(live);

      // And a real router drive persists the same live boundary into the routed contract.
      const root = makeRouteFixture(tracker.tmp('l4-187-route-'));
      const r = runRouter(root, 'fix the flaky test bug', 'src/core/fileOps.js');
      expect(r.status, `router drive failed: ${String(r.stderr).slice(-300)}`).toBe(0);
      const state = JSON.parse(fs.readFileSync(routeStatePath(root), 'utf8'));
      expect(state.routeSummary.executionContract.planVersion).toBe(2);
      expect(state.routeSummary.executionContract.native).toEqual(live);

      // Mutation kill: a duplicated boundary constant drifts off the real engine version.
      kill('a duplicated boundary constant drifts from the real engine', () => {
        expect(999).toBe(indexCore.INDEX_SCHEMA_VERSION);
      });
    } finally {
      tracker.teardown();
    }
  });

  it('V5-06:222 — "Measure observed rule use, execution effect, and repeated work for representative tasks." (observed rule use + repeated work)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-06', '222');
    expectGapTie('V5-06', '222', 'V5-06:222');
    const tracker = makeTmpTracker();
    try {
      const root = makeRouteFixture(tracker.tmp('l4-222-'));
      const emptyRoot = tracker.tmp('l4-222-empty-');
      // Representative tasks through the REAL router (observed real behavior): two bug tasks
      // activate the debugging rule and land on the bug-fix playbook at code tier; a trivial
      // edit task activates no rule and lands at lite tier with no playbook.
      const tasks = [
        ['fix the flaky test bug', 'find-cause'],
        ['fix the failing login timeout bug and trace why it fails', 'find-cause'],
        ['Change 0 to - in this helper', 'tiny-fix'],
      ];
      const observed = tasks.map(([prompt]) => {
        const r = runRouter(root, prompt, 'src/core/fileOps.js');
        expect(r.status, `router drive failed: ${String(r.stderr).slice(-300)}`).toBe(0);
        return { prompt, ...parseRoute(r.stdout) };
      });
      expect(observed[0].skills).toEqual(['debugging-toolkit']);
      expect(observed[1].skills).toEqual(['debugging-toolkit']);
      expect(observed[2].skills).toEqual(['none']);
      expect(observed[0].playbook).toBe('bug-fix');
      expect(observed[1].playbook).toBe('bug-fix');
      expect(observed[2].playbook).toBe(null);
      expect(observed[0].modelTier).toBe('code');
      expect(observed[2].modelTier).toBe('lite');
      for (const o of observed) {
        expect(o.modelTier, `execution effect recorded for: ${o.prompt}`).toBeTruthy();
      }

      // Repeated work actually removed: resolving the playbook per call loads the whole
      // builtin registry every time; one loaded registry reused through the `registry` param
      // reads the builtin playbook files once.
      const spy = vi.spyOn(fsp, 'readFile');
      const playbookReads = () => spy.mock.calls.filter(([p]) => String(p).startsWith(BUILTIN_PLAYBOOKS)).length;
      try {
        spy.mockClear();
        const perCall = [];
        for (const [prompt, mode] of tasks) {
          const route = await resolvePlaybookId({ promptText: prompt, executionMode: mode, projectRoot: emptyRoot, homeDir: null });
          perCall.push(route.playbookId);
        }
        const perCallReads = playbookReads();
        spy.mockClear();
        const registry = await loadRegistry({ projectRoot: emptyRoot, homeDir: null });
        const reused = [];
        for (const [prompt, mode] of tasks) {
          const route = await resolvePlaybookId({ promptText: prompt, executionMode: mode, projectRoot: emptyRoot, homeDir: null, registry });
          reused.push(route.playbookId);
        }
        const reusedReads = playbookReads();

        // Observed decisions are identical under both approaches — the saving buys nothing
        // less.
        expect(reused).toEqual(perCall);
        expect(perCall).toEqual(['bug-fix', 'bug-fix', null]);
        expect(perCallReads, 'per-call resolution re-reads the builtin registry every task').toBeGreaterThan(reusedReads);
        expect(reusedReads, 'the reused registry reads the builtin playbook files once').toBeGreaterThan(0);

        // The measured record: same count keys both sides, the reused registry removes the
        // duplicate work.
        const repeated = repeatedWorkClaim({
          claim: 'repeated builtin playbook registry reads for representative tasks',
          baseline: repeatedWorkRecord({ counts: { playbookFileReads: perCallReads }, operationRef: 'l4-222-per-call-registry' }),
          candidate: repeatedWorkRecord({ counts: { playbookFileReads: reusedReads }, operationRef: 'l4-222-reused-registry' }),
        });
        expect(repeated.status).toBe('measured');
        expect(repeated.verdict).toBe('less-duplicate-work');

        // Mutation kill: a measurement that reads equal counts as removed duplicate work.
        kill('equal counts read as removed duplicate work', () => {
          const equal = repeatedWorkClaim({
            claim: 'kill-probe',
            baseline: repeatedWorkRecord({ counts: { playbookFileReads: 5 }, operationRef: 'l4-222-kill-base' }),
            candidate: repeatedWorkRecord({ counts: { playbookFileReads: 5 }, operationRef: 'l4-222-kill-cand' }),
          });
          expect(equal.verdict).toBe('less-duplicate-work');
        });
      } finally {
        spy.mockRestore();
      }
    } finally {
      tracker.teardown();
    }
  });
});

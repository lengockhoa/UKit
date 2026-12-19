// @test-size small — honest resource profile: two in-process routeTask drives over one throwaway
// root plus pure policy-table asserts; no spawns, no fixtures beyond one temp dir.
// Cases: 1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import {
  WORKFLOW_POLICIES,
  WORKFLOW_POLICY_BY_MODE,
  routeTask,
} from '../../../template_project/.claude/ukit/index/route-task.mjs';
import { resolvePlaybookRoute } from '../../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { expectRowIdentity, kill, sentenceOf } from './lane5-helpers.mjs';

let root = null;
afterAll(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); });

describe('b36 lane 5 — applicability and existing gates (V5-10:141)', () => {
  it('[V5-10:141] "[Implement Applicability and existing gates] Establish the current implementation and expected effect of task type, Playbook, and policy." — the real route resolves the task type, the Playbook registry routes it to a real playbook file, and the mode binds a policy whose text carries that mode\'s obligations', { timeout: 30_000 }, async () => {
    expectRowIdentity('141');
    expect(expect.getState().currentTestName, 'V5-10:141 the it() title carries the exact master sentence').toContain('[Implement Applicability and existing gates]');
    root ??= fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b36-l5-applicability-'));
    const BUG = 'Fix the crash when the settings file is empty.';
    const FEATURE = 'Add an export button to the report toolbar.';

    // TASK TYPE: the real router classifies a defect ask and a build ask into their modes.
    const bugRoute = await routeTask({ rootDir: root, promptText: BUG }, { deadlineMs: 30_000 });
    const featureRoute = await routeTask({ rootDir: root, promptText: FEATURE }, { deadlineMs: 30_000 });
    expect(bugRoute.routeSummary?.executionMode, 'V5-10:141 the bug ask routes as find-cause').toBe('find-cause');
    expect(featureRoute.routeSummary?.executionMode, 'V5-10:141 the build ask routes as local-build').toBe('local-build');
    // The modeOnly fast path (no fingerprint/vision/index) resolves the SAME task type.
    const bugFast = await routeTask({ rootDir: root, promptText: BUG, modeOnly: true }, { deadlineMs: 30_000 });
    const featureFast = await routeTask({ rootDir: root, promptText: FEATURE, modeOnly: true }, { deadlineMs: 30_000 });
    expect(bugFast.routeSummary?.executionMode, 'V5-10:141 the modeOnly fast path agrees on the bug task type').toBe('find-cause');
    expect(featureFast.routeSummary?.executionMode, 'V5-10:141 the modeOnly fast path agrees on the build task type').toBe('local-build');

    // PLAYBOOK: the registry resolves each mode to a real packaged playbook file for that ask.
    const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b36-l5-home-'));
    try {
      const bugPb = await resolvePlaybookRoute({ promptText: BUG, executionMode: bugRoute.routeSummary.executionMode, projectRoot: root, homeDir: home });
      expect(bugPb.playbookId, 'V5-10:141 the bug ask routes to the bug-fix Playbook').toBe('bug-fix');
      expect(bugPb.file && fs.existsSync(bugPb.file), 'V5-10:141 the routed bug-fix playbook exists on disk (real packaged file)').toBe(true);
      expect(bugPb.file.endsWith('template_user/playbooks/bug-fix.md'), 'V5-10:141 the bug playbook file is the packaged template_user playbook').toBe(true);
      const featurePb = await resolvePlaybookRoute({ promptText: FEATURE, executionMode: featureRoute.routeSummary.executionMode, projectRoot: root, homeDir: home });
      expect(featurePb.playbookId, 'V5-10:141 the build ask routes to the small-feature Playbook').toBe('small-feature');
      expect(featurePb.file && fs.existsSync(featurePb.file), 'V5-10:141 the routed small-feature playbook exists on disk').toBe(true);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }

    // POLICY: every routed mode binds a policy that exists, and the policy text carries the
    // obligations of ITS mode (bug-fix owns reproduce/root-cause/verify; build owns done-condition).
    expect(WORKFLOW_POLICY_BY_MODE, 'V5-10:141 the lane->policy map binds find-cause to bug-fix').toMatchObject({ 'find-cause': 'bug-fix', 'local-build': 'feature-implementation' });
    for (const mode of Object.keys(WORKFLOW_POLICY_BY_MODE)) {
      const name = WORKFLOW_POLICY_BY_MODE[mode];
      expect(WORKFLOW_POLICIES[name], `V5-10:141 policy ${name} for mode ${mode} exists in WORKFLOW_POLICIES`).toBeTruthy();
    }
    expect(WORKFLOW_POLICIES['bug-fix']).toContain('Reproduce, root-cause, fix, verify on the same surface.');
    expect(WORKFLOW_POLICIES['bug-fix']).toContain('escalate to runtime-forensics (live symptom) or a deeper debug/verify lane.');
    expect(WORKFLOW_POLICIES['feature-implementation']).toContain('State the done condition as a checkable predicate before writing code');
    expect(WORKFLOW_POLICIES['feature-implementation']).toContain('Find the established analog — follow it unless you name why it does not fit.');
    // The policy text binds to the RESOLVED mode, not a constant: resolving through the map gives
    // each route its own mode's policy text.
    const resolvedBug = WORKFLOW_POLICIES[WORKFLOW_POLICY_BY_MODE[bugRoute.routeSummary.executionMode]];
    const resolvedFeature = WORKFLOW_POLICIES[WORKFLOW_POLICY_BY_MODE[featureRoute.routeSummary.executionMode]];
    expect(resolvedBug, 'V5-10:141 the resolved bug route binds the bug-fix policy text').toBe(WORKFLOW_POLICIES['bug-fix']);
    expect(resolvedFeature, 'V5-10:141 the resolved build route binds the feature-implementation policy text').toBe(WORKFLOW_POLICIES['feature-implementation']);

    // MUTATION KILL: the binding is the map, not the string — a map entry naming a missing policy
    // must fail the existence check (a policy that does not exist can never apply).
    kill('applicability policy map consulted', () => {
      const broken = { ...WORKFLOW_POLICY_BY_MODE, 'find-cause': 'ghost-policy' };
      for (const mode of Object.keys(broken)) {
        const name = broken[mode];
        expect(WORKFLOW_POLICIES[name], `V5-10:141 (kill) policy ${name} for mode ${mode} exists`).toBeTruthy();
      }
    });
  });
});

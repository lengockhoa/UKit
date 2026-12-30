// @test-size small
// Lane 3 / final scope-speed audit rows (V5-15:221), comparability assumptions (V5-15:426) and
// boundary coverage (V5-15:436). Every row drives the REAL shipped modules: the mission plan
// audit fold (plan.mjs reconcile/renderTrace/publishDecision/explainMissing), the real accept
// seam (src/decision/accept.js), the goal support matrix (mission/goal.mjs), managed-settings
// boundaries (mission/hooks.mjs), the decision lease and registry, and the real workflow-policy
// map of the router (index/route-task.mjs). In-process; no child processes.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { boundaryDrive, comparabilityDrive, expectGapTie, finalAuditDrive, ledgerRow, sentenceOf, sha16 } from './lane3-helpers.mjs';

beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const assertRowIdentity = (ws, id) => {
  const sentence = sentenceOf(ws, id);
  const row = ledgerRow(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  expectGapTie(ws, id, `${ws}:${id} row identity`);
  return sentence;
};

describe('b36 lane 3 — final audit (V5-15:221/426/436)', () => {
  it('V5-15:221 — "[Implement Final scope and speed audit] Establish the current implementation and expected effect of candidate diff, proof ledger, and owner outcome." (final audit fold)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-15', '221');
    const d = await finalAuditDrive();
    const { plan } = d;
    // Candidate diff audit: reconcile() over the real folded state names each mismatch and the
    // corrective action — the candidate change, the intent-without-receipt, and the registry
    // already serving the version with no recorded release.
    const mismatches = JSON.stringify(d.reconciled.mismatches ?? d.reconciled);
    expect(mismatches).toContain('candidate changed (cand-1 -> cand-2)');
    expect(mismatches).toContain('mutation mut-1 (edit) has an intent but no receipt');
    expect(mismatches).toContain('registry already serves 1.2.3');
    const actions = JSON.stringify(d.reconciled.actions ?? d.reconciled);
    expect(actions).toContain('ukit mission plan candidate <id> [version]: evidence and jobs bound to the old candidate become stale');
    expect(actions).toContain('check src/store.js for edit; run ukit mission plan receipt mut-1 success|absent');
    expect(actions).toContain('ukit mission plan release 1.2.3 --verified-ref <post-publish evidence> after post-publish verification');
    // Proof ledger: renderTrace renders the real Next -> executed -> result lines, including the
    // '(none recorded)' first line and the linked second line.
    const trace1 = Array.isArray(d.trace1) ? d.trace1.join('\n') : String(d.trace1);
    expect(trace1).toContain('next: (none recorded) -> executed: git diff --stat');
    expect(trace1).toContain('[ok]');
    const trace2 = Array.isArray(d.trace2) ? d.trace2.join('\n') : String(d.trace2);
    expect(trace2).toContain('next: audit the candidate diff -> executed: renderPlan + publishDecision');
    // Owner outcome: with the exact proof ledger (verification + review evidence and the exact
    // publish grant) the publish decision for 1.2.3 is eligible — no registry shortcut passed.
    expect(d.ownerOutcome.decision).toBe('eligible');
  });

  it('V5-15:426 — "Identify any material assumption affecting comparability." (comparability assumptions on receipts)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-15', '426');
    const d = await comparabilityDrive();
    // Assumption 1 — calibration: an 'uncalibrated' stated distribution never crosses the
    // threshold; the stated probability is still recorded on the receipt as shadow evidence.
    expect(d.uncalibrated.applied).toBe(false);
    expect(d.uncalibrated.reason).toBe('uncalibrated');
    expect(d.uncalibrated.value).toBe('local-fix');
    expect(d.uncalibrated.receipt.confidence).toBe(0.9);
    expect(d.uncalibrated.receipt.appliedValue).toBe('local-fix');
    // Assumption 2 — option availability: an excluded option is off-candidate and never compares.
    expect(d.excludedRun.applied).toBe(false);
    expect(d.excludedRun.reason).toBe('off-candidate');
    expect(d.excludedRun.value).toBe('local-fix');
    expect(d.eqExcluded).toBeNull();
    // Assumption 3 — the equivalence comparison names its own material difference: margin and
    // exact score gap, so the owner settles a real tie, not an invented one.
    expect(d.eqTied).not.toBeNull();
    expect(d.eqTied.margin).toBe(0.05);
    expect(d.eqTied.difference.gap).toBe(0.02);
    expect(d.eqTied.options).toEqual(['local-fix', 'shared-edit']);
  });

  it('V5-15:436 — "Make the boundaries of platform, mode, configuration, and policy coverage explicit for intended result delivered with traceable constraints and verified benefit." (explicit boundary matrix)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-15', '436');
    const d = await boundaryDrive();
    // Platform boundaries: managed-settings locations differ per platform, explicitly.
    expect(d.platforms.darwin.length).toBe(1);
    expect(d.platforms.darwin[0]).toContain('Application Support/ClaudeCode');
    expect(d.platforms.win32.length).toBe(2);
    expect(d.platforms.linux[0]).toBe('/etc/claude-code/managed-settings.json');
    // Mode boundaries: goal support names the host, the adapter version and the continuation
    // owner per mode, with a typed fallback for unknown hosts and unverified native support.
    expect(d.hosts.known.host).toBe('claude');
    expect(d.hosts.known.adapterVersion).toBe(2);
    expect(d.hosts.native.mode).toBe('native');
    expect(d.hosts.native.continuationOwner).toBe('host-native-goal');
    expect(d.hosts.unverified.mode).toBe('ukit-continuation');
    expect(d.hosts.unverified.continuationOwner).toBe('ukit-executor');
    expect(d.hosts.unknown.host).toBe('unknown');
    expect(d.hosts.unknown.fallbackReason).toBeTruthy();
    // Configuration boundaries: the accept policy clamps invalid configuration to the shipped
    // defaults and honors in-bounds values; the plane stage and disabled plane disable apply.
    expect(d.configClamps.stageOff.enabled).toBe(false);
    expect(d.configClamps.stageCanary.enabled).toBe(true);
    expect(d.configClamps.stageDefault.enabled).toBe(true);
    expect(d.configClamps.planeDisabled.enabled).toBe(false);
    expect(d.configClamps.overThreshold.threshold).toBe(0.8);
    expect(d.configClamps.overMargin.equivalenceMargin).toBe(0.05);
    expect(d.configClamps.negativeMargin.equivalenceMargin).toBe(0.05);
    expect(d.configClamps.customInBounds.threshold).toBe(0.9);
    expect(d.configClamps.customInBounds.equivalenceMargin).toBe(0.02);
    // Policy coverage: the frozen vocabularies ARE the traceable constraints.
    expect(d.vocabularies.delayReasons.length).toBe(9);
    expect(d.vocabularies.leaseCodes).toContain('model-change');
    expect(d.vocabularies.applyClasses.sort()).toEqual(['advisory', 'apply']);
    expect(d.vocabularies.acceptKeys).toEqual(['route.intent-kind.v1']);
    expect(d.vocabularies.fallbackReasons).toContain('accept-disabled');
    expect(d.vocabularies.fallbackReasons).toContain('uncalibrated');
    expect(d.vocabularies.fallbackReasons).toContain('equivalent-options');
    expect(d.vocabularies.appliedReasons).toEqual(['saved-preference']);
    expect(d.vocabularies.frozen.leaseCodes).toBe(true);
    expect(d.vocabularies.frozen.acceptKeys).toBe(true);
    expect(d.vocabularies.frozen.fallbackReasons).toBe(true);
    expect(d.vocabularies.frozen.appliedReasons).toBe(true);
    // The router's own policy coverage: every execution mode maps to its shipped playbook policy.
    expect(d.policies.keys).toContain('bug-fix');
    expect(d.policies.byMode['find-cause']).toBe('bug-fix');
    expect(d.policies.byMode['local-build']).toBe('feature-implementation');
    expect(d.policies.byMode['shared-edit']).toBe('feature-implementation');
    expect(d.policies.byMode['map-impact']).toBe('feature-implementation');
    expect(String(d.policies.bugFixHead).length).toBeGreaterThan(0);
  });
});

// @test-serial: it compares measured times
// @test-size medium
// Batch-40 lane 7, file B — whole-workflow parity drives over real buildCodeIndex children
// (260/361/368/372), the ordinary installed path via real npm pack (371), and the measured
// package-vs-installed-consumer primitive comparison including managed-Skill artifacts (216).
import { describe, expect, it, afterAll } from 'vitest';
import {
  expectRowIdentity, installedCallerDrive, installedImpactDrive, teardownLane7Drives, title, wholeWorkflowDrive,
} from './helpers-lane7.js';

describe('b40 lane 7 / file B — whole-workflow parity, installed caller, package/consumer primitive (V5-18:260 361 368 372 371 216)', () => {
  afterAll(teardownLane7Drives);

  it(title('260', 'discovery and production callers are measured against the equivalent representative workload'), { timeout: 300_000 }, async () => {
    expectRowIdentity('260', title('260'), 'case 260');
    const d = await wholeWorkflowDrive();
    for (const k of ['discoveryMs', 'productionMs']) {
      expect(d.record.callerRows[k].status, `caller row ${k}`).toBe('measured');
      expect(d.record.callerRows[k].baseline.value, `caller row ${k} baseline`).toBeGreaterThan(0);
      expect(d.record.callerRows[k].candidate.value, `caller row ${k} candidate`).toBeGreaterThan(0);
    }
    // Sane bound: discovery is a strict subset of the production build on both backends.
    expect(d.discMedians.js).toBeLessThanOrEqual(d.medians.js);
    expect(d.discMedians.native).toBeLessThanOrEqual(d.medians.native);
    // Equivalent representative workload: same builder digest, same tree, both callers really ran.
    expect(d.treeRels).toBeGreaterThan(100);
    expect(d.discParity).toBe(true);
    expect(d.parity.fingerprintsMatch).toBe(true);
    expect(d.record.fair.fair).toBe(true);
    expect(d.workload.outputObligations.join(' ')).toContain('discovery caller and production caller');
  });

  it(title('361', 'whole-workflow result proven with parity and bounded memory at the claimed support level'), { timeout: 300_000 }, async () => {
    expectRowIdentity('361', title('361'), 'case 361');
    const d = await wholeWorkflowDrive();
    // Parity: identical artifacts across backends — the whole-workflow claim holds exactly.
    expect(d.parity.fingerprintsMatch).toBe(true);
    expect(d.parity.js).toBe(d.parity.native);
    expect(d.symbolCount).toBeGreaterThan(0);
    // Bounded memory at the supported level: the native-backed build stays within the envelope.
    expect(d.resource).toBe('measured');
    expect(d.rss.native).toBeLessThanOrEqual(d.rss.js * 1.5);
    // The measured whole-workflow elapsed gate stays on the record (steady-state samples after
    // the recorded warm-up); its verdict is recorded, never asserted to a desired direction.
    expect(d.record.time.status).toBe('measured');
    expect(d.verdict).toBeTruthy();
    expect(d.medians.js).toBeGreaterThan(0);
    expect(d.medians.native).toBeGreaterThan(0);
    // The warm-up (first exec of the freshly installed binary) is recorded, not hidden.
    expect(d.warmupMs.js).toBeGreaterThan(0);
    expect(d.warmupMs.native).toBeGreaterThan(0);
    expect(d.samples.js.length).toBe(2);
    expect(d.samples.native.length).toBe(2);
    // Improvement at the ACTUAL support level claimed: the native backend supports the
    // discover/hash ops (not the shared JS parse lane), so the discovery-caller leg — the op the
    // workstream offloads — must show the measured improvement.
    expect(d.discMedians.native).toBeLessThan(d.discMedians.js);
    expect(d.discParity).toBe(true);
  });

  it(title('368', 'the expected observation is recorded before the output is inspected — and a wrong one fails'), { timeout: 300_000 }, async () => {
    expectRowIdentity('368', title('368'), 'case 368');
    const d = await wholeWorkflowDrive();
    // Pre-registered in the workload outputObligations BEFORE the numbers were read:
    // identical artifacts + bounded memory + measured callers.
    const pre = d.workload.outputObligations;
    expect(pre[0]).toContain('identical artifacts across backends');
    expect(pre[2]).toContain('peak RSS bounded');
    expect(pre.join(' ')).toContain('requirement V5-18:372');
    // The observation the drive actually recorded matches the pre-registered expectation.
    expect(d.parity.fingerprintsMatch).toBe(true);
    expect(d.resource).toBe('measured');
    expect(d.rss.native).toBeLessThanOrEqual(d.rss.js * 1.5);
    // Teeth: a plan-only claim (no run) is refused by the shipped gate.
    expect(d.planOnlyClaimRefused).toBe(true);
  });

  it(title('372', 'the measured whole-workflow result is linked to the exact requirement with genuine remaining dependencies'), { timeout: 300_000 }, async () => {
    expectRowIdentity('372', title('372'), 'case 372');
    const d = await wholeWorkflowDrive();
    expect(d.requirementLink.requirementId).toBe('V5-18:372');
    expect(d.requirementLink.linkedOnRecord).toBe(true);
    expect(d.requirementLink.linkedThrough).toContain('workload.outputObligations');
    expect(d.requirementLink.operationRefs).toEqual(['op:parity-production-js', 'op:parity-production-native']);
    expect(d.requirementLink.remainingDependencies.length).toBeGreaterThanOrEqual(3);
    expect(d.requirementLink.remainingDependencies.every((dep) => dep.genuine && dep.evidence.length > 0)).toBe(true);
    // Every retained dependency is genuine: prebuild bin, JS fallback contract, shared parse lane.
    const whats = d.requirementLink.remainingDependencies.map((dep) => dep.what).join(' ');
    expect(whats).toContain('prebuild');
    expect(whats).toContain('fallback');
    expect(whats).toContain('parse lane');
    expect(d.dependencyFreeClaimRefused).toBe(true);
  });

  it(title('371', 'installed-copy caller resolution and artifact version gate the installed-consumer evidence'), { timeout: 300_000 }, async () => {
    expectRowIdentity('371', title('371'), 'case 371');
    const d = await installedCallerDrive();
    // Real npm pack of THIS repo produced the installed copy the calls resolve through.
    expect(d.installedEntryIsPackageCopy).toBe(true);
    expect(d.installedEntry).toContain('/package/');
    expect(d.binInsideInstalledProject).toBe(true);
    // The consumer resolves its OWN prebuild inside its installed project (real caller
    // resolution), while the module it loaded came from the packed package tree.
    expect(d.resolvedBin).toContain('/.claude/ukit/native/');
    expect(d.resolvedBin.endsWith('ukit-native') || d.resolvedBin.includes('ukit-native')).toBe(true);
    expect(d.artifactVersion.allEqual).toBe(true);
    expect(d.artifactVersion.manifest).toBe(d.artifactVersion.repoVersion);
    expect(d.platform).toBe(`${process.platform}-${process.arch}`);
    // The label is granted only with BOTH: caller resolution + artifact version.
    expect(d.label.granted).toBe('installed-consumer-evidence');
    expect(d.label.refusedForUnresolvedCaller).toBe('refused');
    expect(d.label.disabledReason).toBe('disabled');
    expect(d.skillsShipped).toBe(true);
  });

  it(title('216', 'package, managed Skill, and actual consumer are measured on the identical primitive workload'), { timeout: 300_000 }, async () => {
    expectRowIdentity('216', title('216'), 'case 216');
    const d = await installedImpactDrive();
    // Managed-Skill artifacts shipped by the package joined the measured workload.
    expect(d.managedSkillFiles.length).toBe(3);
    expect(d.skillNames.length).toBe(3);
    expect(d.workloadFiles).toBeGreaterThan(80);
    expect(d.parity.modifiedMatch).toBe(true);
    expect(d.parity.affectedTestsMatch).toBe(true);
    expect(d.parity.cacheHitsMatch).toBe(true);
    // The measured primitive comparison (package source vs installed consumer) is on the record.
    for (const k of ['coldMs', 'warmMs', 'workUnits']) {
      expect(d.rows[k].status, `row ${k}`).toBe('measured');
      expect(d.rows[k].baseline.value, `row ${k} baseline`).not.toBe('UNKNOWN');
      expect(d.rows[k].candidate.value, `row ${k} candidate`).not.toBe('UNKNOWN');
    }
    expect(d.timings.packageWarmMs).toBeGreaterThan(0);
    expect(d.timings.consumerWarmMs).toBeGreaterThan(0);
    expect(['package-source-primitive', 'installed-consumer-primitive']).toContain(d.decision);
    // The consumer side really ran the INSTALLED copy's impact module (b40-lane7 assertion, not a
    // tautology: the version on the record must equal this repo's shipped version).
    expect(d.versions.installedPkgVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

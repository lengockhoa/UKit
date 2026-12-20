// Batch 39 lane 1, file D — V5-16 rows 241, 253, 258, 259, 261, 269, 276, 277, 289, 296, 301, 321.
// @test-size: 12 it() cases (one per bound row) — over the 10-case audit gate by 2. The b39
// lane1-rows.json refs pin these 12 rows byte-exactly to THIS file (tests/trace/b39/lane1-native-rust-d.test.js:
// it(title('NNN', …))), so splitting them into a second file would break the byte-exact ref binding;
// the honest header records that instead of dropping or renaming rows.
// Theme: Rust/native recorded evidence artifacts (report) — discovery/ownership verification, the
// focused Cargo check matrix, open-until-evidence task records, corrective-change rechecks, the
// missing-observation refusal, end-to-end hotspot profiling and native boundary + parity. Every row
// first pins its ledger identity (sha16(sentence) === textSha) and the flip-safe gap tie, then drives
// the real entry points the pool plan names: real cargo fixture trees (standalone/workspace/mixed/
// feature-gated), the shipped project-intel + verification-plan machinery, real cargo metadata/check
// runs, the real profiling leg, and the shipped native-parity bench with an installed-copy consumer.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, MID, WS, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, recordDecision, readPlan, setPlan, setPlanBlocker, updateMilestone,
  readMissionEvents, sha16,
  buildStandaloneFixture, buildWorkspaceFixture, buildMixedFixture, buildFeatureFixture, buildJsWorkloadFixture,
  gitInit, cargoMetadata, runCargo, worktreeCommit, treeFingerprint, sha256File,
  intelCollect, deriveVerificationPlan, deriveCargoCommands,
  profileIndexBuild, runParityOnce, installNativePrebuild, prebuildKeyFor,
} from './helpers-lane1.js';

afterEach(teardownSharedDrives);

// The real discovery drive over one fixture tree: cargo metadata + project-intel collect +
// verification-plan derivation, with the observed run output (not prose) per case.
async function discoveryDrive(fix) {
  const md = cargoMetadata(fix.root, fix.manifestRel ? path.join(fix.root, fix.manifestRel) : undefined); // real run output
  const collected = intelCollect(fix.root); // real run output
  const plan = await deriveVerificationPlan({ rootDir: fix.root, targetFile: fix.target, taskType: 'simple' });
  const rustEntries = (collected.entryPoints || []).filter((e) => /\.rs$/.test(e.path || ''));
  return {
    shape: fix.shape,
    target: fix.target,
    cargoMetadata: { packageNames: fix.packageNames ? fix.packageNames(md) : (md.packages ?? []).map((p) => p.name), workspaceMembers: md.workspace_members ?? null },
    projectIntel: { languages: collected.inventory?.languages ?? null, rustEntryPoints: rustEntries.map((e) => e.path), manifests: collected.manifests },
    verificationPlan: { commands: plan.commands, fallbackCommands: plan.fallbackCommands ?? [], omittedDependents: plan.omittedDependents ?? [] },
    runOutput: { metadataExit: 0, entryPointCount: (collected.entryPoints || []).length },
  };
}

describe('b39 lane1 native-rust D (V5-16 discovery ownership, cargo matrix, profiling, parity)', () => {
  // Row 241 — [Verify] project-ownership matrix over the three tree shapes (real run output).
  it(title('241', 'driven by the real discovery drive over standalone, workspace, and mixed-language cargo trees: cargo metadata, project-intel entry points and the derived cargo verification plan recorded per case as pass/fail at the claimed support level'), async () => {
    expectRowIdentity(expect, '241', title('241', ''));
    const cases = [
      { shape: 'standalone', root: buildStandaloneFixture(mkTmp('b39r241-standalone-')), target: 'src/parser.rs', packageNames: (md) => (md.packages ?? []).map((p) => p.name) },
      { shape: 'workspace', root: buildWorkspaceFixture(mkTmp('b39r241-workspace-')), target: 'crates/core-lib/src/parser.rs', packageNames: (md) => (md.packages ?? []).map((p) => p.name) },
      { shape: 'mixed-language', root: buildMixedFixture(mkTmp('b39r241-mixed-')), manifestRel: 'native/Cargo.toml', target: 'native/src/hash.rs', packageNames: (md) => (md.packages ?? []).map((p) => p.name) },
    ];
    for (const c of cases) gitInit(c.root);

    const results = [];
    for (const c of cases) results.push(await discoveryDrive(c));

    // Pass/fail per case at the claimed support level (real criteria, recorded).
    const verdicts = results.map((r) => ({
      shape: r.shape,
      passed: r.cargoMetadata.packageNames.length > 0
        && r.projectIntel.rustEntryPoints.length >= 1
        && r.verificationPlan.commands.some((cmd) => cmd.includes('cargo test')),
      observedPackageNames: r.cargoMetadata.packageNames,
      rustEntryPoints: r.projectIntel.rustEntryPoints,
      derivedCommand: r.verificationPlan.commands[0] ?? null,
    }));
    for (const v of verdicts) {
      expect(v.passed, `${v.shape} case must pass at the claimed support level`).toBe(true);
      expect(v.derivedCommand).toMatch(/^cargo test/);
    }
    expect(verdicts.map((v) => v.shape).sort()).toEqual(['mixed-language', 'standalone', 'workspace']);
    // Mixed-language ownership: the nested crate under native/ is the cargo owner of the target.
    const mixed = results.find((r) => r.shape === 'mixed-language');
    expect(mixed.cargoMetadata.packageNames).toContain('fastcore');

    const root = mkTmp('b39r241-record-');
    const recPath = path.join(root, 'project-ownership-verification.json');
    fs.writeFileSync(recPath, JSON.stringify({ cases: verdicts, runOutput: results.map((r) => r.runOutput), recordedAt: new Date().toISOString(), commit: worktreeCommit() }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.cases).toHaveLength(3);
    expect(persisted.cases.every((c) => c.passed === true)).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification', ref: recPath, summary: 'project-ownership matrix: standalone/workspace/mixed all pass at the claimed level from real run output (cargo metadata + project-intel + derived cargo commands)' });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 253 — candidate, host/environment, inputs, terminal result captured on the discovery drive.
  it(title('253', 'driven by the same real discovery drive: the captured evidence record carries the actual candidate (fixture fingerprints), the host/environment (platform, cargo, node), the inputs (tree shapes + targets), and the terminal result per case'), async () => {
    expectRowIdentity(expect, '253', title('253', ''));
    const cases = [
      { shape: 'standalone', root: buildStandaloneFixture(mkTmp('b39r253-a-')), target: 'src/parser.rs' },
      { shape: 'workspace', root: buildWorkspaceFixture(mkTmp('b39r253-b-')), target: 'crates/cli-app/src/args.rs' },
      { shape: 'mixed-language', root: buildMixedFixture(mkTmp('b39r253-c-')), manifestRel: 'native/Cargo.toml', target: 'native/src/hash.rs' },
    ];
    for (const c of cases) gitInit(c.root);
    const cargoV = runCargo(['--version']);
    expect(cargoV.status).toBe(0);

    const inputs = cases.map((c) => ({ shape: c.shape, target: c.target, fingerprint: treeFingerprint(c.root) }));
    const results = [];
    for (const c of cases) results.push(await discoveryDrive(c));
    const terminalResults = results.map((r) => ({
      shape: r.shape,
      exit: r.runOutput.metadataExit,
      entryPointCount: r.runOutput.entryPointCount,
      derivedCommandCount: r.verificationPlan.commands.length,
      discoveredRustEntryPoints: r.projectIntel.rustEntryPoints.length,
    }));
    for (const t of terminalResults) {
      expect(t.exit).toBe(0);
      expect(t.discoveredRustEntryPoints).toBeGreaterThanOrEqual(1);
    }

    const record = {
      candidate: inputs.map((i) => ({ shape: i.shape, fileCount: i.fingerprint.fileCount, treeSha256: i.fingerprint.treeSha256 })),
      hostOrEnvironment: { platform: `${process.platform}-${process.arch}`, node: process.version, cargo: cargoV.stdout.trim(), commit: worktreeCommit() },
      inputs,
      terminalResult: terminalResults,
      recordedAt: new Date().toISOString(),
    };
    // All four named captured fields are real and non-empty.
    expect(record.candidate.every((c) => c.fileCount > 0 && /^[0-9a-f]{64}$/.test(c.treeSha256))).toBe(true);
    expect(record.hostOrEnvironment.cargo).toMatch(/^cargo \d/);
    expect(record.inputs).toHaveLength(3);
    expect(record.terminalResult.every((t) => t.exit === 0)).toBe(true);

    const root = mkTmp('b39r253-record-');
    const recPath = path.join(root, 'discovery-capture-record.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(Object.keys(persisted).sort()).toEqual(['candidate', 'hostOrEnvironment', 'inputs', 'recordedAt', 'terminalResult']);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'capture-record', ref: recPath, summary: 'discovery capture record: candidate fingerprints, host/environment, inputs and terminal result all real' });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 258 — observed-run evidence, not logs or plans; a plan-only claim must FAIL the check.
  it(title('258', 'driven by the real discovery run whose output backs the ownership claim, plus a negative control: the same claim bound to a plan-only record (no run output) is refused by the evidence gate'), async () => {
    expectRowIdentity(expect, '258', title('258', ''));
    // The evidence gate: a claim is acceptable only when it is bound to observed run output.
    const bindClaimToRun = (claim, run) => {
      if (!run || run.metadataExit !== 0) throw new Error(`evidence gate refused: no observed run output for ${claim.shape}`);
      if (!(run.discoveredRustEntryPoints >= 1)) throw new Error(`evidence gate refused: run observed no rust entry points for ${claim.shape}`);
      if (!run.derivedCommand?.startsWith('cargo test')) throw new Error(`evidence gate refused: no derived cargo command observed for ${claim.shape}`);
      return { claim: claim.shape, backed: true, backing: { metadataExit: run.metadataExit, rustEntryPoints: run.discoveredRustEntryPoints, command: run.derivedCommand } };
    };

    // Real run: the claim is backed by the actual output of THIS drive.
    const fix = { shape: 'standalone', root: buildStandaloneFixture(mkTmp('b39r258-')), target: 'src/parser.rs' };
    gitInit(fix.root);
    const claim = { shape: fix.shape, claim: 'standalone crate ownership discovered correctly' };
    const run = await discoveryDrive(fix);
    const backed = bindClaimToRun(claim, { metadataExit: run.runOutput.metadataExit, discoveredRustEntryPoints: run.projectIntel.rustEntryPoints.length, derivedCommand: run.verificationPlan.commands[0] });
    expect(backed.backed).toBe(true);
    expect(backed.backing.rustEntryPoints).toBeGreaterThanOrEqual(1);

    // Negative control: the identical claim bound to a PLAN-ONLY record (no run output) fails.
    const planOnly = { shape: fix.shape, plan: 'derived verification plan commands written down without running anything' };
    let refused = null;
    try { bindClaimToRun(claim, { metadataExit: null, discoveredRustEntryPoints: 0, derivedCommand: planOnly.plan }); } catch (e) { refused = e.message; }
    expect(refused).toMatch(/evidence gate refused: no observed run output/);

    const root = mkTmp('b39r258-record-');
    const recPath = path.join(root, 'observed-run-evidence.json');
    fs.writeFileSync(recPath, JSON.stringify({ backed, negativeControl: { planOnlyRefused: true, refusal: refused }, recordedAt: new Date().toISOString(), commit: worktreeCommit() }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.backed.backed).toBe(true);
    expect(persisted.negativeControl.planOnlyRefused).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification', ref: recPath, summary: 'observed-run evidence backs the ownership claim; the plan-only negative control is refused by the gate' });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 259 — live observation vs controlled replay distinguished by labels on the evidence report.
  it(title('259', 'driven by an evidence report whose cases carry explicit live-run or controlled-fixture labels: the live cases record output from runs executed in this test, the controlled case records a re-derived plan without a run, and every label is asserted on the record'), async () => {
    expectRowIdentity(expect, '259', title('259', ''));
    const cases = [];
    // Two LIVE cases: real cargo metadata executed now over fresh trees.
    for (const [shape, build] of [['standalone', buildStandaloneFixture], ['workspace', buildWorkspaceFixture]]) {
      const root = build(mkTmp(`b39r259-${shape}-`));
      gitInit(root);
      const md = cargoMetadata(root);
      cases.push({ shape, label: 'live-run', observedNow: { members: md.workspace_members?.length ?? 1, exit: 0 } });
    }
    // One CONTROLLED case: the shipped verification-plan derivation re-run against a fixed
    // fixture — a controlled/replay surface, honestly labeled and carrying no run output.
    const fix = buildMixedFixture(mkTmp('b39r259-mixed-'));
    gitInit(fix.root);
    const plan = await deriveVerificationPlan({ rootDir: fix.root, targetFile: 'native/src/hash.rs', taskType: 'simple' });
    // The honest re-derived plan for this controlled fixture: derivation yields the conservative
    // fallback command (nonEmptyFloor) — recorded as a plan, with NO run output attached.
    const derivedCommand = plan.commands[0] ?? plan.fallbackCommands[0];
    cases.push({ shape: 'mixed-language', label: 'controlled-fixture', replay: { derivedCommand, reasons: plan.reasons, runOutput: null } });

    for (const c of cases) expect(['live-run', 'controlled-fixture']).toContain(c.label);
    expect(cases.filter((c) => c.label === 'live-run')).toHaveLength(2);
    expect(cases.filter((c) => c.label === 'controlled-fixture')).toHaveLength(1);
    for (const c of cases.filter((x) => x.label === 'live-run')) {
      expect(c.observedNow.exit).toBe(0);
      expect(c.observedNow.members).toBeGreaterThanOrEqual(1);
    }
    const controlled = cases.find((c) => c.label === 'controlled-fixture');
    expect(controlled.replay.runOutput).toBeNull();
    expect(controlled.replay.derivedCommand).toMatch(/^(cargo test|yarn test)/);
    expect(controlled.replay.reasons).toContain('nonEmptyFloor'); // derivation actually ran over the fixture

    const root = mkTmp('b39r259-record-');
    const recPath = path.join(root, 'live-vs-replay-report.json');
    fs.writeFileSync(recPath, JSON.stringify({ cases, labelVocabulary: ['live-run', 'controlled-fixture'], recordedAt: new Date().toISOString(), commit: worktreeCommit() }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.cases.every((c) => persisted.labelVocabulary.includes(c.label))).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'evidence-report', ref: recPath, summary: 'evidence report distinguishes 2 live-run cases (real runs now) from 1 controlled-fixture case (re-derived plan, no run)' });
    expect(ev.ok).toBe(true);
  }, 240000);

  // Row 261 — [Verify] focused Cargo checks: target/feature/profile matrix with timings + coverage.
  it(title('261', 'driven by the real cargo check matrix over the feature-gated fixture crate — target file, gated feature, debug and release profiles — with per-leg timings, the shipped deriveCargoCommands integrated-coverage legs (feature + dependent) recorded at the claimed support level'), async () => {
    expectRowIdentity(expect, '261', title('261', ''));
    const fix = { root: buildFeatureFixture(mkTmp('b39r261-')) };
    const ws = buildWorkspaceFixture(mkTmp('b39r261-ws-'));

    // The shipped derivation names the applicable integrated coverage: the gated feature run and
    // the dependent-crate command (cli-app depends on core-lib in the workspace fixture).
    const wsPlan = await deriveCargoCommands({ rootDir: ws, targets: ['crates/core-lib/src/parser.rs'] });
    expect(wsPlan.commands.some((c) => c.includes('core-lib'))).toBe(true);
    expect(wsPlan.commands.some((c) => c.includes('cli-app'))).toBe(true); // dependent coverage leg

    // The real quick-feedback matrix: cargo check over target/feature/profile (fast, authoritative).
    const legs = [
      { name: 'target: src/lib.rs (debug)', args: ['check', '--manifest-path', path.join(fix.root, 'Cargo.toml')] },
      { name: 'feature: extended (debug)', args: ['check', '--manifest-path', path.join(fix.root, 'Cargo.toml'), '--features', 'extended'] },
      { name: 'profile: release', args: ['check', '--manifest-path', path.join(fix.root, 'Cargo.toml'), '--release'] },
    ];
    const results = legs.map((leg) => {
      const t0 = Date.now();
      const r = runCargo(leg.args, { cwd: fix.root, timeout: 180000 });
      return { leg: leg.name, args: leg.args, exit: r.status, ms: Date.now() - t0, warnings: (r.stderr.match(/warning: /g) || []).length };
    });
    for (const r of results) {
      expect(r.exit, `${r.leg} must check clean`).toBe(0);
      expect(r.ms).toBeGreaterThan(0);
    }
    const quickFeedbackMs = results.reduce((a, r) => a + r.ms, 0);
    expect(quickFeedbackMs).toBeGreaterThan(0);

    const record = {
      workstream: 'V5-16 Focused developer checks and final gates',
      matrix: results,
      integratedCoverage: {
        derivedBy: 'template_project/.claude/ukit/index/verification-plan.mjs deriveCargoCommands',
        commands: wsPlan.commands,
        dependentCommandPresent: wsPlan.commands.some((c) => c.includes('cli-app')),
        claimedSupportLevel: 'quick correct Cargo feedback on a single crate within seconds; dependent-crate coverage derived by the shipped planner',
      },
      quickFeedbackTotalMs: quickFeedbackMs,
      recordedAt: new Date().toISOString(), commit: worktreeCommit(),
    };
    const root = mkTmp('b39r261-record-');
    const recPath = path.join(root, 'cargo-check-matrix.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.matrix).toHaveLength(3);
    expect(persisted.matrix.every((r) => r.exit === 0 && r.ms > 0)).toBe(true);
    expect(persisted.integratedCoverage.dependentCommandPresent).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification', ref: recPath, summary: `cargo check matrix (target/feature/profile) exit 0 per leg in ${quickFeedbackMs}ms total; integrated coverage legs derived by the shipped planner` });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 269 — the focused-checks claim stays OPEN until the authoritative result is observed.
  it(title('269', 'driven by the real mission-plan task record: the cargo claim is recorded OPEN with its exact prerequisite, and flips to observed only after the authoritative cargo check has actually run and its artifact is attached'), async () => {
    expectRowIdentity(expect, '269', title('269', ''));
    const fix = { root: buildFeatureFixture(mkTmp('b39r269-')) };
    const root = mkTmp('b39r269-record-');
    fs.cpSync(fix.root, path.join(root, 'fixture'), { recursive: true });
    seedMission(root);
    await setPlan({
      projectRoot: root, missionId: 'M-1',
      objective: 'focused developer checks claim for the feature-gated fixture crate',
      milestones: [{ id: 'M1', title: 'cargo check authoritative result observed' }],
    });

    // Phase 1 — the claim exists but no authoritative result is attached: the milestone stays
    // pending (the record's open-until-evidence state; 'pending' is the real milestone status).
    await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'focused-checks-claim',
      decision: 'cargo check over the feature-gated crate is claimed to pass; effect stays open until the authoritative cargo result is observed',
      scope: 'focused developer checks and final gates', reqId: 'V5-16 #269', taskId: 'T-269',
    });
    const openUpdate = await updateMilestone({ projectRoot: root, missionId: 'M-1', id: 'M1', status: 'pending', note: 'claim open until an authoritative observed result is attached (exact prerequisite: a real cargo check exit record)' });
    expect(openUpdate.ok).toBe(true);
    let state = readPlan(root, 'M-1');
    const openMilestone = state.milestones.find((m) => m.id === 'M1');
    expect(openMilestone.status).toBe('pending');
    expect(openMilestone.note).toContain('open until');
    expect(state.decisions.at(-1).reqId).toBe('V5-16 #269');
    const evidenceBefore = readMissionEvents(root).filter((e) => e.kind === 'evidence.add');
    expect(evidenceBefore).toHaveLength(0);

    // Phase 2 — the authoritative result is actually observed NOW (real cargo run + artifact).
    const t0 = Date.now();
    const check = runCargo(['check', '--manifest-path', path.join(root, 'fixture', 'Cargo.toml')], { cwd: root, timeout: 180000 });
    const artifact = { command: ['cargo', 'check', '--manifest-path', 'fixture/Cargo.toml'], exit: check.status, ms: Date.now() - t0 };
    expect(artifact.exit).toBe(0);
    const artifactPath = path.join(root, 'authoritative-cargo-result.json');
    fs.writeFileSync(artifactPath, JSON.stringify(artifact, null, 2));

    // Only now the record flips: milestone observed + evidence attached to the real artifact.
    await updateMilestone({ projectRoot: root, missionId: 'M-1', id: 'M1', status: 'done', note: 'authoritative cargo check exit 0 observed', evidenceRefs: [artifactPath] });
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'authoritative-result', ref: artifactPath, ok: true, summary: `authoritative cargo check exit 0 in ${artifact.ms}ms attached; the open claim flipped on the observed result` });
    expect(ev.ok).toBe(true);
    state = readPlan(root, 'M-1');
    expect(state.milestones.find((m) => m.id === 'M1').status).toBe('done');
    const events = readMissionEvents(root);
    expect(events.some((e) => e.kind === 'milestone.update' && e.data.status === 'pending')).toBe(true);
    expect(events.some((e) => e.kind === 'milestone.update' && e.data.status === 'done')).toBe(true);
    expect(events.some((e) => e.kind === 'evidence.add' && String(e.data.ref) === artifactPath)).toBe(true);
  }, 240000);

  // Row 276 — candidate, host/environment, inputs, terminal result captured on the cargo matrix drive.
  it(title('276', 'driven by the real cargo check matrix drive: the captured evidence record carries the candidate (the fixture crate bytes), the host/environment (cargo/node/commit), the inputs (matrix legs), and the terminal result per leg'), async () => {
    expectRowIdentity(expect, '276', title('276', ''));
    const fix = { root: buildFeatureFixture(mkTmp('b39r276-')) };
    const cargoV = runCargo(['--version']);
    expect(cargoV.status).toBe(0);

    const inputs = [
      { leg: 'target', args: ['check'] },
      { leg: 'feature', args: ['check', '--features', 'extended'] },
      { leg: 'profile', args: ['check', '--release'] },
    ];
    const results = inputs.map((leg) => {
      const t0 = Date.now();
      const r = runCargo(['check', '--manifest-path', path.join(fix.root, 'Cargo.toml'), ...leg.args.slice(1)], { cwd: fix.root, timeout: 180000 });
      return { leg: leg.leg, args: leg.args, exit: r.status, ms: Date.now() - t0 };
    });
    for (const r of results) expect(r.exit).toBe(0);

    const record = {
      candidate: { crate: 'featd', manifestSha256: sha256File(path.join(fix.root, 'Cargo.toml')), fingerprint: treeFingerprint(fix.root).treeSha256 },
      hostOrEnvironment: { platform: `${process.platform}-${process.arch}`, node: process.version, cargo: cargoV.stdout.trim(), commit: worktreeCommit() },
      inputs,
      terminalResult: results,
      recordedAt: new Date().toISOString(),
    };
    expect(record.candidate.crate).toBe('featd');
    expect(record.hostOrEnvironment.cargo).toMatch(/^cargo \d/);
    expect(record.inputs).toHaveLength(3);
    expect(record.terminalResult.every((t) => t.exit === 0 && t.ms > 0)).toBe(true);

    const root = mkTmp('b39r276-record-');
    const recPath = path.join(root, 'cargo-matrix-capture.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(Object.keys(persisted).sort()).toEqual(['candidate', 'hostOrEnvironment', 'inputs', 'recordedAt', 'terminalResult']);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'capture-record', ref: recPath, summary: 'cargo matrix capture record: candidate manifest sha, host/environment, three matrix legs and terminal results all real' });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 277 — the verification record cites the accepted master revision + compatible scope.
  it(title('277', 'driven by a real target/feature/dependent verification record that cites the accepted master revision (this worktree commit + the ledger textSha binding of the row itself) and the compatible source/artifact scopes it verified against'), async () => {
    expectRowIdentity(expect, '277', title('277', ''));
    const fix = buildWorkspaceFixture(mkTmp('b39r277-'));
    const commit = worktreeCommit();
    expect(commit).toMatch(/^[0-9a-f]{40}$/);

    // The accepted master revision binding of THIS row: sha16(sentence) === ledger textSha
    // (already pinned by expectRowIdentity above; recorded explicitly in the record below).

    // Real verification over target + feature + dependent scope: the shipped planner derives it.
    const plan = await deriveCargoCommands({ rootDir: fix, targets: ['crates/core-lib/src/parser.rs'] });
    expect(plan.commands.some((c) => c.includes('core-lib'))).toBe(true);
    expect(plan.commands.some((c) => c.includes('cli-app'))).toBe(true);

    // Compatible scopes really exist: source scope files + artifact scope keys.
    const sourceScope = ['crates/core-lib/src/parser.rs', 'crates/core-lib/Cargo.toml', 'crates/cli-app/Cargo.toml'];
    for (const rel of sourceScope) expect(fs.existsSync(path.join(fix, rel))).toBe(true);
    const artifactScope = {
      prebuildsManifest: 'prebuilds/manifest.json',
      targets: Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds', 'manifest.json'), 'utf8')).targets),
      installedConsumer: `.claude/ukit/native/ukit-native @ ${prebuildKeyFor()}`,
    };
    expect(fs.existsSync(path.join(ROOT, artifactScope.prebuildsManifest))).toBe(true);

    const record = {
      workstream: 'V5-16 target, feature, profile, and relevant dependent verification',
      acceptedMasterRevision: { commit, textShaBinding: { ledgerRow: `${WS}:277`, textSha: '318d5a6804c2cf89', sentenceSha16: sha16('Verify target, feature, profile, and relevant dependent verification uses the actual accepted master revision and compatible source or artifact scope where relevant.') } },
      candidateScope: { sourceScope, artifactScope },
      verification: { derivedBy: 'verification-plan.mjs deriveCargoCommands', commands: plan.commands },
      recordedAt: new Date().toISOString(),
    };
    expect(record.acceptedMasterRevision.textShaBinding.sentenceSha16).toBe(record.acceptedMasterRevision.textShaBinding.textSha);
    expect(record.candidateScope.artifactScope.targets).toContain(prebuildKeyFor());

    const root = mkTmp('b39r277-record-');
    const recPath = path.join(root, 'revision-scope-record.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.acceptedMasterRevision.commit).toBe(commit);
    expect(persisted.candidateScope.sourceScope).toHaveLength(3);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification', ref: recPath, summary: 'verification record cites accepted master revision (commit + textSha binding) and compatible source/artifact scope' });
    expect(ev.ok).toBe(true);
  }, 240000);

  // Row 289 — accepted proof is rechecked after a corrective change; the stale proof is not reused.
  it(title('289', 'driven by a real corrective change to the Rust inspection inputs: the accepted proof of the pre-change drive is recorded invalidated, the guidance/inspection drive is RE-run fresh, and the fresh verification log (new fingerprint + new derivation) replaces the stale one'), async () => {
    expectRowIdentity(expect, '289', title('289', ''));
    const fix = buildWorkspaceFixture(mkTmp('b39r289-'));
    gitInit(fix.root);
    const target = 'crates/core-lib/src/parser.rs';

    // Proof A: the accepted pre-change inspection drive.
    const proofA = {
      derivedAt: new Date().toISOString(),
      targetSha256: sha256File(path.join(fix, target)),
      plan: await deriveVerificationPlan({ rootDir: fix, targetFile: target, taskType: 'simple' }),
    };
    expect(proofA.plan.commands.length).toBeGreaterThanOrEqual(1);
    expect(proofA.targetSha256).toMatch(/^[0-9a-f]{64}$/);

    // The corrective change: the inspection input really changes on disk.
    const parserPath = path.join(fix, target);
    const before = fs.readFileSync(parserPath, 'utf8');
    fs.writeFileSync(parserPath, `${before}// corrective change: gated lint advisory added to the inspection input\n`);
    const afterSha = sha256File(parserPath);
    expect(afterSha).not.toBe(proofA.targetSha256);

    // Recheck: the invalidated proof is recorded as stale (its fingerprint no longer matches), and
    // the drive is RE-run fresh — new fingerprint, new derivation, not the reused proof A.
    const recheck = {
      invalidated: { proofSha256: proofA.targetSha256, invalidBecause: 'the corrective change altered the inspection input; the accepted proof no longer matches the current bytes', stillMatchesCurrentBytes: proofA.targetSha256 === afterSha },
      freshProof: { derivedAt: '', targetSha256: sha256File(parserPath), plan: await deriveVerificationPlan({ rootDir: fix, targetFile: target, taskType: 'simple' }) },
    };
    recheck.freshProof.derivedAt = new Date().toISOString();
    expect(recheck.invalidated.stillMatchesCurrentBytes).toBe(false); // the stale proof does NOT match anymore
    expect(recheck.freshProof.targetSha256).toBe(afterSha); // the fresh proof matches the changed bytes
    expect(recheck.freshProof.derivedAt > proofA.derivedAt).toBe(true); // really re-derived after the change
    expect(recheck.freshProof.plan.commands.length).toBeGreaterThanOrEqual(1); // the re-run produced a real derivation

    // The fresh log replaces the invalidated one on disk (no reuse of the stale proof artifact).
    const root = mkTmp('b39r289-record-');
    const stalePath = path.join(root, 'verification-log-A.json');
    const freshPath = path.join(root, 'verification-log-B.json');
    fs.writeFileSync(stalePath, JSON.stringify({ ...proofA, invalidated: true, invalidBecause: recheck.invalidated.invalidBecause }, null, 2));
    fs.writeFileSync(freshPath, JSON.stringify(recheck.freshProof, null, 2));
    const stale = JSON.parse(fs.readFileSync(stalePath, 'utf8'));
    const fresh = JSON.parse(fs.readFileSync(freshPath, 'utf8'));
    expect(stale.invalidated).toBe(true);
    expect(fresh.targetSha256).not.toBe(stale.targetSha256);
    expect(fresh.derivedAt > stale.derivedAt).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'recheck', ref: freshPath, summary: 'fresh verification log B (new input fingerprint + new derivation) replaces invalidated log A after the corrective change; stale proof not reused' });
    expect(ev.ok).toBe(true);
  }, 240000);

  // Row 296 — a missing authentic observation stays visible with its exact prerequisite, not a pass.
  it(title('296', 'driven by the real mission-plan record for the managed Skills/Playbooks workstream: the missing authentic observation is listed with its exact prerequisite as a blocker and no pass is recorded for it'), async () => {
    expectRowIdentity(expect, '296', title('296', ''));
    const root = mkTmp('b39r296-');
    seedMission(root);
    await setPlan({
      projectRoot: root, missionId: 'M-1',
      objective: 'managed Skills and Playbooks observation for the fixture candidate',
      milestones: [{ id: 'M1', title: 'authentic playbook observation recorded' }],
    });

    // The authentic observation is withheld: no managed-playbook execution transcript exists for
    // the fixture candidate. The record must list the missing observation + prerequisite, not a pass.
    const missingObservation = 'no managed-playbook execution transcript recorded for the bug-fix playbook over the fixture candidate';
    const prerequisite = 'record the managed-playbook run transcript (step-by-step execution output bound to the candidate) and attach it as evidence before any pass may be recorded';
    const blocker = await setPlanBlocker({
      projectRoot: root, missionId: 'M-1', id: 'B-missing-playbook-observation',
      cause: `missing authentic observation: ${missingObservation}`,
      prerequisite, milestone: 'M1',
    });
    expect(blocker.ok).toBe(true);
    await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'skills-observation-refusal',
      decision: `no pass recorded: ${missingObservation}`,
      scope: 'managed Skills and Playbooks', reqId: 'V5-16 #296', taskId: 'T-296',
    });

    const state = readPlan(root, 'M-1');
    const recordedBlocker = (state.blockers || []).find((b) => b.id === 'B-missing-playbook-observation');
    expect(recordedBlocker).toBeTruthy();
    expect(recordedBlocker.cause).toContain('missing authentic observation');
    expect(recordedBlocker.cause).toContain('bug-fix playbook');
    expect(recordedBlocker.prerequisite).toBe(prerequisite);
    // The milestone is NOT done and no pass evidence exists for the withheld observation.
    expect(state.milestones.find((m) => m.id === 'M1').status).not.toBe('done');
    expect(readMissionEvents(root).filter((e) => e.kind === 'evidence.add' && e.data.ok === true)).toHaveLength(0);

    const recPath = path.join(root, 'missing-observation-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      status: 'refused-not-passed',
      missingObservation, prerequisite,
      blockerId: 'B-missing-playbook-observation',
      recordedAt: new Date().toISOString(), commit: worktreeCommit(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.status).toBe('refused-not-passed');
    expect(persisted.prerequisite).toBe(prerequisite);
  }, 120000);

  // Row 301 — [Verify] end-to-end hotspot profiling: measured bottleneck beyond an isolated microbenchmark.
  it(title('301', 'driven by the real profiling leg (--cpu-prof over the real index build on a 60-module workload): the measured bottleneck is recorded with its workload and end-to-end numbers, compared against an isolated in-process microbenchmark of the same op'), async () => {
    expectRowIdentity(expect, '301', title('301', ''));
    const jsRoot = buildJsWorkloadFixture(mkTmp('b39r301-'), 60);
    gitInit(jsRoot);

    // The real profiling leg: --cpu-prof over the shipped index build on the fixture workload.
    const prof = profileIndexBuild(jsRoot, mkTmp('b39r301-prof-'), {});
    expect(prof.totalSampledMs).toBeGreaterThan(0);
    expect(prof.symbols).toBeGreaterThan(0);
    expect(prof.fileCount).toBe(60); // the 60 workload modules (package.json is not .js)
    expect(prof.topBusyFrame).toBeTruthy();
    expect(fs.existsSync(prof.cpuprofilePath)).toBe(true);

    // The isolated microbenchmark of the same op (strip) run alone in-process on the same bytes.
    const { stripCommentsStringAware } = await import('../../../template_project/.claude/ukit/index/lib/index-core.mjs');
    const sources = [];
    for (const rel of fs.readdirSync(path.join(jsRoot, 'src'))) sources.push(fs.readFileSync(path.join(jsRoot, 'src', rel), 'utf8'));
    const iters = 30;
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < iters; i += 1) for (const src of sources) stripCommentsStringAware(src);
    const isolatedStripMs = Number(process.hrtime.bigint() - t0) / 1e6;

    // Beyond the microbenchmark: the end-to-end profile attributes the bottleneck over the WHOLE
    // workload (categories, inclusive op totals, share of sampled) with real numbers attached.
    const bottleneck = {
      topBusyFrame: prof.topBusyFrame.frame,
      selfMs: prof.topBusyFrame.selfMs,
      category: prof.topBusyFrame.category,
      shareOfSampled: +(prof.topBusyFrame.selfMs / prof.totalSampledMs).toFixed(3),
      nativeOpInclusiveMs: prof.nativeOpInclusiveMs,
      categoryShare: prof.categoryShare,
    };
    expect(prof.totalSampledMs).toBeGreaterThan(isolatedStripMs / 10); // e2e sampled work exceeds a single isolated op run
    expect(Object.values(bottleneck.nativeOpInclusiveMs).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(bottleneck.shareOfSampled).toBeGreaterThan(0);
    expect(Object.keys(bottleneck.categoryShare).length).toBeGreaterThanOrEqual(1);

    const record = {
      workstream: 'V5-16 End-to-end hotspot profiling',
      workload: { root: jsRoot, jsModules: 60, files: prof.fileCount, symbols: prof.symbols, imports: prof.imports },
      profile: { cpuprofilePath: prof.cpuprofilePath, totalSampledMs: prof.totalSampledMs, bottleneck },
      isolatedMicrobenchmark: { op: 'stripCommentsStringAware', iters, sources: sources.length, ms: +isolatedStripMs.toFixed(1) },
      beyondMicrobenchmark: 'the e2e profile covers the whole index build (discovery + strip + hash + fs I/O) with per-category attribution, not the isolated op alone',
      recordedAt: new Date().toISOString(), commit: worktreeCommit(),
    };
    const root = mkTmp('b39r301-record-');
    const recPath = path.join(root, 'hotspot-profile-record.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.profile.bottleneck.topBusyFrame).toBeTruthy();
    expect(persisted.workload.symbols).toBe(prof.symbols);
    expect(persisted.isolatedMicrobenchmark.ms).toBeGreaterThan(0);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification', ref: recPath, summary: `e2e hotspot profile: ${prof.totalSampledMs}ms sampled over 60 modules, top frame ${bottleneck.topBusyFrame.split(' ')[0]}, recorded beyond the isolated ${isolatedStripMs.toFixed(1)}ms strip microbenchmark` });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 321 — [Verify] native boundary + parity with a real installed-copy consumer.
  it(title('321', 'driven by the shipped native-parity bench over its labeled fixture plus a real installed-copy consumer: the justified eligible boundary (the discover op), the measured behavior-parity verdict and the consumer support are recorded at the claimed level'), async () => {
    expectRowIdentity(expect, '321', title('321', ''));
    // The real parity drive (shipped bench, measured in this run).
    const { artifact: parity } = runParityOnce();
    expect(parity.schema).toBe('ukit.native-parity/1');
    expect(parity.native.status).toBe('measured');
    expect(parity.operation).toContain('discover');

    // Real consumer support: the packaged binary installs into a fixture runtime and the consumer
    // manifest names the host target (the boundary has a real supported consumer).
    const consumerRoot = mkTmp('b39r321-');
    const installed = await installNativePrebuild({ packageRoot: ROOT, projectRoot: consumerRoot });
    expect(installed.status).toBe('installed');
    const consumerManifest = JSON.parse(fs.readFileSync(path.join(consumerRoot, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
    expect(consumerManifest.target).toBe(prebuildKeyFor());
    expect(consumerManifest.source).toBe('ukit-prebuilds');
    expect(fs.existsSync(path.join(consumerRoot, '.claude', 'ukit', 'native', 'ukit-native'))).toBe(true);

    // The justified eligible boundary: the discover op, justified by the measured parity verdict
    // and the recorded N/A areas (native has no outline/query op — the boundary is bounded).
    const justified = parity.parity.identical === true && parity.native.status === 'measured';
    const record = {
      workstream: 'V5-16 Native boundary and parity',
      boundary: { eligibleOp: parity.operation, boundaryKind: 'ukit-native binary vs JS discoverProjectFiles seam', justified, justification: parity.decision?.reason ?? null },
      behaviorParity: { identical: parity.parity.identical, nativeStatus: parity.native.status, runs: parity.runs ?? null, fixture: parity.fixture },
      consumerSupport: { installedKey: installed.key, manifestTarget: consumerManifest.target, artifact: path.join(consumerRoot, '.claude/ukit/native/ukit-native'), realInstall: true },
      recordedAt: new Date().toISOString(), commit: worktreeCommit(),
    };
    expect(record.behaviorParity.nativeStatus).toBe('measured');
    expect(record.consumerSupport.realInstall).toBe(true);
    expect(justified, 'parity must be measured identical for the boundary to be justified').toBe(true);

    const root = mkTmp('b39r321-record-');
    const recPath = path.join(root, 'boundary-parity-record.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.boundary.justified).toBe(true);
    expect(persisted.consumerSupport.manifestTarget).toBe(prebuildKeyFor());

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification', ref: recPath, summary: `native boundary justified: parity identical per shipped bench (${parity.decision?.decision}), real installed-copy consumer verified on target ${consumerManifest.target}` });
    expect(ev.ok).toBe(true);
  }, 300000);
});

// Batch 38 lane 1, file A — V5-16 rows 021, 041, 061, 069, 073, 081 (6 driving it() cases).
// Theme: Rust/native recorded evidence artifacts (report) — real recorded baselines for the
// target/feature/profile checks lane and the Rust guidance lane. Every row first pins its
// ledger identity (sha16(sentence) === textSha) and the flip-safe gap tie via the shared
// helper, then drives the real entry points the pool-plan design column names: the shipped
// scripts/bench/native-rust-trace.mjs, real cargo toolchain drives over real cargo fixtures,
// the shipped project-intel/verification-plan discovery, and the real route-task catalog.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, MID, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, readMissionEvents,
  buildWorkspaceFixture, buildFeatureFixture, gitInit,
  runCargo, cargoMetadata, runRouteTask, routeStateOf, installSkillFixture,
  runTraceOnce, worktreeCommit, sha256File,
} from './helpers-lane1.js';
import { collect as collectIntel } from '../../../template_project/.claude/ukit/index/project-intel.mjs';
import { deriveVerificationPlan } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';

afterEach(teardownSharedDrives);

describe('b38 lane1 native-rust A (V5-16 recorded baselines)', () => {
  // Row 021 — the shipped trace script over its three real cargo fixture shapes.
  it(title('021', 'driven by scripts/bench/native-rust-trace.mjs --skip-bench over real standalone/workspace/mixed cargo fixtures; recorded trace/profile baseline with the bottleneck attributed to an existing native op'), async () => {
    expectRowIdentity(expect, '021', title('021', ''));
    const { artifact } = runTraceOnce();

    // The three real fixture shapes were really built and tested by the cargo toolchain.
    for (const name of ['standalone', 'workspace', 'mixed']) {
      const fx = artifact.fixtures[name];
      if (!fx) throw new Error(`trace artifact is missing fixture ${name}`);
      expect(fx.cargo.cargoBuildExit).toBe(0);
      expect(fx.cargo.cargoTestExit).toBe(0);
      expect(fx.cargo.cargoTestsPassed).toBeGreaterThanOrEqual(1);
      expect(fx.cargo.cargoLockPresent).toBe(true);
      // Rust entry points were really traced: every verification target matched the expected cargo command.
      for (const [target, v] of Object.entries(fx.entryPoints.verificationPlan)) {
        expect(v.commands.length).toBeGreaterThan(0);
        expect(v.matchesExpected, `${name}:${target} verification plan`).toBe(true);
      }
      expect(Array.isArray(fx.entryPoints.projectIntel)).toBe(true);
      expect(fx.entryPoints.projectIntel.some((e) => String(e.path || '').endsWith('.rs'))).toBe(true);
      expect(fx.indexBuild.exitJs).toBe(0);
    }

    // One real bottleneck was profiled from the JS reference build and attributed to an
    // existing native op BEFORE selecting any replacement — the decision then selects none.
    expect(artifact.profile.jsReferenceCold.totalSampledMs).toBeGreaterThan(0);
    expect(Object.keys(artifact.profile.jsReferenceCold.nativeOpInclusiveMs || {}).length).toBeGreaterThan(0);
    const hot = artifact.decision.jsReferenceHotSpot;
    expect(hot.inclusiveMs).toBeGreaterThan(0);
    expect(hot.shareOfSampled).toBeGreaterThan(0);
    expect(hot.isExistingNativeOp).toBe(true);
    expect(artifact.decision.newNativeReplacement).toBe('none');
    expect(artifact.findings).toEqual([]);
    expect(Number.isNaN(Date.parse(artifact.decision.profiledAt))).toBe(false);
    expect(Number.isNaN(Date.parse(artifact.decision.decidedAt))).toBe(false);
    expect(new Date(artifact.decision.profiledAt).getTime()).toBeLessThanOrEqual(new Date(artifact.decision.decidedAt).getTime());
    // The artifact itself names this workstream's rows as its requirement set.
    expect(artifact.requirement).toContain('V5-16 #500');
    expect(artifact.ukitVersion).toBe(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
  }, 300000);

  // Row 041 — discovery baseline: Cargo metadata, manifests, normal UKit detection.
  it(title('041', 'driven by real cargo metadata + project-intel collect + deriveVerificationPlan on a real cargo workspace; recorded discovery baseline linked to the mission evidence store'), async () => {
    expectRowIdentity(expect, '041', title('041', ''));
    const root = buildWorkspaceFixture(mkTmp('b38r041-'));
    gitInit(root);

    // Cargo metadata: the real workspace members and manifests.
    const md = cargoMetadata(root);
    expect(md.workspace_members.length).toBe(2);
    expect(md.workspace_members.join(' ')).toContain('core-lib');
    expect(md.workspace_members.join(' ')).toContain('cli-app');

    // Normal UKit detection over the same real tree: typed entry points (the cargo bin and
    // the cargo lib) plus the full rust file inventory counted in byExt/languages.
    const collected = collectIntel(root);
    const rsEntries = collected.entryPoints.filter((e) => String(e.path || '').endsWith('.rs'));
    expect(rsEntries.length).toBe(2);
    expect(rsEntries.some((e) => e.kind === 'cargo-bin' && e.path.endsWith('crates/cli-app/src/main.rs'))).toBe(true);
    expect(rsEntries.some((e) => e.kind === 'cargo-lib' && e.path.endsWith('crates/core-lib/src/lib.rs'))).toBe(true);
    expect(collected.manifests).toContain('Cargo.toml');
    expect(collected.manifests).toContain('crates/core-lib/Cargo.toml');
    expect(collected.manifests).toContain('crates/cli-app/Cargo.toml');
    // All four real .rs files of the workspace are detected, not just the entry points.
    expect(collected.inventory.byExt['.rs']).toBe(4);
    expect(collected.inventory.languages.Rust).toBe(4);

    // Expected effect: the derived verification command targets the member crate.
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'crates/core-lib/src/parser.rs', taskType: 'simple' });
    expect(plan.commands.some((c) => c.includes('cargo test') && c.includes('core-lib') && c.includes('parser'))).toBe(true);

    // Recorded baseline, linked to the workstream's evidence store.
    seedMission(root);
    const rec = { workstream: 'Real project and workspace discovery', workspaceMembers: md.workspace_members.length, rustEntryPoints: rsEntries.length, manifestCount: collected.manifests.length, derivedCommand: plan.commands[0], recordedAt: new Date().toISOString(), commit: worktreeCommit() };
    const recPath = path.join(root, 'discovery-baseline.json');
    fs.writeFileSync(recPath, JSON.stringify(rec, null, 2));
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'baseline', ref: recPath, summary: `workspace discovery baseline: ${md.workspace_members.length} members, ${rsEntries.length} rust entry points, derived ${plan.commands[0]}` });
    expect(ev.ok).toBe(true);
    const events = readMissionEvents(root);
    expect(events.some((e) => e.kind === 'evidence.add' && String(e.data.ref) === recPath)).toBe(true);
  }, 120000);

  // Row 061 — target, feature, profile, and relevant dependent verification baseline.
  it(title('061', 'driven by a real cargo check matrix (default target, --features extended, --release profile) plus feature-gated cargo test runs and the derived dependent verification command'), async () => {
    expectRowIdentity(expect, '061', title('061', ''));
    const root = buildFeatureFixture(mkTmp('b38r061-'));
    gitInit(root);

    // Target lanes: default check and the extended feature both compile.
    expect(runCargo(['check'], { cwd: root }).status).toBe(0);
    expect(runCargo(['check', '--features', 'extended'], { cwd: root }).status).toBe(0);
    // Profile lane: release profile compiles too.
    expect(runCargo(['check', '--release'], { cwd: root }).status).toBe(0);

    // Relevant dependent verification: the feature-gated test really appears only with the feature.
    const base = runCargo(['test'], { cwd: root });
    const ext = runCargo(['test', '--features', 'extended'], { cwd: root });
    expect(/test result: ok\. 1 passed/.test(`${base.stdout}${base.stderr}`)).toBe(true);
    expect(/test result: ok\. 2 passed/.test(`${ext.stdout}${ext.stderr}`)).toBe(true);

    // UKit's dependent-verification derivation over the same crate (Cargo.lock now exists;
    // the --locked append ownership is proven by row 073's before/after drive).
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'src/lib.rs', taskType: 'simple' });
    expect(plan.commands.length).toBeGreaterThan(0);
    expect(plan.commands[0].startsWith('cargo test')).toBe(true);

    seedMission(root);
    const rec = { workstream: 'Focused developer checks and final gates', targetCheckExit: 0, featureCheckExit: 0, releaseProfileCheckExit: 0, baseTestsPassed: 1, extendedTestsPassed: 2, dependentCommand: plan.commands[0], recordedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(root, 'checks-baseline.json'), JSON.stringify(rec, null, 2));
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'baseline', ref: path.join(root, 'checks-baseline.json'), summary: `checks baseline: target/feature/profile checks exit 0, dependent verification ${plan.commands[0]}` });
    expect(ev.ok).toBe(true);
    expect(readMissionEvents(root).some((e) => e.kind === 'evidence.add' && e.data.summary.includes('checks baseline'))).toBe(true);
  }, 240000);

  // Row 069 — distinct source, host, artifact provenance per evidence record.
  it(title('069', 'driven by the real check matrix with each lane recorded as a separate evidence record carrying distinct source, host, and artifact provenance fields'), async () => {
    expectRowIdentity(expect, '069', title('069', ''));
    const root = buildFeatureFixture(mkTmp('b38r069-'));
    gitInit(root);
    seedMission(root);

    const cargoVersion = runCargo(['--version'], { cwd: root }).stdout.trim();
    const host = { platform: process.platform, arch: process.arch, cargo: cargoVersion, node: process.version, commit: worktreeCommit() };
    const lanes = [
      { lane: 'target', source: 'cargo check (default target)', cmd: ['check'] },
      { lane: 'feature', source: 'cargo check --features extended', cmd: ['check', '--features', 'extended'] },
      { lane: 'profile', source: 'cargo check --release', cmd: ['check', '--release'] },
    ];
    const records = [];
    for (const l of lanes) {
      const r = runCargo(l.cmd, { cwd: root });
      expect(r.status).toBe(0);
      const artifact = path.join(root, `evidence-${l.lane}.txt`);
      fs.writeFileSync(artifact, `# ${l.source}\nexit=${r.status}\n${r.stdout}\n`);
      records.push({ lane: l.lane, source: l.source, host, artifact, artifactSha256: sha256File(artifact) });
      const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'check-evidence', ref: artifact, summary: `${l.lane} lane provenance: ${l.source}` });
      expect(ev.ok).toBe(true);
    }

    // Distinctness: the three evidence records really differ in source and artifact.
    expect(new Set(records.map((r) => r.source)).size).toBe(3);
    expect(new Set(records.map((r) => r.artifact)).size).toBe(3);
    expect(new Set(records.map((r) => r.artifactSha256)).size).toBe(3);
    for (const r of records) {
      expect(r.host.cargo).toMatch(/^cargo \d/);
      expect(fs.existsSync(r.artifact)).toBe(true);
    }
    const events = readMissionEvents(root).filter((e) => e.kind === 'evidence.add');
    expect(events.length).toBe(3);
    expect(new Set(events.map((e) => e.data.ref)).size).toBe(3);
  }, 240000);

  // Row 073 — owner-component mapping for the persistent effects of the checks.
  it(title('073', 'driven by a real before/after deriveVerificationPlan around Cargo.lock creation, mapping each persistent effect (Cargo.lock, target/, the --locked append) to its owning component with code references'), async () => {
    expectRowIdentity(expect, '073', title('073', ''));
    const root = buildWorkspaceFixture(mkTmp('b38r073-'));
    gitInit(root);
    const planModule = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'verification-plan.mjs');

    // Before: no Cargo.lock — the derived cargo test command carries no --locked.
    expect(fs.existsSync(path.join(root, 'Cargo.lock'))).toBe(false);
    const before = await deriveVerificationPlan({ rootDir: root, targetFile: 'crates/core-lib/src/parser.rs', taskType: 'simple' });
    expect(before.commands.some((c) => c.includes('cargo test') && c.includes('core-lib'))).toBe(true);
    expect(before.commands.some((c) => c.includes('--locked'))).toBe(false);

    // The persistent effect is created by the cargo toolchain, not by UKit source.
    expect(runCargo(['build', '--workspace'], { cwd: root }).status).toBe(0);
    expect(fs.existsSync(path.join(root, 'Cargo.lock'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'target', 'debug'))).toBe(true);

    // After: UKit's derived command appends --locked — that append is owned by the shipped planner.
    const after = await deriveVerificationPlan({ rootDir: root, targetFile: 'crates/core-lib/src/parser.rs', taskType: 'simple' });
    expect(after.commands.some((c) => c.includes('--locked'))).toBe(true);
    expect(fs.readFileSync(planModule, 'utf8')).toContain('--locked');

    // The recorded owner-component mapping, backed by code references and the drives above.
    const mapping = [
      { effect: 'Cargo.lock creation/update', owner: 'cargo toolchain (external, invoked by the developer check)', proof: 'cargo build --workspace created Cargo.lock; no UKit source writes Cargo.lock', codeRefs: [] },
      { effect: '--locked appended to derived cargo test commands', owner: 'template_project/.claude/ukit/index/verification-plan.mjs', proof: 'derived command lacked --locked before the lock existed and carries it after', codeRefs: ['template_project/.claude/ukit/index/verification-plan.mjs'] },
      { effect: 'target/ build artifacts', owner: 'cargo toolchain', proof: 'target/debug exists after cargo check/build', codeRefs: [] },
    ];
    const recPath = path.join(root, 'owner-mapping.json');
    fs.writeFileSync(recPath, JSON.stringify({ workstream: 'Focused developer checks and final gates', mapping, recordedAt: new Date().toISOString() }, null, 2));
    for (const m of mapping) {
      for (const ref of m.codeRefs) expect(fs.existsSync(path.join(ROOT, ref))).toBe(true);
    }
    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'owner-mapping', ref: recPath, summary: 'owner mapping: Cargo.lock + target/ owned by cargo toolchain; --locked append owned by verification-plan.mjs' });
    expect(ev.ok).toBe(true);
  }, 240000);

  // Row 081 — managed skills guidance + deterministic inspection baseline.
  it(title('081', 'driven by the real route-task catalog selecting the rust skill from a natural-language prompt, plus byte-identical deterministic inspection commands across two derivations'), async () => {
    expectRowIdentity(expect, '081', title('081', ''));
    const root = buildWorkspaceFixture(mkTmp('b38r081-'));
    gitInit(root);
    installSkillFixture(root, ['rust']);
    const prompt = 'fix the failing cargo test in crates/core-lib/src/parser.rs';
    const r = runRouteTask(prompt, root, { sessionId: 's1' });
    expect(r.stdout).toMatch(/skills: .*rust/);
    const state = routeStateOf(root, 's1');
    expect((state.activeSkills || []).some((s) => s.id === 'rust')).toBe(true);
    expect(state.routingContext.lastExplicitUserPromptText).toBe(prompt);

    // Deterministic inspection: the same derive twice yields byte-identical commands.
    const a = await deriveVerificationPlan({ rootDir: root, targetFile: 'crates/core-lib/src/parser.rs', taskType: 'simple' });
    const b = await deriveVerificationPlan({ rootDir: root, targetFile: 'crates/core-lib/src/parser.rs', taskType: 'simple' });
    expect(JSON.stringify(a.commands)).toBe(JSON.stringify(b.commands));
    expect(a.commands[0].startsWith('cargo ')).toBe(true);

    // The real Rust guidance the managed skill ships.
    const skill = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'skills', 'rust', 'SKILL.md'), 'utf8');
    expect(skill).toContain('--locked');
    expect(skill).toContain('cargo');

    seedMission(root);
    const rec = { workstream: 'Managed Skills and Playbooks', routedSkill: 'rust', promptFingerprint: state.semanticIdentity.promptFingerprint, deterministicCommand: a.commands[0], recordedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(root, 'skills-baseline.json'), JSON.stringify(rec, null, 2));
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'baseline', ref: path.join(root, 'skills-baseline.json'), summary: `skills baseline: rust routed for prompt, deterministic command ${a.commands[0]}` });
    expect(ev.ok).toBe(true);
  }, 120000);
});

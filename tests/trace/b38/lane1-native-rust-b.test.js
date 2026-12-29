// Batch 38 lane 1, file B — V5-16 rows 091, 098, 100, 101, 114, 115, 121, 128, 130, 134
// (10 driving it() cases). Theme: Rust/native recorded evidence artifacts (report) — the
// recorded trigger/input/return/side-effect records for the skills and native lanes, the
// end-to-end profiling baseline, the canonical-producer linkage and cross-session resume,
// the native boundary/parity baseline, the prebuilt install change with its requirement
// references, and the owner-component mapping for the native topology. Every row first pins
// its ledger identity (sha16(sentence) === textSha) and the flip-safe gap tie via the shared
// helper, then drives the real entry points: the real route-task CLI, the real prebuild
// installer, the shipped bench/parity scripts, and a real --cpu-prof build-index child.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, MID, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, readMissionEvents, recordDecision, readPlan, setPlan,
  snapshotHashes, sha256File, nativeBin, prebuildKeyFor, installNativePrebuild,
  buildWorkspaceFixture, buildJsWorkloadFixture, gitInit,
  runNode, runCargo, runRouteTask, routeStateOf, auditEntriesOf, installSkillFixture,
  runTraceOnce, runParityOnce, profileIndexBuild, worktreeCommit,
} from './helpers-lane1.js';
import { deriveVerificationPlan } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';

afterEach(teardownSharedDrives);

describe('b38 lane1 native-rust B (V5-16 records, profiling, native boundary)', () => {
  // Row 091 — trigger, input representation, return value, side effects of the skills drive.
  it(title('091', 'driven by a real route-task CLI run over a real cargo workspace; the persisted record carries the actual trigger prompt, the router input representation, the stdout return value, and the byte-level side effects'), async () => {
    expectRowIdentity(expect, '091', title('091', ''));
    const root = buildWorkspaceFixture(mkTmp('b38r091-'));
    gitInit(root);
    installSkillFixture(root, ['rust']);
    const before = snapshotHashes([root]);
    const prompt = 'fix the failing cargo test in crates/core-lib/src/parser.rs';
    const r = runRouteTask(prompt, root, { sessionId: 's1' });
    const state = routeStateOf(root, 's1');

    const record = {
      trigger: prompt,
      inputRepresentation: {
        argv: ['node', 'template_project/.claude/ukit/index/route-task.mjs', prompt, '--root', root, '--session-id', 's1'],
        routingContext: state.routingContext,
        promptFingerprint: state.semanticIdentity.promptFingerprint,
        taskInstanceId: state.semanticIdentity.taskInstanceId,
      },
      returnValue: { exitCode: r.status, skillsLine: (r.stdout.match(/^skills: .*$/m) || [])[0] ?? null, routeSummary: state.routeSummary ?? null, executionMode: state.executionMode ?? null },
      sideEffects: {
        bytesChanged: JSON.stringify(before) !== JSON.stringify(snapshotHashes([root])),
        written: ['.claude/ukit/skill-router-state.json', '.ukit/storage/cache/route-state/s1.json', '.ukit/storage/cache/route-audit.json']
          .filter((rel) => fs.existsSync(path.join(root, rel))),
        auditEntries: auditEntriesOf(root).length,
      },
      recordedAt: new Date().toISOString(),
    };
    // The named fields hold the REAL drive values, not placeholders.
    expect(record.inputRepresentation.routingContext.lastExplicitUserPromptText).toBe(prompt);
    expect(record.inputRepresentation.promptFingerprint).toBeTruthy();
    expect(record.inputRepresentation.taskInstanceId).toBeTruthy();
    expect(record.returnValue.exitCode).toBe(0);
    expect(record.returnValue.skillsLine).toMatch(/^skills: .*/);
    expect(record.returnValue.routeSummary.primaryCommands.length).toBeGreaterThan(0);
    expect(record.sideEffects.bytesChanged).toBe(true);
    expect(record.sideEffects.written.length).toBe(3);
    expect(record.sideEffects.auditEntries).toBeGreaterThanOrEqual(1);
    const recPath = path.join(root, 'skills-drive-record.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    expect(JSON.parse(fs.readFileSync(recPath, 'utf8')).trigger).toBe(prompt);
  }, 120000);

  // Row 098 — requirement/scope references attached to a real guidance change.
  it(title('098', 'driven by adding a real custom rust-lints skill (triggers frontmatter) to a fixture and recording the change through recordDecision with V5-16 #098 requirement and scope references surviving into the plan state'), async () => {
    expectRowIdentity(expect, '098', title('098', ''));
    const root = buildWorkspaceFixture(mkTmp('b38r098-'));
    gitInit(root);
    seedMission(root, ['s1']);

    // Before the change: the custom skill is not in the catalog.
    const before = runRouteTask('review clippy lint warnings in crates/core-lib/src/parser.rs', root, { sessionId: 's1' });
    expect(before.status).toBe(0);
    expect(before.stdout).not.toMatch(/rust-lints/);

    // The real change: a managed custom skill with explicit triggers (block-style list,
    // the format the shipped parseSkillTriggers actually reads).
    const skillDir = path.join(root, '.claude', 'skills', 'rust-lints');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), [
      '---',
      'name: rust-lints',
      'description: deterministic clippy lint inspection for Rust crates',
      'triggers:',
      '  - clippy',
      '  - rust lints',
      '  - lint warnings',
      '---',
      '# Rust lints',
      '',
      'Run `cargo clippy --all-targets -- -D warnings` and map every lint to its fix.',
      '',
    ].join('\n'));

    const after = runRouteTask('review clippy lint warnings in crates/core-lib/src/parser.rs', root, { sessionId: 's1' });
    expect(after.status).toBe(0);
    const state = routeStateOf(root, 's1');
    expect((state.activeSkills || []).some((s) => s.id === 'rust-lints')).toBe(true);

    // Requirement and scope references retained on the change record (the mission plan
    // fold needs a real plan.set before readPlan returns state).
    await setPlan({ projectRoot: root, missionId: 'M-1', objective: 'retain requirement and scope references on the rust-lints guidance change', milestones: [{ id: 'M1', title: 'rust-lints change recorded' }] });
    const dec = await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'rust-lints-guidance',
      decision: 'add rust-lints custom skill for deterministic clippy inspection',
      scope: 'Rust language guidance and deterministic inspection',
      reqId: 'V5-16 #098', taskId: 'T-098',
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(root).find((e) => e.kind === 'decision.record');
    expect(event.data.reqId).toBe('V5-16 #098');
    expect(event.data.scope).toBe('Rust language guidance and deterministic inspection');
    expect(event.data.decision).toContain('rust-lints');
    const planState = readPlan(root, 'M-1');
    expect(planState.decisions.at(-1).reqId).toBe('V5-16 #098');
    expect(planState.decisions.at(-1).taskId).toBe('T-098');
  }, 120000);

  // Row 100 — distinct source/host/artifact provenance for the guidance + inspection evidence.
  it(title('100', 'driven by three real provenance records for the rust guidance lane: the skill file bytes, the router sidecar artifact, and the cargo toolchain version artifact — distinct source and artifact per record'), async () => {
    expectRowIdentity(expect, '100', title('100', ''));
    const root = buildWorkspaceFixture(mkTmp('b38r100-'));
    gitInit(root);
    seedMission(root, ['s1']);

    const skillFile = path.join(ROOT, 'template_project', '.claude', 'skills', 'rust', 'SKILL.md');
    const r = runRouteTask('fix the failing cargo test in crates/core-lib/src/parser.rs', root, { sessionId: 's1' });
    expect(r.status).toBe(0);
    const sidecar = path.join(root, '.ukit', 'storage', 'cache', 'route-state', 's1.json');
    const cargoVersion = runCargo(['--version'], { cwd: root }).stdout.trim();
    const versionArtifact = path.join(root, 'host-cargo-version.txt');
    fs.writeFileSync(versionArtifact, cargoVersion);

    const host = { platform: process.platform, arch: process.arch, commit: worktreeCommit(), node: process.version };
    const records = [
      { name: 'rust-guidance-bytes', source: 'template_project/.claude/skills/rust/SKILL.md', artifact: skillFile, sha256: sha256File(skillFile), host },
      { name: 'router-sidecar', source: 'route-task.mjs CLI session sidecar', artifact: sidecar, sha256: sha256File(sidecar), host },
      { name: 'cargo-toolchain', source: 'cargo toolchain version probe', artifact: versionArtifact, sha256: sha256File(versionArtifact), host },
    ];
    expect(new Set(records.map((x) => x.source)).size).toBe(3);
    expect(new Set(records.map((x) => x.sha256)).size).toBe(3);
    for (const rec of records) {
      expect(rec.sha256).toBe(sha256File(rec.artifact));
      expect(rec.host.platform).toBe(process.platform);
      const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'provenance', ref: rec.artifact, summary: `${rec.name}: ${rec.source}` });
      expect(ev.ok).toBe(true);
    }
    const events = readMissionEvents(root).filter((e) => e.kind === 'evidence.add' && e.data.kind === 'provenance');
    expect(events.length).toBe(3);
    expect(new Set(events.map((e) => e.data.ref)).size).toBe(3);
  }, 120000);

  // Row 101 — end-to-end hotspot baseline over real parsing/indexing/discovery/validation/runner workloads.
  it(title('101', 'driven by a 120-module real JS tree under --cpu-prof build-index (parsing+indexing), bench-discover with the prebuilt binary (discovery), and a real derived cargo test run on a workspace fixture (validation+runner)'), async () => {
    expectRowIdentity(expect, '101', title('101', ''));
    const jsRoot = buildJsWorkloadFixture(mkTmp('b38r101-'), 120);
    gitInit(jsRoot);

    // Discovery workload: real discoverProjectFiles with the prebuilt CLI binary.
    const bench = runNode([path.join(ROOT, 'scripts', 'native', 'bench-discover.mjs'), jsRoot, '--runs', '2'],
      { cwd: ROOT, env: { UKIT_NATIVE_BIN: nativeBin() }, timeout: 120000 });
    expect(bench.status).toBe(0);
    const totals = JSON.parse(bench.stdout);
    expect(totals.js.files).toBeGreaterThanOrEqual(121);
    expect(totals.native.files).toBe(totals.js.files);
    expect(totals.js.medianMs).toBeGreaterThan(0);
    expect(totals.native.medianMs).toBeGreaterThan(0);

    // Parsing + indexing workload: real --cpu-prof child of the shipped index build (JS path).
    const prof = profileIndexBuild(jsRoot, mkTmp('b38r101-prof-'), {});
    expect(prof.fileCount).toBe(120);
    expect(prof.symbols).toBeGreaterThanOrEqual(120);
    expect(prof.totalSampledMs).toBeGreaterThan(0);
    expect(prof.topBusyFrame).toBeTruthy();
    expect(prof.topBusyFrame.selfMs).toBeGreaterThan(0);

    // Validation + runner workload: derive the dependent verification, then really run it.
    const wsRoot = buildWorkspaceFixture(mkTmp('b38r101-ws-'));
    gitInit(wsRoot);
    expect(runCargo(['build', '--workspace'], { cwd: wsRoot }).status).toBe(0);
    const plan = await deriveVerificationPlan({ rootDir: wsRoot, targetFile: 'crates/core-lib/src/parser.rs', taskType: 'simple' });
    const cmd = plan.commands.find((c) => c.includes('cargo test') && c.includes('core-lib')) || plan.commands[0];
    const argv = cmd.trim().split(/\s+/);
    const run = runCargo(argv[0] === 'cargo' ? argv.slice(1) : argv, { cwd: wsRoot });
    expect(/test result: ok\. \d+ passed/.test(`${run.stdout}${run.stderr}`)).toBe(true);

    const baseline = {
      workstream: 'End-to-end hotspot profiling',
      discovery: { jsFiles: totals.js.files, jsMedianMs: totals.js.medianMs, nativeMedianMs: totals.native.medianMs },
      parsingIndexing: { symbols: prof.symbols, imports: prof.imports, totalSampledMs: prof.totalSampledMs, topBusyFrame: prof.topBusyFrame.frame, cpuprofile: prof.cpuprofilePath },
      validationRunner: { derivedCommand: cmd, runnerResult: 'ok', recordedAt: new Date().toISOString() },
      commit: worktreeCommit(),
    };
    fs.writeFileSync(path.join(jsRoot, 'e2e-baseline.json'), JSON.stringify(baseline, null, 2));
    seedMission(wsRoot);
    const ev = await addEvidenceOf({ projectRoot: wsRoot, missionId: MID, kind: 'baseline', ref: path.join(jsRoot, 'e2e-baseline.json'), summary: `e2e hotspot baseline: ${prof.symbols} symbols, discovery ${totals.js.files} files, runner ok via ${cmd}` });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 114 — diagnostic observations linked to their canonical producer.
  it(title('114', 'driven by the shipped native-rust-trace profiler artifact; every diagnostic observation is re-derived from the artifact and persisted with the canonical producer ref scripts/bench/native-rust-trace.mjs and its profiledAt'), async () => {
    expectRowIdentity(expect, '114', title('114', ''));
    const { artifact } = runTraceOnce();
    const producer = 'scripts/bench/native-rust-trace.mjs';
    const producerPath = path.join(ROOT, producer);
    expect(fs.existsSync(producerPath)).toBe(true);
    expect(fs.readFileSync(producerPath, 'utf8')).toContain('--cpu-prof');

    // Re-derive each observation from the artifact itself (the producer's recorded evidence).
    const cold = artifact.profile.jsReferenceCold;
    const topOp = Object.entries(cold.nativeOpInclusiveMs).sort((a, b) => b[1] - a[1])[0][0];
    expect(topOp).toBe(artifact.decision.jsReferenceHotSpot.nativeOp);
    const residualFrame = artifact.profile.nativeEnabledCold.topBusyFrame.frame;
    expect(residualFrame).toBe(artifact.decision.residualHotSpotWithNative.frame);

    const observations = [
      { observation: 'js-reference hotspot', value: { nativeOp: topOp, inclusiveMs: artifact.decision.jsReferenceHotSpot.inclusiveMs, shareOfSampled: artifact.decision.jsReferenceHotSpot.shareOfSampled }, producerRef: producer, profiledAt: artifact.decision.profiledAt },
      { observation: 'residual hotspot with native enabled', value: { frame: residualFrame, selfMs: artifact.decision.residualHotSpotWithNative.selfMs, shareOfSampled: artifact.decision.residualHotSpotWithNative.shareOfSampled }, producerRef: producer, profiledAt: artifact.decision.profiledAt },
      { observation: 'native op inclusive totals', value: cold.nativeOpInclusiveMs, producerRef: producer, profiledAt: artifact.decision.profiledAt },
    ];
    for (const o of observations) {
      expect(o.producerRef).toBe(producer);
      expect(o.profiledAt).toBe(artifact.decision.profiledAt);
    }
    // The artifact names this lane's ledger family as its requirement set — the linkage target.
    expect(artifact.requirement.some((r) => r.startsWith('V5-16 #'))).toBe(true);
    const record = { producer, producerPath: producerPath, observations, recordedAt: new Date().toISOString() };
    const root = mkTmp('b38r114-');
    fs.writeFileSync(path.join(root, 'producer-linked-observations.json'), JSON.stringify(record, null, 2));
    expect(JSON.parse(fs.readFileSync(path.join(root, 'producer-linked-observations.json'), 'utf8')).producer).toBe(producer);
  }, 300000);

  // Row 115 — enough exact evidence for another session to continue from current state.
  it(title('115', 'driven by a real --cpu-prof index build whose persisted resume record (artifact sha, command, top frame) is verified and re-derived by a fresh node child process without re-profiling'), async () => {
    expectRowIdentity(expect, '115', title('115', ''));
    const jsRoot = buildJsWorkloadFixture(mkTmp('b38r115-'), 40);
    gitInit(jsRoot);
    const prof = profileIndexBuild(jsRoot, mkTmp('b38r115-prof-'), {});

    const resume = {
      producerCommand: ['node', '--cpu-prof', '--cpu-prof-dir', path.dirname(prof.cpuprofilePath), path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs'), '--root', jsRoot],
      cpuprofilePath: prof.cpuprofilePath,
      cpuprofileSha256: sha256File(prof.cpuprofilePath),
      totalSampledMs: prof.totalSampledMs,
      symbols: prof.symbols,
      imports: prof.imports,
      topRawFrame: prof.topFrames[0].frame,
      recordedAt: new Date().toISOString(),
      rootForRelativeKeys: ROOT,
    };
    const recPath = path.join(jsRoot, 'resume-record.json');
    fs.writeFileSync(recPath, JSON.stringify(resume, null, 2));

    // Fresh authorized session: a new node child verifies the artifact and recomputes the
    // top raw frame straight from the cpuprofile samples — no re-profiling needed.
    const child = `
      const fs = require('node:fs');
      const crypto = require('node:crypto');
      const path = require('node:path');
      const rec = JSON.parse(fs.readFileSync(${JSON.stringify(recPath)}, 'utf8'));
      const bytes = fs.readFileSync(rec.cpuprofilePath);
      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      if (sha !== rec.cpuprofileSha256) throw new Error('artifact sha mismatch');
      const p = JSON.parse(bytes.toString('utf8'));
      const byId = new Map(p.nodes.map((n) => [n.id, n]));
      const self = new Map();
      p.samples.forEach((id, i) => {
        const cf = byId.get(id).callFrame;
        const url = cf.url ? path.relative(rec.rootForRelativeKeys, cf.url.replace(/^file:\\/\\//, '')) || cf.url : '';
        const key = (cf.functionName || '(anonymous)') + ' ' + url + ':' + (cf.lineNumber + 1);
        self.set(key, (self.get(key) ?? 0) + p.timeDeltas[i] / 1000);
      });
      let top = null;
      for (const [k, v] of self) if (!top || v > top[1]) top = [k, v];
      if (top[0] !== rec.topRawFrame) throw new Error('top frame mismatch: ' + top[0] + ' vs ' + rec.topRawFrame);
      process.stdout.write('resumed-ok ' + rec.symbols + ' ' + rec.imports + ' ' + Math.round(rec.totalSampledMs));
    `;
    const r = runNode(['-e', child], { cwd: ROOT, timeout: 60000 }); // frame names of node: modules are relative to the folder the profile was read in
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('resumed-ok');
    expect(Number(r.stdout.split(' ')[1])).toBe(prof.symbols);
  }, 240000);

  // Row 121 — native boundary and parity baseline (prebuilt CLI topology, no Node-API addon).
  it(title('121', 'driven by the shipped native-parity script over its labeled fixture plus a real topology inspection: the prebuilt ukit-native CLI binary, the spawn-based JSON protocol v1 loader, and no Node-API addon surface'), async () => {
    expectRowIdentity(expect, '121', title('121', ''));
    const { artifact } = runParityOnce();
    expect(artifact.schema).toBe('ukit.native-parity/1');
    expect(artifact.native.status).toBe('measured');
    expect(artifact.parity.identical).toBe(true);
    expect(artifact.js.details.exactCorrect).toBeGreaterThanOrEqual(1);
    expect(artifact.native.details.exactCorrect).toBe(artifact.js.details.exactCorrect);
    expect(artifact.native.prebuildManifestSha256Match).toBe(true);
    // The decision follows the two times measured here; which side is 2x faster on so few files depends on the machine.
    const [js, native] = [artifact.native.jsColdMs.medianMs, artifact.native.coldMs.medianMs];
    expect(Math.min(js, native)).toBeGreaterThan(0);
    expect(artifact.decision.decision).toBe(js / native >= 2 ? 'consider-native' : 'keep-js');
    expect(String(artifact.decision.reason).length).toBeGreaterThan(0);

    // Existing native topology: a prebuilt CLI binary, not a Node-API addon.
    const bin = nativeBin();
    expect(bin).toBeTruthy();
    expect(path.basename(bin)).toBe('ukit-native');
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds', 'manifest.json'), 'utf8'));
    expect(manifest.protocol).toBe(1);
    const loader = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs'), 'utf8');
    expect(loader).toContain('NATIVE_PROTOCOL_VERSION');
    expect(loader).toContain('spawn(');
    expect(loader.includes('process.dlopen')).toBe(false);
    expect(loader.includes('.node\'')).toBe(false);
  }, 120000);

  // Row 128 — the topology change recorded with requirement/scope references.
  it(title('128', 'driven by the real installNativePrebuild install into a fixture project runtime plus an idempotent reinstall; the change is recorded through recordDecision with V5-16 #128 requirement and scope references retained'), async () => {
    expectRowIdentity(expect, '128', title('128', ''));
    const root = mkTmp('b38r128-');
    seedMission(root, ['s1']);

    const first = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(first.status).toBe('installed');
    expect(first.key).toBe(prebuildKeyFor());
    const installedBin = path.join(root, '.claude', 'ukit', 'native', 'ukit-native');
    const installedManifest = path.join(root, '.claude', 'ukit', 'native', 'manifest.json');
    expect(fs.existsSync(installedBin)).toBe(true);
    const mf = JSON.parse(fs.readFileSync(installedManifest, 'utf8'));
    expect(mf.protocol).toBe(1);
    expect(mf.source).toBe('ukit-prebuilds');
    expect(mf.sha256).toBe(sha256File(nativeBin()));

    const second = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(second.status).toBe('unchanged');

    await setPlan({ projectRoot: root, missionId: 'M-1', objective: 'record the prebuilt CLI topology change with its requirement references', milestones: [{ id: 'M1', title: 'install recorded' }] });
    const dec = await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'native-topology-install',
      decision: 'install prebuilt ukit-native CLI into the project runtime (.claude/ukit/native)',
      scope: 'existing native topology, prebuilt CLI, and Node-API',
      reqId: 'V5-16 #128', taskId: 'T-128', candidate: first.key,
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(root).find((e) => e.kind === 'decision.record');
    expect(event.data.reqId).toBe('V5-16 #128');
    expect(event.data.scope).toBe('existing native topology, prebuilt CLI, and Node-API');
    expect(event.data.candidate).toBe(first.key);
    const planState = readPlan(root, 'M-1');
    expect(planState.decisions.at(-1).reqId).toBe('V5-16 #128');
    expect(planState.decisions.at(-1).candidate).toBe(first.key);
  }, 120000);

  // Row 130 — distinct provenance for evidence produced by the native topology.
  it(title('130', 'driven by the real install drive tied byte-for-byte to its prebuilt source artifact, plus a bench-discover run separating the native backend from the JS backend by distinct source/host/artifact fields'), async () => {
    expectRowIdentity(expect, '130', title('130', ''));
    const root = mkTmp('b38r130-');
    const jsRoot = buildJsWorkloadFixture(mkTmp('b38r130-js-'), 24);
    gitInit(jsRoot);

    const first = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(first.status).toBe('installed');
    const installedBin = path.join(root, '.claude', 'ukit', 'native', 'ukit-native');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
    const sourceBin = nativeBin();
    const host = { platform: process.platform, arch: process.arch, prebuildKey: prebuildKeyFor(), commit: worktreeCommit() };

    const bench = runNode([path.join(ROOT, 'scripts', 'native', 'bench-discover.mjs'), jsRoot, '--runs', '2'],
      { cwd: ROOT, env: { UKIT_NATIVE_BIN: sourceBin }, timeout: 120000 });
    expect(bench.status).toBe(0);
    const totals = JSON.parse(bench.stdout);
    expect(totals.js.backend).not.toBe(totals.native.backend);
    expect(totals.js.files).toBe(totals.native.files);

    const records = [
      { name: 'prebuilt-source', source: `prebuilds/${prebuildKeyFor()}/ukit-native (ukit-prebuilds manifest)`, artifact: sourceBin, sha256: sha256File(sourceBin), host },
      { name: 'installed-runtime', source: '.claude/ukit/native/ukit-native installed by installNativePrebuild', artifact: installedBin, sha256: sha256File(installedBin), host },
      { name: 'js-backend', source: `index-core discoverProjectFiles backend ${totals.js.backend} (Node path)`, artifact: path.join(jsRoot, 'discover-js-totals.json'), sha256: null, host },
    ];
    records[2].sha256 = (() => { fs.writeFileSync(records[2].artifact, bench.stdout); return sha256File(records[2].artifact); })();

    // The installed runtime really is the prebuilt source artifact (same bytes, same sha).
    expect(records[1].sha256).toBe(records[0].sha256);
    expect(manifest.sha256).toBe(records[0].sha256);
    expect(new Set(records.map((x) => x.source)).size).toBe(3);
    expect(new Set(records.map((x) => x.artifact)).size).toBe(3);
    for (const rec of records) {
      expect(rec.sha256).toBe(sha256File(rec.artifact));
      expect(rec.host.prebuildKey).toBe(prebuildKeyFor());
    }
  }, 120000);

  // Row 134 — owner-component mapping for the native topology, backed by code references.
  it(title('134', 'driven by a real install/absence drive plus code-reference checks mapping each persistent native-topology effect (installed runtime binary, packaged prebuilds, protocol v1 boundary) to its owning component'), async () => {
    expectRowIdentity(expect, '134', title('134', ''));
    const root = mkTmp('b38r134-');
    const installedBin = path.join(root, '.claude', 'ukit', 'native', 'ukit-native');

    // Real drive: the installed binary exists only because the owning installer created it.
    expect(fs.existsSync(installedBin)).toBe(false);
    const first = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(first.status).toBe('installed');
    expect(fs.existsSync(installedBin)).toBe(true);

    const prebuildsSrc = fs.readFileSync(path.join(ROOT, 'src', 'native', 'prebuilds.js'), 'utf8');
    const loaderSrc = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs'), 'utf8');
    const mapping = [
      { effect: '.claude/ukit/native/ukit-native installed into a project runtime', owner: 'src/native/prebuilds.js installNativePrebuild', proof: 'the binary appeared after the install drive and was absent before it', codeRefs: ['src/native/prebuilds.js'], marker: 'installNativePrebuild' },
      { effect: 'packaged prebuild artifacts (prebuilds/<key>/ukit-native + manifest.json + SHA256SUMS)', owner: 'release packaging of src/native/prebuilds.js NATIVE_TARGETS', proof: 'prebuilds/manifest.json and SHA256SUMS ship alongside the per-target binaries', codeRefs: ['src/native/prebuilds.js', 'prebuilds/manifest.json', 'prebuilds/SHA256SUMS'], marker: 'NATIVE_TARGETS' },
      { effect: 'JSON protocol v1 over stdin/stdout to the prebuilt CLI', owner: 'template_project/.claude/ukit/index/lib/native.mjs loader', proof: 'the loader spawns the backend binary and speaks NATIVE_PROTOCOL_VERSION 1', codeRefs: ['template_project/.claude/ukit/index/lib/native.mjs'], marker: 'NATIVE_PROTOCOL_VERSION' },
      { effect: 'Node-API addon surface', owner: 'none — deliberately absent', proof: 'the loader spawns a CLI process (spawn() and no process.dlopen), so no .node addon is loaded', codeRefs: ['template_project/.claude/ukit/index/lib/native.mjs'], marker: null },
    ];
    expect(prebuildsSrc).toContain('installNativePrebuild');
    expect(prebuildsSrc).toContain('NATIVE_TARGETS');
    expect(loaderSrc).toContain('NATIVE_PROTOCOL_VERSION');
    expect(loaderSrc).toContain('spawn(');
    expect(loaderSrc.includes('process.dlopen')).toBe(false);
    for (const m of mapping) {
      for (const ref of m.codeRefs) expect(fs.existsSync(path.join(ROOT, ref))).toBe(true);
    }
    const recPath = path.join(root, 'native-owner-mapping.json');
    fs.writeFileSync(recPath, JSON.stringify({ workstream: 'existing native topology, prebuilt CLI, and Node-API', mapping, recordedAt: new Date().toISOString() }, null, 2));
    expect(JSON.parse(fs.readFileSync(recPath, 'utf8')).mapping.length).toBe(4);
  }, 120000);
});

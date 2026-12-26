// @test-size medium
// Batch 40 lane 1, file B — V5-16 rows 328, 329, 330, 331, 332, 337, 338 (7 driving it() cases).
// Theme: Rust/native recorded evidence artifacts (report) — the native boundary and parity family:
// genuinely inapplicable cases recorded with their scope conditions, command/owner/status entries
// for topology/prebuilt-CLI/Node-API, receipt-result-scope reconciliation, the captured boundary
// with parity + consumer support, case selection inspection before "verified", reevaluation after a
// material input change, and the open-until-observed discipline for the parity claim. Every row
// first pins its ledger identity (sha16(sentence) === textSha) and the flip-safe gap tie via the
// shared helper, then drives the real entry points the pool plan names: scripts/bench/native-parity.mjs,
// the real prebuilt CLI binary over its JSON protocol, src/native/prebuilds.js topology, real cargo
// test drives on fixture crates and the real mission store.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ROOT, MID, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, recordDecision, readMissionEvents,
  sha256File, runNode, runCargo, nativeBin, runParityOnce, worktreeCommit,
  buildStandaloneFixture, buildWorkspaceFixture, buildMixedFixture, gitInit,
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, findTarget,
} from './helpers-lane1.js';
import { nativeHashFiles } from '../../../template_project/.claude/ukit/index/lib/native.mjs';

afterEach(teardownSharedDrives);

const sumPassed = (s) => [...String(s).matchAll(/test result: ok\. (\d+) passed/g)].reduce((a, m) => a + Number(m[1]), 0);

describe('b40 lane1 native-trace B (V5-16 native boundary and parity)', () => {
  // Row 328 — genuinely inapplicable cases for native boundary and parity, recorded with their scope condition.
  it(title('328', 'driven by the real native-parity artifact and the real shipped topology: two genuinely inapplicable cases are recorded with their actual scope conditions — a non-host prebuilt target the host parity drive cannot execute, and the native cold-index/query ops the binary does not expose (N/A in the artifact) — each entry carrying the condition and the evidence that makes it true'), async () => {
    expectRowIdentity(expect, '328', title('328', ''));
    const parity = runParityOnce(); // real scripts/bench/native-parity.mjs run, memoized
    const artifact = parity.artifact;
    const hostKey = prebuildKeyFor();

    // Case 1 — a shipped target that is NOT the host backend: the parity operation executes only
    // the host-resolved binary, so a non-host target is genuinely inapplicable on this host.
    const nonHost = NATIVE_TARGETS.find((t) => t.key !== hostKey);
    expect(nonHost, 'topology must ship more than the host target').toBeTruthy();
    expect(findTarget(nonHost.key)?.key).toBe(nonHost.key); // real topology entry
    const hostReallyDiffers = hostKey !== null && nonHost.key !== hostKey;
    expect(hostReallyDiffers).toBe(true);

    // Case 2 — the parity artifact itself records the inapplicable native ops: no index/query op.
    expect(artifact.native.status).toBe('measured');
    expect(artifact.native.coldIndexMs).toContain('N/A (no index op)');
    expect(artifact.native.queryLatencyMs).toContain('N/A (no query op)');

    const inapplicable = [
      {
        case: `prebuilt target ${nonHost.key} as a parity candidate`,
        inapplicable: true,
        scopeCondition: `the parity operation executes the host-resolved backend only (prebuildKeyFor() === ${hostKey} on ${process.platform}-${process.arch}); ${nonHost.key} (${nonHost.triple}) resolves to a binary that cannot be the executed backend on this host`,
        evidence: { hostKey, candidateKey: nonHost.key, candidateTriple: nonHost.triple, parityArtifactPlatform: artifact.platform, parityMeasuredOnly: artifact.native.platformKey },
      },
      {
        case: 'native cold-index and query latency comparison',
        inapplicable: true,
        scopeCondition: 'the ukit-native binary exposes discover/hash/grep/strip/impact only — it has no index or query op, so cold-index/query latency parity cannot be measured and the artifact records N/A',
        evidence: { nativeColdIndexMs: artifact.native.coldIndexMs, nativeQueryLatencyMs: artifact.native.queryLatencyMs, jsColdIndexMeasured: artifact.js.coldIndexMs !== 'N/A (no index op)' },
      },
    ];
    expect(artifact.native.platformKey).toBe(`${process.platform}-${process.arch}`); // parity really measured only the host backend
    expect(inapplicable.every((e) => e.inapplicable && e.scopeCondition.length > 40)).toBe(true);

    const root = mkTmp('b40r328-');
    const recPath = path.join(root, 'inapplicable-cases.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Native boundary and parity',
      inapplicableCases: inapplicable,
      parityArtifact: { path: parity.artifactPath, schema: artifact.schema, operation: artifact.operation },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.inapplicableCases).toHaveLength(2);
    expect(persisted.inapplicableCases.every((e) => e.inapplicable === true && e.scopeCondition && Object.keys(e.evidence).length >= 2)).toBe(true);
    expect(fs.existsSync(persisted.parityArtifact.path)).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: recPath, summary: '2 genuinely inapplicable parity cases recorded with real scope conditions (non-host target, no native index/query op) and disk evidence' });
    expect(ev.ok).toBe(true);
  }, 600000);

  // Row 329 — command, evidence owner, exact resulting status for topology / prebuilt CLI / Node-API.
  it(title('329', 'driven by three real surfaces: the shipped prebuilds topology (manifest + NATIVE_TARGETS inspected through a real node command), the real prebuilt CLI binary spawned over its JSON protocol (discover op on a real fixture), and the real Node-API loader (nativeHashFiles through native.mjs) — each entry records the command, the evidence owner file, and the exact resulting status'), async () => {
    expectRowIdentity(expect, '329', title('329', ''));
    const fixture = buildMixedFixture(mkTmp('b40r329-fixture-'));
    gitInit(fixture);
    const bin = nativeBin();
    expect(bin, 'the real prebuilt binary must exist for this host').toBeTruthy();

    // 1. Existing native topology — real command, real owner, exact status.
    const topo = spawnSync(process.execPath, ['-e', `
      const fs = require('node:fs');
      const m = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(ROOT, 'prebuilds', 'manifest.json'))}, 'utf8'));
      console.log(JSON.stringify({ protocol: m.protocol, targets: Object.keys(m.targets).length }));
    `], { encoding: 'utf8', timeout: 30000 });
    expect(topo.status).toBe(0);
    const topoOut = JSON.parse(topo.stdout.trim());
    const topologyEntry = {
      surface: 'existing native topology',
      command: ['node', '-e', 'read prebuilds/manifest.json'],
      owner: 'src/native/prebuilds.js NATIVE_TARGETS + prebuilds/manifest.json',
      status: `ok: protocol ${topoOut.protocol}, ${topoOut.targets} shipped targets`,
    };
    expect(topologyEntry.status).toBe(`ok: protocol 1, ${NATIVE_TARGETS.length} shipped targets`);

    // 2. Prebuilt CLI — the binary spawned directly over its JSON request protocol.
    const req = JSON.stringify({ op: 'discover', protocol: 1, root: fixture, extensions: ['.js', '.rs', '.json'], excludedDirs: ['node_modules', '.git'], deadlineMs: 30000 });
    const cli = spawnSync(bin, [], { input: `${req}\n`, encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
    expect(cli.status).toBe(0);
    const resp = JSON.parse(String(cli.stdout).trim().split('\n').pop());
    const cliEntry = {
      surface: 'prebuilt CLI',
      command: [bin, '< stdin JSON {op:"discover", protocol:1, root:fixture}>'],
      owner: `prebuilds/${prebuildKeyFor()}/ukit-native (JSON request protocol)`,
      status: resp.ok === true ? `ok: ${resp.files.length} files discovered, source ${resp.source}` : `failed: ${JSON.stringify(resp.error ?? resp)}`,
    };
    expect(resp.ok).toBe(true);
    expect(cliEntry.status).toContain('ok:');
    expect(resp.files.some((f) => f.path === 'src/index.js')).toBe(true);

    // 3. Node-API — the shipped loader's hash op driven in-process, on the real prebuilt binary.
    const hashFn = nativeHashFiles;
    const env = { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin };
    const hashes = await hashFn(fixture, ['src/index.js', 'native/src/hash.rs'], { env, nativeDir: path.join(ROOT, 'prebuilds') });
    const apiEntry = {
      surface: 'Node-API',
      command: ['nativeHashFiles(fixture, [src/index.js, native/src/hash.rs]) via native.mjs'],
      owner: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles/runNativeOp',
      status: hashes ? `ok: ${hashes.size} authoritative digests` : 'failed: backend unavailable',
    };
    expect(hashes, 'Node-API hash drive must succeed').toBeTruthy();
    expect(hashes.get('src/index.js')).toBe(sha256File(path.join(fixture, 'src/index.js')));

    // Every entry: real command, owner file that really exists, exact resulting status.
    const entries = [topologyEntry, cliEntry, apiEntry];
    for (const e of entries) {
      expect(e.command.length).toBeGreaterThanOrEqual(1);
      expect(e.owner).toBeTruthy();
      expect(e.status).toMatch(/^ok: /);
      expect(e.status).not.toBe('ok: ');
    }
    const ownerFiles = ['src/native/prebuilds.js', 'template_project/.claude/ukit/index/lib/native.mjs', bin];
    for (const f of ownerFiles) expect(fs.existsSync(f), `owner must really exist: ${f}`).toBe(true);

    const root = mkTmp('b40r329-rec-');
    const recPath = path.join(root, 'command-owner-status.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 existing native topology, prebuilt CLI, and Node-API',
      entries, cliDiscovered: resp.files.map((f) => f.path), apiHashes: Object.fromEntries(hashes.entries()),
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.entries.map((e) => e.surface)).toEqual(['existing native topology', 'prebuilt CLI', 'Node-API']);
    expect(persisted.entries.every((e) => e.command && e.owner && /^ok: /.test(e.status))).toBe(true);
    expect(persisted.cliDiscovered).toContain('src/index.js');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: recPath, summary: 'topology/prebuilt-CLI/Node-API entries each with real command, existing owner file and exact ok-status from the real drive' });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 330 — reconcile receipt, actual result, and requested scope before finalizing boundary and parity.
  it(title('330', 'driven by the real native-parity artifact reconciled through the real mission store: an evidence receipt is recorded for the requested parity scope, the actual result is read back from the artifact the receipt points at, and the reconciliation (receipt exists, result matches the requested scope and operation, no open mismatch) is derived — never asserted without the three real comparisons'), async () => {
    expectRowIdentity(expect, '330', title('330', ''));
    const parity = runParityOnce();
    const artifact = parity.artifact;
    const root = mkTmp('b40r330-');
    const requestedScope = 'native vs JS discover parity on the labeled fixture (tests/fixtures/native-parity), over the host-resolved backend';

    // Receipt: recorded in the real mission store, pointing at the real artifact.
    seedMission(root);
    const receipt = await addEvidenceOf({
      projectRoot: root, missionId: MID, kind: 'parity-receipt', ref: parity.artifactPath,
      summary: `requested scope: ${requestedScope}`,
    });
    expect(receipt.ok).toBe(true);
    const receiptEvent = readMissionEvents(root).find((e) => e.kind === 'evidence.add' && e.data.ref === parity.artifactPath);
    expect(receiptEvent, 'the receipt must really be in the mission store').toBeTruthy();

    // Actual result, read back from the artifact the receipt points at (not from memory).
    const result = {
      artifactExists: fs.existsSync(receiptEvent.data.ref),
      operation: artifact.operation,
      nativeStatus: artifact.native.status,
      parityIdentical: artifact.parity.identical,
      decision: artifact.decision.decision,
    };
    expect(result.artifactExists).toBe(true);
    expect(result.nativeStatus).toBe('measured');
    expect(result.parityIdentical).toBe(true);

    // Reconciliation, derived from the three real comparisons — never hardcoded.
    const scopeCoversResult = requestedScope.includes('discover parity')
      && result.operation.includes('discover')
      && artifact.native.platformKey === `${process.platform}-${process.arch}`;
    const receiptMatchesArtifact = receiptEvent.data.ref === parity.artifactPath;
    const noOpenMismatch = result.parityIdentical === true && result.nativeStatus === 'measured';
    const reconciled = scopeCoversResult && receiptMatchesArtifact && noOpenMismatch;

    const recPath = path.join(root, 'receipt-result-scope-reconciliation.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Native boundary and parity',
      requestedScope, receipt: { ok: receipt.ok, kind: receiptEvent.data.kind, ref: receiptEvent.data.ref },
      actualResult: result,
      reconciliation: { scopeCoversResult, receiptMatchesArtifact, noOpenMismatch, reconciled },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.reconciliation.reconciled).toBe(true);
    expect(persisted.reconciliation.scopeCoversResult).toBe(true);
    expect(persisted.receipt.ref).toBe(parity.artifactPath);

    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'reconciliation-record', ref: recPath, summary: 'receipt (mission store), actual result (parity artifact read back) and requested scope reconciled before finalizing native boundary and parity' });
    expect(ev.ok).toBe(true);
  }, 600000);

  // Row 331 — captured boundary with behavior parity + real consumer support, direct ref to the observed operation.
  it(title('331', 'driven by the real native-parity run (behavior parity: native discover classification identical to JS) plus a real consumer drive (build-index with the native backend over a mixed fixture, exit 0 with symbols indexed): the captured record carries a direct reference to the actual observed operation — the artifact path, its operation field and the exact consumer command — each re-verified against disk'), async () => {
    expectRowIdentity(expect, '331', title('331', ''));
    const parity = runParityOnce();
    const artifact = parity.artifact;

    // Behavior parity from the real harness run.
    expect(artifact.native.status).toBe('measured');
    expect(artifact.parity.identical, `parity details: ${JSON.stringify(artifact.parity)}`).toBe(true);
    expect(artifact.native.classification.exactCorrect).toBe(artifact.js.classification.exactCorrect);

    // Real consumer support: the shipped index build consumes the native backend for real.
    const fixture = buildMixedFixture(mkTmp('b40r331-fixture-'));
    gitInit(fixture);
    const bin = nativeBin();
    expect(bin).toBeTruthy();
    const consumer = runNode([path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs'), '--root', fixture],
      { cwd: fixture, env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin }, timeout: 180000 });
    expect(consumer.status).toBe(0);
    const symbols = Number((/^symbols: (\d+)$/m).exec(consumer.stdout)?.[1] ?? 0);
    expect(symbols).toBeGreaterThan(0);

    // Direct reference to the actual observed operation — re-verified against disk, not narrated.
    const directRef = {
      parityArtifactPath: parity.artifactPath,
      parityOperation: artifact.operation,
      parityNativeStatus: artifact.native.status,
      parityArtifactExistsOnDisk: fs.existsSync(parity.artifactPath),
      consumerCommand: ['node', 'template_project/.claude/ukit/index/build-index.mjs', '--root', fixture],
      consumerExitCode: consumer.status,
      consumerSymbolsIndexed: symbols,
      nativeBinaryUsed: bin,
    };
    expect(directRef.parityArtifactExistsOnDisk).toBe(true);
    expect(directRef.parityOperation).toBe(artifact.operation);

    const root = mkTmp('b40r331-rec-');
    const recPath = path.join(root, 'captured-boundary.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Native boundary and parity',
      boundary: {
        eligible: true,
        justification: 'the discover op is the overlap the parity harness measured; parity holds and a real consumer indexes symbols through the same backend',
      },
      behaviorParity: { identical: artifact.parity.identical, js: artifact.js.classification, native: artifact.native.classification },
      consumerSupport: { command: directRef.consumerCommand, exitCode: directRef.consumerExitCode, symbolsIndexed: symbols },
      directOperationRef: directRef,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.boundary.eligible).toBe(true);
    expect(persisted.behaviorParity.identical).toBe(true);
    expect(persisted.consumerSupport.exitCode).toBe(0);
    expect(persisted.directOperationRef.parityArtifactExistsOnDisk).toBe(true);
    expect(persisted.directOperationRef.consumerSymbolsIndexed).toBe(symbols);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'captured-evidence', ref: recPath, summary: 'eligible boundary captured: parity identical on the real harness run + real consumer (build-index) exit 0, with a disk-verified direct reference to the observed operations' });
    expect(ev.ok).toBe(true);
  }, 600000);

  // Row 332 — inspect real case selection and result scope before calling native boundary and parity verified.
  it(title('332', 'driven by a real case-selection drive: cargo test over all three fixture shapes plus the host parity case, each selected against a stated criterion and recorded with its result scope (backend/env/manifest) and its real status — the `verified` verdict is DERIVED from the recorded results, and a case without a recorded result forces the verdict false'), async () => {
    expectRowIdentity(expect, '332', title('332', ''));
    const parity = runParityOnce();
    const hostKey = prebuildKeyFor();

    const runCargoTest = (shape, root, args) => {
      const r = runCargo(args, { cwd: root, timeout: 300000 });
      return { exitCode: r.status, testsPassed: sumPassed(`${r.stdout}\n${r.stderr}`) };
    };
    const standalone = buildStandaloneFixture(mkTmp('b40r332-standalone-'));
    const workspace = buildWorkspaceFixture(mkTmp('b40r332-workspace-'));
    const mixed = buildMixedFixture(mkTmp('b40r332-mixed-'));
    const standaloneRes = runCargoTest('standalone', standalone, ['test', '--manifest-path', path.join(standalone, 'Cargo.toml')]);
    const workspaceRes = runCargoTest('workspace', workspace, ['test', '--workspace', '--manifest-path', path.join(workspace, 'Cargo.toml')]);
    const mixedRes = runCargoTest('mixed', mixed, ['test', '--manifest-path', path.join(mixed, 'native', 'Cargo.toml')]);

    // Real case selection: each case states its criterion and its result scope.
    const selectedCases = [
      {
        case: 'standalone crate cargo test', selectionCriterion: 'covers the single-crate project shape the workstream claims ownership of',
        resultScope: { backend: 'cargo (JS-independent)', manifest: 'Cargo.toml', env: 'host default' },
        status: standaloneRes.exitCode === 0 && standaloneRes.testsPassed >= 1 ? 'pass' : `fail (exit ${standaloneRes.exitCode}, passed ${standaloneRes.testsPassed})`,
        exitCode: standaloneRes.exitCode, testsPassed: standaloneRes.testsPassed,
      },
      {
        case: 'workspace cargo test --workspace', selectionCriterion: 'covers the multi-crate shape and the dependent cli-app crate',
        resultScope: { backend: 'cargo (JS-independent)', manifest: 'Cargo.toml', env: 'host default, all members' },
        status: workspaceRes.exitCode === 0 && workspaceRes.testsPassed >= 1 ? 'pass' : `fail (exit ${workspaceRes.exitCode}, passed ${workspaceRes.testsPassed})`,
        exitCode: workspaceRes.exitCode, testsPassed: workspaceRes.testsPassed,
      },
      {
        case: 'mixed-language repo nested crate cargo test', selectionCriterion: 'covers the JS + cargo hybrid shape through its --manifest-path',
        resultScope: { backend: 'cargo (JS-independent)', manifest: 'native/Cargo.toml', env: 'host default' },
        status: mixedRes.exitCode === 0 && mixedRes.testsPassed >= 1 ? 'pass' : `fail (exit ${mixedRes.exitCode}, passed ${mixedRes.testsPassed})`,
        exitCode: mixedRes.exitCode, testsPassed: mixedRes.testsPassed,
      },
      {
        case: 'native discover parity on the labeled fixture', selectionCriterion: 'the shipped native-parity harness is the boundary evidence producer for the host backend',
        resultScope: { backend: `ukit-native ${hostKey}`, fixture: 'tests/fixtures/native-parity', operation: parity.artifact.operation },
        status: parity.artifact.parity.identical === true && parity.artifact.native.status === 'measured' ? 'pass' : 'fail (parity not identical or native not measured)',
        parityIdentical: parity.artifact.parity.identical,
      },
    ];

    // The verdict is derived — and it has teeth: a case without a recorded result fails it.
    const everyCaseHasResult = selectedCases.every((c) => typeof c.status === 'string' && c.status.length > 0 && c.status !== 'unrecorded');
    const everyCasePasses = selectedCases.every((c) => c.status === 'pass');
    const verified = everyCaseHasResult && everyCasePasses;
    expect(verified).toBe(true);
    // Demonstrating the teeth: one missing result scope would flip the derived verdict.
    const toothy = (() => {
      const broken = selectedCases.map((c) => ({ ...c, status: c.case === 'workspace cargo test --workspace' ? 'unrecorded' : c.status }));
      return broken.every((c) => typeof c.status === 'string' && c.status !== 'unrecorded') === false
        && broken.every((c) => c.status === 'pass') === false;
    })();
    expect(toothy).toBe(true);

    expect(standaloneRes.exitCode).toBe(0);
    expect(workspaceRes.exitCode).toBe(0);
    expect(mixedRes.exitCode).toBe(0);

    const root = mkTmp('b40r332-rec-');
    const recPath = path.join(root, 'case-selection-verification.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Native boundary and parity',
      selectedCases, verified,
      verdictRule: 'verified === every case has a recorded result AND every recorded result is pass',
      parityArtifact: parity.artifactPath,
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.selectedCases).toHaveLength(4);
    expect(persisted.selectedCases.every((c) => c.selectionCriterion && c.resultScope && c.status)).toBe(true);
    expect(persisted.verified).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'verification-record', ref: recPath, summary: 'case selection inspected before "verified": 4 real cases with stated criteria, result scopes and real statuses; verdict derived, missing results flip it' });
    expect(ev.ok).toBe(true);
  }, 600000);

  // Row 337 — reevaluate the boundary/parity proof when material inputs change before final integration.
  it(title('337', 'driven by a real material input change on a workspace fixture: cargo test --workspace passes first, the core-lib parser source bytes are materially changed (its own unit test then fails), the proof is genuinely reevaluated — cargo test --workspace now fails for real — and the original bytes are restored with a passing rerun; the updated verification record carries all three real stages'), async () => {
    expectRowIdentity(expect, '337', title('337', ''));
    const workspace = buildWorkspaceFixture(mkTmp('b40r337-'));
    gitInit(workspace);
    const manifest = path.join(workspace, 'Cargo.toml');
    const parserFile = path.join(workspace, 'crates', 'core-lib', 'src', 'parser.rs');
    const original = fs.readFileSync(parserFile, 'utf8');
    const digest = (text) => {
      fs.writeFileSync(parserFile, text);
      return sha256File(parserFile);
    };

    // Stage 1 — the accepted proof, real.
    const initial = runCargo(['test', '--workspace', '--manifest-path', manifest], { cwd: workspace, timeout: 300000 });
    expect(initial.status).toBe(0);
    const shaBefore = sha256File(parserFile);

    // Material input change: the parser function now returns 2 while its unit test asserts 1.
    const changed = original.replace('pub fn parse() -> u32 { 1 }', 'pub fn parse() -> u32 { 2 }');
    expect(changed).not.toBe(original);
    const shaAfter = digest(changed);
    expect(shaAfter).not.toBe(shaBefore);

    // Stage 2 — genuine reevaluation against the changed inputs: the proof does NOT carry over.
    const reevaluated = runCargo(['test', '--workspace', '--manifest-path', manifest], { cwd: workspace, timeout: 300000 });
    expect(reevaluated.status).not.toBe(0);
    const failureExcerpt = `${reevaluated.stdout}\n${reevaluated.stderr}`.split('\n').find((l) => /assertion|panicked|test result: FAILED/.test(l)) ?? '';

    // Stage 3 — restore the original inputs; the proof is re-established by a fresh real run.
    fs.writeFileSync(parserFile, original);
    expect(sha256File(parserFile)).toBe(shaBefore);
    const restored = runCargo(['test', '--workspace', '--manifest-path', manifest], { cwd: workspace, timeout: 300000 });
    expect(restored.status).toBe(0);

    const recPath = path.join(workspace, 'reevaluation-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      workstream: 'V5-16 Native boundary and parity (pre-integration reevaluation)',
      initialProof: { command: ['cargo', 'test', '--workspace'], exitCode: initial.status, testsPassed: sumPassed(`${initial.stdout}\n${initial.stderr}`) },
      materialChange: { file: 'crates/core-lib/src/parser.rs', shaBefore, shaAfter, change: 'parse() -> u32 { 1 } => parse() -> u32 { 2 } while its unit test still asserts 1' },
      reevaluation: { command: ['cargo', 'test', '--workspace'], exitCode: reevaluated.status, failureExcerpt: failureExcerpt.slice(0, 300), conclusion: 'the previously accepted proof was invalidated by the material input change and was NOT reused' },
      afterRestore: { exitCode: restored.status, shaMatchesOriginal: sha256File(parserFile) === shaBefore, testsPassed: sumPassed(`${restored.stdout}\n${restored.stderr}`) },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.initialProof.exitCode).toBe(0);
    expect(persisted.materialChange.shaAfter).not.toBe(persisted.materialChange.shaBefore);
    expect(persisted.reevaluation.exitCode).not.toBe(0);
    expect(persisted.reevaluation.conclusion).toContain('NOT reused');
    expect(persisted.afterRestore.exitCode).toBe(0);
    expect(persisted.afterRestore.shaMatchesOriginal).toBe(true);

    seedMission(workspace);
    const dec = await recordDecision({
      projectRoot: workspace, missionId: MID, id: 'boundary-proof-reevaluated',
      decision: 'the workspace boundary proof was reevaluated after a material parser change: initial pass, changed-inputs fail (real), restored pass — the stale proof was not reused',
      scope: 'justified eligible boundary with behavior parity and real consumer support',
      reqId: 'V5-16 #337', taskId: 'T-337',
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(workspace).find((e) => e.kind === 'decision.record' && e.data.id === 'boundary-proof-reevaluated');
    expect(event.data.reqId).toBe('V5-16 #337');

    const ev = await addEvidenceOf({ projectRoot: workspace, missionId: MID, kind: 'verification-record', ref: recPath, summary: 'updated verification record after a material input change: pass -> real fail -> restored pass, three real cargo stages recorded' });
    expect(ev.ok).toBe(true);
  }, 600000);

  // Row 338 — native boundary and parity claim stays open until an authoritative observed result is attached.
  it(title('338', 'driven by the real native-parity harness: the parity claim is recorded OPEN in a task record (authoritativeResult null, never claiming observed), then the real harness artifact (parity identical, native measured) is attached as the authoritative observed result and the record transitions — the claim was never recorded as a pass before the observation'), async () => {
    expectRowIdentity(expect, '338', title('338', ''));
    const root = mkTmp('b40r338-');
    const claim = 'ukit-native discover returns classification identical to JS discoverProjectFiles on the labeled native-parity fixture';

    // The claim, recorded OPEN — no authoritative observed result attached yet.
    const recPath = path.join(root, 'parity-claim-task-record.json');
    const record = {
      claim, claimSurface: 'scripts/bench/native-parity.mjs (V5-18 harness, real run)',
      claimStatus: 'open', authoritativeResult: null, observedAt: null,
      note: 'the claimed effect stays open until the actual authoritative result can be observed',
      recordedAt: new Date().toISOString(),
    };
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const before = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(before.authoritativeResult).toBeNull();
    expect(before.claimStatus).toBe('open');
    expect(before.observedAt).toBeNull();
    expect(JSON.stringify(before)).not.toContain('"claimStatus": "observed"');

    // The authoritative observed result: a real parity harness run, read back from its artifact.
    const parity = runParityOnce();
    const artifact = parity.artifact;
    expect(artifact.native.status).toBe('measured');
    expect(artifact.parity.identical, `parity: ${JSON.stringify(artifact.parity)}`).toBe(true);
    const observed = {
      observedBy: 'scripts/bench/native-parity.mjs artifact (real run over tests/fixtures/native-parity)',
      artifactPath: parity.artifactPath,
      artifactExists: fs.existsSync(parity.artifactPath),
      nativeStatus: artifact.native.status,
      parityIdentical: artifact.parity.identical,
      jsExactCorrect: artifact.js.classification.exactCorrect,
      nativeExactCorrect: artifact.native.classification.exactCorrect,
      observedAt: new Date().toISOString(),
    };
    expect(observed.artifactExists).toBe(true);
    expect(observed.parityIdentical).toBe(true);
    expect(observed.jsExactCorrect).toBe(observed.nativeExactCorrect);

    // Attach and transition.
    record.authoritativeResult = observed;
    record.claimStatus = 'observed';
    record.observedAt = observed.observedAt;
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const after = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(after.claimStatus).toBe('observed');
    expect(after.authoritativeResult.parityIdentical).toBe(true);
    expect(after.observedAt).toBeTruthy();

    seedMission(root);
    const dec = await recordDecision({
      projectRoot: root, missionId: MID, id: 'parity-claim-open-until-observed',
      decision: `${claim} — held open until the real parity harness run attached the authoritative observed result`,
      scope: 'native boundary and parity effect claims', reqId: 'V5-16 #338', taskId: 'T-338',
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'parity-claim-open-until-observed');
    expect(event.data.reqId).toBe('V5-16 #338');

    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'task-record', ref: recPath, summary: 'parity claim recorded open (authoritativeResult null), closed by the real parity harness artifact; never a pass before observation' });
    expect(ev.ok).toBe(true);
  }, 600000);
});

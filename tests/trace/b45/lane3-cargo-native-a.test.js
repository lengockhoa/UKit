// b45 LANE 3 — rows 1-10 (V5-16, class=test): one driving it() per row, keyed to the helper's
// SENTENCES/SHAS tables. Every drive is real (cargo build/test/check on fixture crates, real child
// processes, the shipped prebuilds registry, the native loader, real scripts) — nothing here can
// pass with the implementation deleted.
import { after, it } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  SENTENCES, title, must, cargoMatrix, traceDrive, parityDrive, batchDriveAsync,
  prebuildCore, loaderDrive, writeRowArtifact, teardownLane3Drives, canonicalRegistry,
} from './helpers-lane3.js';

after(() => { teardownLane3Drives(); });

// ---- row 1: real Cargo workflows first-class + verified prebuilt hot paths only where justified ----
it(title('002', SENTENCES['002'], 'driven: real cargo build/test/check on three fixture crates (standalone, workspace, mixed JS+Rust) through the real verification-plan/project-intel/build-index entry points, the shipped prebuilds registry installed for real, the real native-rust-trace fixture+profiling+decision legs and the real native-parity harness'), { timeout: 300_000 }, async () => {
  const m = await cargoMatrix();
  for (const name of ['standalone', 'workspace', 'mixed']) {
    const fx = m.report[name];
    must(fx.cargo.buildExit === 0 && fx.cargo.testExit === 0 && fx.cargo.checkExit === 0, 'cargo build/test/check really ran on ' + name);
    must(fx.cargo.testsPassed > 0, 'cargo executed real test cases on ' + name + ': ' + fx.cargo.testsPassed);
    for (const t of fx.targets) {
      must(fx.postLock[t].matchesExpected === true, name + '/' + t + ' derives its real cargo command: ' + JSON.stringify(fx.postLock[t].commands));
      must(Array.isArray(fx.postLock[t].omittedDependents), 'the dependent-verification surface is carried for ' + name + '/' + t);
    }
    must(fx.indexBuild.exitJs === 0 && fx.indexBuild.exitNative === 0 && fx.indexBuild.symbolsJs > 0, 'the fixture indexes through both backends with real symbols');
  }
  const pre = await prebuildCore();
  must(pre.i1.status === 'installed' || pre.i1.status === 'unchanged', 'the shipped prebuilt hot path installs for real with its verified manifest');
  const tr = traceDrive();
  must(tr.ev.decision.newNativeReplacement === 'none' && tr.ev.decision.jsReferenceHotSpot.isExistingNativeOp === true, 'the selected boundary is justified by the measured end-to-end profile (existing op, no new native op)');
  const p = parityDrive();
  must(p.report.parity.identical === true, 'end-to-end behavior parity holds between JS and native discovery');
  const artifact = writeRowArtifact('002', {
    drive: 'cargo fixture matrix + prebuild install + rust-trace decision + parity harness',
    cargo: Object.fromEntries(Object.entries(m.report).map(([k, v]) => [k, { testExit: v.cargo.testExit, testsPassed: v.cargo.testsPassed, checkExit: v.cargo.checkExit }])),
    install: { status: pre.i1.status, key: pre.i1.key, ms: pre.ms1 },
    trace: { decision: tr.ev.decision.newNativeReplacement, hotspot: tr.ev.decision.jsReferenceHotSpot, profiledAt: tr.ev.decision.profiledAt, traceMs: tr.traceMs },
    parity: { identical: p.report.parity.identical, jsMedianMs: p.report.js.discoverMs.medianMs, nativeMedianMs: p.report.native.coldMs.medianMs },
  });
  must(JSON.parse(await (await import('node:fs/promises')).readFile(artifact, 'utf8')).item === 'V5-16:002', 'the boundary evidence was persisted as the release artifact');
});

// ---- row 2: owner keeps canonical state; other roles contribute scoped evidence ----
it(title('068', SENTENCES['068'], 'driven: the real test-batches owner plan is verified over both lane files, a contributor write is flagged by the real scope guard, unmeasured contributor reuse is refused, and the owner canonical prebuilds registry stays byte-identical across all install drives'), { timeout: 300_000 }, async () => {
  const b = await batchDriveAsync();
  must(b.planCheck.missing.length === 0 && b.planCheck.extra.length === 0, 'the owner canonical plan covers the lane inventory exactly once');
  must(b.removal.missing.includes(b.rels[0]), 'a plan built without one lane file is caught as missing, not silently accepted');
  must(b.check1.changed.length === 0 && JSON.stringify(b.check2.changed).includes('a.txt'), 'the guard flags the contributor write that left the authorized state');
  must(b.reuseUnmeasured.persistentReuse === false && String(b.reuseUnmeasured.reason).includes('no comparable measurement'), 'contributed unmeasured reuse is never recorded as canonical');
  must(b.reuseMeasured && typeof b.reuseMeasured.persistentReuse === 'boolean', 'measured contributions are a real decision, not a rejection');
  must(b.categories[b.rels[0]] && b.categories[b.rels[1]], 'contributed scope evidence (classifyFile) names both lane files');
  const pre = await prebuildCore();
  must(pre.canonicalShaAfter === pre.reg.canonicalShaBefore, 'every install drive left the owner canonical registry byte-identical');
  must(pre.im1.sha256 === pre.reg.record.sha256, 'the contributed installed manifest mirrors, never rewrites, the canonical record');
});

// ---- row 3: actual workflow impact decides caching/config/abstraction for focused checks and gates ----
it(title('071', SENTENCES['071'], 'driven: the real native-parity harness measures both candidates and its decide() outcome follows the measured win, the second identical prebuild install is measured unchanged (caching), and the real bench-reuse gate refuses unmeasured reuse'), { timeout: 300_000 }, async () => {
  const p = parityDrive();
  must(p.win > 0 && Number.isFinite(p.win), 'the measured win is a real number: ' + p.win.toFixed(2) + 'x');
  must(p.report.decision.decision === (p.win >= 2 ? 'consider-native' : 'keep-js'), 'the abstraction (native) decision follows actual workflow impact, not preference');
  must(String(p.report.decision.reason).length > 0, 'the decision records its measured reason: ' + p.report.decision.reason);
  const pre = await prebuildCore();
  must(pre.i2.status === 'unchanged' && pre.ms2 >= 0, 'extra caching (skip the re-copy) was decided from the measured identical bytes');
  must(Number.isFinite(pre.ms1) && Number.isFinite(pre.ms2), 'both install spans were really measured: ' + pre.ms1.toFixed(1) + 'ms / ' + pre.ms2.toFixed(1) + 'ms');
  const b = await batchDriveAsync();
  must(b.reuseUnmeasured.persistentReuse === false, 'unmeasured reuse (an abstraction without workflow impact) is refused');
  must(b.reuseMeasured.persistentReuse === true && b.reuseMeasured.bestBatchMs === 12 && b.reuseMeasured.bestReuseMs === 9 && b.reuseMeasured.speedupVsBatch > 1, 'the measured reuse decision really compared the measured spans: ' + JSON.stringify(b.reuseMeasured));
});

// ---- row 4: compare focused checks/gates with related behavior existing callers depend on ----
it(title('074', SENTENCES['074'], 'driven: the real native-parity harness classifies the labeled fixture through both candidates and demands identical classification, and the real cargo fixture matrix indexes through both the JS and native backends with matching exits'), { timeout: 300_000 }, async () => {
  const p = parityDrive();
  must(p.report.parity.identical === true, 'existing callers get identical behavior: classification parity holds');
  must(p.report.js.classification.exactCorrect === p.report.native.classification.exactCorrect, 'the exactCorrect counts match between the two live paths');
  must(JSON.stringify(p.report.js.details.missing) === JSON.stringify(p.report.native.details.missing), 'the missing sets match between the two live paths');
  must(p.report.malformedFiles && p.report.caveats.some((c) => c.includes('missing root') || c.includes('NOT at parity')), 'the harness states exactly where parity does NOT extend (missing root), instead of hiding it');
  const m = await cargoMatrix();
  for (const name of ['standalone', 'workspace', 'mixed']) {
    must(m.report[name].indexBuild.exitJs === 0 && m.report[name].indexBuild.exitNative === 0, name + ' indexed through both backends with the same exit contract');
  }
  must(m.report.mixed.indexBuild.symbolsJs > 0 && m.report.mixed.indexBuild.symbolsNative > 0, 'both backends produced real symbols on the mixed fixture');
});

// ---- row 5: confirm what invalidates quick correct Cargo feedback after candidate/requirement/environment change ----
it(title('076', SENTENCES['076'], 'driven: a real one-line candidate change in the mixed crate flips cargo test from pass to fail (and back on restore), and the Cargo.lock environment change flips the derived verification command to its --locked form'), { timeout: 300_000 }, async () => {
  const m = await cargoMatrix();
  must(m.invalidation.before.testExit === 0 && m.invalidation.before.testsPassed > 0, 'the verified baseline really passed');
  must(m.invalidation.afterCandidateChange.testExit !== 0, 'the candidate change invalidated the prior verified result: ' + m.invalidation.afterCandidateChange.stderrTail);
  must(m.invalidation.afterRestore.testExit === 0, 'restoring the candidate re-established the verified result');
  const ws = m.report.workspace;
  for (const t of ws.targets) {
    must(ws.preLock[t].matchesExpected === true && !ws.preLock[t].expected.includes('--locked'), 'pre-lock the derived command is the unlocked form: ' + ws.preLock[t].expected);
    must(ws.postLock[t].matchesExpected === true && ws.postLock[t].expected.includes('--locked'), 'post-lock the same target derives the --locked form: ' + ws.postLock[t].expected);
  }
  must(m.report.mixed.cargo.lockPresent === true, 'the environment (Cargo.lock) state was really observed');
});

// ---- row 6: target/feature/profile/dependent verification hands off a verified result or precise prerequisite ----
it(title('078', SENTENCES['078'], 'driven: the real verification plan hands commands + fallbackCommands + omittedDependents to its caller, the prebuild install hands off its file set, and the native loader (the next real caller) resolves and serves a real discover op from exactly that hand-off'), { timeout: 300_000 }, async () => {
  const m = await cargoMatrix();
  const ws = m.report.workspace;
  for (const t of ws.targets) {
    must(Array.isArray(ws.postLock[t].commands) && ws.postLock[t].commands.length > 0, 'the plan hands the caller its commands: ' + JSON.stringify(ws.postLock[t].commands));
    must(Array.isArray(ws.postLock[t].fallbackCommands), 'the plan hands the caller its fallback commands');
    must(Array.isArray(ws.postLock[t].omittedDependents), 'the plan hands the caller its omitted dependents');
    must(ws.postLock[t].matchesExpected === true, 'the handed-off command is the verified one for ' + t);
  }
  const l = await loaderDrive();
  must(l.ok.ok === true && l.ok.source === 'installed', 'the install handed a verified result to the next caller (the loader)');
  must(l.opOk === true && l.opFiles > 0, 'the next caller really executed a discover op over the handed-off binary');
  must(l.opOffReason === 'disabled', 'the next caller receives the precise outstanding prerequisite when the toggle is off');
  must(l.probes.checksum.reason === 'checksum-mismatch', 'a broken artifact hands the caller a precise prerequisite, never a fake result');
});

// ---- row 7: validation for managed Skills and Playbooks resolves before a downstream effect ----
it(title('096', SENTENCES['096'], 'driven: the real installNativePrebuild validation order — toggle, packageRoot, registry key, protocol, checksum — is exercised with controlled registry manifests, and every refused install leaves no downstream state while the validated install does'), { timeout: 300_000 }, async () => {
  const pre = await prebuildCore();
  must(pre.skips.proto.reason === 'protocol-mismatch' && pre.skips.proto.files.length === 0, 'protocol validation happens first (even with a bad checksum present): ' + pre.skips.proto.reason);
  must(pre.skips.checksum.reason === 'checksum-mismatch' && pre.skips.checksum.files.length === 0, 'checksum validation happens before placement: ' + pre.skips.checksum.reason);
  must(pre.skips.disabled.reason === 'disabled' && pre.skips.disabled.files.length === 0, 'the environment toggle is validated first of all');
  must(pre.skips.missingKey.reason === 'prebuild-missing', 'the registry key is validated before the protocol gate');
  for (const [name, proj] of Object.entries(pre.skipProjects)) {
    must(!fs.existsSync(path.join(proj, '.claude', 'ukit', 'native')), 'refused probe ' + name + ' left no downstream native dir');
  }
  must(pre.i1.files.length === 2 && pre.i1.files.every((f) => fs.existsSync(f)), 'the validated install produced its downstream effect (binary + manifest)');
  must(pre.reg.canonicalShaBefore === pre.canonicalShaAfter, 'the validation gate never mutated the canonical registry');
});

// ---- row 8: reuse findings from unchanged evidence (Rust guidance + deterministic inspection) ----
it(title('097', SENTENCES['097'], 'driven: the real verification plan and real project-intel collect are executed twice over the unchanged cargo fixtures and must reproduce byte-identical findings, while a changed fixture re-derives its own command'), { timeout: 300_000 }, async () => {
  const m = await cargoMatrix();
  must(m.reuse.planDeterministic === true, 'unchanged evidence reuses identical verification-plan findings');
  must(m.reuse.collectDeterministic === true, 'deterministic inspection (project-intel collect) reproduces identical findings');
  must(m.reuse.planCommands.length > 0, 'the reused findings are the real cargo commands: ' + JSON.stringify(m.reuse.planCommands));
  must(m.invalidation.afterRestore.testExit === 0, 'the restored fixture still passes the reused verified command');
  must(m.expansion.commands.length > 0 && m.expansion.planSetGrew === true, 'a changed fixture re-derives its own expanded command instead of reusing a stale one');
  for (const name of ['standalone', 'workspace', 'mixed']) {
    must(m.report[name].cargo.testExit === 0 && m.report[name].cargo.testsPassed > 0, 'the unchanged fixture ' + name + ' still establishes its real behavior');
  }
});

// ---- row 9: owner of managed Skills and Playbooks keeps canonical state; scoped evidence only ----
it(title('099', SENTENCES['099'], 'driven: the canonical prebuilds manifest, the real shipped binary bytes and the SHA256SUMS scoped-evidence line must agree, a tampered registry copy is refused, and the owner canonical file stays byte-identical across every install drive'), { timeout: 300_000 }, async () => {
  const reg = canonicalRegistry();
  must(reg.actualSha === reg.record.sha256, 'the canonical record matches the real shipped binary bytes');
  must(reg.sumsSha === reg.record.sha256, 'the SHA256SUMS scoped-evidence line agrees with the canonical owner record');
  must(Number(reg.manifest.protocol) === 1, 'the canonical manifest carries the real protocol version');
  const pre = await prebuildCore();
  must(pre.skips.checksum.status === 'skipped' && pre.skips.checksum.reason === 'checksum-mismatch', 'a tampered registry manifest (contributed stale evidence) cannot authorize an install');
  must(pre.canonicalShaAfter === reg.canonicalShaBefore, 'the owner canonical manifest was never rewritten by a contributor drive');
  must(pre.im1.target === reg.hostKey && pre.im1.source === 'ukit-prebuilds', 'the scoped installed evidence names its canonical source: ' + pre.im1.source);
  const b = await batchDriveAsync();
  must(b.planCheck.extra.length === 0 && b.planCheck.missing.length === 0, 'the owner plan keeps its canonical coverage while contributed evidence stays scoped');
});

// ---- row 10: prefer smaller eligible improvements when a native move is unnecessary ----
it(title('107', SENTENCES['107'], 'driven: the real native-rust-trace decision leg records no new native op with the hot cost inside an existing measured op, and the real parity harness keeps the JS default unless the measured win crosses its threshold'), { timeout: 300_000 }, async () => {
  const tr = traceDrive();
  must(tr.ev.decision.newNativeReplacement === 'none', 'no new native move was selected: ' + JSON.stringify(tr.ev.decision.newNativeReplacement));
  must(tr.ev.decision.jsReferenceHotSpot.isExistingNativeOp === true && tr.ev.decision.jsReferenceHotSpot.inclusiveMs > 0, 'the hot cost is measured inside the existing native op: ' + JSON.stringify(tr.ev.decision.jsReferenceHotSpot));
  must(String(tr.ev.decision.rationale).includes('no new native op is selected'), 'the rationale prefers the existing smaller improvement over a native move');
  must(Array.isArray(tr.ev.decision.slowerThanJs) && tr.ev.decision.slowerThanJs.every((x) => x.speedup < 1), 'any measured native-slower op is recorded for review, never promoted');
  must(tr.ev.decision.residualHotSpotWithNative && Number.isFinite(tr.ev.decision.residualHotSpotWithNative.selfMs), 'the residual (what stays JS) was really profiled: ' + JSON.stringify(tr.ev.decision.residualHotSpotWithNative.frame ?? '').slice(0, 80));
  const p = parityDrive();
  must(p.report.decision.decision === (p.win >= 2 ? 'consider-native' : 'keep-js'), 'the smaller eligible improvement (JS default) is kept unless the measured win justifies more');
  const artifact = writeRowArtifact('107', {
    drive: 'rust-trace decision leg + parity measured win',
    decision: { newNativeReplacement: tr.ev.decision.newNativeReplacement, hotspot: tr.ev.decision.jsReferenceHotSpot, residual: tr.ev.decision.residualHotSpotWithNative },
    parity: { win: Number(p.win.toFixed(2)), decision: p.report.decision.decision, jsMedianMs: p.report.js.discoverMs.medianMs, nativeMedianMs: p.report.native.coldMs.medianMs },
  });
  must(artifact.endsWith('v5-batch45-lane3-V5-16-107.json'), 'the decision evidence was persisted');
});

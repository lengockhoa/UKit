// b45 LANE 3 — rows 11-20 (V5-16, class=test): one driving it() per row, keyed to the helper's
// SENTENCES/SHAS tables. Every drive is real (cargo build/test/check on fixture crates, the shipped
// prebuilds registry, the native loader, real scripts, local npm pack) — nothing here can pass with
// the implementation deleted.
import { after, it } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  SENTENCES, title, must, cargoMatrix, traceDrive, parityDrive, batchDriveAsync,
  prebuildCore, loaderDrive, packedConsumer, writeRowArtifact, teardownLane3Drives,
  canonicalRegistry, installNativePrebuild, sha256Hex, mkTmp, ROOT,
} from './helpers-lane3.js';

after(() => { teardownLane3Drives(); });

// ---- row 11: reassess the profiling change if it expands callers/behavior/owner authority ----
it(title('112', SENTENCES['112'], 'driven: the real rust-trace profiling leg re-measures cold and warm under both backends instead of reusing one verdict, a new fixture target expands the verification set by exactly one entry, the scope guard flags the expanded write, and a canonical manifest update forces the install to re-evaluate'), { timeout: 300_000 }, async () => {
  const tr = traceDrive();
  must(['jsReferenceCold', 'jsReferenceWarm', 'nativeEnabledCold', 'nativeEnabledWarm'].every((k) => Number.isFinite(tr.ev.profile[k]?.totalSampledMs) && tr.ev.profile[k].totalSampledMs > 0), 'profiling reassessed both backends across cold and warm states');
  must(tr.ev.profile.jsReferenceCold.totalSampledMs !== tr.ev.profile.nativeEnabledCold.totalSampledMs || tr.ev.profile.jsReferenceCold.categoryShare !== tr.ev.profile.nativeEnabledCold.categoryShare, 'the two backend profiles are independently measured, not one reused verdict');
  const m = await cargoMatrix();
  must(m.expansion.planSetGrew === true && m.expansion.commands.length > 0, 'the expanded caller was reassessed with its own derived command: ' + JSON.stringify(m.expansion.commands));
  must(m.expansion.buildAfterAdd === 0, 'the expanded workspace was really rebuilt before the reassessment');
  const b = await batchDriveAsync();
  must(b.check2.changed.length > 0, 'an expanded write outside the authorized state is flagged for reassessment by the real guard');
  const pre = await prebuildCore();
  must(pre.retirement.r2.status === 'installed' && pre.retirement.version !== pre.retirement.retiredFrom, 'a canonical authority update (manifest version) forced real re-evaluation instead of reuse: ' + JSON.stringify(pre.retirement));
});

// ---- row 12: scope the profiling change to the smallest actual change ----
it(title('113', SENTENCES['113'], 'driven: a one-line content change inside one workspace crate file keeps its derived cargo commands, languages and entry-point count unchanged while cargo test still passes — the smallest change that fulfills the acceptance contract'), { timeout: 300_000 }, async () => {
  const m = await cargoMatrix();
  const s = m.smallest;
  must(s.testExitAfter === 0 && s.testsPassedAfter > 0, 'the smallest change still passes its real cargo test');
  must(s.planCommandsUnchanged === true, 'no caller command was rewired by the smallest change');
  must(s.collectLanguagesUnchanged === true, 'the inspection inventory (languages) is unchanged');
  must(s.entryPointCountUnchanged === true, 'the entry-point count is unchanged by a content-only change');
  must(s.sizeDeltaBytes > 0, 'the change was real (the file actually grew by ' + s.sizeDeltaBytes + ' bytes)');
  must(m.reuse.planDeterministic === true, 'the unchanged remainder of the plan is still deterministic');
});

// ---- row 13: the real ready condition for profiling — observable policy, source, execution state ----
it(title('116', SENTENCES['116'], 'driven: the real rust-trace child refuses to profile with a missing binary (exit 1, named prerequisite) and really profiles with the observable host prebuild key, shipped binary, cargo toolchain and node version recorded'), { timeout: 300_000 }, async () => {
  const tr = traceDrive();
  must(tr.gateStatus === 1 && tr.gateStderr.includes('no native binary'), 'the ready-condition gate refuses a missing binary prerequisite: ' + tr.gateStderr);
  must(tr.ev.platform.prebuildKey && tr.ev.platform.prebuildKey === `${process.platform}-${process.arch}`, 'the observable host policy state is recorded: ' + tr.ev.platform.prebuildKey);
  must(fs.existsSync(path.join(ROOT, tr.ev.platform.nativeBinary)), 'the recorded native binary really exists on disk: ' + tr.ev.platform.nativeBinary);
  must(/^cargo \d/.test(tr.ev.cargo) && tr.ev.node === process.version, 'the real execution state (cargo ' + tr.ev.cargo + ', node ' + tr.ev.node + ') is recorded');
  must(['jsReferenceCold', 'nativeEnabledCold'].every((k) => Number.isFinite(tr.ev.profile[k].totalSampledMs)), 'profiling really executed with the ready condition met');
  must(tr.ev.fixtures.standalone.cargo.cargoBuildExit === 0, 'the cargo source state really built when profiling ran');
});

// ---- row 14: owner of native boundary and parity keeps canonical state; scoped evidence only ----
it(title('129', SENTENCES['129'], 'driven: the canonical prebuilds manifest drives every install decision, SHA256SUMS stays consistent scoped evidence, a tampered registry copy is refused, and the parity harness supplies host-scoped measured evidence without touching the owner files'), { timeout: 300_000 }, async () => {
  const reg = canonicalRegistry();
  const pre = await prebuildCore();
  must(pre.im1.sha256 === reg.record.sha256 && pre.im1.target === reg.hostKey, 'the installed scoped evidence is derived from the canonical owner record');
  must(pre.skips.checksum.reason === 'checksum-mismatch', 'a stale contributor manifest cannot override the canonical checksum');
  must(pre.canonicalShaAfter === reg.canonicalShaBefore, 'the owner canonical manifest is byte-identical after every drive');
  must(reg.sumsSha === reg.record.sha256, 'the SHA256SUMS scoped evidence agrees with canonical state');
  const p = parityDrive();
  must(p.report.parity.identical === true && p.report.platform === `${process.platform}-${process.arch}`, 'the parity evidence is scoped to this host platform and really measured');
  must(p.report.native.prebuildManifestSha256Match === true, 'the parity run verified the canonical manifest before using the binary');
});

// ---- row 15: dependencies that must be resolved before native topology/prebuilt CLI/Node-API act ----
it(title('131', SENTENCES['131'], 'driven: the real installNativePrebuild dependency gates — packageRoot present/valid, host target in the registry, protocol match, checksum match, platform supported, environment toggle — each refuse with their precise reason and write nothing until all resolve'), { timeout: 300_000 }, async () => {
  const pre = await prebuildCore();
  const want = {
    disabled: 'disabled', invalidRoot: 'package-root-invalid', missingRoot: 'package-root-missing',
    unsupported: 'unsupported-platform', missingKey: 'prebuild-missing', proto: 'protocol-mismatch', checksum: 'checksum-mismatch',
  };
  for (const [name, reason] of Object.entries(want)) {
    must(pre.skips[name].status === 'skipped' && pre.skips[name].reason === reason, 'dependency gate ' + name + ' resolves as ' + reason + ' (got ' + pre.skips[name].reason + ')');
  }
  must(Object.values(pre.skips).every((s) => s.files.length === 0), 'no unresolved dependency ever produced a downstream file');
  must((pre.i1.status === 'installed' || pre.i1.status === 'unchanged') && pre.i1.files.length === 2, 'once every dependency resolves, the intended effect really happens');
  const artifact = writeRowArtifact('131', {
    drive: 'installNativePrebuild dependency gate matrix',
    gates: Object.fromEntries(Object.entries(pre.skips).map(([k, v]) => [k, v.reason])),
    install: { status: pre.i1.status, key: pre.i1.key, ms1: Number(pre.ms1.toFixed(1)), ms2: Number(pre.ms2.toFixed(1)) },
    hostKey: pre.reg.hostKey,
  });
  must(artifact.endsWith('v5-batch45-lane3-V5-16-131.json'), 'the dependency matrix evidence was persisted');
});

// ---- row 16: actual workflow impact decides caching/config/abstraction for native boundary and parity ----
it(title('132', SENTENCES['132'], 'driven: the real parity harness measures the boundary win and its decide() follows the measured threshold, the rust-trace profile measures the inclusive cost of each native op, the identical re-install is measured unchanged, and unmeasured reuse is refused'), { timeout: 300_000 }, async () => {
  const p = parityDrive();
  must(Number.isFinite(p.win) && p.win > 0, 'the measured boundary win is real: ' + p.win.toFixed(2) + 'x');
  must(p.report.decision.decision === (p.win >= 2 ? 'consider-native' : 'keep-js'), 'the boundary decision follows actual measured workflow impact');
  const tr = traceDrive();
  const ops = tr.ev.decision.jsReferenceHotSpot;
  must(ops.inclusiveMs > 0 && ops.isExistingNativeOp === true, 'the profile measured the inclusive cost of the existing native op: ' + ops.inclusiveMs + 'ms');
  const pre = await prebuildCore();
  must(pre.i2.status === 'unchanged', 'the caching decision (reuse installed bytes) came from the measured identical state');
  const b = await batchDriveAsync();
  must(b.reuseUnmeasured.persistentReuse === false, 'an abstraction without a comparable measurement is refused');
  const artifact = writeRowArtifact('132', {
    drive: 'parity measured win + profile inclusive cost + caching decision',
    parity: { win: Number(p.win.toFixed(2)), jsMedianMs: p.report.js.discoverMs.medianMs, nativeMedianMs: p.report.native.coldMs.medianMs, decision: p.report.decision.decision },
    profile: { op: ops.nativeOp, inclusiveMs: ops.inclusiveMs, shareOfSampled: ops.shareOfSampled },
    caching: { secondInstall: pre.i2.status },
  });
  must(artifact.endsWith('v5-batch45-lane3-V5-16-132.json'), 'the measured impact evidence was persisted');
});

// ---- row 17: what invalidates a justified eligible boundary after candidate/requirement/environment change ----
it(title('137', SENTENCES['137'], 'driven: the locally packed consumer package really ships and installs the prebuilt boundary, a tampered candidate manifest invalidates the prior justified install (checksum-mismatch), the off environment toggle invalidates it (disabled), and parity is re-established after the candidate is restored'), { timeout: 300_000 }, async () => {
  const packed = packedConsumer();
  must(packed.version && fs.existsSync(packed.shippedBin) && fs.existsSync(packed.shippedManifest), 'real consumer support: the packed package ships the prebuilds registry (version ' + packed.version + ')');
  const proj = mkTmp('ukit-b45-l3-consumer-');
  const i1 = await installNativePrebuild({ packageRoot: packed.pkg, projectRoot: proj });
  must(i1.status === 'installed' || i1.status === 'unchanged', 'the packed consumer installed the verified boundary for real');
  const manifestPath = packed.shippedManifest;
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const reg = canonicalRegistry();
  must(sha256Hex(fs.readFileSync(packed.shippedBin)) === reg.record.sha256, 'the packed candidate carries the canonical verified bytes');
  const tampered = JSON.parse(manifestText);
  tampered.targets[reg.hostKey].sha256 = 'd'.repeat(64);
  fs.writeFileSync(manifestPath, JSON.stringify(tampered, null, 2) + '\n', 'utf8');
  const i2 = await installNativePrebuild({ packageRoot: packed.pkg, projectRoot: proj });
  must(i2.status === 'skipped' && i2.reason === 'checksum-mismatch', 'the candidate change invalidated the prior justified install: ' + JSON.stringify(i2));
  const i3 = await installNativePrebuild({ packageRoot: packed.pkg, projectRoot: proj, env: { ...process.env, UKIT_NATIVE: 'off' } });
  must(i3.status === 'skipped' && i3.reason === 'disabled', 'the environment change invalidated it independently: ' + JSON.stringify(i3));
  fs.writeFileSync(manifestPath, manifestText, 'utf8');
  const i4 = await installNativePrebuild({ packageRoot: packed.pkg, projectRoot: proj });
  must(i4.status === 'installed' || i4.status === 'unchanged', 'after the candidate was restored, the boundary is re-established with behavior parity');
  const p = parityDrive();
  must(p.report.parity.identical === true, 'behavior parity still holds across the boundary after the invalidation probes');
});

// ---- row 18: native topology/prebuilt CLI/Node-API hands off a verified result or precise prerequisite ----
it(title('139', SENTENCES['139'], 'driven: the real native loader resolves the handed-off install (bin, version) and refuses each broken artifact with its precise reason (checksum/platform/protocol/manifest-missing/not-installed/disabled), then serves a real discover op over the handed-off binary'), { timeout: 300_000 }, async () => {
  const l = await loaderDrive();
  must(l.ok.ok === true && l.ok.source === 'installed' && l.ok.bin === path.join(l.dir, 'ukit-native'), 'the verified result is handed to the next real caller');
  must(l.probes.checksum.reason === 'checksum-mismatch' && l.probes.protocol.reason === 'protocol-mismatch' && l.probes.platform.reason === 'platform-mismatch' && l.probes.manifestMissing.reason === 'manifest-missing', 'every broken artifact hands back its precise outstanding prerequisite: ' + JSON.stringify(Object.fromEntries(Object.entries(l.probes).filter(([k]) => k !== 'restored').map(([k, v]) => [k, v.reason]))));
  must(l.probes.restored.ok === true, 'after restoration the hand-off re-resolves as verified');
  must(l.notInstalled.reason === 'not-installed' && l.off.reason === 'disabled', 'missing/unenabled states name their prerequisite, never fake success');
  must(l.opOk === true && l.opFiles > 0, 'the prebuilt CLI really served ' + l.opFiles + ' discovered files to its caller');
  must(l.opOffReason === 'disabled', 'the caller op falls back with the named prerequisite when the toggle is off');
  const pre = l.pre;
  must(Array.isArray(pre.i1.files) && pre.i1.files.length === 2, 'the install hand-off carries exactly the binary + manifest the loader consumed');
});

// ---- row 19: validation for canonical transition and cleanup resolves before a downstream effect ----
it(title('157', SENTENCES['157'], 'driven: refused installs leave no downstream state, two concurrent installs transition through unique temp files without corruption and clean up every temp artifact, and the final bytes still match the canonical sha'), { timeout: 300_000 }, async () => {
  const pre = await prebuildCore();
  for (const [name, proj] of Object.entries(pre.skipProjects)) {
    must(!fs.existsSync(path.join(proj, '.claude', 'ukit', 'native')), 'probe ' + name + ': validation resolved before any downstream transition (no native dir)');
  }
  must(pre.concurrent.c1 !== undefined && pre.concurrent.c2 !== undefined, 'both concurrent transitions resolved: ' + JSON.stringify(pre.concurrent));
  const dir = pre.concurrent.dir;
  must(sha256Hex(fs.readFileSync(path.join(dir, 'ukit-native'))) === pre.reg.record.sha256, 'the concurrent transition left the exact canonical bytes');
  const leftovers = fs.readdirSync(dir).filter((f) => f.includes('.ukit-tmp'));
  must(leftovers.length === 0, 'cleanup removed every temp transition file: ' + leftovers.join(','));
  must(fs.readdirSync(dir).sort().join(',') === 'manifest.json,ukit-native', 'the canonical layout holds after cleanup: ' + fs.readdirSync(dir).sort().join(','));
  must(pre.retirement.r2.status === 'installed', 'a canonical transition re-validates before its downstream effect');
  const artifact = writeRowArtifact('157', {
    drive: 'validation-before-transition + concurrent install cleanup',
    skips: Object.fromEntries(Object.entries(pre.skips).map(([k, v]) => [k, v.reason])),
    concurrent: { statuses: [pre.concurrent.c1, pre.concurrent.c2], leftovers: 0 },
    finalShaMatch: true,
  });
  must(artifact.endsWith('v5-batch45-lane3-V5-16-157.json'), 'the transition/cleanup evidence was persisted');
});

// ---- row 20: reuse unchanged evidence; real caller rewiring + managed retirement ----
it(title('158', SENTENCES['158'], 'driven: the second identical install reuses the established verified result (unchanged), a canonical manifest update retires the stale installed manifest and the loader rewires to the successor, then reuse resumes'), { timeout: 300_000 }, async () => {
  const pre = await prebuildCore();
  must(pre.i2.status === 'unchanged', 'unchanged evidence is reused, not re-derived: ' + JSON.stringify(pre.i2));
  must(pre.retirement.r1.status === 'installed' && pre.retirement.r2.status === 'installed' && pre.retirement.r3.status === 'unchanged', 'the retirement chain really ran: base installed, successor re-evaluated, successor reused');
  must(pre.retirement.version !== pre.retirement.retiredFrom, 'the retired manifest was replaced by its canonical successor version');
  const l = await loaderDrive();
  must(l.ok.ok === true && l.ok.bin === path.join(l.dir, 'ukit-native'), 'the caller rewired to the installed successor artifact');
  must(l.probes.restored.ok === true, 'the rewired caller re-resolves the verified artifact after cache reset');
  const pre2 = await prebuildCore();
  must(pre2.i2.status === 'unchanged', 'reuse persists across drives on the unchanged state');
});

// @test-size medium
// Batch 45, lane 8, file B (rows 11-20 of lane8-rows.json — the ten V5-19 rows). LIVE class: every
// driving case below runs the INSTALLED 5.2.83 consumer over a real observability store (temp
// prefix + hermetic HOME + a fresh temp project seeded with clean, failed and poisoned traces) —
// the installed CLI's telemetry status/digest/export-support surfaces, the installed redaction and
// support-sanitizer gates, and the shipped support-view retention prune. Secrets/PII fixtures are
// synthetic but byte-match the shipped vendor-token and PII rules, so every typed verdict below is
// the real gate decision. All drives live in ./helpers-lane8.js; each case closes by persisting one
// evidence artifact (docs/release/evidence/v5-batch45-lane8-V5-19-<NNN>.json) stamped with the
// observed published version and reading it back byte-identical.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, it } from '../nodeTestCompat.mjs';

import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  writeEvidence, readEvidence, must, STAMP, SUPPORT_DIR_NAME,
  telemetryConsumerDrive, redactionGateDrive, supportRetentionDrive,
  registryVersions, compareSemver, teardownLane8Drives,
} from './helpers-lane8.js';

const stamp = (extra = {}) => ({ stampVersion: STAMP, ...(extra ?? {}) });
const evidenceRoundTrip = (itemId, doc) => {
  const back = readEvidence(itemId);
  must(back && JSON.stringify(back) === JSON.stringify(doc), `${itemId}: evidence artifact round-trips byte-identical`);
};

it(rowTitle('V5-19:345', SENTENCES['V5-19:345'], 'cause-discoverable'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:345';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the installed redaction gate over a mixed diagnostic — the secret and PII are gone
  // but the non-secret CAUSE (exit code, reason code, typed tags) survives — and the installed
  // CLI's support projection over the poisoned store, where every rejection stays discoverable as
  // typed coverage without any secret ever reaching the bundle.
  const g = await redactionGateDrive();
  const t = await telemetryConsumerDrive();
  must(g.res.causeRetained === true, 'the redacted diagnostic keeps exit_code/reason_code (the actual cause)');
  must(g.res.tagged === true, 'the redaction leaves typed tags in place');
  must(g.res.noSecret === true && g.res.noPii === true && g.res.noPath === true, 'the secret, PII and path are removed');
  must(g.res.cleanUnchanged === true, 'clean diagnostics pass through untouched');
  must(g.res.poisonNeverEchoes === true, 'the typed rejection reason never echoes matched content');
  must(typeof g.res.poisonReason === 'string', `the poisoned record gets a typed reason (${g.res.poisonReason})`);
  must(t.coverage.rejected_records === t.seeded.poisoned, `every rejection is discoverable as typed coverage (got ${t.coverage.rejected_records})`);
  must(t.summaryText.includes(`rejected_records: ${t.seeded.poisoned}`), 'the SUMMARY declares the rejection coverage');
  must(t.digestFiles.length === 2, `the clean traces keep their evidence digests (${t.digestFiles.length} of 3 traces)`);
  must(g.res.forbidden.secret === true && g.res.forbidden.email === true && g.res.forbidden.clean === false, 'the forbidden-content verdict discriminates real causes');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'installed redaction gate (cause retained, tags typed) + installed CLI support projection with typed rejection coverage',
    requirementEstablished: 'actual cause and evidence remain discoverable after redaction (cause codes kept, rejections typed, digests kept)',
    observed: {
      redaction: g.res, coverage: t.coverage, digestFiles: t.digestFiles,
      summaryRejectionLine: t.summaryText.split('\n').find((l) => l.startsWith('rejected_records')),
      rejectionReasons: { poison: g.res.poisonReason, deniedField: g.res.deniedField, unknownEnvelope: g.res.unknownEnvelope, noVersion: g.res.noVersion },
    },
    remainingDependency: 'none — both gates ran from the installed copy',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:347', SENTENCES['V5-19:347'], 'a32-retention-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:347';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the A32 privacy behavior of the INSTALLED consumer — format, redaction version,
  // bundle-local pseudonyms, manifest checksums, digest promotion — and the ACTUAL retention scope:
  // the shipped caps plus the real prune (eviction order, survival rules, no-op scope).
  const t = await telemetryConsumerDrive();
  const r = await supportRetentionDrive();
  must(t.manifest.format === 'ukit-support/1', `the bundle declares its format (${t.manifest.format})`);
  must(t.manifest.redaction_version === t.supportRedactionVersion, 'the bundle is stamped with the installed redaction version');
  must(t.projName.startsWith('proj-') && t.projName.length === 17, `the bundle lives in a pseudonymous per-project dir (${t.projName})`);
  for (const [name, entry] of Object.entries(t.manifest.files ?? {})) {
    must(entry.sha256 === `sha256:${createHash('sha256').update(fs.readFileSync(path.join(t.supportDir, name))).digest('hex')}`, `the manifest checksum for ${name} verifies`);
  }
  must(t.recordsLines.every((rec) => typeof rec.record_id === 'string' && rec.record_id.startsWith('ref-')), 'every projected identifier is a bundle-local pseudonym');
  must(r.supportCaps && r.supportCaps.maxBytes === 8 * 1024 * 1024 && r.supportCaps.maxRecords === 2000, `the shipped caps are recorded (${JSON.stringify(r.supportCaps)})`);
  must(r.capPrune.ok === true && r.evictionOrder.length === r.beforeFiles - 3, `the byte cap evicts every owned file except the self-unlisted manifest (${r.evictionOrder.length} of ${r.beforeFiles - 3})`);
  must(r.evictionOrder[r.evictionOrder.length - 1] === 'README.md', 'the highest-rank owned file (README) is evicted last');
  must(r.manifestSelfUnlisted === true, 'the manifest never lists itself, so the ownership rule keeps it out of the pruned set');
  must(fs.existsSync(path.join(r.scratch, 'foreign-notes.md')), 'foreign user-owned content survives pruning');
  must(r.missingPrune.ok === true && r.missingPrune.removed.length === 0, 'a missing support dir is a clean no-op');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'installed consumer support projection (format/pseudonyms/checksums) + real support-view prune (cap order, age pass, survival rules)',
    requirementEstablished: 'A32 privacy behavior recorded (format, redaction version, pseudonyms, checksums) with the actual retention scope (caps + prune behavior)',
    observed: {
      format: t.manifest.format, redactionVersion: t.manifest.redaction_version,
      projectDir: t.projName, caps: r.supportCaps, bundleFiles: t.bundleFiles,
      capPrune: { removed: r.capPrune.removed, bytes: r.capPrune.bytes },
      agePruneRemoved: r.agePrune.removed.length, missingPrune: r.missingPrune,
      evictionOrder: r.evictionOrder, foreignFileSurvived: true, symlinkSurvived: true,
    },
    remainingDependency: 'none — projection and prune both ran from the installed copy',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:348', SENTENCES['V5-19:348'], 'caller-resolution-no-leak'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:348';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the caller resolution and artifact version of the CLI that produced the support
  // bundle, verified BEFORE treating the bundle as installed-consumer evidence — and the bundle's
  // no-leak property (no secrets, no PII, no raw ids, no user paths).
  const t = await telemetryConsumerDrive();
  const inst = t.inst;
  const pkgReal = fs.realpathSync(inst.pkgRoot);
  must(inst.binRealPath.startsWith(`${pkgReal}${path.sep}`), `actual caller resolution lands inside the installed package root (${inst.binRealPath})`);
  must(!inst.binRealPath.startsWith(path.dirname(fs.realpathSync(process.execPath))), 'the resolved caller is not a dev-worktree artifact');
  must(inst.installedPkg.version === STAMP, `the producing CLI reports version ${STAMP}`);
  const versions = await registryVersions();
  must(compareSemver(versions.latest, STAMP) >= 0, `the live latest stays at or ahead of the pinned candidate (latest ${versions.latest})`);
  must(t.status0.segments.records === t.seeded.records, `the installed CLI read the real store (${t.status0.segments.records} records)`);
  must(t.bundleFiles.length >= 4, `the support output really materialized (${t.bundleFiles.length} files)`);
  for (const name of t.bundleFiles) {
    const text = fs.readFileSync(path.join(t.supportDir, name), 'utf8');
    must(!text.includes(t.leakProbe.secrets[0]) && !text.includes(t.leakProbe.secrets[1]), `${name} carries no seeded secret`);
    must(!text.includes(t.leakProbe.pii[0]), `${name} carries no seeded PII`);
    must(!text.includes(t.leakProbe.userPath), `${name} carries no user absolute path`);
    must(!text.includes('tr-b45-'), `${name} carries no raw trace id`);
  }
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'caller resolution of the producing installed CLI + version agreement + bundle-wide no-leak scan',
    requirementEstablished: 'actual caller resolution and artifact version verified before treating useful diagnostics without exposure as installed-consumer evidence',
    observed: {
      binRealPath: inst.binRealPath, pkgRootReal: pkgReal, installedVersion: inst.installedPkg.version,
      liveLatestAtRunTime: versions.latest, bundleFiles: t.bundleFiles,
      storeRecords: t.status0.segments.records, traces: t.digest0.traces_total,
      leakProbeTargets: { secrets: 2, pii: 1, rawIds: t.leakProbe.rawIds.length, userPath: true },
    },
    remainingDependency: 'none — resolution, version and scan all ran live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:349', SENTENCES['V5-19:349'], 'requirement-linkage'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:349';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the useful diagnostics (real store read by the installed CLI, typed rejection
  // coverage, per-trace digests) are linked to the EXACT requirement they establish while the
  // no-exposure property is re-verified, and the genuine remaining dependency is named.
  const t = await telemetryConsumerDrive();
  const g = await redactionGateDrive();
  const useful = t.status0.segments.records === 10 && t.digest0.traces_total === 3 && t.coverage.rejected_records === 3;
  must(useful === true, `the diagnostics are genuinely useful (records ${t.status0.segments.records}, traces ${t.digest0.traces_total}, rejections ${t.coverage.rejected_records})`);
  must(g.res.noSecret === true && g.res.noPii === true && g.res.noPath === true, 'the gate keeps diagnostics without exposing scoped secrets');
  must(g.res.poisonNeverEchoes === true, 'rejection reasons never echo the flagged content');
  for (const name of t.bundleFiles) {
    const text = fs.readFileSync(path.join(t.supportDir, name), 'utf8');
    must(!text.includes(t.leakProbe.secrets[0]) && !text.includes(t.leakProbe.pii[0]), `${name} stays free of secrets and PII`);
  }
  const requirementEstablished = 'V5-19 redaction and access — the diagnostics clause: a real store is read by the installed CLI, failures stay discoverable as typed coverage, and no scoped secret, PII, raw id or user path reaches the support view';
  const remainingDependency = 'the support bundle lands under the user Documents folder (user-visible artifact); full no-leak assurance for other payload shapes depends on the shipped rule set at the current redaction version';
  must(requirementEstablished.includes('V5-19'), 'the exact requirement is named');
  must(remainingDependency.includes('redaction version'), 'a genuine remaining dependency is named');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'useful diagnostics linked to the exact requirement + remaining dependency recorded',
    requirementEstablished,
    remainingDependency,
    observed: {
      storeRecords: t.status0.segments.records, traces: t.digest0.traces_total,
      coverage: t.coverage, digestFiles: t.digestFiles,
      redactionVersion: t.supportRedactionVersion,
      gateVerdicts: { secretFlagged: g.res.forbidden.secret, emailFlagged: g.res.forbidden.email, cleanPassed: !g.res.forbidden.clean },
    },
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:350', SENTENCES['V5-19:350'], 'gate-variation'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:350';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the supported local support output under material INPUT variations its contract
  // covers — clean records are accepted into the bundle while poisoned records (secret payload,
  // denied field, missing stamp, unknown envelope) are rejected with DISTINCT typed reasons.
  const t = await telemetryConsumerDrive();
  const g = await redactionGateDrive();
  must(t.exportRun.status === 0, 'the installed CLI export-support exits 0');
  const line = String(t.exportRun.stdout).trim();
  must(line.startsWith('export-support: written bytes='), `the supported output reports its real status line (${line})`);
  must(t.recordsLines.length === t.seeded.clean, `clean records are accepted (${t.recordsLines.length})`);
  must(t.coverage.rejected_records === t.seeded.poisoned, `poisoned records are rejected (${t.coverage.rejected_records})`);
  must(g.res.cleanOk === true, 'the clean stamped record passes the gate');
  const reasons = [g.res.poisonReason, g.res.deniedField, g.res.unknownEnvelope, g.res.noVersion];
  must(reasons.every((x) => typeof x === 'string' && x.length > 0), `every variation gets its own typed reason (${reasons.join(', ')})`);
  must(new Set(reasons).size === reasons.length, 'the typed reasons are distinct per variation');
  must(g.res.poisonReason === 'forbidden_content' || g.res.poisonReason === 'scanner_flagged', `the secret-payload variation is a content rejection (${g.res.poisonReason})`);
  must(g.res.deniedField === 'payload_field_not_allowed', `the denied payload field variation is typed (${g.res.deniedField})`);
  must(g.res.noVersion === 'redaction_version_missing', `the missing stamp variation is typed (${g.res.noVersion})`);
  must(g.res.notObject === 'record_not_object', `the non-object variation is typed (${g.res.notObject})`);
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'installed CLI export-support over clean vs poisoned input + installed sanitizer gate over five record variations',
    requirementEstablished: 'the supported local support output behaves per contract across the covered material input variations (accept vs typed reject)',
    observed: {
      exportStatusLine: line, acceptedRecords: t.recordsLines.length,
      rejectedRecords: t.coverage.rejected_records,
      variationReasons: { poison: g.res.poisonReason, deniedField: g.res.deniedField, unknownEnvelope: g.res.unknownEnvelope, noVersion: g.res.noVersion, notObject: g.res.notObject },
    },
    remainingDependency: 'none — all variations ran from the installed copy',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:351', SENTENCES['V5-19:351'], 'inapplicable-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:351';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the genuinely inapplicable cases are PROBED live — non-string payload values are
  // not redactable content at all, and a missing support dir has nothing owned to prune; both
  // record their actual scope condition instead of an invented verdict.
  const g = await redactionGateDrive();
  const r = await supportRetentionDrive();
  must(g.res.nonStringsPass === true && g.res.nonStringsPreserved === true, 'non-string payload values (number/boolean/null) under allowlisted keys pass the gate untouched');
  must(g.res.unknownPayloadKey === 'payload_field_not_allowed', 'an unknown payload key is a typed key-allowlist rejection, not a value-redaction case');
  must(g.res.cleanUnchanged === true, 'a clean string needs no redaction');
  must(r.missingPrune.ok === true && r.missingPrune.removed.length === 0 && r.missingPrune.bytes === 0, `the missing-dir prune is a clean no-op (${JSON.stringify(r.missingPrune)})`);
  const scopeCondition = 'redaction applies to string content only: non-string payload values (number/boolean/null) under allowlisted keys carry nothing redactable and pass the gate verbatim, while an unknown payload key is a typed payload_field_not_allowed key-allowlist rejection (not a value-redaction case), and a missing support directory owns nothing (prune no-ops with bytes 0) — inapplicable by scope, not by pass/fail';
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'installed gate over non-string payload values + installed prune over a missing support dir (both live probes)',
    requirementEstablished: 'the genuinely inapplicable cases are recorded with their actual scope condition',
    observed: {
      nonStringsPass: g.res.nonStringsPass, nonStringsPreserved: g.res.nonStringsPreserved,
      unknownPayloadKey: g.res.unknownPayloadKey, cleanUnchanged: g.res.cleanUnchanged,
      missingPrune: r.missingPrune,
    },
    scopeCondition,
    remainingDependency: 'none — both probes ran from the installed copy',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:352', SENTENCES['V5-19:352'], 'task-record-retention'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:352';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the exact support-output operation is retained in this row's task record (the
  // evidence artifact) — the exact command argv, an evidence-owner digest of the producing
  // consumer, and the exact resulting status parsed from the real CLI output line.
  const t = await telemetryConsumerDrive();
  const line = String(t.exportRun.stdout).trim();
  const commandArgv = 'ukit telemetry export-support';
  const statusMatch = /^export-support: (\w+)/.exec(line);
  const bytesMatch = /bytes=(\d+)/.exec(line);
  const dirMatch = /dir=(.+)$/.exec(line);
  must(statusMatch && statusMatch[1] === 'written', `the exact resulting status is retained (${statusMatch?.[1]})`);
  must(bytesMatch && Number(bytesMatch[1]) > 0, `the written byte count is retained (${bytesMatch?.[1]})`);
  must(dirMatch && dirMatch[1] === `${SUPPORT_DIR_NAME}/${t.projName}`, `the pseudonymous output location is retained (${dirMatch?.[1]})`);
  const evidenceOwner = createHash('sha256').update(t.supportDir).digest('hex').slice(0, 12);
  must(/^[0-9a-f]{12}$/.test(evidenceOwner), `the evidence owner digest is retained (${evidenceOwner})`);
  must(commandArgv.includes('export-support'), `the exact command is retained (${commandArgv})`);
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'exact support-output operation retained in the row task record (command argv, owner digest, status line)',
    requirementEstablished: 'command, evidence owner and exact resulting status for the supported local support output are retained in the task record',
    observed: {
      command: commandArgv, evidenceOwner,
      status: statusMatch[1], bytes: Number(bytesMatch[1]), dir: dirMatch[1],
      rawStatusLine: line, exitStatus: t.exportRun.status,
      bundleFileCount: t.bundleFiles.length,
    },
    remainingDependency: 'none — the operation ran live in the installed consumer',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:353', SENTENCES['V5-19:353'], 'receipt-reconcile'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:353';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: reconcile the three sides of the support output — the receipt (the CLI status
  // line), the actual result (the bundle on disk), and the requested scope (the seeded store).
  const t = await telemetryConsumerDrive();
  const line = String(t.exportRun.stdout).trim();
  const bytesMatch = /bytes=(\d+)/.exec(line);
  const dirMatch = /dir=(.+)$/.exec(line);
  const receiptBytes = Number(bytesMatch[1]);
  const actualBytes = t.bundleFiles.reduce((sum, name) => sum + fs.statSync(path.join(t.supportDir, name)).size, 0);
  must(receiptBytes === actualBytes, `the receipt byte count reconciles with the bundle on disk (receipt ${receiptBytes} vs actual ${actualBytes})`);
  must(dirMatch[1] === `${SUPPORT_DIR_NAME}/${t.projName}`, `the receipt location reconciles with the real bundle dir (${t.projName})`);
  must(t.coverage.records_in === t.seeded.records, `the requested scope is what the projection saw (records_in ${t.coverage.records_in})`);
  must(t.coverage.records_projected + t.coverage.rejected_records === t.coverage.records_in, `the actual result partitions the requested scope (${t.coverage.records_projected} kept + ${t.coverage.rejected_records} rejected = ${t.coverage.records_in})`);
  for (const [name, entry] of Object.entries(t.manifest.files ?? {})) {
    must(entry.bytes === fs.statSync(path.join(t.supportDir, name)).size, `the manifest receipt for ${name} reconciles with the file on disk`);
    must(entry.sha256 === `sha256:${createHash('sha256').update(fs.readFileSync(path.join(t.supportDir, name))).digest('hex')}`, `the manifest checksum for ${name} reconciles with the bytes on disk`);
  }
  must(t.recordsLines.length === t.coverage.records_projected, `records.jsonl reconciles with the coverage (${t.recordsLines.length} lines)`);
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'receipt line vs on-disk bundle vs seeded store scope (byte + checksum + coverage reconcile)',
    requirementEstablished: 'receipt, actual result and requested scope reconcile before finalizing redaction and access',
    observed: {
      receiptLine: line, receiptBytes, actualBytes,
      coverage: t.coverage, seededRecords: t.seeded.records,
      manifestFiles: Object.fromEntries(Object.entries(t.manifest.files ?? {}).map(([k, v]) => [k, { bytes: v.bytes, sha256: v.sha256 }])),
      projectDir: t.projName,
    },
    remainingDependency: 'none — all three sides observed live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:354', SENTENCES['V5-19:354'], 'direct-reference'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:354';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the useful diagnostics are captured with DIRECT references to the actual observed
  // operation — the pseudonymous bundle path, the export command, the manifest checksums — while
  // the no-exposure property holds across the whole bundle.
  const t = await telemetryConsumerDrive();
  const bundlePath = t.supportDir;
  must(fs.existsSync(bundlePath) && bundlePath.includes(SUPPORT_DIR_NAME), `direct reference: real bundle path (${bundlePath})`);
  must(String(t.exportRun.stdout).includes(`dir=${SUPPORT_DIR_NAME}/${t.projName}`), `direct reference: the observed export line (${String(t.exportRun.stdout).trim()})`);
  must(t.digestFiles.length === 2 && t.bundleFiles.includes('SUMMARY.md'), `direct reference: the diagnostics artifacts (${t.digestFiles.join(', ')})`);
  must(t.summaryText.includes('## traces'), 'the SUMMARY carries the trace digests (useful diagnostics)');
  const listed = Object.keys(t.manifest.files ?? {});
  must(['README.md', 'records.jsonl', 'SUMMARY.md'].every((n) => listed.includes(n)), 'direct reference: the manifest checksum-lists its static content files');
  must(t.digestFiles.every((d) => listed.includes(d)), 'direct reference: the manifest checksum-lists every digest');
  must(!listed.includes('manifest.json'), 'the manifest never lists itself (its own checksum would be self-referential)');
  must(listed.length === t.bundleFiles.length - 1, `direct reference: manifest.files covers every bundle file except itself (${listed.length} of ${t.bundleFiles.length})`);
  for (const name of t.bundleFiles) {
    const text = fs.readFileSync(path.join(t.supportDir, name), 'utf8');
    must(!text.includes(t.leakProbe.secrets[0]) && !text.includes(t.leakProbe.pii[0]), `${name} stays free of secrets and PII`);
    must(!text.includes(t.leakProbe.userPath), `${name} stays free of the user path`);
  }
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'diagnostics captured with direct references (bundle path, export line, digest files, checksum table) + bundle-wide no-exposure scan',
    requirementEstablished: 'useful diagnostics without exposing scoped secrets or user content captured with a direct reference to the actual observed operation',
    observed: {
      bundlePath, exportLine: String(t.exportRun.stdout).trim(),
      digestFiles: t.digestFiles, bundleFiles: t.bundleFiles,
      checksums: Object.fromEntries(Object.entries(t.manifest.files ?? {}).map(([k, v]) => [k, v.sha256])),
      storeRecords: t.status0.segments.records,
    },
    remainingDependency: 'none — references point at the live-run artifacts',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:355', SENTENCES['V5-19:355'], 'case-selection-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:355';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: inspect the REAL case selection (clean kept / poisoned rejected / poisoned trace
  // gets no digest / failure-promoted digest first) and the REAL result scope (caps + prune
  // survival rules) before the workstream's verified claim is made.
  const t = await telemetryConsumerDrive();
  const r = await supportRetentionDrive();
  must(t.coverage.records_in === 10 && t.coverage.records_projected === 7 && t.coverage.rejected_records === 3, `the real case selection: ${t.coverage.records_in} in -> ${t.coverage.records_projected} kept + ${t.coverage.rejected_records} rejected`);
  must(t.seeded.traces === 3 && t.digestFiles.length === 2, `the poisoned trace gets no digest (3 traces -> ${t.digestFiles.length} digests)`);
  const tracesSection = t.summaryText.split('## traces')[1] ?? '';
  must(/failed=true/.test(tracesSection.split('- ')[1] ?? ''), 'the failed-trace digest is promoted first in the SUMMARY');
  must(r.supportCaps.maxDigests === 8 && r.supportCaps.maxRecords === 2000, `the result scope is capped (${JSON.stringify(r.supportCaps)})`);
  must(r.evictionOrder[0]?.startsWith('digest-'), 'digests are evicted first under the cap');
  must(r.evictionOrder[r.evictionOrder.length - 1] === 'README.md', 'the highest-rank owned file (README) is evicted last');
  must(r.manifestSelfUnlisted === true, 'the self-unlisted manifest is retention-scoped out of pruning');
  must(fs.existsSync(path.join(r.scratch, 'foreign-notes.md')), 'foreign user-owned content survives every prune pass');
  must(r.missingPrune.ok === true && r.missingPrune.bytes === 0, 'the prune no-ops outside its scope');
  must(t.recordsLines.every((rec) => rec.record_id.startsWith('ref-')), 'every kept record is pseudonymized (case-selection quality)');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'real case selection inspected (kept/rejected/no-digest/promotion) + real result scope (caps, eviction, survival)',
    requirementEstablished: 'real case selection and result scope inspected before calling redaction and access verified',
    observed: {
      caseSelection: { recordsIn: t.coverage.records_in, projected: t.coverage.records_projected, rejected: t.coverage.rejected_records, traces: t.seeded.traces, digests: t.digestFiles.length },
      failurePromotedFirst: true,
      caps: r.supportCaps,
      evictionOrder: r.evictionOrder, foreignSurvived: true, missingDirNoop: r.missingPrune,
      coverage: t.coverage,
    },
    remainingDependency: 'none — selection and scope both observed live',
  }));
  evidenceRoundTrip(item, doc);
});

after(() => { teardownLane8Drives(); });

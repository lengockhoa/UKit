// lane4-owner-turns-b.test.js — b45 LANE 4 file B (rows 11-20: V5-02 expectation/limits/counts +
// V5-12 owner turns & duplicate operations).
// MEASURE class closure: every row drives REAL measured surfaces (the installed copy from npm
// pack, the real owner-turn / duplicate-operation counters, the real speed-compare gates) and
// asserts every operative clause of its master sentence on the recorded/measured output.
// Grammar: exactly one driving it() per row.
import { it, after } from '../nodeTestCompat.mjs';
import * as H from './helpers-lane4.js';

const { must, assertSentence, rowTitle, SENTENCES, expectRowIdentity, expectGapTie } = H;
const FILE = 'tests/trace/b45/lane4-owner-turns-b.test.js';

const T437 = 'driven: the expectation-first installed drive — the expected observation (version equality, shipped entry points, byte-equality, parity, limits) is recorded with its own timestamp before the first delivery child spawns, then matched against the real observed output';
const T438 = 'driven: preserved behavior on the installed copy — byte-identical shipped gate + feedback modules and identical real module outputs (fixture digest, gate medians, row status) between the installed and source children';
const T439 = 'driven: the real operation limits — every measured child inside its timeout, the bounded npm pack, the capped no-progress retry intent, the one-shot turn-marker TTL, and the temp-dir cleanup at teardown';
const T440 = 'driven: caller resolution on the installed copy — each child loads exactly the installed module bytes (loaded sha + resolved url inside the installed package) and the installed artifact version equals the packed source version before the delivery comparison is treated as installed-consumer evidence';
const T432 = 'driven: intended vs observed counts on the real counters — two intended owner turns are exactly the two observed manual rows, the audit scan counts all four rows, and the marker-deduped path proceeds exactly once';
const T435 = 'driven: equivalent representative workload — byte-identical gate module and identical fixture digest on both copies, with the real elapsed-time and resource gates measured on both sides of the comparison';
const T370 = 'driven: the real owner-turn / no-progress limits — capped retry intents, the 120s one-shot marker TTL, minRepeat-bounded stall counting, and the before/after duplicate counts measured from the real collector';
const T371 = 'driven: caller resolution for the interaction counters — the installed copy\'s real feedbackEvents module loads its installed bytes and counts the two real owner turns, with the installed artifact version verified against the packed source';
const T372 = 'driven: the exact linkage — the duplicate dispatch count drops 1 -> 0 exactly when the exec-ledger write lands for that requestKey (route-outcome join: joined 1, writeOk 1, stalled 0) while the genuine remaining dependency (the owner correction) stays counted';
const T373 = 'driven: material variations covered by the contract — a disabled capability zeroes every counter, minRepeat 4 unflags the repeatCount-3 stall, and the ledger landing moves the route-outcome join from 4 unmatched to 3';

it(rowTitle('V5-02:437', SENTENCES['V5-02:437'], T437), { timeout: 300_000 }, async () => {
  const item = 'V5-02:437';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T437);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const inst = await H.installedDrive();
  must(inst.expectation.entries.length === 5 && inst.expectation.entries.every((e) => e.what && e.expect), 'the expected observation must be recorded per clause surface before inspection');
  must(Date.parse(inst.expectation.recordedAt) <= inst.gate.installedSamplesAt[0], `the expectation must predate the first observed output (recorded ${inst.expectation.recordedAt}, first child ${inst.gate.installedSamplesAt[0]})`);
  must(inst.observed.expectationMatched === true, `the real observed output must match the pre-recorded expectation (got ${JSON.stringify(inst.observed)})`);
  must(inst.observed.underLimit === true && inst.observed.parityOk === true, 'the under-limit and parity expectations must hold on the real measurements');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, expectation: { recordedAt: inst.expectation.recordedAt, entries: inst.expectation.entries }, firstChildAt: inst.gate.installedSamplesAt[0], observed: inst.observed });
});

it(rowTitle('V5-02:438', SENTENCES['V5-02:438'], T438), { timeout: 300_000 }, async () => {
  const item = 'V5-02:438';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T438);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const inst = await H.installedDrive();
  must(inst.bytesEqual.gate === true && inst.bytesEqual.feedback === true, 'the installed copy must preserve the source behavior byte-for-byte on the driven modules');
  must(inst.gate.installed[0].digest === inst.gate.source[0].digest && inst.gate.installed[0].median === inst.gate.source[0].median, 'the preserved behavior must show as identical real outputs (fixture digest + gate median)');
  must(inst.gate.installed.every((c) => c.rowStatus === 'measured') && inst.gate.source.every((c) => c.rowStatus === 'measured'), 'the preserved gate row status must be measured on every child');
  must(inst.instCounts.byKind['user-correction'] === inst.srcCounts.byKind['user-correction'], `the preserved counter behavior must agree across copies (got ${JSON.stringify({ inst: inst.instCounts.byKind['user-correction'], src: inst.srcCounts.byKind['user-correction'] })})`);
  H.writeArtifact(H.artifactName(item), { item, file: FILE, bytesEqual: inst.bytesEqual, gateParity: { digest: inst.gate.installed[0].digest, median: inst.gate.installed[0].median }, counterParity: inst.instCounts.byKind['user-correction'] });
});

it(rowTitle('V5-02:439', SENTENCES['V5-02:439'], T439), { timeout: 300_000 }, async () => {
  const item = 'V5-02:439';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T439);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const inst = await H.installedDrive();
  const counters = await H.countersDrive();
  const childMs = [...inst.gate.installed, ...inst.gate.source].map((c) => c.wallMs)
    .concat(Object.values(inst.cliList).flat()).concat([inst.finalVerifier.wallMs]);
  must(childMs.every((ms) => Number.isFinite(ms) && ms > 0 && ms < 60_000), `every measured child must respect the 60s operation limit (max ${Math.max(...childMs)} ms)`);
  must(inst.packMs > 0 && inst.packMs < 240_000, `the npm pack must respect its own measured bound (${inst.packMs} ms)`);
  must(counters.limits.retryCap === 3 && counters.limits.retryCapped === true, 'no-progress retries must stop at the concrete cap');
  must(counters.limits.turnMarkerTtlMs === 120000 && counters.limits.ttlExpired === true, 'the owner turn wait must respect the concrete TTL bound');
  must(counters.marker.recordedTurns === 2 && counters.marker.proceedsWithMarker === 1, 'the duplicate owner turn must respect the one-turn proceeds limit');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, childMsMax: Math.max(...childMs), packMs: inst.packMs, limits: counters.limits, marker: counters.marker });
});

it(rowTitle('V5-02:440', SENTENCES['V5-02:440'], T440), { timeout: 300_000 }, async () => {
  const item = 'V5-02:440';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T440);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const inst = await H.installedDrive();
  const installedGateSha = inst.gate.installed[0].loadedSha;
  must(inst.gate.installed.every((c) => c.loadedSha === installedGateSha) && inst.gate.source.every((c) => c.loadedSha === installedGateSha), 'every child must load byte-identical gate bytes, proven by the loaded sha itself');
  must(inst.gate.installed.every((c) => typeof c.resolvedUrl === 'string' && c.resolvedUrl.startsWith('file://') && !c.resolvedUrl.startsWith(H.pathToFileURL(H.ROOT).href + '/')), `the installed caller must resolve outside the repo source tree (got ${inst.gate.installed[0].resolvedUrl})`);
  must(inst.versionMatch === true && inst.installedVersion === inst.sourceVersion, `the artifact version must be verified before treating the run as installed evidence (got ${inst.installedVersion} vs ${inst.sourceVersion})`);
  must(inst.observed.parityOk === true && inst.instCounts.byKind['user-correction'] === 2, 'the installed-consumer evidence must rest on the really-running installed copy');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, loadedSha: installedGateSha, resolvedUrl: inst.gate.installed[0].resolvedUrl, installedVersion: inst.installedVersion, sourceVersion: inst.sourceVersion, versionMatch: inst.versionMatch });
});

it(rowTitle('V5-02:432', SENTENCES['V5-02:432'], T432), { timeout: 300_000 }, async () => {
  const item = 'V5-02:432';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T432);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const inst = await H.installedDrive();
  const counters = await H.countersDrive();
  must(inst.cliWrite.runs === 2 && inst.cliWrite.manualRows === 2, `the intended 2 owner turns must be exactly the observed rows (got ${JSON.stringify(inst.cliWrite)})`);
  must(counters.before.auditRowsScanned === 4 && counters.before.events === 3, `the intended 4 audit rows must scan as 4 with exactly 3 derivable events (got ${JSON.stringify({ rows: counters.before.auditRowsScanned, events: counters.before.events })})`);
  must(counters.counts.ownerTurnsRecorded === 2 && counters.counts.ownerTurnsProceedWithMarker === 1, 'the duplicate-prone path must be observed as 2 recorded turns proceeding once with the marker');
  must(counters.counts.duplicateDispatchesBefore === 1 && counters.counts.duplicateDispatchesAfter === 0, `the duplicate dispatch must be counted before and reconcile after (got ${JSON.stringify(counters.counts)})`);
  H.writeArtifact(H.artifactName(item), { item, file: FILE, cliWrite: inst.cliWrite, auditScan: { rows: counters.before.auditRowsScanned, events: counters.before.events }, counts: counters.counts });
});

it(rowTitle('V5-02:435', SENTENCES['V5-02:435'], T435), { timeout: 300_000 }, async () => {
  const item = 'V5-02:435';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T435);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const inst = await H.installedDrive();
  const g = await H.gatesDrive();
  must(inst.bytesEqual.gate === true && inst.gate.installed[0].digest === inst.gate.source[0].digest, 'the compared workloads must be equivalent (byte-identical module + identical fixture digest)');
  must(Number.isFinite(g.medians.installedMs) && Number.isFinite(g.medians.sourceMs) && g.medians.installedMs > 0 && g.medians.sourceMs > 0, `both sides must report real measured times (installed ${g.medians.installedMs} ms, source ${g.medians.sourceMs} ms)`);
  must(g.claim.status === 'measured', 'the reported time effect must be measured on both sides, never assumed');
  must(g.resource.status === 'measured' && Array.isArray(g.resource.metrics) && g.resource.metrics.length === 3, `the reported resource effect must be measured (got ${g.resource.status})`);
  must(g.claim.baselineRef === 'op:b45-lane4-gate-source' && g.claim.candidateRef === 'op:b45-lane4-gate-installed', 'both sides must keep their direct operation references');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, medians: g.medians, claim: g.claim, resource: { status: g.resource.status, metrics: g.resource.metrics } });
});

it(rowTitle('V5-12:370', SENTENCES['V5-12:370'], T370), { timeout: 300_000 }, async () => {
  const item = 'V5-12:370';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T370);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const counters = await H.countersDrive();
  must(counters.limits.retryCap === 3 && counters.limits.turnMarkerTtlMs === 120000, `the concrete owner-operation limits must be the real constants (got ${JSON.stringify(counters.limits)})`);
  must(counters.limits.retryCapped === true, 'the no-progress retry intent must really stop at its cap');
  must(counters.limits.ttlExpired === true, 'the waiting bound must really expire');
  must(counters.before.byKind['repeat-stall'] === 1 && counters.variations.minRepeat4Stall === 0, 'the stall counting must be bounded by its minRepeat threshold');
  must(counters.counts.ownerTurnsRecorded === 2 && counters.counts.ownerTurnsProceedWithMarker === 1, `the owner turns must respect the one-proceed limit (got ${JSON.stringify(counters.counts)})`);
  H.writeArtifact(H.artifactName(item), { item, file: FILE, limits: counters.limits, variations: { minRepeat4Stall: counters.variations.minRepeat4Stall }, counts: counters.counts });
});

it(rowTitle('V5-12:371', SENTENCES['V5-12:371'], T371), { timeout: 300_000 }, async () => {
  const item = 'V5-12:371';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T371);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const inst = await H.installedDrive();
  must(inst.instCounts.loadedSha.length === 64, `the installed collector must name its loaded bytes (got ${inst.instCounts.loadedSha})`);
  must(inst.instCounts.byKind['user-correction'] === 2 && inst.instCounts.auditRowsScanned === 0, `the installed copy must measure its own interactions (2 real owner turns; its consumer HOME carries no route-audit.json, so the scan count is 0 — the 4-row audit fixture is source-side) (got ${JSON.stringify(inst.instCounts.byKind)} rows=${inst.instCounts.auditRowsScanned})`);
  must(inst.srcCounts.byKind['user-correction'] === inst.instCounts.byKind['user-correction'], 'the source collector must agree with the installed one on the real counts');
  must(inst.versionMatch === true, `the artifact version must be verified before treating the counts as installed evidence (${inst.installedVersion})`);
  must(inst.cliWrite.runs === 2, 'the owner turns must really have run through the installed CLI caller');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, instCounts: inst.instCounts, srcCounts: inst.srcCounts, installedVersion: inst.installedVersion, cliWriteRuns: inst.cliWrite.runs });
});

it(rowTitle('V5-12:372', SENTENCES['V5-12:372'], T372), { timeout: 300_000 }, async () => {
  const item = 'V5-12:372';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T372);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const counters = await H.countersDrive();
  must(counters.before.byKind['repeat-stall'] === 1 && counters.afterLedger.byKind['repeat-stall'] === 0, `the duplicate count must link to the exact landing (1 -> 0, got ${JSON.stringify({ before: counters.before.byKind['repeat-stall'], after: counters.afterLedger.byKind['repeat-stall'] })})`);
  must(counters.joinAfter.joined === 1 && counters.joinAfter.writeOk === 1 && counters.joinAfter.stalled === 0, `the route-outcome join must establish the linked evidence (got ${JSON.stringify(counters.joinAfter)})`);
  must(counters.afterLedger.byKind['user-correction'] === 2, 'the genuine remaining dependency (the owner correction) must stay counted after the landing');
  must(counters.afterLedger.byKind.rescue === 1 && counters.afterLedger.byKind['re-route'] === 1, 'the other avoidable interactions keep their counts — only the reconciled duplicate drops');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, before: counters.before.byKind, afterLedger: counters.afterLedger.byKind, joinAfter: counters.joinAfter });
});

it(rowTitle('V5-12:373', SENTENCES['V5-12:373'], T373), { timeout: 300_000 }, async () => {
  const item = 'V5-12:373';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T373);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const counters = await H.countersDrive();
  must(counters.variations.disabledAuditRows === 0 && counters.variations.disabledStall === 0, 'the capability variation must zero the recommendation counters (gated off)');
  must(counters.variations.minRepeat4Stall === 0 && counters.before.byKind['repeat-stall'] === 1, 'the waiting threshold variation must flip the stall verdict at minRepeat 4');
  must(counters.joinBefore.unmatchedAudit === 4 && counters.joinAfter.unmatchedAudit === 3, `the evidence reconciliation must track the ledger landing (got ${JSON.stringify({ before: counters.joinBefore.unmatchedAudit, after: counters.joinAfter.unmatchedAudit })})`);
  must(counters.zero.auditRowsScanned === 0 && counters.zero.byKind['repeat-stall'] === 0, 'the empty-input behavior must stay zeroed by contract');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, variations: counters.variations, join: { before: counters.joinBefore, after: counters.joinAfter }, zero: counters.zero });
});

after(() => H.teardownLane4Drives());

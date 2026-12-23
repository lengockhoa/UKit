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

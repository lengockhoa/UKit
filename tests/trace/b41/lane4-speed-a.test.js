// b41 LANE-4 batch — V5-12 workstream (native/deterministic path performance, MEASURE class).
// Every row is driven through the shipped speed-compare gates with real old-vs-new runs, each run
// in its own process, on a real fixture workload. All numbers below are measured in-test.
import { it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie, writeArtifact,
  primitiveDrive,
} from './helpers-lane4.js';

it(rowTitle('V5-12:357', SENTENCES['V5-12:357'], 'driven: captured refusal/error statuses then a measured recovery re-run through the speed-compare gates'), { timeout: 300_000 }, async () => {
  const item = 'V5-12:357';
  assertSentence(item, SENTENCES[item]);
  const d = await primitiveDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: captured refusal/error statuses then a measured recovery re-run');
  expectRowIdentity(item, title, 'lane4-speed-a');
  expectGapTie(item);
  const ec = d.errorCapture;
  // actual refusal statuses captured (not-accepted gate + designed cache-state refusal)
  assert.ok(Array.isArray(ec.refusalReasons) && ec.refusalReasons.length > 0, 'refusal reasons must be captured');
  assert.ok(Array.isArray(ec.cacheRefusalReasons) && ec.cacheRefusalReasons.some((r) => r.startsWith('cache state differs')), `cache-state refusal must be captured, got ${JSON.stringify(ec.cacheRefusalReasons)}`);
  // actual error captured verbatim from the native boundary
  assert.ok(ec.malformedError && ec.malformedError.captured, 'actual native-boundary error must be captured');
  if (ec.malformedError.message) assert.ok(ec.malformedError.message.length > 0, 'captured error message must be non-empty');
  // recovery status: well-formed re-run reaches the passing outcome with a measured number
  assert.equal(ec.status, 'recovered-measured');
  assert.ok(Number.isFinite(ec.recoveryMs) && ec.recoveryMs > 0, `recovery must carry a real ms number, got ${ec.recoveryMs}`);
  assert.equal(ec.reproduced, true);
  assert.ok(Number.isFinite(ec.reproDevPct), `recovery deviation must be measured, got ${ec.reproDevPct}`);
  // the passing outcome is itself a measured gate on real old-vs-new runs
  assert.equal(d.base.gates.timeClaim.status, 'measured');
  assert.ok(['faster', 'slower', 'equal'].includes(d.base.gates.compare.verdict), `base verdict ${d.base.gates.compare.verdict}`);
  assert.equal(d.base.gates.record.complete, true);
  writeArtifact('lane4-V5-12-357.json', { item, commit: d.commit, errorCapture: ec, baseGates: { compare: d.base.gates.compare.verdict, timeClaim: d.base.gates.timeClaim.status } });
});

it(rowTitle('V5-12:358', SENTENCES['V5-12:358'], 'driven: corrective change invalidates the accepted proof, fresh own-process re-measure replaces it'), { timeout: 300_000 }, async () => {
  const item = 'V5-12:358';
  assertSentence(item, SENTENCES[item]);
  const d = await primitiveDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: corrective change invalidates the accepted proof, fresh re-measure replaces it');
  expectRowIdentity(item, title, 'lane4-speed-a');
  expectGapTie(item);
  const c = d.corrective;
  // the corrective change really changed the changed file and only that file
  assert.notEqual(c.beforeChangeDigest, c.afterChangeDigest, 'changed file digest must differ after the corrective change');
  assert.equal(c.unchangedDigestStable, true, 'unchanged file digest must stay stable');
  assert.notEqual(c.newFingerprint, c.oldFingerprint, 'candidate fingerprint must change after the corrective change');
  // the pre-change run is excluded from the post-change comparison (invalidated result not reused)
  assert.equal(c.stalePartition.included.length, 0, 'stale pre-change run must not be included');
  assert.equal(c.stalePartition.excluded.length, 1, 'exactly the pre-change run must be excluded');
  // fresh re-measure: new own-process samples and fresh measured gates
  assert.ok(c.freshSamplesMs.js.length >= 2 && c.freshSamplesMs.native.length >= 2, 'fresh samples must exist for both sides');
  assert.ok(c.freshSamplesMs.js.every((ms) => Number.isFinite(ms) && ms > 0), 'fresh js samples must be real numbers');
  assert.ok(c.freshSamplesMs.native.every((ms) => Number.isFinite(ms) && ms > 0), 'fresh native samples must be real numbers');
  assert.equal(c.gates.fair.fair, true);
  assert.ok(['faster', 'slower', 'equal'].includes(c.gates.compare.verdict), `post-change verdict ${c.gates.compare.verdict}`);
  assert.equal(c.gates.timeClaim.status, 'measured');
  assert.notEqual(c.gates.timeClaim, d.base.gates.timeClaim, 'post-change claim must be a fresh result, not the invalidated one');
  writeArtifact('lane4-V5-12-358.json', { item, commit: d.commit, corrective: { ...c, gates: { fair: true, compare: c.gates.compare.verdict, timeClaim: c.gates.timeClaim.status } } });
});

it(rowTitle('V5-12:359', SENTENCES['V5-12:359'], 'driven: npm-packed installed copy re-measured end to end through its own gate copy'), { timeout: 300_000 }, async () => {
  const item = 'V5-12:359';
  assertSentence(item, SENTENCES[item]);
  const d = await primitiveDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: npm-packed installed copy re-measured end to end');
  expectRowIdentity(item, title, 'lane4-speed-a');
  expectGapTie(item);
  const p = d.installed;
  assert.ok(Number.isFinite(p.packMs) && p.packMs > 0, `npm pack must be wall-timed, got ${p.packMs}`);
  assert.ok(p.installedNativeLib && p.installedGates, 'installed copy must contain the native lib and the gate module');
  // the installed gate copy is the one measuring the installed path (ordinary installed path);
  // the drive imports that exact file and refuses if its gate functions are missing
  assert.ok(p.installedGates.endsWith('speed-compare.mjs'), `installed gate copy path ${p.installedGates}`);
  assert.equal(p.gates.fair.fair, true, 'installed-path comparison must pass the fair gate');
  assert.ok(['faster', 'slower', 'equal'].includes(p.gates.compare.verdict), `installed-path verdict ${p.gates.compare.verdict}`);
  assert.equal(p.gates.timeClaim.status, 'measured');
  assert.equal(p.behaviorParityMismatches, 0, 'installed path must keep behavior parity with the source path');
  assert.ok(p.samplesMs.js.every((ms) => Number.isFinite(ms) && ms > 0) && p.samplesMs.native.every((ms) => Number.isFinite(ms) && ms > 0), 'installed-path samples must be real numbers');
  assert.ok(p.adapter, 'installed adapter record must exist');
  writeArtifact('lane4-V5-12-359.json', { item, commit: d.commit, installed: { packMs: p.packMs, samplesMs: p.samplesMs, behaviorParityMismatches: p.behaviorParityMismatches, verdict: p.gates.compare.verdict, timeClaim: p.gates.timeClaim.status } });
});

it(rowTitle('V5-12:360', SENTENCES['V5-12:360'], 'driven: material input change forces reevaluation on the changed fixture with old runs excluded'), { timeout: 300_000 }, async () => {
  const item = 'V5-12:360';
  assertSentence(item, SENTENCES[item]);
  const d = await primitiveDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: material input change forces reevaluation on the changed fixture');
  expectRowIdentity(item, title, 'lane4-speed-a');
  expectGapTie(item);
  const i = d.inputChange;
  assert.equal(i.files, 20, 'fixture must grow to 20 files after the material input change');
  assert.equal(i.added, 8);
  assert.equal(i.behaviorParityMismatches, 0, 'reevaluated runs must keep behavior parity');
  assert.equal(i.failureReprobed, true, 'failure semantics must be re-probed after the input change');
  assert.ok(i.freshSamplesMs.js.every((ms) => Number.isFinite(ms) && ms > 0) && i.freshSamplesMs.native.every((ms) => Number.isFinite(ms) && ms > 0), 'reevaluation samples must be real numbers');
  // the old-scope runs are excluded from the reevaluated comparison
  assert.equal(i.oldScopePartition.included.length, 0, 'old-scope runs must not be included after the input change');
  assert.equal(i.oldScopePartition.excluded.length, 2, 'both old-scope runs must be excluded');
  assert.equal(i.gates.fair.fair, true);
  assert.ok(['faster', 'slower', 'equal'].includes(i.gates.compare.verdict), `input-change verdict ${i.gates.compare.verdict}`);
  assert.equal(i.gates.timeClaim.status, 'measured');
  writeArtifact('lane4-V5-12-360.json', { item, commit: d.commit, inputChange: { files: i.files, added: i.added, behaviorParityMismatches: i.behaviorParityMismatches, freshSamplesMs: i.freshSamplesMs, verdict: i.gates.compare.verdict, timeClaim: i.gates.timeClaim.status } });
});

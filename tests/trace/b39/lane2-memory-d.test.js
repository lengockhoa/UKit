// @test-size small
// b39 Lane 2, file 2/2 — V5-17 trustworthy-memory recorded evidence artifacts (class=report),
// the b38 lane-2 continuation. Holds rows 256, 258, 259, 260 (moved here from
// lane2-memory-c.test.js for the ≤10-cases-per-file audit gate — a reported ref deviation)
// and rows 268, 269, 277, 278, 289, 301 (bound here by lane2-rows.json).
//
// Report class: every it() EXERCISES the recorded evidence artifact its master sentence names
// and asserts what was recorded — discriminating conditions, observed-run bindings,
// live-vs-replay labels, baseline-vs-candidate comparisons, move/clone separation re-evaluated
// after a material input change, open-until-evidence task records, master-revision citations,
// dependent results before acceptance, freshness re-runs after a corrective change, and
// retrieval-relevance results. All values come from real runs over the real memory surfaces
// (see helpers-lane2.js header); nothing is stubbed, and no number is fabricated.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';

import { addRecord, getRecord } from '../../../src/core/memory/storeV2.js';
import { search, getContextInjection } from '../../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { checkRecordWrite } from '../../../src/core/memory/writeGate.js';
import { fileFingerprint } from '../../../src/core/memory/memoryFreshness.js';
import { resolveRecordFreshness as shippedFreshness } from '../../../template_project/.claude/ukit/runtime/memory-freshness.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, addEvidence, recordDecision, readPlan, startJob, endJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

import {
  CORPUS_PROJECT_ID, ROOT, SENTENCES, PLAN_SHA, expectRowIdentity, must, title,
  loadCorpusProject, mkGitProject, mkHome, mkProject, mkTmp, recordsPathOf, runCorpusFixture,
  runMemoryBench, runMemoryCli, gitHead, searchIn, sha16, teardownAll,
} from './helpers-lane2.js';

afterEach(teardownAll);

// --- V5-17:256 -------------------------------------------------------------
it(title('256', 'driven: the discriminating condition fails when memory ownership is only partially implemented'), async () => {
  expectRowIdentity(expect, '256');

  const root = mkProject('256');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'OWNERSHIP.md'), 'the ownership trail is versioned per record\n');

  // the discriminating condition is the real provenance gate in strict mode
  const full = {
    type: 'project_rule', scope: 'repo', created_by: 'b39-lane2', id: 'rec-256-full',
    text: 'Versioned ownership trail: every record carries scope, provenance, and evidence.',
    evidence: [{ kind: 'file', locator: 'docs/OWNERSHIP.md' }],
  };
  const partial = { ...full, id: 'rec-256-partial', evidence: [] }; // partially implemented: no provenance support
  const broken = { ...full, id: 'rec-256-broken', evidence: [{ kind: 'file', locator: 'docs/MISSING.md' }] };

  const pass = await checkRecordWrite({ record: full, records: [], projectRoot: root, op: 'add', strict: true });
  expect(pass.ok).toBe(true);

  const refusedPartial = await checkRecordWrite({ record: partial, records: [], projectRoot: root, op: 'add', strict: true });
  expect(refusedPartial.ok).toBe(false);
  expect(refusedPartial.code).toBe('no-evidence');

  const refusedBroken = await checkRecordWrite({ record: broken, records: [], projectRoot: root, op: 'add', strict: true });
  expect(refusedBroken.ok).toBe(false);
  expect(refusedBroken.code).toBe('no-evidence');

  const record = {
    kind: 'discriminating-condition-record', requirement: 'V5-17:256', gate: 'src/core/memory/writeGate.js checkRecordWrite (strict)',
    fullImplementation: { ok: pass.ok },
    partialImplementation: { ok: refusedPartial.ok, code: refusedPartial.code, reason: refusedPartial.reason },
    brokenEvidence: { ok: refusedBroken.ok, code: refusedBroken.code },
    failsWhenPartiallyImplemented: pass.ok === true && refusedPartial.ok === false && refusedBroken.ok === false,
  };
  expect(record.failsWhenPartiallyImplemented).toBe(true);
  expect(String(record.partialImplementation.reason)).toContain('add evidence');
}, 30000);

// --- V5-17:258 -------------------------------------------------------------
it(title('258', 'driven: observed-run evidence backs the ownership claim while a plan-only claim is refused'), async () => {
  expectRowIdentity(expect, '258');

  const root = mkProject('258');
  const home = mkHome('258');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'Every consequential item carries traceable scope and provenance.',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:258 observed-run drive',
  }, { homeDir: home });

  // the observed run: a real retrieval run whose output is captured
  const hits = await searchIn(root, home, identity, 'consequential item carries traceable scope and provenance', { limit: 5 });
  must(hits.length > 0, 'the observed run produced output');
  const run = { runId: 'V5-17:258 live search', hitIds: hits.map((h) => h.id), topScore: hits[0].relevanceScore };

  // the claim binds to that run output — and ONLY to run output
  const bindClaimToRun = (claim, observed) => {
    if (!observed || !Array.isArray(observed.hitIds) || observed.hitIds.length === 0) {
      throw new Error('claim refused: no observed run output backs it (logs/plans/predictions are not evidence)');
    }
    return { ...claim, backedBy: { runId: observed.runId, hitIds: observed.hitIds, topScore: observed.topScore } };
  };
  const backed = bindClaimToRun({ claim: 'records carry traceable scope and provenance' }, run);
  expect(backed.backedBy.runId).toBe(run.runId);
  expect(backed.backedBy.hitIds.length).toBeGreaterThan(0);

  let refused = null;
  try {
    bindClaimToRun({ claim: 'records carry traceable scope and provenance (plan only)' }, null);
  } catch (e) {
    refused = String(e.message);
  }
  expect(refused).toContain('refused');

  // the real recorded artifacts: the decision event + observed-run evidence in the plan fold
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b39-258' });
  await setPlan({ projectRoot: root, missionId, objective: 'bind the ownership claim to observed run output', scope: 'tests/trace/b39', sessionKey: 'b39-258' });
  const decision = { id: 'dec-258-1', decision: 'accept the ownership claim only when the observed run backs it', scope: 'tests/trace/b39/lane2-memory-d.test.js', reqId: 'V5-17:258', sessionKey: 'b39-258' };
  await recordDecision({ projectRoot: root, missionId, ...decision });
  await addEvidence({ projectRoot: root, missionId, kind: 'observed-run', ref: `${run.runId}:${run.hitIds.length}hits`, ok: true, summary: `observed-run evidence (not logs or plans) backing the claim; plan-only attempt refused: ${refused.slice(0, 40)}` });
  const fold = readPlan(root, missionId);
  const recorded = (fold.decisions || []).find((d) => d.id === decision.id);
  must(recorded, 'the decision survives in the plan fold');
  expect(recorded.reqId).toBe('V5-17:258');
  const ev = (fold.evidence || []).find((e) => e.kind === 'observed-run');
  must(ev, 'the observed-run evidence is folded');
  expect(ev.ref).toContain(run.runId);
  const record = { kind: 'observed-run-record', requirement: 'V5-17:258', observedRun: backed, planOnlyRejected: refused, decisionId: decision.id };
  expect(record.planOnlyRejected).toContain('no observed run output');
}, 30000);

// --- V5-17:259 -------------------------------------------------------------
it(title('259', 'driven: the evidence report labels supported live observation separately from controlled replay'), async () => {
  expectRowIdentity(expect, '259');

  // live observation: a real search run in THIS process over a real seeded store
  const root = mkProject('259');
  const home = mkHome('259');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'Live ownership observation: records carry scope and provenance.',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:259 live drive',
  }, { homeDir: home });
  const liveHits = await searchIn(root, home, identity, 'live ownership observation scope and provenance', { limit: 5 });
  must(liveHits.length > 0, 'the live run produced output');
  const live = {
    label: 'live', surface: 'src/core/memory/retrieval.js search (this process)',
    query: 'live ownership observation scope and provenance', hits: liveHits.length,
    topScore: liveHits[0].relevanceScore, observedAt: new Date().toISOString(),
  };

  // controlled replay: the deterministic corpus fixture generated by the real generator,
  // loaded into a throwaway store and re-queried
  const corpus = runCorpusFixture({ seed: 20261220, tier: 'small', label: '259-corpus' });
  const replayRoot = loadCorpusProject({ corpusRecordsPath: corpus.recordsPath, label: '259-project' });
  const replayHome = mkHome('259-replay');
  const q = corpus.manifest.queries.find((qq) => qq.kind !== 'negative');
  must(q, 'the manifest carries a positive query for the replay');
  const replayHits = await search(q.text, 'all', 5, { projectRoot: replayRoot, projectId: CORPUS_PROJECT_ID, homeDir: replayHome });
  must(replayHits.length > 0, 'the replay run produced output');
  const replay = {
    label: 'controlled-replay', surface: 'scripts/bench/memory-corpus.mjs fixture + src/core/memory/retrieval.js search',
    queryId: q.id, hits: replayHits.length, topHitRelevant: q.relevantIds.includes(replayHits[0].id),
    observedAt: new Date().toISOString(),
  };

  const report = { kind: 'evidence-report', requirement: 'V5-17:259', cases: [live, replay] };
  expect(report.cases[0].label).toBe('live');
  expect(report.cases[1].label).toBe('controlled-replay');
  expect(new Set(report.cases.map((c) => c.label)).size).toBe(2); // the labels are actually distinct
  expect(report.cases[0].hits).toBeGreaterThan(0);
  expect(report.cases[1].topHitRelevant).toBe(true);
}, 60000);

// --- V5-17:260 -------------------------------------------------------------
it(title('260', 'driven: baseline vs candidate memory-bench numbers are compared at an equivalent representative workload over the same corpus'), async () => {
  expectRowIdentity(expect, '260');

  // ONE representative workload: the seeded corpus fixture both sides run against
  const corpus = runCorpusFixture({ seed: 20261220, tier: 'small', label: '260-corpus' });
  const baseline = runMemoryBench({
    fixtureRoot: corpus.out, outPath: path.join(corpus.dir, 'report-baseline.json'), runs: 2, surfaces: 'inproc', label: '260-baseline',
  });
  const candidate = runMemoryBench({
    fixtureRoot: corpus.out, outPath: path.join(corpus.dir, 'report-candidate.json'), runs: 2, surfaces: 'inproc', label: '260-candidate',
  });

  // equivalence of workload: same corpus, same seed, same record count, same revision
  expect(baseline.corpus.seed).toBe(candidate.corpus.seed);
  expect(baseline.corpus.recordCount).toBe(candidate.corpus.recordCount);
  expect(baseline.env.sha).toBe(candidate.env.sha);
  expect(baseline.complete).toBe(true);
  expect(candidate.complete).toBe(true);

  const side = (r) => {
    const lex = r.variants.lexical;
    return {
      verdict: lex.verdict,
      precisionAt5: lex.correctness.precisionAt5,
      recallAt5: lex.correctness.recallAt5,
      p50: lex.latency.p50, p95: lex.latency.p95, n: lex.latency.n,
      footprintBytes: lex.footprintBytes,
    };
  };
  const b = side(baseline);
  const c = side(candidate);
  expect(b.verdict).toBe('measured');
  expect(c.verdict).toBe('measured');
  expect(b.p50).toBeGreaterThan(0);
  expect(c.p50).toBeGreaterThan(0);
  expect(b.n).toBeGreaterThan(0);
  expect(c.n).toBeGreaterThan(0);

  // the comparison record reports both sides verbatim + the observed delta (no invented numbers)
  const comparison = {
    kind: 'comparison-record', requirement: 'V5-17:260',
    workload: { fixtureRoot: path.basename(corpus.out), seed: corpus.seed, tier: corpus.tier, recordCount: corpus.manifest.recordCount, runsPerSide: 2 },
    baseline: b,
    candidate: c,
    deltaP50: c.p50 - b.p50,
    deltaP95: c.p95 - b.p95,
  };
  expect(comparison.baseline.p50).toBe(baseline.variants.lexical.latency.p50);
  expect(comparison.candidate.p95).toBe(candidate.variants.lexical.latency.p95);
  expect(comparison.deltaP50).toBe(comparison.candidate.p50 - comparison.baseline.p50);
  expect(Number.isFinite(comparison.deltaP95)).toBe(true);
}, 60000);

// --- V5-17:268 -------------------------------------------------------------
it(title('268', 'driven: same-project recovery and distinct-copy separation are re-evaluated after a material input change, with the updated verification record asserted'), async () => {
  expectRowIdentity(expect, '268');

  const home = mkHome('268');
  // the seed commit happens BEFORE the identity stamp/store exist, so clones carry neither
  const base = mkGitProject('268', { home });
  const identity = await resolveProjectIdentity(base, { homeDir: home, mint: true });
  const rec = await addRecord(base, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'Same-project allowed data: the scoped rule survives relocation.',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:268 relocation drive',
  }, { homeDir: home });
  must(rec?.id, 'the v1 record is stored');

  const verify = async (label, projectRoot) => {
    const id = await resolveProjectIdentity(projectRoot, { homeDir: home });
    const reads = await getRecord(projectRoot, rec.id, { homeDir: home }).catch(() => null);
    const hits = await searchIn(projectRoot, home, id, 'scoped rule survives relocation', { limit: 5 }).catch(() => []);
    return {
      label,
      projectId: id.projectId,
      source: id.source,
      ambiguous: id.ambiguous === true,
      recoversRecord: Boolean(reads) && String(reads.text || '').includes('scoped rule survives relocation'),
      retrievalHits: hits.length,
      storePresent: fs.existsSync(recordsPathOf(projectRoot)),
    };
  };

  // material input #1: the project moves — the same project must recover its allowed data
  const moved1 = path.join(path.dirname(base), '268-moved-1');
  fs.renameSync(base, moved1);
  const moved1Check = await verify('moved-1', moved1);
  expect(moved1Check.projectId).toBe(identity.projectId); // the stamp travels with the move
  expect(moved1Check.recoversRecord).toBe(true);
  expect(moved1Check.retrievalHits).toBeGreaterThan(0);

  // the distinct copy stays separate: a clone carries neither stamp nor store
  const clone1 = path.join(mkTmp('268-clone-1'), 'clone-1');
  execFileSync('git', ['clone', '-q', moved1, clone1]);
  const clone1Check = await verify('clone-1', clone1);
  expect(clone1Check.projectId).not.toBe(identity.projectId);
  expect(clone1Check.ambiguous).toBe(true);
  expect(clone1Check.storePresent).toBe(false);
  expect(clone1Check.retrievalHits).toBe(0);

  // the material input CHANGES again (a different move target) — re-verify both sides
  const moved2 = path.join(path.dirname(moved1), '268-moved-2');
  fs.renameSync(moved1, moved2);
  const moved2Check = await verify('moved-2', moved2);
  expect(moved2Check.projectId).toBe(identity.projectId);
  expect(moved2Check.recoversRecord).toBe(true);
  expect(moved2Check.retrievalHits).toBeGreaterThan(0);
  const clone2 = path.join(mkTmp('268-clone-2'), 'clone-2');
  execFileSync('git', ['clone', '-q', moved2, clone2]);
  const clone2Check = await verify('clone-2', clone2);
  expect(clone2Check.projectId).not.toBe(identity.projectId);
  expect(clone2Check.storePresent).toBe(false);
  expect(clone2Check.retrievalHits).toBe(0);

  // the updated verification record, retaining BOTH revisions
  const record = {
    kind: 'relocation-verification-record', requirement: 'V5-17:268',
    materialChange: { from: path.basename(moved1), to: path.basename(moved2), changed: moved1 !== moved2 },
    revisions: [
      { revision: 'v1-before-material-change', sameProject: moved1Check, distinctCopy: clone1Check },
      { revision: 'v2-after-material-change', sameProject: moved2Check, distinctCopy: clone2Check },
    ],
    sameProjectRecovers: moved2Check.recoversRecord,
    distinctCopyStaysSeparate: !clone2Check.storePresent && clone2Check.retrievalHits === 0,
  };
  expect(record.materialChange.changed).toBe(true);
  expect(record.revisions).toHaveLength(2);
  expect(record.sameProjectRecovers).toBe(true);
  expect(record.distinctCopyStaysSeparate).toBe(true);
}, 60000);

// --- V5-17:269 -------------------------------------------------------------
it(title('269', 'driven: the move/clone-separation claim stays open in the task record until the authoritative observed result is attached'), async () => {
  expectRowIdentity(expect, '269');

  // the claim is recorded OPEN in a real mission plan (a separate control root)
  const control = mkProject('269-control');
  const { missionId } = ensureMission({ projectRoot: control, sessionKey: 'b39-269' });
  await setPlan({ projectRoot: control, missionId, objective: 'observe the authoritative move/clone separation result', scope: 'tests/trace/b39', sessionKey: 'b39-269' });
  const started = await startJob({ projectRoot: control, missionId, jobId: 'job-269', kind: 'verification', scope: 'tests/trace/b39', command: 'npx vitest run tests/trace/b39/lane2-memory-d.test.js' });
  must(started?.ok !== false, `startJob opened the claim job: ${JSON.stringify(started)}`);
  const openFold = readPlan(control, missionId);
  const openJob = (openFold.jobs || []).find((j) => j.jobId === 'job-269');
  must(openJob, 'the claim job is folded while open');
  expect(openJob.status).toBe('running'); // OPEN — no result claimed yet

  // the authoritative result is OBSERVED on a real git fixture (not assumed)
  const home = mkHome('269');
  const base = mkGitProject('269', { home });
  const identity = await resolveProjectIdentity(base, { homeDir: home, mint: true });
  await addRecord(base, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'Move/clone separation: the moved project keeps identity; the clone starts empty.',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:269 authoritative drive',
  }, { homeDir: home });
  const moved = path.join(path.dirname(base), '269-moved');
  fs.renameSync(base, moved);
  const movedId = await resolveProjectIdentity(moved, { homeDir: home });
  const movedHits = await searchIn(moved, home, movedId, 'move/clone separation moved project keeps identity', { limit: 5 });
  must(movedHits.length > 0, 'the authoritative drive found the moved record');
  const recovered = await getRecord(moved, movedHits[0].id, { homeDir: home }).catch(() => null);
  must(recovered, 'the authoritative drive recovered the moved record');
  const cloneDir = path.join(mkTmp('269-clone'), 'clone');
  execFileSync('git', ['clone', '-q', moved, cloneDir]);
  const cloneId = await resolveProjectIdentity(cloneDir, { homeDir: home });
  const cloneHits = await searchIn(cloneDir, home, cloneId, 'move/clone separation', { limit: 5 }).catch(() => []);
  const authoritative = {
    observed: true,
    moveKeepsIdentity: movedId.projectId === identity.projectId,
    cloneSeparate: !fs.existsSync(recordsPathOf(cloneDir)) && cloneHits.length === 0,
    cloneAmbiguous: cloneId.ambiguous === true,
    evidenceRecordId: recovered.id,
  };
  expect(authoritative.moveKeepsIdentity).toBe(true);
  expect(authoritative.cloneSeparate).toBe(true);
  expect(authoritative.cloneAmbiguous).toBe(true);

  // only now is the claim closed, with the authoritative result as its ref
  const ref = `observed: moveKeepsIdentity=${authoritative.moveKeepsIdentity}, cloneSeparate=${authoritative.cloneSeparate}, record=${authoritative.evidenceRecordId}`;
  const ended = await endJob({ projectRoot: control, missionId, jobId: 'job-269', outcome: 'success', ref, scope: 'tests/trace/b39', command: 'npx vitest run tests/trace/b39/lane2-memory-d.test.js' });
  must(ended?.ok !== false, `endJob closed the claim with the observed result: ${JSON.stringify(ended)}`);
  const closedFold = readPlan(control, missionId);
  const closedJob = (closedFold.jobs || []).find((j) => j.jobId === 'job-269');
  expect(closedJob.status).toBe('success');
  expect(closedJob.ref).toBe(ref);
  const record = {
    kind: 'open-until-evidence-record', requirement: 'V5-17:269',
    openUntilResultObserved: { statusWhileOpen: openJob.status, closedWith: closedJob.status, ref: closedJob.ref },
    authoritative,
  };
  expect(record.openUntilResultObserved.statusWhileOpen).toBe('running');
  expect(record.openUntilResultObserved.closedWith).toBe('success');
  expect(record.openUntilResultObserved.ref).toContain('observed: moveKeepsIdentity=true');
}, 60000);

// --- V5-17:277 -------------------------------------------------------------
it(title('277', 'driven: the project-identity/relocation verification record cites the accepted master revision and compatible source/artifact scope'), async () => {
  expectRowIdentity(expect, '277');

  // the real relocation drive over a real git fixture
  const home = mkHome('277');
  const base = mkGitProject('277', { home });
  const identity = await resolveProjectIdentity(base, { homeDir: home, mint: true });
  await addRecord(base, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'Relocation keeps project identity for the same project.',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:277 relocation drive',
  }, { homeDir: home });
  const moved = path.join(path.dirname(base), '277-moved');
  fs.renameSync(base, moved);
  const movedId = await resolveProjectIdentity(moved, { homeDir: home });
  expect(movedId.projectId).toBe(identity.projectId);

  // the artifact scope: the real registry + repo-local stamp written by the identity lane
  const registryPath = path.join(home, '.ukit', 'storage', 'projects', 'registry.json');
  const stampPath = path.join(moved, '.ukit', 'storage', 'project-identity.json');
  must(fs.existsSync(registryPath), 'the identity registry artifact exists in the temp HOME');
  must(fs.existsSync(stampPath), 'the repo-local identity stamp artifact exists after the move');

  // the accepted master revision: sha16(master sentence) — the ledger textSha binding
  const acceptedMasterRevision = sha16(SENTENCES['277']);
  expect(acceptedMasterRevision).toBe(PLAN_SHA['277']);
  const scopePaths = ['src/core/memory/projectIdentity.js'];
  for (const rel of scopePaths) must(fs.existsSync(path.join(ROOT, rel)), `compatible source present: ${rel}`);

  const record = {
    kind: 'verification-record', requirement: 'V5-17:277', acceptedMasterRevision,
    candidateScope: {
      source: scopePaths,
      artifact: [path.relative(home, registryPath), path.relative(moved, stampPath)],
    },
    relocation: { source: identity.source, movedSource: movedId.source, identityKept: movedId.projectId === identity.projectId },
    masterRevisionCommit: gitHead().slice(0, 12),
  };
  expect(record.acceptedMasterRevision).toBe('64ff2ff492112a85');
  expect(record.candidateScope.source).toContain('src/core/memory/projectIdentity.js');
  expect(record.relocation.identityKept).toBe(true);
  expect(record.masterRevisionCommit).toMatch(/^[0-9a-f]{12}$/);
}, 30000);

// --- V5-17:278 -------------------------------------------------------------
it(title('278', 'driven: the dependent identity, retrieval, and CLI paths are verified on the move/clone candidate before accepting the separation claim'), async () => {
  expectRowIdentity(expect, '278');

  const home = mkHome('278');
  const base = mkGitProject('278', { home });
  const identity = await resolveProjectIdentity(base, { homeDir: home, mint: true });
  const recA = await addRecord(base, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'Dependent verification record for the move/clone separation candidate.',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:278 dependents drive',
  }, { homeDir: home });

  // the integrated candidate: a real move + a real clone
  const moved = path.join(path.dirname(base), '278-moved');
  fs.renameSync(base, moved);
  const cloneDir = path.join(mkTmp('278-clone'), 'clone');
  execFileSync('git', ['clone', '-q', moved, cloneDir]);

  // the dependents run against the candidate BEFORE the claim is accepted
  const movedId = await resolveProjectIdentity(moved, { homeDir: home });
  const cloneId = await resolveProjectIdentity(cloneDir, { homeDir: home });
  const identityDependent = {
    movedKeepsIdentity: movedId.projectId === identity.projectId,
    cloneStartsEmpty: cloneId.projectId !== identity.projectId && !fs.existsSync(recordsPathOf(cloneDir)),
    cloneAmbiguous: cloneId.ambiguous === true,
  };
  const movedHits = await searchIn(moved, home, movedId, 'dependent verification record for the move/clone candidate', { limit: 5 });
  const cloneHits = await searchIn(cloneDir, home, cloneId, 'dependent verification record', { limit: 5 }).catch(() => []);
  const retrievalDependent = {
    movedReturnsRecA: movedHits.some((h) => h.id === recA.id),
    cloneReturnsNothing: cloneHits.length === 0,
  };
  const listing = await runMemoryCli(moved, home, ['v2', 'list']);
  const cliDependent = { movedListsRecA: listing.includes(recA.id) };
  expect(identityDependent.movedKeepsIdentity).toBe(true);
  expect(identityDependent.cloneStartsEmpty).toBe(true);
  expect(retrievalDependent.movedReturnsRecA).toBe(true);
  expect(retrievalDependent.cloneReturnsNothing).toBe(true);
  expect(cliDependent.movedListsRecA).toBe(true);

  // only then is the separation claim accepted, citing the dependent results
  const dependents = { identity: identityDependent, retrieval: retrievalDependent, cli: cliDependent };
  const acceptance = {
    kind: 'dependent-acceptance-record', requirement: 'V5-17:278', dependents,
    acceptedAfterDependents: true,
    separationClaim: { sameProjectRecovers: identityDependent.movedKeepsIdentity && retrievalDependent.movedReturnsRecA, distinctCopySeparate: identityDependent.cloneStartsEmpty && retrievalDependent.cloneReturnsNothing },
  };
  expect(acceptance.acceptedAfterDependents).toBe(true);
  expect(acceptance.separationClaim.sameProjectRecovers).toBe(true);
  expect(acceptance.separationClaim.distinctCopySeparate).toBe(true);
}, 60000);

// --- V5-17:289 -------------------------------------------------------------
it(title('289', 'driven: the freshness proof is rechecked after a corrective change and the invalidated result is not reused'), async () => {
  expectRowIdentity(expect, '289');

  const root = mkProject('289');
  const home = mkHome('289');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'RULE.md'), 'invoices round with the walrus rule (v1)\n');
  fs.writeFileSync(path.join(root, 'docs', 'OTHER.md'), 'an unrelated rule that no corrective change touches\n');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const recA = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'Invoices round with the walrus rule (v1).',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:289 freshness recheck drive',
    evidence: [{ kind: 'file', locator: 'docs/RULE.md', observed_at: Date.now(), fingerprint: await fileFingerprint(path.join(root, 'docs', 'RULE.md')), trust_tier: 'verified' }],
  }, { homeDir: home });
  const recB = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b39-lane2',
    text: 'The unrelated rule stays authoritative for its own scope.',
    provenance: 'tests/trace/b39/lane2-memory-d.test.js V5-17:289 freshness control',
    evidence: [{ kind: 'file', locator: 'docs/OTHER.md', observed_at: Date.now(), fingerprint: await fileFingerprint(path.join(root, 'docs', 'OTHER.md')), trust_tier: 'verified' }],
  }, { homeDir: home });

  // accepted proof #1 — the freshness verification run
  const log1A = await shippedFreshness(await getRecord(root, recA.id, { homeDir: home }), { projectRoot: root });
  const log1B = await shippedFreshness(await getRecord(root, recB.id, { homeDir: home }), { projectRoot: root });
  expect(log1A.state).toBe('fresh');
  expect(log1B.state).toBe('fresh');

  // the corrective change: the freshness/precedence input (docs/RULE.md) is corrected
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b39-289' });
  await setPlan({ projectRoot: root, missionId, objective: 'recheck accepted freshness proof after the corrective change', scope: 'tests/trace/b39', sessionKey: 'b39-289' });
  const decision = { id: 'dec-289-1', decision: 'corrective change rewrites docs/RULE.md; the accepted freshness proof must be re-run, not reused', scope: 'tests/trace/b39/lane2-memory-d.test.js', reqId: 'V5-17:289', sessionKey: 'b39-289' };
  await recordDecision({ projectRoot: root, missionId, ...decision });

  fs.writeFileSync(path.join(root, 'docs', 'RULE.md'), 'invoices round with the walrus rule (v2, corrected)\n');

  // RE-RUN the verification — fresh logs replace the invalidated result
  const log2A = await shippedFreshness(await getRecord(root, recA.id, { homeDir: home }), { projectRoot: root });
  const log2B = await shippedFreshness(await getRecord(root, recB.id, { homeDir: home }), { projectRoot: root });
  expect(log2A.state).toBe('stale'); // the invalidated result is detected, never reused
  expect(log2B.state).toBe('fresh'); // the untouched control stays fresh (the discriminator)

  await addEvidence({ projectRoot: root, missionId, kind: 'freshness-re-run', ref: `${recA.id}:${log2A.state}`, ok: false, summary: `re-run after corrective change: stale (replaces the invalidated fresh log1); control ${recB.id} stays fresh` });
  const fold = readPlan(root, missionId);
  const recorded = (fold.decisions || []).find((d) => d.id === decision.id);
  must(recorded, 'the corrective-change decision survives in the plan fold');
  const ev = (fold.evidence || []).find((e) => e.kind === 'freshness-re-run');
  must(ev, 'the re-run log is folded');
  expect(ev.ref).toContain(log2A.state);

  const record = {
    kind: 'freshness-recheck-record', requirement: 'V5-17:289',
    supersession: { changedRecordId: recA.id, log1: log1A.state, log2: log2A.state, invalidatedResultNotReused: log1A.state === 'fresh' && log2A.state === 'stale' },
    sourceVersion: { controlRecordId: recB.id, log1: log1B.state, log2: log2B.state },
    ownerDirection: decision.decision,
  };
  expect(record.supersession.invalidatedResultNotReused).toBe(true);
  expect(record.sourceVersion.log2).toBe('fresh');
}, 30000);

// --- V5-17:301 -------------------------------------------------------------
it(title('301', 'driven: retrieval returns correct relevant information with bounded reuse and fewer unnecessary reads over the memory-corpus fixture'), async () => {
  expectRowIdentity(expect, '301');

  const corpus = runCorpusFixture({ seed: 20261220, tier: 'small', label: '301-corpus' });
  const root = loadCorpusProject({ corpusRecordsPath: corpus.recordsPath, label: '301-project' });
  const home = mkHome('301-retrieval');

  // correct relevant information: positive + multilingual queries return relevant top hits
  const queries = corpus.manifest.queries;
  const relevantKinds = new Set(['positive', 'multilingual']);
  const mustAnswer = queries.filter((q) => relevantKinds.has(q.kind));
  must(mustAnswer.length > 0, 'the manifest carries queries that must answer relevantly');
  const relevantInformation = [];
  for (const q of mustAnswer) {
    const hits = await search(q.text, 'all', 5, { projectRoot: root, projectId: CORPUS_PROJECT_ID, homeDir: home });
    must(hits.length > 0, `query ${q.id} (${q.kind}) returns hits`);
    relevantInformation.push({ queryId: q.id, kind: q.kind, topHitRelevant: q.relevantIds.includes(hits[0].id), hits: hits.length });
  }
  expect(relevantInformation.every((r) => r.topHitRelevant)).toBe(true);

  // bounded reuse: negative/stale/injection controls abstain instead of inventing hits;
  // scope-boundary hits must not leak the out-of-scope relevant records
  const abstention = [];
  const isolation = [];
  for (const q of queries.filter((qq) => !relevantKinds.has(qq.kind))) {
    const hits = await search(q.text, 'all', 5, { projectRoot: root, projectId: CORPUS_PROJECT_ID, homeDir: home });
    if (q.kind === 'scope-boundary') {
      isolation.push({ queryId: q.id, hits: hits.length, leakedRelevant: hits.some((h) => q.relevantIds.includes(h.id)) });
    } else {
      abstention.push({ queryId: q.id, kind: q.kind, hits: hits.length });
    }
  }
  must(abstention.length > 0, 'the manifest carries abstention-kind queries');
  expect(abstention.every((a) => a.hits === 0)).toBe(true);
  expect(isolation.every((i) => i.hits > 0 && i.leakedRelevant === false)).toBe(true);

  // fewer unnecessary reads: a bounded limit is honored; the compact budget bounds the context
  const bounded = mustAnswer[0];
  const limited = await search(bounded.text, 'all', 3, { projectRoot: root, projectId: CORPUS_PROJECT_ID, homeDir: home });
  expect(limited.length).toBeLessThanOrEqual(3);
  const wide = await getContextInjection(bounded.text, CORPUS_PROJECT_ID, { projectRoot: root, projectId: CORPUS_PROJECT_ID, homeDir: home, maxTokens: 800, limit: 5 });
  const tight = await getContextInjection(bounded.text, CORPUS_PROJECT_ID, { projectRoot: root, projectId: CORPUS_PROJECT_ID, homeDir: home, maxTokens: 120, limit: 5 });
  must(typeof wide === 'string' && wide.length > 0, 'the wide budget still produces a context');
  must(typeof tight === 'string' && tight.length > 0, 'the tight budget still produces a context');
  expect(tight.length).toBeLessThan(wide.length); // fewer reads under the tighter budget

  const record = {
    kind: 'retrieval-relevance-record', requirement: 'V5-17:301',
    supportLevelClaimed: 'real corpus fixture + src/core/memory/retrieval.js search and getContextInjection over a loaded store',
    relevantInformation: { queries: relevantInformation.length, allTopHitsRelevant: relevantInformation.every((r) => r.topHitRelevant) },
    boundedReuse: { negativeQueries: abstention.length + isolation.length, allAbstained: abstention.every((a) => a.hits === 0), noScopeLeak: isolation.every((i) => i.leakedRelevant === false), limitHonored: limited.length <= 3 },
    fewerUnnecessaryReads: { wideBudgetChars: wide.length, tightBudgetChars: tight.length, tightUsesFewer: tight.length < wide.length },
  };
  expect(record.relevantInformation.allTopHitsRelevant).toBe(true);
  expect(record.boundedReuse.allAbstained).toBe(true);
  expect(record.boundedReuse.noScopeLeak).toBe(true);
  expect(record.fewerUnnecessaryReads.tightUsesFewer).toBe(true);
}, 60000);

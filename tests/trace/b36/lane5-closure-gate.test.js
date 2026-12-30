// @test-size medium — honest resource profile: five real mission-closure drives (recordPrompt ->
// graph apply -> recordEvidence -> plan mutations/jobs -> closureCheck ladder), one controller
// lease per owner row, real store events. No spawns heavier than git in temp roots.
// Cases: 5.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { candidateOf, producerOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { appendEvent, readEventsOfKinds } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController, releaseController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import {
  confirmMutation,
  decisionValidity,
  endJob,
  intendMutation,
  readPlan,
  recordDecision,
  reconcile,
  recordRelease,
  setPlan,
  startJob,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import {
  boundRunEvidence,
  digest,
  expectRowIdentity,
  gitifyMissionRoot,
  loadGraph,
  missionCleanRoots,
  missionFeed,
  missionSetup,
  persistGraph,
  sentenceOf,
} from './lane5-helpers.mjs';

// Every drive works on one throwaway mission root per case; cleanRoots releases them all.
afterAll(() => { missionCleanRoots(); });

const closure = (ctx) => closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1' });
const release = (rep) => ({
  code: rep.release?.code ?? null,
  missing: rep.release?.missing ?? null,
  unreceipted: rep.release?.unreceipted ?? null,
});

describe('b36 lane 5 — obligation/closure closure-gate rows (V5-10:002/061/068/099/129)', () => {
  it('[V5-10:002] "Your task is to close only when every applicable requirement has authentic current proof and correctly distinguish implementation, package, registry, and consumer evidence." — the real closureCheck climbs the four evidence tiers and refuses unauthentic or non-current proof', { timeout: 60_000 }, async () => {
    expectRowIdentity('002');
    expect(expect.getState().currentTestName, 'V5-10:002 the it() title carries the exact master sentence').toContain(sentenceOf('002'));
    const ctx = await missionSetup('s1');
    gitifyMissionRoot(ctx.projectRoot, { file: 'src/totals.js', content: 'export const round = (n) => Math.round(n);\n' });
    const totals = path.join(ctx.projectRoot, 'src/totals.js');
    await missionFeed(ctx, 'Fix the rounding bug in src/totals.js, then npm publish v1.0.1 and prove it with a consumer install test in a scratch project.');
    await setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'fix totals and ship v1.0.1', sessionKey: 's1' });
    const g = await loadGraph(ctx);
    const acId = Object.values(g.state.acs)[0]?.id;
    expect(acId, 'V5-10:002 the master produced one task with an acceptance criterion to prove').toBeTruthy();

    // Authenticity tooth A — an unbound receipt is a claim, never proof: the closure gate refuses.
    g.recordEvidence(acId, { kind: 'receipt', ref: 'all green, checked by hand' });
    await persistGraph(g, ctx);
    const rep0 = await closure(ctx);
    expect(rep0.verdict, 'V5-10:002 an unbound receipt does not make the mission closable').toBe('not-closable');
    expect(rep0.unverified, 'V5-10:002 the unbound receipt is refused as receipt-without-run-proof').toContainEqual({ id: 'R-1', reason: 'receipt-without-run-proof' });
    expect(rep0.items.join('\n'), 'V5-10:002 the refusal names the binding work (files, job, run ref or verify sha)').toContain('receipt evidence carries no run provenance');

    // Tier 1 — implementation evidence: a real run bound with exit code + per-file hashes.
    const g1 = await loadGraph(ctx);
    expect(g1.recordEvidence(acId, boundRunEvidence({ ref: 'vitest run tests/totals.test.js', files: ['src/totals.js'] })), 'V5-10:002 the bound run verifies the AC').toBe(true);
    await persistGraph(g1, ctx);
    const rep1 = await closure(ctx);
    expect(rep1.requirements, 'V5-10:002 implementation evidence satisfies the requirement (1/1)').toEqual({ total: 1, satisfied: 1 });
    expect(release(rep1).code, 'V5-10:002 the publish obligation gates closure on the PACKAGE tier next (no publish receipt)').toBe('release-receipt-missing');

    // Tier 2 — package proof: a publish intent becomes proof only through a recorded receipt.
    await intendMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'pub-1', action: 'npm publish', target: '@t/pkg@1.0.1', sessionKey: 's1' });
    const rep2a = await closure(ctx);
    expect(release(rep2a).unreceipted, 'V5-10:002 an unreceipted publish intent is named, not assumed done').toBe('pub-1');
    expect(rep2a.openIntents, 'V5-10:002 the publish intent stays open until its receipt lands').toContainEqual({ id: 'pub-1', action: 'npm publish', target: '@t/pkg@1.0.1' });
    await confirmMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'pub-1', outcome: 'success', ref: 'npm publish @t/pkg@1.0.1', sessionKey: 's1' });
    const rep2b = await closure(ctx);
    expect(release(rep2b), 'V5-10:002 the publish receipt is package proof only — the REGISTRY tier is still missing').toEqual({ code: 'release-registry-proof-missing', missing: ['registry'], unreceipted: null });

    // Tier 3 — registry proof: the post-publish verify ref, recorded on the release.
    await recordRelease({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, version: '1.0.1', candidate: 'cand-x', verifiedRef: 'npm view @t/pkg@1.0.1 version', sessionKey: 's1' });
    const rep3 = await closure(ctx);
    expect(release(rep3), 'V5-10:002 registry proof recorded — the CONSUMER tier is still missing').toEqual({ code: 'release-consumer-proof-missing', missing: ['consumer'], unreceipted: null });

    // Tier 4 — consumer proof: the install/update test ref closes the ladder...
    await recordRelease({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, version: '1.0.1', candidate: 'cand-x', consumerRef: 'consumer install-test ok in scratch', sessionKey: 's1' });
    const rep4 = await closure(ctx);
    expect(rep4.release ?? null, 'V5-10:002 all four evidence tiers recorded — the release ladder clears').toBeNull();
    expect(rep4.verdict, 'V5-10:002 authentic current proof through all four tiers makes the mission closable').toBe('closable');

    // Authenticity tooth B — proof stops being current when the proven file drifts...
    fs.writeFileSync(totals, 'export const round = (n) => Math.round(n) + 1;\n');
    const rep5 = await closure(ctx);
    expect(rep5.verdict, 'V5-10:002 stale proof reopens the mission').toBe('not-closable');
    expect(rep5.stale, 'V5-10:002 the drifted file is named in the stale entry with its reason').toContainEqual({ id: 'R-1', files: ['src/totals.js'], reason: 'candidate-changed' });
    // ...and restoring the exact bytes makes the proof current again.
    fs.writeFileSync(totals, 'export const round = (n) => Math.round(n);\n');
    const rep6 = await closure(ctx);
    expect(rep6.verdict, 'V5-10:002 with the proven bytes restored the mission closes again').toBe('closable');
  });

  it('[V5-10:061] "[Implement Receipt provenance] Establish the current implementation and expected effect of trusted job, attempt, owner, and executed scope." — trusted jobs, attempt counting, owner/scope/candidate mismatch teeth, and candidate-scoped run-ref binding', { timeout: 60_000 }, async () => {
    expectRowIdentity('061');
    expect(expect.getState().currentTestName, 'V5-10:061 the it() title carries the exact master sentence').toContain('[Implement Receipt provenance]');
    const ctx = await missionSetup('s1');
    gitifyMissionRoot(ctx.projectRoot);
    // Four distinct obligations so each receipt-binding case proves its own requirement.
    await missionFeed(ctx, 'Run the totals suite. Wire the export job. Verify the binding path. Document the replay guard.');
    await setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'trusted job receipts end to end', sessionKey: 's1' });
    const g0 = await loadGraph(ctx);
    const acIds = Object.values(g0.state.acs).map((a) => a.id).sort();
    expect(acIds.length, 'V5-10:061 the four-sentence master yields four acceptance criteria (one per receipt-binding case)').toBe(4);

    // Trusted attempt: the first start is attempt 1; a duplicate same-id start is refused (never a
    // silent duplicate worker); the attempt number rises with recorded failure history.
    const j1 = await startJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-1', kind: 'test', owner: 's1', command: 'vitest run tests/a.test.js', scope: 'src/a.js', sessionKey: 's1' });
    expect(j1, 'V5-10:061 the first job start records attempt 1').toMatchObject({ ok: true, attempt: 1 });
    const dup = await startJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-1', kind: 'test', owner: 's1', command: 'vitest run tests/a.test.js', sessionKey: 's1' });
    expect(dup, 'V5-10:061 a duplicate job id is refused, not silently restarted').toMatchObject({ ok: false, reason: 'duplicate-job-id' });
    await endJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-1', outcome: 'failure', owner: 's1', command: 'vitest run tests/a.test.js', sessionKey: 's1' });
    const j2 = await startJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-2', kind: 'test', owner: 's1', command: 'vitest run tests/a.test.js', sessionKey: 's1' });
    expect(j2.attempt, 'V5-10:061 the next start after a recorded failure carries attempt 2').toBe(2);

    // Owner + executed scope teeth: a clean end succeeds; a disagreeing owner or scope is recorded
    // as a FAILURE with the {requested, executed} mismatch — never accepted silently.
    const clean = await endJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-2', outcome: 'success', owner: 's1', command: 'vitest run tests/a.test.js', sessionKey: 's1' });
    expect(clean, 'V5-10:061 a clean end (matching owner/command) is accepted').toMatchObject({ ok: true });
    expect(readPlan(ctx.projectRoot, ctx.missionId).jobs.find((j) => j.jobId === 'job-2')?.status, 'V5-10:061 the clean end folds as success in canonical state').toBe('success');
    await startJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-3', kind: 'test', owner: 's1', command: 'vitest run tests/a.test.js', sessionKey: 's1' });
    const ownerBad = await endJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-3', outcome: 'success', owner: 's2', command: 'vitest run tests/a.test.js', sessionKey: 's1' });
    expect(ownerBad, 'V5-10:061 a foreign owner turns the end into a recorded failure with the mismatch').toMatchObject({ ok: true, outcome: 'failure', ownerMismatch: { requested: 's1', executed: 's2' } });
    await startJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-4', kind: 'test', owner: 's1', command: 'vitest run tests/a.test.js', scope: 'src/a.js', sessionKey: 's1' });
    const scopeBad = await endJob({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, jobId: 'job-4', outcome: 'success', owner: 's1', command: 'vitest run tests/a.test.js', scope: 'src/elsewhere.js', sessionKey: 's1' });
    expect(scopeBad, 'V5-10:061 an executed scope outside the started scope is recorded, not accepted').toMatchObject({ ok: true, outcome: 'failure', scopeMismatch: { requested: 'src/a.js', executed: 'src/elsewhere.js' } });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.jobs.find((j) => j.jobId === 'job-3')?.status, 'V5-10:061 the canonical job state holds the mismatch as a failure').toBe('failure');

    // Receipt binding through jobs: a receipt bound to a RECORDED job verifies (R-1); a ghost job id
    // is a ghost, not provenance (R-2 refused).
    const g = await loadGraph(ctx);
    expect(g.recordEvidence(acIds[0], { kind: 'receipt', ref: 'job-2 completed the totals suite', jobId: 'job-2' }), 'V5-10:061 a receipt bound to a trusted recorded job is accepted').toBe(true);
    expect(g.recordEvidence(acIds[1], { kind: 'receipt', ref: 'job ghost-job ran clean', jobId: 'ghost-job' }), 'V5-10:061 the ghost-job receipt is recorded (the claim exists)').toBe(true);
    await persistGraph(g, ctx);
    let rep = await closure(ctx);
    expect(rep.audit.find((a) => a.id === 'R-1')?.outcome, 'V5-10:061 the trusted-job receipt establishes its requirement').toBe('satisfied');
    expect(rep.unverified, 'V5-10:061 the ghost-job receipt leaves its requirement unverified').toContainEqual({ id: 'R-2', reason: 'receipt-without-run-proof' });

    // Run-ref binding is candidate-scoped: a journaled verify.run on an OLDER candidate never proves
    // the current one (R-3 refused)...
    await appendEvent(ctx.projectRoot, ctx.missionId, { kind: 'verify.run', data: { status: 'passed', command: 'vitest run tests/binding.test.js', candidate: { head: `${'0'.repeat(11)}a`, dirtySha: 'stale-dirty' } } });
    const g2 = await loadGraph(ctx);
    expect(g2.recordEvidence(acIds[2], { kind: 'receipt', ref: 'vitest run tests/binding.test.js' }), 'V5-10:061 the old-candidate run-ref receipt is recorded (the claim exists)').toBe(true);
    await persistGraph(g2, ctx);
    rep = await closure(ctx);
    expect(rep.unverified, 'V5-10:061 the old-candidate run ref does not prove the current candidate').toContainEqual({ id: 'R-3', reason: 'receipt-without-run-proof' });
    // ...while the same command journaled on the CURRENT candidate binds the bare ref (R-4 satisfied).
    await appendEvent(ctx.projectRoot, ctx.missionId, { kind: 'verify.run', data: { status: 'passed', command: 'vitest run tests/document.test.js', candidate: candidateOf(ctx.projectRoot) } });
    const g3 = await loadGraph(ctx);
    expect(g3.recordEvidence(acIds[3], { kind: 'receipt', ref: 'vitest run tests/document.test.js' }), 'V5-10:061 the current-candidate journaled run ref is recorded').toBe(true);
    await persistGraph(g3, ctx);
    rep = await closure(ctx);
    expect(rep.audit.find((a) => a.id === 'R-4')?.outcome, 'V5-10:061 the current-candidate run ref resolves through the real journal and establishes its requirement').toBe('satisfied');
    expect(rep.unverified.filter((u) => u.reason === 'receipt-without-run-proof').map((u) => u.id), 'V5-10:061 exactly the two unbound receipts stay refused').toEqual(['R-2', 'R-3']);
  });

  it('[V5-10:068] "Keep the owner of receipt provenance responsible for canonical state and permit other roles to contribute scoped evidence." — the lease holder owns canonical receipts; another session contributes scoped evidence without touching them', { timeout: 60_000 }, async () => {
    expectRowIdentity('068');
    expect(expect.getState().currentTestName, 'V5-10:068 the it() title carries the exact master sentence').toContain(sentenceOf('068'));
    const ctx = await missionSetup('s1');
    gitifyMissionRoot(ctx.projectRoot);
    await missionFeed(ctx, 'Publish the totals fix: npm publish v0.2.0 after the suite is green.');
    await setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'owner-owned receipt provenance', sessionKey: 's1' });

    // The owner (s1) takes the controller lease; canonical plan writes belong to it.
    const lease = await acquireController({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1', ttlMs: 120_000 });
    expect(lease, 'V5-10:068 the owner session acquires the controller lease').toMatchObject({ ok: true });
    const foreign = await intendMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'pub-9', action: 'npm publish', target: '@t/pkg@0.2.0', sessionKey: 's2' });
    expect(foreign.ok, 'V5-10:068 a non-owner session cannot write the canonical receipt state').toBe(false);
    expect(foreign.controllerHeld, 'V5-10:068 the refusal names the held controller (owner stays responsible)').toBe(true);
    const holderIntent = await intendMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'pub-9', action: 'npm publish', target: '@t/pkg@0.2.0', sessionKey: 's1' });
    expect(holderIntent, 'V5-10:068 the lease holder records the publish intent').toMatchObject({ ok: true });
    const holderReceipt = await confirmMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'pub-9', outcome: 'success', ref: 'npm publish @t/pkg@0.2.0', sessionKey: 's1' });
    expect(holderReceipt, 'V5-10:068 the lease holder records the canonical publish receipt').toMatchObject({ ok: true });

    // Canonical receipts are byte-stable while other roles contribute SCOPED evidence.
    const before = readPlan(ctx.projectRoot, ctx.missionId);
    const canonicalDigest = digest({ mutations: before.mutations, releases: before.releases, decisions: before.decisions });
    const g = await loadGraph(ctx);
    const acId = Object.values(g.state.acs)[0]?.id;
    const s2Producer = producerOf({ sessionKey: 's2' });
    expect(g.recordEvidence(acId, boundRunEvidence({ ref: 'vitest run tests/contrib.test.js', files: ['src/a.js'], producer: s2Producer })), 'V5-10:068 the other role’s scoped run evidence is accepted into the shared graph').toBe(true);
    await persistGraph(g, ctx);
    const g2 = await loadGraph(ctx);
    const ev = Object.values(g2.state.acs).flatMap((a) => a.evidence ?? []).find((e) => e.ref === 'vitest run tests/contrib.test.js');
    expect(ev?.evidenceOwner, 'V5-10:068 the contributed evidence keeps its own owner stamp (the s2 session digest)').toBe(s2Producer.session);
    expect(ev?.producer, 'V5-10:068 the contributed evidence carries the full s2 producer record').toEqual(s2Producer);
    const after = readPlan(ctx.projectRoot, ctx.missionId);
    expect(digest({ mutations: after.mutations, releases: after.releases, decisions: after.decisions }), 'V5-10:068 scoped contributions leave the canonical receipts byte-identical').toBe(canonicalDigest);

    // A receipt minted under another mission is refused, and the diagnostic keeps the producer.
    const g3 = await loadGraph(ctx);
    expect(g3.recordEvidence(acId, { kind: 'receipt', ref: 'foreign mission receipt', missionId: 'M-not-this-mission', producer: s2Producer }), 'V5-10:068 a foreign-mission receipt is refused').toBe(false);
    expect(g3.lastRejection, 'V5-10:068 the refusal reason is foreign-mission').toBe('foreign-mission');
    await persistGraph(g3, ctx);
    const rejects = readEventsOfKinds(ctx.projectRoot, ctx.missionId, ['ac.reject']);
    const lastReject = rejects.at(-1)?.data?.rejection;
    expect(lastReject?.reason, 'V5-10:068 the ac.reject diagnostic names the foreign-mission reason').toBe('foreign-mission');
    expect(lastReject?.producer, 'V5-10:068 the rejection diagnostic keeps the producer that attempted the record').toBeTruthy();
    await releaseController({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1', generation: lease.generation });
  });

  it('[V5-10:099] "Keep the owner of replay and uncertainty responsible for canonical state and permit other roles to contribute scoped evidence." — stale replays are refused, uncertainty stays open with never-replay-blind guidance, and only the owner confirms', { timeout: 60_000 }, async () => {
    expectRowIdentity('099');
    expect(expect.getState().currentTestName, 'V5-10:099 the it() title carries the exact master sentence').toContain(sentenceOf('099'));
    const ctx = await missionSetup('s1');
    const { git } = gitifyMissionRoot(ctx.projectRoot, { file: 'src/replay.js', content: 'export const r = 1;\n' });
    await missionFeed(ctx, 'Fix the replay guard in src/replay.js and keep the tag step honest.');
    await setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'replay and uncertainty ownership', sessionKey: 's1' });

    // Fresh bound proof, then drift: the replay of the same check WITHOUT a real run is refused...
    const g = await loadGraph(ctx);
    const acId = Object.values(g.state.acs)[0]?.id;
    expect(g.recordEvidence(acId, boundRunEvidence({ ref: 'vitest run tests/replay.test.js', files: ['src/replay.js'] })), 'V5-10:099 the fresh bound run verifies the AC').toBe(true);
    await persistGraph(g, ctx);
    fs.writeFileSync(path.join(ctx.projectRoot, 'src/replay.js'), 'export const r = 2;\n');
    const g2 = await loadGraph(ctx);
    expect(g2.recordEvidence(acId, { kind: 'test', ref: 'vitest run tests/replay.test.js' }), 'V5-10:099 the bare replay after drift is refused').toBe(false);
    expect(g2.lastRejection, 'V5-10:099 the refusal reason is replayed-stale-evidence').toBe('replayed-stale-evidence');
    // ...while a check actually re-executed now (run binding) is fresh proof for the current bytes.
    expect(g2.recordEvidence(acId, boundRunEvidence({ ref: 'vitest run tests/replay.test.js', files: ['src/replay.js'] })), 'V5-10:099 the honest re-run after drift is accepted as fresh proof').toBe(true);
    await persistGraph(g2, ctx);
    const g3 = await loadGraph(ctx);
    const evs = Object.values(g3.state.acs).flatMap((a) => a.evidence ?? []).filter((e) => e.ref === 'vitest run tests/replay.test.js');
    expect(evs.length, 'V5-10:099 both the original and the fresh re-run records are kept (replay refusal never erases history)').toBe(2);

    // Uncertainty: an unreceipted side effect keeps the canonical state UNKNOWN, reconcile names it
    // with never-replay-blind guidance, and only the owner session may turn it into a receipt.
    const lease = await acquireController({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1', ttlMs: 120_000 });
    expect(lease, 'V5-10:099 the owner session holds the lease over the uncertain state').toMatchObject({ ok: true });
    await intendMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'tag-1', action: 'git tag v9.9.9', target: 'v9.9.9', sessionKey: 's1' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.mutations.find((m) => m.id === 'tag-1')?.status, 'V5-10:099 the unreceipted intent stays unknown in canonical state').toBe('unknown');
    const rec = reconcile(st, { head: git(['rev-parse', 'HEAD']) });
    expect(rec.mismatches.join('\n'), 'V5-10:099 reconcile names the uncertain mutation').toContain('mutation tag-1 (git tag v9.9.9) has an intent but no receipt');
    expect(rec.actions.join('\n'), 'V5-10:099 reconcile advises confirmMutation with never-replay-blind').toContain('run ukit mission plan receipt tag-1 success|absent — never replay blindly');
    const s2Write = await intendMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'tag-2', action: 'git tag v9.9.9', target: 'v9.9.9', sessionKey: 's2' });
    expect(s2Write.ok, 'V5-10:099 a non-owner session cannot touch the uncertain mutation state').toBe(false);
    expect(s2Write.controllerHeld, 'V5-10:099 the uncertainty stays with the owner session').toBe(true);
    const g4 = await loadGraph(ctx);
    const acId4 = Object.values(g4.state.acs)[0]?.id;
    expect(g4.recordEvidence(acId4, boundRunEvidence({ ref: 'vitest run tests/scoped-s2.test.js', files: ['src/replay.js'], producer: producerOf({ sessionKey: 's2' }) })), 'V5-10:099 the other role still contributes scoped evidence to the shared graph').toBe(true);
    await persistGraph(g4, ctx);
    const ownerConfirm = await confirmMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'tag-1', outcome: 'absent', ref: 'git tag -l v9.9.9 -> not found', sessionKey: 's1' });
    expect(ownerConfirm, 'V5-10:099 the owner session records the reconciled receipt (absent) and closes the uncertainty').toMatchObject({ ok: true });
    const stAfter = readPlan(ctx.projectRoot, ctx.missionId);
    expect(stAfter.mutations.find((m) => m.id === 'tag-1')?.status, 'V5-10:099 the canonical mutation state now carries the owner receipt').toBe('absent');
    await releaseController({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1', generation: lease.generation });
  });

  it('[V5-10:129] "Keep the owner of review disposition responsible for canonical state and permit other roles to contribute scoped evidence." — the canonical decision binds the task revision, steering invalidates it, and scoped review evidence never rewrites it', { timeout: 60_000 }, async () => {
    expectRowIdentity('129');
    expect(expect.getState().currentTestName, 'V5-10:129 the it() title carries the exact master sentence').toContain(sentenceOf('129'));
    const ctx = await missionSetup('s1');
    gitifyMissionRoot(ctx.projectRoot, { file: 'src/review.js', content: 'export const gate = 1;\n' });
    await missionFeed(ctx, 'Fix the review gate in src/review.js.');
    await setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'review disposition ownership', sessionKey: 's1' });

    // The owner records the canonical decision bound to the CURRENT task revision...
    const g0 = await loadGraph(ctx);
    const t1 = Object.values(g0.state.tasks)[0];
    const d1 = await recordDecision({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'D-1', decision: 'adopt the single-gate review path', taskId: t1.id, sessionKey: 's1' });
    expect(d1, 'V5-10:129 the owner records the canonical review decision').toMatchObject({ ok: true });
    let validity = await decisionValidity({ projectRoot: ctx.projectRoot, missionId: ctx.missionId });
    expect(validity.find((d) => d.id === 'D-1'), 'V5-10:129 the decision is valid for the revision it was recorded on').toMatchObject({ valid: true, reasons: [] });

    // ...accepted steering bumps the task revision and the decision goes stale ('task-revised')...
    await missionFeed(ctx, 'Also fix the double-gate regression in src/review.js.');
    validity = await decisionValidity({ projectRoot: ctx.projectRoot, missionId: ctx.missionId });
    expect(validity.find((d) => d.id === 'D-1')?.valid, 'V5-10:129 after steering the old decision is no longer valid').toBe(false);
    expect(validity.find((d) => d.id === 'D-1')?.reasons, 'V5-10:129 the invalidity names task-revised').toContain('task-revised');
    // ...and the owner re-decides on the new revision.
    await recordDecision({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'D-2', decision: 're-decide on revision 2: keep the single gate, add the regression case', taskId: t1.id, sessionKey: 's1' });
    validity = await decisionValidity({ projectRoot: ctx.projectRoot, missionId: ctx.missionId });
    expect(validity.find((d) => d.id === 'D-2'), 'V5-10:129 the re-decided disposition is valid on the new revision').toMatchObject({ valid: true, reasons: [] });

    // Other roles contribute scoped review evidence (accepted, own owner stamp) but cannot rewrite
    // the canonical decision state — the owner lease guards it, and the digest proves stability.
    const lease = await acquireController({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1', ttlMs: 120_000 });
    const before = readPlan(ctx.projectRoot, ctx.missionId);
    const canonicalDigest = digest({ decisions: before.decisions });
    const g = await loadGraph(ctx);
    const acId = Object.values(g.state.acs)[0]?.id;
    const s2Producer = producerOf({ sessionKey: 's2' });
    expect(g.recordEvidence(acId, { kind: 'review', ref: 'independent review of the gate fix (s2 scope)', producer: s2Producer }), 'V5-10:129 the other role’s scoped review evidence is accepted').toBe(true);
    await persistGraph(g, ctx);
    const g2 = await loadGraph(ctx);
    const reviewEv = Object.values(g2.state.acs).flatMap((a) => a.evidence ?? []).find((e) => e.ref === 'independent review of the gate fix (s2 scope)');
    expect(reviewEv?.kind, 'V5-10:129 the contributed review evidence is recorded as review kind').toBe('review');
    expect(reviewEv?.evidenceOwner, 'V5-10:129 it keeps the s2 owner stamp').toBe(s2Producer.session);
    const s2Decision = await recordDecision({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'D-3', decision: 's2 tries to override the disposition', taskId: t1.id, sessionKey: 's2' });
    expect(s2Decision.ok, 'V5-10:129 a non-owner session cannot write the canonical decision state').toBe(false);
    expect(s2Decision.controllerHeld, 'V5-10:129 the refusal names the owner-held controller').toBe(true);
    const after = readPlan(ctx.projectRoot, ctx.missionId);
    expect(digest({ decisions: after.decisions }), 'V5-10:129 the canonical decision state is byte-identical under scoped contributions').toBe(canonicalDigest);
    await releaseController({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 's1', generation: lease.generation });
  });
});

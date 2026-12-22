// lane4-installed-delivery-a.test.js — b45 LANE 4 file A (rows 1-10: V5-02 installed delivery time).
// MEASURE class closure: every row drives REAL measured surfaces (npm pack -> installed copy ->
// temp-HOME installed-consumer delivery children, the real speed-compare gates) and asserts every
// operative clause of its master sentence on the recorded/measured output. Numbers come from the
// real runs on this host; nothing is invented and unmeasured values stay open with prerequisites.
// Grammar: exactly one driving it() per row.
import { it, after } from '../nodeTestCompat.mjs';
import * as H from './helpers-lane4.js';

const { must, assertSentence, rowTitle, SENTENCES, expectRowIdentity, expectGapTie } = H;
const FILE = 'tests/trace/b45/lane4-installed-delivery-a.test.js';

const T423 = 'driven: real npm pack -> installed copy -> temp-HOME gate-delivery children composed through the real speed-compare gates — the recorded task record correlates all 20 lane requirement ids, the lane task id + entry, the measured Goal, the candidate operationRef and accepted terminal evidence with real observed numbers';
const T426 = 'driven: a real node --test final-verifier child run against the integrated packed artifact (the installed gate module inside the extracted tarball), timed, plus the complete measured comparison record';
const T427 = 'driven: the recorded Vietnamese outcome composed from the real gate results — verified closure with the real measured medians when the comparison record is complete, and the exact named prerequisite when a gate stays open';
const T428 = 'driven: the real candidate identity (sha256 of the packed tarball), the real host id, the named workload inputs and the real terminal results (gate verdict + verifier status) recorded on the comparison';
const T429 = 'driven: the recorded provenance commit re-checked against git rev-parse HEAD plus the compatible scope check (byte-identical installed gate at that commit, same warm cache mode)';
const T430 = 'driven: the dependent surfaces (installed gate children, final verifier, installed collector, owner-turn counters) verified really-run before the comparison record was composed (timestamp ordering)';
const T431 = 'driven: the discriminating negatives — the identical drive over a copy with the gate module removed must fail, an unverified candidate must be refused as not-accepted, and modeled numbers must lose the approach choice';
const T433 = 'driven: the refusal surfaces of the real gate module — a claim without a baseline stays open with its prerequisite, a one-sided row stays UNKNOWN (never 0), an empty sample set is unobserved, and a modeled faster option loses with named reasons';
const T434 = 'driven: live observation vs controlled replay — a fresh real rerun of the installed delivery child is reproduced (or honestly deviates) against the earlier recorded samples, while a different-host rerun is refused';
const T436 = 'driven: the explicit boundary fields on both measured records (real host id incl. platform, warm cache mode, named config, task authorizations, release criteria) plus the real cross-mode refusal';

it(rowTitle('V5-02:423', SENTENCES['V5-02:423'], T423), { timeout: 300_000 }, async () => {
  const item = 'V5-02:423';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T423);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  const tr = g.taskRecord;
  must(Array.isArray(tr.requirementIds) && tr.requirementIds.length === 20 && tr.requirementIds.includes(item), `the record must correlate the lane requirement ids (got ${tr.requirementIds.length})`);
  must(tr.task && tr.task.id === 'b45-lane4' && String(tr.task.entry).includes('lane4'), `the task must be correlated with its real entry (got ${JSON.stringify(tr.task)})`);
  must(typeof tr.goal === 'string' && tr.goal.includes('installed delivery time'), `the Goal must be the real measured goal (got ${JSON.stringify(tr.goal)})`);
  must(tr.operationRef === 'op:b45-lane4-gate-installed', `the operation must be the observed candidate operation (got ${tr.operationRef})`);
  must(Array.isArray(tr.terminalEvidence) && tr.terminalEvidence.length >= 3 && tr.terminalEvidence.every((e) => e.ok === true && e.ref), 'accepted terminal evidence must be present for every correlated surface');
  must(tr.terminalEvidence[0].observed.medianMs === g.medians.sourceMs && tr.terminalEvidence[1].observed.medianMs === g.medians.installedMs, `the correlated evidence must carry the real measured medians (got ${JSON.stringify({ src: tr.terminalEvidence[0].observed.medianMs, inst: tr.terminalEvidence[1].observed.medianMs })})`);
  must(tr.terminalEvidence[2].observed.ownerTurnsRecorded === 2, 'the owner-turn evidence must carry the real measured count');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, taskRecord: tr, claim: g.claim, medians: g.medians, recordComplete: g.record.complete });
});

it(rowTitle('V5-02:426', SENTENCES['V5-02:426'], T426), { timeout: 300_000 }, async () => {
  const item = 'V5-02:426';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T426);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  const vf = g.inst.finalVerifier;
  must(vf.status === 0, `the applicable final verifier must pass against the integrated artifact (exit ${vf.status})`);
  must(Number.isFinite(vf.wallMs) && vf.wallMs > 0, `the verifier run must be timed for real (${vf.wallMs} ms)`);
  must(vf.passLine === '# pass 1', `the verifier output must really assert the installed module (got ${vf.passLine})`);
  must(g.record.complete === true && g.record.kind === 'measured-comparison-record', 'the integrated comparison record must be complete on all three measured gates');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, finalVerifier: { status: vf.status, wallMs: vf.wallMs }, record: g.record, claim: g.claim });
});

it(rowTitle('V5-02:427', SENTENCES['V5-02:427'], T427), { timeout: 300_000 }, async () => {
  const item = 'V5-02:427';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T427);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.outcome.complete === true, 'closure may only be claimed when the measured comparison record is complete');
  must(g.outcome.closureVi.includes('Đã xác minh'), `the Vietnamese outcome must identify verified closure (got ${g.outcome.closureVi.slice(0, 80)})`);
  must(g.outcome.closureVi.includes(`${g.medians.installedMs} ms`) && g.outcome.closureVi.includes(`${g.medians.sourceMs} ms`), 'the closure outcome must carry the real measured delivery times');
  must(g.outcome.closureVi.includes('Không còn phụ thuộc mở'), 'the closure outcome must state that no dependency remains');
  must(g.outcome.openVi.startsWith('Chưa đủ bằng chứng — còn phụ thuộc chính xác:') && g.outcome.openVi.includes(g.open.claim.prerequisite), `the open path must name the precise remaining dependency (got ${g.outcome.openVi.slice(0, 100)})`);
  must(g.open.claim.status === 'open', 'the unbaselined claim must really be the open one');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, outcome: { closureVi: g.outcome.closureVi, openVi: g.outcome.openVi, complete: g.outcome.complete }, medians: g.medians });
});

it(rowTitle('V5-02:428', SENTENCES['V5-02:428'], T428), { timeout: 300_000 }, async () => {
  const item = 'V5-02:428';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T428);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(/^[0-9a-f]{64}$/.test(g.inst.tgzSha), `the actual candidate must be the real tarball sha256 (got ${g.inst.tgzSha})`);
  must(g.host === H.HOST_ID && g.host.includes(process.platform), `the real host/environment must be captured (got ${g.host})`);
  must(typeof g.config === 'string' && g.config.includes('samples=3') && g.config.includes('home=temp'), `the environment configuration must be captured (got ${g.config})`);
  must(g.workload.inputFixture.includes('32KiB') && Array.isArray(g.workload.outputObligations) && g.workload.outputObligations.length >= 2, 'the real inputs (fixture + obligations) must be captured');
  must(g.samples.installedMs.length === 3 && g.samples.sourceMs.length === 3 && [...g.samples.installedMs, ...g.samples.sourceMs].every((x) => Number.isFinite(x) && x > 0), `the inputs must include the real measured samples (got ${JSON.stringify(g.samples)})`);
  must(['faster', 'slower', 'equal'].includes(g.claim.verdict) && g.record.complete === true && g.inst.finalVerifier.status === 0, `the terminal result must be captured (verdict ${g.claim.verdict}, record complete ${g.record.complete})`);
  H.writeArtifact(H.artifactName(item), { item, file: FILE, candidate: g.inst.tgzSha, host: g.host, config: g.config, workload: g.workload, samples: g.samples, verdict: g.claim.verdict });
});

it(rowTitle('V5-02:429', SENTENCES['V5-02:429'], T429), { timeout: 300_000 }, async () => {
  const item = 'V5-02:429';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T429);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.commit === H.gitCommit(), `the recorded dispatch must use the actual accepted master revision (got ${g.commit})`);
  must(String(g.workload.testScope).includes('installed-vs-source gate delivery'), `the scope must name the real drive surface (got ${g.workload.testScope})`);
  must(g.inst.bytesEqual.gate === true, 'the installed artifact scope must be byte-compatible with the source at that revision');
  must(g.cacheState === 'warm', `the recovery trace must keep one cache mode (got ${g.cacheState})`);
  must(g.claim.baselineRef === 'op:b45-lane4-gate-source' && g.claim.candidateRef === 'op:b45-lane4-gate-installed', 'the end-to-end trace must reference the actual observed operations on both sides');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, commit: g.commit, testScope: g.workload.testScope, bytesEqualGate: g.inst.bytesEqual.gate, refs: [g.claim.baselineRef, g.claim.candidateRef] });
});

it(rowTitle('V5-02:430', SENTENCES['V5-02:430'], T430), { timeout: 300_000 }, async () => {
  const item = 'V5-02:430';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T430);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.inst.observed.shippedPresent === true && g.inst.observed.parityOk === true, 'the installed dependents (gate children) must be verified running before acceptance');
  must(g.inst.finalVerifier.status === 0, 'the final verifier dependent must pass before the comparison is accepted');
  must(g.counters.ownerTurnsRecorded === 2 && g.repeated.status === 'measured', 'the owner-turn counter dependent must be verified with its real counts before acceptance');
  must(g.rerunAt <= Date.parse(g.recordAt), `every dependent run must predate the composed record (rerun ${g.rerunAt} <= record ${Date.parse(g.recordAt)})`);
  must(g.record.complete === true, 'the acceptance is on the complete integrated record');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, dependents: { shippedPresent: g.inst.observed.shippedPresent, parityOk: g.inst.observed.parityOk, verifier: g.inst.finalVerifier.status, ownerTurns: g.counters.ownerTurnsRecorded }, rerunAt: g.rerunAt, recordAt: g.recordAt, complete: g.record.complete });
});

it(rowTitle('V5-02:431', SENTENCES['V5-02:431'], T431), { timeout: 300_000 }, async () => {
  const item = 'V5-02:431';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T431);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.inst.mangled.failed === true && g.inst.mangled.status !== 0, `the partially-implemented copy must fail the identical drive (got ${JSON.stringify(g.inst.mangled)})`);
  must(g.notAccepted.verdict === 'not-accepted' && g.notAccepted.reasons.length >= 1, `a candidate without accepted evidence must be refused (got ${JSON.stringify(g.notAccepted)})`);
  must(g.refusals.unprovenWhy.includes('end-to-end proof missing') && g.refusals.unprovenWhy.includes('total elapsed time not measured'), 'a partially-measured option must lose the approach choice with named reasons');
  must(g.approach.chosen !== 'modeled-faster', 'the modeled-only option must never win');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, mangled: g.inst.mangled, notAccepted: g.notAccepted, unprovenWhy: g.refusals.unprovenWhy, chosen: g.approach.chosen });
});

it(rowTitle('V5-02:433', SENTENCES['V5-02:433'], T433), { timeout: 300_000 }, async () => {
  const item = 'V5-02:433';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T433);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.open.claim.status === 'open' && g.open.claim.prerequisite === 'capture a comparable baseline for the same workload', `a claim without a baseline must stay open with its prerequisite (got ${JSON.stringify(g.open.claim)})`);
  must(g.open.row.status === 'open' && g.open.row.candidate.value === 'UNKNOWN', `the one-sided row must stay UNKNOWN, never 0 (got ${JSON.stringify(g.open.row.candidate)})`);
  must(g.refusals.unmeasuredVerdict === 'unmeasured' && g.refusals.unmeasuredReasons.includes('missing timing samples'), 'an empty sample set must be unmeasured, never presented as a time');
  must(g.refusals.varUnobserved.status === 'unobserved' && g.refusals.varUnobserved.prerequisite === 'record at least two runs', 'variability without samples must name its prerequisite');
  must(g.approach.chosen !== 'modeled-faster' && g.refusals.looksFasterButLost.includes('modeled-faster'), 'the predicted-faster option must be recorded as the loser');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, open: g.open, refusals: g.refusals });
});

it(rowTitle('V5-02:434', SENTENCES['V5-02:434'], T434), { timeout: 300_000 }, async () => {
  const item = 'V5-02:434';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T434);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.recordedAt < g.rerunAt, `the replay must be the earlier recorded run and the live observation the fresh one (recorded ${g.recordedAt} < rerun ${g.rerunAt})`);
  must(Number.isFinite(g.samples.replayMs) && g.samples.replayMs > 0, `the live rerun must be a real measured child (${g.samples.replayMs} ms)`);
  must(Number.isFinite(g.reproduce.devPct) && g.reproduce.devPct >= 0, `the replay deviation must be really computed (${g.reproduce.devPct}%)`);
  must(g.reproduce.reproduced === (g.reproduce.devPct <= 25), 'the reproduce verdict must follow the real deviation against the tolerance');
  must(g.reproduce.wrongHostReason.includes('not on the same host and configuration'), 'a replay from a different host must be refused, never mixed into the live observation');
  H.writeArtifact(H.artifactName(item), { item, file: FILE, reproduce: { devPct: g.reproduce.devPct, reproduced: g.reproduce.reproduced, recordedAt: g.recordedAt, rerunAt: g.rerunAt, replayMs: g.samples.replayMs }, wrongHostReason: g.reproduce.wrongHostReason });
});

it(rowTitle('V5-02:436', SENTENCES['V5-02:436'], T436), { timeout: 300_000 }, async () => {
  const item = 'V5-02:436';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T436);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.boundaries.host === H.HOST_ID && g.boundaries.host.includes(process.platform), `the platform boundary must be explicit (got ${g.boundaries.host})`);
  must(g.boundaries.cacheState === 'warm' && ['cold', 'warm'].includes(g.boundaries.cacheState), `the mode boundary must be named (got ${g.boundaries.cacheState})`);
  must(typeof g.boundaries.config === 'string' && g.boundaries.config.length > 0, `the configuration boundary must be explicit (got ${g.boundaries.config})`);
  must(Array.isArray(g.boundaries.authorizations) && g.boundaries.authorizations.includes('b45-lane4-drive') && Array.isArray(g.boundaries.releaseCriteria) && g.boundaries.releaseCriteria.includes('measured-on-this-host'), 'the policy coverage must be explicit (authorizations + release criteria)');
  must(g.unfairCache.verdict === 'not-comparable' && g.unfairCache.reasons.some((r) => r.includes('cache state differs (warm vs cold)')), `a cross-mode comparison must be refused (got ${JSON.stringify(g.unfairCache)})`);
  H.writeArtifact(H.artifactName(item), { item, file: FILE, boundaries: g.boundaries, unfairCache: g.unfairCache });
});

after(() => H.teardownLane4Drives());

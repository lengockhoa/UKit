// lane4-owner-schema-a.test.js — b44 LANE 4 file A (rows 1-10: V5-07 ownership / schema / evidence).
// TEST class closure: every row drives REAL sol-review + Safe Patch surfaces (temp project roots,
// real child runs, real lock files) and asserts every operative clause of its master sentence.
// Grammar: it(rowTitle('<V5-XX:NNN>', SENTENCES['<V5-XX:NNN>'], …)) — exactly one driving it() per row.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import * as H from './helpers-lane4.js';

const { must, assertSentence, rowTitle, SENTENCES, expectRowIdentity, expectGapTie } = H;
const FILE = 'tests/trace/b44/lane4-owner-schema-a.test.js';

const T068 = 'driven: real sol-review canonical-state drives over a temp project root — owner claim/activation, cross-session fencing, live-lock never robbed, exact-candidate fingerprint stability, advisor reply + evidence counters as scoped contributions';
const T080 = 'driven: the real review schemas and entry files of this repository — PLAN/FINAL verdict schemas, real entry-point files on disk, and the exact-candidate fingerprint over a real temp git repo';
const T099 = 'driven: real review-timing and applicability surfaces — live-holder fence timing under UKIT_SOL_REVIEW_LOCK_WAIT_MS, readSolReviewConfig defaults + owner override over a temp project, isSolReviewPrompt and naturalSolReviewRequest classification';
const T110 = 'driven: the real finding schema and counter identity gates — verdict/finding schema validation outcomes, duplicate and non-string counter ids rejected, exact-candidate fingerprint identity';
const T122 = 'driven: a real failing node --test child run plus the real Safe Patch post-edit gate as repository evidence — evidence accepted only with the real output, stub evidence rejected with the named prerequisite';
const T124 = 'driven: the real Safe Patch post-edit gate over a real scoped one-line edit — delta measured, audit row appended, consumed baseline never resurrected, out-of-project target refused, selection authority named';
const T129 = 'driven: real primary-closure drives — owner STOP cancellation, markSolTaskComplete closure over a temp project, solObligations wouldMiss naming the owed plan review, reviewerStatus idle';
const T160 = 'driven: real stale-candidate and targeted follow-up drives — retry-intent attempt cap + TTL expiry with the recorded recovery code, one-shot turn markers with TTL, colliding session-id fencing';
const T171 = 'driven: real missing-reviewer and bounded-recovery drives — isReviewerUnavailable/reviewerUnavailableCode over real reasons, reviewerStatus unavailable state, planApprovedFor never approving, retry intent with the recovery code';
const T190 = 'driven: real authority/independence drives — adapterCapabilities over claude/codex/ambiguous envs, owner STOP cancellation, advisor verdicts recorded as advice never approval';

it(rowTitle('V5-07:068', SENTENCES['V5-07:068'], T068), { timeout: 300_000 }, async () => {
  const item = 'V5-07:068';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T068);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const packet = await H.packetDrive();
  must(packet.claimSeq === 1 && packet.goal.length > 0, `the owner claim + goal must be recorded (got ${JSON.stringify({ claimSeq: packet.claimSeq, goal: packet.goal })})`);
  must(packet.worktreeBound === true && packet.fencing === true, 'the owner keeps canonical state: worktree bound, other sessions fenced out');
  must(packet.ownerStop === 'owner-stop', `owner STOP must own the cancellation reason (got ${packet.ownerStop})`);
  const lock = await H.lockDrive();
  must(lock.liveHolderNeverRobbed === true, 'the live canonical lock is never robbed from its owner');
  const fp = await H.fingerprintDrive();
  must(fp.restored === fp.v1 && fp.v2 !== fp.v1, 'the exact candidate is identifiable byte-for-byte');
  must(Array.isArray(packet.advisory.missing) && packet.advisory.missing.length === 0, 'the other role contributes scoped evidence without holding the gate');
  must(packet.verdicts.final === 'CẦN SỬA', `the advisor reply is scoped evidence, never approval (got ${packet.verdicts.final})`);
});

it(rowTitle('V5-07:080', SENTENCES['V5-07:080'], T080), { timeout: 300_000 }, async () => {
  const item = 'V5-07:080';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T080);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const sol = await H.sol();
  must(fs.existsSync(path.join(H.ROOT, H.SOL_ENTRY)) && fs.existsSync(path.join(H.ROOT, H.GATES_ENTRY)) && fs.existsSync(path.join(H.ROOT, H.POST_EDIT_ENTRY)), 'the real entry points exist in this repository');
  assert.deepEqual(sol.PLAN_SCHEMA.properties.verdict.enum, ['ĐỒNG Ý', 'PHẢN BIỆN'], 'the real plan verdict vocabulary');
  assert.deepEqual(sol.FINAL_SCHEMA.properties.verdict.enum, ['ĐẠT', 'CẦN SỬA', 'CHƯA ĐỦ BẰNG CHỨNG'], 'the real final verdict vocabulary');
  must(sol.PLAN_SCHEMA.required.includes('findings') && sol.FINAL_SCHEMA.required.includes('grounds'), 'the packet schema requires grounds + findings');
  must(sol.validateVerdict('plan', { verdict: 'ĐỒNG Ý', grounds: [], findings: [] }) === true, 'the real schema entry point validates its own vocabulary');
  const fp = await H.fingerprintDrive();
  must(/^[0-9a-f]{64}$/.test(fp.v1) && fp.restored === fp.v1, 'exact-candidate semantics on the real fingerprint entry point');
});

it(rowTitle('V5-07:099', SENTENCES['V5-07:099'], T099), { timeout: 300_000 }, async () => {
  const item = 'V5-07:099';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T099);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const lock = await H.lockDrive();
  must(lock.fencedWaitMs >= 200 && lock.timeoutCode === 'SOL_LOCK_TIMEOUT', `the real wait bound is honored while a live holder owns the lock (waited ${lock.fencedWaitMs}ms)`);
  const sol = await H.sol();
  const tk = H.tmpTracker();
  const bare = tk.root('cfg-bare');
  const cfg = sol.readSolReviewConfig(bare);
  must(cfg.enabled === true && cfg.maxRounds === 3 && cfg.timeoutMs === 600000 && cfg.repoAccess === false && cfg.reviewerModel === 'unic-sol' && cfg.effort === 'high', `real defaults on a config-less project (got ${JSON.stringify(cfg)})`);
  const root = tk.root('cfg-owner');
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview: { maxRounds: '7', timeoutMs: 12345, effort: 'medium', reviewerModel: 'reviewer.gpt' } }));
  const cfg2 = sol.readSolReviewConfig(root);
  must(cfg2.maxRounds === 7 && cfg2.timeoutMs === 12345 && cfg2.effort === 'medium' && cfg2.reviewerModel === 'reviewer.gpt', `the owner's config decides applicability (got ${JSON.stringify(cfg2)})`);
  must(sol.isSolReviewPrompt('/ukit:sol-review fix the delta gate') === true && sol.isSolReviewPrompt('tiếp tục công việc') === false, 'explicit applicability is classified by the real entry point');
  const nl = sol.naturalSolReviewRequest('cho Sol review giúp tôi kiểm tra module mới');
  must(nl && typeof nl.goal === 'string' && nl.goal.includes('module'), `plain-words activation classified (got ${JSON.stringify(nl)})`);
  must(sol.naturalSolReviewRequest('sol là gì?') === null, 'a question about Sol never activates');
  tk.clear();
});

it(rowTitle('V5-07:110', SENTENCES['V5-07:110'], T110), { timeout: 300_000 }, async () => {
  const item = 'V5-07:110';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T110);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const sol = await H.sol();
  const base = { verdict: 'PHẢN BIỆN', grounds: ['g'], findings: [{ ref: 'F-1', status: 'open', severity: 'major', blocking: true, root_cause: 'rc', issue: 'iss', evidence: 'ev', new_evidence: '', verify: 'v' }] };
  must(sol.validateVerdict('plan', base) === true, 'a well-formed finding validates against the real schema');
  must(sol.validateVerdict('plan', { ...base, findings: [{ ...base.findings[0], severity: 'blocker' }] }) === false, 'severity vocabulary is enforced (finding quality)');
  must(sol.validateVerdict('plan', { ...base, findings: [{ ...base.findings[0], status: 'postponed' }] }) === false, 'status vocabulary is enforced');
  must(sol.validateVerdict('plan', { ...base, findings: [{ ...base.findings[0], blocking: 'yes' }] }) === false, 'blocking must be a real boolean');
  must(typeof sol.validateCounter([{ id: 'F-1', decision: 'ACCEPTED' }, { id: 'F-1', decision: 'ACCEPTED' }]) === 'string', 'duplicate finding identity in one counter is rejected');
  must(sol.validateCounter([{ id: 7, decision: 'ACCEPTED' }]) === 'each counter entry needs a string id', 'counter identity needs a string id');
  must(String(sol.validateCounter([{ id: 'F-2', decision: 'NOPE' }])).includes('decision must be one of'), 'an unknown decision is rejected with the real vocabulary');
  const fp = await H.fingerprintDrive();
  must(fp.restored === fp.v1 && fp.v2 !== fp.v1, 'candidate identity is exact on the real entry point');
});

it(rowTitle('V5-07:122', SENTENCES['V5-07:122'], T122), { timeout: 300_000 }, async () => {
  const item = 'V5-07:122';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T122);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const post = await H.postEditDrive();
  must(post.ok.delta.changedLines === 2 && post.ok.delta.algorithm === 'lcs', `the real gate measured the scoped edit as repository evidence (one-line replacement = 1 removed + 1 added; got ${JSON.stringify(post.ok.delta)})`);
  const tk = H.tmpTracker();
  const root = tk.root('failtest');
  fs.mkdirSync(path.join(root, 'tests'), { recursive: true });
  const testFile = path.join(root, 'tests', 'gate.test.js');
  fs.writeFileSync(testFile, `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('delta gate blocks over-budget edits', () => { assert.equal(1, 2, 'gate did not block'); });\n`);
  const childEnv = { ...process.env };
  for (const k of Object.keys(childEnv)) if (/^NODE_TEST_CONTEXT|^TEST_/.test(k)) delete childEnv[k];
  const r = spawnSync(process.execPath, ['--test', testFile], { encoding: 'utf8', timeout: 60_000, env: childEnv });
  const out = `${r.stdout}\n${r.stderr}`;
  must(r.status === 1 && out.includes('gate.test.js') && /fail/i.test(out), `the material finding must really reproduce (status ${r.status}) ${H.tail(out)}`);
  const sol = await H.sol();
  const evidence = `node --test tests/gate.test.js reproduces the finding: exit ${r.status}, failing case 'delta gate blocks over-budget edits' in the b44 lane4 drive`;
  must(sol.validateCounter([{ id: 'F-b44-122', decision: 'REJECTED_WITH_EVIDENCE', evidence }]) === null, 'repository evidence is accepted by the real counter gate');
  must(String(sol.validateCounter([{ id: 'F-b44-122', decision: 'REJECTED_WITH_EVIDENCE', evidence: 'it failed' }])).includes('requires evidence'), 'a stub is rejected and names the evidence prerequisite');
  tk.clear();
});

it(rowTitle('V5-07:124', SENTENCES['V5-07:124'], T124), { timeout: 300_000 }, async () => {
  const item = 'V5-07:124';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T124);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const post = await H.postEditDrive();
  must(post.ok.status === 'ok' && post.ok.file === 'src/lib.js', `the scoped edit verified through its real gate (got ${post.ok.status}/${post.ok.file})`);
  must(post.auditRow.event === 'post-edit' && post.auditRow.afterHash.length === 64, 'the gate appended the real audit row');
  must(post.consumedReason === 'no-backup', 'the consumed baseline is never resurrected (single primary owns the change)');
  must(post.outsideRefusal.includes('Path escapes project root'), 'an out-of-project target is refused — scope enforced');
  must(typeof post.selection.authority === 'string' && post.selection.authority.length > 0, `the verifying authority is named (got ${post.selection.authority})`);
});

it(rowTitle('V5-07:129', SENTENCES['V5-07:129'], T129), { timeout: 300_000 }, async () => {
  const item = 'V5-07:129';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T129);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const packet = await H.packetDrive();
  must(packet.ownerStop === 'owner-stop' && packet.advisory.active === false, 'owner STOP closes the canonical task');
  const sol = await H.sol();
  const tk = H.tmpTracker();
  const root = tk.root('closure');
  const claim = sol.claimExpansion(root, { sessionId: 'primary' });
  must(sol.writeActivation(root, { sessionId: 'primary', goal: 'resolve the open finding with real evidence', claim }) === true, 'activation written under its own claim');
  const ob = sol.solObligations(root, 'primary', 'pending');
  must(ob.active === true && ob.wouldMiss.includes('sol-review-plan-approval'), `the owed remediation/review is named (got ${JSON.stringify(ob.wouldMiss)})`);
  must(sol.markSolTaskComplete(root, 'primary', 'pending') === true, 'the primary closes the task through the real entry point');
  const st = sol.readSolState(root, 'primary');
  must(sol.isSolTaskOpen(st.tasks.pending) === false, 'a completed task is closed');
  must(sol.readSolState(root, 'other-session') === null, 'closure state is fenced to its own session');
  tk.clear();
});

it(rowTitle('V5-07:160', SENTENCES['V5-07:160'], T160), { timeout: 300_000 }, async () => {
  const item = 'V5-07:160';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T160);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const sol = await H.sol();
  must(sol.RETRY_MAX_ATTEMPTS === 3 && sol.RETRY_TTL_MS === 6 * 3600 * 1000 && sol.TURN_MARKER_TTL_MS === 120000, 'the real bounded follow-up constants');
  const tk = H.tmpTracker();
  const root = tk.root('followup');
  const T0 = 1_700_000_000_000;
  const w1 = sol.writeRetryIntent(root, { sessionId: 's1', goal: 'g', code: 'no-cli', now: T0 });
  must(w1.attempts === 1 && w1.code === 'no-cli', 'the intent records the targeted recovery condition');
  must(sol.writeRetryIntent(root, { sessionId: 's1', code: 'no-cli', now: T0 + 1000 }).attempts === 2, 'attempts accumulate');
  must(sol.writeRetryIntent(root, { sessionId: 's1', code: 'no-cli', now: T0 + 2000 }).attempts === 3, 'attempts accumulate to the cap');
  must(sol.writeRetryIntent(root, { sessionId: 's1', code: 'no-cli', now: T0 + 3000 }).attempts === 4, 'a fourth attempt is recorded');
  must(sol.readRetryIntent(root, 's1', T0 + 3100) === null, `the capped intent stops retrying (cap ${sol.RETRY_MAX_ATTEMPTS})`);
  const w5 = sol.writeRetryIntent(root, { sessionId: 's2', code: 'timeout', now: T0 });
  must(w5.attempts === 1, 'a fresh session restarts its own count');
  must(sol.readRetryIntent(root, 's2', T0 + sol.RETRY_TTL_MS) === null, 'a TTL-expired intent is no longer a follow-up candidate');
  sol.writeRetryIntent(root, { sessionId: 'a/b', code: 'quota', now: T0 });
  must(sol.readRetryIntent(root, 'a_b', T0 + 10) === null, "a colliding session id ('a_b') never reads another session's intent");
  sol.writeTurnMarker(root, { sessionId: 's3', kind: 'activate', prompt: 'cho Sol review lại', now: T0 });
  must(sol.turnMarkerSeen(root, { sessionId: 's3', prompt: 'cho Sol review lại', now: T0 + 1000 }) === true, 'the fresh marker is seen');
  must(sol.turnMarkerSeen(root, { sessionId: 's3', prompt: 'cho Sol review lại', now: T0 + sol.TURN_MARKER_TTL_MS }) === false, 'a stale marker is not seen');
  must(sol.takeTurnMarker(root, { sessionId: 's3', prompt: 'cho Sol review lại', now: T0 + 1000 }) !== null, 'the marker is one-shot');
  must(sol.takeTurnMarker(root, { sessionId: 's3', prompt: 'cho Sol review lại', now: T0 + 1000 }) === null, 'a consumed marker is gone');
  sol.writeTurnMarker(root, { sessionId: 'a/b', kind: 'activate', prompt: 'p2', now: T0 });
  must(sol.turnMarkerSeen(root, { sessionId: 'a_b', prompt: 'p2', now: T0 + 1000 }) === false, "a colliding session id never sees another session's marker");
  tk.clear();
});

it(rowTitle('V5-07:171', SENTENCES['V5-07:171'], T171), { timeout: 300_000 }, async () => {
  const item = 'V5-07:171';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T171);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const sol = await H.sol();
  must(sol.isReviewerUnavailable('timeout') === true && sol.isReviewerUnavailable('exit-2 429 too many requests') === true, 'timeout and quota reasons are reviewer-unavailable');
  must(sol.isReviewerUnavailable('exit-1 SyntaxError: unexpected token') === false, 'a plain failure is not reviewer-unavailable');
  must(sol.reviewerUnavailableCode('timeout') === 'timeout', 'timeout maps to its real code');
  must(['timeout', 'quota', 'auth', 'no-cli', 'error'].includes(sol.reviewerUnavailableCode('exit-1 unauthorized')), 'auth maps into the real code vocabulary');
  must(['timeout', 'quota', 'auth', 'no-cli', 'error'].includes(sol.reviewerUnavailableCode('spawn-error')), 'a missing CLI maps into the real code vocabulary');
  const st = { activeTaskId: 'pending', tasks: { pending: { jobs: [{ id: 'j', phase: 'plan', status: 'blocked' }], plan: { reviewerUnavailable: { reason: 'timeout' } }, final: null } } };
  const rs = sol.reviewerStatus(st);
  must(rs.state === 'unavailable' && rs.nextAction.includes('continue with your own verification'), `bounded recovery is named (got ${JSON.stringify(rs)})`);
  const tk = H.tmpTracker();
  const root = tk.root('unavail');
  const claim = sol.claimExpansion(root, { sessionId: 'primary' });
  must(sol.writeActivation(root, { sessionId: 'primary', goal: 'g', claim }) === true, 'activation written');
  must(sol.planApprovedFor(root, 'primary', 'pending') === false, 'unavailability is never approval');
  const ob = sol.solObligations(root, 'primary', 'pending');
  must(ob.active === true && ob.advisoryOnly === true && ob.missing.length === 0, 'the gate degrades to advisory, never blocks');
  sol.writeRetryIntent(root, { sessionId: 'primary', code: 'no-cli', now: Date.now() });
  must(sol.readRetryIntent(root, 'primary', Date.now() + 10)?.code === 'no-cli', 'the recorded recovery condition for the next turn');
  tk.clear();
});

it(rowTitle('V5-07:190', SENTENCES['V5-07:190'], T190), { timeout: 300_000 }, async () => {
  const item = 'V5-07:190';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T190);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const sol = await H.sol();
  const claude = sol.adapterCapabilities({ UKIT_HARNESS: 'claude-code' });
  must(claude.engine === 'claude' && claude.planFinalReview.supported === true && claude.taskBinding.observable === true && claude.timing.scope === 'review jobs and advisor calls', `real capabilities on the integrating host (got ${JSON.stringify(claude)})`);
  const codex = sol.adapterCapabilities({ UKIT_HARNESS: 'codex' });
  must(codex.engine === 'codex' && codex.planFinalReview.supported === false && codex.planFinalReview.reason.includes('Claude Code hook gate'), 'plan review is refused on the non-integrating host with the real reason');
  must(codex.advisor.supported === true && codex.timing.scope.startsWith('advisor calls only'), 'the advisor stays independent and runnable on every engine');
  const amb = sol.adapterCapabilities({ CLAUDE_CODE_SESSION_ID: 's-a', OMP_SESSION_ID: 's-b' });
  must(amb.engine === null && amb.determined === false && amb.planFinalReview.supported === false, 'an ambiguous host is never assumed to be Claude Code');
  const packet = await H.packetDrive();
  must(packet.ownerStop === 'owner-stop', 'owner STOP keeps the authority');
  must(packet.verdicts.final === 'CẦN SỬA' && packet.verdicts.plan === 'PHẢN BIỆN', 'the advisor verdicts are recorded as advice, never approval');
});

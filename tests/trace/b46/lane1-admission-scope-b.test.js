// Batch 46 lane 1 — file B of 2 — TEST rows (class=test) V5-01:110/112/113/129/132/160/169/171/173/174.
// Same contract as file A: each row's ledger gap names the missing asserting test and each driving
// test below IS it — real entry points only (src/decision/{preflight,statePacket,protocol}.js,
// scripts/bench/decision-prompt-eval.mjs, .claude/ukit/runtime/sol-advisor.mjs renderPrompts /
// ownerAnswers / computeSolTiming), asserting every operative clause of the master sentence on real
// run output. No registry/publish dependence, no network (the eval drive is the offline refusal).
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

import {
  SENTENCES, title, expectRowIdentity, fid,
  mkTmp, teardownSharedDrives,
  adviseNoReviewer, seedFinding, readAdvisorDoc,
  hrNs, hrMs, runEvalScript, EVAL_SCRIPT, HC_B46, preflightValidAnswers,
  PREFLIGHT_DECISION_KEYS, buildPreflightBatch, validatePreflightAnswers, applyPreflight,
  buildFallbackPreflight,
  buildStatePacket, serializeStatePacket, estimateTokens, assertStateBudget, redactStatePacket,
  classifyLanguage, DECISION_CONTRACT_VERSION,
  renderPrompts, ownerAnswers,
  computeSolTiming, reviewerStatus,
} from './helpers-lane1.js';

afterEach(() => { teardownSharedDrives(); });

// --- V5-01:110 — trust/partial intake built on the repo's real schema and entry points
it(title('110', SENTENCES['110'], 'driven: real preflight schema end to end — buildPreflightBatch derives the 7 typed questions and candidate map from a real host capability map, a valid answer set validates, and the bundle carries the shipped identity/atomicity/budget fields; two builds agree on batchId'), { timeout: 300_000 }, async () => {
  expectRowIdentity('110');
  const { batch, candidateMap } = buildPreflightBatch({ route: {}, hostCapabilities: HC_B46, config: {}, languageClass: 'english', taskBoundary: 'task' });
  // real schema: 7 typed questions in the shipped key order, each with bounded candidates
  assert.deepEqual(batch.questions.map((q) => q.decisionKey), [...PREFLIGHT_DECISION_KEYS]);
  for (const q of batch.questions) {
    assert.equal(q.schemaVersion, 1);
    assert.equal(q.family, 'preflight');
    assert.ok(Array.isArray(q.candidates) && q.candidates.length > 0, `${q.decisionKey} has derivable candidates`);
  }
  assert.equal(batch.questions.find((q) => q.decisionKey === 'preflight.rigor.v1').kind, 'score');
  // candidate map and atomicity are the shipped ones, derived from the real capability map
  assert.deepEqual(candidateMap.rigor, ['r0', 'r1', 'r2', 'r3', 'r4']);
  assert.deepEqual(candidateMap.capabilities, { none: [] });
  assert.ok(Array.isArray(candidateMap.lease) && candidateMap.lease.length > 0);
  assert.deepEqual(batch.atomicQuestionGroups, [[...PREFLIGHT_DECISION_KEYS]]);
  assert.equal(batch.languageClass, 'english');
  assert.equal(batch.stateBudget.english, 512);
  assert.equal(batch.stateBudget.multilingual, 1024);
  assert.equal(batch.stateFingerprint.length, 16);
  assert.match(batch.batchId, /^pf-/);
  // the state packet carries only whitelisted dispatch fields — never conversation text
  assert.deepEqual(Object.keys(batch.statePacket).sort(), ['capabilityAvailability', 'execution', 'riskSignals', 'stateVersion']);
  assert.equal(batch.statePacket.stateVersion, 1);
  // a valid answer set validates into a bundle that keeps the batch identity
  const answers = preflightValidAnswers(batch, candidateMap);
  const v = validatePreflightAnswers(answers, { hostCapabilities: HC_B46, candidateMap, batch });
  assert.equal(v.status, 'validated', JSON.stringify(v.errors));
  assert.deepEqual(v.errors, []);
  assert.equal(v.bundle.preflightVersion, 1);
  assert.equal(v.bundle.batchId, batch.batchId);
  assert.equal(v.bundle.executionLane, 'agent');
  assert.equal(v.bundle.executionModelRole, 'smart');
  assert.equal(v.bundle.executionModelId, 'claude-opus');
  assert.equal(v.bundle.reasoningEffort, 'medium');
  assert.equal(v.bundle.rigor, 'R0');
  assert.deepEqual(v.bundle.activeCapabilities, []);
  assert.equal(v.bundle.verificationDepth, 'targeted');
  assert.ok(v.bundle.lease && typeof v.bundle.lease === 'object');
  assert.equal(v.bundle.hostCapabilityFingerprint, 'b46-lane1-fp');
  assert.equal(v.bundle.taskBoundary, 'task');
  assert.equal(v.bundle.status, 'validated');
  // the entry point is deterministic: a second build over the same inputs reuses the same identity
  const again = buildPreflightBatch({ route: {}, hostCapabilities: HC_B46, config: {}, languageClass: 'english', taskBoundary: 'task' });
  assert.equal(again.batch.batchId, batch.batchId);
});

// --- V5-01:112 — trust/partial intake must not expand affected callers, behavior, or owner authority
it(title('112', SENTENCES['112'], 'driven: real validation refusals — a lane outside the host map, an unsupported effort, an out-of-legend rigor score, an invalid validationStatus and a missing answer each block the whole bundle, and neither a blocked bundle nor an unacknowledged apply is ever applied'), { timeout: 300_000 }, async () => {
  expectRowIdentity('112');
  const { batch, candidateMap } = buildPreflightBatch({ route: {}, hostCapabilities: HC_B46, config: {}, languageClass: 'english', taskBoundary: 'task' });
  const validate = (overrides, post = (a) => a) => {
    const v = validatePreflightAnswers(post(preflightValidAnswers(batch, candidateMap, overrides)), { hostCapabilities: HC_B46, candidateMap, batch });
    return v;
  };
  // affected callers do not expand: a lane the host map does not carry is refused for the whole bundle
  const lane = validate({ 'preflight.execution-lane.v1': 'omp' });
  assert.equal(lane.status, 'blocked');
  assert.ok(lane.errors.some((e) => /not host-eligible/.test(e)), JSON.stringify(lane.errors));
  assert.equal(lane.bundle.status, 'blocked');
  // supported behavior does not expand: an effort the model role cannot run is refused
  const effort = validate({ 'preflight.reasoning-effort.v1': 'max' });
  assert.equal(effort.status, 'blocked');
  assert.ok(effort.errors.some((e) => /not supported by model role 'smart'/.test(e)), JSON.stringify(effort.errors));
  // a rigor score outside the shipped legend is refused
  const rigor = validate({ 'preflight.rigor.v1': 9 });
  assert.equal(rigor.status, 'blocked');
  assert.ok(rigor.errors.some((e) => /out of the candidate legend/.test(e)), JSON.stringify(rigor.errors));
  // an answer carrying a non-valid validationStatus is refused (never coerced)
  const invalid = validate({}, (a) => { a[0].validationStatus = 'invalid'; return a; });
  assert.equal(invalid.status, 'blocked');
  assert.ok(invalid.errors.some((e) => /invalid answer/.test(e)), JSON.stringify(invalid.errors));
  // a missing answer blocks the bundle — nothing is defaulted behind the owner's back
  const missing = validate({}, (a) => a.filter((x) => x.decisionKey !== 'preflight.lease.v1'));
  assert.equal(missing.status, 'blocked');
  assert.ok(missing.errors.some((e) => /preflight\.lease\.v1: missing answer\./.test(e)), JSON.stringify(missing.errors));
  // owner authority does not expand: a blocked bundle is never half-applied and the host is never invoked
  let hostCalled = false;
  const rejected = applyPreflight(lane.bundle, { host: { apply: () => { hostCalled = true; return { acknowledged: true, contextFingerprint: 'x' }; } } });
  assert.equal(hostCalled, false, 'the host apply hook must not run for a blocked bundle');
  assert.equal(rejected.receipt.status, 'rejected');
  assert.equal(rejected.preflight.status, 'blocked');
  // nor is a validated bundle applied without the host acknowledgement
  const valid = validate({});
  assert.equal(valid.status, 'validated');
  const unack = applyPreflight(valid.bundle, { host: { apply: () => ({ acknowledged: false }) } });
  assert.equal(unack.receipt.status, 'rejected');
  assert.equal(unack.preflight.status, 'validated', 'a rejected apply leaves the bundle status untouched');
});

// --- V5-01:113 — trust/partial intake scoped to the smallest change fulfilling the contract
it(title('113', SENTENCES['113'], 'driven: real apply receipts — one validated bundle applied once yields the exact shipped receipt (version, decision keys, 5 selected fields, fingerprint, confirmation), the advisory-only and fallback paths produce their own confirmations, and the fallback bundle is deterministic'), { timeout: 300_000 }, async () => {
  expectRowIdentity('113');
  const { batch, candidateMap } = buildPreflightBatch({ route: {}, hostCapabilities: HC_B46, config: {}, languageClass: 'english', taskBoundary: 'task' });
  const { bundle } = validatePreflightAnswers(preflightValidAnswers(batch, candidateMap), { hostCapabilities: HC_B46, candidateMap, batch });
  // the one smallest change that fulfills the acceptance contract: apply → acknowledge → receipt
  const native = applyPreflight(bundle, { host: { apply: () => ({ acknowledged: true, contextFingerprint: 'b46-fp-native', evidenceRefs: ['e1'] }) } });
  assert.equal(native.receipt.receiptVersion, 1);
  assert.equal(native.receipt.batchId, bundle.batchId);
  assert.deepEqual(native.receipt.decisionKeys, [...PREFLIGHT_DECISION_KEYS]);
  assert.deepEqual(Object.keys(native.receipt.selected).sort(), ['lane', 'lease', 'modelId', 'modelRole', 'reasoningEffort']);
  assert.equal(native.receipt.selected.lane, 'agent');
  assert.equal(native.receipt.selected.modelRole, 'smart');
  assert.equal(native.receipt.selected.modelId, 'claude-opus');
  assert.equal(native.receipt.selected.reasoningEffort, 'medium');
  assert.deepEqual(native.receipt.selected.lease, bundle.lease);
  assert.equal(native.receipt.hostContextFingerprint, 'b46-fp-native');
  assert.equal(native.receipt.confirmation, 'native-context-captured');
  assert.equal(native.receipt.status, 'applied');
  assert.deepEqual(native.receipt.evidenceRefs, ['e1']);
  assert.equal(native.preflight.status, 'applied');
  assert.equal(native.preflight.batchId, bundle.batchId);
  // advisory-only hosts record a different confirmation, nothing more
  const adapter = applyPreflight(bundle, { host: { advisoryOnly: true, apply: () => ({ acknowledged: true, contextFingerprint: 'b46-fp-adapter', evidenceRefs: [] }) } });
  assert.equal(adapter.receipt.confirmation, 'adapter-applied');
  assert.equal(adapter.receipt.status, 'applied');
  // the deterministic fallback bundle applies with its own confirmation — no batch, no questions needed
  const fb = buildFallbackPreflight({ route: {}, hostCapabilities: HC_B46, config: {}, taskBoundary: 'task' });
  assert.equal(fb.status, 'fallback');
  assert.equal(fb.batchId, null);
  assert.equal(fb.verificationDepth, 'targeted');
  assert.equal(fb.rigor, 'R1');
  const fb2 = buildFallbackPreflight({ route: {}, hostCapabilities: HC_B46, config: {}, taskBoundary: 'task' });
  assert.equal(JSON.stringify(fb2), JSON.stringify(fb), 'the fallback bundle is deterministic');
  const fbApplied = applyPreflight(fb, { host: { apply: () => ({ acknowledged: true, contextFingerprint: 'b46-fp-fb', evidenceRefs: [] }) } });
  assert.equal(fbApplied.receipt.confirmation, 'fallback-applied');
  assert.equal(fbApplied.receipt.status, 'applied');
});

// --- V5-01:129 — english representation owner keeps canonical state; other roles contribute scoped evidence
it(title('129', SENTENCES['129'], 'driven: real classifier matrix — classifyLanguage is the canonical english representation owner (deterministic over english/multilingual/unknown), other inputs only contribute their own scoped class, and the preflight batch carries a non-english class through without coercion'), { timeout: 300_000 }, async () => {
  expectRowIdentity('129');
  // the owner's canonical classes over the real matrix
  const matrix = new Map([
    ['', 'unknown'],
    ['   \n\t ', 'unknown'],
    ['hello world', 'english'],
    ['42 1337', 'unknown'],
    ['café déjà vu', 'multilingual'],
    ['plain ascii with \u{1F600} emoji', 'multilingual'],
    ['日本語テキスト', 'multilingual'],
  ]);
  const run = () => [...matrix.entries()].map(([text]) => classifyLanguage(text));
  const first = run();
  assert.deepEqual(first, [...matrix.values()], 'the real classifier classifies every input as its canonical class');
  assert.deepEqual(run(), first, 'the classifier is deterministic — no speculative cache needed');
  // other roles contribute scoped evidence: a multilingual input is carried as multilingual, never coerced
  const en = buildPreflightBatch({ route: {}, hostCapabilities: HC_B46, config: {}, languageClass: 'english', taskBoundary: 'task' });
  const multi = buildPreflightBatch({ route: {}, hostCapabilities: HC_B46, config: {}, languageClass: 'multilingual', taskBoundary: 'task' });
  assert.equal(en.batch.languageClass, 'english');
  assert.equal(multi.batch.languageClass, 'multilingual');
  assert.equal(multi.batch.stateBudget.multilingual, 1024);
  assert.equal(multi.batch.stateBudget.english, 512);
  assert.deepEqual(multi.batch.questions.map((q) => q.decisionKey), en.batch.questions.map((q) => q.decisionKey), 'the decision schema is the owner canonical one for every class');
  // the shipped contract version is a stable identifier of the canonical representation
  assert.equal(typeof DECISION_CONTRACT_VERSION, 'string');
  assert.ok(DECISION_CONTRACT_VERSION.length > 0);
});

// --- V5-01:132 — english representation decisions from actual measured workflow impact
it(title('132', SENTENCES['132'], 'driven: real measured workflow — classifyLanguage timed over 400 real samples (deterministic across passes, so no speculative cache is justified), the token budget assertion measured against real packet bytes, and the offline eval build refusal leaves the frozen holdout file byte-identical'), { timeout: 300_000 }, async () => {
  expectRowIdentity('132');
  // measured workflow 1: the real classifier over 400 generated samples, timed, twice
  const samples = [];
  for (let i = 0; i < 200; i += 1) samples.push(`sample word text number ${i} for classification`);
  for (let i = 0; i < 200; i += 1) samples.push(`café naïve sample number ${i} for classification`);
  const t0 = hrNs();
  const pass1 = samples.map((s) => classifyLanguage(s));
  const ms1 = hrMs(t0);
  const t1 = hrNs();
  const pass2 = samples.map((s) => classifyLanguage(s));
  const ms2 = hrMs(t1);
  assert.ok(ms1 >= 0 && ms2 >= 0, 'the classifier timings must be real measurements');
  assert.deepEqual(pass1, pass2, 'identical inputs, identical classes — determinism, not a cache');
  for (let i = 0; i < 200; i += 1) {
    assert.equal(pass1[i], 'english', `sample ${i} (ascii) must classify english`);
    assert.equal(pass1[200 + i], 'multilingual', `sample ${200 + i} (non-ascii) must classify multilingual`);
  }
  console.log(`[b46-lane1:132] measured classifyLanguage over ${samples.length} samples: pass1 ${ms1} ms, pass2 ${ms2} ms`);
  // measured workflow 2: the token budget against real packet bytes (never invented numbers)
  const packet = buildStatePacket({ constraints: Array.from({ length: 24 }, () => 'x'.repeat(64)) });
  const small = buildStatePacket({ taskClass: 'feature', summary: 'clean' });
  const tokens = assertStateBudget(small, 'english');
  assert.equal(tokens, estimateTokens(small), 'the returned estimate is the real estimate');
  assert.ok(tokens > 0);
  let threw = null;
  try { assertStateBudget(packet, 'english'); } catch (e) { threw = e; }
  assert.ok(threw, 'an oversized english packet must exceed the 512-token budget');
  assert.equal(threw.code, 'state-too-large');
  assert.match(threw.message, /exceeds 512/);
  // measured workflow 3: the offline eval build refuses to overwrite reviewed labels — no write, no provider call
  const frozen = path.join(path.dirname(EVAL_SCRIPT), 'data', 'decision-holdout3.json');
  const shaBefore = createHash('sha256').update(fs.readFileSync(frozen)).digest('hex');
  const t2 = hrNs();
  const r = runEvalScript(['--build-holdout3']);
  const ms3 = hrMs(t2);
  assert.equal(r.status, 1, `the refusal must exit non-zero (got ${r.status})`);
  assert.match(r.stderr, /refusing to overwrite reviewed holdout3 labels/);
  assert.equal(createHash('sha256').update(fs.readFileSync(frozen)).digest('hex'), shaBefore, 'the frozen holdout file must stay byte-identical');
  console.log(`[b46-lane1:132] measured offline refusal drive: ${ms3} ms, frozen sha unchanged`);
});

// --- V5-01:160 — dispatch/compact context owner keeps canonical state; others contribute scoped evidence
it(title('160', SENTENCES['160'], 'driven: real state packet owner — buildStatePacket keeps only the whitelisted dispatch fields with bounded values, serializes deterministically, estimates and asserts real token budgets, and the sensitive gate returns scoped labels without ever carrying the secret'), { timeout: 300_000 }, async () => {
  expectRowIdentity('160');
  // canonical state: only whitelisted fields survive, unknown conversation text is dropped
  const packet = buildStatePacket({
    taskClass: 'feature',
    intentSignals: ['signal-a'],
    constraints: ['c1'],
    summary: 'clean summary',
    riskSignals: [1, Number.NaN],
    rawPrompt: 'SHOULD NOT APPEAR',
    diffText: 'SHOULD NOT APPEAR EITHER',
  });
  assert.deepEqual(Object.keys(packet).sort(), ['constraints', 'intentSignals', 'riskSignals', 'stateVersion', 'summary', 'taskClass']);
  assert.ok(!JSON.stringify(packet).includes('SHOULD NOT APPEAR'));
  assert.deepEqual(packet.riskSignals, [1], 'non-finite numbers are dropped from arrays');
  // values are bounded: a long summary is clipped to the shipped limit
  const clipped = buildStatePacket({ summary: 'x'.repeat(400) });
  assert.equal(clipped.summary.length, 280);
  // deterministic serialization: field order never changes the bytes
  const a = buildStatePacket({ taskClass: 'x', summary: 'y' });
  const b = buildStatePacket({ summary: 'y', taskClass: 'x' });
  assert.equal(serializeStatePacket(a), serializeStatePacket(b));
  // real token estimation over the real serialized bytes
  const serialized = serializeStatePacket(packet);
  const expected = Math.max(Math.ceil(serialized.length / 4), Math.ceil(Buffer.byteLength(serialized) / 3));
  assert.equal(estimateTokens(packet), expected);
  assert.equal(assertStateBudget(packet, 'english'), expected, 'a small packet fits the english budget and returns the same estimate');
  // the budget assertion throws a typed error instead of silently truncating
  let threw = null;
  try { assertStateBudget(packet, 'english', { english: 10 }); } catch (e) { threw = e; }
  assert.ok(threw, 'a packet over the configured budget must throw');
  assert.equal(threw.code, 'state-too-large');
  assert.match(threw.message, /exceeds 10/);
  // scoped evidence from the sensitive gate: ok carries the serialization, a hit carries labels only
  const ok = redactStatePacket(packet);
  assert.deepEqual(ok, { status: 'ok', serialized, tokens: estimateTokens(packet) });
  const secret = 'sk-ant-abcdefghijklmnopqrst';
  const blocked = redactStatePacket(buildStatePacket({ constraints: [`key ${secret}`] }));
  assert.equal(blocked.status, 'blocked-sensitive');
  assert.deepEqual(blocked.labels, ['OpenAI/Anthropic-style API key']);
  assert.ok(!JSON.stringify(blocked).includes(secret), 'the secret value is never carried in the result');
});

// --- V5-01:169 — verified results and precise outstanding prerequisites hand off to the next real caller
it(title('169', SENTENCES['169'], 'driven: real timing handoff — computeSolTiming over a real advisor call and finding reports the precise open prerequisite before the resolve and the verified closed result after it, a recorded call carries its real ms, and reviewerStatus hands the next caller an exact action'), { timeout: 300_000 }, async () => {
  expectRowIdentity('169');
  const root = mkTmp('b46l1-169-');
  await seedFinding(root, 'b46l1own', { id: fid('169'), title: 'Handoff timing probe finding (b46 row 169).' });
  // one real advise round: the recorded call carries its real measured ms (spawn failed fast, ms set)
  const round = await adviseNoReviewer(root, { sessionId: 'b46l1own', stage: 'debugging', question: 'What prerequisite remains for the next caller? (b46 row 169)' });
  assert.equal(round.status, 'unavailable');
  const doc = readAdvisorDoc(root, 'b46l1own');
  const call = doc.advisor.session.calls[0];
  assert.equal(call.status, 'failed');
  assert.ok(Number.isFinite(call.ms) && call.ms >= 0, 'the failed call still records its real elapsed ms');
  // precise outstanding prerequisite: the open finding names the exact action for the next real caller
  const before = computeSolTiming({ advisor: doc.advisor });
  const entry = before.remediation.find((r) => r.id === fid('169'));
  assert.equal(entry.status, 'open');
  assert.equal(entry.ms, null);
  assert.ok(before.missing.some((m) => m.kind === 'remediation' && m.id === fid('169') && m.need === 'primary --resolve/--dismiss of the open finding'), JSON.stringify(before.missing));
  assert.equal(before.unknown.openFindings, 1);
  // verified result: after the real resolve the same handoff carries the closed outcome and real ms
  const res = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('169')], note: 'verified and resolved (b46 row 169)' });
  assert.equal(res.status, 'recorded');
  const doc2 = readAdvisorDoc(root, 'b46l1own');
  const finding = doc2.advisor.session.findings.find((f) => f.id === fid('169'));
  const after = computeSolTiming({ advisor: doc2.advisor });
  const closed = after.remediation.find((r) => r.id === fid('169'));
  assert.equal(closed.status, 'resolved');
  assert.equal(closed.closedAt, finding.at);
  assert.ok(Number.isFinite(closed.ms) && closed.ms >= 0, 'the remediation carries the real firstSeen→resolved span');
  assert.ok(!after.missing.some((m) => m.kind === 'remediation' && m.id === fid('169')), 'the resolved prerequisite is no longer outstanding');
  assert.equal(after.unknown.openFindings, 0);
  const callRound = after.rounds.find((r) => r.source === 'advisor-call');
  assert.ok(callRound && Number.isFinite(callRound.ms), 'the recorded call round hands off its real ms');
  assert.ok(Number.isFinite(after.totalMs) && after.totalMs >= 0);
  // reviewerStatus hands the next caller an exact action, derived only from persisted state
  const status = reviewerStatus({});
  assert.equal(status.state, 'idle');
  assert.match(status.nextAction, /plan review/);
});

// --- V5-01:171 — owner steering rendered through the repo's real schema and entry points
it(title('171', SENTENCES['171'], 'driven: real renderPrompts schema — empty journals get the exact prerequisite line, prompts render with ORIGINAL/STEERING/LATEST/OWNER-STOP tags at their shipped positions, the earliest-verified variant applies when the original is unknown, and a plan/review full original carries its real byte count'), { timeout: 300_000 }, async () => {
  expectRowIdentity('171');
  // empty journal: the shipped prerequisite for a steering-less review
  assert.equal(renderPrompts([]), '(no user prompts journaled for this project — rely on the primary agent\'s goal statement and say if it looks incomplete)');
  const prompts = [
    { promptId: 'P-1', ts: '2026-01-01T00:00:00.000Z', text: 'the original master goal', ownerStop: false },
    { promptId: 'P-2', ts: '2026-01-02T00:00:00.000Z', text: 'steer: also cover X', ownerStop: false },
    { promptId: 'P-3', ts: '2026-01-03T00:00:00.000Z', text: 'stop all work', ownerStop: true },
  ];
  const out = renderPrompts(prompts);
  assert.ok(out.includes('P-1 ORIGINAL @ 2026-01-01T00:00:00.000Z'), JSON.stringify(out));
  assert.ok(out.includes('P-2 STEERING @ 2026-01-02T00:00:00.000Z'));
  assert.ok(out.includes('P-3 STEERING LATEST OWNER-STOP @ 2026-01-03T00:00:00.000Z'));
  assert.ok(out.includes(' OWNER-STOP @'), 'the owner-stop prompt carries its tag');
  assert.ok(out.includes('the original master goal') && out.includes('stop all work'));
  // when the original is not attributable the shipped label changes, nothing else
  const verified = renderPrompts(prompts, { originalKnown: false });
  assert.ok(verified.includes('P-1 EARLIEST-VERIFIED'), JSON.stringify(verified));
  assert.ok(!verified.includes('P-1 ORIGINAL @'));
  // the full original is carried whole for plan/final reviews, with its real byte count
  const fullOriginal = 'the complete original goal text, byte count asserted below';
  const whole = renderPrompts([{ promptId: 'P-1', ts: '2026-01-01T00:00:00.000Z', text: 'clipped candidate', ownerStop: false }], { fullOriginal });
  assert.ok(whole.includes(`(complete text, ${Buffer.byteLength(fullOriginal)} bytes)`), JSON.stringify(whole));
  assert.ok(whole.includes(fullOriginal), 'the full original text itself is carried, not a clip');
  // stop tags can be turned off without changing the rest of the schema
  const noStops = renderPrompts(prompts, { stopTags: false });
  assert.ok(!noStops.includes('OWNER-STOP'));
  assert.ok(noStops.includes('P-3 STEERING LATEST @'));
});

// --- V5-01:173 — owner steering must not expand affected callers, supported behavior, or owner authority
it(title('173', SENTENCES['173'], 'driven: real ownerAnswers authority — only plain session ids may bind, answers come only from that session\'s own transcript in that project, sidechain and other-session lines never leak, oversized answers are clipped, sensitive answers are withheld whole, and the budget keeps only the newest steering'), { timeout: 300_000 }, async () => {
  expectRowIdentity('173');
  const proj = mkTmp('b46l1-173-');
  // affected callers do not expand: reserved or malformed session ids never bind anything
  assert.equal(ownerAnswers(proj, 'default'), '');
  assert.equal(ownerAnswers(proj, 'bad/id'), '');
  assert.equal(ownerAnswers(proj, ''), '');
  // seeded transcript in a temp CLAUDE_CONFIG_DIR — the real source ownerAnswers reads
  const cfgDir = mkTmp('b46l1-173cfg-');
  const munged = String(proj).replace(/[^A-Za-z0-9]/g, '-');
  const transcriptDir = path.join(cfgDir, 'projects', munged);
  fs.mkdirSync(transcriptDir, { recursive: true });
  const sid = 'b46l1own';
  const line = (obj) => JSON.stringify(obj);
  const fillers = Array.from({ length: 15 }, (_, i) => line({
    sessionId: sid, toolUseResult: { questions: [`filler ${i}?`], answers: { [`filler ${i}`]: `${'F'.repeat(395)}${String(i).padStart(4, '0')}` } },
  }));
  const specials = [
    line({ sessionId: sid, toolUseResult: { questions: ['q1?'], answers: { q1: 'answer one' } } }),
    line({ sessionId: 'another-session', toolUseResult: { questions: ['q2?'], answers: { q2: 'MUST NOT LEAK' } } }),
    line({ sessionId: sid, isSidechain: true, toolUseResult: { questions: ['q3?'], answers: { q3: 'sidechain leak' } } }),
    line({ sessionId: sid, toolUseResult: { questions: ['long?'], answers: { longq: 'A'.repeat(1500) } } }),
    line({ sessionId: sid, toolUseResult: { questions: ['wide?'], answers: { [`${'Q'.repeat(350)}`]: 'answer under a wide key' } } }),
    line({ sessionId: sid, toolUseResult: { questions: ['sk?'], answers: { sk: 'sk-ant-abcdefghijklmnopqrstuv' } } }),
    '{ this line is not json',
  ];
  fs.writeFileSync(path.join(transcriptDir, `${sid}.jsonl`), `${[...fillers, ...specials].join('\n')}\n`);
  const prevCfg = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = cfgDir;
  try {
    const out = ownerAnswers(proj, sid);
    // supported behavior: the owner's own answers are extracted with the shipped Q/A shape (Q = the answers key)
    assert.ok(out.includes('Q: q1 → A: answer one'), JSON.stringify(out.slice(0, 120)));
    // owner authority does not expand: another session's answers and sidechain lines never leak
    assert.ok(!out.includes('MUST NOT LEAK'), 'another session\'s answers must never appear');
    assert.ok(!out.includes('sidechain leak'), 'sidechain answers must never appear');
    // oversized values are clipped at the shipped caps, with the shipped truncation markers
    assert.match(out, /\[… truncated at 1000 bytes\]/);
    assert.match(out, /\[… truncated at 300 bytes\]/);
    // sensitive answers are withheld whole — the value never reaches the reviewer packet
    assert.match(out, /Q: \[withheld\] → A: \[answer withheld: sensitive content detected\]/);
    assert.ok(!out.includes('sk-ant-'), 'the secret value must never appear');
    // the steering budget keeps the newest steering: oldest fillers dropped, newest kept
    assert.ok(out.includes('0014'), 'the newest filler must survive the budget');
    assert.ok(!out.includes('0000'), 'the oldest filler must be dropped by the budget');
  } finally {
    if (prevCfg === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prevCfg;
  }
  // and answers stay scoped to one project's transcript: a different project root reads nothing
  const other = mkTmp('b46l1-173other-');
  process.env.CLAUDE_CONFIG_DIR = cfgDir;
  try { assert.equal(ownerAnswers(other, sid), ''); } finally {
    if (prevCfg === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prevCfg;
  }
});

// --- V5-01:174 — owner steering scoped to the smallest output fulfilling its acceptance contract
it(title('174', SENTENCES['174'], 'driven: real renderPrompts budget scoping — under a tight budget the original and the latest prompt are always kept, the middle prompts are dropped with the exact omission marker, bodies are clipped at the shipped caps with real byte counts, and no budget means nothing is omitted'), { timeout: 300_000 }, async () => {
  expectRowIdentity('174');
  const prompts = [
    { promptId: 'P-1', ts: '2026-01-01T00:00:00.000Z', text: 'original goal', ownerStop: false },
    ...Array.from({ length: 3 }, (_, i) => ({ promptId: `P-${i + 2}`, ts: `2026-01-0${i + 2}T00:00:00.000Z`, text: `middle steering ${i} ${'m'.repeat(900)}`, ownerStop: false })),
    { promptId: 'P-5', ts: '2026-01-05T00:00:00.000Z', text: 'latest steer: keep scope minimal', ownerStop: false },
  ];
  // tight budget: the smallest scoping that still fulfills the contract — original + latest survive
  const tight = renderPrompts(prompts, { budget: 900 });
  assert.ok(tight.includes('P-1 ORIGINAL @'), JSON.stringify(tight));
  assert.ok(tight.includes('P-5 STEERING LATEST @'), 'the latest prompt is always kept');
  assert.ok(tight.includes('original goal') && tight.includes('latest steer: keep scope minimal'));
  assert.match(tight, /\[3 earlier prompt\(s\) omitted for budget\]/);
  assert.ok(!tight.includes('P-2'), 'the first middle prompt is omitted');
  assert.ok(!tight.includes('P-3'), 'the second middle prompt is omitted');
  assert.ok(!tight.includes('P-4'), 'the third middle prompt is omitted');
  // a roomy budget omits nothing — scoping only kicks in under real constraint
  const roomy = renderPrompts(prompts);
  assert.ok(!roomy.includes('omitted for budget'));
  for (const id of ['P-1', 'P-2', 'P-3', 'P-4', 'P-5']) assert.ok(roomy.includes(id), `${id} must be present without budget pressure`);
  // middle bodies are clipped at the shipped cap with the exact real byte counts (measured from the render)
  assert.match(roomy, /\[… truncated at 700 bytes\]/, 'the 700-byte middle cap clips the 918-byte body');
  assert.match(roomy, /\[clipped: 729 of 918 bytes shown/, 'the note names the real shown/total byte counts');
  assert.match(roomy, /the rest is not in your context; do not treat an unseen requirement as absent/);
  // the latest prompt also carries its own cap treatment without losing its tail under the roomy budget
  assert.ok(roomy.includes('P-5 STEERING LATEST @ 2026-01-05T00:00:00.000Z'));
});

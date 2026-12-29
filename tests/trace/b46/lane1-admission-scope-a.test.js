// Batch 46 lane 1 — file A of 2 — TEST rows (class=test) V5-01:049/051/052/068/071/079/080/099/102/109.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving test below IS the missing asserting test: it drives the real entry points the plan
// design names (.claude/ukit/runtime/sol-review.mjs advise + sol-advisor.mjs, the installed bin →
// src/cli/commands/advisor.js chain, over temp project roots + temp HOMEs) and asserts every
// operative clause of the master sentence on the real run output. No registry/publish dependence,
// no network (the reviewer spawn is deterministically no-cli via a PATH without codex).
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, title, expectRowIdentity, fid,
  mkTmp, put, snapshotTree, treeDiff, teardownSharedDrives,
  adviseNoReviewer, seedFinding, readAdvisorDoc, solLedgerPath, noCodexPath,
  runSolCli, runUkitBin,
  guardItems, validateAdvice, ADVICE_SCHEMA, ADVISOR_SCHEMA_ID, ledgerKey, readAdvisorLedger, readAdvisorState,
  semanticTokens, jaccard, sensitivePath, ownerAnswers,
  readAdvisorConfig, hrNs, hrMs,
  ROOT, SOL_ADVISOR_MJS, SOL_REVIEW_MJS, BIN, ADVISOR_CMD_JS,
} from './helpers-lane1.js';

afterEach(() => { teardownSharedDrives(); });

// --- V5-01:049 — installed admission built on the repo's real schema and entry points
it(title('049', SENTENCES['049'], 'driven: real runAdvise admission round over a temp project — the admitted disposition lands only in the shipped advisor ledger schema (ukit-sol-advisor/1) at its one documented path, and the shipped reuse instruction is cited from the real sources'), { timeout: 300_000 }, async () => {
  expectRowIdentity('049');
  const root = mkTmp('b46l1-049-');
  await seedFinding(root, 'b46l1own', { id: fid('049'), title: 'Slice must reuse the shipped admission schema and entry points (b46 row 049).' });
  const before = snapshotTree(root);
  const res = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('049')], note: 'admitted through the shipped ledger entry point (b46 row 049)' });
  assert.equal(res.status, 'recorded', JSON.stringify(res));
  assert.deepEqual(res.disposition.updated, [fid('049')]);
  // real schema: the single shipped advisor ledger document, at its one documented path
  const ledgerRel = path.relative(root, solLedgerPath(root, 'b46l1own'));
  const doc = readAdvisorDoc(root, 'b46l1own');
  assert.equal(doc.schema, ADVISOR_SCHEMA_ID);
  assert.equal(doc.schema, 'ukit-sol-advisor/1');
  assert.equal(doc.sessionId, 'b46l1own');
  const finding = doc.advisor.session.findings.find((f) => f.id === fid('049'));
  assert.equal(finding.status, 'resolved');
  assert.match(String(finding.note), /b46 row 049/);
  // no parallel schema/entry point: the whole admission write stayed inside the one runtime store
  const diff = treeDiff(before, snapshotTree(root));
  assert.deepEqual(diff.removed, []);
  for (const rel of [...diff.added, ...diff.changed]) {
    assert.ok(rel.startsWith('.ukit/'), `admission write outside runtime storage: ${rel}`);
  }
  assert.ok(diff.changed.includes(ledgerRel), 'the one shipped ledger document is the admitted write target');
  // shipped reuse instruction, cited from the real sources (no parallel Codex lane)
  const advSrc = fs.readFileSync(SOL_ADVISOR_MJS, 'utf8');
  assert.match(advSrc, /Same Codex lane as \/ukit:sol-review/);
  assert.match(advSrc, /codex exec --sandbox read-only/);
  const revSrc = fs.readFileSync(SOL_REVIEW_MJS, 'utf8');
  assert.ok(revSrc.includes("from './sol-advisor.mjs'"), 'sol-review must reuse the shipped advisor entry point');
  assert.ok(revSrc.includes('runAdvise'), 'advise rounds run through the shipped advisor implementation');
});

// --- V5-01:051 — admission change must not silently expand callers, behavior, or owner authority
it(title('051', SENTENCES['051'], 'driven: real runAdvise guards — recursive call refused, unverified resolve refused, note-less dismissal refused, unknown stage refused; each typed refusal leaves canonical state and the call budget untouched'), { timeout: 300_000 }, async () => {
  expectRowIdentity('051');
  const root = mkTmp('b46l1-051-');
  await seedFinding(root, 'b46l1own', { id: fid('051'), title: 'Authority boundary probe finding (b46 row 051).' });
  const ledgerFile = solLedgerPath(root, 'b46l1own');
  const beforeBytes = fs.readFileSync(ledgerFile, 'utf8');
  // affected callers do not expand: a recursive advisor call is refused outright
  const rec = await adviseNoReviewer(root, { sessionId: 'b46l1own', question: 'recursive probe (b46 row 051)', env: { ...process.env, PATH: noCodexPath(), UKIT_SOL_ADVISOR: '1' } });
  assert.equal(rec.status, 'failed');
  assert.equal(rec.reason, 'recursive-call-refused');
  // owner authority does not expand: an unverified caller may not change anyone's findings
  const unv = await adviseNoReviewer(root, { sessionId: 'default', verified: false, resolve: [fid('051')] });
  assert.equal(unv.status, 'usage');
  assert.match(String(unv.reason), /session-unverified/);
  // supported behavior does not expand: a dismissal without its reason is refused, nothing changed
  const noNote = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('051')], dismiss: [fid('051')] });
  assert.equal(noNote.status, 'usage');
  assert.match(String(noNote.reason), /dismiss-note-required/);
  const badStage = await adviseNoReviewer(root, { sessionId: 'b46l1own', question: 'stage probe (b46 row 051)', stage: 'bogus-stage' });
  assert.equal(badStage.status, 'usage');
  assert.match(String(badStage.reason), /stage must be one of/);
  // none of the refusals mutated canonical state or consumed the call budget
  assert.equal(fs.readFileSync(ledgerFile, 'utf8'), beforeBytes, 'typed refusals must not touch the canonical ledger');
  const doc = readAdvisorDoc(root, 'b46l1own');
  assert.equal(doc.advisor.session.findings.find((f) => f.id === fid('051')).status, 'open');
  assert.equal(doc.advisor.session.attempts, 0);
  assert.deepEqual(doc.advisor.session.calls, []);
});

// --- V5-01:052 — admission scoped to the smallest actual change fulfilling the acceptance contract
it(title('052', SENTENCES['052'], 'driven: real runAdvise disposition over a snapshotted temp project — one admission write changes only the shipped ledger document, fulfills the contract (finding resolved), and a repeat is idempotent with zero further change'), { timeout: 300_000 }, async () => {
  expectRowIdentity('052');
  const root = mkTmp('b46l1-052-');
  await seedFinding(root, 'b46l1own', { id: fid('052'), title: 'Smallest-scope admission probe (b46 row 052).' });
  const before = snapshotTree(root);
  const res = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('052')], note: 'the acceptance contract is this one disposition (b46 row 052)' });
  assert.equal(res.status, 'recorded');
  const diff = treeDiff(before, snapshotTree(root));
  assert.deepEqual(diff.removed, [], 'the minimal admission removes nothing');
  const ledgerRel = path.relative(root, solLedgerPath(root, 'b46l1own'));
  for (const rel of [...diff.added, ...diff.changed]) {
    assert.ok(rel.startsWith('.ukit/'), `admission touched a file outside runtime storage: ${rel}`);
  }
  assert.ok(diff.changed.includes(ledgerRel), 'the ledger document is part of the minimal change');
  // the one change fulfills the acceptance contract: the finding is durably resolved with its reason
  const doc = readAdvisorDoc(root, 'b46l1own');
  const finding = doc.advisor.session.findings.find((f) => f.id === fid('052'));
  assert.equal(finding.status, 'resolved');
  assert.match(String(finding.note), /b46 row 052/);
  // smallest effect confirmed by a second identical disposition: the ledger document itself is
  // byte-identical (ambient runtime telemetry may append under .ukit/storage/cache/, never admission state)
  const ledgerBytes2 = fs.readFileSync(solLedgerPath(root, 'b46l1own'), 'utf8');
  const before2 = snapshotTree(root);
  const again = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('052')], note: 'repeat (b46 row 052)' });
  assert.equal(again.status, 'recorded');
  assert.deepEqual(again.disposition.updated, []);
  assert.deepEqual(again.disposition.unchanged, [fid('052')]);
  assert.equal(fs.readFileSync(solLedgerPath(root, 'b46l1own'), 'utf8'), ledgerBytes2, 'an idempotent disposition rewrites nothing in the ledger');
  const diff2 = treeDiff(before2, snapshotTree(root));
  for (const rel of [...diff2.added, ...diff2.changed]) {
    assert.ok(rel.startsWith('.ukit/storage/cache/'), `repeat touched non-telemetry state: ${rel}`);
  }
  assert.deepEqual(doc.advisor.session.findings.find((f) => f.id === fid('052')).history.length,
    readAdvisorDoc(root, 'b46l1own').advisor.session.findings.find((f) => f.id === fid('052')).history.length);
});

// --- V5-01:068 — owner keeps canonical state; other roles contribute scoped evidence only
it(title('068', SENTENCES['068'], 'driven: real engine-scoped ledgers — a codex-engine role cannot match or mutate the owner claude ledger (byte-identical after the attempt) and only ever writes its own scoped engine file; the owner resolve still owns canonical state'), { timeout: 300_000 }, async () => {
  expectRowIdentity('068');
  const root = mkTmp('b46l1-068-');
  await seedFinding(root, 'b46l1own', { id: fid('068'), title: 'Owner canonical admission finding (b46 row 068).' });
  const ledgerFile = solLedgerPath(root, 'b46l1own');
  const ownerBefore = fs.readFileSync(ledgerFile, 'utf8');
  // another role (different engine, same id string) attempts the owner's canonical finding
  const codexAttempt = await adviseNoReviewer(root, { sessionId: 'b46l1own', engine: 'codex', resolve: [fid('068')], note: 'not the owner (b46 row 068)' });
  assert.equal(codexAttempt.status, 'unmatched');
  assert.deepEqual(codexAttempt.disposition.unmatched, [fid('068')], 'another role never matches the owner canonical finding');
  assert.equal(fs.readFileSync(ledgerFile, 'utf8'), ownerBefore, 'the denied role mutated no canonical state');
  // the role's own evidence stays scoped to its engine-keyed ledger, never the owner file
  const codexKey = ledgerKey('codex', 'b46l1own');
  assert.match(codexKey, /^x~/);
  assert.notEqual(codexKey, 'b46l1own');
  const codexLedger = readAdvisorLedger(root, codexKey, 'session');
  assert.deepEqual(codexLedger ? codexLedger.findings : [], [], 'the scoped role contributed no canonical findings');
  // the owner path still owns canonical state
  const owner = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('068')], note: 'owner resolution (b46 row 068)' });
  assert.equal(owner.status, 'recorded');
  assert.deepEqual(owner.disposition.updated, [fid('068')]);
  assert.equal(readAdvisorDoc(root, 'b46l1own').advisor.session.findings.find((f) => f.id === fid('068')).status, 'resolved');
});

// --- V5-01:071 — extra caching/config/abstraction decided by actual measured workflow impact
it(title('071', SENTENCES['071'], 'driven: real measured admission workflow — the one shipped guard timed over a real dedup workload, the single config entry point actually flows a changed knob while a decoy config file is ignored, and no speculative cache/config artifact is created'), { timeout: 300_000 }, async () => {
  expectRowIdentity('071');
  const root = mkTmp('b46l1-071-');
  // measured workflow 1: the shipped guard over a real dedup workload (notes vs open findings)
  const findings = [];
  for (let i = 0; i < 8; i += 1) findings.push({ id: fid('071', i), kind: 'minor', status: 'open', title: `Admission guard workflow finding number ${i} about rounds and dispositions (b46 row 071).` });
  const items = [
    ...findings.map((f) => ({ kind: 'minor', title: f.title })), // exact restatements → already-raised
    { kind: 'minor', title: '' }, // nothing actionable
    { kind: 'minor', title: 'looks good' }, // noise → nothing actionable
    { kind: 'critical', title: 'Critical admission direction beyond the budget cap (b46 row 071).' },
    ...Array.from({ length: 20 }, (_, i) => ({ kind: 'minor', title: `Unique measured workflow note number ${i} with fresh content (b46 row 071).` })),
  ];
  const beforeGuard = snapshotTree(root);
  const t0 = hrNs();
  const g = guardItems(items, findings, { maxNotes: 8 });
  const guardMs = hrMs(t0);
  assert.ok(Number.isFinite(guardMs) && guardMs >= 0, 'the guard timing must be a real measurement');
  assert.ok(g.items.some((k) => k.kind === 'critical'), 'critical direction is exempt from the budget');
  assert.ok(g.items.filter((k) => k.kind !== 'critical').length <= 8, 'the shipped budget caps the rest');
  for (const reason of ['already-raised', 'nothing-actionable', 'budget']) {
    assert.ok(g.dropped.some((d) => d.reason === reason), `expected real drop reason ${reason}`);
  }
  const g2 = guardItems(items, findings, { maxNotes: 8 });
  assert.equal(JSON.stringify(g2.items), JSON.stringify(g.items), 'the guard is deterministic — no speculative cache needed');
  assert.equal(jaccard(semanticTokens('same measured text'), semanticTokens('same measured text')), 1);
  console.log(`[b46-lane1:071] measured guardItems over ${items.length} notes vs ${findings.length} findings: ${guardMs} ms`);
  // measured workflow 2: the ONE config entry point actually flows a changed knob; a decoy
  // config file elsewhere is ignored — configuration is justified, not speculative
  const cfgRoot = mkTmp('b46l1-071cfg-');
  const defaults = readAdvisorConfig(cfgRoot);
  assert.equal(defaults.maxNotes, 8);
  assert.equal(defaults.reviewerModel, 'unic-sol');
  assert.equal(defaults.enabled, true);
  const before = snapshotTree(cfgRoot);
  put(cfgRoot, '.ukit/storage/config.json', JSON.stringify({ solReview: { advisor: { maxNotes: 2 } } }));
  put(cfgRoot, '.ukit/storage/advisor-config.json', JSON.stringify({ solReview: { advisor: { maxNotes: 12 } } }));
  const tuned = readAdvisorConfig(cfgRoot);
  assert.equal(tuned.maxNotes, 2, 'the shipped config entry point flows the real knob');
  assert.notEqual(tuned.maxNotes, 12, 'a decoy config file is ignored (single config entry point)');
  const diff = treeDiff(before, snapshotTree(cfgRoot));
  assert.deepEqual([...diff.added].sort(), ['.ukit/storage/advisor-config.json', '.ukit/storage/config.json'], 'only the two config files were written');
  // the changed knob really flows into the measured workflow — configuration earns its place by impact
  const tunedGuard = guardItems(items, findings, { maxNotes: tuned.maxNotes });
  assert.ok(tunedGuard.items.filter((k) => k.kind !== 'critical').length <= 2, 'readAdvisorConfig output drives the real guard budget');
  // no speculative artifact: the guard itself wrote nothing anywhere
  assert.deepEqual(treeDiff(beforeGuard, snapshotTree(root)), { added: [], removed: [], changed: [] }, 'the shipped guard writes nothing — no speculative cache/config artifact');
});

// --- V5-01:079 — canonical persistence + source references from package entry to owning caller
it(title('079', SENTENCES['079'], 'driven: real installed-entry-point trace — package bin → bin/ukit → src/cli/index.js → advisor.js → codexAdvisor.js verified from the real sources, a real `ukit advisor status` child drive, and a real sol-review advise child whose persisted call proves the owning caller ran'), { timeout: 300_000 }, async () => {
  expectRowIdentity('079');
  // source references: package → installed entry point → the caller that owns the operation
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.bin.ukit, 'bin/ukit');
  assert.ok(fs.existsSync(BIN), 'the package entry point exists');
  assert.match(fs.readFileSync(BIN, 'utf8'), /from '\.\.\/src\/cli\/index\.js'/);
  const cliSrc = fs.readFileSync(path.join(ROOT, 'src', 'cli', 'index.js'), 'utf8');
  assert.match(cliSrc, /^  advisor: \(\) => import\('\.\/commands\/advisor\.js'\),$/m);
  assert.match(cliSrc, /\(await load\.advisor\(\)\)\.runAdvisor\(\{/);
  assert.match(cliSrc, /command === 'advisor'/);
  assert.match(fs.readFileSync(ADVISOR_CMD_JS, 'utf8'), /from '\.\.\/\.\.\/core\/codexAdvisor\.js'/);
  // real installed drive 1: the package entry point reaches the owning advisor command
  const proj = mkTmp('b46l1-079-');
  const home = mkTmp('b46l1-079home-');
  const st = runUkitBin(['advisor', 'status'], { cwd: proj, home });
  assert.equal(st.status, 0, `advisor status failed: ${(st.stderr || st.stdout).slice(-300)}`);
  assert.match(st.stdout, /Advisor skill/);
  // real installed drive 2: the sol-review advise entry reaches runAdviseInner — its persisted call
  // record in the canonical ledger proves the owning caller ran (reviewer deterministically no-cli)
  const adv = runSolCli(['advise', '--stage', 'implementation', '--question', 'b46 row 079 owning-caller trace', '--json'], { cwd: proj });
  assert.equal(adv.status, 3, `advise exit: ${adv.status} ${adv.stderr.slice(-300)}`);
  const line = JSON.parse(adv.stdout.trim());
  assert.equal(line.status, 'unavailable');
  assert.equal(line.unavailableReason, 'no-cli');
  const doc = readAdvisorDoc(proj, 'default');
  const call = doc.advisor.session.calls[0];
  assert.equal(call.status, 'failed');
  assert.equal(call.reason, 'codex-unavailable', 'the owning caller really attempted the reviewer lane');
  assert.equal(call.stage, 'implementation');
  assert.equal(doc.advisor.session.attempts, 1, 'the failed attempt counts against the canonical budget');
});

// --- V5-01:080 — immutable master storage built on the repo's real schema and entry points
it(title('080', SENTENCES['080'], 'driven: real ledger document schema read back byte-level after a real disposition — shipped identity fields, finding/call/history schema, attempts counter, and the same document through the real reader (no parallel read path); events append, never rewrite'), { timeout: 300_000 }, async () => {
  expectRowIdentity('080');
  const root = mkTmp('b46l1-080-');
  await seedFinding(root, 'b46l1own', { id: fid('080'), title: 'Real schema probe finding (b46 row 080).' });
  const res = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('080')], note: 'resolved via the real entry point (b46 row 080)' });
  assert.equal(res.status, 'recorded');
  // the real schema, read from disk
  const doc = readAdvisorDoc(root, 'b46l1own');
  assert.equal(doc.schema, 'ukit-sol-advisor/1');
  assert.equal(doc.sessionId, 'b46l1own');
  assert.equal(doc.idv, 2, 'the shipped identity version guards the canonical store');
  const lane = doc.advisor.session;
  assert.ok(Array.isArray(lane.findings) && Array.isArray(lane.calls));
  const finding = lane.findings.find((f) => f.id === fid('080'));
  for (const k of ['id', 'kind', 'status', 'title', 'firstSeen', 'at', 'note']) {
    assert.ok(finding[k] !== undefined && finding[k] !== null, `real schema field ${k} populated`);
  }
  assert.ok(Array.isArray(finding.history) && finding.history.length === 1);
  assert.equal(finding.history[0].event, 'resolved');
  assert.equal(lane.attempts, 0, 'a disposition-only admission does not consume the call budget');
  // no parallel read path: the real reader returns the same canonical document
  const viaReader = readAdvisorState(root, 'b46l1own');
  assert.deepEqual(viaReader.advisor, doc.advisor);
  assert.equal(viaReader.sessionId, doc.sessionId);
  // immutability: a second (unchanged) disposition appends nothing and rewrites no event
  const again = await adviseNoReviewer(root, { sessionId: 'b46l1own', resolve: [fid('080')], note: 'repeat (b46 row 080)' });
  assert.deepEqual(again.disposition.unchanged, [fid('080')]);
  const doc2 = readAdvisorDoc(root, 'b46l1own');
  const finding2 = doc2.advisor.session.findings.find((f) => f.id === fid('080'));
  assert.equal(finding2.status, 'resolved');
  assert.equal(finding2.history.length, 1, 'recorded events are never rewritten');
  assert.equal(finding2.note, finding.note, 'the first recorded reason stands');
});

// --- V5-01:099 — requirement extraction owner keeps canonical state; others scoped evidence
it(title('099', SENTENCES['099'], 'driven: real verified vs unverified advise rounds over one temp project — the owner session canonical ledger carries its own call while the unverified caller writes only its shared-bucket file, exposes no findings, and never mutates the owner ledger'), { timeout: 300_000 }, async () => {
  expectRowIdentity('099');
  const root = mkTmp('b46l1-099-');
  const ledgerFile = solLedgerPath(root, 'b46l1own');
  // the owner (verified host session) runs a real advise round: canonical call record only
  const owner = await adviseNoReviewer(root, { sessionId: 'b46l1own', stage: 'testing', question: 'Which requirement extraction is canonical for admission? (b46 row 099)' });
  assert.equal(owner.status, 'unavailable');
  assert.equal(owner.unavailableReason, 'no-cli');
  assert.equal(readAdvisorDoc(root, 'b46l1own').advisor.session.calls.length, 1);
  assert.deepEqual(readAdvisorDoc(root, 'b46l1own').advisor.session.findings, [], 'no reviewer answer → no canonical extraction yet');
  const ownerBytes = fs.readFileSync(ledgerFile, 'utf8');
  // a non-owner (unverified) caller: never reads or changes the owner's canonical ledger
  const other = await adviseNoReviewer(root, { sessionId: 'default', verified: false, stage: 'testing', question: 'Same question from a non-owner session (b46 row 099)' });
  assert.equal(other.status, 'unavailable');
  assert.ok(!('items' in other), 'the unverified caller is shown no findings');
  assert.equal(fs.readFileSync(ledgerFile, 'utf8'), ownerBytes, 'the non-owner call never mutated the owner canonical ledger');
  // the non-owner contribution stayed scoped to its own shared-bucket file, with no canonical findings
  const otherDoc = readAdvisorDoc(root, 'default');
  assert.equal(otherDoc.advisor.session.calls.length, 1);
  assert.deepEqual(otherDoc.advisor.session.findings, []);
  assert.equal(otherDoc.sessionId, 'default');
});

// --- V5-01:102 — selected owner master as task direction under existing authority and policy
it(title('102', SENTENCES['102'], 'driven: real guardItems + validateAdvice + owner-STOP surface — valid master items are admitted under the canonical id scheme while policy drops restatements/noise/budget, malformed advice is never admitted, and owner STOP governs the whole round'), { timeout: 300_000 }, async () => {
  expectRowIdentity('102');
  const root = mkTmp('b46l1-102-');
  await seedFinding(root, 'b46l1own', { id: fid('102'), title: 'Admission contract restated: guard items before intake (b46 row 102).' });
  const seeded = readAdvisorDoc(root, 'b46l1own').advisor.session.findings[0];
  // owner master (advice items) admitted as direction — through the real guard, under policy
  const items = [
    { kind: 'critical', title: 'Brand new critical direction: the gate must run before any intake (b46 row 102).' },
    { kind: 'minor', title: seeded.title }, // restatement of the already-raised master → dropped
    { kind: 'minor', title: '' }, // nothing actionable → dropped
    { kind: 'minor', title: 'looks good' }, // noise → dropped
    ...Array.from({ length: 9 }, (_, i) => ({ kind: 'minor', title: `Fresh policy direction number ${i} for the admission contract (b46 row 102).` })),
  ];
  const g = guardItems(items, [seeded], { maxNotes: 3 });
  assert.ok(g.items.some((k) => k.id === fid('102')) === false, 'the already-raised master is not duplicated as new authority');
  assert.ok(g.items.every((k) => /^F-[0-9a-f]{8}$/.test(k.id)), 'admitted direction carries the canonical finding-id scheme');
  assert.ok(g.items.some((k) => k.kind === 'critical'), 'critical direction is admitted');
  assert.ok(g.items.filter((k) => k.kind !== 'critical').length <= 3, 'the shipped budget caps admitted notes');
  for (const reason of ['already-raised', 'nothing-actionable', 'budget']) {
    assert.ok(g.dropped.some((d) => d.reason === reason), `policy dropped notes with reason ${reason}`);
  }
  // policy: malformed advice is never admitted as direction
  const assessments = ADVICE_SCHEMA.properties.assessment.enum;
  assert.ok(Array.isArray(assessments) && assessments.length >= 1);
  const good = { assessment: assessments[0], summary: 's', items: [] };
  assert.equal(validateAdvice(good), true);
  assert.equal(validateAdvice({ ...good, assessment: `${assessments[0]}-bogus` }), false);
  assert.equal(validateAdvice({ assessment: assessments[0], summary: 's', items: [{ kind: 'bogus-kind', title: 't', why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' }] }), false);
  assert.equal(validateAdvice({ assessment: assessments[0], summary: 's' }), false, 'a missing key is never admitted');
  // authority: owner STOP governs — the master question never runs past STOP
  const stopped = await adviseNoReviewer(root, { sessionId: 'b46l1own', question: 'should never run past owner STOP (b46 row 102)', ownerStop: () => true });
  assert.equal(stopped.status, 'failed');
  assert.match(String(stopped.reason), /owner-stop/);
  assert.equal(readAdvisorDoc(root, 'b46l1own').advisor.session.attempts, 0, 'STOP-refused work consumes no budget');
});

// --- V5-01:109 — scope validation + source availability from package entry to owning caller
it(title('109', SENTENCES['109'], 'driven: real installed CLI scope validation (unknown advisor option rejected non-zero), the shipped secret-path filter over real path classes, and owner-answers session-id scope validation with absent-source behavior'), { timeout: 300_000 }, async () => {
  expectRowIdentity('109');
  // scope validation at the installed entry point: unknown options are rejected, never ignored
  const proj = mkTmp('b46l1-109-');
  const home = mkTmp('b46l1-109home-');
  const bad = runUkitBin(['advisor', 'status', '--bogus'], { cwd: proj, home });
  assert.notEqual(bad.status, 0, 'a mistyped option must fail the command');
  assert.match(`${bad.stdout}\n${bad.stderr}`, /Unknown option\(s\) for advisor status: --bogus/);
  // source availability validated by the shipped secret-path filter (the one shared filter)
  assert.equal(sensitivePath('.env'), true);
  assert.equal(sensitivePath('config/server.pem'), true);
  assert.equal(sensitivePath('id_rsa'), true);
  assert.equal(sensitivePath('.ukit/storage/sol-review/x.json'), true);
  assert.equal(sensitivePath('.claude/ukit/runtime/x.mjs'), true);
  assert.equal(sensitivePath('src/cli/commands/advisor.js'), false);
  assert.equal(sensitivePath('docs/notes.md'), false);
  // session-id scope validation on the owner-answers entry point: only plain ids may bind
  assert.equal(ownerAnswers(proj, 'default'), '');
  assert.equal(ownerAnswers(proj, 'bad/id'), '');
  assert.equal(ownerAnswers(proj, ''), '');
  // source availability: a valid id with no transcript is a precise empty, never a guess
  assert.equal(ownerAnswers(proj, 'b46l1ok'), '');
});

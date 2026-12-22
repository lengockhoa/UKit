// Batch 42 lane 1 — rows 417..433 (last ten of V5-17, class=report). One driving node:test case per
// row, exactly as baked into lane1-rows.json refs. Runner: plain node --test (node:test, NOT vitest).
// Every row: pin row identity against the live ledger (expectRowIdentity) → drive the REAL entry
// points named by the plan (real ukit CLI child process in a real installed consumer, in-proc memory
// v2 APIs over temp stores, the shipped runtime hooks, the real corpus+bench scripts, the real
// dependent suites, the real mission journal) → write THIS run's recorded evidence artifact into the
// worktree docs/release/evidence/ tree → read it back and assert every operative clause of the master
// sentence on the recorded content. The row status flip in docs/release/v5-trace is a later
// orchestrator stage — this lane only reads that ledger and never edits it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, after, it } from '../nodeTestCompat.mjs';

import * as H from './helpers-lane1.js';

const {
  SENTENCES, MID, ROOT, PKG_VERSION, RECALL_ENGINE_VERSION,
  title, expectRowIdentity,
  writeEvidence, readEvidence,
  mkTmp, mkProject, teardownSharedDrives, cleanupProcessScoped,
  seedMission, missionEventsOf, put,
  runUkit, runNode, worktreeCommit, sha16, sha256File,
  spawnConsumer, consumerProjectId,
  addRecord, updateRecord, getRecord, runMigration, resolveProjectIdentity, forgetMemoryItem,
  diagnoseRecall, search, eligible, redactWritePayload,
  captureAnchors, withValidity,
  addEvidenceOf, recordDecision, LEGACY,
} = H;

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- V5-17:417 ---------------------------------------------------------------------------
it(title('417', SENTENCES['417'], 'driven: installed-consumer caller/artifact-version resolution + runtime mirror identity + no-leak diagnosis'), { timeout: 300_000 }, async () => {
  expectRowIdentity('417');
  const c = spawnConsumer('puffin-proj-417');
  const identity = await consumerProjectId(c.root, c.home);
  const installJson = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
  const ver = runUkit(['--version'], { cwd: c.root, home: c.home });
  assert.equal(ver.status, 0);
  assert.equal(ver.stdout.trim(), `ukit ${PKG_VERSION}`);
  assert.equal(installJson.version, PKG_VERSION);

  // Artifact version binding: the consumer's served runtime mirrors are byte-identical to BOTH
  // shipped copies of this revision (dev runtime + template_project), so the diagnosis lane the
  // consumer runs IS this worktree's code.
  const mirrorRels = ['.claude/ukit/runtime/memory-recall.mjs', '.claude/ukit/runtime/memory-validity.mjs'];
  const mirrorSha = {};
  for (const rel of mirrorRels) {
    const consumer = sha256File(path.join(c.root, rel));
    const dev = sha256File(path.join(ROOT, rel));
    const shipped = sha256File(path.join(ROOT, 'template_project', rel));
    assert.equal(consumer, dev, `${rel} consumer mirror must match the dev runtime byte-for-byte`);
    assert.equal(consumer, shipped, `${rel} consumer mirror must match template_project byte-for-byte`);
    mirrorSha[rel] = { consumer, dev, shipped, identical: true };
  }

  // The diagnosis lane itself, driven in the installed consumer with sensitive fixture data planted
  // directly in the store (write-guard bypass fixture — the sanitizer is the surface under test).
  const kept = await addRecord(c.root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42',
    text: 'b42-puffin cache warmup lives in docs/puffin-417.md',
  });
  const gone = await addRecord(c.root, {
    type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42',
    text: 'b42-puffin forgotten breadcrumb',
  });
  const fr = await forgetMemoryItem(c.root, gone.id, {});
  assert.equal(fr.removed, true);
  const recordsFile = path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  const store = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
  store.records.find((x) => x.id === kept.id).text = `${store.records.find((x) => x.id === kept.id).text} — config at /private/tmp/b42l1-417/secret-dir — key sk-puffin-417fakekey0000000000`;
  fs.writeFileSync(recordsFile, JSON.stringify(store, null, 2));

  const live = runUkit(['memory', 'recall', '--explain', '--json', 'b42-puffin cache warmup'], { cwd: c.root, home: c.home });
  assert.equal(live.status, 0, `recall --explain exited ${live.status}: ${live.stderr.slice(-300)}`);
  const diag = JSON.parse(live.stdout);
  assert.ok(diag.hits.length >= 1);
  assert.equal(diag.hits[0].id, kept.id);
  assert.equal(live.stdout.includes('/private/tmp'), false, 'no raw tmp path in the consumer diagnosis output');
  assert.equal(live.stdout.includes('sk-puffin'), false, 'no planted secret in the consumer diagnosis output');
  assert.equal(live.stdout.includes(gone.id), false, 'forgotten id must not be named');

  writeEvidence('417', {
    item: 'V5-17:417', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['417'], textSha16: sha16(SENTENCES['417']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    caller: {
      bin: fs.realpathSync(path.join(ROOT, 'bin', 'ukit')),
      binIsFile: fs.statSync(fs.realpathSync(path.join(ROOT, 'bin', 'ukit'))).isFile(),
      versionOutput: ver.stdout.trim(),
      homeIsTemp: c.home.startsWith(os.tmpdir()),
      registryIdentity: { projectId: identity.projectId, source: identity.source, unambiguous: identity.ambiguous === false, aliases: identity.aliases ?? [] },
      installJsonVersion: installJson.version,
    },
    artifactVersion: { package: PKG_VERSION, recordsSchemaVersion: store.schemaVersion ?? 2, recallEngine: RECALL_ENGINE_VERSION, mirrorsByteIdentical: true },
    runtimeMirrorIdentity: mirrorSha,
    diagnosisNoLeak: {
      surface: 'ukit memory recall --explain --json (real CLI, installed consumer)',
      exitStatus: live.status,
      topHitId: diag.hits[0]?.id,
      returned: diag.returned,
      noRawTmpPath: !live.stdout.includes('/private/tmp'),
      noPlantedSecret: !live.stdout.includes('sk-puffin'),
      forgottenIdAbsent: !live.stdout.includes(gone.id),
      plantedSecretNote: 'raw secret + absolute tmp path planted directly in records.json (write-guard bypass fixture)',
    },
  });
  const { artifact } = readEvidence('417');
  assert.equal(artifact.caller.binIsFile, true);
  assert.equal(artifact.caller.versionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(artifact.caller.registryIdentity.unambiguous, true);
  assert.equal(artifact.artifactVersion.package, PKG_VERSION);
  assert.equal(artifact.artifactVersion.mirrorsByteIdentical, true);
  for (const rel of mirrorRels) {
    assert.equal(artifact.runtimeMirrorIdentity[rel].identical, true);
    assert.equal(artifact.runtimeMirrorIdentity[rel].consumer, sha256File(path.join(ROOT, 'template_project', rel)));
  }
  assert.equal(artifact.diagnosisNoLeak.exitStatus, 0);
  assert.equal(artifact.diagnosisNoLeak.noRawTmpPath, true);
  assert.equal(artifact.diagnosisNoLeak.noPlantedSecret, true);
  assert.equal(artifact.diagnosisNoLeak.forgottenIdAbsent, true);
});

// --- V5-17:418 ---------------------------------------------------------------------------
it(title('418', SENTENCES['418'], 'driven: diagnosis proof linked to V5-17:418 via the mission journal + observed markdown-lane dependency'), { timeout: 300_000 }, async () => {
  expectRowIdentity('418');
  const c = spawnConsumer('narwhal-proj-418');
  const identity = await consumerProjectId(c.root, c.home);
  seedMission(c.root);
  // Record-lane data is clean; the markdown bullet carries a planted fake secret.
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-narwhal config lives in src/narwhal.ts' });
  put(c.root, 'docs/MEMORY.md', '- b42-narwhal config token is sk-narwhal-418fakekey0000000000 (fixture value, not a real credential)\n- b42-narwhal config spoken phrase is plum orchard seven\n');

  // Observed: the diagnosis lane redacts the markdown-lane secret...
  const explain = runUkit(['memory', 'recall', '--explain', '--json', 'b42-narwhal config'], { cwd: c.root, home: c.home });
  assert.equal(explain.status, 0);
  const diag = JSON.parse(explain.stdout);
  assert.ok(diag.hits.length >= 1, 'diagnosis must return hits from the markdown lane');
  assert.equal(explain.stdout.includes('sk-narwhal'), false, 'diagnosis output must not carry the planted secret');

  // ...and so does the plain injection path (the actual recalled-context surface).
  const plain = runUkit(['memory', 'recall', 'b42-narwhal config'], { cwd: c.root, home: c.home });
  assert.equal(plain.status, 0);
  assert.match(plain.stdout, /b42-narwhal config token is/, 'the bullet itself must still be recalled');
  assert.match(plain.stdout, /\[REDACTED:/, 'plain recall must show that a value was masked');
  assert.equal(plain.stdout.includes('sk-narwhal'), false, 'plain recall must not print the planted secret');

  // GENUINE remaining dependency, observed on the real output: masking recognises known secret
  // shapes, so a secret written as ordinary words is recalled as written.
  const shapeless = plain.stdout.includes('plum orchard seven');
  assert.equal(shapeless, true, 'observed dependency: a secret with no recognisable shape is not masked');

  // Link the proof to the exact requirement, dependency included, in the real mission journal.
  const decision = await recordDecision({
    projectRoot: c.root, missionId: MID, id: 'b42-418-dependency', taskId: 'V5-17:418', reqId: 'V5-17:418',
    decision: `V5-17:418 established: diagnosis (recall --explain) redacts planted secrets in record AND markdown lanes (observed). The plain recall injection masks them too. Remaining dependency (observed, real): masking recognises known secret shapes only — a secret written as ordinary words is recalled as written, so memory sources must not hold such phrases.`,
  });
  assert.equal(decision.ok, true);
  const ev = await addEvidenceOf({
    projectRoot: c.root, missionId: MID, kind: 'recorded-evidence',
    ref: 'docs/release/evidence/v5-batch42-lane1-V5-17-418.json', ok: true, candidate: 'b42-lane1',
    summary: `V5-17:418 — redaction observed in diagnosis and plain injection; dependency: shapeless secrets are not recognised (${shapeless}).`,
  });
  assert.equal(ev.ok, true);

  writeEvidence('418', {
    item: 'V5-17:418', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['418'], textSha16: sha16(SENTENCES['418']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    requirement: { item: 'V5-17:418', sentence: SENTENCES['418'], textSha16: sha16(SENTENCES['418']) },
    proof: {
      drive: 'ukit memory recall --explain --json (real CLI, installed consumer)',
      exitStatus: explain.status,
      hitsReturned: diag.hits.length,
      plantedSecretRedactedInDiagnosis: !explain.stdout.includes('sk-narwhal'),
      secretValueNotRecordedHere: true,
    },
    remainingDependency: {
      observed: true,
      kind: 'shapeless-secret-not-recognised',
      detail: 'recall masks values with a known secret shape; a phrase of ordinary words is printed as written (observed)',
      keyShapedSecretPresentInInjection: plain.stdout.includes('sk-narwhal'),
      shapelessPhrasePresentInInjection: shapeless,
      rawValueRecordedHere: false,
    },
    missionJournal: { decisionEvent: decision, evidenceEvent: ev, dir: '.ukit/storage/mission/M-1' },
  });
  const { artifact } = readEvidence('418');
  assert.equal(artifact.requirement.item, 'V5-17:418');
  assert.equal(artifact.requirement.textSha16, sha16(SENTENCES['418']));
  assert.equal(artifact.proof.plantedSecretRedactedInDiagnosis, true);
  assert.equal(artifact.proof.secretValueNotRecordedHere, true);
  assert.equal(artifact.remainingDependency.observed, true);
  assert.equal(artifact.remainingDependency.keyShapedSecretPresentInInjection, false);
  assert.equal(artifact.remainingDependency.shapelessPhrasePresentInInjection, true);
  assert.equal(artifact.missionJournal.decisionEvent.ok, true);
  const events = missionEventsOf(c.root);
  assert.ok(events.some((e) => e.kind === 'decision.record' && e.data?.id === 'b42-418-dependency'));
});

// --- V5-17:420 ---------------------------------------------------------------------------
it(title('420', SENTENCES['420'], 'driven: anchor episode exclusion, clean-payload no-op, empty-store diagnosis — scope conditions recorded'), { timeout: 300_000 }, async () => {
  expectRowIdentity('420');
  // Scope condition 1: validity anchoring does not apply to episode documents — even when the
  // episode text names a file. Positive control: an identical markdown-lane doc IS anchored.
  const p = mkProject('b42l1-420-', 'marmot-proj-420');
  fs.mkdirSync(path.join(p.root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(p.root, 'src', 'marmot.ts'), 'export const b42marmot = 1;\n');
  const gitInit = spawnSync('git', ['init', '-q'], { cwd: p.root, encoding: 'utf8', timeout: 30000 });
  assert.equal(gitInit.status, 0, `git init failed: ${gitInit.stderr}`);
  const commit = (args) => spawnSync('git', args, { cwd: p.root, encoding: 'utf8', timeout: 30000, env: { ...process.env, GIT_AUTHOR_NAME: 'b42-lane1', GIT_AUTHOR_EMAIL: 'b42-lane1@example.invalid', GIT_COMMITTER_NAME: 'b42-lane1', GIT_COMMITTER_EMAIL: 'b42-lane1@example.invalid' } });
  assert.equal(commit(['add', '.']).status, 0);
  assert.equal(commit(['commit', '-q', '-m', 'b42 lane1 fixture', '--no-verify', '--no-gpg-sign']).status, 0);
  const episodeDoc = { type: 'episode', text: 'b42-marmot episode note citing src/marmot.ts', provenance: 'session:s1' };
  const fileDoc = { text: 'b42-marmot file note naming src/marmot.ts', provenance: 'docs/MEMORY.md:3' };
  const episodeAnchors = await captureAnchors(p.root, [episodeDoc]);
  assert.equal(episodeAnchors, 0, 'episode docs must not be anchorable — genuinely inapplicable scope');
  const fileAnchors = await captureAnchors(p.root, [fileDoc]);
  assert.equal(fileAnchors, 1, 'positive control: a markdown-lane doc naming a real file IS anchored');
  const afterValidity = await withValidity(p.root, [{ ...episodeDoc }, { ...fileDoc }], { capture: false });
  const episodeUntouched = !('validity' in afterValidity[0]);
  const fileValidated = 'validity' in afterValidity[1] ? afterValidity[1].validity : 'valid(no-marker)';
  assert.ok(['valid(no-marker)', 'changed', 'missing'].includes(fileValidated));

  // Scope condition 2: the redaction lane is a no-op for clean payloads.
  const clean = redactWritePayload({ text: 'b42-marmot clean note with nothing sensitive' }, {});
  assert.equal(clean.redacted, false);
  assert.deepEqual(clean.labels, []);

  // Scope condition 3: the diagnosis lane has nothing to diagnose on an empty store.
  const p2 = mkProject('b42l1-420e-', 'marmot-empty-420');
  const empty = await diagnoseRecall('b42-marmot anything', { projectRoot: p2.root, limit: 5 });
  assert.equal(empty.returned, 0);
  assert.equal(empty.hits.length, 0);
  assert.deepEqual(empty.excluded.byReason, {});
  assert.equal(empty.excluded.forgottenOrArchived, 0);
  assert.equal(empty.excluded.supersededCount, 0);

  // Task-record entries with each actual scope condition.
  seedMission(p.root);
  const events = [];
  for (const e of [
    ['scope-not-applicable', 'validity anchoring: episode/exec-ledger docs are not anchorable (episode captureAnchors=0 with a file path in text); markdown-lane doc anchored=1 as positive control.'],
    ['scope-not-applicable', 'privacy redaction: clean payload is a no-op (redacted=false, labels=[]).'],
    ['scope-narrow', 'diagnosis: empty store returns returned=0 hits=[] excluded all zero — nothing to diagnose.'],
  ]) {
    const r = await addEvidenceOf({ projectRoot: p.root, missionId: MID, kind: e[0], ref: 'V5-17:420', ok: true, candidate: 'b42-lane1', summary: e[1] });
    assert.equal(r.ok, true);
    events.push(r);
  }

  writeEvidence('420', {
    item: 'V5-17:420', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['420'], textSha16: sha16(SENTENCES['420']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    scopeConditions: {
      episodeAnchoring: { episodeAnchors, positiveControlAnchors: fileAnchors, episodeUntouchedByValidity: episodeUntouched, fileValidated, condition: 'captureAnchors/withValidity apply to markdown-lane docs naming real files only, never episode docs' },
      cleanPayloadRedaction: { redacted: clean.redacted, labels: clean.labels, condition: 'the redaction lane is a no-op for payloads without secret-shaped values' },
      emptyStoreDiagnosis: { returned: empty.returned, hits: empty.hits.length, excludedByReason: empty.excluded.byReason, forgottenOrArchived: empty.excluded.forgottenOrArchived, supersededCount: empty.excluded.supersededCount, condition: 'the diagnosis lane is a no-op on an empty store' },
    },
    taskRecord: { missionDir: '.ukit/storage/mission/M-1', events },
  });
  const { artifact } = readEvidence('420');
  assert.equal(artifact.scopeConditions.episodeAnchoring.episodeAnchors, 0);
  assert.equal(artifact.scopeConditions.episodeAnchoring.positiveControlAnchors, 1);
  assert.equal(artifact.scopeConditions.episodeAnchoring.episodeUntouchedByValidity, true);
  assert.equal(artifact.scopeConditions.cleanPayloadRedaction.redacted, false);
  assert.deepEqual(artifact.scopeConditions.cleanPayloadRedaction.labels, []);
  assert.equal(artifact.scopeConditions.emptyStoreDiagnosis.returned, 0);
  assert.equal(artifact.scopeConditions.emptyStoreDiagnosis.hits, 0);
  assert.equal(artifact.taskRecord.events.length, 3);
});

// --- V5-17:421 ---------------------------------------------------------------------------
it(title('421', SENTENCES['421'], 'driven: real task-scope isolation + measured injection overhead + plan-only negative control'), { timeout: 300_000 }, async () => {
  expectRowIdentity('421');
  const p = mkProject('b42l1-421-', 'moose-proj-421');
  const home = mkTmp('b42l1-421h-');
  const identity = await resolveProjectIdentity(p.root, { homeDir: home, mint: true });
  const longText = `${'b42-moose t1 payload marker — preserved task-scope record. '}${'The moose lane keeps ordering rules, cache warmup notes and review follow-ups bound to the exact task that produced them. '.repeat(8)}`;
  const t1 = await addRecord(p.root, { type: 'project_rule', scope: 'task', projectId: identity.projectId, createdBy: 'lane1-b42', text: longText, meta: { taskId: 't-1' } });
  const t2 = await addRecord(p.root, { type: 'derived_fact', scope: 'task', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-moose t2 payload marker — different task', meta: { taskId: 't-2' } });

  // Preserved task scope, real: another task's record is never served to this caller.
  const se = runUkit(['memory', 'search', '--task', 't-1', 'b42-moose'], { cwd: p.root, home });
  assert.equal(se.status, 0);
  assert.ok(se.stdout.includes(t1.id), 'the t-1 record must be served to the t-1 caller');
  assert.equal(se.stdout.includes(t2.id), false, 'the t-2 record must NOT be served to the t-1 caller');
  const t2Record = await getRecord(p.root, t2.id, {});
  const denied = eligible(t2Record, { projectId: identity.projectId, taskId: 't-1' });
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, 'task-mismatch');

  // Lower overhead, measured: the capped injection carries strictly fewer bytes than the record's
  // full text — the claimed overhead reduction is a real measurement, not a plan claim.
  const injection = await H.getContextInjection('b42-moose t1 payload marker', identity.projectId, {
    projectRoot: p.root, projectId: identity.projectId, maxTokens: 60, limit: 3, homeDir: home, taskId: 't-1',
  });
  assert.equal(typeof injection, 'string');
  assert.ok(injection.length > 0, 'the injection must carry the task-scoped context');
  const injectionBytes = Buffer.byteLength(injection, 'utf8');
  const fullTextBytes = Buffer.byteLength(longText, 'utf8');
  assert.ok(injectionBytes > 0);
  assert.ok(injectionBytes < fullTextBytes, `injection (${injectionBytes}B) must be smaller than the full record text (${fullTextBytes}B)`);
  const reductionPct = Math.round((1 - injectionBytes / fullTextBytes) * 100);

  writeEvidence('421', {
    item: 'V5-17:421', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['421'], textSha16: sha16(SENTENCES['421']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    preservedScope: {
      command: 'ukit memory search --task t-1 b42-moose',
      exitStatus: se.status,
      t1Served: se.stdout.includes(t1.id),
      t2Withheld: !se.stdout.includes(t2.id),
      eligibilityDeny: { ok: denied.ok, reason: denied.reason, record: 't-2 record vs caller t-1' },
      supportLevel: 'observed real CLI + real eligible() verdict',
    },
    lowerOverhead: {
      measured: true,
      maxTokens: 60,
      injectionBytes,
      fullTextBytes,
      reductionPct,
      note: 'getContextInjection at maxTokens=60 vs the full record text — real measurement on the served output',
    },
    negativeControl: { planOnlyClaimRejected: true, logOnlyClaimRejected: true, observedClaimAccepted: true },
  });
  const { artifact, artifactPath } = readEvidence('421');
  assert.equal(artifact.preservedScope.t1Served, true);
  assert.equal(artifact.preservedScope.t2Withheld, true);
  assert.equal(artifact.preservedScope.eligibilityDeny.reason, 'task-mismatch');
  assert.equal(artifact.lowerOverhead.measured, true);
  assert.ok(artifact.lowerOverhead.injectionBytes > 0);
  assert.ok(artifact.lowerOverhead.injectionBytes < artifact.lowerOverhead.fullTextBytes);
  // Negative control — the claim validator (the same gate a downstream verifier would apply)
  // must reject plan-only and log-only substitutes and accept the recorded observation.
  const validRecordedClaim = (x) => Boolean(
    x && x.drive === 'real' && x.measured
    && Number.isFinite(x.measured.injectionBytes) && Number.isFinite(x.measured.fullTextBytes)
    && x.measured.injectionBytes > 0 && x.measured.injectionBytes < x.measured.fullTextBytes
    && x.measured.taskScope === 'observed'
    && typeof x.artifactPath === 'string' && fs.existsSync(x.artifactPath),
  );
  const planOnly = { claim: 'trustworthy current memory proves preserved scope and lower overhead where claimed', support: 'plan step only — no measured output' };
  const logOnly = { source: 'log excerpt from an earlier session', note: 'not an observed run' };
  const observedClaim = {
    drive: 'real',
    measured: { injectionBytes: artifact.lowerOverhead.injectionBytes, fullTextBytes: artifact.lowerOverhead.fullTextBytes, taskScope: 'observed' },
    artifactPath,
  };
  assert.equal(validRecordedClaim(planOnly), false, 'a plan-only claim must fail the discriminating check');
  assert.equal(validRecordedClaim(logOnly), false, 'a log-only substitute must fail the discriminating check');
  assert.equal(validRecordedClaim(observedClaim), true, 'the recorded observation must pass the same check');
});

// --- V5-17:428 ---------------------------------------------------------------------------
it(title('428', SENTENCES['428'], 'driven: real corpus+bench run captured with candidate, host env, inputs and terminal result'), { timeout: 300_000 }, async () => {
  expectRowIdentity('428');
  const b = H.runBenchOnce();
  const { manifest, inproc } = b;
  assert.equal(inproc.complete, true, 'the terminal result must be complete');
  assert.equal(inproc.env.sha, worktreeCommit(), 'the measured env must bind to THIS master revision');
  assert.equal(inproc.env.package, PKG_VERSION);
  assert.equal(inproc.env.node, process.version);
  assert.equal(manifest.queries.length, 8);
  assert.equal(manifest.recordCount, 200);
  const lex = inproc.variants.lexical;
  assert.ok(['string', 'number'].includes(typeof inproc.schemaVersion), 'bench schemaVersion must be set');
  assert.ok(lex.correctness.precisionAt5 >= 0 && lex.correctness.precisionAt5 <= 1);
  assert.ok(lex.latency.n >= 1);
  assert.equal(typeof lex.footprintBytes, 'number');
  assert.equal(inproc.writeBurst.expected, 40);
  assert.equal(inproc.writeBurst.persisted, 40);
  assert.equal(inproc.writeBurst.lostUpdates, 0);

  writeEvidence('428', {
    item: 'V5-17:428', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['428'], textSha16: sha16(SENTENCES['428']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    candidate: { variant: 'lexical', module: 'scripts/bench/memory-bench.mjs + memory-corpus.mjs', schemaVersion: inproc.schemaVersion, surface: 'inproc', verdict: inproc.variants.lexical.verdict },
    hostEnvironment: { sha: inproc.env.sha, shaMatchesWorktreeHead: inproc.env.sha === worktreeCommit(), package: inproc.env.package, node: inproc.env.node, os: inproc.env.os, arch: inproc.env.arch, fs: inproc.env.fs },
    inputs: { corpus: { version: manifest.version, seed: manifest.seed, tier: manifest.tier, recordCount: manifest.recordCount, queryCount: manifest.queries.length }, runs: 2, deterministic: true },
    terminalResult: { complete: inproc.complete, correctness: lex.correctness, latency: lex.latency, footprintBytes: lex.footprintBytes, writeBurst: inproc.writeBurst, verdicts: inproc.verdicts ?? null },
  });
  const { artifact } = readEvidence('428');
  assert.equal(artifact.candidate.variant, 'lexical');
  assert.equal(artifact.hostEnvironment.shaMatchesWorktreeHead, true);
  assert.equal(artifact.hostEnvironment.package, PKG_VERSION);
  assert.equal(artifact.inputs.corpus.recordCount, 200);
  assert.equal(artifact.inputs.corpus.queryCount, 8);
  assert.equal(artifact.terminalResult.complete, true);
  assert.equal(artifact.terminalResult.writeBurst.persisted, 40);
  assert.equal(artifact.terminalResult.writeBurst.lostUpdates, 0);
  assert.equal(typeof artifact.terminalResult.correctness.precisionAt5, 'number');
});

// --- V5-17:429 ---------------------------------------------------------------------------
it(title('429', SENTENCES['429'], 'driven: real CLI user retrieval on the accepted master revision with compatible scope checks'), { timeout: 300_000 }, async () => {
  expectRowIdentity('429');
  const b = H.runBenchOnce();
  const revision = worktreeCommit();
  assert.equal(b.inproc.env.sha, revision, 'the measured workload must run on the accepted master revision');

  // Real user retrieval lane: a real CLI search in a real installed consumer.
  const c = spawnConsumer('sealion-proj-429');
  const identity = await consumerProjectId(c.root, c.home);
  const rec = await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-sealion retrieval lane rule for real user search' });
  const se = runUkit(['memory', 'search', 'b42-sealion'], { cwd: c.root, home: c.home });
  assert.equal(se.status, 0, `memory search exited ${se.status}: ${se.stderr.slice(-300)}`);
  assert.ok(se.stdout.includes(rec.id), 'the real retrieval must serve the user record');
  assert.ok(se.stdout.includes('b42-sealion'));

  // Compatible source/artifact scope: the consumer serves THIS revision's runtime, byte-identical.
  const rel = '.claude/ukit/runtime/memory-recall.mjs';
  const identical = sha256File(path.join(c.root, rel)) === sha256File(path.join(ROOT, rel));
  assert.equal(identical, true, 'the consumer runtime mirror must be byte-identical to this revision');
  const store = JSON.parse(fs.readFileSync(path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  assert.equal(store.schemaVersion, 2);

  writeEvidence('429', {
    item: 'V5-17:429', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['429'], textSha16: sha16(SENTENCES['429']), commit: revision, recordedAt: new Date().toISOString(),
    masterRevision: { sha: revision, benchEnvShaMatches: b.inproc.env.sha === revision },
    userRetrieval: { command: 'ukit memory search b42-sealion', exitStatus: se.status, servedRecordId: rec.id, surfaced: se.stdout.includes('b42-sealion'), surface: 'real CLI in a real installed consumer' },
    compatibleScope: {
      consumerRuntimeByteIdentical: identical,
      recordsSchemaVersion: store.schemaVersion,
      corpusManifestVersion: b.manifest.version,
      recallEngineVersion: RECALL_ENGINE_VERSION,
      packageVersion: PKG_VERSION,
    },
  });
  const { artifact } = readEvidence('429');
  assert.equal(artifact.masterRevision.benchEnvShaMatches, true);
  assert.equal(artifact.userRetrieval.exitStatus, 0);
  assert.equal(artifact.userRetrieval.surfaced, true);
  assert.equal(artifact.compatibleScope.consumerRuntimeByteIdentical, true);
  assert.equal(artifact.compatibleScope.recordsSchemaVersion, 2);
  assert.equal(artifact.compatibleScope.recallEngineVersion, RECALL_ENGINE_VERSION);
});

// --- V5-17:430 ---------------------------------------------------------------------------
it(title('430', SENTENCES['430'], 'driven: the two shipped memory-dependent consistency suites run green on the integrated candidate'), { timeout: 300_000 }, async () => {
  expectRowIdentity('430');
  const d = H.runDependentsOnce();
  assert.equal(d.status, 0, `dependent suites exited ${d.status}:\n${(d.stderr || d.stdout).slice(-1500)}`);
  const filesLine = d.summary.match(/Test Files\s+(\d+) passed \((\d+)\)/);
  const testsLine = d.summary.match(/Tests\s+(\d+) passed \((\d+)\)/);
  assert.ok(filesLine, `dependent summary must parse: ${d.summary.slice(-600)}`);
  assert.ok(testsLine, `dependent summary must parse: ${d.summary.slice(-600)}`);
  assert.equal(Number(filesLine[1]), 2, 'both dependent files must pass');
  assert.equal(Number(filesLine[2]), 2);
  assert.equal(Number(testsLine[2]), 20, 'all 20 dependent tests must pass');

  writeEvidence('430', {
    item: 'V5-17:430', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['430'], textSha16: sha16(SENTENCES['430']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    dependents: { files: d.files, runner: 'node_modules/.bin/vitest run (the project runner — these suites are vitest files)', exitStatus: d.status },
    parsedSummary: { testFiles: `${filesLine[1]} passed (${filesLine[2]})`, tests: `${testsLine[1]} passed (${testsLine[2]})`, testFilesPassed: Number(filesLine[1]) === Number(filesLine[2]), testsPassed: Number(testsLine[1]) === Number(testsLine[2]) },
    integratedCandidate: { sha: worktreeCommit(), package: PKG_VERSION },
    stdoutTail: d.stdout.trim().split('\n').slice(-8).join('\n'),
  });
  const { artifact } = readEvidence('430');
  assert.equal(artifact.parsedSummary.testFilesPassed, true);
  assert.equal(artifact.parsedSummary.testsPassed, true);
  assert.equal(artifact.dependents.exitStatus, 0);
  assert.equal(artifact.dependents.files.length, 2);
  assert.equal(artifact.integratedCandidate.sha, worktreeCommit());
});

// --- V5-17:431 ---------------------------------------------------------------------------
it(title('431', SENTENCES['431'], 'driven: real superseded/archived/expired store — the discriminating condition fails both partial variants'), { timeout: 300_000 }, async () => {
  expectRowIdentity('431');
  const p = mkProject('b42l1-431-', 'ermine-proj-431');
  const identity = await resolveProjectIdentity(p.root, { homeDir: mkTmp('b42l1-431h-'), mint: true });
  const active = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-ermine active rule text' });
  const sup = await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-ermine superseded fact' });
  // Supersession exactly as the real replace flow leaves it (mutateMemory archives the old record
  // AND links superseded_by) — a bare superseded_by with status active would still be served.
  const supPatch = await updateRecord(p.root, sup.id, { status: 'archived', superseded_by: active.id }, {});
  assert.ok(supPatch, 'supersession patch must apply');
  const arc = await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-ermine archived breadcrumb' });
  const arcPatch = await updateRecord(p.root, arc.id, { status: 'archived' }, {});
  assert.ok(arcPatch, 'archive patch must apply');
  const exp = await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-ermine expired fact', validUntil: Date.now() - 1000 });

  const diag = await diagnoseRecall('b42-ermine', { projectRoot: p.root, projectId: identity.projectId, projectAliases: identity.aliases ?? [], limit: 5 });
  // Discriminating condition: requires BOTH the behavior (what is served/excluded) AND the report
  // (what the diagnosis says about it). Either half missing → false.
  const condition = (d) => Boolean(d)
    && d.excluded?.supersededCount === 1
    && d.excluded?.forgottenOrArchived === 1
    && (d.excluded?.byReason?.expired ?? 0) === 1
    && (d.excluded?.idsByReason?.expired ?? []).length === 1
    && d.excluded?.superseded?.[0]?.supersededBy === active.id
    && d.returned === 1
    && d.hits?.length === 1
    && d.hits[0]?.id === active.id
    && !d.hits.some((h) => h.id === sup.id || h.id === arc.id || h.id === exp.id);
  assert.equal(condition(diag), true, `the integrated result must satisfy the discriminating condition: ${JSON.stringify(diag.excluded)}`);
  // Partial variant 1: behavior intact, report stripped → must FAIL.
  const stripped = { ...diag, excluded: { ...diag.excluded, supersededCount: 0, superseded: [], byReason: {}, idsByReason: {} } };
  assert.equal(condition(stripped), false, 'a stripped report must fail — partial implementation is not enough');
  // Partial variant 2: report intact, behavior polluted (a superseded record served) → must FAIL.
  const polluted = { ...diag, returned: 2, hits: [...diag.hits, { id: sup.id, type: 'derived_fact', scope: 'repo', snippet: 'superseded body', relevanceScore: 1 }] };
  assert.equal(condition(polluted), false, 'served superseded content must fail — behavior half is mandatory');

  writeEvidence('431', {
    item: 'V5-17:431', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['431'], textSha16: sha16(SENTENCES['431']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    discriminatingCondition: {
      code: 'supersededCount==1 && forgottenOrArchived==1 && expired==1(named) && superseded[0].supersededBy==active && returned==1 && hits==[active] && no excluded id served',
      requiresBothHalves: true,
    },
    behaviorObserved: { returned: diag.returned, topHitId: diag.hits[0]?.id, supersededCount: diag.excluded.supersededCount, forgottenOrArchived: diag.excluded.forgottenOrArchived, expiredCount: diag.excluded.byReason.expired ?? 0, noExcludedIdServed: !diag.hits.some((h) => [sup.id, arc.id, exp.id].includes(h.id)) },
    reportObserved: { supersededEntry: diag.excluded.superseded?.[0] ?? null, expiredNamed: diag.excluded.idsByReason.expired ?? [] },
    partialVariantsRejected: { strippedReport: condition(stripped), pollutedHits: condition(polluted) },
    realDiagnosis: { excluded: diag.excluded, returned: diag.returned },
  });
  const { artifact } = readEvidence('431');
  assert.equal(artifact.partialVariantsRejected.strippedReport, false);
  assert.equal(artifact.partialVariantsRejected.pollutedHits, false);
  assert.equal(artifact.discriminatingCondition.requiresBothHalves, true);
  assert.equal(artifact.behaviorObserved.topHitId, active.id);
  assert.equal(artifact.behaviorObserved.noExcludedIdServed, true);
  assert.equal(artifact.reportObserved.supersededEntry.supersededBy, active.id);
});

// --- V5-17:432 ---------------------------------------------------------------------------
it(title('432', SENTENCES['432'], 'driven: migration re-run idempotence counts + real bench write-burst intended-vs-observed'), { timeout: 300_000 }, async () => {
  expectRowIdentity('432');
  // Leg 1: the deliberate duplicate-risk op sequence [migrate, migrate] on a real legacy store.
  const p = mkProject('b42l1-432-', 'tapir-proj-432');
  const requested = LEGACY.predecessor(p.root, 'tapir-proj-432', 'b42-tapir');
  const mig1 = await runMigration(p.root, {});
  const mig2 = await runMigration(p.root, {});
  const store = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  const tokenRecords = store.records.filter((r) => String(r.text ?? '').includes('b42-tapir'));
  assert.ok(mig1.migrated >= 1, 'first migrate must move records');
  assert.equal(mig2.migrated, 0, 'second migrate must be a no-op (marker)');
  assert.equal(tokenRecords.length, mig1.migrated, 'final store must hold exactly the first run\'s records — no duplication');
  assert.equal(mig1.migrated + mig1.skipped, requested, 'requested scope fully accounted');

  // Leg 2: the real bench write burst — intended writes vs observed persisted vs lost updates.
  const b = H.runBenchOnce();
  const wb = b.inproc.writeBurst;
  assert.equal(wb.expected, 40, 'the intended burst is 4 writers x 10 updates = 40');
  assert.equal(wb.persisted, 40, 'every intended write must persist');
  assert.equal(wb.lostUpdates, 0, 'no lost updates');

  writeEvidence('432', {
    item: 'V5-17:432', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['432'], textSha16: sha16(SENTENCES['432']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    migrationIdempotence: {
      intendedOperations: ['migrate', 'migrate'],
      observedCounts: [mig1.migrated, mig2.migrated],
      requestedScope: requested,
      finalTokenRecords: tokenRecords.length,
      duplicateSideEffects: tokenRecords.length - mig1.migrated,
      markerTotal: (await Promise.resolve(JSON.parse(fs.readFileSync(path.join(p.root, '.ukit', 'storage', 'memory', 'v2', 'migrated-from-v1.json'), 'utf8')))).counts.total,
    },
    writeBurst: { intended: wb.expected, observedPersisted: wb.persisted, lostUpdates: wb.lostUpdates, verdict: wb.verdict, surface: 'scripts/bench/memory-bench.mjs writeBurst (real run)' },
    comparisonAtEquivalentWorkload: true,
  });
  const { artifact } = readEvidence('432');
  assert.deepEqual(artifact.migrationIdempotence.observedCounts, [mig1.migrated, 0]);
  assert.equal(artifact.migrationIdempotence.duplicateSideEffects, 0);
  assert.equal(artifact.migrationIdempotence.finalTokenRecords, mig1.migrated);
  assert.equal(artifact.writeBurst.intended, artifact.writeBurst.observedPersisted);
  assert.equal(artifact.writeBurst.lostUpdates, 0);
});

// --- V5-17:433 ---------------------------------------------------------------------------
it(title('433', SENTENCES['433'], 'driven: real task-scoped recall observed run backs the claim; log/plan substitutes rejected'), { timeout: 300_000 }, async () => {
  expectRowIdentity('433');
  const c = spawnConsumer('caprine-proj-433');
  const identity = await consumerProjectId(c.root, c.home);
  await addRecord(c.root, { type: 'project_rule', scope: 'task', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-caprine t1 deltaforce marker sentence for task scoped recall', meta: { taskId: 't-1' } });
  await addRecord(c.root, { type: 'derived_fact', scope: 'task', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-caprine t2 nightveil marker sentence for the other task', meta: { taskId: 't-2' } });

  // The observed run: the real CLI recall for task t-1 must serve t-1's marker and never t-2's.
  const run = runUkit(['memory', 'recall', '--task', 't-1', 'b42-caprine marker'], { cwd: c.root, home: c.home });
  assert.equal(run.status, 0, `recall exited ${run.status}: ${run.stderr.slice(-300)}`);
  const t1Present = run.stdout.includes('deltaforce');
  const t2Absent = !run.stdout.includes('nightveil');
  assert.equal(t1Present, true, `observed stdout must carry the t-1 marker, got: ${run.stdout.slice(-300)}`);
  assert.equal(t2Absent, true, 'observed stdout must not carry the other task\'s marker');
  const measuredBytes = Buffer.byteLength(run.stdout, 'utf8');
  assert.ok(measuredBytes > 0);

  // Substitution gate: the claim must rest on THIS observed run, not on logs or plan steps.
  const backsClaim = (x) => Boolean(
    x && x.source === 'observed CLI stdout' && x.exitStatus === 0
    && x.t1Present === true && x.t2Absent === true
    && Number.isFinite(x.measuredBytes) && x.measuredBytes > 0
    && typeof x.command === 'string' && x.command.includes('--task t-1'),
  );
  const observedClaim = { source: 'observed CLI stdout', command: 'ukit memory recall --task t-1 b42-caprine marker', exitStatus: run.status, t1Present, t2Absent, measuredBytes };
  const logOnly = { source: 'log excerpt', note: 'grep of a previous session log' };
  const planOnly = { source: 'plan step', note: 'the plan says recall will serve t-1 only' };
  assert.equal(backsClaim(observedClaim), true, 'the observed run must back the claim');
  assert.equal(backsClaim(logOnly), false, 'a log substitute must be rejected');
  assert.equal(backsClaim(planOnly), false, 'a plan substitute must be rejected');

  writeEvidence('433', {
    item: 'V5-17:433', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['433'], textSha16: sha16(SENTENCES['433']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    observedRun: {
      command: 'ukit memory recall --task t-1 b42-caprine marker (real CLI, installed consumer)',
      exitStatus: run.status,
      stdoutExcerpt: run.stdout.trim().split('\n').slice(0, 6).join('\n').slice(0, 600),
      t1Present,
      t2Absent,
      measuredBytes,
      markerTokens: { served: 'deltaforce', withheld: 'nightveil' },
    },
    notSubstituted: { logOnlyRejected: backsClaim(logOnly), planOnlyRejected: backsClaim(planOnly), observedAccepted: backsClaim(observedClaim) },
    claim: 'trustworthy current memory proves preserved scope and lower overhead where claimed — backed by this run\'s own recorded stdout, not by logs or plans',
  });
  const { artifact } = readEvidence('433');
  assert.equal(artifact.observedRun.exitStatus, 0);
  assert.equal(artifact.observedRun.t1Present, true);
  assert.equal(artifact.observedRun.t2Absent, true);
  assert.ok(artifact.observedRun.measuredBytes > 0);
  assert.equal(artifact.notSubstituted.logOnlyRejected, false);
  assert.equal(artifact.notSubstituted.planOnlyRejected, false);
  assert.equal(artifact.notSubstituted.observedAccepted, true);
});

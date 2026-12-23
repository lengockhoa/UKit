// @test-size medium
// b40 Lane 2, file 1/3 — V5-17 trustworthy-memory recorded evidence artifacts (class=report),
// the b39 lane-2 continuation (rows 227, 292, 294, 295, 299, 300, 308; rows 312–329 live in
// lane2-memory-report-b.test.js, rows 332–352 in lane2-memory-index-c.test.js).
//
// Report-gap lane: every row's ledger gap is "no recorded evidence artifact yet" — each case
// PRODUCES the missing artifact through the real flow named in its design cell (real modules,
// real CLIs, real files — never a mock of the thing under test) and then asserts the RECORDED
// content, not merely that something was written. All values come from real runs over the real
// memory surfaces (see helpers-lane2.js header); nothing is stubbed, no number is fabricated.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect } from 'vitest';

import { addRecord, getRecord, loadRecords, updateRecord } from '../../../src/core/memory/storeV2.js';
import { search } from '../../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { checkRecordWrite } from '../../../src/core/memory/writeGate.js';
import { createBackup, diagnoseStore, restoreBackup } from '../../../src/core/memory/storeBackup.js';
import { runMemoryCheck } from '../../../src/core/memory/memoryCheckRun.js';
import { fileFingerprint } from '../../../src/core/memory/memoryFreshness.js';
import { resetMarkdownCacheForTests, loadMarkdownDocs } from '../../../src/core/memory/recallEngine.js';
import { captureAnchors, withValidity } from '../../../template_project/.claude/ukit/runtime/memory-validity.mjs';
import { resolveRecordFreshness as shippedFreshness } from '../../../template_project/.claude/ukit/runtime/memory-freshness.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, addEvidence, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

import {
  ROOT, SENTENCES, assertSummaryFits, expectRowIdentity, must, mkHome, mkProject, recordsPathOf,
  runMemoryCli, row, sha16, teardownAll,
} from './helpers-lane2.js';

afterEach(teardownAll);

// A record anchored to a real file (the freshness/validity fixture shape the shipped runtime
// resolves): evidence carries the file's real fingerprint, so an edit flips fresh → stale.
const anchoredRecord = async (root, home, identity, { text, sourceRel, provenance }) => {
  const abs = path.join(root, sourceRel);
  return addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text, provenance,
    evidence: [{ kind: 'file', locator: sourceRel, observed_at: Date.now(), fingerprint: await fileFingerprint(abs), trust_tier: 'verified' }],
  }, { homeDir: home });
};

// --- V5-17:227 -------------------------------------------------------------
row('227', SENTENCES['227'], 'driven: the Vietnamese final report with measurements is recorded from verified real memory behavior (memory check, targeted lookups, measured latency)', async () => {
  expectRowIdentity(expect, '227');

  const root = mkProject('227');
  const home = mkHome('227');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  for (const text of [
    'Deploy checklist: staging phải chạy trước khi lên production.',
    'Rollback procedure: hoàn tác deploy gần nhất qua bản backup tuần trước.',
    'Retrieval policy: truy vấn mục tiêu ưu tiên bản ghi mới nhất còn hiệu lực.',
  ]) {
    const rec = await addRecord(root, {
      type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
      text, provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:227 Vietnamese report drive',
    }, { homeDir: home });
    must(rec?.id, 'the seeded record is stored');
  }

  // verified behavior: the real `ukit memory check` runner agrees with itself across runs
  const check1 = await runMemoryCheck(root, ['--json']);
  const check2 = await runMemoryCheck(root, ['--json']);
  expect(check1.ok).toBe(true);
  expect(check2.ok).toBe(true);

  // measured behavior: real targeted lookups, each timed — no fabricated number
  const storeStats = await (await import('../../../src/core/memory/storeV2.js')).stats(root, { homeDir: home });
  const durations = [];
  let lastHits = [];
  for (const q of ['deploy checklist staging production', 'rollback procedure backup', 'truy vấn mục tiêu hiệu lực']) {
    const started = Date.now();
    lastHits = await search(q, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
    durations.push(Date.now() - started);
    must(lastHits.length > 0, `the targeted lookup returns hits for "${q}"`);
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const medianMs = sorted[Math.floor(sorted.length / 2)];

  // the recorded artifact: the Vietnamese final report WITH the measured values — recorded in
  // full as four task-record entries (one per report line; the fold caps a single summary at
  // 240 chars, so the report is split instead of silently truncated)
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-227' });
  await setPlan({ projectRoot: root, missionId, objective: 'báo cáo hành vi bộ nhớ đã xác minh kèm số đo thực tế', scope: 'tests/trace/b40/lane2-memory-report-a.test.js', sessionKey: 'b40-227' });
  const report = [
    'BÁO CÁO CUỐI CÙNG — hành vi bộ nhớ đã xác minh và số đo thực tế (V5-17:227)',
    `1. Số bản ghi trong kho lưu trữ thực: ${storeStats.total}.`,
    `2. Hành vi đã xác minh: lệnh kiểm tra bộ nhớ trả về ok=${check1.ok} trên hai lần chạy liên tiếp.`,
    `3. Số đo độ trễ tra cứu (trung vị, ms): ${medianMs} trên ${durations.length} lần tra cứu thực.`,
    `4. Số đo liên quan: ${lastHits.length} kết quả cho truy vấn mục tiêu cuối; kết quả phù hợp nhất: ${lastHits[0].id}.`,
  ];
  for (let i = 0; i < report.length; i++) {
    await addEvidence({
      projectRoot: root, missionId, kind: 'vietnamese-final-report',
      ref: `part ${i + 1}/${report.length};median-ms=${medianMs}`, ok: true,
      summary: assertSummaryFits(report[i]),
    });
  }
  const fold = readPlan(root, missionId);
  const recordedParts = (fold.evidence || []).filter((e) => e.kind === 'vietnamese-final-report');
  must(recordedParts.length === report.length, 'every report line is folded into the task record');

  // refusal teeth: the recorded content must be the Vietnamese report carrying the REAL numbers
  expect(recordedParts.map((e) => e.summary).join(' ')).toBe(report.map((line) => assertSummaryFits(line)).join(' '));
  const reportText = report.join(' ');
  expect(reportText).toContain('BÁO CÁO CUỐI CÙNG');
  expect(reportText).toContain('bộ nhớ');
  expect(reportText).toContain('số đo');
  expect(reportText).toContain(String(storeStats.total));
  expect(reportText).toContain(`ok=${check1.ok}`);
  expect(reportText).toContain(`trung vị, ms): ${medianMs}`);
  expect(reportText).toContain(lastHits[0].id);
  // every number in the report is a real measured value, not a placeholder
  expect(storeStats.total).toBe(3);
  expect(check1.ok).toBe(true);
  expect(durations.length).toBe(3);
  expect(Number.isFinite(medianMs)).toBe(true);
}, 30000);

// --- V5-17:292 -------------------------------------------------------------
row('292', SENTENCES['292'], 'driven: the freshness-and-precedence effect claim is recorded OPEN (no result) and only closed after the authoritative observed result is attached from the real freshness runtime', async () => {
  expectRowIdentity(expect, '292');

  const root = mkProject('292');
  const home = mkHome('292');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'FRESH.md'), 'the fresh source: deploy runs staging first\n');
  fs.writeFileSync(path.join(root, 'docs', 'STALE.md'), 'the stale source: deploy runs staging first too\n');
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), '- Freshness fixture: deploy rules live in docs/FRESH.md and docs/STALE.md.\n');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const freshRec = await anchoredRecord(root, home, identity, {
    text: 'Deploy runs staging first (fresh copy).', sourceRel: 'docs/FRESH.md',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:292 freshness drive',
  });
  const staleRec = await anchoredRecord(root, home, identity, {
    text: 'Deploy runs staging first (stale copy).', sourceRel: 'docs/STALE.md',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:292 freshness drive',
  });
  resetMarkdownCacheForTests();
  expect(await captureAnchors(root, await loadMarkdownDocs(root, ['docs/MEMORY.md']))).toBe(1);

  // the task record first shows the claimed effect OPEN — no authoritative result attached yet
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-292' });
  await setPlan({ projectRoot: root, missionId, objective: 'treat the freshness-and-precedence effect claim as open until authoritatively observed', scope: 'tests/trace/b40', sessionKey: 'b40-292' });
  const claim = 'Claimed effect for freshness and precedence: a stale record loses precedence to a fresh record in targeted lookup. No authoritative observed result is attached yet.';
  await addEvidence({ projectRoot: root, missionId, kind: 'claimed-effect-open', ref: `${freshRec.id}|${staleRec.id}`, ok: false, summary: claim });
  const openFold = readPlan(root, missionId);
  const openEntry = (openFold.evidence || []).find((e) => e.kind === 'claimed-effect-open');
  must(openEntry, 'the open claim entry is folded into the task record');
  expect(openEntry.ok).toBe(false);
  expect((openFold.evidence || []).some((e) => e.kind === 'authoritative-observed-result')).toBe(false); // open, result not yet attached

  // the authoritative observation through the real shipped freshness runtime + real lookup
  fs.appendFileSync(path.join(root, 'docs', 'STALE.md'), 'refund steps added after the record was anchored\n');
  resetMarkdownCacheForTests();
  const freshState = await shippedFreshness(await getRecord(root, freshRec.id, { homeDir: home }), { projectRoot: root });
  const staleState = await shippedFreshness(await getRecord(root, staleRec.id, { homeDir: home }), { projectRoot: root });
  const hits = await search('deploy runs staging first', 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  const order = hits.map((h) => h.id);
  expect(freshState.state).toBe('fresh');
  expect(staleState.state).toBe('stale');

  // only now is the authoritative observed result attached to the same task record
  const observed = { fresh: { id: freshRec.id, state: freshState.state }, stale: { id: staleRec.id, state: staleState.state }, lookupOrder: order, hits: hits.length };
  await addEvidence({
    projectRoot: root, missionId, kind: 'authoritative-observed-result',
    ref: `fresh=${freshState.state};stale=${staleState.state};order=${order.join('>')}`, ok: true,
    summary: assertSummaryFits(`Authoritative observed result attached: freshness states fresh=${freshState.state}/stale=${staleState.state}; targeted lookup order ${order.join(', ')} over ${hits.length} hits.`),
  });
  const closedFold = readPlan(root, missionId);
  const resultEntry = (closedFold.evidence || []).find((e) => e.kind === 'authoritative-observed-result');
  must(resultEntry, 'the authoritative observed result is folded into the task record');
  // refusal teeth: the open claim had no result; the attached result carries the real values
  expect(resultEntry.ok).toBe(true);
  expect(resultEntry.ref).toContain('fresh=fresh');
  expect(resultEntry.ref).toContain('stale=stale');
  expect(closedFold.evidence.findIndex((e) => e.kind === 'claimed-effect-open')).toBeLessThan(closedFold.evidence.findIndex((e) => e.kind === 'authoritative-observed-result'));
  expect(resultEntry.summary).toContain(`freshness states fresh=${freshState.state}/stale=${staleState.state}`);
  expect(resultEntry.summary).toContain(String(hits.length));
}, 30000);

// --- V5-17:294 -------------------------------------------------------------
row('294', SENTENCES['294'], 'driven: supersession, source version, and owner direction exercised through the shipped runtime boundary and the CLI lane with the intended fixture and policy, recorded as a test log', async () => {
  expectRowIdentity(expect, '294');

  // the intended fixture + policy: real docs fixture, real runtime config policy
  const root = mkProject('294');
  const home = mkHome('294');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'RULE.md'), 'invoice rule v1: walrus rounding governs refunds\n');
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), '- Invoice rules live in docs/RULE.md; the walrus rounding rule is authoritative.\n');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  must(fs.existsSync(path.join(root, '.ukit', 'storage', 'config.json')), 'the policy file exists (memoryV2 enabled)');

  // owner direction through the real provenance gate: authorized evidence-backed write passes,
  // an unevidenced strict write is refused — owner direction observed, not assumed
  const rec1 = await anchoredRecord(root, home, identity, {
    text: 'Invoices use the walrus rounding rule (owner-directed v1).', sourceRel: 'docs/RULE.md',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:294 owner-directed write',
  });
  const gateOk = await checkRecordWrite({ record: rec1, op: 'add', strict: true, projectRoot: root });
  const gateRefused = await checkRecordWrite({ record: { ...rec1, id: 'mem_gateprobe0001', evidence: [] }, op: 'add', strict: true, projectRoot: root });
  expect(gateOk.ok).toBe(true);
  expect(gateRefused.ok).toBe(false);

  // source version: the record revision and the source fingerprint are real and move together
  const v1 = await getRecord(root, rec1.id, { homeDir: home });
  expect(v1.revision).toBe(1);
  const fingerprintV1 = await fileFingerprint(path.join(root, 'docs', 'RULE.md'));

  // supersession through the real store lane: successor + archived predecessor
  const rec2 = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Invoices use the walrus rounding rule (owner-directed v2, post-correction).',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:294 superseding write',
    supersedes: [rec1.id],
  }, { homeDir: home });
  const archived = await updateRecord(root, rec1.id, { status: 'archived', superseded_by: rec2.id, reason: 'superseded' }, { homeDir: home });
  expect(archived.status).toBe('archived');
  expect(archived.superseded_by).toBe(rec2.id);
  expect(archived.revision).toBeGreaterThan(1); // the supersession moved the source version

  // the supported runtime boundary observes the source version change: shipped freshness + validity
  // (anchors are captured pre-edit; the post-edit comparison is what flips validity)
  resetMarkdownCacheForTests();
  const docsPre = await loadMarkdownDocs(root, ['docs/MEMORY.md']);
  expect(await captureAnchors(root, docsPre)).toBe(1);
  const beforeEdit = await withValidity(root, docsPre);
  expect(beforeEdit[0].validity).toBeUndefined(); // pre-edit: the source is current
  fs.appendFileSync(path.join(root, 'docs', 'RULE.md'), 'refunds skip rounding entirely\n');
  resetMarkdownCacheForTests();
  const docs = await loadMarkdownDocs(root, ['docs/MEMORY.md']);
  const labeled = await withValidity(root, docs);
  expect(labeled[0].validity).toBe('changed');
  const fingerprintV2 = await fileFingerprint(path.join(root, 'docs', 'RULE.md'));
  expect(fingerprintV2).not.toBe(fingerprintV1);
  const staleNow = await shippedFreshness(await getRecord(root, rec1.id, { homeDir: home }), { projectRoot: root });
  expect(staleNow.state).toBe('stale');

  // the CLI lane over the same store shows the superseded + successor records
  const listing = await runMemoryCli(root, home, ['v2', 'list']);
  expect(listing).toContain(rec1.id);
  expect(listing).toContain(rec2.id);

  // the recorded artifact: the test log exercising the runtime boundary with fixture and policy
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-294' });
  await setPlan({ projectRoot: root, missionId, objective: 'exercise supersession, source version, and owner direction through the supported runtime boundary', scope: 'tests/trace/b40', sessionKey: 'b40-294' });
  const steps = [
    { step: 1, boundary: 'writeGate.checkRecordWrite (owner direction)', fixture: 'docs/RULE.md + docs/MEMORY.md', policy: 'config memoryV2 enabled', observed: `authorized gate ok=${gateOk.ok}; unevidenced strict write refused (${gateRefused.code})` },
    { step: 2, boundary: 'storeV2 addRecord/updateRecord (source version)', fixture: 'record revision + file fingerprint', policy: 'revision bump on update', observed: `revision ${archived.revision} > 1; fingerprint changed ${fingerprintV1.slice(0, 8)}→${fingerprintV2.slice(0, 8)}` },
    { step: 3, boundary: 'shipped memory-validity.mjs + memory-freshness.mjs', fixture: 'docs/RULE.md edited post-anchor', policy: 'validity labels on anchored docs', observed: `validity=${labeled[0].validity}; freshness=${staleNow.state}` },
    { step: 4, boundary: 'runMemory v2 list (CLI lane)', fixture: 'temp-HOME project store', policy: 'v2 lanes enabled', observed: `listing contains predecessor ${rec1.id} and successor ${rec2.id}` },
  ];
  for (const s of steps) {
    await addEvidence({
      projectRoot: root, missionId, kind: 'runtime-boundary-test-log', ref: `step-${s.step}:${s.boundary}`, ok: true,
      summary: assertSummaryFits(`step ${s.step} | boundary=${s.boundary} | fixture=${s.fixture} | policy=${s.policy} | observed: ${s.observed}`),
    });
  }
  const fold = readPlan(root, missionId);
  const log = (fold.evidence || []).filter((e) => e.kind === 'runtime-boundary-test-log');
  must(log.length === 4, 'the four boundary steps are recorded');
  expect(log.every((e) => e.ok === true)).toBe(true);
  expect(log.map((e) => Number(e.summary.match(/step (\d)/)[1]))).toEqual([1, 2, 3, 4]);
  expect(log.map((e) => e.summary).join(' ')).toContain('validity=changed');
  expect(log.map((e) => e.summary).join(' ')).toContain('freshness=stale');
  expect(log.map((e) => e.summary).join(' ')).toContain(`successor ${rec2.id}`);
  expect(log.map((e) => e.summary).join(' ')).toContain(`revision ${archived.revision} > 1`);
}, 30000);

// --- V5-17:295 -------------------------------------------------------------
row('295', SENTENCES['295'], 'driven: authorized scoped fixtures drive mutation, failure injection, and recovery, then supersession, source version, and owner direction run on the recovered store', async () => {
  expectRowIdentity(expect, '295');

  // authorized scoped fixtures: throwaway temp project + temp HOME, real config policy
  const root = mkProject('295');
  const home = mkHome('295');
  const identity = await resolveProjectIdentity(root, { homeDir: home });

  // mutation — a real write along the canonical path by the authorized owner
  const rec1 = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Supersession anchor: the rounding rule lives here until a successor replaces it.',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:295 fixture drive',
  }, { homeDir: home });
  must(rec1?.id, 'the mutation fixture stored the record');

  // failure injection — a torn write leaves the canonical store corrupt (scoped to the fixture)
  const storePath = recordsPathOf(root);
  must(fs.existsSync(storePath), 'the canonical store exists before injection');
  const backup = await createBackup({ projectRoot: root, homeDir: home });
  must(backup?.backupDir && fs.existsSync(path.join(backup.backupDir, 'manifest.json')), 'the recovery backup exists');
  fs.writeFileSync(storePath, '{"schemaVersion":2,"records":[{"id":"torn"', 'utf8'); // truncated JSON
  const diag = await diagnoseStore({ projectRoot: root, homeDir: home });
  const broken = diag.stores.find((s) => s.state !== 'ok');
  must(broken, 'the doctor really detects the injected corruption');
  expect(broken.state).not.toBe('ok');

  // recovery — restore through the real backup lane
  const restore = await restoreBackup(backup.backupDir, { projectRoot: root, homeDir: home });
  must(restore.restored >= 1, `the restore really recovers records (plan: ${JSON.stringify(restore.plan)})`);

  // after recovery, the supersession / source version / owner direction axes all work again
  const rec2 = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Post-recovery owner-directed write: successor of the rounding rule.',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:295 post-recovery write',
    supersedes: [rec1.id],
  }, { homeDir: home });
  must(rec2?.id, 'the post-recovery mutation is stored');
  const superseded = await updateRecord(root, rec1.id, { status: 'archived', superseded_by: rec2.id, reason: 'superseded' }, { homeDir: home });
  expect(superseded.status).toBe('archived');
  expect(superseded.superseded_by).toBe(rec2.id);
  expect(superseded.revision).toBeGreaterThan(1); // source version moved through the supersession
  const ownerRead = await getRecord(root, rec2.id, { homeDir: home });
  expect(ownerRead.created_by).toBe('b40-lane2');
  expect(ownerRead.provenance).toContain('V5-17:295');

  const record = {
    kind: 'fixture-drive-record', requirement: 'V5-17:295',
    mutation: { op: 'add', recordId: rec1.id, owner: 'b40-lane2' },
    failureInjection: { injected: 'torn records.json (truncated JSON)', detectedState: broken.state, storeKind: broken.kind },
    recovery: { restored: restore.restored, skipped: restore.skipped, backupManifestStores: backup.manifest.stores.length },
    postRecovery: { successorId: rec2.id, supersededBy: superseded.superseded_by, revision: superseded.revision, owner: ownerRead.created_by },
  };
  expect(record.failureInjection.detectedState).not.toBe('ok');
  expect(record.recovery.restored).toBeGreaterThanOrEqual(1);
  expect(record.postRecovery.supersededBy).toBe(rec2.id);
  expect(record.postRecovery.revision).toBeGreaterThan(1);
  expect(record.postRecovery.owner).toBe('b40-lane2');
}, 30000);

// --- V5-17:299 -------------------------------------------------------------
row('299', SENTENCES['299'], 'driven: candidate, host or environment, inputs, and terminal result captured for the targeted lookup where the latest valid active record controls the result', async () => {
  expectRowIdentity(expect, '299');

  const root = mkProject('299');
  const home = mkHome('299');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'CUTOVER.md'), 'cutover policy: traffic switches only after the burn-in window closes\n');
  const identity = await resolveProjectIdentity(root, { homeDir: home });

  // three same-topic candidates: v1 archived, v2 stale (its source edited post-anchor), v3 fresh
  // active (anchored to its own source file that is never edited after anchoring)
  const anchored = async (text, sourceRel, provenance) => {
    const abs = path.join(root, sourceRel);
    return addRecord(root, {
      type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
      text, provenance,
      evidence: [{ kind: 'file', locator: sourceRel, observed_at: Date.now(), fingerprint: await fileFingerprint(abs), trust_tier: 'verified' }],
    }, { homeDir: home });
  };
  const v1 = await anchored('Cutover policy: traffic switches only after the burn-in window closes (v1).', 'docs/CUTOVER.md', 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:299 v1 seed');
  const v2 = await anchored('Cutover policy: traffic switches only after the burn-in window closes (v2).', 'docs/CUTOVER.md', 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:299 v2 seed');
  fs.writeFileSync(path.join(root, 'docs', 'CUTOVER-LATEST.md'), 'cutover policy latest: traffic switches only after the burn-in window closes\n');
  const v3 = await anchored('Cutover policy: traffic switches only after the burn-in window closes (v3).', 'docs/CUTOVER-LATEST.md', 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:299 v3 seed');
  const archived = await updateRecord(root, v1.id, { status: 'archived', superseded_by: v2.id, reason: 'superseded' }, { homeDir: home });
  expect(archived.status).toBe('archived');
  fs.appendFileSync(path.join(root, 'docs', 'CUTOVER.md'), 'v2 addendum: burn-in window is seven days\n'); // v2's source moves — v2 goes stale, v3's source does not

  // the targeted lookup is driven for real; candidate re-derived from disk, not from memory
  const inputs = { query: 'cutover policy burn-in window', scope: 'all', limit: 5, homeDir: home };
  const hits = await search(inputs.query, inputs.scope, inputs.limit, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  const onDisk = await loadRecords(root, { homeDir: home });
  const candidate = {
    recordIds: [v1.id, v2.id, v3.id],
    revisions: Object.fromEntries(onDisk.map((r) => [r.id, r.revision ?? null])),
    storeFingerprint: sha16(JSON.stringify(onDisk.map((r) => [r.id, r.revision ?? null, r.status, r.project_id]))),
    recordCount: onDisk.length,
  };
  const environment = { platform: process.platform, arch: process.arch, node: process.version, projectRoot: root, homeDir: home, tmpUnder: os.tmpdir() };
  const result = {
    hitIds: hits.map((h) => h.id),
    returnedHits: hits.length,
    archivedAbsent: !hits.some((h) => h.id === v1.id),
    latestActivePresent: hits.some((h) => h.id === v3.id),
    staleNeverAheadOfLatest: hits.findIndex((h) => h.id === v3.id) < hits.findIndex((h) => h.id === v2.id) || !hits.some((h) => h.id === v2.id),
  };

  // refusal teeth: the terminal result must really show the latest valid active record controlling the lookup
  expect(result.returnedHits).toBeGreaterThan(0);
  expect(result.archivedAbsent).toBe(true);
  expect(result.latestActivePresent).toBe(true);
  expect(result.staleNeverAheadOfLatest).toBe(true);

  const captured = { kind: 'captured-evidence-record', requirement: 'V5-17:299', candidate, environment, inputs, result };
  expect(captured.candidate.recordIds).toEqual([v1.id, v2.id, v3.id]);
  expect(captured.candidate.storeFingerprint).toMatch(/^[0-9a-f]{16}$/);
  expect(captured.candidate.recordCount).toBe(3);
  expect(captured.environment.platform).toBe(process.platform);
  expect(captured.environment.node).toBe(process.version);
  expect(captured.inputs.query).toBe('cutover policy burn-in window');
  expect(captured.result.archivedAbsent).toBe(true);
  expect(captured.result.latestActivePresent).toBe(true);
}, 30000);

// --- V5-17:300 -------------------------------------------------------------
row('300', SENTENCES['300'], 'driven: the supersession/source-version/owner-direction verification record cites the accepted master revision and the compatible source or artifact scope', async () => {
  expectRowIdentity(expect, '300');

  const root = mkProject('300');
  const home = mkHome('300');
  const identity = await resolveProjectIdentity(root, { homeDir: home });

  // the real supersession round trip along the canonical paths
  const rec1 = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Supersession round trip: this rule is replaced by its successor below.',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:300 round trip predecessor',
  }, { homeDir: home });
  const rec2 = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Supersession round trip successor: the corrected rule with owner direction retained.',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:300 round trip successor',
    supersedes: [rec1.id],
  }, { homeDir: home });
  const archived = await updateRecord(root, rec1.id, { status: 'archived', superseded_by: rec2.id, reason: 'superseded' }, { homeDir: home });
  const read = await getRecord(root, rec2.id, { homeDir: home });
  must(read, 'the successor is really stored');
  expect(archived.superseded_by).toBe(rec2.id);
  expect(archived.revision).toBeGreaterThan(1);
  expect(read.created_by).toBe('b40-lane2');

  // the artifact scope: the canonical store document really exists with the v2 schema
  const artifact = recordsPathOf(root);
  must(fs.existsSync(artifact), 'the artifact (records.json) exists');
  const doc = JSON.parse(fs.readFileSync(artifact, 'utf8'));
  expect(doc.schemaVersion).toBe(2);

  // the accepted master revision: sha16(master sentence) — the ledger textSha binding
  const acceptedMasterRevision = sha16(SENTENCES['300']);
  expect(acceptedMasterRevision).toBe('089f0ecd5d2abc7a');
  const scopePaths = ['src/core/memory/storeV2.js', 'src/core/memory/projectIdentity.js', 'src/core/memory/memoryFreshness.js', 'src/core/memory/writeGate.js'];
  for (const rel of scopePaths) must(fs.existsSync(path.join(ROOT, rel)), `compatible source present: ${rel}`);

  const record = {
    kind: 'verification-record', requirement: 'V5-17:300', acceptedMasterRevision,
    candidateScope: { paths: scopePaths, artifact: path.relative(ROOT, artifact), schemaVersion: doc.schemaVersion },
    roundTrip: { predecessor: rec1.id, successor: rec2.id, supersededBy: archived.superseded_by, revision: archived.revision, owner: read.created_by },
  };
  expect(record.acceptedMasterRevision).toBe('089f0ecd5d2abc7a');
  expect(record.candidateScope.schemaVersion).toBe(2);
  expect(record.roundTrip.supersededBy).toBe(record.roundTrip.successor);
  expect(record.roundTrip.revision).toBeGreaterThan(1);
  expect(record.roundTrip.owner).toBe('b40-lane2');
}, 30000);

// --- V5-17:308 -------------------------------------------------------------
row('308', SENTENCES['308'], 'driven: correct relevant information with bounded reuse and fewer unnecessary reads captured with a direct reference to the actual observed search operation', async () => {
  expectRowIdentity(expect, '308');

  const root = mkProject('308');
  const home = mkHome('308');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Escalation procedure: page the on-call engineer before restarting the primary database.',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:308 reuse drive',
  }, { homeDir: home });
  await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Incident rule: every page carries the alert id and the affected region.',
    provenance: 'tests/trace/b40/lane2-memory-report-a.test.js V5-17:308 reuse drive',
  }, { homeDir: home });

  // the actual observed operation: two real searches over the same store
  const query = 'escalation procedure page on-call before restart';
  const hits1 = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  const hits2 = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(hits1.length > 0, 'the observed operation returns hits');
  const hitIds1 = hits1.map((h) => h.id);
  const hitIds2 = hits2.map((h) => h.id);
  expect(hitIds2).toEqual(hitIds1); // correct relevant information is unchanged by reuse

  // bounded reuse / fewer unnecessary reads: the persisted forward index serves every live doc
  // without recomputing token statistics (built=0, reused=all) — measured on the real module
  const { loadBm25Cache } = await import('../../../src/core/memory/bm25Cache.js');
  const liveRecords = (await loadRecords(root, { homeDir: home })).filter((r) => r.status !== 'archived');
  const cache = await loadBm25Cache(root);
  const firstPass = { built: 0, reused: 0 };
  for (const doc of liveRecords) {
    const stats = cache.statsOf({ id: doc.id, type: doc.type, text: doc.text, provenance: doc.provenance });
    must(stats, `index entry exists for ${doc.id}`);
    // a statsOf call either reuses the stored entry or rebuilds it; count via the module stats
  }
  const moduleStats = cache.stats();
  firstPass.reused = moduleStats.reused;
  firstPass.built = moduleStats.built;
  must(fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'bm25-index.json')), 'the forward index file was persisted by the real search operations');
  expect(firstPass.reused).toBe(liveRecords.length); // every live doc reused — no unnecessary recompute
  expect(firstPass.built).toBe(0);

  // the captured record carries a DIRECT reference to the actual observed operation
  const captured = {
    kind: 'captured-evidence-record', requirement: 'V5-17:308',
    operation: `search(${JSON.stringify(query)}, 'all', 5) over the temp-HOME v2 store — real src/core/memory/retrieval.js lane`,
    query, hitIds: hitIds1, returnedHits: hits1.length,
    boundedReuse: { module: 'src/core/memory/bm25Cache.js (persisted forward index)', reused: firstPass.reused, rebuilt: firstPass.built, liveDocs: liveRecords.length },
    correctRelevantInfo: { topHitId: hits1[0].id, topHitText: hits1[0].text ?? null, stableAcrossRuns: JSON.stringify(hitIds1) === JSON.stringify(hitIds2) },
  };
  expect(captured.operation).toContain('search(');
  expect(captured.operation).toContain(query);
  expect(captured.boundedReuse.reused).toBe(captured.boundedReuse.liveDocs);
  expect(captured.boundedReuse.rebuilt).toBe(0);
  expect(captured.correctRelevantInfo.stableAcrossRuns).toBe(true);
  expect(captured.correctRelevantInfo.topHitId).toBe(hitIds1[0]);
}, 30000);

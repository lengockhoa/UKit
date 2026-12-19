// @test-size medium
// Batch 36 lane 1, file B — CLI subprocess rows (V5-19): 041, 042, 055, 201, 087.
// Every drive spawns the real `node bin/ukit telemetry <cmd>` in a temp project root with an
// isolated HOME (child processes ⇒ honest medium resource profile). One seeded store + one
// collect are memoized per test-file process; the empty-store probes get their own fresh root.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { dispatchEnd, dispatchStart, jobEnd, jobStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordDecision, recordRelease, readPlan, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordHookTiming, telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import {
  MID, eventsFileOf, expectRowIdentity, mkHome, mkTmp, readMissionEvents, rowsOf, runUkitTelemetry, seedMission, teardownSharedDrives, title,
} from './lane1-helpers.mjs';

afterAll(teardownSharedDrives);

// --- memoized seeded store (mission drives + hook-latency rows + one real collect) ---
let seeded = null;
async function sharedSeeded() {
  if (seeded) return seeded;
  const root = mkTmp('b36b-store-');
  const home = mkHome();
  seedMission(root);
  await setPlan({ projectRoot: root, missionId: MID, objective: 'b36 lane1 CLI', scope: 'telemetry' });
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', description: 'seed', subagentType: 'reviewer' });
  expect(st.ok).toBe(true);
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-1', command: 'yarn test' })).ok).toBe(true);
  expect((await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-1', status: 'completed' })).ok).toBe(true);
  expect((await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', status: 'completed', sessionKey: 's1' })).ok).toBe(true);
  expect((await recordDecision({ projectRoot: root, missionId: MID, id: 'dec-1', decision: 'cli-lane', scope: 'telemetry' })).ok).toBe(true);
  expect((await recordRelease({ projectRoot: root, missionId: MID, version: '1.0.0-b36', tag: 'v1.0.0-b36', gitHead: 'b36head', consumerRef: 'npm:@ngockhoale/ukit' })).ok).toBe(true);
  for (const [hook, ms] of [['guard-a', 3], ['guard-b', 5], ['guard-c', 7]]) {
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook, elapsedMs: ms, outcome: 'ok' })).toBe(true);
  }
  const collect = runUkitTelemetry(['collect'], { root, home });
  seeded = { root, home, collect, goalId: st.goalId };
  return seeded;
}

// --- memoized empty root (no .ukit at all) for the not-ready execution-state probes ---
let empty = null;
function sharedEmpty() {
  if (!empty) {
    const root = mkTmp('b36b-empty-');
    const home = mkHome();
    const status = runUkitTelemetry(['status', '--json'], { root, home });
    const digest = runUkitTelemetry(['digest', '--json'], { root, home });
    const evaluate = runUkitTelemetry(['evaluate'], { root, home });
    empty = { root, home, status, digest, evaluate };
  }
  return empty;
}

it(title('041', 'driven on the real ownership chain: hook-latency rows in telemetryDirFor(root) → `telemetry collect` (read=4 emitted=4) → `telemetry status --json` counts the SAME records in the canonical segments store, with the support path lag and the mission task state observable'), async () => {
  expectRowIdentity(expect, '041', title('041', ''));
  const { root, home, collect } = await sharedSeeded();

  // existing events: the raw telemetry owner store feeds collect exactly its row count
  expect(collect.status).toBe(0);
  expect(collect.stdout).toContain('hook_latency: read=4 emitted=4 rejected=0 skipped=0');

  // status reads the same canonical store: records collected == rows in telemetryDirFor(root)
  const status = runUkitTelemetry(['status', '--json'], { root, home });
  expect(status.status).toBe(0);
  const sj = JSON.parse(status.stdout);
  expect(sj.segments.records).toBe(4);
  expect(sj.segments.active).toBe(1);
  expect(sj.segments.read_gaps).toBe(0);

  // the support path is observable (lag measured against the real support dir)
  expect(Number.isFinite(sj.support_lag_ms)).toBe(true);

  // task state: the mission store still holds the canonical task records beside the telemetry store
  expect(fs.existsSync(eventsFileOf(root))).toBe(true);
  const kinds = readMissionEvents(root).map((e) => e.kind);
  expect(kinds).toEqual(expect.arrayContaining(['dispatch', 'goal.job', 'job.start', 'job.end', 'decision.record', 'release.record']));
  expect(fs.existsSync(path.join(root, '.ukit', 'storage', 'mission', MID, 'goal-fold.json'))).toBe(true);
}, 30000);

it(title('042', 'driven on `telemetry collect` + `telemetry export-run op-lane1-042` in an isolated temp HOME: the run bundle names its owners via pseudonymous identity fields (operation_ref_pseudonym, project pseudonym dir, redaction_version, generated_at) and declares coverage while the project-side stores stay in place'), async () => {
  expectRowIdentity(expect, '042', title('042', ''));
  const { root, home } = await sharedSeeded();

  const r = runUkitTelemetry(['export-run', 'op-lane1-042'], { root, home });
  expect(r.status).toBe(0);
  const m = r.stdout.match(/dir=UKit Support\/(proj-[0-9a-f]+)\/(run-[0-9a-f]+)/);
  expect(m).toBeTruthy();

  // the bundle exists under the isolated HOME (owner: user Documents, pseudonymous dir name)
  const bdir = path.join(home, 'Documents', 'UKit Support', m[1], m[2]);
  expect(fs.existsSync(bdir)).toBe(true);
  const bundleFiles = fs.readdirSync(bdir);
  expect(bundleFiles).toEqual(expect.arrayContaining(['README.md', 'SUMMARY.md', 'journal.jsonl', 'manifest.json']));

  // owner identity fields: pseudonymous operation ref, project pseudonym, redaction + generation stamps
  const man = JSON.parse(fs.readFileSync(path.join(bdir, 'manifest.json'), 'utf8'));
  expect(man.format).toBe('ukit-support/1');
  expect(man.operation_ref_pseudonym).toBeTruthy();
  expect(man.operation_ref_pseudonym).not.toContain('op-lane1-042');
  expect(man.project_ref_pseudonym || m[1]).toMatch(/^proj-[0-9a-f]+$/);
  expect(man.redaction_version).toBeTruthy();
  expect(new Date(man.generated_at).toString()).not.toBe('Invalid Date');

  // coverage declares what the bundle traced (journal/trace owners) instead of hiding gaps
  expect(man.coverage.journal.status).toBeTruthy();
  expect(man.coverage.trace.status).toBeTruthy();

  // tracing moved nothing: both project-side owners remain on the project
  expect(rowsOf(root, 's1').length).toBe(4);
  expect(fs.existsSync(eventsFileOf(root))).toBe(true);
}, 30000);

it(title('055', 'driven on the real refusal and readiness surfaces: stage-gated export-run refuses with exit 2 reason=stage_off, a traversal operation id is a usage error (exit 1 invalid_operation_id), the empty store reports records 0 / digest ok:false, and the same probes flip ready only once the canonical store holds collected records'), async () => {
  expectRowIdentity(expect, '055', title('055', ''));

  // observable policy: the stage gate refuses with an explicit typed status — zero writes
  const e = sharedEmpty();
  const offConfig = path.join(e.root, '.ukit', 'storage', 'config.json');
  fs.mkdirSync(path.dirname(offConfig), { recursive: true });
  fs.writeFileSync(offConfig, JSON.stringify({ decisionRuntime: { diagnostics: 'off' } }));
  const refused = runUkitTelemetry(['export-run', 'op-lane1-055'], { root: e.root, home: e.home });
  expect(refused.status).toBe(2);
  expect(refused.stdout).toContain('export-run: skipped reason=stage_off');
  fs.rmSync(offConfig);

  // observable source rule: a traversal op id is refused before any path/bundle work
  const badOp = runUkitTelemetry(['export-run', '../evil'], { root: e.root, home: e.home });
  expect(badOp.status).toBe(1);
  expect(badOp.stderr).toContain('invalid_operation_id');

  // observable execution state: with no store, readiness reports zero records honestly
  expect(e.status.status).toBe(0);
  const emptyStatus = JSON.parse(e.status.stdout);
  expect(emptyStatus.segments.records).toBe(0);
  expect(e.digest.status).toBe(0);
  const emptyDigest = JSON.parse(e.digest.stdout);
  expect(emptyDigest.ok).toBe(false);
  expect(emptyDigest.coverage.records_read).toBe(0);
  expect(e.evaluate.stdout).toContain('telemetry evaluate: skipped reason=no-provider');

  // the ready condition flips on real store state only: after collect, records + digest go live
  const { root, home, collect } = await sharedSeeded();
  expect(collect.stdout).toContain('hook_latency: read=4 emitted=4');
  const status = JSON.parse(runUkitTelemetry(['status', '--json'], { root, home }).stdout);
  expect(status.segments.records).toBe(4);
  const digest = JSON.parse(runUkitTelemetry(['digest', '--json'], { root, home }).stdout);
  expect(digest.ok).toBe(true);
  expect(digest.coverage.records_read).toBe(4);
  expect(digest.coverage.traces).toBeGreaterThanOrEqual(1);
}, 30000);

it(title('201', 'driven on `telemetry digest --json` reading only the canonical state owner: identical coverage before and after decoy side-source files are planted outside the canonical segments root'), async () => {
  expectRowIdentity(expect, '201', title('201', ''));
  const { root, home } = await sharedSeeded();

  const before = JSON.parse(runUkitTelemetry(['digest', '--json'], { root, home }).stdout);
  expect(before.ok).toBe(true);
  expect(before.coverage.records_read).toBe(4);

  // decoy side sources: a sibling segments dir and a stray cache file, neither canonical
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'observability', 'segments-decoy'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'observability', 'segments-decoy', 'seg-1.jsonl'), `${JSON.stringify({ fake: 'side-source-record' })}\n`);
  fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'decoy.jsonl'), `${JSON.stringify({ fake: 'side-source' })}\n`);

  const after = JSON.parse(runUkitTelemetry(['digest', '--json'], { root, home }).stdout);
  expect(after.ok).toBe(true);
  expect(after.coverage.records_read).toBe(before.coverage.records_read);
  expect(after.coverage.traces).toBe(before.coverage.traces);
  expect(after.coverage.corrupt_lines).toBe(before.coverage.corrupt_lines);
  expect(after.coverage.degraded).toEqual(before.coverage.degraded);
}, 30000);

it(title('087', 'driven on the real registry/consumer receipts: recordRelease records version/tag/gitHead/gitTags/consumerRef exactly as given, verifiedRef stays empty (never inferred complete), a duplicate release is a duplicate:true without fabricating refs, a later verifiedRef is recorded verbatim, and the telemetry lanes still report honest open status'), async () => {
  expectRowIdentity(expect, '087', title('087', ''));
  const { root, home } = await sharedSeeded();

  // recorded exactly as given: consumer observed, verification absent stays absent
  const rel = readMissionEvents(root).find((e) => e.kind === 'release.record');
  expect(rel.data).toMatchObject({ version: '1.0.0-b36', tag: 'v1.0.0-b36', gitHead: 'b36head', consumerRef: 'npm:@ngockhoale/ukit' });
  expect(rel.data.verifiedRef).toBe('');
  const st = readPlan(root, MID);
  expect(st.releases[0]).toMatchObject({ version: '1.0.0-b36', consumerRef: 'npm:@ngockhoale/ukit' });
  expect(st.releases[0].verifiedRef).toBe('');

  // idempotent duplicate without refs → duplicate, and nothing is inferred into verifiedRef
  const dup = await recordRelease({ projectRoot: root, missionId: MID, version: '1.0.0-b36', tag: 'v1.0.0-b36' });
  expect(dup).toMatchObject({ ok: true, duplicate: true });
  expect(readPlan(root, MID).releases[0].verifiedRef).toBe('');

  // when a real verification exists it is recorded verbatim — status recorded, never inferred
  const r2 = await recordRelease({ projectRoot: root, missionId: MID, version: '1.0.1-b36', tag: 'v1.0.1-b36', gitHead: 'b36head2', verifiedRef: 'npm:view@1.0.1-b36', consumerRef: 'npm:@ngockhoale/ukit' });
  expect(r2.ok).toBe(true);
  const rel2 = readPlan(root, MID).releases.find((x) => x.version === '1.0.1-b36');
  expect(rel2).toMatchObject({ verifiedRef: 'npm:view@1.0.1-b36', consumerRef: 'npm:@ngockhoale/ukit' });

  // the telemetry lanes never infer completion from registry presence
  const evaluate = runUkitTelemetry(['evaluate'], { root, home });
  expect(evaluate.status).toBe(0);
  expect(evaluate.stdout).toContain('telemetry evaluate: skipped reason=no-provider');
  const digest = JSON.parse(runUkitTelemetry(['digest', '--json'], { root, home }).stdout);
  // the digest reports the incomplete telemetry honestly (a trace missing its expected rows)
  // instead of inferring completion from the recorded registry/consumer receipts
  expect(Array.isArray(digest.anomalies)).toBe(true);
  expect(digest.anomalies.length).toBeGreaterThan(0);
  expect(digest.anomalies[0].kinds).toContain('telemetry_incomplete');
}, 30000);

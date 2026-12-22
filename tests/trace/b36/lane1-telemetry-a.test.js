// @test-serial: it asserts a wall-clock limit of a few hundred ms
// @test-size small
// Batch 36 lane 1, file A — in-process mission/timeline rows (V5-19): 002, 044, 049, 181, 190.
// All drives hit the real runtime entry points (goal.mjs, plan.mjs, journal.mjs, hook-span.mjs,
// observability timeline) against seeded temp mission stores; no child processes, no CLI spawns.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  dispatchEnd, dispatchStart, foldCached, goalStatus, jobEnd, jobStart, resumeGoal, stopGoal,
} from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordDecision, recordRelease, readPlan, startJob, endJob, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { startSpan } from '../../../template_project/.claude/ukit/runtime/hook-span.mjs';
import { buildTimingRow, telemetryDirFor, TELEMETRY_VERSION } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { buildTimeline, renderTimeline } from '../../../src/core/observability/support/timeline.js';
import {
  MID, eventsFileOf, expectRowIdentity, mkTmp, missionDirOf, readMissionEvents, rowsOf, seedMission, teardownSharedDrives, title,
} from './lane1-helpers.mjs';

afterEach(teardownSharedDrives);

it(title('002', 'driven on the real goal.mjs dispatch chain: dispatchStart → jobStart/jobEnd(failed) → dispatchEnd(failed) → foldCached, then buildTimeline correlates the blocker to the authoritative job/task/review/registry records in events.jsonl'), async () => {
  expectRowIdentity(expect, '002', title('002', ''));
  const root = mkTmp('b36a-002-');
  seedMission(root);

  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', description: 'verify blocker correlation', subagentType: 'reviewer', now: Date.now() - 80 });
  expect(st.ok).toBe(true);
  expect(st.goalId).toMatch(/^G-/);
  const jb = await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-9', command: 'yarn test' });
  expect(jb.ok).toBe(true);
  const je = await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-9', status: 'failed' });
  expect(je.ok).toBe(true);
  const en = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', status: 'failed', sessionKey: 's1' });
  expect(en.ok).toBe(true);
  // review/policy + registry receipts recorded by the real owner APIs
  const dec = await recordDecision({ projectRoot: root, missionId: MID, id: 'dec-1', decision: 'keep-span', scope: 'telemetry' });
  expect(dec.ok).toBe(true);
  const rel = await recordRelease({ projectRoot: root, missionId: MID, version: '9.9.9-b36', tag: 'v9.9.9-b36', gitHead: 'b36head', gitTags: ['v9.9.9-b36'], consumerRef: 'npm:@ngockhoale/ukit' });
  expect(rel.ok).toBe(true);
  foldCached(root, MID, 's1');

  // authoritative state kinds in the canonical journal (job / task / review / registry)
  const events = readMissionEvents(root);
  const kinds = events.map((e) => e.kind);
  expect(kinds).toEqual(expect.arrayContaining(['goal.activate', 'dispatch', 'goal.job', 'goal.job.end', 'dispatch.end', 'decision.record', 'release.record']));
  const jobEndEv = events.find((e) => e.kind === 'goal.job.end');
  expect(jobEndEv.data).toMatchObject({ taskId: 'bash-9', status: 'failed' });
  expect(jobEndEv.data.goalId).toBe(st.goalId);
  expect(events.find((e) => e.kind === 'release.record').data).toMatchObject({ version: '9.9.9-b36', consumerRef: 'npm:@ngockhoale/ukit' });
  expect(events.find((e) => e.kind === 'decision.record').data).toMatchObject({ id: 'dec-1', decision: 'keep-span' });

  // correlation chain: timeline trace ↔ telemetry span row ↔ authoritative events on the same ids
  const tl = buildTimeline({ projectRoot: root });
  const trace = tl.traces.find((t) => t.session === 's1');
  expect(trace.goalId).toBe(st.goalId);
  expect(trace.missionId).toBe(MID);
  const spanRow = rowsOf(root, 's1').find((r) => r.hook === 'dispatch:reviewer');
  expect(spanRow).toMatchObject({ outcome: 'failed', goalId: st.goalId, missionId: MID });
  expect(trace.traceId).toBe(spanRow.traceId);
  expect(trace.hooks.some((h) => h.work && h.hook === 'dispatch:reviewer' && h.outcome === 'failed')).toBe(true);

  // task state view carries the authoritative job record
  const gs = goalStatus(root, MID, 's1');
  expect(Array.isArray(gs.jobs)).toBe(true);
  expect(gs.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: 'bash-9', status: 'failed', command: 'yarn test' })]));
  expect(renderTimeline(tl)).toContain('failed');

  // low-overhead: the correlation build is cheap and the span row recorded real elapsed time
  const t0 = performance.now();
  buildTimeline({ projectRoot: root });
  const buildMs = performance.now() - t0;
  expect(buildMs).toBeLessThan(500);
  expect(spanRow.elapsedMs).toBeGreaterThan(0);
  console.log(`[V5-19:002] buildTimeline on ${events.length} authoritative events: ${buildMs.toFixed(2)}ms; span row elapsedMs=${spanRow.elapsedMs}`);
}, 15000);

it(title('044', 'driven on the real mission journal: plan.startJob/endJob receipts, plan.recordDecision policy decision and plan.recordRelease registry observation located in .ukit/storage/mission/M-1/events.jsonl and folded via plan.readPlan'), async () => {
  expectRowIdentity(expect, '044', title('044', ''));
  const root = mkTmp('b36a-044-');
  seedMission(root);

  // the plan anchor comes first (real usage: the plan fold is anchored at plan.set), then receipts
  const plan = await setPlan({ projectRoot: root, missionId: MID, objective: 'b36 lane1', scope: 'telemetry' });
  expect(plan.ok).toBe(true);

  const j = await startJob({ projectRoot: root, missionId: MID, jobId: 'j1', kind: 'test', key: 'k1', hostId: 'bash-77' });
  expect(j.ok).toBe(true);
  const e = await endJob({ projectRoot: root, missionId: MID, jobId: 'j1', outcome: 'success', ref: 'tests/trace/b36' });
  expect(e.ok).toBe(true);
  const d = await recordDecision({ projectRoot: root, missionId: MID, id: 'dec-1', decision: 'keep-helpers', scope: 'telemetry' });
  expect(d.ok).toBe(true);
  const r = await recordRelease({ projectRoot: root, missionId: MID, version: '1.0.0-b36', tag: 'v1.0.0-b36', gitHead: 'abc111', gitTags: ['v1.0.0-b36'], consumerRef: 'npm:@ngockhoale/ukit' });
  expect(r.ok).toBe(true);

  // actual receipts located in the canonical journal with their real data
  const events = readMissionEvents(root);
  const kinds = events.map((x) => x.kind);
  expect(kinds).toEqual(expect.arrayContaining(['job.start', 'job.end', 'decision.record', 'release.record']));
  expect(events.find((x) => x.kind === 'job.start').data).toMatchObject({ jobId: 'j1', kind: 'test', hostId: 'bash-77' });
  expect(events.find((x) => x.kind === 'job.end').data).toMatchObject({ jobId: 'j1', outcome: 'success', ref: 'tests/trace/b36' });
  expect(events.find((x) => x.kind === 'decision.record').data).toMatchObject({ id: 'dec-1', decision: 'keep-helpers', scope: 'telemetry' });
  expect(events.find((x) => x.kind === 'release.record').data).toMatchObject({ version: '1.0.0-b36', tag: 'v1.0.0-b36', gitHead: 'abc111', gitTags: ['v1.0.0-b36'], consumerRef: 'npm:@ngockhoale/ukit' });

  // and the folded plan view (real readPlan, no synthetic store) carries the same observations
  const st = readPlan(root, MID);
  expect(st.releases[0]).toMatchObject({ version: '1.0.0-b36', tag: 'v1.0.0-b36', gitHead: 'abc111', gitTags: ['v1.0.0-b36'], consumerRef: 'npm:@ngockhoale/ukit' });
  expect(st.decisions).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'dec-1', decision: 'keep-helpers', scope: 'telemetry' })]));
}, 15000);

it(title('049', 'driven on the repository’s real schema and entry points: TELEMETRY_VERSION=1 buildTimingRow allowlist schema, hook-span dispatch rows on the goal.mjs chain, and only the canonical owner paths (.ukit/storage/cache/hook-latency + .ukit/storage/mission)'), async () => {
  expectRowIdentity(expect, '049', title('049', ''));
  // real compact schema: buildTimingRow copies ONLY the allowlisted metadata fields
  expect(TELEMETRY_VERSION).toBe(1);
  const row = buildTimingRow({ ts: 111, event: 'PreToolUse', tool: 'Bash', toolUseId: 'tu-1', hook: 'guard', elapsedMs: 4, outcome: 'ok', junkField: 'MUST-NOT-APPEAR', homePath: '/b36-fixtures/planted-home-path' });
  expect(row).toEqual({ v: 1, ts: 111, hookEvent: 'PreToolUse', toolName: 'Bash', toolUseId: 'tu-1', hook: 'guard', elapsedMs: 4, outcome: 'ok' });

  // real entry points write the real rows into the real owner paths
  const root = mkTmp('b36a-049-');
  seedMission(root);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', description: 'schema', subagentType: 'reviewer' });
  expect(st.ok).toBe(true);
  const en = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', status: 'completed', sessionKey: 's1' });
  expect(en.ok).toBe(true);
  const rows = rowsOf(root, 's1');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    v: 1, hook: 'dispatch:reviewer', hookEvent: 'dispatch', toolName: 'Agent', toolUseId: 't1',
    outcome: 'completed', goalId: st.goalId, missionId: MID,
  });
  expect(rows[0].traceId).toMatch(/^trace-/);
  expect(rows[0].spanId).toMatch(/^span-/);
  expect(rows[0].elapsedMs).toBeGreaterThanOrEqual(0);

  // canonical owners only — no synthetic store anywhere under .ukit/storage
  expect(fs.existsSync(path.join(telemetryDirFor(root), 's1.jsonl'))).toBe(true);
  expect(fs.existsSync(eventsFileOf(root))).toBe(true);
  const storage = path.join(root, '.ukit', 'storage');
  const files = [];
  const walk = (d, rel = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rp = `${rel}${e.name}`;
      if (e.isDirectory()) walk(path.join(d, e.name), `${rp}/`);
      else files.push(rp);
    }
  };
  walk(storage);
  expect(files.length).toBeGreaterThan(0);
  expect(files.every((f) => f.startsWith('mission/') || f.startsWith('cache/hook-latency/'))).toBe(true);
}, 15000);

it(title('181', 'driven on authentic owner events only: journal.recordPrompt(user STOP) + goal.stopGoal/goal.resumeGoal, with gate observations read back from the goalStatus fold (stopped state, stopRequested dispatches, goal-stopped launch refusal, reopened gate)'), async () => {
  expectRowIdentity(expect, '181', title('181', ''));
  const root = mkTmp('b36a-181-');
  seedMission(root);

  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', subagentType: 'reviewer' });
  expect(st.ok).toBe(true);

  // authentic owner STOP event (user prompt + owner stopGoal)
  const pr = await recordPrompt({ projectRoot: root, missionId: MID, sessionKey: 's1', origin: 'user', prompt: 'STOP. dừng lại ngay' });
  expect(pr.ok).toBe(true);
  const sp = await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 's1', checkpoint: 'b36-cp1' });
  expect(sp.ok).toBe(true);

  // gate observations come from the fold built only from those owner events
  const gs = goalStatus(root, MID, 's1');
  expect(gs.stopped).toMatchObject({ checkpoint: 'b36-cp1' });
  const disp = gs.dispatches.find((d) => d.toolUseId === 't1');
  expect(disp.stopRequested).toBe(true);
  const events = readMissionEvents(root);
  expect(events.find((e) => e.kind === 'goal.stop').data).toMatchObject({ goalId: st.goalId, checkpoint: 'b36-cp1' });
  expect(events.some((e) => e.kind === 'prompt')).toBe(true);

  // a new dispatch while stopped is refused by the gate (owner-event state, not host probing):
  // it does not activate a new goal and the job step is refused with the owner-stop reason
  const blocked = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't2', subagentType: 'worker' });
  expect(blocked.ok).toBe(true);
  expect(blocked.activated).toBe(false);
  expect(blocked.ownerStop).toBe(true);
  expect(blocked.jobStarted).toBe(false);
  expect(blocked.jobReason).toBe('owner-stop');

  // owner resume reopens the gate; only then does a dispatch activate again
  const rs = await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' });
  expect(rs.ok).toBe(true);
  expect(goalStatus(root, MID, 's1').stopped ?? null).toBeNull();
  const again = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't3', subagentType: 'worker' });
  expect(again.ok).toBe(true);
  // the gate is genuinely open again: the owner-stop refusal fields are gone and the dispatch
  // attaches to the session's goal (only a session's FIRST dispatch activates a new goal)
  expect(again.ownerStop ?? false).toBe(false);
  expect(again.jobReason ?? null).toBeNull();
  expect(again.goalId).toBe(st.goalId);
  expect(readMissionEvents(root).some((e) => e.kind === 'goal.resume')).toBe(true);
}, 15000);

it(title('190', 'driven on the owner fold/journal staying canonical while a scoped contributor (hook-span row from another session, stamped with the owner goalId) adds telemetry evidence without touching the owner state'), async () => {
  expectRowIdentity(expect, '190', title('190', ''));
  const root = mkTmp('b36a-190-');
  seedMission(root);

  // owner drives sTOP + resume through the owner API — canonical state lands in events.jsonl + goal-fold.json
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', subagentType: 'reviewer' });
  expect(st.ok).toBe(true);
  expect((await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 's1', checkpoint: 'cp' })).ok).toBe(true);
  expect((await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' })).ok).toBe(true);
  const evFile = eventsFileOf(root);
  const foldFile = path.join(missionDirOf(root), 'goal-fold.json');
  const evSizeBefore = fs.statSync(evFile).size;
  const foldBefore = fs.readFileSync(foldFile, 'utf8');

  // another role contributes scoped evidence: a hook span from session s2 on the same goal
  const sp = await startSpan(root, 's2', 'dispatch:worker', { startedAt: Date.now() - 20, goalId: st.goalId, missionId: MID, event: 'dispatch', tool: 'Agent', toolUseId: 'tu-s2' });
  expect(await sp.end('completed')).toBe(true);
  const rows = rowsOf(root, 's2');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ hook: 'dispatch:worker', outcome: 'completed', goalId: st.goalId, missionId: MID });

  // the contributor's evidence is scoped to telemetry — the owner's canonical state is untouched
  expect(fs.statSync(evFile).size).toBe(evSizeBefore);
  expect(fs.readFileSync(foldFile, 'utf8')).toBe(foldBefore);
  expect(readMissionEvents(root).some((e) => e.kind === 'dispatch' && e.sessionKey === 's2')).toBe(false);

  // the owner fold still answers from its own canonical state (goal + stopped cleared by resume)
  const gs = goalStatus(root, MID, 's1');
  expect(gs.goalId).toBe(st.goalId);
  expect(gs.stopped ?? null).toBeNull();
}, 15000);

// taskState.js (V5-19) — the state of the task itself for `ukit telemetry digest`: owner STOP, plan and next step, goal jobs with
// their real result and session, open waits. Read from the canonical mission record through the installed runtime; it never decides
// anything, writes nothing (persist: false) and never fails the digest. The record is shared by Claude Code, Codex and omp, so the answer does not depend on the engine.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { readWaits } from './timeline.js';

const PKG_MISSION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../template_project/.claude/ukit/runtime/mission');
const MAX_JOBS = 12;
const MAX_WAITS = 8;

async function load(projectRoot, name) {
  for (const dir of [path.join(projectRoot, '.claude', 'ukit', 'runtime', 'mission'), PKG_MISSION]) {
    try {
      await fs.access(path.join(dir, name));
      return await import(pathToFileURL(path.join(dir, name)).href);
    } catch { /* try next */ }
  }
  return null;
}

export async function readTaskState(projectRoot, { now = Date.now() } = {}) {
  const none = (reason) => ({ status: 'no_data', reason });
  try {
    const [store, plan, goal, redact] = await Promise.all(['store.mjs', 'plan.mjs', 'goal.mjs', 'redact.mjs'].map((n) => load(projectRoot, n)));
    if (!store?.readActive || !plan?.readPlan || !redact?.redactText) return none('mission_runtime_unavailable');
    const missionId = store.readActive(projectRoot)?.activeMissionId;
    if (!missionId) return none('no_mission_recorded');
    const safe = (t, n = 300) => redact.redactText(String(t ?? '')).text.slice(0, n);
    const st = plan.readPlan(projectRoot, missionId, { now, persist: false });
    const next = st ? plan.nextStep(st) : null;
    const goals = goal?.predecessorGoals ? goal.predecessorGoals(projectRoot, missionId, { persist: false }) : [];
    // Open jobs first: a bound must never hide the job that still needs an action.
    const jobs = goals.flatMap((g) => (g.goal.jobs ?? []).map((j) => ({ id: safe(j.taskId, 80), status: String(j.status), session: safe(g.sessionKey, 80), command: safe(j.command, 120) })))
      .sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running'));
    const waits = readWaits(projectRoot, missionId, now)
      .map((w) => ({ id: safe(w.id, 80), reason: safe(w.reason, 40), waiting_min: w.waitingMin, note: safe(w.note, 160) }));
    return {
      status: 'recorded',
      mission_id: String(missionId),
      stopped: next?.kind === 'stopped' || goals.some((g) => Boolean(g.goal.stopped)),
      next: next ? { kind: next.kind, ...(next.reason ? { reason: safe(next.reason) } : {}) } : null,
      plan: st ? plan.renderPlan(st, 2000) : null,
      jobs: jobs.slice(0, MAX_JOBS),
      jobs_omitted: Math.max(0, jobs.length - MAX_JOBS),
      waits: waits.slice(0, MAX_WAITS),
      waits_omitted: Math.max(0, waits.length - MAX_WAITS),
    };
  } catch {
    return none('mission_record_unreadable');
  }
}

export function renderTaskState(t) {
  const out = ['## task state'];
  if (t.status !== 'recorded') return [...out, `- no data (${t.reason})`].join('\n');
  out.push(`- owner STOP: ${t.stopped ? 'in effect' : 'not in effect'}`);
  if (t.plan) out.push(...t.plan.split('\n').map((l) => (l.startsWith('- ') ? l : `- ${l}`)));
  else out.push('- plan: none');
  for (const j of t.jobs) out.push(`- background job ${j.id} ${j.status} session=${j.session}${j.command ? ` · ${j.command}` : ''}`);
  if (t.jobs_omitted) out.push(`- … ${t.jobs_omitted} more background job(s) omitted`);
  for (const w of t.waits) out.push(`- waiting ${w.reason} ${w.id}${w.waiting_min === null ? '' : ` ${w.waiting_min} min`}${w.note ? ` · ${w.note}` : ''}`);
  if (t.waits_omitted) out.push(`- … ${t.waits_omitted} more wait(s) omitted`);
  return out.join('\n');
}

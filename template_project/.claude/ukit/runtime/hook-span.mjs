// hook-span.mjs (V5-19) — cheap trace/span identity for hook executions.
// No recorder, no goal.mjs import: the hot path only reads the mission active
// pointer and `<mission>/goal-fold.json` (when a writer produced one) once per
// process. Every failure degrades to "no goal" — never throws, never blocks.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

const safeId = (v) => (typeof v === 'string' && v ? v.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 64) : null);

/** Cheap mission/goal lookup for a session. Returns {missionId, goalId} (nulls when unknown). */
export function resolveGoalContext(projectRoot, sessionId) {
  try {
    const missionRoot = path.join(String(projectRoot), '.ukit', 'storage', 'mission');
    const active = readJson(path.join(missionRoot, 'active.json'));
    const sessionMission = active?.sessions && typeof sessionId === 'string'
      ? active.sessions[sessionId]?.missionId
      : null;
    const missionId = safeId(sessionMission || active?.activeMissionId);
    if (!missionId) return { missionId: null, goalId: null };
    const fold = readJson(path.join(missionRoot, missionId, 'goal-fold.json'));
    // goal.mjs writes {seq, sessions: {<sessionKey>: {goal}}}; the key is the session id sanitized as in the mission hooks.
    const key = typeof sessionId === 'string' ? sessionId.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) : '';
    const own = key && fold?.sessions && Object.hasOwn(fold.sessions, key) ? fold.sessions[key] : null;
    const goalId = safeId(own?.goal?.goalId ?? (fold?.sessions ? null : (fold?.goalId ?? fold?.goal?.goalId)));
    return { missionId, goalId };
  } catch {
    return { missionId: null, goalId: null };
  }
}

/** Deterministic trace id: one trace per session + goal (else mission, else session). */
export function traceIdFor({ sessionId, goalId, missionId }) {
  const key = `${sessionId || 'nosession'}|${goalId || missionId || ''}`;
  return `trace-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)}`;
}

/** Begin a chain-level context; `step()` yields per-hook span fields. */
export function createHookTrace(projectRoot, sessionId) {
  const ctx = resolveGoalContext(projectRoot, sessionId);
  const traceId = traceIdFor({ sessionId, ...ctx });
  const chainSpanId = `span-${crypto.randomBytes(6).toString('hex')}`;
  const base = { traceId, ...(ctx.goalId ? { goalId: ctx.goalId } : {}), ...(ctx.missionId ? { missionId: ctx.missionId } : {}) };
  return {
    traceId,
    chain: { ...base, spanId: chainSpanId },
    step: () => ({ ...base, spanId: `span-${crypto.randomBytes(6).toString('hex')}`, parentSpanId: chainSpanId }),
  };
}

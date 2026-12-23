// V5-10: every review of a task leaves the command that ran, who ran it and how it ended in the task's own record.
// Sol is advice: its record never proves a requirement and never satisfies a release gate (that is the plan's `review` evidence).
import { producerOf } from './evidence.mjs';
import { appendEvent, readActive, readEventsOfKinds } from './store.mjs';

const cut = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function recordReviewRun({ projectRoot, sessionKey, command, status, outcome = '', open = 0, ref = '' } = {}) {
  try {
    const key = String(sessionKey || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
    // Only the session's own task: another session's active mission is never written to.
    const missionId = key ? readActive(projectRoot)?.sessions?.[key]?.missionId : null;
    if (!missionId || !command || !status) return { ok: false, reason: 'no-mission' };
    const data = { reviewer: 'sol', command: cut(command, 80), evidenceOwner: producerOf({ sessionKey: key }).session, status: cut(status, 30), outcome: cut(outcome, 40), open: Number(open) || 0, gate: 'none', ref: cut(ref, 120) };
    const r = await appendEvent(projectRoot, missionId, { kind: 'review.run', sessionKey: key, data });
    return { ok: Boolean(r?.ok), missionId };
  } catch { return { ok: false, reason: 'error' }; }
}

/** Two lines at most: the last advisory review, and the independent review the release gate reads. */
export function reviewLines(projectRoot, missionId, planState = null) {
  const lines = [];
  const e = readEventsOfKinds(projectRoot, missionId, ['review.run']).at(-1)?.data;
  if (e) lines.push(`review: ${e.command} -> ${e.status}${e.outcome && e.outcome !== e.status ? ` (${e.outcome}, ${e.open} open)` : ''}; run by session ${e.evidenceOwner}; advice only, no gate`);
  const g = (planState?.evidence || []).filter((x) => x.kind === 'review').at(-1);
  if (g) lines.push(`review gate: ${g.ref} -> ${g.ok ? 'accepted' : 'refused'}${g.command ? ` by ${g.command}` : ''}; recorded by session ${g.by?.session ? producerOf({ sessionKey: g.by.session }).session : 'unknown'}${planState.candidate && g.candidate !== planState.candidate.id ? '; for another candidate' : ''}`);
  return lines;
}

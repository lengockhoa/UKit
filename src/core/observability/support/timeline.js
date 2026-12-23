// timeline.js (V5-19) — one task's hook timeline, read COLD from the hook
// latency rows (.ukit/storage/cache/hook-latency/*.jsonl). Rows stamped by the
// chain runner carry traceId/spanId/goalId; older rows group as `untraced`.
// Read-only, never throws, bounded.
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILES = 200;
const MAX_ROWS_PER_FILE = 5000;
// V5-19: hook-name prefixes of non-hook units of work recorded through startSpan.
const WORK_PREFIXES = ['dispatch:', 'sol:'];
const SUCCESS_OUTCOMES = new Set(['ok', 'completed', 'done']); // 'done' = Sol advise/review success terminal
const STALE_RUNNING_MS = 6 * 3600 * 1000; // same horizon as mission/goal.mjs STALE_RUNNING_MS

// Running jobs/dispatches of a goal, read from the mission goal-fold snapshot. Anything unreadable -> none.
// V5-19: a receipt still `running` past the stale horizon is never dropped silently — it lands in `stale`
// (with its age) so a never-ended job stays diagnosable instead of vanishing from the timeline.
function readPending(projectRoot, goalId, now) {
  const out = [];
  const stale = [];
  try {
    const missionRoot = path.join(String(projectRoot), '.ukit', 'storage', 'mission');
    const active = JSON.parse(fs.readFileSync(path.join(missionRoot, 'active.json'), 'utf8'));
    const missionId = String(active?.activeMissionId ?? '').replace(/[^A-Za-z0-9_.-]/g, '_');
    if (!missionId) return { pending: out, stale };
    const fold = JSON.parse(fs.readFileSync(path.join(missionRoot, missionId, 'goal-fold.json'), 'utf8'));
    for (const st of Object.values(fold?.sessions ?? {})) {
      if (st?.goal?.goalId !== goalId) continue;
      for (const [kind, list] of [['job', st.jobs], ['dispatch', st.dispatches]]) {
        for (const [id, x] of Array.isArray(list) ? list : []) {
          const started = Number(x?.startedAt ?? x?.ts ?? 0);
          if (x?.status !== 'running') continue;
          if (!started || now - started < STALE_RUNNING_MS) out.push({ kind, id: String(id), status: 'pending', reason: `waiting for this ${kind} to end`, runningMin: started ? Math.round((now - started) / 60000) : null, ...(kind === 'dispatch' && x?.subagentType ? { label: String(x.subagentType) } : {}) });
          else stale.push({ kind, id: String(id), status: 'stale', ageMin: Math.round((now - started) / 60000) });
        }
      }
    }
  } catch { /* no mission state */ }
  return { pending: out, stale };
}

// V5-19 #281: why the task waits, from the mission journal's own delay.start/delay.end events (quota, approval, provider,
// worktree, resource, verification). A delay with no end event is still open; the note is already redacted at write time.
export function readWaits(projectRoot, missionId, now) {
  const open = new Map();
  try {
    const mid = String(missionId ?? '').replace(/[^A-Za-z0-9_.-]/g, '_');
    if (!mid) return [];
    const dir = path.join(String(projectRoot), '.ukit', 'storage', 'mission', mid);
    const files = fs.readdirSync(dir).filter((f) => /^events(\.\d{4})?\.jsonl$/.test(f));
    const events = new Map();
    for (const f of files) {
      for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
        if (!line.includes('"kind":"delay.')) continue;
        try { const e = JSON.parse(line); if (Number.isFinite(e?.seq) && e.data?.id) events.set(e.id ?? e.seq, e); } catch { /* torn line */ }
      }
    }
    for (const e of [...events.values()].sort((a, b) => a.seq - b.seq)) {
      if (e.kind === 'delay.start') { if (!open.has(e.data.id)) open.set(e.data.id, e); }
      else if (e.kind === 'delay.end') open.delete(e.data.id);
    }
  } catch { return []; }
  return [...open.values()].map((e) => ({
    id: String(e.data.id), reason: String(e.data.reason ?? 'other'), note: String(e.data.note ?? ''),
    waitingMin: Number.isFinite(e.ts) ? Math.max(0, Math.round((now - e.ts) / 60000)) : null,
  }));
}

function readRows(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const rows = [];
  for (const line of text.split('\n').slice(-MAX_ROWS_PER_FILE)) {
    if (!line) continue;
    try { const r = JSON.parse(line); if (r && typeof r === 'object') rows.push(r); } catch { /* skip torn line */ }
  }
  return rows;
}

function pct(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

/**
 * @returns {{traces: Array}} traces sorted newest-first; each has hooks[] in time order.
 */
export function buildTimeline({ projectRoot, session = null, trace = null, goal = null, limit = 5, now = Date.now() } = {}) {
  const dir = path.join(String(projectRoot), '.ukit', 'storage', 'cache', 'hook-latency');
  let files = [];
  try {
    files = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => e.name).slice(0, MAX_FILES);
  } catch { /* none */ }
  const groups = new Map();
  const seenSpans = new Set();
  for (const f of files) {
    const sessionName = f.replace(/\.jsonl$/, '');
    if (session && sessionName !== session) continue;
    for (const r of readRows(path.join(dir, f))) {
      const id = typeof r.traceId === 'string' ? r.traceId : `untraced:${sessionName}`;
      if (trace && id !== trace) continue;
      if (goal && r.goalId !== goal) continue;
      // A replayed row (same trace + span + hook + ts) is one hook run, not two.
      if (typeof r.spanId === 'string') {
        const key = `${id}|${r.spanId}|${r.hook ?? ''}|${r.ts ?? ''}`;
        if (seenSpans.has(key)) continue;
        seenSpans.add(key);
      }
      let g = groups.get(id);
      if (!g) { g = { traceId: id, session: sessionName, goalId: null, missionId: null, hooks: [] }; groups.set(id, g); }
      g.goalId = g.goalId || r.goalId || null;
      g.missionId = g.missionId || r.missionId || null;
      g.hooks.push({
        ts: Number.isFinite(r.ts) ? r.ts : 0,
        event: r.hookEvent ?? null,
        tool: r.toolName ?? null,
        toolUseId: typeof r.toolUseId === 'string' ? r.toolUseId : null,
        hook: r.hook ?? null,
        elapsedMs: Number.isFinite(r.elapsedMs) ? r.elapsedMs : null,
        outcome: r.outcome ?? 'ok',
        spanId: r.spanId ?? null,
        parentSpanId: r.parentSpanId ?? null,
        chain: r.hook === 'hook-chain-runner',
        // V5-19: a non-hook unit of work (startSpan, e.g. dispatch:<type>, sol:advise) — shown, never mixed into hook step stats.
        work: typeof r.hook === 'string' && WORK_PREFIXES.some((p) => r.hook.startsWith(p)),
      });
    }
  }
  const traces = [...groups.values()].map((g) => {
    g.hooks.sort((a, b) => a.ts - b.ts);
    const steps = g.hooks.filter((h) => !h.chain && !h.work && h.elapsedMs !== null).map((h) => h.elapsedMs).sort((a, b) => a - b);
    // A work span (dispatch:*) ends with its dispatch status; `completed` is the success terminal, not a failure.
    const failures = g.hooks.filter((h) => !SUCCESS_OUTCOMES.has(h.outcome));
    return {
      ...g,
      startTs: g.hooks[0]?.ts ?? 0,
      endTs: g.hooks[g.hooks.length - 1]?.ts ?? 0,
      summary: {
        hooks: g.hooks.length,
        failures: failures.length,
        outcomes: failures.reduce((m, h) => ({ ...m, [h.outcome]: (m[h.outcome] || 0) + 1 }), {}),
        stepP50Ms: pct(steps, 50),
        stepP95Ms: pct(steps, 95),
        // No measured step is `null` (rendered no_data), never a fabricated 0.
        totalStepMs: steps.length ? steps.reduce((s, v) => s + v, 0) : null,
      },
      ...(g.goalId ? readPending(projectRoot, g.goalId, now) : { pending: [], stale: [] }),
      // Waits belong to the whole mission, so they are shown on each of its traces.
      waits: g.missionId ? readWaits(projectRoot, g.missionId, now) : [],
    };
  }).sort((a, b) => b.endTs - a.endTs);
  return { traces: traces.slice(0, Math.max(1, limit)), tracesTotal: traces.length };
}

export function renderTimeline({ traces, tracesTotal }) {
  if (!traces.length) return 'timeline: no hook latency rows found';
  const out = [];
  for (const t of traces) {
    out.push(`## trace ${t.traceId}${t.goalId ? ` goal=${t.goalId}` : ''}${t.missionId ? ` mission=${t.missionId}` : ''} session=${t.session}`);
    const s = t.summary;
    out.push(`hooks=${s.hooks} failures=${s.failures} step p50=${s.stepP50Ms === null ? 'no_data' : `${s.stepP50Ms}ms`} p95=${s.stepP95Ms === null ? 'no_data' : `${s.stepP95Ms}ms`} total=${s.totalStepMs === null ? 'no_data' : `${s.totalStepMs}ms`}`);
    for (const p of t.pending ?? []) out.push(`  pending ${p.kind} ${p.id}${p.label ? ` (${p.label})` : ''}${p.reason ? ` — ${p.reason}${p.runningMin === null ? '' : `, running ${p.runningMin}min`}` : ''}`);
    for (const w of t.waits ?? []) out.push(`  waiting ${w.reason} ${w.id}${w.waitingMin === null ? '' : ` for ${w.waitingMin}min`}${w.note ? ` — ${w.note}` : ''}`);
    for (const p of t.stale ?? []) out.push(`  stale ${p.kind} ${p.id} running ${p.ageMin}min with no end receipt — check the host task before any retry`);
    for (const h of t.hooks) {
      const when = h.ts ? new Date(h.ts).toISOString().slice(11, 23) : '??:??';
      out.push(`  ${when} ${h.chain ? 'chain' : h.work ? 'work ' : 'step '} ${h.event ?? '-'}${h.tool ? `/${h.tool}` : ''} ${h.hook ?? '-'} ${h.elapsedMs ?? '?'}ms ${h.outcome}`);
    }
  }
  if (tracesTotal > traces.length) out.push(`(${tracesTotal - traces.length} older trace(s) omitted; use --limit)`);
  return out.join('\n');
}

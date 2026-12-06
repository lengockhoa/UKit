// timeline.js (V5-19) — one task's hook timeline, read COLD from the hook
// latency rows (.ukit/storage/cache/hook-latency/*.jsonl). Rows stamped by the
// chain runner carry traceId/spanId/goalId; older rows group as `untraced`.
// Read-only, never throws, bounded.
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILES = 200;
const MAX_ROWS_PER_FILE = 5000;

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
export function buildTimeline({ projectRoot, session = null, trace = null, goal = null, limit = 5 } = {}) {
  const dir = path.join(String(projectRoot), '.ukit', 'storage', 'cache', 'hook-latency');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).slice(0, MAX_FILES);
  } catch { /* none */ }
  const groups = new Map();
  for (const f of files) {
    const sessionName = f.replace(/\.jsonl$/, '');
    if (session && sessionName !== session) continue;
    for (const r of readRows(path.join(dir, f))) {
      const id = typeof r.traceId === 'string' ? r.traceId : `untraced:${sessionName}`;
      if (trace && id !== trace) continue;
      if (goal && r.goalId !== goal) continue;
      let g = groups.get(id);
      if (!g) { g = { traceId: id, session: sessionName, goalId: null, missionId: null, hooks: [] }; groups.set(id, g); }
      g.goalId = g.goalId || r.goalId || null;
      g.missionId = g.missionId || r.missionId || null;
      g.hooks.push({
        ts: Number.isFinite(r.ts) ? r.ts : 0,
        event: r.hookEvent ?? null,
        tool: r.toolName ?? null,
        hook: r.hook ?? null,
        elapsedMs: Number.isFinite(r.elapsedMs) ? r.elapsedMs : null,
        outcome: r.outcome ?? 'ok',
        spanId: r.spanId ?? null,
        parentSpanId: r.parentSpanId ?? null,
        chain: r.hook === 'hook-chain-runner',
      });
    }
  }
  const traces = [...groups.values()].map((g) => {
    g.hooks.sort((a, b) => a.ts - b.ts);
    const steps = g.hooks.filter((h) => !h.chain && h.elapsedMs !== null).map((h) => h.elapsedMs).sort((a, b) => a - b);
    const failures = g.hooks.filter((h) => h.outcome !== 'ok');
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
        totalStepMs: steps.reduce((s, v) => s + v, 0),
      },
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
    out.push(`hooks=${s.hooks} failures=${s.failures} step p50=${s.stepP50Ms ?? 'n/a'}ms p95=${s.stepP95Ms ?? 'n/a'}ms total=${s.totalStepMs}ms`);
    for (const h of t.hooks) {
      const when = h.ts ? new Date(h.ts).toISOString().slice(11, 23) : '??:??';
      out.push(`  ${when} ${h.chain ? 'chain' : 'step '} ${h.event ?? '-'}${h.tool ? `/${h.tool}` : ''} ${h.hook ?? '-'} ${h.elapsedMs ?? '?'}ms ${h.outcome}`);
    }
  }
  if (tracesTotal > traces.length) out.push(`(${tracesTotal - traces.length} older trace(s) omitted; use --limit)`);
  return out.join('\n');
}

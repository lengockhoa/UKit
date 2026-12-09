// codex-rollout.mjs — recover Codex sub-agent dispatches from the session rollouts Codex writes itself (V5-02/V5-04).
// Codex has no hooks, so `ukit mission dispatch start` depends on the agent remembering it. This reads
// $CODEX_HOME (default ~/.codex)/sessions/YYYY/MM/DD/rollout-*.jsonl, keeps only rollouts whose recorded cwd is this project,
// and records the missing dispatch / dispatch.end events through the same goal.mjs functions the CLI uses (dedupe keys
// `dispatch:<session>:<id>` make it idempotent; an id already recorded by hand is never overwritten).
//
// Tolerant parser, nothing guessed: a record is used only when it matches a known shape; everything else is counted as
// `skipped`. Known shapes (JSONL, one {timestamp,type,payload} per line):
//   session_meta                      payload.cwd (+ payload.id)
//   response_item / function_call     payload.name in SPAWN_TOOLS, payload.call_id, payload.arguments (JSON string or object)
//   response_item / function_call_output  payload.call_id, payload.output (JSON string/object): an explicit terminal status
//                                     (completed|failed|errored|error|killed|cancelled) ends the dispatch; anything else leaves it open.
// Never throws; bounded (newest `maxFiles` rollouts, `maxBytes` per file).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dispatchStart, dispatchEnd, goalStatus } from './goal.mjs';
import { readActive, ensureMission } from './store.mjs';

export const SPAWN_TOOLS = new Set(['spawn_agent', 'multi_agent', 'agent_spawn']);
export const DEFAULT_MAX_FILES = 20;
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const TERMINAL = { completed: 'completed', complete: 'completed', failed: 'failed', errored: 'failed', error: 'failed', killed: 'killed', cancelled: 'killed', canceled: 'killed' };
const str = (v) => (typeof v === 'string' ? v : '');
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const json = (v) => { if (isObj(v) || Array.isArray(v)) return v; try { return JSON.parse(String(v)); } catch { return null; } };

function briefOf(a) {
  const direct = str(a.message) || str(a.prompt) || str(a.task) || str(a.instructions) || str(a.description);
  if (direct) return direct;
  if (Array.isArray(a.items)) return a.items.map((i) => (isObj(i) ? str(i.text) : str(i))).filter(Boolean).join('\n');
  return '';
}

/** Pure parse of one rollout's text -> { meta:{id,cwd}|null, calls:[{callId,name,ts,agent,model,brief,end?}], skipped }. */
export function parseRolloutText(text) {
  const out = { meta: null, calls: [], skipped: 0 };
  const byId = new Map();
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    let rec; try { rec = JSON.parse(line); } catch { out.skipped++; continue; }
    const p = isObj(rec) ? rec.payload : null;
    if (!isObj(p)) { out.skipped++; continue; }
    const ts = Date.parse(rec.timestamp);
    if (rec.type === 'session_meta') { if (str(p.cwd) && !out.meta) out.meta = { id: str(p.id), cwd: p.cwd }; continue; }
    if (rec.type !== 'response_item') { out.skipped++; continue; }
    if (p.type === 'function_call' && SPAWN_TOOLS.has(p.name) && str(p.call_id)) {
      const a = json(p.arguments);
      if (!isObj(a)) { out.skipped++; continue; }
      const call = { callId: p.call_id, name: p.name, ts: Number.isFinite(ts) ? ts : null, agent: str(a.agent_type) || str(a.agent) || str(a.subagent_type), model: str(a.model), brief: briefOf(a) };
      if (!byId.has(call.callId)) { byId.set(call.callId, call); out.calls.push(call); }
    } else if (p.type === 'function_call_output' && str(p.call_id)) {
      const c = byId.get(p.call_id);
      if (!c) continue;
      const o = json(p.output);
      const status = isObj(o) ? TERMINAL[str(o.status).toLowerCase()] : null;
      if (status) c.end = { status, ts: Number.isFinite(ts) ? ts : null };
    } else out.skipped++;
  }
  return out;
}

const realish = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
export function cwdInProject(cwd, projectRoot) {
  if (!cwd || !projectRoot) return false;
  const a = realish(cwd); const b = realish(projectRoot);
  return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
}

const listDesc = (dir) => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };
/** Newest-first rollout paths (YYYY/MM/DD layout, names carry the timestamp), at most `maxFiles`. */
export function listRollouts(codexHome, maxFiles = DEFAULT_MAX_FILES) {
  const root = path.join(codexHome, 'sessions');
  const out = [];
  for (const y of listDesc(root).filter((n) => /^\d{4}$/.test(n))) {
    for (const m of listDesc(path.join(root, y)).filter((n) => /^\d{2}$/.test(n))) {
      for (const d of listDesc(path.join(root, y, m)).filter((n) => /^\d{2}$/.test(n))) {
        for (const f of listDesc(path.join(root, y, m, d)).filter((n) => /^rollout-.*\.jsonl$/.test(n))) {
          out.push(path.join(root, y, m, d, f));
          if (out.length >= maxFiles) return out;
        }
      }
    }
  }
  return out;
}

const dispatchId = (callId) => { const id = `cx-${callId}`; return id.length <= 80 ? id : `cx-${crypto.createHash('sha1').update(callId).digest('hex').slice(0, 24)}`; };

/**
 * Record the sub-agent dispatches found in this project's recent Codex rollouts. Idempotent, bounded, never throws.
 * @returns {Promise<{ok:boolean, reason?:string, files:number, matched:number, started:number, ended:number, skippedRecords:number, oversize:number}>}
 */
export async function reconcileCodex({ projectRoot, sessionKey = 'codex', since = null, env = process.env, maxFiles = DEFAULT_MAX_FILES, maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const res = { ok: true, files: 0, matched: 0, started: 0, ended: 0, skippedRecords: 0, oversize: 0 };
  try {
    const sinceMs = since == null || since === '' ? null : (typeof since === 'number' ? since : Date.parse(since));
    if (sinceMs != null && !Number.isFinite(sinceMs)) return { ...res, ok: false, reason: 'bad-since' };
    const codexHome = str(env?.CODEX_HOME) || path.join(str(env?.HOME) || os.homedir(), '.codex');
    let missionId = null;
    for (const file of listRollouts(codexHome, maxFiles)) {
      res.files++;
      let text;
      try { if (fs.statSync(file).size > maxBytes) { res.oversize++; continue; } text = fs.readFileSync(file, 'utf8'); } catch { continue; }
      const parsed = parseRolloutText(text);
      res.skippedRecords += parsed.skipped;
      if (!parsed.meta || !cwdInProject(parsed.meta.cwd, projectRoot)) continue;
      res.matched++;
      for (const c of parsed.calls) {
        if (sinceMs != null && (c.ts == null || c.ts < sinceMs)) continue;
        if (!missionId) {
          const active = readActive(projectRoot);
          missionId = active?.sessions?.[sessionKey]?.missionId || active?.activeMissionId || ensureMission({ projectRoot, sessionKey })?.missionId;
          if (!missionId) return { ...res, ok: false, reason: 'no-mission' };
        }
        const toolUseId = dispatchId(c.callId);
        const known = goalStatus(projectRoot, missionId, sessionKey)?.dispatches?.some((d) => d.toolUseId === toolUseId);
        const s = await dispatchStart({ projectRoot, missionId, sessionKey, engine: 'codex', toolUseId, description: c.brief || `codex ${c.name}`, subagentType: c.agent, model: c.model, now: c.ts ?? Date.now() });
        if (s?.ok && !known) res.started++;
        if (c.end) {
          const e = await dispatchEnd({ projectRoot, missionId, toolUseId, status: c.end.status, sessionKey, force: true });
          if (e?.ok && !e.duplicate) res.ended++;
        }
      }
    }
    return res;
  } catch { return { ...res, ok: false, reason: 'error' }; }
}

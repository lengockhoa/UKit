// Deterministic local loop detection for Stop blocks (no LLM/network). Release is not approval.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withAsyncLock } from './async-lock.mjs';

const DEFAULTS = { enabled: true, maxNoProgressBlocks: 3, windowMinutes: 30 };
const MAX_SESSIONS = 20;
const MAX_CAUSES = 20;
const cache = (root, name) => path.join(root, '.ukit', 'storage', 'cache', name);
const sha = (t) => crypto.createHash('sha1').update(String(t)).digest('hex').slice(0, 16);
const readJson = async (f, d) => { try { const v = JSON.parse(await fs.readFile(f, 'utf8')); return v && typeof v === 'object' ? v : d; } catch { return d; } };
async function writeJson(f, v) {
  await fs.mkdir(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(v)}\n`, 'utf8');
  await fs.rename(tmp, f);
}

export function reasonCodeFor(owner, reason) {
  const norm = String(reason || '').split('\n', 1)[0]
    .replace(/'[^']*'|"[^"]*"/g, '<Q>').replace(/(?:[A-Za-z]:)?[\\/][\w.\-@\\/]+/g, '<P>')
    .replace(/\d+/g, 'N').replace(/\s+/g, ' ').trim().slice(0, 160);
  return `${owner || 'unknown'}:${sha(norm)}`;
}

export async function loadLoopConfig(root) {
  const c = (await readJson(path.join(root, '.ukit', 'storage', 'config.json'), {})).loopBreaker || {};
  const num = (v, d) => (Number.isFinite(v) ? Math.max(1, v) : d);
  return {
    enabled: typeof c.enabled === 'boolean' ? c.enabled : DEFAULTS.enabled,
    maxNoProgressBlocks: Math.floor(num(c.maxNoProgressBlocks, DEFAULTS.maxNoProgressBlocks)),
    windowMinutes: num(c.windowMinutes, DEFAULTS.windowMinutes),
  };
}

export async function progressFingerprint(root, runRoot = root) {
  const git = (a) => {
    try {
      const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] });
      return r.status === 0 ? r.stdout : 'na';
    } catch { return 'na'; }
  };
  let cur = 'no-run';
  try {
    const t = await fs.readFile(path.join(runRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    cur = ['Phase', 'Cursor', 'Next'].map((n) => t.match(new RegExp(`^${n}:\\s*(.+)$`, 'm'))?.[1] || '').join('|');
  } catch {}
  return sha(`${git(['rev-parse', 'HEAD'])}${git(['status', '--porcelain=v1', '--untracked-files=all'])}${cur}`);
}

// Mode: router-stamped routingContext only.
export async function trustedTaskMode(root) {
  const rc = (await readJson(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), {})).routingContext || {};
  if (rc.planOnly === true) return 'REPORT_ONLY';
  if (rc.mutationOrder === false) return 'READ_ONLY';
  return rc.mutationOrder === true ? 'IMPLEMENTATION' : null;
}

export async function recordBlock({ projectRoot, sessionId, hookEvent = 'Stop', reasonCode, fingerprint, taskExecutionMode = null, stopHookActive = false, now = Date.now(), cfg, lockBudgetMs = 600 }) {
  if (!projectRoot || !sessionId || !reasonCode) return null;
  const config = cfg || await loadLoopConfig(projectRoot);
  const stateFile = cache(projectRoot, 'loop-state.json');
  const run = async () => {
    const state = await readJson(stateFile, {});
    const sessions = state.sessions && typeof state.sessions === 'object' ? state.sessions : {};
    for (const [sid, causes] of Object.entries(sessions)) {
      for (const [k, v] of Object.entries(causes || {})) if (!v || now - (v.lastBlockedAt || 0) > config.windowMinutes * 60_000) delete causes[k];
      if (!causes || !Object.keys(causes).length) delete sessions[sid];
    }
    const sid = String(sessionId).slice(0, 80);
    const causes = sessions[sid] || (sessions[sid] = {});
    const key = `${hookEvent}|${reasonCode}`;
    const prev = causes[key];
    const repeated = Boolean(prev);
    const progressChanged = repeated && prev.progressFingerprint !== fingerprint;
    const stale = repeated && !progressChanged;
    const rec = {
      sessionId: sid, hookEvent, reasonCode, progressFingerprint: fingerprint,
      attemptCount: stale ? prev.attemptCount + 1 : 1,
      firstBlockedAt: stale ? prev.firstBlockedAt : now, lastBlockedAt: now,
      progressChanged, taskExecutionMode: taskExecutionMode || 'UNKNOWN',
    };
    const quick = stale && (stopHookActive === true || taskExecutionMode === 'READ_ONLY' || taskExecutionMode === 'REPORT_ONLY');
    const limitReached = rec.attemptCount > config.maxNoProgressBlocks || quick;
    if (limitReached) delete causes[key]; else causes[key] = rec;
    const ids = Object.keys(sessions);
    const last = (s) => Math.max(0, ...Object.values(sessions[s]).map((v) => v.lastBlockedAt || 0));
    for (const id of ids.sort((a, b) => last(b) - last(a)).slice(MAX_SESSIONS)) delete sessions[id];
    const ck = Object.keys(causes).sort((a, b) => causes[b].lastBlockedAt - causes[a].lastBlockedAt);
    for (const k of ck.slice(MAX_CAUSES)) delete causes[k];
    await writeJson(stateFile, { sessions });
    const mf = cache(projectRoot, 'loop-metrics.json');
    const m = await readJson(mf, {});
    const inc = (k) => { m[k] = (m[k] || 0) + 1; };
    inc('stop_block_count');
    if (repeated) inc('repeated_block_count');
    if (stale) inc('retry_without_progress');
    if (limitReached) {
      inc('loop_break_count');
      m.time_to_safe_stop_ms_last = now - rec.firstBlockedAt;
    }
    await writeJson(mf, m);
    return { attemptCount: rec.attemptCount, limitReached, firstBlockedAt: rec.firstBlockedAt };
  };
  try {
    const out = await withAsyncLock(stateFile, { deadlineMs: lockBudgetMs }, run);
    if (out.ok) return out.value;
  } catch {}
  try { return await run(); } catch { return null; }
}

export async function applyLoopBreak({ merged, projectRoot, runRoot, payload, sessionKey, now, lockBudgetMs }) {
  if (merged.decision !== 'block' || merged.policyOwner === 'fail-closed') return merged;
  const cfg = await loadLoopConfig(projectRoot);
  if (!cfg.enabled) return merged;
  const mode = await trustedTaskMode(projectRoot);
  const res = await recordBlock({
    projectRoot, sessionId: sessionKey, reasonCode: reasonCodeFor(merged.policyOwner, merged.reason),
    fingerprint: await progressFingerprint(projectRoot, runRoot), taskExecutionMode: mode,
    stopHookActive: payload?.stop_hook_active === true, now, cfg, lockBudgetMs,
  });
  if (!res?.limitReached) return merged;
  const minutes = Math.max(0, Math.round((now - res.firstBlockedAt) / 60_000));
  const note = [
    `[ukit-loop-breaker] BLOCKED/ESCALATED: ${merged.policyOwner} refused this stop ${res.attemptCount - 1} consecutive times with no change in the work state (~${minutes} min, mode ${mode || 'UNKNOWN'}).`,
    `Unresolved blocker: ${String(merged.reason || '').split('\n', 1)[0].slice(0, 200)}`,
    'Stop released. This is NOT approval: nothing was verified and no safety/permission denial is lifted.',
    'Report it verbatim; do not retry, wake up, or resume any handoff.',
  ].join('\n');
  return { ...merged, decision: null, reason: undefined, loopBreak: true, policyOwner: 'loop-breaker', systemMessage: merged.systemMessage ? `${note}\n${merged.systemMessage}` : note };
}

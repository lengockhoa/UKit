// block-breaker.mjs — respawn/retry circuit breaker for repeated hook BLOCKS.
//
// Field evidence (4vn, 2026-10-05): one handoff-planner subagent was respawned ~140 times
// after the SAME PreToolUse refusal (~22M tokens re-read) because every refusal only said
// "BLOCKED"; the model kept trying a new agent instead of reporting the wall to the user.
// The chain runner calls `adviseOnBlock()` whenever it is about to emit a block. The Nth
// identical block (same tool + same normalized reason, within a window) gets a directive
// appended telling the model to STOP, not retry, and report the reason verbatim.
//
// Contract: advisory only (never changes allow/deny), fail-open (any error → '' or a short
// visible note), off-switch `.ukit/storage/config.json` → blockBreaker.enabled=false or
// env UKIT_BLOCK_BREAKER=0. State: `.ukit/storage/cache/block-breaker.json` (bounded).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const BLOCK_BREAKER_DEFAULTS = Object.freeze({ enabled: true, threshold: 3, windowMinutes: 30 });
const MAX_SESSIONS = 20;
const MAX_SIGS_PER_SESSION = 50;

function readConfig(projectRoot) {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8'));
    const b = cfg && typeof cfg.blockBreaker === 'object' && cfg.blockBreaker ? cfg.blockBreaker : {};
    const threshold = Number.isInteger(b.threshold) && b.threshold >= 2 ? b.threshold : BLOCK_BREAKER_DEFAULTS.threshold;
    const windowMinutes = Number.isFinite(b.windowMinutes) && b.windowMinutes > 0 ? b.windowMinutes : BLOCK_BREAKER_DEFAULTS.windowMinutes;
    return { enabled: b.enabled !== false, threshold, windowMinutes };
  } catch {
    return { ...BLOCK_BREAKER_DEFAULTS };
  }
}

// Same rule/refusal with a different path/id/number must hash identically.
export function normalizeBlockReason(reason) {
  return String(reason || '')
    .replace(/\s+/g, ' ')
    .replace(/'[^']*'|"[^"]*"/g, '<Q>')
    .replace(/(?:[A-Za-z]:)?[\\/][\w.\-@\\/]+/g, '<P>')
    .replace(/agent-[0-9a-f]+/gi, 'agent-<A>')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<ID>')
    .replace(/\d+/g, 'N')
    .trim()
    .slice(0, 200);
}

function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return s && typeof s === 'object' && s.sessions && typeof s.sessions === 'object' ? s : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
}

/**
 * Record one block and return the advisory text to append (or '' when under threshold / off).
 * @param {{projectRoot:string, payload?:object, reason:string, now?:number}} args
 */
export function adviseOnBlock({ projectRoot, payload = {}, reason, now = Date.now() }) {
  try {
    if (process.env.UKIT_BLOCK_BREAKER === '0' || !projectRoot || !String(reason || '').trim()) return '';
    // No session id = cannot scope a retry loop to one session (real Claude payloads always carry it).
    if (!payload || !payload.session_id) return '';
    // Only inside an installed UKit workspace: never create `.ukit/` in an arbitrary directory.
    if (!fs.existsSync(path.join(projectRoot, '.ukit/storage'))) return '';
    const cfg = readConfig(projectRoot);
    if (!cfg.enabled) return '';
    const sid = String(payload.session_id).slice(0, 80);
    const tool = String(payload.tool_name || payload.hook_event_name || 'unknown');
    const normalized = normalizeBlockReason(reason);
    if (!normalized) return '';
    const sig = crypto.createHash('sha1').update(`${tool}|${normalized}`).digest('hex').slice(0, 16);
    const windowMs = cfg.windowMinutes * 60_000;
    const file = path.join(projectRoot, '.ukit/storage/cache/block-breaker.json');
    const state = readState(file);

    for (const [id, sigs] of Object.entries(state.sessions)) {
      for (const [k, v] of Object.entries(sigs || {})) if (!v || now - (v.last || 0) > windowMs) delete sigs[k];
      if (!sigs || Object.keys(sigs).length === 0) delete state.sessions[id];
    }
    const sessions = state.sessions[sid] || (state.sessions[sid] = {});
    const entry = sessions[sig] || (sessions[sig] = { count: 0, first: now, last: now, agents: [], tool });
    entry.count += 1;
    entry.last = now;
    const agent = payload.agent_id || payload.agent_type;
    if (agent && !entry.agents.includes(String(agent)) && entry.agents.length < 50) entry.agents.push(String(agent));

    const sessionIds = Object.keys(state.sessions);
    if (sessionIds.length > MAX_SESSIONS) {
      sessionIds.sort((a, b) => Math.max(0, ...Object.values(state.sessions[b]).map((v) => v.last)) - Math.max(0, ...Object.values(state.sessions[a]).map((v) => v.last)));
      for (const id of sessionIds.slice(MAX_SESSIONS)) delete state.sessions[id];
    }
    const keys = Object.keys(sessions);
    if (keys.length > MAX_SIGS_PER_SESSION) {
      for (const k of keys.sort((a, b) => sessions[a].last - sessions[b].last).slice(0, keys.length - MAX_SIGS_PER_SESSION)) delete sessions[k];
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(state)}\n`);
    fs.renameSync(tmp, file);

    if (entry.count < cfg.threshold) return '';
    const minutes = Math.max(1, Math.round((now - entry.first) / 60_000));
    const agents = entry.agents.length > 1 ? ` across ${entry.agents.length} distinct agents` : '';
    return [
      '',
      `UKIT CIRCUIT BREAKER: this same ${tool} block has fired ${entry.count} times in ~${minutes} min${agents}.`,
      'Retrying it, or respawning/re-delegating to another agent, will hit the identical refusal and only burn tokens.',
      'STOP now: do not retry this action and do not spawn another agent for it. Report the block reason above to the user VERBATIM and wait for their decision.',
      '(Off-switch: .ukit/storage/config.json -> blockBreaker.enabled=false, or env UKIT_BLOCK_BREAKER=0.)',
      '',
    ].join('\n');
  } catch (error) {
    // Fail open, but visibly: a silently dead breaker is how a loop goes unnoticed.
    return `\n[ukit block-breaker unavailable: ${String(error?.message || error).slice(0, 120)} — block verdict unchanged]\n`;
  }
}

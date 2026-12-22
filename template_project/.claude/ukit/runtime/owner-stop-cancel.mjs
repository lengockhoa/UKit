// While an owner STOP stands, nothing new may start - but the session may still END what it started itself.
// The only calls let through are the host's own stop call for ONE job this session launched, and (Claude) loading the
// schema of that stop tool. Ownership is read from the host-written transcript, never from the call's own claim.
import fs from 'node:fs';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const STOP_TOOLS = new Set(['TaskStop', 'KillShell']);

// Background shells/agents the host recorded as launched in this session: host task id -> launching tool_use id
// (Claude `toolUseResult`, omp `details.async`).
export function launchedJobs(transcriptPath) {
  const jobs = new Map();
  let raw;
  try { raw = fs.readFileSync(transcriptPath, 'utf8'); } catch { return jobs; }
  for (const line of raw.split('\n')) {
    if (!/"backgroundTaskId"|"isAsync"|"jobId"/.test(line)) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const claude = o?.type === 'user' && o.toolUseResult && typeof o.toolUseResult === 'object' ? o.toolUseResult : null;
    if (claude) {
      const id = claude.backgroundTaskId || (claude.isAsync === true ? claude.agentId : null);
      const use = Array.isArray(o.message?.content) ? o.message.content.find((c) => c?.type === 'tool_result')?.tool_use_id : null;
      if (typeof id === 'string' && ID.test(id)) jobs.set(id, use || null);
    }
    const omp = o?.type === 'message' && o.message?.role === 'toolResult' ? o.message : null;
    if (typeof omp?.details?.async?.jobId === 'string') jobs.set(omp.details.async.jobId, omp.toolCallId || null);
  }
  return jobs;
}

export function cancelTargetOf(toolName, input = {}) {
  if (STOP_TOOLS.has(toolName)) return String(input?.task_id ?? input?.shell_id ?? '');
  // omp 18: `write` to proc://<id>/kill with no content is the host's cancel call.
  if (String(toolName).toLowerCase() === 'write' && !input?.content) return /^proc:\/\/([A-Za-z0-9_-]{1,64})\/kill$/.exec(String(input?.path ?? input?.file_path ?? ''))?.[1] ?? '';
  return '';
}

export function stopsOwnJob({ toolName, toolInput, transcriptPath, delegated = false } = {}) {
  if (delegated) return false; // a stopped session's subagents end; they do not manage jobs
  if (toolName === 'ToolSearch') return /^select:(?:TaskStop|KillShell)(?:,(?:TaskStop|KillShell))*$/.test(String(toolInput?.query ?? '').trim());
  const id = cancelTargetOf(toolName, toolInput);
  return ID.test(id) && typeof transcriptPath === 'string' && transcriptPath !== '' && launchedJobs(transcriptPath).has(id);
}

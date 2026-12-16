// stop-handback.mjs — v5 addition to the restored v3.9 Stop gate (stop-coordinator.mjs).
// Detects a final assistant message that hands doable steps back to the owner ("bạn chạy ...",
// "please run ...", "paste the output") instead of doing them. Pure + fail-open: any read or
// parse problem returns null (release). The coordinator applies the loop cap (never on a
// reentrant Stop, i.e. at most one handback block per turn) and the read-only/owner-STOP releases.
import fs from 'node:fs/promises';

const HANDBACK = [
  /(?<![\p{L}\p{N}_])bạn\s+(?:hãy\s+|vui\s+lòng\s+|cần\s+|có\s+thể\s+|nên\s+)?(?:chạy|dán|gửi|thực\s+hiện|paste|run)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])chạy\s+giúp(?![\p{L}\p{N}_])/iu,
  /\b(?:gửi|dán|paste)\s+(?:lại\s+)?(?:cho\s+)?(?:tôi|mình)?\s*(?:kết\s+quả|output|log)(?![\p{L}\p{N}_])/iu,
  /\bgửi\s+(?:tôi|mình)\s+(?:kết\s+quả|output|log)(?![\p{L}\p{N}_])/iu,
  /\bplease\s+(?:run|execute|paste|send|share)\b/i,
  /\b(?:paste|send|share)\s+(?:me\s+)?(?:back\s+)?the\s+(?:output|result|results|log|logs)\b/i,
  /\byou\s+(?:can|could|need\s+to|should|'ll\s+need\s+to|will\s+need\s+to|have\s+to)\s+(?:now\s+)?run\b/i,
  /\blet\s+me\s+know\s+(?:the\s+|what\s+the\s+)?(?:output|result|results)\b/i,
  // V5-09 (012): a needless permission question about work the agent can simply do (owner-only asks release first, above).
  /\b(?:do\s+you\s+want\s+me\s+to|would\s+you\s+like\s+me\s+to|want\s+me\s+to|shall\s+I|should\s+I\s+(?:also\s+)?(?:go\s+ahead|proceed|continue|add|run|fix|update|implement))\b/i,
  /(?<![\p{L}\p{N}_])(?:(?:bạn|anh|chị)\s+có\s+muốn\s+(?:tôi|mình)|có\s+(?:cần|nên)\s+(?:tôi|mình)|(?:tôi|mình)\s+có\s+nên)(?![\p{L}\p{N}_])/iu,
];

// Genuine owner-only needs: credentials, approval of an irreversible/production write, a product decision,
// or a real external blocker (denied with no alternative).
const OWNER_ONLY = [
  /\b(?:credentials?|password|passphrase|secret|api[\s_-]?key|access\s+token|private\s+key|mật\s+khẩu|khóa\s+bí\s+mật|thông\s+tin\s+đăng\s+nhập)\b/iu,
  /\b(?:approv\w*|authori[sz]\w*|xác\s+nhận|phê\s+duyệt|cho\s+phép)\b[^.\n]{0,80}\b(?:production|prod\b|irreversible|destructive|delete|drop|deploy|publish|force[\s-]?push|không\s+thể\s+hoàn\s+tác)/iu,
  /\b(?:production|prod\b|irreversible|destructive|force[\s-]?push)\b[^.\n]{0,80}\b(?:approv\w*|authori[sz]\w*|xác\s+nhận|phê\s+duyệt)/iu,
  /\b(?:product\s+decision|your\s+call|which\s+(?:option|approach)\s+do\s+you\s+prefer|quyết\s+định\s+(?:của\s+bạn|sản\s+phẩm)|bạn\s+chọn\s+(?:phương\s+án|hướng))\b/iu,
  /\b(?:permission\s+denied|denied\s+by\s+(?:the\s+)?(?:hook|permission)|bị\s+(?:hook\s+)?từ\s+chối\s+quyền|hook\s+(?:blocked|denied))\b/iu,
];

export function textOfAssistantEntry(entry) {
  if (!entry || typeof entry !== 'object') return '';
  const msg = entry.message && typeof entry.message === 'object' ? entry.message : entry;
  if (entry.type && entry.type !== 'assistant' && msg.role !== 'assistant') return '';
  if (typeof msg.content === 'string') return msg.content;
  if (!Array.isArray(msg.content)) return '';
  return msg.content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
}

export async function lastAssistantText(payload = {}, { scan = null } = {}) {
  try {
    if (typeof payload.last_assistant_message === 'string' && payload.last_assistant_message.trim()) return payload.last_assistant_message;
    const file = payload.transcript_path;
    if (typeof file !== 'string' || !file) return '';
    await fs.access(file);
    const scanFn = scan || (await import('./transcript-tail.mjs')).scanTranscriptTail;
    const { entries } = await scanFn(file, { maxBytes: 512 * 1024 });
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const t = textOfAssistantEntry(entries[i]).trim();
      if (t) return t;
    }
  } catch { /* fail-open */ }
  return '';
}

/** @returns {string|null} the matched handback excerpt, or null when the message is not a handback / is owner-only. */
export function detectHandback(text) {
  const body = String(text || '').trim();
  if (!body) return null;
  // The closing paragraph is what the owner is left holding; scan the last 1200 chars only.
  const tail = body.slice(-1200);
  if (OWNER_ONLY.some((re) => re.test(tail))) return null;
  for (const re of HANDBACK) {
    const m = re.exec(tail);
    if (m) return tail.slice(Math.max(0, m.index - 20), m.index + 80).replace(/\s+/g, ' ').trim();
  }
  return null;
}

export const HANDBACK_REASON = 'UKit stop gate: your final message hands steps back to the owner that you can run yourself. Run the command / check now with your tools, read the real output, fix what it shows, and only then report the result. Hand back only a genuine owner-only need (credentials, approval of an irreversible/production write, a product decision) and say which one it is.';

/** True only for a routed mutating/implementation/operational contract (the completion evaluator saw evidence to check). */
export function hasMutatingContract(state) {
  const kind = String(state?.routeSummary?.executionContract?.taskKind || '').toUpperCase();
  if (!kind || kind === 'READ_ONLY') return false;
  const rc = state?.routingContext || {};
  if (rc.mutationOrder === false || rc.planOnly === true || rc.executionMode === 'informational') return false;
  if (state?.routeSummary?.executionContract?.statusReport === true) return false;
  return true;
}

export async function evaluateHandback({ payload = {}, merged = {}, reentrant = false, scan = null, routeState = null } = {}) {
  try {
    if (reentrant || payload?.stop_hook_active === true) return null; // one handback block per turn (loop cap)
    if (payload?.agent_id || payload?.agent_type) return null; // subagent stops are never gated here
    if (merged.decision === 'block' || merged.loopBreak === true || merged.pretoolBlocked === true
      || merged.blockedOutcome === true || merged.quotaPause === true || merged.waitingOn) return null;
    if (typeof merged.gateRelease === 'string' && /no-mutation|planning-only|no-routable-contract/.test(merged.gateRelease)) return null; // read-only/question
    if (!hasMutatingContract(routeState)) return null; // no route / question / read-only / explain: nothing the owner was owed
    const hit = detectHandback(await lastAssistantText(payload, { scan }));
    return hit ? { reason: HANDBACK_REASON, excerpt: hit } : null;
  } catch { return null; }
}

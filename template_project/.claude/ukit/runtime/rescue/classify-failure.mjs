// classify-failure.mjs - pure StopFailure / compaction-failure classifier (WP-R1).
// No I/O. Input text is redacted + truncated before it can reach a fingerprint or log;
// a fingerprint never contains prompt text.
import crypto from 'node:crypto';
import { TOKEN_PATTERNS } from '../sensitive-value-scanner.mjs';
import { ASSIGN_RE, URL_CRED_RE, redactBearer } from '../mission/redact.mjs';

// The 15 advisor failure classes (docs/plans/2026-11-21-context-rescue-advisor.md Phase 1).
export const CLASS_TABLE = Object.freeze({
  1: { name: 'prompt-over-window', retryable: false, action: 'rollover' },
  2: { name: 'native-compaction-late', retryable: false, action: 'rollover' },
  3: { name: 'compaction-overflow', retryable: false, action: 'rollover' },
  4: { name: 'request-byte-limit', retryable: false, action: 'reconstruct' },
  5: { name: 'oversized-tool-output', retryable: false, action: 'reconstruct' },
  6: { name: 'subagent-output-refill', retryable: false, action: 'reconstruct' },
  7: { name: 'gateway-wrong-context-limit', retryable: false, action: 'rollover' },
  8: { name: 'malformed-error-bytes', retryable: false, action: 'reconstruct' },
  9: { name: 'thinking-corruption', retryable: false, action: 'rollover' },
  10: { name: 'tool-pairing-corruption', retryable: false, action: 'rollover' },
  11: { name: 'empty-compaction-summary', retryable: false, action: 'reconstruct' },
  12: { name: 'compaction-refill', retryable: false, action: 'rollover' },
  13: { name: 'transient-network-provider', retryable: true, action: 'wait' },
  14: { name: 'session-unresumable', retryable: false, action: 'rollover' },
  15: { name: 'hook-blocks-compaction', retryable: false, action: 'reconstruct' },
});

// Non-advisor terminal classes (cls 0): never retryable.
const BLOCK_NAMES = {
  authentication_failed: 'auth-blocked',
  billing_error: 'billing-blocked',
  model_not_found: 'model-not-found-blocked',
  account: 'account-blocked',
};

const MAX_TEXT = 600;

export function nonPrintableRatio(value) {
  const s = typeof value === 'string' ? value : '';
  if (!s) return 0;
  let bad = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13) || (c >= 0x7f && c < 0xa0)) bad += 1;
  }
  return bad / s.length;
}

export function redact(value) {
  let s = String(value ?? '').slice(0, 4000);
  for (const { re } of TOKEN_PATTERNS) { re.lastIndex = 0; s = s.replace(re, '[REDACTED]'); }
  // Credential shapes with no vendor prefix: Bearer/Basic, URL userinfo, key=value assignments.
  s = redactBearer(s, '[REDACTED]')
    .replace(URL_CRED_RE, '$1[REDACTED]')
    .replace(ASSIGN_RE, '$1[REDACTED]');
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f�]+/g, '?');
  return s.slice(0, MAX_TEXT);
}

function textOf(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  try { return JSON.stringify(v); } catch { return ''; }
}

function bucket(ratio) {
  if (ratio <= 0) return 'b0';
  if (ratio < 0.05) return 'b1';
  if (ratio < 0.2) return 'b2';
  return 'b3';
}

function upstreamTag(text) {
  const m = /\[upstream model:\s*([A-Za-z0-9._\-/:]{1,64})/i.exec(text);
  return m ? m[1].toLowerCase() : '';
}

function messageClass(t) {
  if (/prompt is too long|context.{0,20}(length|window)|too many tokens|exceeds the (model|context)/.test(t)) return 'ctx-overflow';
  if (/request too large|request_too_large|payload too large|\b413\b|request body/.test(t)) return 'bytes';
  if (/thinking/.test(t)) return 'thinking';
  if (/tool_use|tool_result/.test(t)) return 'tool-pairing';
  if (/empty (compaction )?summary|unusable summary/.test(t)) return 'empty-summary';
  if (/rate.?limit|\b429\b|overloaded|\b5\d\d\b|timeout|timed out|econn|enotfound|network|socket|unavailable/.test(t)) return 'transient';
  if (/no conversation found|cannot resume|unable to resume/.test(t)) return 'unresumable';
  return 'other';
}

export function classifyFailure({ error, error_details, message, usage } = {}) {
  const errKind = String(error || '').toLowerCase();
  const raw = [textOf(error_details), textOf(message)].filter(Boolean).join(' ');
  const byteRatio = nonPrintableRatio(raw);
  const t = redact(raw).toLowerCase();
  const tag = upstreamTag(raw);
  const flags = [];
  if (tag) flags.push('gateway-rewrite');
  if (byteRatio >= 0.05) flags.push('malformed-bytes');
  const mc = messageClass(t);
  const compaction = /compaction|compacting|compact failed/.test(t);

  const out = (cls, extra = {}) => {
    const row = CLASS_TABLE[cls];
    return { cls, name: row.name, retryable: row.retryable, action: row.action, confidence: 0.8, flags, byteRatio, ...extra };
  };
  const block = (name) => ({ cls: 0, name, retryable: false, action: 'block', confidence: 0.95, flags, byteRatio });

  if (BLOCK_NAMES[errKind]) return block(BLOCK_NAMES[errKind]);
  if (/model[_ ]not[_ ]found|invalid api key|authentication|unauthori[sz]ed|billing|credit balance|account (disabled|suspended)|organization.{0,20}disabled/.test(t)) {
    return block(/billing|credit/.test(t) ? 'billing-blocked' : /model/.test(t) ? 'model-not-found-blocked' : /account|organization/.test(t) ? 'account-blocked' : 'auth-blocked');
  }

  if (mc === 'thinking' && /invalid|signature|redacted|cannot be modified|block/.test(t)) return out(9, { confidence: 0.9 });
  if (mc === 'tool-pairing' && /without|must have|unexpected|no corresponding|immediately|ids?/.test(t)) return out(10, { confidence: 0.9 });
  if (mc === 'empty-summary') return out(11, { confidence: 0.9 });
  if (mc === 'bytes') return out(4, { confidence: 0.9 });
  if (/tool (output|result) (too large|exceed)/.test(t)) return out(5);
  if (mc === 'unresumable') return out(14, { confidence: 0.85 });
  if (/hook.{0,40}(block|prevent|denied)/.test(t) && /compact/.test(t)) return out(15);
  if (usage && Number(usage.compactionRefills) >= 3) return out(12);

  if (mc === 'ctx-overflow') {
    const tokens = Number(usage?.tokens), win = Number(usage?.window);
    if (compaction) return out(3, { confidence: tag ? 0.95 : 0.9 });
    // Gateway rewrote the 400 while measured usage is below the assumed window: wrong limit.
    if (tag && Number.isFinite(tokens) && Number.isFinite(win) && win > 0 && tokens < win * 0.95) return out(7, { confidence: 0.75 });
    if (usage && usage.autoCompactFired === false) return out(2, { confidence: 0.7 });
    return out(1, { confidence: 0.85 });
  }

  if (byteRatio >= 0.05) return out(8, { confidence: 0.6 });
  if (errKind === 'rate_limit' || errKind === 'server_error' || mc === 'transient') return out(13, { confidence: 0.9 });
  if (errKind === 'max_output_tokens') return { cls: 0, name: 'max-output-tokens', retryable: false, action: 'none', confidence: 0.7, flags, byteRatio };
  return { cls: 0, name: 'unknown', retryable: false, action: 'none', confidence: 0.2, flags, byteRatio };
}

// sha1(error | message class | upstream tag | byte-ratio bucket). Never includes message text.
export function fingerprint({ error, error_details, message } = {}) {
  const raw = [textOf(error_details), textOf(message)].filter(Boolean).join(' ');
  const parts = [String(error || '').toLowerCase().slice(0, 40), messageClass(redact(raw).toLowerCase()), upstreamTag(raw), bucket(nonPrintableRatio(raw))];
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex');
}

// MB-1 (C100) — telemetry correctness helpers shared by the sub-agent cost reader.
// Pure, local, no LLM calls. Rules: a missing/invalid usage field is NEVER a measured zero;
// an explicit 0 stays 0; provider/gateway/task/prefix identity is read only from explicit
// allowlisted keys (the model name is never a signal) and unknown stays null.

export const CACHE_STATUS = Object.freeze({
  PRESENT_ZERO: 'present_zero',
  PRESENT_POSITIVE: 'present_positive',
  ABSENT: 'absent',
  INVALID: 'invalid',
});

const READ_KEYS = ['cache_read_input_tokens', 'cache_read_tokens'];
const WRITE_KEYS = ['cache_creation_input_tokens', 'cache_creation_tokens'];
const PROVIDER_KEYS = ['providerId', 'provider_id', 'provider', 'apiProvider'];
const GATEWAY_KEYS = ['gatewayId', 'gateway_id', 'gatewayName', 'gateway'];
const MAX_ID_LENGTH = 128;
const SAFE_ID = /^[A-Za-z0-9._:/@-]{1,128}$/;
const SECRET_LIKE = /sk-[A-Za-z0-9]{8,}|bearer|secret|passw|token=|key=|api[_-]?key/i;

function numericOrNull(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

/** Classify one cache metric. `value` is only the measured number; 0 for absent/invalid is a
 * summing convenience — consumers must read `status`, never infer a miss from value 0. */
export function classifyCacheMetric(usage, keys) {
  if (!usage || typeof usage !== 'object') return { status: CACHE_STATUS.ABSENT, value: 0 };
  for (const key of keys) {
    const raw = usage[key];
    if (raw === undefined || raw === null) continue;
    const value = numericOrNull(raw);
    if (value === null || value < 0) return { status: CACHE_STATUS.INVALID, value: 0 };
    return { status: value === 0 ? CACHE_STATUS.PRESENT_ZERO : CACHE_STATUS.PRESENT_POSITIVE, value };
  }
  return { status: CACHE_STATUS.ABSENT, value: 0 };
}

export const classifyCacheRead = (usage) => classifyCacheMetric(usage, READ_KEYS);
export const classifyCacheWrite = (usage) => classifyCacheMetric(usage, WRITE_KEYS);

/** Combined status for a call: a known read status wins; otherwise the worse of the pair. */
export function cacheMetadataStatus(read, write) {
  if (read.status === CACHE_STATUS.INVALID || write.status === CACHE_STATUS.INVALID) return CACHE_STATUS.INVALID;
  if (read.status === CACHE_STATUS.ABSENT) return CACHE_STATUS.ABSENT;
  return read.status;
}

function safeId(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (value.length === 0 || value.length > MAX_ID_LENGTH) return null;
  if (!SAFE_ID.test(value) || SECRET_LIKE.test(value)) return null;
  return value;
}

function firstId(sources, keys) {
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      const id = safeId(source[key]);
      if (id) return id;
    }
  }
  return null;
}

/** Identity metadata from explicit keys only; null means UNKNOWN (never a guessed value). */
export function extractIdentity(record, meta = null) {
  const sources = [record, record?.message, meta];
  return {
    providerId: firstId(sources, PROVIDER_KEYS),
    gatewayId: firstId(sources, GATEWAY_KEYS),
    taskId: firstId(sources, ['taskId', 'task_id']),
    spawnPrefixHash: firstId(sources, ['spawnPrefixHash', 'spawn_prefix_hash']),
  };
}

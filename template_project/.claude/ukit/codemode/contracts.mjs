// Code Mode contracts: versioned shapes, budgets, ids, failure categories and recovery policy.
// Plain ESM, Node >= 20, no dependencies. Never holds program source beyond a request in memory.
import crypto from 'node:crypto';
import path from 'node:path';

export const CONTRACT = Object.freeze({
  request: 'ukit.codemode.request/1',
  result: 'ukit.codemode.result/1',
  error: 'ukit.codemode.error/1',
  budget: 'ukit.codemode.budget/1',
  toolCall: 'ukit.codemode.tool-call/1',
  cleanup: 'ukit.codemode.cleanup/1',
  recovery: 'ukit.codemode.recovery/1',
  capability: 'ukit.codemode.capability/1',
  policy: 'ukit.codemode.policy/1',
  verification: 'ukit.codemode.verification/1',
});

const MIB = 1024 * 1024;
export const DEFAULT_BUDGETS = Object.freeze({
  heapBytes: 64 * MIB,
  stackBytes: 1 * MIB,
  deadlineMs: 60_000,
  maxToolCalls: 200,
  maxBatch: 16,
  maxResultBytes: 32_768,
  maxProgramBytes: 65_536,
  maxToolResultBytes: 1 * MIB,
  maxIntermediateBytes: 8 * MIB,
  maxConcurrent: 4,
});

// Absolute ceilings: a caller can lower a budget, never raise it past these.
export const BUDGET_CEILINGS = Object.freeze({
  heapBytes: 256 * MIB,
  stackBytes: 8 * MIB,
  deadlineMs: 600_000,
  maxToolCalls: 1000,
  maxBatch: 64,
  maxResultBytes: 1 * MIB,
  maxProgramBytes: 1 * MIB,
  maxToolResultBytes: 8 * MIB,
  maxIntermediateBytes: 64 * MIB,
  maxConcurrent: 16,
});

// Optional budget: interpreter CPU ms (wall minus time waiting on tools). Absent = no CPU budget (the wall deadline still applies).
export const OPTIONAL_BUDGET_CEILINGS = Object.freeze({ cpuMs: 600_000 });

export const FAILURE_CATEGORIES = Object.freeze([
  'syntax', 'unsupported-feature', 'invalid-args', 'unknown-tool', 'model-output', 'runtime-init', 'runtime-crash',
  'timeout', 'memory', 'cpu', 'output-too-large', 'tool-call-limit', 'mcp-unavailable', 'gateway', 'permission-denied',
  'cancelled', 'owner-stop', 'product-failure', 'test-failure', 'uncertain-effect', 'program-too-large', 'bad-request',
  'internal', 'unavailable',
]);

const policy = (origin, action, technical, repairable) => Object.freeze({ origin, action, technical, repairable });
export const RECOVERY_POLICY = Object.freeze({
  syntax: policy('model', 'repair-once', false, true),
  'unsupported-feature': policy('model', 'fallback', false, false),
  'invalid-args': policy('model', 'repair-once', false, true),
  'unknown-tool': policy('model', 'repair-once', false, true),
  'model-output': policy('model', 'repair-once', false, true),
  'runtime-init': policy('runtime', 'fallback', true, false),
  'runtime-crash': policy('runtime', 'fallback', true, false),
  timeout: policy('resource', 'reduce-then-fallback', false, false),
  memory: policy('resource', 'reduce-then-fallback', false, false),
  cpu: policy('resource', 'reduce-then-fallback', false, false),
  'output-too-large': policy('resource', 'reduce-then-fallback', false, false),
  'tool-call-limit': policy('resource', 'reduce-then-fallback', false, false),
  'mcp-unavailable': policy('runtime', 'fallback', true, false),
  gateway: policy('runtime', 'fallback', true, false),
  'permission-denied': policy('authorization', 'respect-denial', false, false),
  cancelled: policy('owner', 'stop', false, false),
  'owner-stop': policy('owner', 'stop', false, false),
  'product-failure': policy('product', 'investigate', false, false),
  'test-failure': policy('product', 'investigate', false, false),
  'uncertain-effect': policy('effect', 'reconcile-then-fallback', false, false),
  'program-too-large': policy('model', 'fallback', false, false),
  'bad-request': policy('runtime', 'fallback', false, false),
  internal: policy('runtime', 'fallback', true, false),
  unavailable: policy('runtime', 'fallback', false, false),
});

export const OP_STATES = Object.freeze({
  NOT_STARTED: 'NOT_STARTED', AUTHORIZED: 'AUTHORIZED', DISPATCHED: 'DISPATCHED', SUCCEEDED: 'SUCCEEDED',
  FAILED_BEFORE_EFFECT: 'FAILED_BEFORE_EFFECT', FAILED_AFTER_EFFECT: 'FAILED_AFTER_EFFECT', UNKNOWN: 'UNKNOWN',
  CANCELLED: 'CANCELLED', DENIED: 'DENIED', VERIFIED: 'VERIFIED',
});

export const OP_CLASSES = Object.freeze({
  pure: 'pure', 'read-only': 'read-only', 'idempotent-write': 'idempotent-write',
  'non-idempotent-write': 'non-idempotent-write', external: 'external', irreversible: 'irreversible',
});

export class CodeModeError extends Error {
  constructor(category, message, extra = {}) {
    super(message);
    this.name = 'CodeModeError';
    this.category = FAILURE_CATEGORIES.includes(category) ? category : 'internal';
    Object.assign(this, extra);
  }
}

export const recoveryFor = (category) => RECOVERY_POLICY[category] ?? RECOVERY_POLICY.internal;

// --- versions -----------------------------------------------------------------------------------------------------
const VERSION_RE = /^(ukit\.codemode\.[a-z-]+)\/(\d{1,4})(?:\.(\d{1,4}))?$/;

/** Parse 'ukit.codemode.<name>/<major>[.<minor>]' -> {name, major, minor} or null. */
export function parseContractId(id) {
  if (typeof id !== 'string' || id.length > 64) return null;
  const m = VERSION_RE.exec(id);
  return m ? { name: m[1], major: Number(m[2]), minor: Number(m[3] ?? 0) } : null;
}

/** The major must match; a higher minor is accepted. Never throws. */
export function checkContract(obj, kind) {
  try {
    const expected = parseContractId(CONTRACT[kind]);
    if (!expected) return { ok: false, reason: 'malformed' };
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, reason: 'malformed' };
    const raw = obj.contract;
    if (raw === undefined || raw === null || raw === '') return { ok: false, reason: 'missing' };
    const got = parseContractId(raw);
    if (!got || got.name !== expected.name) return { ok: false, reason: 'malformed' };
    if (got.major !== expected.major) return { ok: false, reason: 'incompatible-major' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
}

// --- ids ----------------------------------------------------------------------------------------------------------
export const EXECUTION_ID_RE = /^cx-[0-9a-z]{9}-[0-9a-f]{12}$/;
export const OPERATION_ID_RE = /^cx-[0-9a-z]{9}-[0-9a-f]{12}\.\d{1,6}\.\d{1,4}$/;

/** 'cx-' + base36 millisecond time (sorts by creation) + 48 random bits. */
export function newExecutionId(now = Date.now()) {
  return `cx-${Math.max(0, Math.floor(now)).toString(36).padStart(9, '0').slice(-9)}-${crypto.randomBytes(6).toString('hex')}`;
}

export function newOperationId(executionId, seq, i) {
  if (!EXECUTION_ID_RE.test(String(executionId))) throw new CodeModeError('bad-request', 'invalid execution id');
  if (!Number.isInteger(seq) || seq < 0 || seq > 999_999 || !Number.isInteger(i) || i < 0 || i > 9999) {
    throw new CodeModeError('bad-request', 'invalid operation index');
  }
  return `${executionId}.${seq}.${i}`;
}

/** True only inside a test runner (vitest / NODE_ENV=test) of the REAL process env; test seams that could weaken policy honour only this. */
export const isTestRuntime = () => Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test';
export const sha256Hex = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const programDigest = (program) => sha256Hex(String(program)).slice(0, 16);

// --- budgets + request ----------------------------------------------------------------------------------------------
export function resolveBudgets(overrides = {}) {
  const out = { ...DEFAULT_BUDGETS };
  if (overrides === null || typeof overrides !== 'object') throw new CodeModeError('bad-request', 'budgets must be an object');
  for (const [key, value] of Object.entries(overrides)) {
    const optional = key in OPTIONAL_BUDGET_CEILINGS;
    if (!(key in DEFAULT_BUDGETS) && !optional) continue;
    if (!Number.isSafeInteger(value) || value <= 0) throw new CodeModeError('bad-request', `budget ${key} must be a positive integer`);
    out[key] = Math.min(value, optional ? OPTIONAL_BUDGET_CEILINGS[key] : BUDGET_CEILINGS[key]);
  }
  return Object.freeze(out);
}

const idLike = (v) => v === undefined || v === null || (typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\0\r\n]/.test(v));

const finiteOrNull = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
/** Optional advisory hints for policy.decide: {expectedToolCalls, intermediateBytesEstimate, expectedResultBytes, risk, writes, reads, dependsOnDepth, nativeAlternative}. */
export function normalizeTaskShape(shape) {
  if (shape === null || shape === undefined || typeof shape !== 'object' || Array.isArray(shape)) return null;
  return Object.freeze({
    expectedToolCalls: finiteOrNull(shape.expectedToolCalls),
    intermediateBytesEstimate: finiteOrNull(shape.intermediateBytesEstimate),
    risk: typeof shape.risk === 'string' ? shape.risk.slice(0, 40) : null,
    writes: shape.writes === true,
    reads: shape.reads === true,
    expectedResultBytes: finiteOrNull(shape.expectedResultBytes),
    dependsOnDepth: finiteOrNull(shape.dependsOnDepth),
    nativeAlternative: typeof shape.nativeAlternative === 'string' && /^[\w.:-]{1,60}$/.test(shape.nativeAlternative) ? shape.nativeAlternative : null,
  });
}

/**
 * Build a validated, frozen request. `deadlineAt` is an absolute epoch-ms instant (default now + budgets.deadlineMs);
 * `cancelRef` is an opaque caller string that names what may cancel this run. Throws CodeModeError('bad-request').
 */
export function makeRequest(input = {}, { now = Date.now() } = {}) {
  const { program, projectRoot, sessionId = null, agentId = null, parentTaskId = null, integration = null, modelKey = null, deadlineAt, cancelRef = null, budgets, taskShape = null } = input ?? {};
  if (typeof program !== 'string' || program.trim() === '') throw new CodeModeError('bad-request', 'program must be a non-empty string');
  if (program.length > BUDGET_CEILINGS.maxProgramBytes) throw new CodeModeError('bad-request', 'program exceeds the absolute size ceiling');
  if (typeof projectRoot !== 'string' || !path.isAbsolute(projectRoot) || projectRoot.includes('\0')) throw new CodeModeError('bad-request', 'projectRoot must be an absolute path');
  for (const [name, v] of Object.entries({ sessionId, agentId, parentTaskId, integration, modelKey, cancelRef })) {
    if (!idLike(v)) throw new CodeModeError('bad-request', `${name} is malformed`);
  }
  const resolved = resolveBudgets(budgets ?? {});
  const shape = normalizeTaskShape(taskShape);
  let at = deadlineAt;
  if (at === undefined || at === null) at = now + resolved.deadlineMs;
  if (!Number.isFinite(at)) throw new CodeModeError('bad-request', 'deadlineAt must be an epoch-ms number');
  at = Math.floor(at);
  if (at <= now) throw new CodeModeError('bad-request', 'deadline already passed');
  const executionId = newExecutionId(now);
  return Object.freeze({
    contract: CONTRACT.request,
    executionId,
    program,
    programSha256: programDigest(program),
    programBytes: Buffer.byteLength(program),
    projectRoot,
    sessionId,
    agentId,
    parentTaskId,
    integration,
    modelKey,
    deadlineAt: at,
    cancelRef,
    taskShape: shape,
    budgets: Object.freeze({ ...resolved, deadlineMs: Math.max(1, Math.min(resolved.deadlineMs, at - now)) }),
    createdAt: now,
  });
}

/** Result envelope; every status the caller can see is built through here. */
export function makeResult(fields = {}) {
  const status = ['ok', 'fallback', 'denied', 'stopped', 'error'].includes(fields.status) ? fields.status : 'error';
  return { contract: CONTRACT.result, ...fields, status };
}

// --- contract shapes + producers ------------------------------------------------------------------------------------
// One producer per versioned contract. `validateShape(kind, obj)` checks the version (same major, higher minor accepted) and
// the required fields/types; it never throws. Producers throw CodeModeError('bad-request') on an invalid field.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const num = (v) => Number.isFinite(v);
const bool = (v) => typeof v === 'boolean';
const arr = (v) => Array.isArray(v);
const optional = (t) => (v) => v === undefined || v === null || t(v);
export const CONTRACT_SHAPES = Object.freeze({
  request: { executionId: str, program: str, projectRoot: str, deadlineAt: num, budgets: isObj },
  result: { status: (v) => ['ok', 'fallback', 'denied', 'stopped', 'error'].includes(v) },
  error: { category: (v) => FAILURE_CATEGORIES.includes(v), message: str, origin: str, action: str },
  budget: Object.fromEntries(Object.keys(DEFAULT_BUDGETS).map((k) => [k, num])),
  toolCall: { id: str, tool: str, args: optional(isObj), class: (v) => v in OP_CLASSES },
  cleanup: { slotReleased: bool, childKilled: bool, listenersRemoved: bool, timersCleared: bool },
  recovery: { category: (v) => FAILURE_CATEGORIES.includes(v), action: str, repairable: bool, technical: bool, origin: str },
  capability: { key: str, identity: (v) => ['observed', 'alias-only', 'unknown'].includes(v), uncertain: bool, syntaxRate: optional(num), argsRate: optional(num), resultShapeRate: optional(num) },
  policy: { allow: bool, strategy: (v) => ['programmatic', 'traditional', 'hybrid'].includes(v), reasons: arr },
  verification: { target: str, method: str, verdict: (v) => ['matches', 'differs', 'absent', 'unknown'].includes(v) },
});

export function validateShape(kind, obj) {
  const c = checkContract(obj, kind);
  if (!c.ok) return { ok: false, reason: c.reason, fields: [] };
  const bad = Object.entries(CONTRACT_SHAPES[kind] ?? {}).filter(([k, t]) => !t(obj[k])).map(([k]) => k);
  return bad.length ? { ok: false, reason: 'bad-fields', fields: bad } : { ok: true, fields: [] };
}

function produce(kind, fields) {
  const out = { contract: CONTRACT[kind], ...fields };
  const v = validateShape(kind, out);
  if (!v.ok) throw new CodeModeError('bad-request', `invalid ${kind} contract: ${v.reason}${v.fields.length ? ` (${v.fields.join(', ')})` : ''}`);
  return out;
}

export const makeBudget = (overrides = {}) => produce('budget', { ...resolveBudgets(overrides) });
export const makeError = (category, message = '', extra = {}) => {
  const r = recoveryFor(category);
  return produce('error', { category: FAILURE_CATEGORIES.includes(category) ? category : 'internal', message: String(message).slice(0, 500), origin: r.origin, action: r.action, ...extra });
};
export const makeToolCall = ({ id, tool, args = {}, class: opClass = 'read-only', operationId = null } = {}) => produce('toolCall', { id, tool, args, class: opClass, ...(operationId ? { operationId } : {}) });
export const makeCleanup = ({ slotReleased = false, childKilled = false, listenersRemoved = false, timersCleared = false, ...extra } = {}) => produce('cleanup', { slotReleased, childKilled, listenersRemoved, timersCleared, ...extra });
export const makeRecovery = (category, extra = {}) => {
  const cat = FAILURE_CATEGORIES.includes(category) ? category : 'internal';
  const r = recoveryFor(cat);
  return produce('recovery', { category: cat, action: r.action, repairable: r.repairable, technical: r.technical, origin: r.origin, ...extra });
};
export const makeCapability = ({ key, identity = 'unknown', uncertain = true, syntaxRate = null, argsRate = null, resultShapeRate = null, ...extra } = {}) => produce('capability', { key, identity, uncertain, syntaxRate, argsRate, resultShapeRate, ...extra });
export const makePolicy = ({ allow, strategy = 'traditional', reasons = [], ...extra } = {}) => produce('policy', { allow: Boolean(allow), strategy, reasons: [...reasons], ...extra });
export const makeVerification = ({ target, method = 'stat+sha256', verdict = 'unknown', ...extra } = {}) => produce('verification', { target, method, verdict, ...extra });

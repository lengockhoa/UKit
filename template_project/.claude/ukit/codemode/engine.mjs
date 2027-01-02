// Code Mode engine adapters. The interface is engine-agnostic (a wasm engine can be added without touching run.mjs):
//   { id, available() -> Promise<{ok, reason}>,
//     execute({program, tools, budgets, signal, onToolCall(calls, meta) -> Promise<results>, onSpawn?, validateOnly?}) -> Promise<EngineResult> }
// EngineResult: { status:'ok'|'error', value?, valueText?, error?:{category,message,line?}, logs, stats, engine, cleanup }
// The shipped engine is QuickJS inside the ukit-native binary (op `codemode`, two-way session).
import { execFile } from 'node:child_process';
import { loadNative as loadNativeBridge, minimalChildEnv } from './native-bridge.mjs';
import { CONTRACT, FAILURE_CATEGORIES, OPERATION_ID_RE, checkContract } from './contracts.mjs';

export const WIRE = Object.freeze({ exec: 'ukit.codemode.exec/1' });
export const DEFAULT_GRACE_MS = 2_000;
export const MAX_FRAME_BYTES = 1024 * 1024; // one progress frame (tool-call batch) from the sandbox
const CALL_ID_RE = /^[A-Za-z0-9._:\-]{1,96}$/;
const TOOL_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const BUDGET_WIRE_KEYS = ['heapBytes', 'stackBytes', 'deadlineMs', 'maxToolCalls', 'maxBatch', 'maxResultBytes', 'maxProgramBytes', 'maxToolResultBytes'];
const MAX_RESULT_TEXT = 4 * 1024 * 1024;
export const RSS_OVERHEAD_BYTES = 96 * 1024 * 1024; // the binary + QuickJS runtime + IPC buffers on top of the script heap
export const RSS_POLL_MS = 1_000;
const RSS_MAX_PROBE_FAILURES = 3;

/** Child memory ceiling (requirement 350): the QuickJS heap cap does not bound the native process, so the parent enforces 2x heap + overhead. */
export const rssLimitBytes = (heapBytes) => (Number.isFinite(heapBytes) ? heapBytes * 2 : 0) + RSS_OVERHEAD_BYTES;

/** Resident set size of `pid` in bytes, or null when it cannot be read. ps on unix, PowerShell on Windows; no dependency, async, one short-lived probe. */
export function readChildRssBytes(pid, { platform = process.platform, exec = execFile } = {}) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return Promise.resolve(null);
  const [cmd, args] = platform === 'win32'
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid} -ErrorAction Stop).WorkingSet64`]]
    : ['ps', ['-o', 'rss=', '-p', String(pid)]];
  return new Promise((resolve) => {
    try {
      exec(cmd, args, { timeout: 3_000, windowsHide: true }, (err, stdout) => {
        const n = Number.parseInt(String(stdout ?? '').trim(), 10);
        if (err || !Number.isFinite(n) || n <= 0) return resolve(null);
        resolve(platform === 'win32' ? n : n * 1024);
      });
    } catch { resolve(null); }
  });
}

const ERROR_ALIASES = Object.freeze({
  exception: 'model-output', 'runtime-error': 'model-output', uncaught: 'model-output', 'type-error': 'model-output',
  'reference-error': 'model-output', 'range-error': 'model-output', oom: 'memory', 'out-of-memory': 'memory',
  deadline: 'timeout', interrupted: 'timeout', stack: 'memory', 'stack-overflow': 'memory', 'too-many-calls': 'tool-call-limit',
  'result-too-large': 'output-too-large', unsupported: 'unsupported-feature', parse: 'syntax', 'syntax-error': 'syntax',
});

export function normalizeCategory(raw, fallback = 'internal') {
  const c = String(raw ?? '');
  if (FAILURE_CATEGORIES.includes(c)) return c;
  return ERROR_ALIASES[c] ?? fallback;
}

const failure = (engine, category, message, extra = {}) => ({
  status: 'error', error: { category, message: String(message).slice(0, 500), ...(extra.line ? { line: extra.line } : {}) },
  logs: [], stats: extra.stats ?? {}, engine, cleanup: extra.cleanup ?? { killed: false },
});

export const unavailableEngine = Object.freeze({
  id: 'unavailable',
  async available() { return { ok: false, reason: 'no-engine' }; },
  async execute() { return failure('unavailable', 'unavailable', 'no code-mode engine is available'); },
});

const byteLen = (v) => { try { return Buffer.byteLength(JSON.stringify(v) ?? 'null'); } catch { return Infinity; } };

/** Validate one tool-call progress frame. Returns {ok, calls} or {ok:false, message}. Pure. */
export function validateToolCallFrame(frame, { lastSeq, maxBatch, callsSoFar = 0, maxToolCalls = Infinity }) {
  if (!frame || typeof frame !== 'object' || frame.type !== 'progress') return { ok: false, message: 'not a progress frame' };
  if (frame.kind !== 'tool-call') return { ok: false, ignore: true, message: 'non tool-call progress' };
  if (!Number.isSafeInteger(frame.seq) || frame.seq <= lastSeq) return { ok: false, message: `seq ${frame.seq} is not greater than ${lastSeq}` };
  if (!Array.isArray(frame.calls) || frame.calls.length === 0) return { ok: false, message: 'calls must be a non-empty array' };
  if (frame.calls.length > maxBatch) return { ok: false, category: 'tool-call-limit', message: `batch of ${frame.calls.length} exceeds maxBatch ${maxBatch}` };
  if (callsSoFar + frame.calls.length > maxToolCalls) return { ok: false, category: 'tool-call-limit', message: `more than ${maxToolCalls} tool calls` };
  if (byteLen(frame) > MAX_FRAME_BYTES) return { ok: false, category: 'output-too-large', message: 'tool-call frame too large' };
  const seen = new Set();
  const calls = [];
  for (const c of frame.calls) {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !CALL_ID_RE.test(c.id) || seen.has(c.id)) return { ok: false, message: 'bad call id' };
    if (typeof c.tool !== 'string' || !TOOL_NAME_RE.test(c.tool)) return { ok: false, message: 'bad tool name' };
    seen.add(c.id);
    calls.push({ id: c.id, tool: c.tool, args: c.args === undefined ? {} : c.args });
  }
  return { ok: true, calls };
}

function normalizeResults(calls, raw, maxToolResultBytes) {
  const byId = new Map();
  if (Array.isArray(raw)) for (const r of raw) if (r && typeof r.id === 'string') byId.set(r.id, r);
  return calls.map((c) => {
    const r = byId.get(c.id);
    if (!r) return { id: c.id, ok: false, error: { category: 'internal', message: 'no result produced' } };
    if (r.ok === true) {
      if (byteLen(r.value) > maxToolResultBytes) return { id: c.id, ok: false, error: { category: 'output-too-large', message: 'tool result exceeds the per-result cap' } };
      return { id: c.id, ok: true, value: r.value };
    }
    const e = r.error ?? {};
    return { id: c.id, ok: false, error: { category: normalizeCategory(e.category), message: String(e.message ?? 'failed').slice(0, 500) } };
  });
}

const mapDoneReason = (reason) => {
  switch (reason) {
    case 'payload-too-large': return 'program-too-large';
    case 'crashed': case 'bad-response': case 'id-mismatch': return 'runtime-crash';
    default: return 'runtime-init'; // spawn-failed, not-installed, disabled, manifest/platform/checksum problems, startup, unknown-op
  }
};

let nativeModule = null;
const loadNative = async () => (nativeModule ??= await loadNativeBridge());

/**
 * QuickJS through the ukit-native binary. `native` (module-shaped: resolveNativeBackend, getNativeCapabilities, openNativeSession)
 * is injectable for tests. Availability is cached per engine instance (one handshake per process); a crash marks it unhealthy.
 */
export function createNativeQuickJsEngine({ native = null, env = process.env, nativeDir, graceMs = DEFAULT_GRACE_MS, rssProbe = readChildRssBytes, rssPollMs = RSS_POLL_MS } = {}) {
  let availability = null;
  let unhealthy = null;
  const opts = () => ({ env, ...(nativeDir ? { nativeDir } : {}) });
  const engine = {
    id: 'native-quickjs',
    async available() {
      if (unhealthy) return { ok: false, reason: unhealthy };
      availability ??= (async () => {
        try {
          const n = native ?? await loadNative();
          const backend = n.resolveNativeBackend(opts());
          if (!backend.ok) return { ok: false, reason: `backend-${backend.reason}` };
          const caps = await n.getNativeCapabilities(opts());
          return caps.includes('codemode') ? { ok: true, reason: 'ready' } : { ok: false, reason: 'no-codemode-capability' };
        } catch (error) {
          return { ok: false, reason: `probe-failed:${error?.code ?? 'error'}` };
        }
      })();
      return unhealthy ? { ok: false, reason: unhealthy } : availability;
    },
    markUnhealthy(reason = 'crashed') { unhealthy = reason; },
    async execute({ program, tools = [], budgets, signal, onToolCall, onSpawn, validateOnly = false } = {}) {
      const id = engine.id;
      let n;
      try { n = native ?? await loadNative(); } catch (error) { return failure(id, 'runtime-init', `native loader failed: ${error?.code ?? 'error'}`); }
      if (signal?.aborted) return failure(id, 'cancelled', 'cancelled before start');
      const wire = {};
      for (const k of BUDGET_WIRE_KEYS) wire[k] = budgets[k];
      if (Number.isSafeInteger(budgets.cpuMs) && budgets.cpuMs > 0) wire.cpuMs = budgets.cpuMs;
      const payload = { contract: WIRE.exec, program, tools: [...tools], budgets: wire, ...(validateOnly ? { validateOnly: true } : {}) };

      let lastSeq = 0; let calls = 0; let violation = null; let killedFor = null; let cancelSent = false;
      let queue = Promise.resolve();
      let deadlineTimer = null; let cancelTimer = null; let abortListener = null; let session = null;
      let rssTimer = null; let rssPeak = 0; let rssStopped = false;
      const cleanup = { killed: false, listenersRemoved: false, timersCleared: false };
      const kill = (why) => { killedFor ??= why; cleanup.killed = true; try { session?.kill(); } catch { /* gone */ } };
      const fail = (category, message) => { violation ??= { category, message }; kill('violation'); };

      const onFrame = (frame) => {
        if (violation || killedFor) return;
        const v = validateToolCallFrame(frame, { lastSeq, maxBatch: budgets.maxBatch, callsSoFar: calls, maxToolCalls: budgets.maxToolCalls });
        if (v.ignore) return;
        if (!v.ok) { fail(v.category ?? 'runtime-crash', `bad frame: ${v.message}`); return; }
        lastSeq = frame.seq; calls += v.calls.length;
        const seq = frame.seq;
        queue = queue.then(async () => {
          if (violation || killedFor) return;
          let results;
          try { results = normalizeResults(v.calls, await onToolCall(v.calls, { seq }), budgets.maxToolResultBytes); }
          catch { results = v.calls.map((c) => ({ id: c.id, ok: false, error: { category: 'internal', message: 'dispatch failed' } })); }
          if (violation || killedFor) return;
          session.send({ type: 'tool-result', seq, results });
        });
      };

      const started = Date.now();
      try {
        session = n.openNativeSession('codemode', payload, { onFrame, candidateId: 'codemode', ...opts(), childEnv: minimalChildEnv(env) });
        try { onSpawn?.(session.pid ?? null); } catch { /* observer only */ }
        deadlineTimer = setTimeout(() => kill('deadline'), budgets.deadlineMs + graceMs);
        const rssLimit = rssLimitBytes(budgets.heapBytes);
        if (session.pid && rssPollMs > 0 && typeof rssProbe === 'function') { // low-frequency, sequential (never overlapping), only while the child runs
          let misses = 0;
          const poll = async () => {
            if (rssStopped || violation || killedFor) return;
            let rss = null;
            try { rss = await rssProbe(session.pid); } catch { rss = null; }
            if (rssStopped || violation || killedFor) return;
            if (Number.isFinite(rss) && rss > 0) {
              misses = 0; rssPeak = Math.max(rssPeak, rss);
              if (rss > rssLimit) { fail('memory', `child process memory ${rss} bytes exceeds the ${rssLimit} byte ceiling`); return; }
            } else if ((misses += 1) >= RSS_MAX_PROBE_FAILURES) return; // unreadable on this host: the heap limit and frame cap remain the bound
            rssTimer = setTimeout(poll, rssPollMs); rssTimer.unref?.();
          };
          rssTimer = setTimeout(poll, Math.min(rssPollMs, 250)); rssTimer.unref?.();
        }
        abortListener = () => {
          if (cancelSent) return;
          cancelSent = true;
          try { session.send({ type: 'cancel' }); } catch { /* gone */ }
          cancelTimer = setTimeout(() => kill('cancel'), graceMs);
        };
        if (signal) { if (signal.aborted) abortListener(); else signal.addEventListener('abort', abortListener, { once: true }); }

        let done = await session.done;
        if (killedFor) { // make sure a killed child is really gone before we report
          done = done ?? { ok: false, reason: 'crashed' };
        }
        const wall = { wallMs: Date.now() - started, ...(rssPeak ? { childRssBytes: rssPeak } : {}) };
        if (violation) { if (violation.category === 'runtime-crash') engine.markUnhealthy('bad-frames'); return failure(id, violation.category, violation.message, { stats: wall, cleanup }); }
        if (killedFor === 'deadline') return failure(id, 'timeout', 'hard-killed after deadline plus grace', { stats: wall, cleanup });
        if (!done?.ok) {
          if (cancelSent || signal?.aborted) return failure(id, 'cancelled', 'cancelled', { stats: wall, cleanup });
          const category = mapDoneReason(done?.reason);
          if (category === 'runtime-crash') engine.markUnhealthy(String(done?.reason ?? 'crashed'));
          return failure(id, category, `native session ended: ${done?.reason ?? 'unknown'}`, { stats: wall, cleanup });
        }
        return interpretPayload(id, done.payload, budgets, { cancelled: cancelSent || signal?.aborted, cleanup, wall });
      } catch (error) {
        kill('exception');
        return failure(id, 'internal', `engine adapter error: ${error?.message ?? error}`, { cleanup });
      } finally {
        rssStopped = true; clearTimeout(rssTimer); clearTimeout(deadlineTimer); clearTimeout(cancelTimer);
        if (signal && abortListener) signal.removeEventListener('abort', abortListener);
        cleanup.listenersRemoved = true; cleanup.timersCleared = true;
        if (!cleanup.killed) { try { session?.kill(); } catch { /* already exited */ } } // child is done or about to be; kill is idempotent
      }
    },
  };
  return engine;
}

function interpretPayload(engineId, payload, budgets, { cancelled, cleanup, wall }) {
  const chk = checkContract(payload, 'result');
  if (!chk.ok) return failure(engineId, 'runtime-crash', `result contract ${chk.reason}`, { cleanup, stats: wall });
  const stats = { ...(payload.stats && typeof payload.stats === 'object' ? payload.stats : {}), ...wall };
  const logs = Array.isArray(payload.logs) ? payload.logs.slice(0, 50).map((l) => String(l).slice(0, 500)) : [];
  if (payload.status === 'ok') {
    const text = typeof payload.value === 'string' ? payload.value : JSON.stringify(payload.value ?? null);
    if (Buffer.byteLength(text) > budgets.maxResultBytes) {
      return { ...failure(engineId, 'output-too-large', `program result exceeds ${budgets.maxResultBytes} bytes`, { cleanup, stats }), logs };
    }
    if (text.length > MAX_RESULT_TEXT) return failure(engineId, 'output-too-large', 'result too large', { cleanup, stats });
    let value = null;
    try { value = JSON.parse(text); } catch { return failure(engineId, 'runtime-crash', 'result value is not JSON', { cleanup, stats }); }
    return { status: 'ok', value, valueText: text, logs, stats, engine: engineId, cleanup };
  }
  const e = payload.error ?? {};
  // The sandbox reports an uncaught throw as `runtime-exception`; `toolCategory` carries the category of the tool failure the
  // program let escape (permission-denied, invalid-args, ...). Without one the program itself threw: model-output.
  const raw = e.category === 'runtime-exception' ? (FAILURE_CATEGORIES.includes(e.toolCategory) ? e.toolCategory : 'model-output') : e.category;
  const category = cancelled && normalizeCategory(raw) !== 'timeout' ? 'cancelled' : normalizeCategory(raw);
  return { ...failure(engineId, category, e.message ?? 'program failed', { cleanup, stats, line: Number.isInteger(e.line) ? e.line : undefined }), logs };
}

export const nativeQuickJsEngine = createNativeQuickJsEngine();
export { CONTRACT, OPERATION_ID_RE };

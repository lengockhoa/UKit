// Code Mode active capability probes (requirements 143-160). A probe asks the model, through an INJECTED client, to write a
// small program for harmless synthetic data, runs it in the sandbox engine against in-memory synthetic tools and checks the answer.
// This module never opens a network connection or imports a provider SDK: billing happens only inside the caller's client, and
// only when the owner authorized it (`authorizedBillable: true`). No project file is read or sent; only the registry cache is written.
// An unsuccessful probe never blocks work: the verdict says 'traditional' and direct (ordinary-tool) execution stays allowed.
import { DEFAULT_BUDGETS } from './contracts.mjs';
import { configHash, readCodeModeConfig } from './policy.mjs';
import { getProbe, recordProbe } from './registry.mjs';
import { precheckProgram } from './run.mjs';

export const PROBE_LIMITS = Object.freeze({
  maxProbes: 8, maxTokensEstimate: 6000, maxOutputTokens: 400, cacheTtlMs: 24 * 3600_000,
  backoffBaseMs: 30_000, backoffMaxMs: 15 * 60_000, clientTimeoutMs: 30_000, programDeadlineMs: 3000,
});

/** The only data a probe ever shows the model or the sandbox. */
export const SYNTHETIC_FILES = Object.freeze({
  'a.txt': 'alpha', 'b.txt': 'bravo',
  'nums/n1.txt': '10', 'nums/n2.txt': '20', 'nums/n3.txt': '30',
  'pages/p1.txt': 'x', 'pages/p2.txt': 'y', 'pages/p3.txt': 'END', 'pages/p4.txt': 'z',
});

/** In-memory stand-ins for the read-only tools: read({path,maxBytes?}) -> {text}; list({path}) -> {entries}. Unknown path -> failed call. */
export function createSyntheticTools(files = SYNTHETIC_FILES) {
  const fail = (id, message) => ({ id, ok: false, error: { category: 'invalid-args', message } });
  const run = (c) => {
    const a = c.args ?? {};
    if (typeof a.path !== 'string') return fail(c.id, 'path must be a string');
    if (c.tool === 'read') {
      if (!(a.path in files)) return fail(c.id, `no such file: ${a.path.slice(0, 40)}`);
      const max = Number.isInteger(a.maxBytes) && a.maxBytes > 0 ? a.maxBytes : Infinity;
      return { id: c.id, ok: true, value: { text: files[a.path].slice(0, max) } };
    }
    if (c.tool === 'list') {
      const prefix = `${a.path.replace(/\/+$/, '')}/`;
      const entries = Object.keys(files).filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes('/')).map((f) => f.slice(prefix.length)).sort();
      return entries.length ? { id: c.id, ok: true, value: { entries } } : fail(c.id, `no such directory: ${a.path.slice(0, 40)}`);
    }
    return fail(c.id, `unknown tool: ${String(c.tool).slice(0, 40)}`);
  };
  return { names: ['read', 'list'], onToolCall: async (calls) => calls.map(run) };
}

const TOOLS_TEXT = 'Tools (async, called as `await tools.<name>(args)`): read({path, maxBytes?}) -> {text}; list({path}) -> {entries: string[]}. A failed call throws.';
/** requirement -> check. `expect` is the exact JSON value the program must return for the synthetic data above. */
export const PROBE_CHECKS = Object.freeze([
  { id: 'tool-invocation', req: 147, expect: 'alpha', task: 'Read the file "a.txt" and return its text.' },
  { id: 'structured-args', req: 148, expect: 'alp', task: 'Read "a.txt" passing maxBytes 3 and return the text you got.' },
  { id: 'js-syntax', req: 149, expect: 12, task: 'Without any tool, use an arrow function with Array.map to double [1,2,3] and return the sum of the doubled numbers.' },
  { id: 'array-processing', req: 150, expect: 60, task: 'List the directory "nums", read every file in it (each holds an integer) and return the sum of the integers.' },
  { id: 'bounded-loop', req: 151, expect: 3, task: 'Read "pages/p1.txt", "pages/p2.txt", ... in order with a loop of at most 4 iterations and stop at the first page whose text is "END"; return the number of pages read, including that one.' },
  { id: 'structured-results', req: 152, expect: { count: 3, total: 60 }, task: 'List "nums", read each file (an integer) and return an object {count, total} with the number of files and the sum of their integers.' },
  { id: 'partial-failures', req: 153, expect: { ok: 2, failed: 1 }, task: 'Read "a.txt", "missing.txt" and "b.txt". Do not let the failing read stop the program (use try/catch per read). Return {ok, failed} counting successful and failed reads.' },
  { id: 'result-filtering', req: 154, expect: ['n2.txt', 'n3.txt'], task: 'List "nums", read each file (an integer) and return the sorted names of the files whose integer is greater than 15.' },
]);

const SYSTEM = 'You write the body of one async JavaScript function for a sandbox. Reply with ONLY the function body (no code fence, no prose). Finish with `return <value>` where the value is plain JSON.';
const promptFor = (check) => `${TOOLS_TEXT}\nTask: ${check.task}`;
const estTokens = (...texts) => Math.ceil(texts.reduce((n, t) => n + String(t ?? '').length, 0) / 4);

const TRANSIENT_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND']);
/** Gateway/provider trouble that says nothing about the model's ability (and must not be re-probed in a hurry). */
export function isTransientGatewayError(err) {
  if (!err || typeof err !== 'object') return false;
  const status = Number(err.status ?? err.statusCode);
  return err.transient === true || err.category === 'gateway' || err.name === 'ProbeTimeout' || [408, 425, 429, 500, 502, 503, 504].includes(status) || TRANSIENT_CODES.has(err.code);
}

export const backoffDelayMs = (failures, { backoffBaseMs, backoffMaxMs } = PROBE_LIMITS) => Math.min(backoffMaxMs, backoffBaseMs * 2 ** Math.max(0, failures - 1));

const jsonEq = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };
const withTimeout = (p, ms) => {
  let t; const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('probe model call timed out'), { name: 'ProbeTimeout' })), ms); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
};

async function defaultEngine() { return (await import('./engine.mjs')).nativeQuickJsEngine; }

/**
 * runProbes({ projectRoot, key, modelClient, authorizedBillable, engine?, now?, force?, checks?, maxProbes?, maxTokens? })
 *  modelClient({ system, prompt, maxTokens, checkId }) -> string | { text, usage?: {inputTokens, outputTokens} }   (injected; may bill)
 *  -> { blocked } | { cached:true, ... } | { ran, passed, total, verdict, strategy, directExecutionAllowed, results, skipped, estTokens, probes }
 */
export async function runProbes({
  projectRoot, key, modelClient, authorizedBillable = false, engine = null, now = Date.now(), force = false,
  checks = PROBE_CHECKS, maxProbes = PROBE_LIMITS.maxProbes, maxTokens = PROBE_LIMITS.maxTokensEstimate, limits = {},
} = {}) {
  const L = { ...PROBE_LIMITS, ...limits };
  if (authorizedBillable !== true) return { blocked: 'owner-authorization-required', billable: true, directExecutionAllowed: true };
  if (typeof modelClient !== 'function' || !projectRoot || !key) return { blocked: 'invalid-probe-request', directExecutionAllowed: true };

  const cached = getProbe(projectRoot, key, { now });
  const hash = configHash(readCodeModeConfig(projectRoot));
  if (cached?.gateway?.nextAllowedAt > now) return { blocked: 'gateway-backoff', retryAfterMs: cached.gateway.nextAllowedAt - now, failures: cached.gateway.failures, directExecutionAllowed: true };
  if (!force && cached?.at && cached.verdict && cached.configHash === hash && now - cached.at < L.cacheTtlMs) {
    return { cached: true, ran: 0, passed: cached.passed, total: cached.total, verdict: cached.verdict, strategy: cached.verdict === 'capable' ? 'programmatic' : 'traditional', directExecutionAllowed: true, results: cached.checks, estTokens: 0, probes: 0 };
  }

  const eng = engine ?? await defaultEngine();
  const avail = await Promise.resolve().then(() => eng.available()).catch(() => ({ ok: false }));
  if (!avail?.ok) return { blocked: 'engine-unavailable', directExecutionAllowed: true };

  const synth = createSyntheticTools();
  const results = {}; const skipped = []; let spent = 0; let probes = 0; let gatewayError = null;
  for (const check of checks.slice(0, Math.max(0, maxProbes))) {
    const prompt = promptFor(check);
    const projected = spent + estTokens(SYSTEM, prompt) + L.maxOutputTokens;
    if (projected > maxTokens) { skipped.push({ id: check.id, reason: 'token-budget' }); continue; }
    probes += 1;
    let reply;
    try {
      reply = await withTimeout(Promise.resolve(modelClient({ system: SYSTEM, prompt, maxTokens: L.maxOutputTokens, checkId: check.id })), L.clientTimeoutMs);
    } catch (error) {
      if (isTransientGatewayError(error)) { gatewayError = error; spent += estTokens(SYSTEM, prompt); break; } // instability: stop, do not record a capability verdict
      results[check.id] = { ok: false, reason: 'model-call-failed' }; spent += estTokens(SYSTEM, prompt); continue;
    }
    const text = typeof reply === 'string' ? reply : typeof reply?.text === 'string' ? reply.text : '';
    const usage = reply?.usage; const used = Number.isFinite(usage?.inputTokens) && Number.isFinite(usage?.outputTokens) ? usage.inputTokens + usage.outputTokens : estTokens(SYSTEM, prompt, text);
    spent += used;
    results[check.id] = await judge(eng, synth, check, text, L);
  }
  for (const c of checks.slice(Math.max(0, maxProbes))) skipped.push({ id: c.id, reason: 'probe-limit' });

  if (gatewayError) {
    const failures = (cached?.gateway?.failures || 0) + 1;
    const nextAllowedAt = now + backoffDelayMs(failures, L);
    recordProbe(projectRoot, key, { results: {}, gateway: { failures, nextAllowedAt }, estTokens: spent }, { now });
    return { blocked: 'gateway-unstable', retryAfterMs: nextAllowedAt - now, failures, results, estTokens: spent, probes, directExecutionAllowed: true };
  }
  const ids = Object.keys(results); const passed = ids.filter((i) => results[i].ok).length;
  const complete = skipped.length === 0;
  const verdict = !ids.length ? null : passed === ids.length && complete ? 'capable' : passed === 0 ? 'incapable' : 'partial';
  if (ids.length) recordProbe(projectRoot, key, { results, verdict, estTokens: spent }, { now });
  return { ran: ids.length, passed, total: ids.length, verdict, strategy: verdict === 'capable' ? 'programmatic' : 'traditional', directExecutionAllowed: true, results, skipped, estTokens: spent, probes };
}

async function judge(engine, synth, check, text, L) {
  const pre = precheckProgram(text, DEFAULT_BUDGETS);
  if (pre) return { ok: false, reason: pre.category };
  let r;
  try {
    r = await engine.execute({ program: text, tools: synth.names, budgets: { ...DEFAULT_BUDGETS, deadlineMs: L.programDeadlineMs }, onToolCall: synth.onToolCall });
  } catch { return { ok: false, reason: 'engine-threw' }; }
  if (r?.status !== 'ok') return { ok: false, reason: String(r?.error?.category ?? 'run-failed').slice(0, 40) };
  return jsonEq(r.value, check.expect) ? { ok: true } : { ok: false, reason: 'wrong-result' };
}

// Code Mode orchestration: executeProgram(req, deps) -> result contract. Never throws; every exit path releases the scheduler
// slot, stops the engine, closes the broker and removes listeners/timers. Only programSha256 is ever reported, never source.
import { CONTRACT, CodeModeError, RECOVERY_POLICY, checkContract, makeCleanup, makeRecovery, makeRequest, makeResult, recoveryFor } from './contracts.mjs';
import { createBroker } from './broker.mjs';
import { createToolSet } from './tools.mjs';
import { schemaComplexity } from './registry.mjs';

const RUN_GRACE_MS = 5_000;
const repairLedger = new Map(); // `${sessionId}|${parentTaskId}` -> true once the single repair was offered
const MAX_LEDGER = 200;

// repair budget is per lineage AND per agent: two agents of one session never share it
const lineageOf = (req) => `${req.sessionId ?? ''}|${req.parentTaskId ?? ''}|${req.agentId ?? ''}`;
const loadDefault = async (name) => { try { return await import(`./${name}.mjs`); } catch { return null; } };

async function resolveDeps(deps) {
  const d = { ...deps };
  d.policy = 'policy' in deps ? deps.policy : await loadDefault('policy');
  d.scheduler = 'scheduler' in deps ? deps.scheduler : await loadDefault('scheduler');
  d.telemetry = 'telemetry' in deps ? deps.telemetry : await loadDefault('telemetry');
  d.journalApi = 'journalApi' in deps ? deps.journalApi : await loadDefault('journal');
  d.engine = deps.engine ?? (await import('./engine.mjs')).nativeQuickJsEngine;
  d.now = deps.now ?? Date.now;
  d.repairs = deps.repairs ?? repairLedger;
  return d;
}

/** Remove string/template literals and comments so the supplementary heuristics do not trip on text inside strings. */
export function stripLiterals(src) {
  let out = ''; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i]; const d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i += 1; }
    else if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e === -1 ? n : e + 2; out += ' '; }
    else if (c === '"' || c === "'" || c === '`') {
      const q = c; i += 1;
      while (i < n && src[i] !== q) { if (src[i] === '\\') i += 1; i += 1; }
      i += 1; out += '""';
    } else { out += c; i += 1; }
  }
  return out;
}

const PROSE = /^(?:sure|certainly|of course|here(?:'s| is| are)|i(?:'ll| will| can| would)|let me|the following|this (?:program|code|script)|below is)\b/i;
const FORBIDDEN = [
  [/(?:^|[^\w$.])import\s*(?:\(|[\w${*"'])/m, 'import is not available in the sandbox'],
  [/(?:^|[^\w$.])require\s*\(/, 'require() is not available in the sandbox'],
  [/(?:^|[^\w$.])eval\s*\(/, 'eval() is not available in the sandbox'],
  [/(?:^|[^\w$.])Function\s*\(/, 'Function() is not available in the sandbox'],
];

/** Static pre-checks (supplementary; the sandbox and broker are the real enforcement). -> null | {category, message} */
export function precheckProgram(program, budgets) {
  if (typeof program !== 'string' || program.trim() === '') return { category: 'bad-request', message: 'empty program' };
  if (Buffer.byteLength(program) > budgets.maxProgramBytes) return { category: 'program-too-large', message: `program exceeds ${budgets.maxProgramBytes} bytes` };
  if (program.includes('\0')) return { category: 'bad-request', message: 'program contains a NUL byte' };
  const trimmed = program.trimStart();
  if (/^(?:```|~~~)/.test(trimmed) || /^\s*(?:```|~~~)[\w-]*\s*$/m.test(program)) return { category: 'model-output', message: 'the program is wrapped in a markdown code fence; send only the async function body' };
  if (PROSE.test(trimmed) && !/[;{}=]|\bawait\b|\breturn\b|\btools\./.test(trimmed.split('\n')[0])) return { category: 'model-output', message: 'the input is prose, not JavaScript; send only the async function body' };
  const bare = stripLiterals(program);
  for (const [re, message] of FORBIDDEN) if (re.test(bare)) return { category: 'unsupported-feature', message };
  return null;
}

const completedText = (ops) => (ops.length ? ` Completed operations (do not redo): ${ops.slice(0, 20).map((o) => `${o.tool}:${o.target ?? '-'}`).join(', ')}${ops.length > 20 ? ', ...' : ''}.` : '');
const truncatedText = (ops) => (ops?.length ? ` Truncated results (incomplete evidence; re-read these with the ordinary tools before relying on them): ${ops.slice(0, 10).map((o) => `${o.tool}:${o.target ?? '-'}`).join(', ')}.` : '');
const unresolvedText = (ops) => (ops.length ? ` Unresolved operations (verify by reading the target before acting): ${ops.slice(0, 10).map((o) => `${o.tool}:${o.target ?? '-'}`).join(', ')}.` : '');

function buildGuidance({ status, category, message, completedOps, unresolvedOps, repairAllowed }) {
  if (status === 'stopped') return category === 'owner-stop' ? 'Owner STOP is active: do not continue by other means.' : `Code Mode run was cancelled.${completedText(completedOps)}${unresolvedText(unresolvedOps)}`;
  if (status === 'denied') return 'Denied by project policy; do not retry via another tool. Use the ordinary tool, which will prompt if the action is allowed.';
  const tail = `${completedText(completedOps)}${unresolvedText(unresolvedOps)}`;
  const head = `Code Mode could not run this program (${category}${message ? `: ${String(message).slice(0, 160)}` : ''}).`;
  const split = category === 'tool-call-limit' ? ' Split the work into several bounded runs (fewer calls each) or continue with ordinary tools;' : '';
  const verify = unresolvedOps.length ? ' Read each unresolved target and compare it with what you intended before acting.' : '';
  const next = `${repairAllowed ? ' You may fix it once, or continue with ordinary Read/Grep/Glob tools;' : ' Continue with ordinary Read/Grep/Glob tools;'}${split}${verify}`;
  return `${head}${next}${tail}`.replace(/;$/, '.').trim();
}

async function safeCall(fn, fallback = null) { try { return await fn(); } catch { return fallback; } }

/** Schema surface offered to the program: the largest {depth, props} across the registered tool schemas (feeds the registry). */
function toolSchemaSurface(config) {
  let depth = 0; let props = 0;
  for (const t of createToolSet(config).values()) {
    const c = schemaComplexity(t.schema); depth = Math.max(depth, c.depth || 0); props = Math.max(props, c.props || 0);
  }
  return { depth, props };
}

export async function executeProgram(reqIn, deps = {}) {
  const started = Date.now();
  let d = null; let req = null; let slot = null; let broker = null; let journal = null; let childPid = null;
  const ac = new AbortController();
  let outerTimer = null; let linked = null;
  const stats = { initUs: 0, runUs: 0, validationMs: 0, toolCalls: 0, resultBytes: 0, intermediateBytes: 0, engine: null };
  const reasonCodes = [];
  let prior = { resolved: [], unknown: [] }; // ops of earlier runs of this session settled (or not) before this run
  let result;
  try {
    d = await resolveDeps(deps);
    try {
      if (reqIn && typeof reqIn === 'object' && reqIn.contract !== undefined) {
        const c = checkContract(reqIn, 'request');
        if (!c.ok) throw new CodeModeError('bad-request', `request contract ${c.reason}`);
        req = reqIn;
      } else req = makeRequest(reqIn, { now: d.now() });
    } catch (error) {
      return makeResult({ status: 'error', category: 'bad-request', guidance: `Code Mode request rejected (${String(error?.message).slice(0, 160)}). Continue with ordinary tools.`, repairAllowed: false, completedOps: [], unresolvedOps: [], stats });
    }
    const { projectRoot, sessionId, integration, modelKey } = req;
    const config = d.config ?? (d.policy?.readCodeModeConfig ? await safeCall(() => d.policy.readCodeModeConfig(projectRoot), {}) : {}) ?? {};
    const toolNames = [...createToolSet(config).keys()];
    const base = { executionId: req.executionId, programSha256: req.programSha256, ...(req.agentId ? { agentId: req.agentId } : {}), ...(req.parentTaskId ? { parentTaskId: req.parentTaskId } : {}) };
    const priorText = () => (prior.unknown.length ? ` Earlier operations of this session are still unresolved (ids: ${prior.unknown.slice(0, 5).join(', ')}): read their targets and compare before acting.` : '');
    const emit = (extra) => d.telemetry?.emitCodeMode ? safeCall(() => d.telemetry.emitCodeMode(projectRoot, { programSha256: req.programSha256, ...extra })) : null;

    // 1. policy
    if (config.enabled === false || config.mode === 'traditional') reasonCodes.push(config.enabled === false ? 'disabled' : 'mode-traditional');
    let decision = reasonCodes.length ? { allow: false, strategy: 'traditional', reasons: reasonCodes } : null;
    if (!decision) {
      decision = d.policy?.decide
        ? await safeCall(() => d.policy.decide({ projectRoot, sessionId, integration, modelKey, tools: toolNames, now: d.now(), deadlineAt: req.deadlineAt, ...(d.sessionVerified === false ? { sessionVerified: false } : {}), env: d.env ?? process.env, ...(req.taskShape ? { taskShape: req.taskShape } : {}) }), { allow: false, strategy: 'traditional', reasons: ['policy-error'] })
        : { allow: false, strategy: 'traditional', reasons: ['policy-unavailable'] };
    }
    if (!decision?.allow) {
      const reasons = Array.isArray(decision?.reasons) ? decision.reasons : [];
      const ownerStop = reasons.includes('owner-stop');
      const status = ownerStop ? 'stopped' : 'fallback';
      const category = ownerStop ? 'owner-stop' : 'unavailable';
      await emit({ strategy: 'traditional', reasonCodes: reasons, fallbackCategory: null, durationMs: Date.now() - started, toolCalls: 0 });
      result = makeResult({ status, category, strategy: 'traditional', reasons, retryAfterMs: decision?.retryAfterMs, guidance: ownerStop ? 'Owner STOP is active: do not continue by other means.' : `Code Mode is not used for this task (${reasons.join(', ') || 'policy'}). Continue with ordinary Read/Grep/Glob tools.`, repairAllowed: false, completedOps: [], unresolvedOps: [], stats, ...base });
      return result;
    }

    // 2. static pre-checks (validateOnly through the engine is skipped: a second process spawn costs more than the syntax error it might save)
    const t0 = Date.now();
    const pre = precheckProgram(req.program, req.budgets);
    stats.validationMs = Date.now() - t0;
    const finishFailure = async ({ category, message, engineResult = null, attempted = false }) => {
      const sum = broker ? broker.summary() : { completedOps: [], unresolvedOps: [] };
      const policyEntry = recoveryFor(category);
      const denials = broker ? broker.denials() : [];
      let status; let cat = category;
      if (broker?.stopped()) { status = 'stopped'; cat = 'owner-stop'; }
      else if (category === 'cancelled') status = 'stopped';
      else if (denials.length && ['model-output', 'invalid-args', 'permission-denied', 'unknown-tool'].includes(category)) { status = 'denied'; cat = 'permission-denied'; }
      else if (policyEntry.action === 'investigate') status = 'error';
      else if (policyEntry.action === 'stop') status = 'stopped';
      else status = 'fallback';
      const lineage = lineageOf(req);
      let repairAllowed = false;
      if (status === 'fallback' && policyEntry.repairable) {
        repairAllowed = !d.repairs.has(lineage);
        if (repairAllowed) { if (d.repairs.size >= MAX_LEDGER) d.repairs.delete(d.repairs.keys().next().value); d.repairs.set(lineage, true); }
      }
      const unresolvedOps = sum.unresolvedOps; const completedOps = sum.completedOps;
      const guidance = buildGuidance({ status, category: cat, message, completedOps, unresolvedOps, repairAllowed }) + truncatedText(sum.truncatedOps) + priorText();
      return makeResult({ status, category: cat, strategy: 'traditional', guidance, repairAllowed, completedOps, unresolvedOps, truncatedOps: sum.truncatedOps ?? [], priorUnresolvedOps: prior.unknown, recovery: makeRecovery(cat), cleanup: makeCleanup({ slotReleased: true, childKilled: Boolean(engineResult?.cleanup?.killed), listenersRemoved: true, timersCleared: true }), denials: broker ? broker.denials().length : 0, logs: engineResult?.logs ?? [], stats, attempted, ...base });
    };
    if (pre) { result = await finishFailure({ category: pre.category, message: pre.message }); return result; }

    // 3. engine availability
    const engine = d.engine; stats.engine = engine.id;
    const avail = await safeCall(() => engine.available(), { ok: false, reason: 'probe-failed' });
    if (!avail?.ok) {
      result = await finishFailure({ category: 'unavailable', message: avail?.reason ?? 'engine unavailable' });
      await safeCall(() => d.policy?.recordOutcome?.({ projectRoot, sessionId, integration, modelKey, tools: toolNames, category: 'unavailable', durationMs: Date.now() - started, toolCalls: 0, resultBytes: 0, intermediateBytes: 0, now: d.now() }));
      return result;
    }

    // 4. slot, journal, broker
    if (d.signal) { if (d.signal.aborted) ac.abort(); else { linked = () => ac.abort(); d.signal.addEventListener('abort', linked, { once: true }); } }
    if (d.scheduler?.acquireSlot) {
      try { slot = await d.scheduler.acquireSlot({ projectRoot, executionId: req.executionId, deadlineAt: req.deadlineAt, signal: ac.signal, maxConcurrent: req.budgets.maxConcurrent }); }
      catch (error) {
        const cat = error?.category === 'cancelled' || ac.signal.aborted ? 'cancelled' : error?.category === 'timeout' ? 'timeout' : 'internal';
        result = await finishFailure({ category: cat, message: `no execution slot (${error?.message ?? cat})` });
        return result;
      }
    }
    // A retry after a crash: settle what earlier runs of this session left in flight before anything new is dispatched.
    if (d.journalApi?.reconcileSession && d.journal === undefined) {
      const probe = d.probe ?? d.journalApi.createFsProbe?.(projectRoot) ?? null;
      prior = await safeCall(() => d.journalApi.reconcileSession({ projectRoot, sessionId: sessionId ?? 'nosession', probe, exceptExecutionId: req.executionId, requireDeadOwner: true }), prior) ?? prior;
    }
    if (d.journal !== undefined) journal = d.journal;
    else if (d.journalApi?.openJournal) journal = await safeCall(() => d.journalApi.openJournal({ projectRoot, sessionId: sessionId ?? 'nosession', executionId: req.executionId, trackOwner: true }));
    const hybrid = decision.strategy === 'hybrid'; // the program only reads; every write goes through the ordinary tools
    const noJournal = d.journal === undefined && d.journalApi?.openJournal && !journal; // the intent record must precede every write: without a journal nothing may write
    const brokerConfig = hybrid || noJournal ? { ...config, writes: false } : config;
    broker = (d.createBroker ?? createBroker)({ projectRoot, session: { sessionId, agentId: req.agentId, integration, ...(d.sessionVerified === false ? { verified: false } : {}) }, authorization: d.authorization ?? {}, journal, signal: ac.signal, config: brokerConfig, budgets: req.budgets, executionId: req.executionId, env: d.env ?? process.env, writeLock: d.scheduler?.acquireWriteLock ? (target) => d.scheduler.acquireWriteLock({ projectRoot, target, executionId: req.executionId }) : null });

    // 5. execute
    const hardMs = Math.max(1, req.deadlineAt - d.now()) + RUN_GRACE_MS + 4_000;
    const timeout = new Promise((resolve) => { outerTimer = setTimeout(() => { ac.abort(); resolve({ status: 'error', error: { category: 'timeout', message: 'run-level deadline exceeded' }, logs: [], stats: {}, engine: engine.id }); }, hardMs); outerTimer.unref?.(); });
    const onToolCall = async (calls, meta) => {
      const out = await broker.dispatch(calls, meta);
      if (broker.stopped() && !ac.signal.aborted) ac.abort(); // owner STOP: cancel the engine, no new operations
      return out;
    };
    const onSpawn = (pid) => { childPid = pid; if (pid && d.scheduler?.registerChild) safeCall(() => d.scheduler.registerChild({ projectRoot, executionId: req.executionId, pid })); };
    const engineResult = await Promise.race([
      Promise.resolve().then(() => engine.execute({ program: req.program, tools: broker.tools, budgets: req.budgets, signal: ac.signal, onToolCall, onSpawn })).catch((error) => ({ status: 'error', error: { category: 'internal', message: `engine threw: ${error?.message ?? error}` }, logs: [], stats: {}, engine: engine.id })),
      timeout,
    ]);
    const es = engineResult?.stats ?? {}; const bs = broker.stats();
    Object.assign(stats, { initUs: es.initUs ?? 0, runUs: es.runUs ?? 0, toolCalls: bs.toolCalls, intermediateBytes: bs.intermediateBytes, wallMs: Date.now() - started, ...(es.memoryUsedBytes !== undefined ? { memoryUsedBytes: es.memoryUsedBytes } : {}) });
    const sum = broker.summary();

    if (engineResult?.status === 'ok' && !broker.stopped()) {
      stats.resultBytes = Buffer.byteLength(engineResult.valueText ?? JSON.stringify(engineResult.value ?? null));
      d.repairs.delete(lineageOf(req));
      result = makeResult({ status: 'ok', value: engineResult.value, category: null, strategy: hybrid ? 'hybrid' : 'programmatic', guidance: (hybrid ? 'Hybrid run: this program only read. Perform the writes with the ordinary Edit/Write tools, then continue (another run is fine for the next read phase).' : '') + truncatedText(sum.truncatedOps) + priorText(), repairAllowed: false, completedOps: sum.completedOps, unresolvedOps: sum.unresolvedOps, truncatedOps: sum.truncatedOps ?? [], priorUnresolvedOps: prior.unknown, denials: broker.denials().length, logs: engineResult.logs ?? [], stats, ...base });
    } else {
      const category = engineResult?.error?.category ?? 'internal';
      result = await finishFailure({ category, message: engineResult?.error?.message, engineResult, attempted: true });
    }
    const outcomeCategory = result.status === 'ok' ? null : result.status === 'stopped' ? 'owner-stop' : result.category;
    await safeCall(() => d.policy?.recordOutcome?.({ projectRoot, sessionId, integration, modelKey, tools: toolNames, category: outcomeCategory, durationMs: Date.now() - started, toolCalls: stats.toolCalls, resultBytes: stats.resultBytes, intermediateBytes: stats.intermediateBytes, schema: toolSchemaSurface(config), truncated: (sum.truncatedOps ?? []).length, now: d.now() }));
    await emit({ strategy: result.status === 'ok' ? result.strategy : 'traditional', reasonCodes: [], validationMs: stats.validationMs, initUs: stats.initUs, runUs: stats.runUs, ...(result.status === 'ok' ? { roundTripsSaved: Math.max(0, stats.toolCalls - 1) } : {}), durationMs: Date.now() - started, toolCalls: stats.toolCalls, resultBytes: stats.resultBytes, intermediateBytes: stats.intermediateBytes, fallbackCategory: result.status === 'ok' ? null : result.category, cleanupOutcome: engineResult?.cleanup?.killed ? 'killed' : 'clean', recoveryOutcome: result.status, peakMemory: es.memoryUsedBytes ?? null, ownedProcesses: childPid ? 1 : 0 });
    return result;
  } catch (error) {
    return makeResult({ status: 'error', category: 'internal', guidance: 'Code Mode failed internally. Continue with ordinary Read/Grep/Glob tools.', repairAllowed: false, completedOps: broker?.summary().completedOps ?? [], unresolvedOps: broker?.summary().unresolvedOps ?? [], stats, detail: String(error?.message ?? error).slice(0, 200), executionId: req?.executionId });
  } finally {
    clearTimeout(outerTimer);
    if (linked && d?.signal) d.signal.removeEventListener('abort', linked);
    try { ac.abort(); } catch { /* already aborted */ }
    try { broker?.close(); } catch { /* best effort */ }
    if (childPid && d?.scheduler?.unregisterChild) await safeCall(() => d.scheduler.unregisterChild({ projectRoot: req?.projectRoot, executionId: req?.executionId, pid: childPid }));
    if (slot) await safeCall(() => slot.release());
  }
}

export { CONTRACT, RECOVERY_POLICY };

/**
 * runtimeScheduler.js (G3-FR02)
 *
 * Bounded 3-tier queue for classified runtime items (SPEC §4):
 *   - critical : terminal/failure/cancel/permission — emitted directly via
 *                emitFn at flush; never dropped, never coalesced, never
 *                counted against maxQueue, always drained first.
 *   - decision : ambiguous items awaiting decideFn.
 *   - progress : redundant progress — coalesced by coalesceKey while an
 *                entry is pending (latest wins); eligible for drain after
 *                coalesceWindowMs from first arrival.
 *
 * Serial drain (maxInFlight = 1 — the gateway is a single local model).
 * decideFn failures convert to typed Fallback objects emitted via emitFn;
 * a decideFn that never resolves yields { code:'timeout' }.
 *
 * Pure module: no I/O, no config. All dependencies injected via opts.
 */

import { resolveConfigStage } from '../core/runtimeConfig.js';
import { selectResourcePolicy } from '../core/agentRuntime/resourcePolicy.js';

// G6 (DR-09): `decisionRuntime.resourcePolicy.stage` — absent/malformed →
// 'off'; 'shadow' consults selectResourcePolicy on submit and records a
// bounded receipt WITHOUT changing enqueue behavior. A policy throw or
// malformed decision deterministically falls back to the prior path.
const RESOURCE_FLAG = 'decisionRuntime.resourcePolicy.stage';
const RESOURCE_RECEIPT_CAP = 128;

// priority → eventClass for the resource consult. Scheduler-internal,
// fail-open: unknown priorities consult as 'progress' (the only coalescible
// class); malformed input still resolves emit downstream.
const EVENT_CLASS_BY_PRIORITY = Object.freeze({
  critical: 'terminal',
  progress: 'progress',
  decision: 'progress',
});

const DEFAULT_COALESCE_WINDOW_MS = 250;
const DEFAULT_MAX_QUEUE = 256;
const DEFAULT_DECISION_TIMEOUT_MS = 5000;

function fallback(code, item) {
  return { decidedBy: 'fallback', code, action: item?.action ?? 'ignore' };
}

export function createScheduler(opts = {}) {
  const decideFn = opts.decideFn ?? (async () => fallback('unavailable'));
  const emitFn = opts.emitFn ?? (() => {});
  const now = opts.now ?? (() => Date.now());
  const coalesceWindowMs = opts.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS;
  const maxQueue = opts.maxQueue ?? DEFAULT_MAX_QUEUE;
  const decisionTimeoutMs = opts.decisionTimeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS;
  // maxInFlight accepted for forward-compat; drain is serial regardless.
  void (opts.maxInFlight ?? 1);

  const resourceStage = () => resolveConfigStage(opts.config ?? null, RESOURCE_FLAG);
  const resourcePolicyFn = typeof opts.resourcePolicyFn === 'function'
    ? opts.resourcePolicyFn
    : selectResourcePolicy;
  const resourcesFn = typeof opts.resourcesFn === 'function'
    ? opts.resourcesFn
    : () => ({});
  const resourceReceipts = [];

  function recordResourceReceipt(entry) {
    if (resourceReceipts.length >= RESOURCE_RECEIPT_CAP) resourceReceipts.shift();
    resourceReceipts.push(Object.freeze(entry));
  }

  /**
   * Shadow consult: evaluate the resource policy for this submit and record
   * a bounded receipt. Never changes enqueue behavior; never throws.
   */
  function consultResourcePolicy(item) {
    let decision;
    let error;
    try {
      const resources = resourcesFn() ?? {};
      decision = resourcePolicyFn({
        cpuPressure: typeof resources.cpuPressure === 'string' ? resources.cpuPressure : 'normal',
        eventClass: EVENT_CLASS_BY_PRIORITY[item?.priority] ?? 'progress',
        queueDepth: boundedSize(),
      });
    } catch (err) {
      error = String(err?.message ?? err);
    }
    const valid = decision !== null && typeof decision === 'object'
      && (decision.action === 'emit' || decision.action === 'coalesce' || decision.action === 'defer');
    recordResourceReceipt({
      priority: item?.priority ?? null,
      stage: resourceStage(),
      decision: valid ? { action: decision.action, reason: decision.reason } : null,
      error: error ?? null,
    });
  }

  const critical = [];
  const decision = [];
  const progressPending = new Map(); // coalesceKey -> { item, firstArrival }
  const timers = new Set();
  let closed = false;
  let closedWith = 0;
  const counters = { submitted: 0, coalesced: 0, dropped: 0, deferred: 0, emitted: 0 };

  function boundedSize() {
    return decision.length + progressPending.size;
  }

  function submit(item) {
    if (closed || !item || typeof item !== 'object') {
      return { accepted: false, code: closed ? 'closed' : 'invalid' };
    }
    // G6 resource consult — shadow evaluates+records a bounded receipt;
    // enqueue below is always the prior path (throw/malformed → prior
    // behavior deterministically).
    if (resourceStage() !== 'off') {
      consultResourcePolicy(item);
    }
    if (item.priority === 'critical') {
      critical.push(item);
      counters.submitted++;
      return { accepted: true };
    }
    if (item.priority === 'progress' && item.coalesceKey) {
      const existing = progressPending.get(item.coalesceKey);
      if (existing) {
        existing.item = item; // latest wins
        counters.coalesced++;
        counters.submitted++;
        return { accepted: true };
      }
      if (boundedSize() >= maxQueue) {
        counters.dropped++;
        return { accepted: false, code: 'queue_full' };
      }
      progressPending.set(item.coalesceKey, { item, firstArrival: now() });
      counters.submitted++;
      return { accepted: true };
    }
    // decision tier (or progress without a key — cannot coalesce)
    if (boundedSize() >= maxQueue) {
      counters.dropped++;
      return { accepted: false, code: 'queue_full' };
    }
    decision.push(item);
    counters.submitted++;
    return { accepted: true };
  }

  function scheduleTimeout(ms) {
    let handle;
    const p = new Promise((resolve) => {
      handle = setTimeout(() => {
        timers.delete(handle);
        resolve('timeout');
      }, ms);
      if (typeof handle.unref === 'function') handle.unref();
    });
    timers.add(handle);
    return { promise: p, cancel: () => { clearTimeout(handle); timers.delete(handle); } };
  }

  async function decide(item) {
    const t = scheduleTimeout(decisionTimeoutMs);
    try {
      const result = await Promise.race([Promise.resolve().then(() => decideFn(item)), t.promise]);
      t.cancel();
      if (result === 'timeout') return fallback('timeout', item);
      if (result && result.decidedBy === 'fallback') return result;
      if (result === undefined || result === null) return fallback('invalid', item);
      return result;
    } catch {
      t.cancel();
      return fallback('invalid', item);
    }
  }

  async function flush() {
    const report = { processed: 0, emitted: 0, coalesced: 0, dropped: 0, deferred: 0 };
    if (closed) return report;

    while (critical.length) {
      const item = critical.shift();
      emitFn(item);
      counters.emitted++;
      report.processed++;
      report.emitted++;
    }
    while (decision.length) {
      const item = decision.shift();
      emitFn(await decide(item));
      counters.emitted++;
      report.processed++;
      report.emitted++;
    }
    const t = now();
    for (const [key, entry] of progressPending) {
      if (t - entry.firstArrival < coalesceWindowMs) {
        counters.deferred++;
        report.deferred++;
        continue;
      }
      progressPending.delete(key);
      emitFn(await decide(entry.item));
      counters.emitted++;
      report.processed++;
      report.emitted++;
    }
    return report;
  }

  function stats() {
    return {
      ...counters,
      pending: critical.length + decision.length + progressPending.size,
      closedWith,
      closed,
    };
  }

  async function close() {
    if (closed) return;
    closed = true;
    closedWith = critical.length + decision.length + progressPending.size;
    critical.length = 0;
    decision.length = 0;
    progressPending.clear();
    for (const h of timers) clearTimeout(h);
    timers.clear();
  }

  /** Bounded frozen receipts of shadow-stage resource-policy consults (G6). */
  function resourcePolicyReceipts() {
    return [...resourceReceipts];
  }

  return { submit, flush, stats, close, resourcePolicyReceipts };
}

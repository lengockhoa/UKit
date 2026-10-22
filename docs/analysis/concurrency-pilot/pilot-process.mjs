// Experiment-only adaptation of the preserved af10e887 supervisor draft.
// POSIX owned process groups; no API transport, scheduler or shipped runtime.
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { assessHostObservation } from './host-observation.mjs';
export const PILOT_THRESHOLDS = Object.freeze({ noncache: 600000, cacheRead: 4000000, cacheWrite: 200000 });
export function createPilotSupervisor({ cap, deadlineMs, termGraceMs = 3000, requireUsagePerJob = false, onEvent = null, thresholds = PILOT_THRESHOLDS } = {}) {
  if (![2, 4].includes(cap) || !(deadlineMs > 0)) throw Error('pilot requires cap 2/4 and positive deadline');
  let started = null, timer, active = 0, mainActive = 0, peak = 0, admissionOpen = true, closeReason = null, stopPromise = null;
  const events = [], queue = [], inflight = new Map(), ids = new Set(), usage = new Map();
  const emit = (event, extra = {}) => {
    const e = { seq: events.length + 1, event, ts: new Date().toISOString(), tMs: started === null ? null : performance.now() - started, active, mainActive, ...extra };
    events.push(e);
    try { onEvent?.(e); } catch (error) {
      // Evidence sink failure must not interrupt cleanup or release slots early.
      if (admissionOpen) queueMicrotask(() => { void stop(`event-sink-error:${error.message}`); });
    }
    return e;
  };
  const totals = () => {
    if (!usage.size) return { input: null, output: null, noncache: null, cacheRead: null, cacheWrite: null };
    const sum = (key) => [...usage.values()].reduce((n, u) => n + u[key], 0);
    const input = sum('input_tokens'), output = sum('output_tokens');
    return { input, output, noncache: input + output, cacheRead: sum('cache_read_input_tokens'), cacheWrite: sum('cache_creation_input_tokens') };
  };
  function start() {
    if (started !== null) return;
    started = performance.now(); emit('start', { cap, deadlineMs });
    timer = setTimeout(() => { emit('deadline_expired'); void stop('deadline'); }, deadlineMs);
  }
  function signal(h, sig, reason) {
    if (!h.pgid || h.pgid <= 1) return;
    let sent = false;
    try { process.kill(-h.pgid, sig); sent = true; } catch (e) { if (e.code !== 'ESRCH') emit('signal_error', { id: h.job.id, error: e.code }); }
    emit('signal', { id: h.job.id, role: h.job.role, pgid: h.pgid, signal: sig, sent, target: 'owned-process-group', reason });
  }
  function terminate(h, reason) {
    if (h.terminating) return;
    h.terminating = true; signal(h, 'SIGTERM', reason);
    h.killTimer = setTimeout(() => signal(h, 'SIGKILL', 'grace-expired'), termGraceMs);
  }
  function stop(reason = 'manual') {
    start();
    if (stopPromise) return stopPromise;
    admissionOpen = false; closeReason ??= reason; clearTimeout(timer);
    emit('dispatch_closed', { reason: closeReason });
    for (const q of queue.splice(0)) q.resolve({ id: q.job.id, role: q.job.role, dispatched: false, reason: closeReason });
    const targets = [...inflight.values()];
    for (const h of targets) terminate(h, reason);
    stopPromise = Promise.all(targets.map((h) => h.done)).then(() => { emit('stopped'); });
    return stopPromise;
  }
  function observe(h, event) {
    h.records.push(event);
    if (event.type === 'system' && event.subtype === 'init' && h.job.allowedTools) {
      const safe = Array.isArray(event.tools) && event.tools.every((t) => h.job.allowedTools.includes(t)) && Array.isArray(event.mcp_servers) && event.mcp_servers.length === 0 && event.model === h.job.expectedModel;
      emit('init_validation', { id: h.job.id, safe, model: event.model, tools: event.tools });
      if (!safe) void stop(`invalid-init:${h.job.id}`);
    }
    if (event.type === 'result') {
      const a = assessHostObservation(h.records);
      if (a.aggregateUsage && !usage.has(h.job.id)) {
        usage.set(h.job.id, a.aggregateUsage); emit('usage_final', { id: h.job.id, usage: a.aggregateUsage, source: 'final-result-only' });
        const t = totals();
        if (Object.entries(thresholds).some(([k, v]) => t[k] !== null && t[k] >= v)) void stop(`threshold:${h.job.id}`);
      } else if (requireUsagePerJob) void stop(`usage-missing:${h.job.id}`);
    }
  }
  function pump() {
    while (admissionOpen && queue.length && active < cap) launch(queue.shift());
  }
  function launch(q) {
    const { job, resolve } = q;
    if (!admissionOpen) { resolve({ id: job.id, dispatched: false, reason: closeReason }); return; }
    if (performance.now() - started >= deadlineMs) { queue.unshift(q); void stop('deadline'); return; }
    if (job.role === 'main') mainActive++; else { active++; peak = Math.max(peak, active); }
    const at = performance.now();
    let child;
    try { child = spawn(job.command, job.args ?? [], { cwd: job.cwd, env: job.env ?? process.env, detached: true, stdio: ['pipe','pipe','pipe'] }); }
    catch (e) {
      if (job.role === 'main') mainActive--; else active--;
      emit('spawn_error', { id: job.id, error: String(e) });
      if (requireUsagePerJob) void stop(`usage-missing:${job.id}`);
      resolve({ id: job.id, dispatched: true, code: null, error: String(e) }); pump(); return;
    }
    let finish;
    const h = { job, child, pgid: child.pid, records: [], done: new Promise((r) => { finish = r; }) };
    inflight.set(job.id, h);
    const chunks = [], stderr = [], decoder = new StringDecoder('utf8');
    let pending = '', bytes = 0, error = null;
    function lines(text, flush = false) {
      pending += text;
      const rows = pending.split('\n'); pending = rows.pop();
      if (flush && pending) { rows.push(pending); pending = ''; }
      for (const line of rows) { try { observe(h, JSON.parse(line)); } catch (e) { if (e instanceof SyntaxError) continue; throw e; } }
    }
    child.stdout.on('data', (b) => {
      bytes += b.length; chunks.push(b); lines(decoder.write(b));
      if (bytes > 32 * 1024 * 1024) void stop(`output-limit:${job.id}`);
    });
    child.stderr.on('data', (b) => stderr.push(b));
    child.stdin.on('error', (e) => { error ??= e.message; });
    child.stdin.end(job.stdin ?? '');
    child.on('error', (e) => { error = e.code ?? e.message; emit('spawn_error', { id: job.id, error }); });
    child.on('exit', (code, sig) => {
      emit('exit', { id: job.id, code, signal: sig });
      // If descendants hold inherited pipes, terminate the owned group, not the slot.
      h.exitTimer = setTimeout(() => terminate(h, 'descendants-after-exit'), 50);
    });
    child.on('close', async (code, sig) => {
      lines(decoder.end(), true);
      clearTimeout(h.exitTimer);
      // A descendant can close stdio and remain alive. Kill remaining owned group.
      if (h.pgid > 1) {
        try {
          process.kill(-h.pgid, 0); signal(h, 'SIGKILL', 'remaining-descendants');
          const until = performance.now() + 2000;
          let gone = false;
          while (performance.now() < until) {
            try { process.kill(-h.pgid, 0); } catch (e) { if (e.code === 'ESRCH') { gone = true; break; } }
            await new Promise((r) => setTimeout(r, 10));
          }
          if (!gone) { emit('group_cleanup_unknown', { id: job.id, pgid: h.pgid }); void stop(`cleanup-unknown:${job.id}`); }
        } catch {}
      }
      clearTimeout(h.killTimer);
      if (requireUsagePerJob && (!assessHostObservation(h.records).ready || !usage.has(job.id))) {
        emit('usage_missing', { id: job.id, usage: 'UNKNOWN' }); void stop(`usage-missing:${job.id}`);
      }
      clearTimeout(h.killTimer); // stop-on-missing may have scheduled it for this closed handle
      inflight.delete(job.id);
      if (job.role === 'main') mainActive--; else active--;
      const result = { id: job.id, role: job.role, dispatched: true, pid: child.pid, pgid: h.pgid, code, signal: sig, error, durationMs: performance.now() - at, stdout: Buffer.concat(chunks).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') };
      emit('close', { id: job.id, role: job.role, pid: child.pid, pgid: h.pgid, code, signal: sig, durationMs: result.durationMs });
      finish(result); resolve(result); pump();
    });
    emit('spawn', { id: job.id, role: job.role, pid: child.pid, pgid: h.pgid });
  }
  function submit(job) {
    start();
    if (!job || typeof job.id !== 'string' || typeof job.command !== 'string') return Promise.reject(Error('job requires id and command'));
    if (ids.has(job.id)) return Promise.reject(Error(`duplicate job: ${job.id}`));
    ids.add(job.id);
    if (!admissionOpen) return Promise.resolve({ id: job.id, dispatched: false, reason: closeReason });
    return new Promise((resolve) => {
      const q = { job: { role: 'implementation', ...job }, resolve };
      if (q.job.role === 'main') launch(q); else { queue.push(q); pump(); }
    });
  }
  return { start, submit, stop, getUsage: totals, events, ndjson: () => events.map(JSON.stringify).join('\n'), get state() { return { admissionOpen, active, mainActive, peak, closeReason, inflight: inflight.size, stopped: !!stopPromise }; } };
}

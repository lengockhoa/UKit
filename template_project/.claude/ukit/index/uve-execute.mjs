// The caller's side of the native `execute` op. The native program starts, limits, cancels, repeats and ends the batches; this
// module only translates: asked for a process it names the program and its arguments (they come from the framework adapter), told
// that one ended it answers with what the framework's report says. Nothing here decides what runs, for how long or how often.
import os from 'node:os';
import { getNativeCapabilities, openNativeSession } from './lib/native.mjs';
import { killProcessTree } from './uve-worker-hygiene.mjs';

const CANCEL_LIMIT_MS = 15_000; // the program stops a tree within its own grace; past this the program itself is stuck
const LATE_MS = 30_000;
const SIGNAL_NAME = Object.fromEntries(Object.entries(os.constants.signals).reverse().map(([name, n]) => [n, name]));

/** Can the resolved native program run batches? Never throws; `ours` is the engine's own trust decision. */
export async function executorReady({ ours, env = process.env, nativeDir } = {}) {
  if (!ours) return { native: false, reason: 'not-delivered-with-this-engine' };
  const list = await getNativeCapabilities({ env, ...(nativeDir ? { nativeDir } : {}) }).catch(() => []);
  return list.includes('execute') ? { native: true, reason: null } : { native: false, reason: list.length ? 'op-not-supported' : 'not-available' };
}

const commandOf = (id, s) => {
  const [cmd, ...args] = [...(s.wrap ? [s.wrap.cmd, s.wrap.flag] : []), ...(s.guard ?? []), s.cmd, ...s.args];
  return { type: 'command', id, cmd, args: args.map(String), cwd: s.cwd, env: Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, v === undefined ? null : String(v)])),
    log: s.logFile, timeoutMs: Math.ceil(s.timeoutMs), fileLimitMs: s.fileTimeoutMs ? Math.ceil(s.fileTimeoutMs) : null, events: s.eventsFile ?? null, scratch: s.scratch ?? null };
};
// The same shape the JavaScript path gives a finished process.
const procOf = (f, events) => ({
  code: f.code ?? null, signal: f.signal == null ? null : SIGNAL_NAME[f.signal] ?? `SIG${f.signal}`, error: f.error ?? null, timedOut: f.timedOut === true, events,
  ...(f.overdue ? { overdue: f.overdue } : {}), ...(f.cancelled ? { cancelled: true } : {}), ...(f.asked ? { acks: ['cancel-received', ...(f.treeGone ? ['tree-cleaned'] : [])] } : {}),
});

/**
 * One session. `prepare(need)` returns `{report}` when no process is to run, else `{spec, finish(proc) → report}`.
 * Resolves `{ok: true, limits, ...final}` or `{ok: false, reason, started}`; `started` = a process had been started, so the
 * run may not simply be repeated another way.
 */
export function execute(request, { prepare, onFrame = () => {}, signal = null, candidateId = 'adhoc', env = process.env, nativeDir } = {}) {
  return new Promise((resolve) => {
    const live = new Map(); let started = false; let limits = null; let late = null; let failure = null;
    const session = openNativeSession('execute', request, { candidateId, env, ...(nativeDir ? { nativeDir } : {}), onFrame: (f) => { try { take(f); } catch (e) { failure ??= e; session.kill(); } } });
    const cancel = () => { session.send({ type: 'cancel' }); late ??= setTimeout(() => session.kill(), CANCEL_LIMIT_MS); };
    const end = (id, proc) => { const p = live.get(id); live.delete(id); clearTimeout(p.timer); return p.finish(proc); };
    function take(f) {
      const p = live.get(f.id);
      if (f.event === 'limits') limits = { parallel: f.parallel, workers: f.workers, enclosingJob: f.enclosingJob };
      else if (f.event === 'need') {
        const next = prepare(f);
        if (next.report) { session.send({ type: 'report', id: f.id, ...next.report }); return; }
        live.set(f.id, { ...next, seen: [], pid: null, timer: null });
        session.send(commandOf(f.id, next.spec));
      } else if (f.event === 'started') {
        started = true; p.pid = f.pid;
        p.timer = setTimeout(() => session.kill(), Math.min(p.spec.timeoutMs + LATE_MS, 2 ** 31 - 1));
      } else if (f.event === 'events') { p.seen.push(...f.list); p.spec.onEvents?.(f.list); }
      else if (f.event === 'ended') session.send({ type: 'report', id: f.id, ...end(f.id, procOf(f, p.seen)) });
      else onFrame(f);
    }
    if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel, { once: true });
    session.done.then((r) => {
      clearTimeout(late); signal?.removeEventListener('abort', cancel);
      const reason = failure ? String(failure.message ?? failure) : r.reason;
      // Whatever the program left running when it died has no controller any more.
      for (const [id, p] of [...live]) {
        if (p.pid) killProcessTree(p.pid);
        clearTimeout(p.timer);
        if (started) try { end(id, { code: null, signal: null, error: `the native program ended during the batch (${reason})`, timedOut: false, events: p.seen }); } catch { live.delete(id); }
      }
      resolve(r.ok && !failure ? { ok: true, limits, ...r.payload } : { ok: false, reason, started, limits });
    });
  });
}

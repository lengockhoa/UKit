import os from 'node:os';

// Dependency-aware scheduler for the release verifier (UVE §16). The canonical phase list and
// order stay in release-steps.mjs (publish-guard binds result.json to it); this module only decides
// WHEN each phase may start. Edges are declared by label prefix so reordering releaseSteps cannot
// silently detach them.
//
// Isolation audit (why heavy phases may overlap):
//  - Artifact smoke / core batches / handoff lane: every test uses its own mkdtemp dirs, npm cache
//    dir and ephemeral ports (listen(0)); handoff runs in a disposable project copy, with isolated HOME.
//  - Pack dry-run: only phase using the shared npmCacheDir (artifact tests use private caches).
//  - vitest 2.1 never reads/writes a shared results cache (see vitest.config.js), so parallel
//    vitest processes do not share state.
//  - Handoff lane copies the checkout at start-up; to avoid copying while another phase writes into
//    the tree, it has the top priority (starts in the first heavy wave) and the cheap stage has
//    finished by then (edge: every heavy phase waits for the cheap stage, except the off-critical-path
//    Test design audit, which still gates PASS).
//  - Test design audit shells out to git (read only) - independent.
// Cheap repo-wide gates: listed in the order they are meant to start (fastest feedback first).
const CHEAP_PREFIXES = [
  'Test design audit', 'Security check', 'Dead-code check', 'Rendered instructions', 'Live documentation preflight', 'Skill audit', 'Doc contracts', 'Consistency suite',
];
// Fail-first: core batch 1 (index tie-break, first among "Core test suite") holds all hot files and starts in the first heavy wave.
// Longest-first among ready heavy phases (measured 5.0.14: batches 165-259 s, handoff 131 s, ...).
const PRIORITY_PREFIXES = [
  'Handoff isolated lane', 'Core test suite', 'Artifact smoke', 'Local package dry-run',
];

// Cheap phases that heavy phases do NOT wait for (read-only git/AST work, ~60 s before the 5.1.5 narrowing):
// they still run, still gate PASS and still fail the verify; only the start dependency is dropped.
const OFF_CRITICAL_PATH_PREFIXES = ['Test design audit', 'Security check']; // the second waits for the network

export function buildEdges(steps) {
  const cheap = steps.map((s, i) => (CHEAP_PREFIXES.some((p) => s.label.startsWith(p)) && !OFF_CRITICAL_PATH_PREFIXES.some((p) => s.label.startsWith(p)) ? i : -1)).filter((i) => i >= 0);
  return steps.map((st, i) => (isCheap(st) ? [] : cheap.slice()));
}

export const isCheap = (step) => CHEAP_PREFIXES.some((p) => step.label.startsWith(p));
export const DEFAULT_HEAVY_CAP = 2; // measured: 4 concurrent heavy vitest suites oversubscribe the CPU and hit the step deadline

// Heavy-phase cap: min(2, overall cap) by default; an explicit UKIT_VERIFY_CONCURRENCY overrides it (1 = serial).
export function heavyConcurrency({ env = process.env, cap }) {
  const forced = Number(env.UKIT_VERIFY_CONCURRENCY);
  if (Number.isInteger(forced) && forced >= 1) return Math.min(forced, 16);
  return Math.min(DEFAULT_HEAVY_CAP, cap);
}

// Adaptive heavy cap (re-evaluated before each heavy start): 2 by default, 3 only when the machine is clearly idle
// (>= 8 cores, load per core < IDLE_PER_CORE, plenty of free RAM); stepped down to 1 under load or memory pressure.
// Never kills a running phase - it only gates new starts. Measured: 4 concurrent heavy suites oversubscribe.
// The load signal is EXTERNAL load: loadavg also counts the verifier's own running heavy phases (each vitest
// phase runs up to OWN_LOAD_PER_HEAVY workers), so their share is discounted. Without that, one running phase
// pushed loadavg past the step-down threshold and the verifier throttled itself to serial (5.1.5: the handoff
// lane ran alone for 108 s before any core batch could start).
export const OWN_LOAD_PER_HEAVY = 3;
// 3 heavy lanes while external load stays under 0.6/core (was 0.35). Measured 5.1.7 on 10 cores: the 0.35 threshold
// stepped batches 3-5 down to 2 lanes (491.5 s); forced 3 lanes passed in 382.7 s with batches only ~10% slower.
export const IDLE_PER_CORE = 0.6;
// Cheap gates (vitest/node, a few seconds) weigh less than a heavy lane.
export const OWN_LOAD_PER_CHEAP = 2;
const LOADAVG_TAU_MS = 60_000; // loadavg1 is an exponential moving average with a ~60 s time constant

// loadavg1 LAGS: after a phase ends its load keeps counting for ~a minute, while `runningHeavy` drops at once.
// Discounting only the instantaneous count therefore left a finished phase's load in the "external" share
// (5.2.3: heavy starts waited ~30 s after the cheap stage and again after the handoff lane ended, 14.6 s ->
// 45 s and 202 s -> 233 s). The tracker keeps the same moving average of the verifier's OWN load, so the
// discount decays exactly like loadavg does. `now` is injectable for tests.
export function createOwnLoadTracker({ now = Date.now, tauMs = LOADAVG_TAU_MS } = {}) {
  let ema = 0; let instant = 0; let at = now();
  const advance = () => { const t = now(); const dt = Math.max(0, t - at); ema = instant + (ema - instant) * Math.exp(-dt / tauMs); at = t; };
  return {
    set(heavy, cheap) { advance(); instant = Math.max(0, heavy) * OWN_LOAD_PER_HEAVY + Math.max(0, cheap) * OWN_LOAD_PER_CHEAP; },
    value() { advance(); return ema; },
  };
}

// Independent CPU and RAM limits for heavy jobs: each resource yields its own cap and the admitted count is the
// tighter of the two, so memory pressure cannot be masked by an idle CPU (or the reverse).
export function heavyCapLimits({ cpus = os.cpus().length, freeMemMb = null, externalLoad = 0 } = {}) {
  const perCore = cpus > 0 ? Math.max(0, externalLoad) / cpus : 0;
  let cpu = DEFAULT_HEAVY_CAP;
  if (cpus >= 8 && perCore < IDLE_PER_CORE) cpu = 3;
  if (perCore > 0.9) cpu = 1;
  let ram = 3;
  if (freeMemMb != null) ram = freeMemMb < 2500 ? 1 : freeMemMb >= 6000 ? 3 : DEFAULT_HEAVY_CAP;
  return { cpu, ram };
}

export function adaptiveHeavyCap({ env = process.env, cap, cpus = os.cpus().length, freeMemMb = null, loadavg1 = os.loadavg()[0], runningHeavy = 0, ownLoad = null } = {}) {
  const forced = Number(env.UKIT_VERIFY_CONCURRENCY);
  if (Number.isInteger(forced) && forced >= 1) return Math.min(forced, 16);
  const own = Number.isFinite(ownLoad) ? Math.max(0, ownLoad) : Math.max(0, runningHeavy) * OWN_LOAD_PER_HEAVY;
  const externalLoad = Math.max(0, loadavg1 - own);
  const lim = heavyCapLimits({ cpus, freeMemMb, externalLoad });
  const n = Math.min(lim.cpu, lim.ram);
  return Math.max(1, Math.min(n, cap));
}

export function priorityOf(step) {
  const i = PRIORITY_PREFIXES.findIndex((p) => step.label.startsWith(p));
  if (i !== -1) return PRIORITY_PREFIXES.length - i; // cheap stage first (edges); heavy longest-first
  const c = CHEAP_PREFIXES.findIndex((p) => step.label.startsWith(p));
  return c === -1 ? -2 : -1 - c / 100; // cheap stage: declared order (earlier = higher)
}

export function defaultConcurrency({ env = process.env, cpus = os.cpus().length, freeMemMb = null } = {}) {
  const forced = Number(env.UKIT_VERIFY_CONCURRENCY);
  if (Number.isInteger(forced) && forced >= 1) return Math.min(forced, 16);
  const byCpu = Math.floor(cpus / 2);
  const byMem = freeMemMb == null ? Infinity : Math.floor(freeMemMb / 1500);
  return Math.max(1, Math.min(4, byCpu, byMem));
}

// execute(index, signal) -> Promise<boolean ok>. First failure stops scheduling and aborts running
// phases via signal; phases never started are reported in `skipped` (the caller must never PASS).
// collectAll: nothing is aborted or left unscheduled after a failure; a dependency is satisfied once it
// has finished (passed OR failed) so every phase runs and every failure is reported. `failed` is the
// first failure, `failedAll` lists them all.
export async function runDag({ steps, edges = buildEdges(steps), cap, heavyCap = cap, execute, canStart = () => true, pollMs = 1000, collectAll = false, now = Date.now }) {
  const state = steps.map(() => 'pending'); // pending | running | passed | failed
  const controller = new AbortController();
  let failed = null;
  const failedAll = [];
  const stopped = () => failed !== null && !collectAll;
  const depDone = (d) => state[d] === 'passed' || (collectAll && state[d] === 'failed');
  let running = 0;
  let runningHeavy = 0;
  const order = [];
  const ownLoad = createOwnLoadTracker({ now });
  let runningCheap = 0;
  let capRecheck = null; // one pending re-check while a ready heavy phase is held back only by the adaptive cap
  await new Promise((resolve) => {
    const pump = () => {
      if (capRecheck) { clearTimeout(capRecheck); capRecheck = null; }
      let heldByCap = false;
      if (!stopped()) {
        const ready = steps.map((_, i) => i)
          .filter((i) => state[i] === 'pending' && edges[i].every(depDone))
          .sort((a, b) => priorityOf(steps[b]) - priorityOf(steps[a]) || a - b);
        for (const i of ready) {
          const heavy = !isCheap(steps[i]);
          if (running >= cap) break;
          if (heavy && runningHeavy >= (typeof heavyCap === 'function' ? heavyCap({ runningHeavy, ownLoad: ownLoad.value() }) : heavyCap)) { heldByCap = heldByCap || typeof heavyCap === 'function'; continue; }
          if (running > 0 && !canStart()) { setTimeout(pump, pollMs).unref?.(); break; }
          state[i] = 'running'; running += 1; if (heavy) runningHeavy += 1; else runningCheap += 1; ownLoad.set(runningHeavy, runningCheap); order.push(i);
          Promise.resolve().then(() => execute(i, controller.signal)).catch(() => false).then((ok) => {
            running -= 1; if (heavy) runningHeavy -= 1; else runningCheap -= 1; ownLoad.set(runningHeavy, runningCheap);
            state[i] = ok ? 'passed' : 'failed';
            if (!ok) { failedAll.push(i); if (failed === null) { failed = i; if (!collectAll) controller.abort(); } }
            pump();
          });
        }
      }
      // A function cap can rise while phases run (load drops): re-check instead of waiting for the next finish.
      if (heldByCap && running > 0 && !stopped()) { capRecheck = setTimeout(pump, Math.max(pollMs, 1) * 3); capRecheck.unref?.(); }
      if (running === 0 && (stopped() || state.every((s) => s === 'passed' || s === 'failed'))) resolve();
    };
    pump();
  });
  const skipped = steps.map((_, i) => i).filter((i) => state[i] === 'pending');
  return { failed, failedAll, skipped, order, state };
}

// Phases of an earlier, unfinished run that stand for this one (verify-release.mjs --resume <result.json>): a failed phase does not
// make the others run again. Only a phase that passed natively on these exact bytes, with the same command, toolchain, installed
// dependencies and settings, and less than a day ago. What looks outside the tree is always asked again.
const ALWAYS_AGAIN = ['Test design audit', 'Security check']; // git tags; the advisory service
export const CARRY_MAX_AGE_MS = 24 * 3600 * 1000;
const SAME = ['node', 'platform', 'arch', 'osRelease', 'gitHead', 'installed'];
export function carriedPhases({ steps, previous, candidate, invocation, coreDone = () => false, now = Date.now() }) {
  const none = (reason) => ({ phases: steps.map(() => null), reason });
  if (!Array.isArray(previous?.phases)) return none('the earlier run has no phase records');
  if (previous.result === 'passed') return none('the earlier run already passed');
  if (previous.candidate !== candidate) return none('the files changed since the earlier run');
  const was = previous.invocation ?? {}; const other = SAME.find((k) => !was[k] || was[k] !== invocation[k]);
  if (other) return none(`${other} is not the same as in the earlier run`);
  if (JSON.stringify(was.config ?? null) !== JSON.stringify(invocation.config)) return none('the verifier settings are not the same as in the earlier run');
  const phases = steps.map((s) => {
    const p = previous.phases.find((x) => x?.label === s.label); const age = now - Date.parse(p?.finishedAt);
    const ok = p && !ALWAYS_AGAIN.some((x) => s.label.startsWith(x)) && p.nativeExitCode === 0 && p.terminationReason === 'native-exit' && !p.signal && age >= 0 && age < CARRY_MAX_AGE_MS
      && p.command === s.command && JSON.stringify(p.args) === JSON.stringify(s.args) && [p.candidate, p.candidateBefore, p.candidateAfter].every((c) => c === candidate);
    return ok ? p : null;
  });
  // The core lanes share one work queue: one lane's pass says nothing about the files another lane had taken.
  const core = steps.map((s, i) => (s.label.startsWith('Core test suite') ? i : -1)).filter((i) => i >= 0);
  // Core tests that ran on GitHub do not stand for the ones this run was asked to make here, nor the other way round.
  if (was.coreTests !== invocation.coreTests || !core.every((i) => phases[i]) || !coreDone(phases[core[0]]?.carriedFrom ?? null)) for (const i of core) phases[i] = null;
  return { phases, reason: null };
}

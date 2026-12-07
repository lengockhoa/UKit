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
//    finished by then (edge: every heavy phase waits for the whole cheap stage).
//  - Test design audit shells out to git (read only) - independent.
const CHEAP_PREFIXES = [
  'Rendered instructions', 'Live documentation preflight', 'Skill audit', 'Consistency suite', 'Doc contracts',
];
// Longest-first among ready heavy phases (measured 5.0.14: batches 165-259 s, handoff 131 s, ...).
const PRIORITY_PREFIXES = [
  'Handoff isolated lane', 'Core test suite', 'Artifact smoke', 'Test design audit', 'Local package dry-run',
];

export function buildEdges(steps) {
  const cheap = steps.map((s, i) => (CHEAP_PREFIXES.some((p) => s.label.startsWith(p)) ? i : -1)).filter((i) => i >= 0);
  return steps.map((_, i) => (cheap.includes(i) ? [] : cheap.slice()));
}

export const isCheap = (step) => CHEAP_PREFIXES.some((p) => step.label.startsWith(p));
export const DEFAULT_HEAVY_CAP = 2; // measured: 4 concurrent heavy vitest suites oversubscribe the CPU and hit the step deadline

// Heavy-phase cap: min(2, overall cap) by default; an explicit UKIT_VERIFY_CONCURRENCY overrides it (1 = serial).
export function heavyConcurrency({ env = process.env, cap }) {
  const forced = Number(env.UKIT_VERIFY_CONCURRENCY);
  if (Number.isInteger(forced) && forced >= 1) return Math.min(forced, 16);
  return Math.min(DEFAULT_HEAVY_CAP, cap);
}

export function priorityOf(step) {
  const i = PRIORITY_PREFIXES.findIndex((p) => step.label.startsWith(p));
  return i === -1 ? -1 : PRIORITY_PREFIXES.length - i; // cheap stage first (-1 < heavy) handled by edges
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
export async function runDag({ steps, edges = buildEdges(steps), cap, heavyCap = cap, execute, canStart = () => true, pollMs = 1000 }) {
  const state = steps.map(() => 'pending'); // pending | running | passed | failed
  const controller = new AbortController();
  let failed = null;
  let running = 0;
  let runningHeavy = 0;
  const order = [];
  await new Promise((resolve) => {
    const pump = () => {
      if (failed === null) {
        const ready = steps.map((_, i) => i)
          .filter((i) => state[i] === 'pending' && edges[i].every((d) => state[d] === 'passed'))
          .sort((a, b) => priorityOf(steps[b]) - priorityOf(steps[a]) || a - b);
        for (const i of ready) {
          const heavy = !isCheap(steps[i]);
          if (running >= cap) break;
          if (heavy && runningHeavy >= heavyCap) continue;
          if (running > 0 && !canStart()) { setTimeout(pump, pollMs).unref?.(); break; }
          state[i] = 'running'; running += 1; if (heavy) runningHeavy += 1; order.push(i);
          Promise.resolve().then(() => execute(i, controller.signal)).catch(() => false).then((ok) => {
            running -= 1; if (heavy) runningHeavy -= 1;
            state[i] = ok ? 'passed' : 'failed';
            if (!ok && failed === null) { failed = i; controller.abort(); }
            pump();
          });
        }
      }
      if (running === 0 && (failed !== null || state.every((s) => s === 'passed'))) resolve();
    };
    pump();
  });
  const skipped = steps.map((_, i) => i).filter((i) => state[i] === 'pending');
  return { failed, skipped, order, state };
}

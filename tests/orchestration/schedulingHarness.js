// Deterministic OFFLINE scheduling model: tests dispatch LOGIC only (slot filling, dependencies, file ownership,
// review/integration gates, cap). Durations are abstract ticks, not measured OMP/Claude Code time, so results are
// never a throughput benchmark of a real host.
//
// task: { id, kind: 'code'|'review'|'test'|'scout', dur, deps: [ids that must be ACCEPTED], files: [owned paths],
//         accepts?: id (a review task that, once finished, accepts that coding task), gate?: 'integration' }
// Policies: 'barrier' = take up to `cap` runnable tasks, start none until the whole batch finished (the
// handoff-implement/fullstack/review wording); 'rolling' = start a runnable task whenever a slot is free.
export function simulate(tasks, { cap, policy }) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const done = new Set(); const accepted = new Set(); const active = new Map(); // id -> finishTick
  const order = []; let now = 0; let maxActive = 0; let idleSlotTicksWithRunnable = 0;
  const owned = () => new Set([...active.keys()].flatMap((id) => byId.get(byId.get(id).id).files || []));
  const finished = (id) => done.has(id);
  const runnable = () => tasks.filter((t) => !done.has(t.id) && !active.has(t.id)
    && (t.deps || []).every((d) => (t.kind === 'review' && t.accepts === d ? finished(d) : accepted.has(d) || (byId.get(d)?.kind !== 'code' && finished(d))))
    && (t.gate !== 'integration' || tasks.filter((x) => x.kind === 'code').every((x) => accepted.has(x.id)))
    && !(t.files || []).some((f) => owned().has(f)));
  let batchOpen = true;
  while (done.size < tasks.length) {
    const startable = () => {
      const picked = []; const claimed = owned();
      for (const t of runnable()) {
        if (active.size + picked.length >= cap) break;
        if ((t.files || []).some((f) => claimed.has(f))) continue;
        (t.files || []).forEach((f) => claimed.add(f)); picked.push(t);
      }
      return picked;
    };
    if (policy === 'rolling' || (policy === 'barrier' && batchOpen && active.size === 0)) {
      for (const t of startable()) { active.set(t.id, now + t.dur); order.push({ id: t.id, start: now }); }
      if (policy === 'barrier') batchOpen = false;
    }
    if (active.size === 0) throw new Error(`deadlock at tick ${now}: nothing runnable, ${tasks.length - done.size} unfinished`);
    maxActive = Math.max(maxActive, active.size);
    const next = Math.min(...active.values());
    const free = cap - active.size;
    if (free > 0 && runnable().length > 0) idleSlotTicksWithRunnable += Math.min(free, runnable().length) * (next - now);
    now = next;
    for (const [id, end] of [...active]) {
      if (end !== now) continue;
      active.delete(id); done.add(id);
      const t = byId.get(id); if (t.accepts) accepted.add(t.accepts);
      if (t.kind !== 'code' && !t.accepts) accepted.add(id);
    }
    if (policy === 'barrier' && active.size === 0) batchOpen = true;
  }
  return { makespan: now, maxActive, idleSlotTicksWithRunnable, order };
}

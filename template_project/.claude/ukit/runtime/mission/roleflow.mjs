// V5-05 flexible team contribution: pure role-flow selection for BA / Tester / Implement / QC.
// selectRoleFlow(signals) -> {v, director, flow:[{role,status:'run'|'skip',reason,order,after[],reordered?,target?}], order[]}
//   signals: {trivial?, ambiguous?, newBehavior?, codeChange? (default true), testsChanged?, highRisk?, tdd?,
//             requestedRoles?: string[] (owner's explicit request is kept), maxWorkers?: number (root worker cap)}
// Only useful roles run; every skipped role records a reason. Order respects dependencies:
//   BA -> (Tester before Implement when tdd, else Tester alongside Implement) -> QC.
// The Director (main session) owns integration and canonical state; QC runs on the integrated candidate only,
// never on an individual worker output. No LLM call, no I/O: same input -> same output (all hosts).
export const ROLES = ['BA', 'Tester', 'Implement', 'QC'];
const CAP_DROP_ORDER = ['BA', 'Tester', 'QC', 'Implement']; // first dropped under a worker cap

export function selectRoleFlow(signals = {}) {
  const s = signals || {};
  const asked = new Set((Array.isArray(s.requestedRoles) ? s.requestedRoles : []).map((r) => ROLES.find((x) => x.toLowerCase() === String(r).toLowerCase())).filter(Boolean));
  const trivial = Boolean(s.trivial);
  const code = s.codeChange !== false;
  const decide = {
    BA: (!trivial && (s.ambiguous || s.newBehavior)) ? 'requirements ambiguous or new behavior' : (trivial ? 'trivial task' : 'requirements clear'),
    Tester: (!trivial && (s.testsChanged || s.highRisk || s.ambiguous || s.newBehavior)) ? (s.testsChanged ? 'tests added or changed' : s.highRisk ? 'high risk' : 'acceptance defined early') : (trivial ? 'trivial task' : 'no test change and low risk'),
    Implement: code ? 'code changes' : 'no code change',
    QC: trivial ? 'trivial task: Director verifies directly' : 'non-trivial: independent check of the integrated candidate',
  };
  const runs = { BA: Boolean(!trivial && (s.ambiguous || s.newBehavior)), Tester: Boolean(!trivial && (s.testsChanged || s.highRisk || s.ambiguous || s.newBehavior)), Implement: code, QC: !trivial };
  for (const r of asked) if (!runs[r]) { runs[r] = true; decide[r] = 'owner-requested'; }
  const cap = Number.isInteger(s.maxWorkers) && s.maxWorkers > 0 ? s.maxWorkers : Infinity;
  for (const r of CAP_DROP_ORDER) {
    if (ROLES.filter((x) => runs[x]).length <= cap) break;
    if (runs[r] && !asked.has(r)) { runs[r] = false; decide[r] = 'root worker cap'; }
  }
  const seq = ['BA', ...(s.tdd ? ['Tester', 'Implement'] : ['Implement', 'Tester']), 'QC'];
  const active = seq.filter((r) => runs[r]);
  const flow = seq.map((role) => {
    if (!runs[role]) return { role, status: 'skip', reason: decide[role], order: null, after: [] };
    const idx = active.indexOf(role);
    let after = [];
    if (role === 'QC') after = active.filter((r) => r !== 'QC');
    else if (role === 'Implement' && s.tdd && runs.Tester) after = ['Tester'];
    if (role !== 'BA' && runs.BA && !after.includes('BA')) after = ['BA', ...after];
    // #387: a role moved from its default slot (Implement before Tester) records why it was reordered.
    const reordered = s.tdd && runs.Tester && runs.Implement && (role === 'Tester' || role === 'Implement')
      ? (role === 'Tester' ? 'tdd: tests written before Implement' : 'tdd: implements against the Tester output') : null;
    return { role, status: 'run', reason: decide[role], order: idx + 1, after, ...(reordered ? { reordered } : {}), ...(role === 'QC' ? { target: 'integrated-candidate' } : {}) };
  });
  return {
    v: 1,
    director: { role: 'Director', owns: ['integration', 'canonical-state'], integratesBefore: 'QC' },
    flow: flow.sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || seq.indexOf(a.role) - seq.indexOf(b.role)),
    order: active,
  };
}

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// Re-validates a stored/passed flow (persistence boundary); returns null when it is not a flow.
export function sanitizeRoleFlow(rf) {
  if (!rf || !Array.isArray(rf.flow)) return null;
  const flow = rf.flow.filter((f) => f && ROLES.includes(f.role)).slice(0, 4).map((f) => ({
    role: f.role, status: f.status === 'run' ? 'run' : 'skip', reason: clip(f.reason, 120), order: Number.isInteger(f.order) ? f.order : null,
    after: (Array.isArray(f.after) ? f.after : []).filter((r) => ROLES.includes(r)),
    ...(f.reordered ? { reordered: clip(f.reordered, 120) } : {}),
    // QC checks the integrated candidate only: a stored flow never redirects it to one worker's output.
    ...(f.role === 'QC' && f.status === 'run' ? { target: 'integrated-candidate' } : {}),
  }));
  return { v: 1, director: { role: 'Director', owns: ['integration', 'canonical-state'], integratesBefore: 'QC' }, flow, order: flow.filter((f) => f.status === 'run').sort((a, b) => a.order - b.order).map((f) => f.role) };
}

export function renderRoleFlow(rf) {
  if (!rf?.flow?.length) return '';
  const run = rf.flow.filter((f) => f.status === 'run').sort((a, b) => a.order - b.order).map((f) => f.role === 'QC' ? 'QC(integrated candidate)' : f.role);
  const skip = rf.flow.filter((f) => f.status === 'skip').map((f) => `${f.role} (${f.reason})`);
  return `- roles: Director integrates; ${run.join(' > ') || 'none'}${skip.length ? `; skipped: ${skip.join(', ')}` : ''}`.slice(0, 300);
}

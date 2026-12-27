// handoff-task-scope.mjs — frozen RUN scope selection (pure, no fs). TaskScope:
// <KEY> = queue:<slug> | plan:<path> | repair:<KEY>; KEY = TASK-001 (legacy) |
// cycle-01/TASK-001 (ids restart per cycle). normalizeScopeCycle mirrors
// parseRunCycle/normalizeClaimCycle; context cycle = opts.cycle (archive) else RUN
// `Cycle:`. Exact cycle-NN/<id> wins; a bare id applies only while no other cycle
// qualified it (else include + reconcile). repair: qualified parent exact; a bare
// parent resolves in the CURRENT HOP's cycle (a qualified hop re-anchors context).
// Rows stay only when mapped into the frozen set (absent = legacy). Ids/slugs fold
// case; PLAN PATHS are case-sensitive always (A.md ≠ a.md; duplicates conflict).
// Unknown/malformed/conflicting/cyclic → include + diagnostic; status never read.

const SCOPE_QUEUE = /^ScopeQueue:(.*)$/i;
const SCOPE_PLANS = /^ScopePlans:(.*)$/i;
const TASK_SCOPE = /^TaskScope:(.*)$/i;
const MAPPING = /^(\S+)\s*=\s*(queue|plan|repair):(\S.*)$/i;
const IMPLICIT_REPAIR = /^(.+)-R\d+$/i;
const RUN_CYCLE_FIELD = /^Cycle:(.*)$/im;

const norm = (v) => String(v ?? '').trim().toLowerCase();

export function normalizeScopeCycle(value) {
  const m = String(value ?? '').trim().match(/^(?:cycle-)?(\d+)(?:\s+#.*)?$/i);
  return m ? `cycle-${m[1].padStart(2, '0')}` : null;
}

// `cycle-1/X` → `cycle-01/x`; a bare id stays literal.
function normScopeKey(raw) {
  const key = norm(raw);
  const m = key.match(/^(?:cycle-)?(\d+)\/(.+)$/);
  if (m) {
    const cyc = normalizeScopeCycle(`cycle-${m[1]}`);
    if (cyc) return `${cyc}/${m[2]}`;
  }
  return key;
}

function keyParts(key) {
  const i = key.indexOf('/');
  if (i <= 0) return { cycle: null, base: key };
  const cycle = normalizeScopeCycle(key.slice(0, i));
  return cycle ? { cycle, base: key.slice(i + 1) } : { cycle: null, base: key };
}

// null = legacy.
function setKey(value, fold) {
  const v = value.trim();
  if (!v) return null;
  if (v.toLowerCase() === 'none') return '';
  return [...new Set(v.split(',').map((x) => (fold ? norm(x) : x.trim())).filter(Boolean))].sort().join(',');
}

function readFrozenSet(lines, re, label, diag, fold) {
  const keys = [];
  for (const line of lines) {
    const m = line.match(re);
    if (m) keys.push(setKey(m[1], fold));
  }
  if (keys.length === 0) return null;
  if (new Set(keys).size > 1) {
    diag(`conflicting ${label} values (${keys.map((k) => k ?? 'legacy').join(' | ')}); treated as legacy, all rows included`);
    return null;
  }
  const key = keys[0];
  if (key === null) return null;
  return new Set(key === '' ? [] : key.split(','));
}

export function selectTaskScope(runText, rows, opts = {}) {
  const diags = new Set();
  const diag = (msg) => diags.add(msg);
  const lines = String(runText ?? '').split(/\r?\n/).map((l) => l.trim());

  const queueSet = readFrozenSet(lines, SCOPE_QUEUE, 'ScopeQueue', diag, true);
  const planSet = readFrozenSet(lines, SCOPE_PLANS, 'ScopePlans', diag, false);
  const anyScope = queueSet !== null || planSet !== null;
  const ctx = normalizeScopeCycle(opts?.cycle)
    ?? normalizeScopeCycle(String(runText ?? '').match(RUN_CYCLE_FIELD)?.[1] || '');

  const shown = new Map(
    rows.filter((r) => typeof r?.id === 'string' && r.id.trim()).map((r) => [norm(r.id), r.id.trim()]),
  );
  const writtenKeys = new Map();
  const label = (id) => shown.get(id) ?? writtenKeys.get(id) ?? id;

  const mappings = new Map();
  const qualifiedByBase = new Map();
  const conflicted = new Set();
  for (const line of lines) {
    const m = line.match(TASK_SCOPE);
    if (!m) continue;
    const mm = m[1].trim().match(MAPPING);
    if (!mm) {
      diag(`malformed TaskScope line ignored for reconciliation: "${line}"`);
      continue;
    }
    const key = normScopeKey(mm[1]);
    if (!writtenKeys.has(key)) writtenKeys.set(key, mm[1].trim());
    const kind = mm[2].toLowerCase();
    // repair values are KEYS; plan paths keep case.
    const value = kind === 'repair' ? normScopeKey(mm[3]) : kind === 'plan' ? mm[3].trim() : norm(mm[3]);
    const parts = keyParts(key);
    if (parts.cycle) {
      if (!qualifiedByBase.has(parts.base)) qualifiedByBase.set(parts.base, new Set());
      qualifiedByBase.get(parts.base).add(parts.cycle);
    }
    const prev = mappings.get(key);
    if (prev && (prev.kind !== kind || prev.value !== value)) {
      conflicted.add(key);
      diag(`conflicting TaskScope mapping for ${label(key)}; row included`);
      continue;
    }
    mappings.set(key, { kind, value });
  }

  const rowIds = new Set(
    rows.map((r) => (typeof r?.id === 'string' ? norm(r.id) : '')).filter(Boolean),
  );

  // id in `c` → { map, key } | { ambiguous, cycles } | { otherCycleOnly, cycles } | { none }.
  function resolve(id, c) {
    if (c) {
      const exact = mappings.get(`${c}/${id}`);
      if (exact) return { map: exact, key: `${c}/${id}` };
    }
    const unq = mappings.get(id);
    const cycles = qualifiedByBase.get(id);
    if (unq) {
      if (c && cycles && [...cycles].some((x) => x !== c)) {
        return { ambiguous: true, cycles: [...cycles].sort() };
      }
      return { map: unq, key: id };
    }
    if (cycles && cycles.size > 0) return { otherCycleOnly: true, cycles: [...cycles].sort() };
    return { none: true };
  }

  function decideId(id, trail, c) {
    if (trail.includes(id)) {
      diag(`repair cycle through ${label(id)}; rows included`);
      return true;
    }
    if (conflicted.has(id) || (c && conflicted.has(`${c}/${id}`))) return true;
    const r = resolve(id, c);
    if (r.map) {
      if (r.map.kind === 'queue') return queueSet === null || queueSet.has(r.map.value);
      if (r.map.kind === 'plan') return planSet === null || planSet.has(r.map.value);
      return decideKey(r.map.value, [...trail, id], c);
    }
    if (!anyScope) return true;
    if (r.ambiguous) {
      diag(`ambiguous TaskScope for ${label(id)}: unqualified mapping while cycle-qualified mappings exist for other cycle(s) (${r.cycles.join(', ')}); included for reconciliation`);
      return true;
    }
    if (r.otherCycleOnly) {
      diag(`row ${label(id)} is mapped only for other cycle(s) (${r.cycles.join(', ')}); included for reconciliation`);
      return true;
    }
    const m = id.match(IMPLICIT_REPAIR);
    if (m) {
      const base = norm(m[1]);
      const br = resolve(base, c);
      if (br.map || rowIds.has(base)) return decideId(base, [...trail, id], c);
    }
    diag(`unmapped row ${label(id)} under active scope; included for reconciliation`);
    return true;
  }

  // A qualified key re-anchors `c` down the chain.
  function decideKey(key, trail, c) {
    if (trail.includes(key)) {
      diag(`repair cycle through ${label(key)}; rows included`);
      return true;
    }
    if (conflicted.has(key)) return true;
    const parts = keyParts(key);
    const r = parts.cycle ? { map: mappings.get(key), key } : resolve(parts.base, c);
    if (r.map) {
      if (conflicted.has(r.key)) return true; // retain before membership
      if (r.map.kind === 'queue') return queueSet === null || queueSet.has(r.map.value);
      if (r.map.kind === 'plan') return planSet === null || planSet.has(r.map.value);
      return decideKey(r.map.value, [...trail, key], parts.cycle || c);
    }
    if (parts.cycle) {
      diag(`repair ${label(key)} has absent parent ${label(key)}; included for reconciliation`);
      return true;
    }
    if (!rowIds.has(parts.base) && !r.ambiguous && !r.otherCycleOnly) {
      diag(`repair ${label(parts.base)} has absent parent ${label(parts.base)}; included for reconciliation`);
      return true;
    }
    return decideId(parts.base, trail, c);
  }

  const selected = [];
  for (const row of rows) {
    const id = typeof row?.id === 'string' ? norm(row.id) : '';
    if (!id) {
      diag(`malformed row id ${JSON.stringify(row?.id ?? null)}; row included for reconciliation`);
      selected.push(row);
      continue;
    }
    if (decideId(id, [], ctx)) selected.push(row);
  }
  return { rows: selected, reconciliation: [...diags] };
}

// handoff-queue.mjs — pure handoff RUN-cursor / queued-blueprint / task-status helpers.
//
// Extracted unchanged from the retired stop-coordinator.mjs (UKit v4 removed the
// completion-blocking Stop subsystem). These helpers decide nothing about Stop:
// they parse RUN.md, classify queued blueprint packages and INDEX task statuses
// for the queue CLI (resumable-run.mjs) and the handoff executor.
import fs from 'node:fs/promises';
import path from 'node:path';

export function parseRunCursor(text) {
  // [ \t]* not \s*: an empty field must not read the next line as its value.
  const field = (name) => (String(text).match(new RegExp(`^${name}:[ \\t]*(.+)$`, 'm'))?.[1] || '').trim();
  return {
    command: field('Command'),
    goal: field('Goal'),
    phase: field('Phase'),
    cursor: field('Cursor'),
    next: field('Next'),
    exitPredicate: field('ExitPredicate'),
    goalScope: field('GoalScope').toLowerCase(),
    scopeQueue: field('ScopeQueue'),
    cycle: field('Cycle'),
  };
}

// Additive optional RUN field `Cycle:` (e.g. `cycle-02` or `02`) pins the archived cycle this
// run owns. Blank → null (legacy: every archived cycle counts). Normalised to `cycle-NN`.
function parseRunCycle(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const m = raw.match(/^(?:cycle-)?(\d+)$/i);
  return m ? `cycle-${m[1].padStart(2, '0')}` : `invalid:${raw}`;
}

// Frozen queue membership (optional RUN field `ScopeQueue:`). Comma-separated blueprint slugs
// the run agreed to consume. Absent/blank → null (legacy: every queued blueprint counts).
// `none` → empty set (nothing in scope). A blueprint queued later is NOT in the set and so
// never extends this run's scope.
export function parseScopeQueue(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (/^none$/i.test(raw)) return new Set();
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
}

// ─── Goal backlog beyond the active cycle ──────────────────────────────────
// A finalized cycle resets INDEX.md to a header-only table, so "empty INDEX" proves nothing
// about the GOAL. For a run-all goal (`GoalScope: run-all` in RUN.md) the authoritative
// remaining backlog is the set of queued blueprints that a cycle can still consume:
// docs/AI_HANDOFF/queued/<slug>/ — excluding `QueueIntent: deliberate-future` ones (separate
// backlog by contract) and blueprints already moved to archive/. Unreadable → null (unknown is
// never "nothing left").
// `scope` (optional Set from parseScopeQueue): when given, only the frozen slugs count, so a
// blueprint queued after the run froze its scope never extends that run. null = legacy, all count.
// Returns eligible pending slugs PLUS slugs whose queue metadata is invalid (fail closed: an
// unprovable stale/superseded claim is never "nothing left"). Unreadable backlog → null.
export async function pendingQueuedBlueprints(runRoot, scope = null) {
  const result = await classifyQueuedBlueprints(runRoot, { scope });
  if (!result.ok) return null;
  return [...result.eligiblePendingHandoffs, ...result.invalidOrBlockedHandoffs.map((x) => x.slug)].sort();
}

// ─── Queued blueprint lifecycle (stale / superseded detection) ─────────────
// A queued/<slug>/ package is classified from its HANDOFF.md header only; nothing is moved,
// archived or rewritten (read-only discovery). States:
//   pending           — no QueueIntent (legacy / mandatory overflow): consumable, counts.
//   deliberate-future — separate backlog, never counts (existing contract).
//   superseded|stale  — `QueueIntent: superseded|stale` + `QueueSupersededBy: <ref>[, <ref>...]`
//                       with VERIFIED provenance; excluded with a reason.
//   invalid           — malformed/unprovable metadata; counts as blocking with diagnostics.
// ACTIVE / BLOCKED / COMPLETED live in RUN.md + INDEX.md (the canonical lane) — a queued package
// has no parallel state machine. A package is never auto-marked stale or done: exclusion needs
// explicit owner/planner metadata AND evidence inside this project's docs/AI_HANDOFF/.
// Reference grammar (no paths, so no traversal and no cross-project evidence):
//   archive:cycle-NN — ARCHIVE/ (or legacy archive/) cycle with an 8-column INDEX snapshot in
//                      which EVERY task of the package is terminal and its task file archived;
//                      several archive refs may jointly cover a package split across cycles.
//   queue:<slug>     — the obligation moved to another blueprint (still queued, or consumed
//                      into ARCHIVE|archive/blueprints/<slug>); chains are followed, cycles and
//                      self-references are invalid.
const QUEUE_HEADER_CAP = 64 * 1024;
const QUEUE_INTENTS = new Set(['deliberate-future', 'stale', 'superseded']);
const QUEUE_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const QUEUE_REF_MAX = 8;
const QUEUE_CHAIN_MAX = 16;
const QUEUE_SCAN_BATCH = 32;

/** Parse the Queue* header of a HANDOFF.md. Pure. */
export function parseQueueHeader(text) {
  const values = new Map();
  const diagnostics = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = line.match(/^(QueueIntent|QueueSupersededBy|QueueOrder):[ \t]*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const raw = m[2].replace(/\s+#.*$/, '').trim();
    const value = key === 'queueintent' ? raw.toLowerCase() : raw;
    if (values.has(key) && values.get(key) !== value) diagnostics.push(`conflicting ${m[1]} lines`);
    else values.set(key, value);
  }
  const intentRaw = values.get('queueintent');
  // First token decides (the legacy matcher accepted `deliberate-future (note)` too).
  const intent = intentRaw === undefined ? null : (intentRaw.match(/^[A-Za-z-]+/)?.[0] || intentRaw).toLowerCase();
  const supersededBy = values.get('queuesupersededby') ?? null;
  const orderRaw = values.get('queueorder');
  const order = orderRaw !== undefined && /^\d{1,9}$/.test(orderRaw) ? Number(orderRaw) : null;
  if (intent !== null && !QUEUE_INTENTS.has(intent)) diagnostics.push(`unknown QueueIntent "${intentRaw.slice(0, 40)}"`);
  if (supersededBy !== null && intent !== 'stale' && intent !== 'superseded') {
    diagnostics.push('QueueSupersededBy requires QueueIntent: stale|superseded');
  }
  if ((intent === 'stale' || intent === 'superseded') && !supersededBy) {
    diagnostics.push(`QueueIntent: ${intent} requires QueueSupersededBy evidence (archive:cycle-NN or queue:<slug>)`);
  }
  return { intent, supersededBy, order, diagnostics };
}

/** Parse a QueueSupersededBy value into typed references. Pure. */
export function parseSupersessionRefs(value, selfSlug = '') {
  const diagnostics = [];
  const refs = [];
  const seen = new Set();
  const parts = String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) diagnostics.push('QueueSupersededBy is empty');
  if (parts.length > QUEUE_REF_MAX) diagnostics.push(`QueueSupersededBy lists more than ${QUEUE_REF_MAX} references`);
  for (const part of parts.slice(0, QUEUE_REF_MAX)) {
    const arch = part.match(/^archive:cycle-(\d{1,6})$/i);
    const queue = part.match(/^queue:(.+)$/i);
    if (arch) {
      const num = String(Number(arch[1]));
      if (!seen.has(`a:${num}`)) refs.push({ kind: 'archive', num, label: part });
      seen.add(`a:${num}`);
    } else if (queue && QUEUE_SLUG_RE.test(queue[1])) {
      if (queue[1] === selfSlug) diagnostics.push(`QueueSupersededBy references itself (${part})`);
      else if (!seen.has(`q:${queue[1]}`)) refs.push({ kind: 'queue', slug: queue[1], label: part });
      seen.add(`q:${queue[1]}`);
    } else {
      diagnostics.push(`unsupported QueueSupersededBy reference "${part.slice(0, 60)}" (expected archive:cycle-NN or queue:<slug>; paths are never accepted)`);
    }
  }
  const kinds = new Set(refs.map((r) => r.kind));
  if (kinds.size > 1) diagnostics.push('QueueSupersededBy mixes archive: and queue: references');
  if (refs.filter((r) => r.kind === 'queue').length > 1) diagnostics.push('QueueSupersededBy names more than one replacement blueprint');
  return { refs, diagnostics };
}

async function readHeadUtf8(file, cap) {
  const handle = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(cap);
    const { bytesRead } = await handle.read(buf, 0, cap, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

function insideDir(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Archive cycle directories keyed by numeric cycle, across ARCHIVE/ and legacy archive/
// (realpath de-duplicated, like evalFinalizedCycles). Unreadable → { ok:false }.
async function listArchiveCycles(aiRoot) {
  const byNum = new Map();
  const seen = new Set();
  for (const spelling of ['ARCHIVE', 'archive']) {
    const base = path.join(aiRoot, spelling);
    try {
      const real = await fs.realpath(base);
      if (seen.has(real)) continue;
      seen.add(real);
      for (const entry of await fs.readdir(base, { withFileTypes: true })) {
        const m = entry.name.match(/^cycle-(\d+)$/);
        if (!m) continue;
        const num = String(Number(m[1]));
        if (!byNum.has(num)) byNum.set(num, []);
        byNum.get(num).push({ name: entry.name, dir: path.join(base, entry.name), symlink: entry.isSymbolicLink() });
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') return { ok: false, byNum };
    }
  }
  return { ok: true, byNum };
}

// Load one archive cycle as supersession evidence. Fails closed (diagnostic) on anything a
// partial, foreign or tampered archive could produce.
async function loadArchiveEvidence(ctx, num) {
  const listing = await ctx.archiveListing();
  if (!listing.ok) return { diag: 'archive history unreadable' };
  const matches = listing.byNum.get(num) || [];
  if (matches.length === 0) return { diag: `archive cycle-${num} not found` };
  if (matches.length > 1) return { diag: `archive cycle-${num} is ambiguous (${matches.map((m) => m.name).join(', ')})` };
  const cycle = matches[0];
  if (cycle.symlink) return { diag: `archive ${cycle.name} is a symlink (evidence must live in this project)` };
  try {
    const real = await fs.realpath(cycle.dir);
    if (!insideDir(real, ctx.aiReal)) return { diag: `archive ${cycle.name} resolves outside docs/AI_HANDOFF` };
    const files = await fs.readdir(cycle.dir, { withFileTypes: true });
    const snap = files.find((f) => f.name === 'INDEX.md');
    if (!snap || !snap.isFile()) {
      return { diag: `archive ${cycle.name} has no INDEX snapshot regular file (a partial archive cannot prove the package)` };
    }
    const raw = await fs.readFile(path.join(cycle.dir, 'INDEX.md'), 'utf8');
    const header = raw.match(/^#\s*Archived INDEX snapshot \(cycle[- ]?(\d+)\)/im);
    if (header && String(Number(header[1])) !== num) {
      return { diag: `archive ${cycle.name} INDEX snapshot is labelled cycle ${header[1]}` };
    }
    const snapshot = parseIndexStatuses(raw);
    if (snapshot === null) return { diag: `archive ${cycle.name} INDEX snapshot malformed (expected ${INDEX_TASK_COLUMNS}-column rows)` };
    if (snapshot.size === 0) return { diag: `archive ${cycle.name} INDEX snapshot has no task rows` };
    const taskFiles = new Set(files.filter((f) => f.isFile() && /^TASK-[\w.-]+\.md$/i.test(f.name))
      .map((f) => f.name.replace(/\.md$/i, '').toUpperCase()));
    const ids = new Set([...snapshot.keys()].map(goalTaskId));
    const graph = buildSupersessionGraph(snapshot.entries.map((e) => ({ id: e.id, cls: classifyTaskStatus(e.status, e.id, ids), successors: e.successors })));
    const covers = (id) => {
      if (!taskFiles.has(id)) return false;
      const cls = classifyTaskStatus(snapshot.get(id) || '', id, ids);
      return cls === 'delivered' || (cls === 'cancelled-grounded' && groundedCancellationResolved(id, graph));
    };
    return { name: cycle.name, covers };
  } catch {
    return { diag: `archive ${cycle.name} unreadable` };
  }
}

// Task ids a package owns: tasks/TASK-*.md files plus TASK rows of its draft INDEX.md.
async function packageTaskIds(pkgDir) {
  const ids = new Set();
  try {
    for (const f of await fs.readdir(path.join(pkgDir, 'tasks'), { withFileTypes: true })) {
      if (f.isFile() && /^TASK-[\w.-]+\.md$/i.test(f.name)) ids.add(f.name.replace(/\.md$/i, '').toUpperCase());
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') return null;
  }
  try {
    const idx = await readHeadUtf8(path.join(pkgDir, 'INDEX.md'), QUEUE_HEADER_CAP * 4);
    for (const m of idx.matchAll(/^\|\s*(TASK-[\w.-]+)\s*\|/gim)) ids.add(m[1].toUpperCase());
  } catch (error) {
    if (error?.code !== 'ENOENT') return null;
  }
  return ids;
}

// Local (single-package) classification: header + archive evidence. queue: refs are
// resolved afterwards over the whole inventory.
async function classifyQueuedPackage(ctx, entry) {
  const slug = entry.name;
  const item = { slug, state: 'pending', intent: null, order: null, supersededBy: null, reasons: [], diagnostics: [], refs: [] };
  if (entry.isSymbolicLink()) {
    item.state = 'invalid';
    item.diagnostics.push('queued package is a symlink (packages must live in this project)');
    return item;
  }
  const pkgDir = path.join(ctx.queuedDir, slug);
  let header = '';
  try {
    const st = await fs.lstat(path.join(pkgDir, 'HANDOFF.md'));
    if (!st.isFile()) throw Object.assign(new Error('not a regular file'), { code: 'ENOTFILE' });
    header = await readHeadUtf8(path.join(pkgDir, 'HANDOFF.md'), QUEUE_HEADER_CAP);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      item.reasons.push('no HANDOFF.md: legacy fold-in blueprint');
      return item;
    }
    item.state = 'invalid';
    item.diagnostics.push(error?.code === 'ENOTFILE' ? 'HANDOFF.md is not a regular file' : 'HANDOFF.md unreadable');
    return item;
  }
  const parsed = parseQueueHeader(header);
  Object.assign(item, { intent: parsed.intent, order: parsed.order, supersededBy: parsed.supersededBy });
  if (parsed.diagnostics.length > 0) {
    item.state = 'invalid';
    item.diagnostics.push(...parsed.diagnostics);
    return item;
  }
  if (parsed.intent === null) {
    item.reasons.push('no QueueIntent: consumable blueprint');
    return item;
  }
  if (parsed.intent === 'deliberate-future') {
    item.state = 'deliberate-future';
    item.reasons.push(`deliberate-future backlog${parsed.order !== null ? ` (QueueOrder ${parsed.order})` : ''}`);
    return item;
  }
  const { refs, diagnostics } = parseSupersessionRefs(parsed.supersededBy, slug);
  if (diagnostics.length > 0) {
    item.state = 'invalid';
    item.diagnostics.push(...diagnostics);
    return item;
  }
  item.refs = refs;
  item.state = parsed.intent;
  if (refs[0]?.kind === 'archive') {
    const ids = await packageTaskIds(pkgDir);
    if (ids === null) {
      item.state = 'invalid';
      item.diagnostics.push('package tasks unreadable');
      return item;
    }
    if (ids.size === 0) {
      item.state = 'invalid';
      item.diagnostics.push('package declares no TASK ids, so archive coverage cannot be proven');
      return item;
    }
    const evidence = [];
    for (const ref of refs) {
      const ev = await ctx.archive(ref.num);
      if (ev.diag) item.diagnostics.push(ev.diag);
      else evidence.push(ev);
    }
    if (item.diagnostics.length > 0) {
      item.state = 'invalid';
      return item;
    }
    const missing = [...ids].sort().filter((id) => !evidence.some((ev) => ev.covers(id)));
    if (missing.length > 0) {
      item.state = 'invalid';
      item.diagnostics.push(`archive evidence (${evidence.map((e) => e.name).join(', ')}) does not prove ${missing.length}/${ids.size} package task(s) delivered: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}`);
      return item;
    }
    item.reasons.push(`${parsed.intent}: all ${ids.size} task(s) proven delivered in ${evidence.map((e) => e.name).join(', ')}`);
  }
  return item;
}

async function consumedBlueprintExists(ctx, slug) {
  for (const spelling of ['ARCHIVE', 'archive']) {
    const dir = path.join(ctx.aiRoot, spelling, 'blueprints', slug);
    try {
      const st = await fs.lstat(dir);
      if (st.isDirectory() && insideDir(await fs.realpath(dir), ctx.aiReal)) return true;
    } catch { /* absent here */ }
  }
  return false;
}

// Follow a queue: chain to the package that now carries the obligation.
// → { carrier: item|null (null = consumed into archive/blueprints), diag? }
async function resolveQueueChain(ctx, byslug, start) {
  const trail = [start.slug];
  let cur = start;
  for (let hop = 0; hop < QUEUE_CHAIN_MAX; hop += 1) {
    const target = cur.refs[0].slug;
    if (trail.includes(target)) return { diag: `supersession cycle: ${[...trail, target].join(' → ')}` };
    trail.push(target);
    const next = byslug.get(target);
    if (!next) {
      return (await consumedBlueprintExists(ctx, target))
        ? { carrier: null }
        : { diag: `replacement queue:${target} not found in queued/ or archive/blueprints/` };
    }
    if (next.state === 'invalid' && next.refs.length === 0) return { diag: `replacement queue:${target} has invalid queue metadata` };
    if (next.refs[0]?.kind !== 'queue') {
      return next.state === 'invalid' ? { diag: `replacement queue:${target} has invalid queue metadata` } : { carrier: next };
    }
    cur = next;
  }
  return { diag: `supersession chain longer than ${QUEUE_CHAIN_MAX} hops` };
}

/**
 * Read-only inventory of docs/AI_HANDOFF/queued/. `scope` = Set from parseScopeQueue (null =
 * legacy, all in scope). Never throws; unreadable queue root → ok:false.
 * @returns {Promise<{ ok: boolean, allKnownHandoffs: object[], eligiblePendingHandoffs: string[],
 *   excludedWithReasons: {slug:string,state:string,reason:string}[],
 *   invalidOrBlockedHandoffs: {slug:string,diagnostics:string[]}[], warnings: string[], diagnostics: string[] }>}
 */
export async function classifyQueuedBlueprints(runRoot, { scope = null } = {}) {
  const aiRoot = path.join(runRoot, 'docs', 'AI_HANDOFF');
  const queuedDir = path.join(aiRoot, 'queued');
  const result = { ok: true, allKnownHandoffs: [], eligiblePendingHandoffs: [], excludedWithReasons: [], invalidOrBlockedHandoffs: [], warnings: [], diagnostics: [] };
  try {
    const legacy = await fs.lstat(path.join(aiRoot, 'queue'));
    if (legacy.isDirectory()) {
      result.diagnostics.push('docs/AI_HANDOFF/queue/ exists: only queued/ is the canonical queue root; queue/ packages are not counted and are never migrated automatically');
    }
  } catch { /* no legacy root */ }
  let entries;
  try {
    entries = await fs.readdir(queuedDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return result;
    result.ok = false;
    result.diagnostics.push('docs/AI_HANDOFF/queued/ unreadable');
    return result;
  }
  let aiReal = aiRoot;
  try { aiReal = await fs.realpath(aiRoot); } catch { /* keep lexical root */ }
  let listingPromise = null;
  const archiveCache = new Map();
  const ctx = {
    aiRoot, aiReal, queuedDir,
    archiveListing: () => (listingPromise ??= listArchiveCycles(aiRoot)),
    archive: (num) => {
      if (!archiveCache.has(num)) archiveCache.set(num, loadArchiveEvidence(ctx, num));
      return archiveCache.get(num);
    },
  };
  const packages = entries.filter((e) => e.isDirectory() || e.isSymbolicLink()).sort((a, b) => (a.name < b.name ? -1 : 1));
  const items = [];
  for (let i = 0; i < packages.length; i += QUEUE_SCAN_BATCH) {
    items.push(...await Promise.all(packages.slice(i, i + QUEUE_SCAN_BATCH).map((e) => classifyQueuedPackage(ctx, e))));
  }
  const byslug = new Map(items.map((it) => [it.slug, it]));
  for (const item of items) {
    if (item.refs[0]?.kind !== 'queue' || item.state === 'invalid') continue;
    const { carrier, diag } = await resolveQueueChain(ctx, byslug, item);
    if (diag) {
      item.state = 'invalid';
      item.diagnostics.push(diag);
    } else if (carrier && carrier.state === 'deliberate-future') {
      // Mandatory work must not be retired into a backlog that never blocks a run.
      item.state = 'invalid';
      item.diagnostics.push(`replacement queue:${carrier.slug} is deliberate-future backlog; it cannot carry a mandatory obligation (cite archive evidence or a pending replacement)`);
    } else if (carrier && carrier.state === 'pending' && scope && scope.has(item.slug) && !scope.has(carrier.slug)) {
      item.state = 'invalid';
      item.diagnostics.push(`obligation moved to queue:${carrier.slug}, which is outside the frozen ScopeQueue (add it to ScopeQueue or cite archive evidence)`);
    } else {
      item.reasons.push(`${item.state}: obligation carried by ${carrier ? `queue:${carrier.slug} (${carrier.state})` : `consumed blueprint ${item.refs[0].slug}`}`);
    }
  }
  for (const item of items) {
    const inScope = !scope || scope.has(item.slug);
    item.inScope = inScope;
    const { refs, ...pub } = item;
    pub.supersededByRefs = refs.map((r) => r.label);
    result.allKnownHandoffs.push(pub);
    if (!inScope) {
      result.excludedWithReasons.push({ slug: item.slug, state: item.state, reason: 'outside the frozen ScopeQueue' });
      continue;
    }
    if (item.state === 'pending') result.eligiblePendingHandoffs.push(item.slug);
    else if (item.state === 'invalid') result.invalidOrBlockedHandoffs.push({ slug: item.slug, diagnostics: item.diagnostics });
    else {
      result.excludedWithReasons.push({ slug: item.slug, state: item.state, reason: item.reasons.join('; ') });
      if (scope && (item.state === 'stale' || item.state === 'superseded')) {
        result.warnings.push(`ScopeQueue selects ${item.slug}, but it is ${item.state} (${item.supersededBy}); it will not be consumed`);
      }
    }
  }
  return result;
}

/** One-line summary of what keeps a run-all backlog open (for block reasons). */
export function describeQueuedBacklog(result, limit = 5) {
  const parts = [];
  const eligible = result.eligiblePendingHandoffs;
  if (eligible.length > 0) parts.push(`${eligible.length} queued blueprint(s) remain: ${eligible.slice(0, limit).join(', ')}.`);
  const invalid = result.invalidOrBlockedHandoffs;
  if (invalid.length > 0) {
    parts.push(`${invalid.length} queued blueprint(s) have invalid stale/superseded metadata and still count (fail closed): ${invalid.slice(0, limit).map((x) => `${x.slug} [${x.diagnostics.join('; ')}]`).join(', ')}.`);
  }
  const excluded = result.excludedWithReasons.filter((x) => x.state === 'stale' || x.state === 'superseded');
  if (excluded.length > 0) parts.push(`Excluded (verified ${excluded.length > 1 ? 'stale/superseded' : excluded[0].state}): ${excluded.slice(0, limit).map((x) => x.slug).join(', ')}.`);
  return parts.join(' ');
}

// ─── Exit predicate (mechanic #7 — exit-predicate-first loop) ─────────────
//
// The planner writes one `ExitPredicate:` line into RUN.md at P2 and the gate
// evaluates it mechanically when the cursor claims `Phase: done`. The grammar
// is deliberately tiny — `all(<term>[,<term>...])` or a single term, where a
// term is `index:all-done`, `git:clean`, or `file-exists:<relpath>` — so the
// whole check stays inside the hook deadline: ≤3 file reads + one
// `git status --porcelain`, no eval, no shell-out of predicate text.


function parseIndexStatuses(text) {
  const map = new Map();
  const entries = [];
  for (const line of String(text).split('\n')) {
    const row = line.trim();
    if (!/^\|\s*TASK-/i.test(row)) continue;
    if (!indexTaskRowIsWellFormed(row)) return null;
    const cells = indexTaskCells(row);
    const key = String(cells[0]).toUpperCase();
    const status = String(cells[4] || '').toLowerCase();
    if (map.has(key) && map.get(key) !== status) {
      const prev = classifyTaskStatus(map.get(key), key) === 'delivered';
      map.set(key, prev ? status : map.get(key));
    } else {
      map.set(key, status);
    }
    entries.push({ id: cells[0], status, successors: declaredSuccessors(cells[7]) });
  }
  Object.defineProperty(map, 'entries', { value: entries, enumerable: false });
  return map;
}

// Terminal-SUCCESS task statuses (INDEX `Status:` vocabulary). `blocked` is
// pending-but-not-executable; everything else executable is pending work.
//
// The same status vocabulary must NOT answer every question. Four distinct facts:
//   delivered        `done` only — proves delivery.
//   cancelled-grounded `cancelled_superseded` = the RULES recovery state (record could not resume;
//                    a `<ID>-R<n>` successor row carries the obligation and is judged on its own).
//                    Terminal, but never proof of delivery. A bare `cancelled` carries no such
//                    grounds and does not prove the requirement was met: it stays an unresolved
//                    obligation (reconcile, never silently dropped).
//   review-obligation `pending_review`/`approved`/`approved_minor`: nothing left to IMPLEMENT, but
//                    review/integration/status-flip/release is still owed — never "delivered".
//   history          `archived`: moved out of the live cycle; no obligation, no delivery claim.
//   needs-planning   `needs_breakdown`: not yet validator+review-approved, so its actor is the
//                    PLANNER/REVIEW gate (/ukit:handoff-create resume-gates), never the executor
//                    (handoff-implement only picks `ready`). It keeps the run open and is never
//                    delivered/done — but it is NOT executor-executable, and ordering the executor
//                    to run it deadlocks the stop until a liveness cap falsely releases the run.
// Everything else (ready, in_progress, changes_requested, critical_block, needs_executor_report,
// merge_conflict, queued_blueprint, unknown) is dispatchable work. `blocked` is pending but not
// dispatchable.
const REVIEW_OBLIGATION_STATUSES = new Set(['pending_review', 'approved', 'approved_minor', 'approved_with_minor']);

// A grounded cancellation (`cancelled_superseded`) is resolved ONLY by a STRICTLY LATER
// `<ID>-R<n>` successor — a repair number strictly greater than its own (the root accepts
// any R>=1) — that is itself delivered, or that is grounded-cancelled and resolved in turn
// (chained recovery). A same-or-lower-numbered sibling delivers an EARLIER obligation, not
// this one: `root cancelled_superseded → R1 done → R2 cancelled_superseded` leaves R2 open
// even though R1 is done. A missing successor, a pending/review-owed successor (ready,
// pending_review, approved*) and a bare `cancelled` successor all leave the obligation open.
// `clsByKey`: Map<lower-cased id, classification> over the SAME task set. Each hop appends
// `-R<n>`, so chains are finite; `seen` guards any loop. Recovery numbering is per root
// (`TASK-xxx-R1`, `-R2`, …), so a successor of any `-R<n>` row is a sibling `<root>-R<m>`
// row with m > n; suffixes compare numerically (BigInt, like the claim runtime), so R2 does
// not resolve R10. The root is the id with its trailing `-R<n>` stripped.
function groundedCancellationResolved(id, graph, seen = new Set()) {
  const key = goalTaskId(id);
  if (seen.has(key)) return false;
  const rows = graph.get(key);
  if (!rows || rows.length === 0) return false;
  seen.add(key);
  try {
    return rows.every((r) => r.cls === 'delivered'
      || (r.cls === 'cancelled-grounded' && supersessionRowResolved(key, r, graph, seen)));
  } finally {
    seen.delete(key);
  }
}

function supersessionRowResolved(key, row, graph, seen) {
  const root = key.replace(/-r\d+$/, '');
  const ownSuffix = key.match(/-r(\d+)$/);
  const ownNum = ownSuffix ? BigInt(ownSuffix[1]) : 0n;
  const prefix = `${root}-r`;
  for (const other of graph.keys()) {
    if (!other.startsWith(prefix) || !/^\d+$/.test(other.slice(prefix.length))) continue;
    if (BigInt(other.slice(prefix.length)) <= ownNum) continue;
    if (groundedCancellationResolved(other, graph, seen)) return true;
  }
  const declared = Array.isArray(row.successors) ? row.successors : [];
  if (declared.length === 0) return false;
  return declared.every((s) => s !== key && graph.has(s) && groundedCancellationResolved(s, graph, seen));
}

function declaredSuccessors(fileCell) {
  const cell = String(fileCell ?? '');
  const m = cell.match(/(?:→|->)\s*(.*)$/s);
  if (!m) return [];
  const id = 'TASK-[A-Za-z0-9._-]*[A-Za-z0-9]';
  const list = m[1].trim().replace(/[.;]+$/, '');
  if (!new RegExp(`^${id}(?:\\s*,\\s*${id})*$`, 'i').test(list)) return [];
  return [...new Set(list.split(',').map(goalTaskId))];
}

function buildSupersessionGraph(entries) {
  const graph = new Map();
  for (const e of entries) {
    const key = goalTaskId(e.id);
    if (!key) continue;
    if (!graph.has(key)) graph.set(key, []);
    graph.get(key).push({ cls: e.cls, successors: e.successors || [] });
  }
  return graph;
}

/** Classify one task. `allIds` = Set of lower-cased ids in the same task set (for successor grounding). */
export function classifyTaskStatus(status, id, allIds = new Set()) {
  const st = String(status ?? '').trim().toLowerCase();
  if (st === 'done') return 'delivered';
  if (st === 'cancelled_superseded') return 'cancelled-grounded';
  if (st === 'cancelled') return 'unresolved';
  if (st === 'archived') return 'history';
  if (st === 'blocked') return 'blocked';
  if (st === 'needs_breakdown') return 'needs-planning';
  if (st === 'malformed') return 'malformed';
  if (REVIEW_OBLIGATION_STATUSES.has(st)) return 'review-obligation';
  return 'dispatchable';
}

function goalTaskId(id) {
  return String(id ?? '').trim().toLowerCase();
}


function indexTaskRows(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^\|?\s*TASK-/i.test(line));
}

function indexTaskCells(row) {
  return row.split('|').slice(1, -1).map((c) => c.trim());
}

// The writer (INDEX.md header + resumable-run indexRows) emits exactly 8 positional columns.
// Any other width means a dropped or extra delimiter, so every positional read after it
// (Status especially) would be shifted onto the wrong column: such a row is malformed.
const INDEX_TASK_COLUMNS = 8;
function indexTaskRowIsWellFormed(row) {
  return indexTaskCells(row).length === INDEX_TASK_COLUMNS;
}


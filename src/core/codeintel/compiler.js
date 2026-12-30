import fs from 'node:fs/promises';
import path from 'node:path';

import { createPacket, addEvidence, validatePacket } from './packet.js';
import { guardLevel } from './freshness.js';
import { routeTask } from './router.js';
import { retrieve } from './retriever.js';
import { impactSet } from './impact.js';
import { readDirty } from './invalidation.js';
import { runDiagnostics } from './diagnostics.js';
import { findAnalogies } from './analogy.js';
import { summarizeFile } from './summaries.js';
import { createEdge } from './providers.js';
import { resolveProjectPathReal } from '../fileOps.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';

// Context Compiler v1 (SPEC §5–§8) — the peek→expand→read detail ladder.
//
// Pipeline: routeTask (unless mode forced) → guardLevel (freshness guard —
// reports the real repair level, repairs nothing itself)
// → retrieve → budget-fitted evidence selection (lowest-confidence first out,
// drops recorded in `omitted`) → validatePacket.
//
// Depth ladder (evidence levels):
//   peek                → L0 outline only (no excerpts, no relations)
//   targeted | explore  → L1 + anchors + relations
//   impact              → L2 + 1-hop reverse-import edges (retrieve mode impact)
//   analogy             → L3 + procedural-fingerprint lane (memory procedures
//                         + index symbols/files ranked by Jaccard) + summaries
//   deep_flow           → L3 + deterministic extractive summaries on top-N
//                         path evidence (summaries.js — no graph lane in v1)
//   read                → L2 excerpts; emitted when depth >= 2 or `read:true`.
//
// Budget units are token estimates (≈ 4 chars/token over serialized evidence).
// `budget.used` never exceeds `budget.requested` — anything that does not fit
// lands in `omitted` with `why:'budget'`. Selective by contract: `none` mode
// returns a valid packet with empty evidence, never fabricates context.

const EXCERPT_MAX_LINES = 40;
const EXCERPT_MAX_CHARS = 4000;
const TOKEN_CHAR_RATIO = 4;

const DEPTH_LEVEL = Object.freeze({
  none: null,
  peek: 'L0',
  targeted: 'L1',
  explore: 'L1',
  impact: 'L2',
  deep_flow: 'L3',
  analogy: 'L3',
});

// Kept for the unavailable-lane contract — deep_flow became a real L3 lane in
// CI-304, so the set is empty but the omission mechanism remains for future lanes.
const UNAVAILABLE_LANES = new Set();

function estimateTokens(value) {
  try {
    return Math.max(1, Math.ceil(JSON.stringify(value).length / TOKEN_CHAR_RATIO));
  } catch {
    return 1;
  }
}

// Confidence proxy: retriever emits strongest lanes first, so array order is
// the ranking. Selection walks candidates in order; whatever does not fit is
// recorded in `omitted` with `why:'budget'` (lowest-confidence tail drops).
// Evidence, anchors and relations all draw from the same token budget —
// `budget.used` covers the whole emitted payload and never exceeds `requested`.
function fitToBudget({ evidence, anchors, relations }, budgetTokens, dropped) {
  let used = 0;
  const fit = (items, label) => {
    const kept = [];
    for (const item of items) {
      const cost = estimateTokens(item);
      if (used + cost <= budgetTokens) {
        kept.push(item);
        used += cost;
      } else {
        dropped.push({ what: item.path ?? item.why ?? item.from ?? label, why: 'budget' });
      }
    }
    return kept;
  };
  return {
    evidence: fit(evidence, 'evidence'),
    anchors: fit(anchors, 'anchor'),
    relations: fit(relations, 'relation'),
    used,
  };
}

async function readExcerpt(rootDir, relPath) {
  // C92-F-03 (+symlink follow-up): containment guard identical to
  // summaries.js readHead — absolute paths, `..` escapes, and entries that
  // resolve outside the realpath'd root through a symlink must never reach
  // fs.readFile. The resolved path is opened so the read hits exactly what
  // was containment-checked.
  const abs = await resolveProjectPathReal(rootDir, relPath);
  if (!abs) return null;
  try {
    const content = await fs.readFile(abs, 'utf8');
    const lines = content.split('\n').slice(0, EXCERPT_MAX_LINES);
    return lines.join('\n').slice(0, EXCERPT_MAX_CHARS);
  } catch {
    return null;
  }
}

function normalizeTask(task) {
  if (typeof task === 'string') return { prompt: task };
  if (task && typeof task === 'object') return { ...task };
  return { prompt: '' };
}

/**
 * compileContext(projectRoot, task, { mode?, budget?, depth?, read?, filesHinted?, diagnostics? })
 *   → packet (Context Packet v1, always validatePacket-clean)
 *
 * `task` is a prompt string or `{ prompt, hasError?, filesHinted?, flags? }`.
 * `mode` forces the router mode (same as `task.flags.mode`).
 * `budget` overrides the routed token budget. `read:true` forces L2 excerpts.
 * `depth` (>1, impact mode only) routes relations through multi-hop `impactSet`;
 * `diagnostics` (default config.codeIntel.diagnostics.enabled) appends object
 * `next_actions` — `{kind:'stale'}` for the dirty set + `{kind:'diagnostic'}`
 * per `runDiagnostics` result.
 */
// Changed paths from the freshness guard: in git the overlay lists only files `git status`
// reports; without git it covers the whole manifest, so only entries that differ from the
// snapshot count (no snapshot there → nothing, never a check of every file).
function changedSinceSnapshot(guard) {
  const entries = guard?.identity?.overlayEntries;
  if (!entries || typeof entries !== 'object') return [];
  const previous = guard?.snapshot?.overlayEntries && typeof guard.snapshot.overlayEntries === 'object'
    ? guard.snapshot.overlayEntries
    : null;
  const git = guard?.identity?.headSha && guard.identity.headSha !== 'nogit';
  if (!git && !previous) return [];
  return Object.keys(entries)
    .filter((rel) => entries[rel] !== 'deleted:0' && (previous ? previous[rel] !== entries[rel] : true))
    .sort();
}

export async function compileContext(projectRoot, task, options = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const input = normalizeTask(task);
  const opts = options && typeof options === 'object' ? options : {};

  const flags = { ...(input.flags && typeof input.flags === 'object' ? input.flags : {}) };
  if (typeof opts.mode === 'string' && opts.mode.trim() !== '') {
    flags.mode = opts.mode.trim();
  }

  let config = null;
  try {
    config = await loadRuntimeConfig(rootDir);
  } catch {
    config = null;
  }

  const routed = routeTask(
    { prompt: input.prompt ?? '', hasError: input.hasError === true, filesHinted: opts.filesHinted ?? input.filesHinted, flags },
    { config },
  );
  const mode = routed.mode;
  const requested = typeof opts.budget === 'number' && Number.isFinite(opts.budget) && opts.budget >= 0
    ? opts.budget
    : routed.budget;
  const level = DEPTH_LEVEL[mode] ?? 'L1';
  // `read` step of the ladder: L2 excerpts when routed depth >= 2 or --read.
  const wantRead = opts.read === true || routed.depth >= 2;

  // Freshness guard — never throws; staleness is reported, never repaired
  // here. C92-F-02: maxLevel 'L4' so recommendedLevel is the REAL repair level
  // (same call-site contract as indexTools.js doctor) — the old 'L0' clamp made
  // clampLevel rewrite an L4 verdict to 'L0', yielding the impossible
  // {stale:true, level:'L0'} pair and a "repair level L0" next_action.
  let guard = null;
  try {
    guard = await guardLevel(rootDir, { maxLevel: 'L4' });
  } catch {
    guard = null;
  }
  const identity = guard?.identity ?? {};
  const stale = guard?.stale === true;

  const packet = createPacket({
    repo: rootDir,
    snapshot: typeof identity.identity === 'string' ? identity.identity : 'unknown',
    taskType: mode,
    budget: { requested },
  });
  packet.freshness = {
    level: guard?.recommendedLevel ?? 'L0',
    headSha: identity.headSha ?? '',
    overlayHash: identity.overlayHash ?? '',
    configHash: identity.configHash ?? '',
    stale,
  };
  if (stale) {
    packet.next_actions.push(`ukit index refresh — snapshot stale (repair level ${guard.recommendedLevel})`);
  }

  // `none` mode: valid packet, empty evidence, reason recorded — never fabricate.
  if (mode === 'none' || requested === 0) {
    packet.omitted.push({ what: 'retrieval', why: mode === 'none' ? 'mode-none' : 'budget' });
    return packet;
  }

  if (UNAVAILABLE_LANES.has(mode)) {
    packet.omitted.push({ what: 'graph evidence', why: 'provider unavailable' });
  }

  const query = typeof opts.query === 'string' && opts.query.trim() !== ''
    ? opts.query
    : (input.prompt ?? '');
  const retrieveMode = mode === 'impact' ? 'impact' : 'search';

  // Impact-mode hop depth: explicit opt > config default. depth > 1 switches
  // relations to the multi-hop impactSet lane; depth 1 keeps the C26 1-hop lane.
  const impactDefaults = config?.codeIntel?.impact ?? {};
  const configuredDepth = typeof impactDefaults.defaultDepth === 'number' ? impactDefaults.defaultDepth : 2;
  const depth = typeof opts.depth === 'number' && Number.isFinite(opts.depth) && opts.depth > 0
    ? opts.depth
    : configuredDepth;
  const multiHopImpact = mode === 'impact' && depth > 1;

  let result = { anchors: [], evidence: [], relations: [], omitted: [] };
  try {
    result = await retrieve(rootDir, query, {
      // Multi-hop lane handles relations itself — retriever stays in 'search'
      // mode so its 1-hop edges do not duplicate impactSet output.
      mode: multiHopImpact ? 'search' : retrieveMode,
      snapshot: typeof identity.identity === 'string' ? identity.identity : null,
    });
  } catch {
    packet.omitted.push({ what: 'retrieval', why: 'retriever-error' });
  }

  for (const entry of result.omitted ?? []) {
    packet.omitted.push(entry);
  }

  // Impact of a named file or symbol: walk dependents from that target only, not
  // from every fuzzy search hit that merely shares a path token with it.
  let impactSeeds = null;
  if (mode === 'impact') {
    const named = (opts.filesHinted ?? input.filesHinted ?? [])
      .map((file) => String(file).replace(/\\/g, '/').replace(/^(\.\/)+/, ''));
    const symbol = query.trim().toLowerCase();
    const paths = (result.anchors ?? [])
      .filter((a) => a?.path && (named.some((n) => a.path === n || a.path.endsWith(`/${n}`))
        || (a.symbol && a.symbol.toLowerCase() === symbol)))
      .map((a) => a.path);
    if (paths.length > 0) {
      impactSeeds = paths;
      result = { ...result, relations: (result.relations ?? []).filter((r) => paths.includes(r.to)) };
    }
  }

  // Multi-hop impact relations (SPEC §8): BFS over imports/calls artifacts at
  // the requested depth, mapped to the canonical createEdge shape.
  if (multiHopImpact) {
    try {
      const seeds = impactSeeds ?? (result.anchors ?? []).map((a) => a?.path).filter(Boolean);
      const impact = await impactSet(rootDir, seeds, { depth, direction: 'dependents' });
      result = {
        ...result,
        relations: impact.edges.map((edge) => createEdge({
          from: edge.from,
          to: edge.to,
          kind: edge.kind ?? 'import',
          confidence: typeof edge.confidence === 'number' ? edge.confidence : 1,
          provider: edge.provider ?? 'index-file',
          evidence: edge.evidence ?? 'imports.json',
          snapshot: edge.snapshot ?? (typeof identity.identity === 'string' ? identity.identity : null),
        })),
      };
      for (const entry of impact.omitted ?? []) packet.omitted.push(entry);
      if (impact.truncated) {
        packet.omitted.push({ what: 'impact-nodes', why: 'truncated' });
      }
    } catch {
      packet.omitted.push({ what: 'impact-lane', why: 'impact-error' });
    }
  }

  // Analogy lane (SPEC §4/§5, CI-302): fingerprints memory `procedure`
  // records + index symbols/files, ranks by Jaccard. Procedure hits land in
  // `packet.memory` + L2 memory evidence; code hits become anchors + L2 index
  // evidence. Read-only, degrades into `omitted` — never throws.
  if (mode === 'analogy' && config?.codeIntel?.analogy?.enabled !== false) {
    try {
      const analogyLimit = typeof config?.codeIntel?.analogy?.limit === 'number'
        ? config.codeIntel.analogy.limit
        : 5;
      const lane = await findAnalogies(rootDir, query, { limit: analogyLimit });
      const seenAnchorPaths = new Set((result.anchors ?? []).map((a) => a?.path));
      for (const entry of lane.analogies ?? []) {
        if (entry.kind === 'procedure') {
          result.evidence.push({
            level: 'L2',
            source: 'memory',
            why: `analogy: ${entry.ref} (score ${entry.score.toFixed(2)})`,
            ...(entry.path ? { path: entry.path } : {}),
          });
          packet.memory.push({ id: entry.ref, score: entry.score });
        } else {
          result.evidence.push({
            level: 'L2',
            source: 'index',
            why: `analogy: ${entry.ref} (score ${entry.score.toFixed(2)})`,
            path: entry.path,
          });
          if (entry.path && !seenAnchorPaths.has(entry.path)) {
            seenAnchorPaths.add(entry.path);
            result.anchors.push({ path: entry.path });
          }
        }
      }
      if ((lane.analogies ?? []).length === 0) {
        packet.omitted.push({ what: 'analogy-lane', why: 'no-match' });
      }
      for (const entry of lane.omitted ?? []) {
        packet.omitted.push(entry);
      }
    } catch {
      packet.omitted.push({ what: 'analogy-lane', why: 'analogy-error' });
    }
  }

  // L0 peek emits outline-level evidence only: same paths, no excerpts.
  const candidates = (result.evidence ?? []).map((item) => {
    const next = { ...item, level };
    delete next.excerpt;
    return next;
  });

  // L3 summaries lane (SPEC §7, CI-304): attach a deterministic extractive
  // summary to the top `codeIntel.summaries.maxItems` (default 5) evidence
  // items that carry a path. Pre-budget so token cost is accounted for.
  if (level === 'L3' && config?.codeIntel?.summaries?.enabled !== false) {
    const maxItems = typeof config?.codeIntel?.summaries?.maxItems === 'number'
      ? config.codeIntel.summaries.maxItems
      : 5;
    let attached = 0;
    for (const item of candidates) {
      if (attached >= maxItems) break;
      if (!item.path) continue;
      try {
        const result = await summarizeFile(rootDir, item.path);
        if (result && result.summary) {
          item.summary = result.summary;
          attached += 1;
        }
      } catch {
        // summary lane degrades silently — evidence stays valid without it
      }
    }
  }

  // Selection bookkeeping: `dropped` collects every packet-visible omission —
  // read-lane refusals (out-of-tree paths), budget drops, and lane-suppressed
  // anchors/relations. It lands verbatim in `packet.omitted` below.
  const dropped = [];

  // L2 read lane: attach excerpts to the top candidates only — reads are
  // budget-gated so a candidate that cannot survive fitToBudget is never
  // opened (C92-F-11). `reserved` mirrors the evidence budget: the item's own
  // token cost when it can be carried bare, plus the excerpt once read. A
  // dropped candidate's cost does NOT accumulate, matching fit()'s kept-only
  // accounting. Read bound = (items that fit bare, in order) + one overflow
  // probe — never the full candidate list.
  if (wantRead && level !== 'L0') {
    let reserved = 0;
    for (const item of candidates) {
      // Defence in depth behind the retriever (C92-F-03): every escaping
      // path is refused AND accounted for, even when the budget is spent —
      // post-realpath, so symlinked evidence entries cannot slip through.
      if (item.path && !(await resolveProjectPathReal(rootDir, item.path))) {
        dropped.push({ what: item.path, why: 'out-of-tree' });
        continue;
      }
      const bare = estimateTokens(item);
      if (reserved + bare > requested) continue; // cannot fit even bare — fit drops it
      if (!item.path) {
        reserved += bare;
        continue;
      }
      const excerpt = await readExcerpt(rootDir, item.path);
      if (excerpt) item.excerpt = excerpt;
      reserved += estimateTokens(item);
    }
  }

  const expandLanes = level !== 'L0';
  const fitted = fitToBudget(
    {
      evidence: candidates,
      anchors: expandLanes ? (result.anchors ?? []) : [],
      relations: expandLanes ? (result.relations ?? []) : [],
    },
    requested,
    dropped,
  );
  for (const item of fitted.evidence) {
    try {
      addEvidence(packet, item);
    } catch {
      dropped.push({ what: item.path ?? 'evidence', why: 'invalid-evidence' });
    }
  }
  if (!expandLanes) {
    // C92-F-07: peek suppresses BOTH lanes — anchors get the same `omitted`
    // bookkeeping relations already had, so a peek packet is distinguishable
    // from "the retriever found no anchors".
    for (const anchor of result.anchors ?? []) {
      dropped.push({ what: anchor?.path ?? 'anchor', why: 'budget' });
    }
    for (const rel of result.relations ?? []) {
      dropped.push({ what: `${rel.from}→${rel.to}`, why: 'budget' });
    }
  }
  packet.anchors = fitted.anchors;
  packet.relations = fitted.relations;
  packet.omitted.push(...dropped);
  packet.budget.used = fitted.used;

  // Diagnostics lane (SPEC §8): non-destructive dirty-set read → stale entry +
  // cheap per-file checks → diagnostic entries. Mixed string/object
  // next_actions is contract-legal (validatePacket only requires an array).
  const diagnosticsEnabled = typeof opts.diagnostics === 'boolean'
    ? opts.diagnostics
    : config?.codeIntel?.diagnostics?.enabled === true;
  if (diagnosticsEnabled) {
    try {
      // No shipped hook writes dirty.json (Codex has no hooks, and the Claude/omp edit hooks run
      // without this module), so an empty set used to mean --diagnostics never checked anything.
      // Fall back to the files the freshness identity already sees as changed.
      let dirty = await readDirty(rootDir);
      if (dirty.length === 0) dirty = changedSinceSnapshot(guard);
      if (dirty.length > 0) {
        packet.next_actions.push({ kind: 'stale', files: dirty.slice(0, 10), why: 'dirty-since-index' });
        const timeoutMs = typeof config?.codeIntel?.diagnostics?.timeoutMs === 'number'
          ? config.codeIntel.diagnostics.timeoutMs
          : 8000;
        const diags = await runDiagnostics(rootDir, dirty, { timeoutMs });
        for (const d of diags.slice(0, 10)) {
          packet.next_actions.push({
            kind: 'diagnostic',
            file: d.file,
            message: d.message,
            severity: d.severity,
          });
        }
      }
    } catch {
      packet.omitted.push({ what: 'diagnostics', why: 'diagnostics-error' });
    }
  }

  const validation = validatePacket(packet);
  if (!validation.ok) {
    // Contract safety net: a packet that cannot validate is still returned in
    // minimal form rather than throwing — callers always get a packet.
    packet.omitted.push({ what: 'packet', why: `validation: ${validation.errors.join('; ')}` });
  }
  return packet;
}

// Bounded runtime-context compiler (G5 / TASK-002).
// Pure module: no I/O, no runtimeConfig reads, no adapter/gate imports.
// Compiles goal / verified state / evidence / memory records into a frozen
// BoundedContext under a hard byte budget that includes framing and
// provenance labels. Every included item carries {source, ref, bytes, age?};
// every dropped item is listed in omitted[] with {source, ref, reason} —
// omission is always visible, never silent.
//
// Memory records pass through src/core/memory/policy.js eligible();
// ineligible records are excluded (omitted with the policy reason), and
// eligible-but-unverified records are labeled 'unverified' and quoted —
// never injected as instruction.

import { eligible } from '../memory/policy.js';

const STALE_MS = 15 * 60 * 1000; // default freshness window for evidence

const HEADER = '# UKit runtime context';
const FOOTER = '# end context';

function byteLen(s) {
  return Buffer.byteLength(s, 'utf8');
}

function oneLine(text) {
  return String(text).split('\n').join(' ');
}

// Each candidate: { source, ref, label|null, age?, line, required }
function renderLine(c) {
  const label = c.label ? ` ${c.label}` : '';
  const age = c.age != null ? ` age=${c.age}ms` : '';
  const prefix = c.label === 'unverified' ? '> ' : '';
  return `${prefix}[${c.source}${label} ref=${c.ref}${age}] ${oneLine(c.text)}`;
}

export function compileRuntimeContext({
  task,
  verifiedState,
  evidence,
  memoryRecords,
  budget,
  now,
} = {}) {
  const nowMs = typeof now === 'number' ? now : Date.now();

  if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0) {
    return { ok: false, code: 'malformed_input' };
  }
  if (task == null || typeof task !== 'object' || typeof task.goal !== 'string' || task.goal.length === 0) {
    return { ok: false, code: 'malformed_input' };
  }
  if (evidence != null && !Array.isArray(evidence)) {
    return { ok: false, code: 'malformed_input' };
  }
  if (memoryRecords != null && !Array.isArray(memoryRecords)) {
    return { ok: false, code: 'malformed_input' };
  }

  const candidates = [];
  const omitted = [];
  const push = (c, required = false) => candidates.push({ ...c, required });
  const omit = (source, ref, reason) =>
    omitted.push(Object.freeze({ source, ref, reason }));

  // Goal is always required — a context with no goal is not a context.
  push({ source: 'task', ref: task.id != null ? String(task.id) : 'task', text: `goal: ${task.goal}` }, true);

  if (verifiedState != null) {
    const text = typeof verifiedState === 'string' ? verifiedState : verifiedState.summary;
    if (typeof text === 'string' && text.length > 0) {
      push({ source: 'verified-state', ref: verifiedState.ref != null ? String(verifiedState.ref) : 'state', text }, true);
    }
  }

  for (const ev of evidence || []) {
    if (ev == null || typeof ev !== 'object' || typeof ev.content !== 'string') {
      omit('evidence', ev && ev.ref != null ? String(ev.ref) : 'unknown', 'malformed_input');
      continue;
    }
    const source = typeof ev.source === 'string' ? ev.source : 'evidence';
    const ref = ev.ref != null ? String(ev.ref) : 'unknown';
    const ttl = typeof ev.ttlMs === 'number' ? ev.ttlMs : STALE_MS;
    const age = typeof ev.observedAt === 'number' ? nowMs - ev.observedAt : null;
    if (age != null && age > ttl) {
      omit(source, ref, 'stale');
      continue;
    }
    push({ source, ref, text: ev.content, age });
  }

  const memContext = {
    projectId:
      (verifiedState && typeof verifiedState.projectId === 'string' ? verifiedState.projectId : null)
      ?? (typeof task.projectId === 'string' ? task.projectId : null),
    now: nowMs,
  };

  for (const rec of memoryRecords || []) {
    const ref = rec && rec.id != null ? String(rec.id) : 'memory';
    const verdict = eligible(rec, memContext);
    if (!verdict.ok) {
      omit('memory', ref, verdict.reason);
      continue;
    }
    const text = typeof rec.content === 'string' ? rec.content
      : typeof rec.text === 'string' ? rec.text
      : null;
    if (text == null) {
      omit('memory', ref, 'malformed_input');
      continue;
    }
    const unverified = rec.verified !== true && rec.trust_tier !== 'verified';
    push({ source: 'memory', ref, text, label: unverified ? 'unverified' : null });
  }

  const framingBytes = byteLen(`${HEADER}\n\n${FOOTER}\n`);
  let used = framingBytes;
  const includedLines = [];
  const included = [];

  for (const c of candidates) {
    const line = renderLine(c);
    const lineBytes = byteLen(line) + 1; // trailing newline
    if (used + lineBytes <= budget) {
      used += lineBytes;
      includedLines.push(line);
      const item = { source: c.source, ref: c.ref, bytes: lineBytes };
      if (c.age != null) item.age = c.age;
      if (c.label) item.label = c.label;
      included.push(Object.freeze(item));
    } else if (c.required) {
      // A required element cannot fit: nothing useful can be emitted.
      return { ok: false, code: 'over_budget' };
    } else {
      omit(c.source, c.ref, 'over_budget');
    }
  }

  const packet = `${HEADER}\n${includedLines.join('\n')}\n${FOOTER}\n`;
  return {
    ok: true,
    context: Object.freeze({
      packet,
      included: Object.freeze(included),
      omitted: Object.freeze(omitted),
    }),
  };
}

// Context Packet v1 — shared envelope for every `ukit code` result (SPEC §5).
// JSON-serializable contract; no clock/random in static fields (CTX-04).

export const PACKET_VERSION = 1;

const EVIDENCE_LEVELS = new Set(['L0', 'L1', 'L2', 'L3', 'L4']);
const EVIDENCE_SOURCES = new Set(['index', 'file', 'git', 'memory']);

/**
 * createPacket({ repo, snapshot, taskType, budget }) → packet
 */
export function createPacket({ repo, snapshot, taskType, budget } = {}) {
  const requested = budget && typeof budget.requested === 'number' ? budget.requested : 0;
  return {
    version: PACKET_VERSION,
    repo: repo ?? '',
    snapshot: snapshot ?? '',
    task_type: taskType ?? '',
    freshness: { level: 'L0', headSha: '', overlayHash: '', configHash: '', stale: false },
    budget: { requested, used: 0 },
    anchors: [],
    evidence: [],
    relations: [],
    tests: [],
    memory: [],
    omitted: [],
    next_actions: [],
  };
}

function validateEvidenceItem(item, i, errors) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    errors.push(`evidence[${i}] must be an object`);
    return;
  }
  if (!EVIDENCE_LEVELS.has(item.level)) errors.push(`evidence[${i}].level must be one of L0..L4`);
  if (!EVIDENCE_SOURCES.has(item.source)) errors.push(`evidence[${i}].source must be one of index|file|git|memory`);
  if (typeof item.why !== 'string' || item.why.length === 0) errors.push(`evidence[${i}].why is required`);
}

/**
 * validatePacket(packet) → { ok, errors }
 */
export function validatePacket(packet) {
  const errors = [];
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) {
    return { ok: false, errors: ['packet must be an object'] };
  }
  if (packet.version !== PACKET_VERSION) errors.push(`version must be ${PACKET_VERSION}`);
  if (typeof packet.repo !== 'string' || packet.repo.length === 0) errors.push('repo is required');
  if (typeof packet.snapshot !== 'string' || packet.snapshot.length === 0) errors.push('snapshot is required');
  if (typeof packet.task_type !== 'string') errors.push('task_type must be a string');
  if (!packet.freshness || typeof packet.freshness !== 'object') {
    errors.push('freshness object is required');
  } else if (typeof packet.freshness.stale !== 'boolean') {
    errors.push('freshness.stale must be a boolean');
  }
  if (!packet.budget || typeof packet.budget !== 'object') {
    errors.push('budget object is required');
  } else {
    if (typeof packet.budget.requested !== 'number') errors.push('budget.requested must be a number');
    if (typeof packet.budget.used !== 'number') errors.push('budget.used must be a number');
  }
  for (const key of ['anchors', 'evidence', 'relations', 'tests', 'memory', 'omitted', 'next_actions']) {
    if (!Array.isArray(packet[key])) errors.push(`${key} must be an array`);
  }
  if (Array.isArray(packet.evidence)) {
    packet.evidence.forEach((item, i) => validateEvidenceItem(item, i, errors));
  }
  return { ok: errors.length === 0, errors };
}

/**
 * addEvidence(packet, evidence) → packet — enforces shape, then appends.
 * Throws on invalid evidence; packet left unchanged.
 */
export function addEvidence(packet, evidence) {
  const errors = [];
  validateEvidenceItem(evidence, 0, errors);
  if (errors.length > 0) throw new Error(`invalid evidence: ${errors.join('; ')}`);
  if (!Array.isArray(packet.evidence)) packet.evidence = [];
  packet.evidence.push({ ...evidence });
  return packet;
}

/**
 * packetToText(packet) → string — deterministic human/LLM-facing render.
 */
export function packetToText(packet) {
  const lines = [];
  lines.push('## Context Packet');
  lines.push(`version: ${packet.version}`);
  lines.push(`repo: ${packet.repo}`);
  lines.push(`snapshot: ${packet.snapshot}`);
  lines.push(`task_type: ${packet.task_type}`);
  const f = packet.freshness || {};
  lines.push(`freshness: level=${f.level ?? ''} stale: ${f.stale === true}`);
  lines.push(`budget: ${packet.budget?.used ?? 0}/${packet.budget?.requested ?? 0}`);

  lines.push('');
  lines.push('## Anchors');
  for (const a of packet.anchors ?? []) {
    lines.push(`- ${a.path ?? ''}${typeof a.line === 'number' ? `:${a.line}` : ''}${a.symbol ? ` (${a.symbol})` : ''}`);
  }
  if ((packet.anchors ?? []).length === 0) lines.push('(none)');

  lines.push('');
  lines.push('## Evidence');
  for (const e of packet.evidence ?? []) {
    lines.push(`- [${e.level}/${e.source}] ${e.path ?? ''} — ${e.why ?? ''}`);
    if (e.summary) lines.push(`  summary: ${e.summary}`);
    if (e.excerpt) lines.push(`  ${e.excerpt}`);
  }
  if ((packet.evidence ?? []).length === 0) lines.push('(none)');

  lines.push('');
  lines.push('## Relations');
  for (const r of packet.relations ?? []) {
    lines.push(`- ${r.from ?? ''} -[${r.kind ?? ''}]-> ${r.to ?? ''} (confidence: ${r.confidence ?? 0}${r.provider ? `, ${r.provider}` : ''})`);
  }
  if ((packet.relations ?? []).length === 0) lines.push('(none)');

  lines.push('');
  lines.push('## Tests');
  for (const t of packet.tests ?? []) lines.push(`- ${t}`);
  if ((packet.tests ?? []).length === 0) lines.push('(none)');

  lines.push('');
  lines.push('## Memory');
  for (const m of packet.memory ?? []) {
    if (m && typeof m === 'object') {
      lines.push(`- ${m.id ?? m.ref ?? ''}${typeof m.score === 'number' ? ` (score ${m.score})` : ''}`);
    } else {
      lines.push(`- ${m}`);
    }
  }
  if ((packet.memory ?? []).length === 0) lines.push('(none)');

  lines.push('');
  lines.push('## Omitted');
  for (const o of packet.omitted ?? []) lines.push(`- ${o.what ?? ''} — ${o.why ?? ''}`);
  if ((packet.omitted ?? []).length === 0) lines.push('(none)');

  lines.push('');
  lines.push('## Next Actions');
  for (const n of packet.next_actions ?? []) {
    if (n && typeof n === 'object') {
      // Object form (SPEC §8): - [<kind>] <file(s)> — <message>
      const target = Array.isArray(n.files) ? n.files.join(', ') : (n.file ?? '');
      lines.push(`- [${n.kind ?? 'action'}] ${target} — ${n.message ?? n.why ?? ''}`);
    } else {
      lines.push(`- ${n}`);
    }
  }
  if ((packet.next_actions ?? []).length === 0) lines.push('(none)');

  return lines.join('\n');
}

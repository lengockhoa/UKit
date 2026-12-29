// Pure v1→v2 record mapping — SPEC §5 FR-001/FR-003 (M04-01).
// mapLegacySources(sources, opts) → { records, plan[], skipped }
//   sources: collectLegacySources shape
//     { user, userFile?, projects:[{id,file?,content}], sessions:[{file?,session}|session],
//       corruptFiles, corrupt?:[fileName] }
//   opts: { projectId, now, episodeTtlMs?, tombstones?, resolveProjectId? }
// Deterministic: record ids are `v1-<sha1(sourceKind:type:normalizedText)>` —
// stable across runs and legacy file renames. No I/O; `now` is injected.
// Text that another project already holds gets an id and fingerprint that
// also name the project, so dedupe does not drop the second project's entry.
// Rules (FR-003): tombstone precedence → plan 'tombstoned'; alias conflict
// (a contested 'ambiguous' name, or a name whose registered identity
// provably differs from the migrating project's own verified id) → plan
// 'conflict'; pending candidates → trust_tier 'candidate' + meta.legacyStatus
// 'pending', never status 'active'; everything else → trust_tier
// 'legacy-unverified'.

import crypto from 'node:crypto';
import { createRecord } from './records.js';
import { isTombstoned } from './recordStore.js';

function normalizeText(text) {
  return String(text).toLowerCase().replace(/\s+/g, ' ').trim();
}

function fingerprint(type, text) {
  return crypto.createHash('sha1').update(`v1:${type}:${normalizeText(text)}`).digest('hex');
}

function recordId(sourceKind, type, text) {
  return `v1-${crypto.createHash('sha1')
    .update(`${sourceKind}:${type}:${normalizeText(text)}`)
    .digest('hex')}`;
}

// Legacy timestamps may be epoch ms or ISO strings; anything else -> null.
function toEpochMs(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function sessionText(session) {
  return [
    session.taskDescription,
    session.outcome ? `outcome: ${session.outcome}` : null,
    ...(Array.isArray(session.keyActions) ? session.keyActions : []),
  ].filter(Boolean).join(' — ');
}

/**
 * mapLegacySources(sources, { projectId, now, episodeTtlMs, tombstones,
 * resolveProjectId }) → { records, plan, skipped }
 */
export function mapLegacySources(sources, {
  projectId = null,
  now = null,
  episodeTtlMs = 90 * 24 * 60 * 60 * 1000,
  tombstones = [],
  resolveProjectId = null,
  existing = [],
} = {}) {
  const createdNow = Number.isFinite(now) ? now : Date.now();
  const doc = { tombstones: Array.isArray(tombstones) ? tombstones : [] };
  const records = [];
  const plan = [];
  let skipped = 0;
  // fingerprint → the project that holds it, seeded from the store so a rerun
  // (no marker yet) gives each project the id it got the first time.
  const owners = new Map(existing.map((r) => [r.source_fingerprint, r.project_id]));

  const emit = (spec, source, sourceKind) => {
    const sharedId = recordId(sourceKind, spec.type, spec.text);
    const sharedFp = fingerprint(spec.type, spec.text);
    let id = sharedId;
    let fp = sharedFp;
    const owner = owners.get(sharedFp);
    if (owner === undefined) {
      owners.set(sharedFp, spec.projectId ?? null);
    } else if (owner && spec.projectId && owner !== spec.projectId) {
      const qualified = `${spec.text}\u0000${spec.projectId}`;
      id = recordId(sourceKind, spec.type, qualified);
      fp = fingerprint(spec.type, qualified);
    }
    // A purge of the shared text also covers the other projects' copies.
    if (isTombstoned(doc, { id: sharedId, fingerprint: sharedFp })
      || isTombstoned(doc, { id, fingerprint: fp })) {
      plan.push({ id, source, action: 'tombstoned', reason: 'tombstone-precedence' });
      skipped += 1;
      return;
    }
    let record;
    try {
      record = createRecord({
        id,
        type: spec.type,
        scope: spec.scope,
        text: spec.text,
        provenance: spec.provenance,
        sourceFingerprint: fp,
        confidence: spec.confidence,
        createdBy: 'migration',
        projectId: spec.projectId ?? null,
        validUntil: spec.validUntil ?? null,
        meta: spec.meta ?? {},
        trustTier: spec.trustTier ?? 'legacy-unverified',
        reason: 'migration',
      });
    } catch {
      plan.push({ id, source, action: 'skip', reason: 'invalid-record' });
      skipped += 1;
      return;
    }
    if (Number.isFinite(spec.createdAt)) record.created_at = spec.createdAt;
    else record.created_at = createdNow;
    if (spec.status) record.status = spec.status;
    records.push(record);
    plan.push({ id, source, action: 'add', reason: 'mapped' });
  };

  // ── user memory ──
  const user = sources?.user;
  const userFile = sources?.userFile ?? 'user.json';
  if (user && typeof user === 'object') {
    for (const rule of Array.isArray(user.rules) ? user.rules : []) {
      if (typeof rule !== 'string' || !rule) continue;
      emit({
        type: 'project_rule', scope: 'user', text: rule,
        confidence: 1.0, provenance: 'legacy:user-rules', createdAt: user.updatedAt,
      }, userFile, 'user-rules');
    }
    const prefs = user.preferences && typeof user.preferences === 'object' ? user.preferences : {};
    for (const [key, value] of Object.entries(prefs)) {
      const text = `${key} = ${typeof value === 'string' ? value : JSON.stringify(value)}`;
      emit({
        type: 'derived_fact', scope: 'user', text,
        confidence: 1.0, provenance: 'legacy:user-preferences', createdAt: user.updatedAt,
      }, userFile, 'user-preferences');
    }
  }

  // ── project memory ──
  for (const entry of Array.isArray(sources?.projects) ? sources.projects : []) {
    const content = entry?.content ?? entry;
    const legacyId = entry?.id ?? content?.id ?? null;
    const file = entry?.file ?? `${legacyId ?? 'project'}.json`;
    if (!content || typeof content !== 'object') continue;

    // Alias conflict: only a VERIFIED mismatch is a conflict — a contested
    // ('ambiguous') name, or a name resolving to a registered identity that
    // provably differs from this project's own verified id. When the
    // migrating project has no verified binding (projectId null) the legacy
    // name is kept as-is: repo-scoped reads still reach it through the
    // registry's attested alias list, and keeping the id loses no data —
    // rebinding to a foreign id is what must never happen silently.
    if (typeof resolveProjectId === 'function' && legacyId) {
      const resolved = resolveProjectId(legacyId);
      if (resolved === 'ambiguous'
        || (resolved && resolved !== legacyId && projectId != null && resolved !== projectId)) {
        plan.push({
          id: `v1-${crypto.createHash('sha1').update(`project:${legacyId}`).digest('hex')}`,
          source: file,
          action: 'conflict',
          reason: `alias-collision:${resolved}`,
        });
        skipped += 1;
        continue;
      }
    }
    const pid = legacyId ?? projectId;
    const createdAt = content.updatedAt;

    for (const text of Array.isArray(content.conventions) ? content.conventions : []) {
      if (typeof text !== 'string' || !text) continue;
      emit({
        type: 'project_rule', scope: 'repo', text,
        confidence: 0.9, provenance: 'legacy:conventions', projectId: pid, createdAt,
      }, file, 'conventions');
    }
    for (const text of Array.isArray(content.activeRules) ? content.activeRules : []) {
      if (typeof text !== 'string' || !text) continue;
      emit({
        type: 'project_rule', scope: 'repo', text,
        confidence: 1.0, provenance: 'legacy:activeRules', projectId: pid, createdAt,
      }, file, 'activeRules');
    }
    for (const decision of Array.isArray(content.decisions) ? content.decisions : []) {
      if (!decision || typeof decision !== 'object') continue;
      const what = typeof decision.what === 'string' ? decision.what : '';
      if (!what) continue;
      const text = decision.why ? `${what} — ${decision.why}` : what;
      emit({
        type: 'derived_fact', scope: 'repo', text,
        confidence: 0.9, provenance: 'legacy:decisions', projectId: pid,
        // Where `what` ends, when its own text holds the separator.
        meta: what.includes(' — ') ? { whatLength: what.length } : {},
        createdAt: decision.when ?? createdAt,
      }, file, 'decisions');
    }
    const profileEntries = [
      ...(typeof content.architecture === 'string' && content.architecture ? [content.architecture] : []),
      ...(Array.isArray(content.techStack)
        ? content.techStack.filter((t) => typeof t === 'string' && t) : []),
    ];
    for (const text of profileEntries) {
      emit({
        type: 'derived_fact', scope: 'repo', text,
        confidence: 0.8, provenance: 'legacy:project-profile', projectId: pid, createdAt,
      }, file, 'project-profile');
    }
    for (const pc of Array.isArray(content.patternCandidates) ? content.patternCandidates : []) {
      if (!pc || typeof pc !== 'object' || typeof pc.text !== 'string' || !pc.text) continue;
      const legacyStatus = pc.status ?? 'pending';
      const meta = { ...pc, legacyStatus };
      const base = {
        text: pc.text, provenance: 'legacy:pattern-candidate', projectId: pid,
        createdAt: pc.detectedAt ?? createdAt, meta,
      };
      if (legacyStatus === 'approved') {
        emit({ ...base, type: 'project_rule', scope: 'repo', confidence: 0.9 }, file, 'pattern-candidate');
      } else if (legacyStatus === 'rejected') {
        emit({ ...base, type: 'derived_fact', scope: 'task', confidence: 0.4, status: 'archived' },
          file, 'pattern-candidate');
      } else {
        // Candidate isolation: pending candidates keep candidate trust and
        // never land as active records.
        emit({
          ...base, type: 'derived_fact', scope: 'task', confidence: 0.4,
          status: 'stale', trustTier: 'candidate',
        }, file, 'pattern-candidate');
      }
    }
  }

  // ── sessions ──
  for (const entry of Array.isArray(sources?.sessions) ? sources.sessions : []) {
    const session = entry?.session ?? entry;
    const file = entry?.file ?? 'sessions';
    if (!session || typeof session !== 'object') continue;
    const text = sessionText(session);
    if (!text) continue;
    const createdAt = toEpochMs(session.startedAt) ?? toEpochMs(session.endedAt);
    emit({
      type: 'episode', scope: 'session', text,
      confidence: 0.7, provenance: 'legacy:session',
      projectId: typeof session.projectId === 'string' ? session.projectId : projectId,
      createdAt,
      validUntil: createdAt != null ? createdAt + episodeTtlMs : null,
      meta: { legacyId: session.id ?? null },
    }, file, 'session');
  }

  // ── corrupt legacy files: counted, never treated as empty ──
  const corruptCount = Number.isFinite(sources?.corruptFiles) ? sources.corruptFiles : 0;
  const corruptNames = Array.isArray(sources?.corrupt) ? sources.corrupt : [];
  for (let i = 0; i < corruptCount; i += 1) {
    const name = corruptNames[i] ?? `corrupt-file-${i + 1}`;
    plan.push({
      id: `v1-${crypto.createHash('sha1').update(`corrupt:${name}`).digest('hex')}`,
      source: name,
      action: 'skip',
      reason: 'corrupt-legacy-file',
    });
    skipped += 1;
  }

  return { records, plan, skipped };
}

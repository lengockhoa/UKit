// knowledge.js — brief / promote / knowledge-hit lookup through memory v2 (never writes vectors).
import path from 'node:path';

import { mutateMemory } from '../memory/mutateMemory.js';
import { readRecordStore } from '../memory/recordStore.js';
import { buildRuntimePaths } from '../runtimePaths.js';
import { safeText, projectForModel } from './evidence.js';
import { redactText } from '../sensitiveValueScanner.js';
import { techPaths } from './store.js';
import fs from 'node:fs/promises';

const LOC = 'tech-intel:';

/** Records created by promote, with their evidence digest/profile (stored in record.meta). */
async function techRecords(projectRoot) {
  const store = await readRecordStore(buildRuntimePaths(projectRoot).memoryV2RecordsPath);
  return store.records.filter((r) => r.meta?.techIntel);
}

/** {hit, stale[]} for a target relPath at a given digest + profile. */
export async function findKnowledge(projectRoot, { relPath, digest, profileId }) {
  try {
    const recs = (await techRecords(projectRoot)).filter((r) => r.meta.techIntel.relPath === relPath && r.status !== 'archived');
    const hit = recs.find((r) => r.status === 'active' && r.meta.techIntel.digest === digest && r.meta.techIntel.profileId === profileId);
    const stale = recs.filter((r) => r.status === 'active' && r.meta.techIntel.digest !== digest);
    return { hit: Boolean(hit), record: hit ?? null, stale };
  } catch { return { hit: false, record: null, stale: [] }; }
}

export async function markStale(projectRoot, records, { homeDir } = {}) {
  let n = 0;
  for (const r of records) {
    try {
      const res = await mutateMemory({ kind: 'project', projectRoot, homeDir }, { op: 'update', actor: 'agent', payload: { id: r.id, patch: { status: 'stale' } }, expectedRevision: r.revision });
      if (res?.status === 'ok') n += 1;
    } catch { /* knowledge is best-effort */ }
  }
  return n;
}

/** promote: candidate derived_fact with a command evidence ref. Only the projected claim is stored. */
export async function promoteClaim(projectRoot, envelope, claim, { homeDir } = {}) {
  const text = redactText(String(claim ?? '')).text.replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!text) return { ok: false, code: 'knowledge-unavailable', detail: 'empty claim' };
  const payload = {
    type: 'derived_fact', scope: 'repo', text: `[tech-intel ${envelope.target?.relPath}] ${text}`,
    provenance: `tech-intel:${envelope.evidenceId}`, createdBy: 'tech-intel', trustTier: 'candidate', reason: 'manual',
    evidence: [
      { kind: 'file', locator: path.relative(projectRoot, path.join(techPaths(projectRoot).envelopes, `${envelope.evidenceId}.json`)), observed_at: Date.now(), fingerprint: envelope.target?.digest ?? null, trust_tier: 'candidate' },
      { kind: 'command', locator: `${LOC}${envelope.evidenceId}`, observed_at: Date.now(), fingerprint: envelope.target?.digest ?? null, trust_tier: 'candidate' },
    ],
    meta: { techIntel: { evidenceId: envelope.evidenceId, relPath: envelope.target?.relPath, digest: envelope.target?.digest, reaVersion: envelope.provider?.reaVersion, profileId: envelope.provider?.profileId } },
  };
  try {
    const res = await mutateMemory({ kind: 'project', projectRoot, homeDir }, { op: 'add', actor: 'agent', payload });
    if (res?.status === 'ok' || res?.status === 'duplicate') return { ok: true, status: res.status, recordId: res.record?.id ?? null };
    return { ok: false, code: 'knowledge-unavailable', detail: `${res?.status}${res?.reason ? `:${res.reason}` : ''}` };
  } catch (e) {
    return { ok: false, code: 'knowledge-unavailable', detail: String(e?.message ?? e).slice(0, 160) };
  }
}

/** brief: compact evidence file for `sol-review advise --evidence-file`. */
export async function writeBrief(projectRoot, envelope, { claim } = {}) {
  const dir = path.join(techPaths(projectRoot).root, 'briefs');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${envelope.evidenceId}.md`);
  await fs.writeFile(file, `${projectForModel(envelope, { claim })}\n`, { mode: 0o600 });
  return file;
}
void safeText;

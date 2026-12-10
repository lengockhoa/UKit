// V5-01 (302/304/307): required material (an attached appendix) that a master references but that is not readable
// at intake. The reference is recorded on the SAME mission (<mission>/materials.json); when the file appears, the next
// capture ingests it as a prompt of that mission (never a new mission/goal) and records what it unlocked.
//   detectMaterials({projectRoot, missionId, promptId, text, readFile}) -> {missing:[ref]}   (call after the master is applied)
//   refreshMaterials({projectRoot, missionId, sessionKey, readFile, ingest}) -> Promise<[{ref, promptId, unlocked}]>
//   listMaterials(projectRoot, missionId) -> record[]
import fs from 'node:fs';
import path from 'node:path';
import { appendEvent, missionDir } from './store.mjs';
import { fenceSkipLines } from './classify.mjs';

const REF = /(?:appendix|appendices|attachment|attached|phụ lục|đính kèm)[^\n]{0,80}?[`"'(\[]?([\w][\w./-]*\.(?:md|txt|json|csv|ya?ml))\b/gi;
// Project config/lock/secret-looking files are never adopted as material even when a master calls them "attached".
const NOT_MATERIAL = /(?:^|\/)(?:package(?:-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|tsconfig[^/]*\.json|\.[^/]+|[^/]*(?:secret|credential)[^/]*|[^/]*\.(?:pem|key|p12|pfx))$/i;
const file = (projectRoot, mid) => path.join(missionDir(projectRoot, mid), 'materials.json');

export function listMaterials(projectRoot, mid) {
  try { const j = JSON.parse(fs.readFileSync(file(projectRoot, mid), 'utf8')); return Array.isArray(j.materials) ? j.materials : []; } catch { return []; }
}
function save(projectRoot, mid, materials) {
  const f = file(projectRoot, mid);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, materials }));
  fs.renameSync(tmp, f);
}

export function detectMaterials({ projectRoot, missionId, promptId, text, readFile }) {
  const refs = new Set();
  const lines = String(text ?? '').split(/\r?\n/);
  const skip = fenceSkipLines(lines);
  const body = lines.filter((_, i) => !skip.has(i)).join('\n');
  for (const m of body.matchAll(REF)) if (!NOT_MATERIAL.test(m[1]) && !m[1].split('/').includes('..')) refs.add(m[1]);
  const have = listMaterials(projectRoot, missionId);
  const missing = [];
  for (const ref of refs) {
    if (have.some((x) => x.ref === ref)) continue;
    const r = readFile(projectRoot, ref);
    if (r.ok) continue; // present at intake: nothing to track
    have.push({ ref, promptId, status: 'missing', reason: r.reason, firstSeen: Date.now() });
    missing.push(ref);
  }
  if (missing.length) save(projectRoot, missionId, have);
  return { missing };
}

export async function refreshMaterials({ projectRoot, missionId, sessionKey, readFile, ingest }) {
  const mats = listMaterials(projectRoot, missionId);
  const out = [];
  for (const m of mats) {
    if (m.status !== 'missing') continue;
    const r = readFile(projectRoot, m.ref);
    if (!r.ok) continue;
    const res = await ingest(r.text, m);
    if (!res?.promptId) continue; // not recorded: stays missing and is retried next capture, never silently lost
    m.status = 'available';
    m.availableAt = Date.now();
    m.ingestedPromptId = res.promptId;
    m.unlocked = res.unlocked || { reqIds: [], taskIds: [] };
    out.push({ ref: m.ref, promptId: m.ingestedPromptId, unlocked: m.unlocked });
    await appendEvent(projectRoot, missionId, { kind: 'material.available', dedupeKey: `${m.ref}:${m.promptId}`, sessionKey, data: { ref: m.ref, forPrompt: m.promptId, unlocked: m.unlocked } });
  }
  if (out.length) save(projectRoot, missionId, mats);
  return out;
}

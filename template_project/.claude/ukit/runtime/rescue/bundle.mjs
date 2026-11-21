// bundle.mjs - layered restoration bundle (WP-R3). Contract consumed by WP-R4:
//   buildBundle(recon, {maxChars}) -> {text, sha256, layers:{L1,L2,L3}, sessionId, reconcile}
//   writeBundle(projectRoot, bundle) -> {bundlePath, latestPath}; writes .ukit/storage/rescue/bundle-<sha8>.md and
//   latest.json {bundlePath, sha256, createdAt, sessionId}.
// Budgets: L1 <= 1500, L2 <= 4500, L3 pointers only; total <= min(6000, maxChars). Deterministic.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const HEADER = 'MISSION RESTORE (UKit rescue) — authoritative state from disk; the compacted summary is not authoritative; context refresh is not an authorization refresh.';
export const L1_MAX = 1500;
export const L2_MAX = 4500;
export const TOTAL_MAX = 6000;
export const MAX_REQUIREMENTS = 12;

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length <= n ? t : `${t.slice(0, Math.max(0, n - 1))}…`;
};

/** Join lines but never exceed `max`; whole lines only, the final line is clipped. Returns {text, dropped}. */
function fit(lines, max) {
  const out = [];
  let used = 0;
  let dropped = 0;
  for (const l of lines) {
    const cost = l.length + (out.length ? 1 : 0);
    if (used + cost <= max) { out.push(l); used += cost; continue; }
    const room = max - used - (out.length ? 1 : 0);
    if (!dropped && room > 40) { out.push(clip(l, room)); used = max; }
    dropped += 1;
  }
  return { text: out.join('\n'), dropped };
}

export function buildBundle(recon = {}, { maxChars = TOTAL_MAX } = {}) {
  const items = Array.isArray(recon.items) ? recon.items : [];
  const total = Math.max(400, Math.min(TOTAL_MAX, Number(maxChars) || TOTAL_MAX));
  const avail = total - HEADER.length - 3;
  const l3Cap = Math.min(500, Math.floor(avail * 0.1));
  const l1Cap = Math.min(L1_MAX, Math.floor(avail * 0.3));
  const l2Cap = Math.min(L2_MAX, avail - l1Cap - l3Cap);
  const by = (kind) => items.filter((i) => i.kind === kind);
  const prompts = by('prompt');
  const todos = by('todo');
  const g = recon.git || {};
  const mismatch = Array.isArray(recon.identityMismatch) ? recon.identityMismatch : [];
  const pendingTodo = todos.find((t) => t.status !== 'completed');
  const latest = prompts[prompts.length - 1];
  const activeText = pendingTodo ? pendingTodo.text : (latest ? latest.text : '');
  const acLines = String(latest?.text || '').split(/(?<=[.!?\n])\s+/).filter((l) => /\b(accept|criteria|must|should|verify|test)/i.test(l)).slice(0, 3);
  const blockers = items.filter((i) => i.class === 'BLOCKED');
  const unknownCritical = !prompts.length;

  const l1 = [];
  l1.push(`Repo: ${clip(path.basename(String(recon.projectRoot || '')) || '?', 60)} | branch: ${g.ok ? g.branch : 'UNKNOWN'} | HEAD: ${g.ok ? g.head.slice(0, 12) : 'UNKNOWN'} | dirty: ${g.ok ? g.dirty : 'UNKNOWN'}`);
  l1.push('Verify HEAD/branch (git rev-parse HEAD; git status) before mutating anything.');
  if (mismatch.length) l1.push(`RECONCILE BEFORE MUTATING: identity mismatch (${mismatch.map((m) => clip(m, 100)).join('; ')}). Inspect git state read-only, report to the owner, then continue.`);
  if (recon.ownerStop) l1.push('STOP: owner STOP is in effect — do not start tools, edits or subagents until the owner sends a new request.');
  for (const b of blockers.slice(0, 3)) l1.push(`BLOCKED: ${clip(b.text, 160)}`);
  if (unknownCritical) l1.push('UNKNOWN: no original user prompt could be recovered. Do not invent requirements or decisions; ask the owner to restate the goal.');
  else l1.push(`Active task [${pendingTodo ? 'todo, INFERRED_UNVERIFIED' : `prompt ${latest.id}`}]: ${clip(activeText, 260)}`);
  l1.push(acLines.length ? `Acceptance criteria (verbatim, ${latest.id}): ${clip(acLines.join(' '), 300)}` : 'Acceptance criteria: UNKNOWN (not recoverable; confirm with the owner before declaring done).');
  const unresolved = items.filter((i) => i.kind === 'tool-unresolved' || i.kind === 'subagent-active');
  const pend = prompts.filter((p) => p.pendingExecution);
  l1.push(`Next action: ${pend.length ? `execute journaled-but-unexecuted prompt ${pend.map((p) => p.id).join(', ')}` : mismatch.length ? 'reconcile identity, then resume the active task' : unknownCritical ? 'ask the owner for the goal' : 'resume the active task; re-check state read-only first'}.`);
  const L1 = fit(l1, l1Cap);

  const l2 = ['Requirements (verbatim prompts, class RECOVERED_FROM_SOURCE; later prompts supersede earlier on conflict):'];
  const reqs = prompts.slice(-MAX_REQUIREMENTS);
  const perReq = Math.max(80, Math.min(400, Math.floor((l2Cap * 0.6) / Math.max(1, reqs.length))));
  for (const p of reqs) l2.push(`- [${p.id}]${p.supersedes ? ' (may supersede earlier)' : ''} ${clip(p.text, perReq)}`);
  if (prompts.length > reqs.length) l2.push(`- ${prompts.length - reqs.length} earlier prompt(s) omitted from this layer; retrieve by id from the journal/transcript (L3).`);
  const decisions = prompts.filter((p) => p.supersedes).slice(-4);
  if (decisions.length) l2.push(`Decisions/supersessions to honor: ${decisions.map((p) => `[${p.id}] ${clip(p.text, 90)}`).join(' | ')}`);
  const receipts = by('receipt');
  l2.push(`Verified evidence (receipts): ${receipts.length ? receipts.slice(-5).map((r) => `${r.receiptKind}: ${clip(r.text, 70)}${r.migration ? ' [migration applied; do not re-run]' : ''}`).join(' | ') : 'none'}`);
  const pendTodos = todos.filter((t) => t.status !== 'completed');
  const doneTodos = todos.filter((t) => t.status === 'completed');
  if (pendTodos.length) l2.push(`Pending todos (INFERRED_UNVERIFIED): ${pendTodos.slice(0, 6).map((t) => clip(t.text, 70)).join(' | ')}`);
  if (doneTodos.length) l2.push(`Todos marked completed but NOT verified: ${doneTodos.slice(0, 6).map((t) => clip(t.text, 60)).join(' | ')} - re-verify before relying on them.`);
  for (const f of by('failure').slice(-3)) l2.push(`Failure: ${clip(f.text, 120)}`);
  for (const d of by('denied').slice(-3)) l2.push(`Denied operation (do not repeat): ${clip(d.text, 120)}`);
  for (const u of unresolved.slice(0, 4)) l2.push(`UNKNOWN: ${clip(u.text, 120)} - reconcile read-only before repeating (${u.kind}).`);
  const dirty = by('git-dirty')[0];
  if (dirty) l2.push(`Uncommitted work: ${clip(dirty.text, 220)} - do not discard.`);
  const claim = by('assistant-claim')[0];
  if (claim) l2.push(`Last assistant claim (INFERRED_UNVERIFIED): ${clip(claim.text, 160)}`);
  const L2 = fit(l2, l2Cap);

  const l3 = ['Pointers (load on demand, not inlined):'];
  if (recon.transcriptPath) l3.push(`- transcript: ${clip(recon.transcriptPath, 160)}`);
  if (recon.missionId) l3.push(`- mission journal: .ukit/storage/mission/${clip(recon.missionId, 40)}/`);
  if (recon.ledgerFile) l3.push(`- execution ledger: ${clip(recon.ledgerFile, 150)}`);
  l3.push('- rescue events: .ukit/storage/rescue/events.jsonl');
  const L3 = fit(l3, l3Cap);

  const text = [HEADER, L1.text, L2.text, L3.text].filter(Boolean).join('\n\n').slice(0, total);
  const sha256 = crypto.createHash('sha256').update(text).digest('hex');
  return {
    text, sha256, sessionId: String(recon.sessionId || ''), reconcile: mismatch.length > 0,
    layers: { L1: L1.text, L2: L2.text, L3: L3.text, omitted: { L1: L1.dropped, L2: L2.dropped, L3: L3.dropped } },
  };
}

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

export async function writeBundle(projectRoot, bundle) {
  const dir = path.join(projectRoot, '.ukit', 'storage', 'rescue');
  await fsp.mkdir(dir, { recursive: true });
  const bundlePath = path.join(dir, `bundle-${bundle.sha256.slice(0, 8)}.md`);
  await writeAtomic(bundlePath, bundle.text);
  const latestPath = path.join(dir, 'latest.json');
  await writeAtomic(latestPath, JSON.stringify({
    bundlePath, sha256: bundle.sha256, createdAt: new Date().toISOString(), sessionId: bundle.sessionId || '',
  }));
  return { bundlePath, latestPath };
}

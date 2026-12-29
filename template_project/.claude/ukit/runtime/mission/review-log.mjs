// V5-10: every review of a task leaves the command that ran, who ran it and how it ended in the task's own record.
// Sol is advice: its record never proves a requirement and never satisfies a release gate (that is the plan's `review` evidence).
// UVE 052/098: a review names the exact candidate it looked at, and `candidateResults` reads the journal back per candidate, so
// test runs, reused results, reviews and releases are found in one place.
import { candidateOf, producerOf } from './evidence.mjs';
import { reusedTests } from './test-selection.mjs';
import { redactText } from './redact.mjs';
import { appendEvent, readActive, readEventsOfKinds } from './store.mjs';

const cut = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const same = (a, b) => a?.head === b?.head && a?.dirtySha === b?.dirtySha;
// The reviewed candidate is the one the review STARTED on; files that moved meanwhile are named, never silently rebound.
const boundTo = (projectRoot, candidate) => { const now = candidateOf(projectRoot); return { candidate: candidate ?? now, ...(candidate && !same(candidate, now) ? { movedDuringReview: true } : {}) }; };

export async function recordReviewRun({ projectRoot, sessionKey, command, status, outcome = '', open = 0, ref = '', candidate = null } = {}) {
  try {
    const key = String(sessionKey || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
    // Only the session's own task: another session's active mission is never written to.
    const missionId = key ? readActive(projectRoot)?.sessions?.[key]?.missionId : null;
    if (!missionId || !command || !status) return { ok: false, reason: 'no-mission' };
    const data = { reviewer: 'sol', command: cut(command, 80), evidenceOwner: producerOf({ sessionKey: key }).session, status: cut(status, 30), outcome: cut(outcome, 40), open: Number(open) || 0, gate: 'none', ref: cut(ref, 120), ...boundTo(projectRoot, candidate) };
    const r = await appendEvent(projectRoot, missionId, { kind: 'review.run', sessionKey: key, data });
    return { ok: Boolean(r?.ok), missionId };
  } catch { return { ok: false, reason: 'error' }; }
}

/** The verdict and the findings of a code-reviewer answer (`## Reviewer Verdict` block); null when it has no verdict. */
export function parseVerdict(text) {
  const t = String(text ?? ''); const at = t.lastIndexOf('## Reviewer Verdict'); const body = at < 0 ? t : t.slice(at);
  const verdict = /^\s*VERDICT:\s*(APPROVED[-_ ]WITH[-_ ]MINOR|APPROVED|CHANGES[-_ ]REQUESTED|CRITICAL(?:[-_ ]BLOCK)?)\s*$/im.exec(body)?.[1];
  if (!verdict) return null;
  const findings = []; let severity = '';
  for (const line of body.split(/\r?\n/)) {
    const h = /^\s*(critical|important|minor):\s*(.*)$/i.exec(line); if (h) { severity = h[1].toLowerCase(); continue; }
    if (/^\S/.test(line)) severity = '';
    const f = severity && /^\s*-\s+(?:file:\s*)?(\S+?:\d+(?:-\d+)?)\s*(?:—|–|-|:)\s*(.+)$/.exec(line);
    if (f) findings.push({ severity, at: cut(f[1], 160), what: cut(redactText(f[2]).text, 200) });
  }
  return { verdict: verdict.toUpperCase().replace(/[_ ]/g, '-').replace('CRITICAL-BLOCK', 'CRITICAL'), findings };
}

/** The answer of a finished code-reviewer worker, bound to the candidate its dispatch was started on. */
export async function recordWorkerReview({ projectRoot, missionId, sessionKey, toolUseId, text } = {}) {
  try {
    const found = parseVerdict(text); if (!found || !missionId || !toolUseId) return { ok: false, reason: 'no-verdict' };
    const d = readEventsOfKinds(projectRoot, missionId, ['dispatch']).findLast((e) => e.data?.toolUseId === toolUseId && e.sessionKey === sessionKey)?.data;
    if (!d?.reviewOf) return { ok: false, reason: 'not-a-review' };
    const r = await appendEvent(projectRoot, missionId, { kind: 'review.run', dedupeKey: `review.run:${sessionKey}:${toolUseId}`, sessionKey, data: { reviewer: 'code-reviewer', command: `dispatch ${cut(toolUseId, 80)}`, evidenceOwner: producerOf({ sessionKey }).session, status: 'done', outcome: found.verdict, open: found.findings.length, gate: 'none', ref: cut(toolUseId, 120), findings: found.findings.slice(0, 20), ...(found.findings.length > 20 ? { findingsCut: found.findings.length - 20 } : {}), ...boundTo(projectRoot, d.reviewOf) } });
    return { ok: Boolean(r?.ok), verdict: found.verdict };
  } catch { return { ok: false, reason: 'error' }; }
}

const label = (c) => (c?.head ? `${c.head.slice(0, 12)}${c.dirtySha && c.dirtySha !== CLEAN ? ` + changes ${c.dirtySha}` : ''}` : 'no candidate recorded');
const CLEAN = 'da39a3ee5e6b'; // sha1 of an empty diff

/** Every recorded result of the task grouped by the exact candidate it is about, oldest first: runner, cache, review, release. */
export function candidateResults(projectRoot, missionId) {
  const groups = new Map();
  const add = (c, row) => { const k = label(c); if (!groups.has(k)) groups.set(k, { candidate: k, results: [] }); groups.get(k).results.push(row); };
  for (const e of readEventsOfKinds(projectRoot, missionId, ['verify.run', 'review.run', 'release.record'])) {
    const d = e.data ?? {}; const at = new Date(e.ts).toISOString();
    if (e.kind === 'verify.run') {
      // The same words run in another folder are another check; a record naming none ran at the project root.
      const where = d.folder ? { folder: d.folder } : {};
      add(d.candidate, { type: 'runner', at, what: d.command, ...where, result: d.status, ...(Number.isInteger(d.observed?.executedTests) ? { executedTests: d.observed.executedTests } : {}), sha256: d.observed?.sha256 });
      const reused = Number.isInteger(d.observed?.reusedFiles) ? d.observed.reusedFiles : reusedTests(d.observed?.output);
      if (reused) add(d.candidate, { type: 'cache', at, what: d.command, ...where, result: `${reused} test file(s) answered from stored evidence` });
    } else if (e.kind === 'review.run') add(d.candidate, { type: 'review', at, what: `${d.reviewer}: ${d.command}`, result: d.outcome || d.status, open: d.open, ...(d.findings?.length ? { findings: d.findings } : {}), ...(d.movedDuringReview ? { movedDuringReview: true } : {}) });
    else add(d.gitHead ? { head: d.gitHead, dirtySha: CLEAN } : null, { type: 'release', at, what: `${d.version} (${d.tag})`, result: d.verifiedRef ? `verified: ${d.verifiedRef}` : 'recorded, not verified', ...(d.consumerRef ? { consumer: d.consumerRef } : {}), ...(d.integrity ? { integrity: d.integrity } : {}) });
  }
  return [...groups.values()];
}
export function renderResults(groups) {
  const L = [];
  for (const g of groups) {
    L.push(`candidate ${g.candidate}`);
    for (const r of g.results) {
      L.push(`  ${r.type.padEnd(7)} ${r.at} ${cut(r.what, 120)}${r.folder ? ` [in ${cut(r.folder, 120)}]` : ''} -> ${r.result}${r.executedTests != null ? ` (${r.executedTests} tests executed)` : ''}${r.movedDuringReview ? ' (files changed while it ran)' : ''}`);
      for (const f of r.findings ?? []) L.push(`          ${f.severity} ${f.at} ${f.what}`);
    }
  }
  return L.join('\n');
}

/** Two lines at most: the last advisory review, and the independent review the release gate reads. */
export function reviewLines(projectRoot, missionId, planState = null) {
  const lines = [];
  const e = readEventsOfKinds(projectRoot, missionId, ['review.run']).at(-1)?.data;
  if (e) lines.push(`review: ${e.command} -> ${e.status}${e.outcome && e.outcome !== e.status ? ` (${e.outcome}, ${e.open} open)` : ''}; run by session ${e.evidenceOwner}; advice only, no gate`);
  const g = (planState?.evidence || []).filter((x) => x.kind === 'review').at(-1);
  if (g) lines.push(`review gate: ${g.ref} -> ${g.ok ? 'accepted' : 'refused'}${g.command ? ` by ${g.command}` : ''}; recorded by session ${g.by?.session ? producerOf({ sessionKey: g.by.session }).session : 'unknown'}${planState.candidate && g.candidate !== planState.candidate.id ? '; for another candidate' : ''}`);
  return lines;
}

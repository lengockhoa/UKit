// Mission closure check (V5-10). closureCheck({projectRoot, missionId?, sessionKey?}) -> report, never throws.
//   Reconciles the WHOLE graph (every live requirement extracted from user prompts) against verified ACs.
//   report = {verdict:'closable'|'not-closable', status:'ok'|'refused'|'open'|'unverified'|'no-mission', missionId, requirements:{total,satisfied},
//             unverified:[{id,reason:'no-task'|'unverified-ac'}], refused:[{id,promptId,reason}], warnings:[{id,code}],
//             openJobs:[...], ownerStop:{promptId}|null, goalStopped:{goalId,ts}|null, blockers:[...], items:[string],
//             audit:[{id,promptId,outcome:'satisfied'|'stale'|'unverified'|'refused',results:[{acId,kind,ref,taskRevision}]}]}
//   A requirement counts as satisfied only if it has verified AC evidence AND its source prompt is readable in full
//   (readPromptText complete) AND its text carries no redacted region ([REDACTED:..]). Requirements carry a source span
//   {promptId,start,end} when the extractor located the sentence: refusal then = overlap with a [REDACTED:..] marker in the stored
//   text. Without a span, a prompt with redactions but a clean requirement text yields the warning 'span-unknown'.
import { candidateOf, evidenceStale } from './evidence.mjs';
import { isLiveReq, loadGraph, revisionStale, taskRevision } from './graph.mjs';
import { getPrompt, listPrompts, masterBindings, readPromptText } from './journal.mjs';
import { goalStatus } from './goal.mjs';
import { decisionValidity, readPlan, standingOwnerStop } from './plan.mjs';
import * as decisionScope from './decision-scope.mjs';
import { appendEvent, missionDir, readActive, readEvents, readEventsOfKinds, readJsonl } from './store.mjs';
import { guardController } from './controller.mjs';
import { listMaterials } from './materials.mjs';
import { claimOwners } from './worktree-binding.mjs';
import fs from 'node:fs';
import path from 'node:path';

// A requirement that asks to publish/release to npm obliges a publish receipt; dev-only missions carry no such obligation.
const normCmd = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const PUBLISH_RE = /\bnpm\s+publish\b|\bpublish\w*\b(?:[^.\n]|\.(?=\S)){0,40}\bnpm\b|\brelease\w*\s+(?:[\w@/.-]+\s+)?to\s+npm\b|\brelease\w*\s+(?:[\w@/.-]+\s+){0,4}v?\d+\.\d[\w.-]*\s+to\s+npm\b|(?:phát hành|xuất bản|đẩy|đăng)[^\n]{0,40}?\bnpm\b/iu;
const NEGATED_RE = /\b(?:don'?t|do not|never|without|no|not)\b[^.\n]{0,20}\bpublish|(?:không|đừng|chưa)\s[^.\n]{0,15}(?:publish|phát hành|xuất bản|đẩy|đăng)/iu;
const CONSUMER_RE = /\bconsumer (?:install|update|upgrade|test)|\bukit update\b|\b(install|update|upgrade)[- ]test\b/i;
const needsConsumerProof = (text, plan) => CONSUMER_RE.test(text || '') || (plan?.milestones || []).some((m) => CONSUMER_RE.test(`${m.title || ''}`)) || CONSUMER_RE.test(plan?.objective || '');
// V5-09: a historic mention ("the last release was published to npm by CI", "đã phát hành lên npm") is context, not a
// deliverable — unless the same text also asks for a publish in the present/imperative form.
const HISTORIC_RE = /\b(?:was|were|been|got|already|previously|last|earlier)\b[^.\n]{0,40}\bpublished\b|\bpublished\b[^\n]{0,60}\b(?:ago|yesterday|last (?:week|month|time|release)|earlier|previously)\b|(?:đã|vừa)\s+(?:được\s+)?(?:phát hành|xuất bản|đẩy|đăng)/iu;
const ASKS_RE = /\bnpm\s+publish\b|\bpublish(?!ed)\w*\b|(?:hãy|cần|sẽ|nhớ)\s[^.\n]{0,20}(?:phát hành|xuất bản|đẩy|đăng)/iu;
const historicOnly = (text) => HISTORIC_RE.test(text) && !ASKS_RE.test(text);
// "Cancel the npm publish", "I will publish it to npm myself": the words that take the publish back or keep it.
// Only those words are left out; any order to publish in the rest ("…, then npm publish") still counts.
const HANDED_BACK_RE = /\b(?:cancel|skip|postpone|abort)\s+(?:(?:the|this|that)\s+)?(?:npm\s+)?publish\b(?![ -](?:dry|jobs?|workflow|steps?|confirm\w*|approval|checks?|prompt|tests?|review|cũ|lỗi)(?!\p{L}))(?:\s+to\s+npm\b)?|\b(?:i|we)(?:'ll| will| shall)?\s+(?:do the\s+)?publish(?:(?!\s(?:and|then|but|so|or|before|after|when)\s)(?:[^.,;:!?\n]|[.:](?=\S))){0,50}\b(?:myself|ourselves)\b|(?<!\p{L})(?:hủy|huỷ|hoãn|khỏi|bỏ)\s(?:việc\s|cần\s)?(?:npm\s)?(?:publish|phát hành|xuất bản)(?![ -](?:dry|jobs?|workflow|steps?|confirm\w*|approval|checks?|prompt|tests?|review|cũ|lỗi)(?!\p{L}))(?:\slên)?(?:\snpm)?|(?<!\p{L})(?:anh|chị|tôi|mình)\s(?:sẽ\s)?tự\s(?:publish|phát hành|xuất bản|đẩy|đăng)/giu;
// One sentence that names the publish and takes it back, hands it over or limits it. A reminder ("do not forget
// to publish"), a question why it is not out yet or an order of steps ("only after CI is green") does not.
const TOPIC_RE = /publish|release(?!\s+notes?\b)|\bnpm\b|registry|phát hành|xuất bản/iu;
const KEEP_RE = /\b(?:do not|don'?t|never) (?:forget|skip|stop)\b|(?:đừng|không được) (?:quên|bỏ)|^\s*(?:why|when (?:will|is|are|do|does|did)|has|is|did|how come|(?:tại |vì )?sao|bao giờ|khi nào)(?!\p{L})|\bonly (?:after|when|once|if)\b|\bnot (?:just|only)\b|chỉ (?:sau )?khi(?!\p{L})|chưa\s*(?:\p{L}+\s*)?\?/iu;
const LIFT_RE = /\b(?:cancel\w*|abort\w*|skip|postponed?|later|hold|stop|don'?t|won'?t|do not|not(?! (?:just|only|on|yet)\b)|no|never|without|off|unpublished|myself|ourselves|to me|(?:only|just)(?! publish)|dry[- ]run|i(?:'ll| will)?\s+publish)\b|(?<!\p{L})(?:hủy|huỷ|hoãn|khỏi|bỏ|không|đừng|chưa|tự|thôi|chỉ|để (?:anh|chị|tôi|mình))(?!\p{L})/iu;
const liftsPublish = (text) => String(text || '').split(/(?<=[.!?;])\s|\n/).some((x) => TOPIC_RE.test(x) && LIFT_RE.test(x) && !KEEP_RE.test(x));
export const wantsPublish = (text) => { const t = String(text || '').replace(HANDED_BACK_RE, ' '); return PUBLISH_RE.test(t) && !NEGATED_RE.test(t) && !historicOnly(t); };

// V5-09: whether a requirement owes a publish is a recorded decision with the owner prompt it rests on. The wording above
// is read only while nothing is recorded, and the report says so (`basis: 'wording'`).
export const RELEASE_SCOPES = Object.freeze(['publish', 'prepare', 'dry-run', 'owner-publishes', 'cancelled', 'none']);
/** requirement id -> { kind, promptId, session, ts }: the latest decision of each requirement. */
export function releaseScopes(projectRoot, missionId) {
  const out = new Map();
  for (const e of readEventsOfKinds(projectRoot, missionId, ['release.scope'])) if (e.data?.reqId) out.set(e.data.reqId, { kind: e.data.scope, promptId: e.data.promptId, session: e.sessionKey || null, ts: e.ts });
  return out;
}
/**
 * Record what a requirement owes the registry. Taking the duty away needs the owner's own words: a prompt of the owner no
 * older than the requirement (a system message or an earlier prompt is refused), so an agent cannot wave a publish away.
 */
export async function setReleaseScope({ projectRoot, missionId, reqId, scope, promptId = null, sessionKey = null } = {}) {
  if (!RELEASE_SCOPES.includes(scope)) return { ok: false, reason: 'invalid-scope' };
  const gate = sessionKey ? await guardController({ projectRoot, missionId, sessionKey }) : { ok: true };
  if (!gate.ok) return { ok: false, reason: gate.reason, controllerHeld: true, ...(gate.holder ? { holder: gate.holder } : {}) };
  const req = (await loadGraph({ projectRoot, missionId })).state.reqs[reqId];
  if (!req || !isLiveReq(req)) return { ok: false, reason: 'unknown-requirement' };
  const ref = promptId || (scope === 'publish' ? req.promptId : null);
  const prompt = ref ? getPrompt(projectRoot, missionId, ref) : null; const n = (id) => Number(/(\d+)$/.exec(String(id))?.[1] ?? 0);
  if (!prompt || prompt.origin === 'system' || n(ref) < n(req.promptId)) return { ok: false, reason: 'owner-prompt-required' };
  // Neither the prompt that asks for the publish nor one about something else takes the duty away.
  if (scope !== 'publish') {
    const words = readPromptText(projectRoot, missionId, prompt).text || '';
    if (!liftsPublish(words) || (ref === req.promptId && wantsPublish(words))) return { ok: false, reason: 'prompt-does-not-lift-publish' };
  }
  const r = await appendEvent(projectRoot, missionId, { kind: 'release.scope', dedupeKey: `release.scope:${reqId}:${scope}:${ref}:${Date.now()}`, ...(sessionKey ? { sessionKey } : {}), data: { reqId, scope, promptId: ref } });
  return { ok: Boolean(r?.ok), reason: r?.reason, promptId: ref };
}

export async function closureCheck({ projectRoot, missionId, sessionKey = 'codex' } = {}) {
  const rep = { verdict: 'not-closable', status: 'no-mission', missionId: missionId || null, requirements: { total: 0, satisfied: 0 }, unverified: [], refused: [], warnings: [], openJobs: [], ownerStop: null, goalStopped: null, blockers: [], items: [] };
  try {
    const active = readActive(projectRoot);
    const mid = missionId || active?.sessions?.[sessionKey]?.missionId || active?.activeMissionId || null;
    if (!mid) return rep;
    rep.missionId = mid;
    const g = await loadGraph({ projectRoot, missionId: mid });
    // b30 (V5-09:438 / V5-10:415): a receipt is a claim about a run made outside UKit's observation. It counts as
    // acceptance evidence only when it is bound to run provenance: an executed-run binding (exit 0), content hashes
    // (--files), an origin this mission actually recorded (--job on a dispatch/job.start, --worktree claimed or
    // dispatched in), or a ref that resolves to a run/job this mission actually recorded (a journaled verify.run of
    // the same command or its result sha, a dispatch/job id, a successful mutation receipt). Origins are
    // existence-checked — a truthy id that names nothing recorded is a ghost, not provenance — and run resolution is
    // candidate-scoped: a run recorded on an older candidate never proves the current one. The journal is read lazily
    // and only when a receipt reaches the audit without any static binding.
    const plan = readPlan(projectRoot, mid);
    const curCand = candidateOf(projectRoot);
    const receiptProvenance = (() => {
      let cache = null;
      const journal = () => {
        if (!cache) {
          let evs = [];
          try { evs = readEvents(projectRoot, mid); } catch { evs = []; }
          const sameCand = (c) => Boolean(c && curCand && String(c.head || '') === String(curCand.head || '')
            && String(c.dirtySha || '') === String(curCand.dirtySha || ''));
          cache = {
            runs: evs.filter((e) => e.kind === 'verify.run' && e.data?.status === 'passed' && sameCand(e.data.candidate)),
            dispatches: new Set(evs.filter((e) => e.kind === 'dispatch' && e.data?.toolUseId).map((e) => String(e.data.toolUseId))),
            // work the controller gave to one named task proves that task only (an unnamed launch is bound to the active task as a guess)
            named: new Map(evs.filter((e) => e.kind === 'dispatch' && e.data?.toolUseId && e.data?.taskNamed && e.data?.taskId).flatMap((e) => [[String(e.data.toolUseId), e.data.taskId], [`dispatch-${e.data.toolUseId}`, e.data.taskId]])),
            worktrees: new Set([
              ...evs.filter((e) => e.kind === 'dispatch' && e.data?.worktree).map((e) => String(e.data.worktree)),
              ...Object.keys(claimOwners(projectRoot)),
            ]),
            mutations: (plan?.mutations || []).filter((m) => m.status === 'success'),
            // V5-08 (A16/A17): work whose recorded end is a failure, a timeout or a cancellation proves nothing, whatever a receipt
            // written while it still ran says. Work that ended well at any point keeps its provenance.
            failed: (() => {
              const ends = evs.filter((e) => /^(job|goal\.job|dispatch)\.end$/.test(e.kind))
                .map((e) => [String(e.data?.jobId || e.data?.taskId || e.data?.toolUseId || ''), /^(success|completed)$/.test(String(e.data?.outcome || e.data?.status || ''))]);
              const good = new Set(ends.filter(([, ok]) => ok).map(([id]) => id));
              return new Set(ends.filter(([id, ok]) => id && !ok && !good.has(id)).map(([id]) => id));
            })(),
            planJobs: new Set([
              ...evs.filter((e) => e.kind === 'job.start' && e.data?.jobId).flatMap((e) => [String(e.data.jobId), String(e.data.hostId || e.data.jobId)]), // recorded jobs by either id, plan or not
              ...(plan?.jobs || []).map((j) => String(j.jobId || '')),
            ]),
          };
        }
        return cache;
      };
      return {
        runOf: (ref, folder = '') => {
          const want = normCmd(ref);
          // The same words typed in another folder are another check.
          return journal().runs.find((e) => (normCmd(e.data?.command || e.data?.invocation) === want && (e.data?.folder || '') === folder)
            || (e.data?.observed?.sha256 && String(ref).includes(e.data.observed.sha256))) || null;
        },
        jobOf: (ref, taskId) => ((journal().dispatches.has(String(ref)) || journal().planJobs.has(String(ref))) && !journal().failed.has(String(ref))
          && (!taskId || !journal().named.has(String(ref)) || journal().named.get(String(ref)) === taskId) ? ref : null),
        worktreeOf: (wt) => {
          const w = String(wt ?? '');
          if (journal().worktrees.has(w)) return w;
          try { const r = fs.realpathSync(w); return journal().worktrees.has(r) ? r : null; } catch { return null; }
        },
        mutationOf: (ref) => journal().mutations.find((m) => normCmd(m.ref || '') === normCmd(ref)) || null,
      };
    })();
    const receiptBound = (e) => Boolean(
      (e.runBound && e.runBound.exitCode === 0)
      || (Array.isArray(e.files) && e.files.length > 0 && e.hashes)
      || (e.jobId && receiptProvenance.jobOf(e.jobId, e.taskId))
      || (e.worktree && receiptProvenance.worktreeOf(e.worktree))
      || receiptProvenance.runOf(e.ref, e.folder || '') || receiptProvenance.jobOf(e.ref, e.taskId) || receiptProvenance.mutationOf(e.ref),
    );
    // A requirement whose verified ACs rest only on unbound receipts does not satisfy the audit: the acceptance
    // decision would rest on free-text claims instead of preserved relevant behavior (V5-09:438 / V5-10:415).
    const establishes = (r) => {
      const acs = Object.values(g.state.acs).filter((a) => a.reqId === r.id && a.status === 'verified');
      return acs.length > 0 && acs.every((a) => (a.evidence || []).some((e) => e.kind !== 'receipt' || receiptBound(e)));
    };
    // Per-file invalidation: an AC whose evidence covers a file that changed since is not verified.
    const staleAcs = new Map();
    for (const ac of Object.values(g.state.acs)) {
      // An unbound receipt never keeps an AC fresh once a record with provenance exists beside it.
      const proven = (ac.evidence || []).filter((e) => e.kind !== 'receipt' || receiptBound(e));
      const evs = proven.length ? proven : ac.evidence || [];
      const why = () => [...new Set((ac.evidence || []).map((e) => evidenceStale(projectRoot, e, curCand)?.reason).filter(Boolean))].join(',') || undefined;
      if (ac.status !== 'verified' || !evs.length) continue;
      // V5-08: a receipt without run provenance is a claim. It proves nothing by itself, so it cannot renew proof that is stale either.
      const proof = evs.filter((e) => e.kind !== 'receipt' || receiptBound(e));
      const counted = proof.length ? proof : evs;
      const verdicts = evs.map((e) => evidenceStale(projectRoot, e, curCand));
      // Evidence minted for an older revision of the task (steering bumped it since) no longer counts.
      const rev = taskRevision(g.state.tasks[ac.taskId]);
      if (counted.every((e) => revisionStale(e, rev))) {
        const known = counted.map((e) => e.taskRevision).filter(Number.isInteger);
        staleAcs.set(ac.id, { files: [], reason: known.length ? 'revision-changed' : 'revision-unknown' });
        const t = g.state.tasks[ac.taskId];
        (rep.recovery ||= []).push({ id: ac.reqId || t?.reqIds?.[0], taskId: ac.taskId, provenRevision: known.length ? Math.max(...known) : null, currentRevision: rev, steeredBy: t?.revisedBy || null });
        continue;
      }
      if (counted.every((e) => verdicts[evs.indexOf(e)])) staleAcs.set(ac.id, { files: [...new Set(verdicts.flatMap((v) => v?.files || []))], reason: why() });
      else if (evs.every((e) => !e.files?.length)) (rep.candidateUnbound ||= []).push(ac.id);
    }
    // V5-13: a check run later on the same state and failing outweighs an earlier pass, until a newer run or proof. Only a
    // run that contradicts the pass counts: the integrated `all` check, or the very command the pass rests on.
    const lastRun = new Map();
    for (const e of readEventsOfKinds(projectRoot, mid, ['verify.run'])) for (const x of e.data?.expected || []) {
      const contradicts = e.data.target === 'all' || g.state.acs[x.ac]?.evidence?.some((ev) => String(ev.ref ?? '').slice(0, 400) === e.data.invocation);
      if (e.data.status !== 'failed' || contradicts) lastRun.set(x.ac, e);
    }
    for (const [acId, e] of lastRun) {
      const ac = g.state.acs[acId];
      if (e.data.status !== 'failed' || ac?.status !== 'verified' || staleAcs.has(acId)) continue;
      if ((ac.evidence || []).some((ev) => Number(ev.ts) > Number(e.ts))) continue;
      if (!evidenceStale(projectRoot, { candidate: e.data.candidate, env: e.data.env }, curCand)) staleAcs.set(acId, { files: [], reason: 'later-run-failed' });
    }
    const missing = new Set(g.isComplete().missing);
    const staleOf = new Map();
    for (const [acId, { files, reason }] of staleAcs) {
      const reqId = g.state.acs[acId].reqId || g.state.tasks[g.state.acs[acId].taskId]?.reqIds?.[0];
      if (reqId) { missing.add(reqId); const o = staleOf.get(reqId) || { files: [] }; o.files.push(...files); if (reason) o.reason = reason; staleOf.set(reqId, o); }
    }
    rep.stale = [];
    // Reconcile every captured requirement: satisfied (below), deferred/cancelled with a reason, or superseded/answered; anything else was dropped.
    rep.deferred = []; rep.cancelled = []; rep.superseded = []; rep.dropped = []; rep.restrictions = [];
    // A replaced requirement leaves the live graph for the archive; the owner still sees what replaced it.
    for (const e of readJsonl(path.join(missionDir(projectRoot, mid), 'graph-archive'))) {
      const r = e?.kind === 'reqs' ? e.item : null;
      if (r?.status === 'superseded' && !g.state.reqs[r.id] && !rep.superseded.some((x) => x.id === r.id)) rep.superseded.push({ id: r.id, by: r.supersededBy || null });
    }
    for (const r of Object.values(g.state.reqs)) {
      if (!r) continue;
      if (r.status === 'superseded' || r.status === 'answered') { rep.superseded.push({ id: r.id, by: r.supersededBy || null }); continue; }
      if (r.status === 'deferred' || r.status === 'cancelled') {
        const reason = String(r.reason || '').trim();
        if (!reason) rep.dropped.push({ id: r.id, reason: `${r.status}-without-reason` });
        else (r.status === 'deferred' ? rep.deferred : rep.cancelled).push({ id: r.id, reason });
        continue;
      }
      if (r.status !== 'active' && r.status !== 'conflict') rep.dropped.push({ id: r.id, reason: 'unknown-status' });
      // V5-01: a pure restriction has no task and no proof of its own; it is named, not counted and not a reason to refuse.
      else if (r.kind === 'prohibition' && !isLiveReq(r)) rep.restrictions.push({ id: r.id, promptId: r.promptId, text: String(r.text || '').slice(0, 200) });
    }
    const reqs = Object.values(g.state.reqs).filter(isLiveReq);
    rep.requirements.total = reqs.length;
    const promptCache = new Map();
    const src = (pid) => {
      if (!promptCache.has(pid)) {
        const rec = getPrompt(projectRoot, mid, pid);
        const t = rec ? readPromptText(projectRoot, mid, rec) : null;
        promptCache.set(pid, { rec, complete: t ? t.complete : false, text: t?.text ?? null });
      }
      return promptCache.get(pid);
    };
    for (const r of reqs) {
      if (staleOf.has(r.id)) { const o = staleOf.get(r.id); rep.stale.push({ id: r.id, files: [...new Set(o.files)], ...(o.reason ? { reason: o.reason } : {}) }); continue; }
      if (missing.has(r.id)) {
        rep.unverified.push({ id: r.id, reason: g.tasksForReq(r.id).some((t) => t.status !== 'cancelled') ? 'unverified-ac' : 'no-task' });
        continue;
      }
      const s = src(r.promptId);
      if (!s.rec || !s.complete) { rep.refused.push({ id: r.id, promptId: r.promptId, reason: 'source-prompt-incomplete' }); continue; }
      if (/\[REDACTED:/.test(r.text || '')) { rep.refused.push({ id: r.id, promptId: r.promptId, reason: 'redacted-span' }); continue; }
      const sp = r.span && r.span.promptId === r.promptId ? r.span : null;
      if (sp && s.text != null) {
        // Span known: refuse only when a [REDACTED:..] marker in the stored text overlaps the requirement's own span.
        const re = /\[REDACTED:[^\]]*\]/g; let m; let hit = false;
        while ((m = re.exec(s.text))) if (m.index < sp.end && m.index + m[0].length > sp.start) { hit = true; break; }
        if (hit) { rep.refused.push({ id: r.id, promptId: r.promptId, reason: 'redacted-span' }); continue; }
        if (sp.kind === 'approx' && (s.rec.redactions || []).length) rep.warnings.push({ id: r.id, code: 'span-unknown' }); // approximate span is not proof
      } else if ((s.rec.redactions || []).length) rep.warnings.push({ id: r.id, code: 'span-unknown' });
      if (!establishes(r)) { rep.unverified.push({ id: r.id, reason: 'receipt-without-run-proof' }); continue; }
      rep.requirements.satisfied += 1;
    }
    // V5-01 (407): final audit links every live requirement (early or late prompt) to its current outcome and the exact
    // verified results that establish it; stale or missing proof is listed as such, never as a result.
    const outcomeOf = (id) => (rep.stale.some((x) => x.id === id) ? 'stale' : rep.unverified.some((x) => x.id === id) ? 'unverified' : rep.refused.some((x) => x.id === id) ? 'refused' : 'satisfied');
    rep.audit = reqs.map((r) => {
      const outcome = outcomeOf(r.id);
      const results = outcome !== 'satisfied' ? [] : Object.values(g.state.acs).filter((a) => a.reqId === r.id && a.status === 'verified')
        .flatMap((a) => (a.evidence || []).filter((e) => e.kind !== 'receipt' || receiptBound(e)).filter((e) => !revisionStale(e, taskRevision(g.state.tasks[a.taskId])))
          .map((e) => ({ acId: a.id, kind: e.kind, ref: String(e.ref).slice(0, 120), taskRevision: e.taskRevision ?? null })));
      return { id: r.id, promptId: r.promptId, outcome, results };
    });
    // V5-01: which session added each cited result; kept beside the audit so its entries stay the shape callers already read.
    const cited = new Set(rep.audit.flatMap((a) => a.results.map((r) => `${r.acId}\0${r.kind}\0${r.ref}`)));
    rep.producers = Object.values(g.state.acs).flatMap((a) => (a.evidence || []).filter((e) => e.producer?.session && cited.has(`${a.id}\0${e.kind}\0${String(e.ref).slice(0, 120)}`))
      .map((e) => ({ acId: a.id, kind: e.kind, ref: String(e.ref).slice(0, 120), session: e.producer.session })));
    const gs = goalStatus(projectRoot, mid, sessionKey);
    rep.openJobs = (gs?.openJobs || []).map((j) => ({ id: j.toolUseId || j.taskId || j.jobId, kind: j.kind || 'dispatch', description: j.description || '' }));
    rep.ownerStop = standingOwnerStop(listPrompts(projectRoot, mid));
    // A goal left stopped without a standing journal STOP (e.g. a resume prompt whose goal.resume never landed) is still open.
    rep.goalStopped = gs?.stopped && !rep.ownerStop ? { goalId: gs.goalId, ts: gs.stopped.ts } : null;
    const sd = (await decisionValidity({ projectRoot, missionId: mid, decisionScope })).filter((d) => !d.valid);
    if (sd.length) rep.staleDecisions = sd; // advisory: decisions whose task/requirement/candidate changed must be re-decided
    rep.blockers = (plan?.blockers || []).map((b) => ({ id: b.id, cause: b.cause }));
    // V5-09: each remaining blocker is named with its actual cause and the safe resume trigger (its prerequisite).
    const resumeOf = new Map((plan?.blockers || []).map((b) => [b.id, b.prerequisite || '']));
    const scopes = releaseScopes(projectRoot, mid);
    rep.releaseBasis = reqs.flatMap((r) => { const d = scopes.get(r.id); return d ? [{ requirement: r.id, applicable: d.kind === 'publish', scope: d.kind, basis: 'record', promptId: d.promptId }] : wantsPublish(r.text) ? [{ requirement: r.id, applicable: true, scope: 'publish', basis: 'wording', promptId: r.promptId }] : []; });
    const owed = new Set(rep.releaseBasis.filter((x) => x.applicable).map((x) => x.requirement)); const pubReq = reqs.find((r) => owed.has(r.id));
    // V5-09: a requirement that only mentions an earlier npm release is recorded as inapplicable by scope, never silently dropped.
    const ruled = pubReq ? null : rep.releaseBasis.find((x) => x.basis === 'record');
    if (ruled) rep.releaseScope = { applicable: false, requirement: ruled.requirement, reason: ruled.scope, promptId: ruled.promptId };
    const hist = pubReq || ruled ? null : reqs.find((r) => PUBLISH_RE.test(r.text || '') && !NEGATED_RE.test(r.text || '') && historicOnly(r.text || ''));
    if (hist) rep.releaseScope = { applicable: false, requirement: hist.id, reason: 'historic-release-mention' };
    if (pubReq) {
      const pubs = (plan?.mutations || []).filter((m) => /publish/i.test(m.action));
      const rels = plan?.releases || [];
      if (!pubs.some((m) => m.status === 'success') && !rels.some((r) => r.verifiedRef)) {
        const un = pubs.find((m) => m.status === 'unknown');
        rep.release = { code: 'release-receipt-missing', requirement: pubReq.id, unreceipted: un?.id || null };
        rep.items.push(un
          ? `release-receipt-missing: publish intent ${un.id} is unreceipted (outcome unknown); reconcile the registry (npm view), then run ukit mission plan receipt ${un.id} success|absent before any retry`
          : `release-receipt-missing: ${pubReq.id} asks to publish; no publish receipt recorded`);
      } else if (!rels.some((r) => r.verifiedRef)) {
        rep.release = { code: 'release-registry-proof-missing', requirement: pubReq.id, missing: ['registry'] };
        rep.items.push(`release-registry-proof-missing: ${pubReq.id}: publish receipt is package proof only; record registry proof (post-publish verify ref) via ukit mission plan release <version> --verified-ref <ref>`);
      } else if (needsConsumerProof(pubReq.text, plan) && !rels.some((r) => r.verifiedRef && r.consumerRef)) {
        rep.release = { code: 'release-consumer-proof-missing', requirement: pubReq.id, missing: ['consumer'] };
        rep.items.push(`release-consumer-proof-missing: ${pubReq.id}: registry proof recorded but no consumer install/update proof; record consumerRef via ukit mission plan release <version> --consumer-ref <ref>`);
      }
    }
    // V5-10: a side effect (push/tag/publish/commit) with an intent but no receipt may or may not have happened, so the
    // mission is not closable until it is reconciled (receipt success|failure|absent). Named per intent; the publish intent
    // already reported as release-receipt-missing is not listed twice.
    rep.openIntents = (plan?.mutations || []).filter((m) => m.status === 'unknown').map((m) => ({ id: m.id, action: m.action, target: m.target || '' }));
    for (const m of rep.openIntents) {
      if (rep.release?.unreceipted === m.id) continue;
      rep.items.push(`open-intent-unreceipted: ${m.id} (${m.action}${m.target ? ` -> ${m.target}` : ''}) has an intent but no receipt; check the target, then record its receipt (success|failure|absent) before closing`);
    }
    if (!rep.requirements.total && !Object.keys(g.state.reqs).length) rep.items.push('no requirements recorded');
    for (const d of rep.dropped) rep.items.push(`${d.id}: dropped requirement (${d.reason}); satisfy, defer or cancel it with an owner-visible reason`);
    // V5-10: an outcome recorded as not observable names what it needs until a later record of the same check exists.
    const needs = (id) => { const t = [...new Set(g.tasksForReq(id).flatMap((k) => k.acIds || []).map((i) => g.state.acs[i]).filter((a) => a?.needs?.text && !(a.evidence || []).some((e) => e.ts > a.needs.ts)).map((a) => a.needs.text))]; return t.length ? `; not observed yet: ${t.join('; ')}` : ''; };
    for (const u of rep.unverified) rep.items.push(`${u.id}: ${u.reason === 'no-task' ? 'no task' : u.reason === 'receipt-without-run-proof' ? 'receipt evidence carries no run provenance (bind it: --files, --job on a recorded job, a recorded run ref or a verify-result sha) and verify again' : 'no verified AC evidence'}${needs(u.id)}`);
    for (const x of rep.stale) {
      const rc = (rep.recovery || []).find((q) => q.id === x.id);
      rep.items.push(`${x.id}: stale evidence (${[x.reason, ...x.files].filter(Boolean).join(', ')})${rc ? `; re-verify ${rc.taskId} on revision ${rc.currentRevision}${rc.steeredBy ? ` (steered by ${rc.steeredBy})` : ''}, the proof recorded for revision ${rc.provenRevision} is not reused` : ''}${needs(x.id)}`);
    }
    for (const x of rep.refused) rep.items.push(`${x.id}: refused (${x.reason}, ${x.promptId})`);
    for (const j of rep.openJobs) rep.items.push(`open job ${j.id}`);
    if (rep.ownerStop) rep.items.push(`standing owner STOP (${rep.ownerStop.promptId})`);
    if (rep.goalStopped) rep.items.push(`goal ${rep.goalStopped.goalId} is stopped; resume it explicitly before closing`);
    // V5-01 (106/301/303): material the master references but that was never readable stays visible with the exact file and
    // how to recover it; only that dependency is open - requirements already satisfied keep their verdict.
    rep.materials = listMaterials(projectRoot, mid).filter((m) => m.status === 'missing').map((m) => ({ ref: m.ref, promptId: m.promptId, reason: m.reason || 'unreadable' }));
    for (const m of rep.materials) rep.items.push(`missing material ${m.ref} (referenced by ${m.promptId}, ${m.reason}); place it inside the project root - the next capture ingests it into this same task`);
    // V5-15: a master file edited after it was captured is not the text these requirements came from.
    rep.masters = masterBindings(projectRoot, mid);
    for (const m of rep.masters) if (m.state === 'changed') rep.items.push(`master ${m.file} changed since ${m.promptId} was captured; admit the new text: ukit mission capture --master ${m.file}`);
    for (const b of rep.blockers) rep.items.push(`plan blocker ${b.id}: ${b.cause}${resumeOf.get(b.id) ? `; resume when: ${resumeOf.get(b.id)}` : '; resume trigger not recorded'}`);
    rep.status = rep.refused.length ? 'refused' : (rep.goalStopped || rep.ownerStop) ? 'stopped' : rep.items.length ? (rep.unverified.length || rep.dropped.length || !Object.keys(g.state.reqs).length ? 'unverified' : 'open') : 'ok';
    if (!rep.items.length) rep.verdict = 'closable';
    return rep;
  } catch (e) {
    rep.items.push(`closure check error: ${String(e?.message || e).slice(0, 120)}`);
    return rep;
  }
}

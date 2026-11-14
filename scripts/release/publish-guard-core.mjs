#!/usr/bin/env node
// Release prerequisite gate core (3.4.72), maintainer-only: invoked by the shipped
// scripts/release/publish-guard.mjs dispatcher (package.json#prepublishOnly), so it gates
// `npm publish` and `npm publish --dry-run` alike. Packaging cannot start until the exact
// current candidate bytes have
//   1. an official verify-release PASS: result.json with result 'passed', exit 0, and per-phase
//      native-exit records BOUND TO THE SHARED VERIFIER STEP LIST (release-steps.mjs) — exact
//      labels, order and count; a run may never declare its own step list, and
//      deadline/signal/spawn-error terminations or per-phase candidate movement refuse,
//   2. an independent review receipt (schema ukit-release-review-receipt/1) whose final verdict
//      line is anchored, unique and exactly APPROVED, whose transcript exists and hashes to the
//      receipt's sha256, and whose required-findings ledger is declared, resolved and
//      transcript-bound (the owner requires unresolved required findings to block a publish).
//      The final verdict is additionally DERIVED FROM A NATIVE HOST ASSISTANT MESSAGE:
//      evidence.reviewSession must cite a real session in a recognized host store, the receipt
//      transcript must be byte-identical to the cited assistant message text (findings, conflict
//      and unresolved checks therefore run on the native reviewer words, never a separate
//      markdown narrative), the native message timestamp must postdate the verified run, the
//      reviewer must be a distinct native session/agent from the owner session, and an observed
//      model in the native message metadata must match reviewer.model (when the host exposes no
//      model, reviewer.identityFallback + a fallbackReason must be disclosed),
//   3. an explicit owner authorization bound to a GENUINE HOST SOURCE MESSAGE: the cited owner
//      transcript must live under a recognized host session store, its session metadata must
//      match the file and its cwd must be the publishing repo or a linked worktree sharing the
//      same git common directory, and the cited user message must hash to the receipt's
//      contentSha256 and name this candidate with a conditional publish grant. Denial detection
//      is sentence-scoped: a prohibition scoped to unapproved/unreviewed candidates
//      ("Do not publish an unapproved candidate.") is a gate condition, while an unconditional
//      publication denial or a pending state refuses the gate.
//      STANDING FORM (3.4.84, owner-ordered): instead of one host message per version the receipt
//      may cite authorization.standing === true. The grant is then read from the owner-owned,
//      git-tracked PROJECT_IMPORTANT.md of the publishing repo: a "Standing publish authorization"
//      section that names this package, covers every version, grants publishing and states the
//      verification + review conditions, committed and unmodified against HEAD. It replaces ONLY
//      the per-version owner message — prerequisites 1 and 2 are never relaxed, and the same
//      denial/pending scan applies to the section, so the owner revokes by editing that file.
// HONEST LOCAL-INTEGRITY BOUNDARY: none of this is cryptographic authentication. Every cited
// store is user-writable by the local operator; these checks bind structure, store location,
// session/cwd metadata, content hashes and session distinctness — they make a hand-forged chain
// consistently forge several interlocking native formats, they do not authenticate weights.
// Identity fields stay honest DISCLOSED metadata: reviewer.model / reviewer.executorModel are
// taken from the receipt exactly as declared (an executor alias is never re-invented into a
// concrete model id); the native observed model is cross-checked only when the host exposes it,
// and no identity is claimed beyond what the store actually shows.
// Codex/OMP host stores are recognized by name but intentionally refuse with a clear
// unsupported-provenance reason until verified native-store adapters exist for them.
// The verifier-run evidence (result.json phased native exits) remains locally forgeable for the
// same reason; it is enforced for structure, official step binding and native exit discipline.
// Stale reviews (predating the verified run), future-dated reviews and any fingerprint drift
// refuse. Evidence never feeds back into candidate identity: this gate writes only under
// .ukit/storage/ (excluded by candidate-state.mjs) and never re-implements the fingerprint.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync, lstatSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { candidateFingerprint } from './candidate-state.mjs';
import { releaseSteps } from './release-steps.mjs';

const RECEIPT_SCHEMA = 'ukit-release-review-receipt/1';
const DECISION_DIR = ['.ukit', 'storage', 'release-guard'].join('/');
const EXIT_GATE = 1;
const EXIT_USAGE = 2;
const FUTURE_SKEW_MS = 5 * 60 * 1000;

const fail = (reason) => { console.error(`[release:publish-guard] REFUSED: ${reason}`); process.exit(EXIT_GATE); };
const sha256File = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const expandHome = (p) => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') args.dryRun = true;
    else if (argv[i] === '--verify-result' || argv[i] === '--review-receipt') args[argv[i].slice(2)] = argv[++i];
    else { console.error(`[release:publish-guard] unknown argument: ${argv[i]}`); process.exit(EXIT_USAGE); }
  }
  return args;
}

// Host session-store provenance. Claude Code native store is supported today, main and subagent
// sessions alike (both formats observed on the real store):
//   main session:  <home>/.claude/projects/<project>/<sessionId>.jsonl
//                  entries {type, uuid, sessionId(=file stem), cwd, timestamp, message:{role, model?, content}}
//   subagent:      <home>/.claude/projects/<project>/<parentSessionId>/subagents/agent-<agentId>.jsonl
//                  entries carry the INHERITED parent sessionId plus agentId (== file stem),
//                  per-entry cwd and timestamp, and assistant messages carry message.model.
// Session identity and cwd are bound from the CITED entry itself — never from unrelated lines —
// and missing session metadata refuses. Codex/OMP are named but refuse until verified adapters
// exist; arbitrary files, model strings or self-written markdown are never accepted as provenance.
export function inspectHostSource({ transcript, messageUuid, role, rootDir, host }) {
  const refuse = (reason) => ({ ok: false, reason });
  const SUPPORTED = new Set(['claude-code']);
  const NOT_BUILT = new Set(['codex', 'omp']);
  if (!SUPPORTED.has(host)) {
    return refuse(NOT_BUILT.has(host)
      ? `host '${host}' provenance is not yet supported — a verified native-store adapter is required before its sessions can gate a publish`
      : `source host must be a recognized native host ('claude-code' today; found '${host ?? '<missing>'}')`);
  }
  let real;
  try { real = realpathSync.native(expandHome(String(transcript))); } catch { return refuse(`host session transcript not found: ${transcript}`); }
  // Store recognition is structural so the real maintainer store and an isolated-test HOME store
  // are both recognized: everything below <anyHome>/.claude/projects/<project>/...
  const marker = `${path.sep}.claude${path.sep}projects${path.sep}`;
  const storeIdx = real.lastIndexOf(marker);
  if (storeIdx === -1) return refuse(`host session transcript must live inside a native claude-code session store (<home>/.claude/projects/...) — found ${real}`);
  const segs = real.slice(storeIdx + marker.length).split(path.sep);
  let expectedSession = null;
  let agentId = null;
  if (segs.length === 2 && segs[1].endsWith('.jsonl')) {
    expectedSession = segs[1].slice(0, -'.jsonl'.length); // main session file: sessionId == file stem
  } else if (segs.length === 4 && segs[2] === 'subagents' && segs[3].startsWith('agent-') && segs[3].endsWith('.jsonl')) {
    expectedSession = segs[1]; // subagent: inherited parent session id
    agentId = segs[3].slice('agent-'.length, -'.jsonl'.length);
  } else {
    return refuse(`host session transcript must be a session file (<project>/<session>.jsonl) or a subagent transcript (<project>/<session>/subagents/agent-<id>.jsonl) inside the store — found ${real}`);
  }
  let entries;
  try { entries = readFileSync(real, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)); } catch (error) { return refuse(`host session transcript is not readable JSONL: ${real} (${error.message})`); }
  const entry = entries.find((candidate) => candidate && candidate.uuid === messageUuid);
  if (!entry) return refuse(`messageUuid ${messageUuid} not found in ${real}`);
  if ((entry.type ?? entry.role) !== role) return refuse(`transcript entry ${messageUuid} has type '${entry.type ?? entry.role}', not '${role}'`);
  // Session metadata is bound from the cited entry only; missing metadata refuses.
  if (typeof entry.sessionId !== 'string' || !entry.sessionId) {
    return refuse(`cited entry ${messageUuid} carries no sessionId metadata — session identity cannot be established`);
  }
  if (entry.sessionId !== expectedSession) {
    return refuse(agentId
      ? `cited entry sessionId (${entry.sessionId}) does not match the parent session ${expectedSession} of ${path.basename(real)}`
      : `cited entry sessionId (${entry.sessionId}) does not match the session file ${path.basename(real)}`);
  }
  if (agentId && entry.agentId !== agentId) {
    return refuse(`cited entry agentId (${entry.agentId ?? '<missing>'}) does not match the subagent transcript ${path.basename(real)}`);
  }
  const gitCommonDir = (dir) => {
    try {
      const rel = execFileSync('git', ['-C', dir, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', timeout: 10_000 }).trim();
      return realpathSync.native(path.resolve(dir, rel));
    } catch { return null; }
  };
  if (typeof entry.cwd !== 'string' || !entry.cwd) {
    return refuse(`cited entry ${messageUuid} carries no cwd — the session cannot be bound to the publishing repo`);
  }
  let rootReal;
  try { rootReal = realpathSync.native(rootDir); } catch { rootReal = rootDir; }
  const rootCommon = gitCommonDir(rootReal);
  let cwdReal; try { cwdReal = realpathSync.native(entry.cwd); } catch { cwdReal = null; }
  let cwdCommon = null;
  if (cwdReal && cwdReal !== rootReal) cwdCommon = gitCommonDir(cwdReal);
  const bound = Boolean(cwdReal && (cwdReal === rootReal || (cwdCommon && rootCommon && cwdCommon === rootCommon))); // repo or linked worktree
  if (!bound) return refuse(`cited entry cwd (${entry.cwd}) is neither the publishing repo nor a linked worktree of it (${rootReal})`);
  const text = typeof entry.message?.content === 'string'
    ? entry.message.content
    : Array.isArray(entry.message?.content)
      ? entry.message.content.filter((block) => block?.type === 'text').map((block) => block.text ?? '').join('\n')
      : '';
  if (!text) return refuse(`transcript entry ${messageUuid} carries no text content`);
  const sha = createHash('sha256').update(text).digest('hex');
  const observedModel = typeof entry.message?.model === 'string' && entry.message.model ? entry.message.model : null;
  return {
    ok: true, realpath: real, layout: agentId ? 'subagent' : 'session',
    sessionId: entry.sessionId, agentId, cwd: cwdReal ?? entry.cwd, timestamp: entry.timestamp ?? null,
    text, sha, observedModel,
  };
}

// Standing owner authorization (3.4.84). The owner records one durable grant in the repo-owned
// PROJECT_IMPORTANT.md instead of typing a per-version sentence. Bound checks: regular non-symlink
// file, git-tracked, byte-identical to HEAD (an uncommitted edit never authorizes), a dedicated
// section that names the package and covers every version. Like every other source here this is
// local integrity, not authentication: the file is writable by the local operator.
export const STANDING_GRANT_FILE = 'PROJECT_IMPORTANT.md';
export function inspectStandingGrant({ rootDir, packageName }) {
  const refuse = (reason) => ({ ok: false, reason });
  const file = path.join(rootDir, STANDING_GRANT_FILE);
  let stat;
  try { stat = lstatSync(file); } catch { return refuse(`standing authorization file not found: ${STANDING_GRANT_FILE}`); }
  if (!stat.isFile()) return refuse(`${STANDING_GRANT_FILE} is not a regular non-symlink file — it cannot carry a standing authorization`);
  const git = (args) => execFileSync('git', ['-C', rootDir, ...args], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let commit;
  try {
    git(['ls-files', '--error-unmatch', '--', STANDING_GRANT_FILE]);
    commit = git(['rev-parse', '--verify', 'HEAD']);
    git(['diff', '--quiet', 'HEAD', '--', STANDING_GRANT_FILE]);
  } catch {
    return refuse(`${STANDING_GRANT_FILE} must be git-tracked and committed unmodified at HEAD — an uncommitted standing authorization never gates a publish`);
  }
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{2,4}\s.*\bstanding\s+publish\s+authorization\b/i.test(line));
  if (start === -1) return refuse(`${STANDING_GRANT_FILE} carries no "Standing publish authorization" section`);
  let end = lines.findIndex((line, index) => index > start && (/^#{1,4}\s/.test(line) || /^---\s*$/.test(line)));
  if (end === -1) end = lines.length;
  // Body only: the heading names the section, it is never itself read as the grant.
  const text = lines.slice(start + 1, end).join('\n').trim();
  if (!packageName || !text.includes(packageName)) return refuse(`standing authorization section does not name this package (${packageName ?? '<missing>'})`);
  if (!/\b(?:every|all|any)\s+(?:future\s+)?(?:versions?|releases?)\b/i.test(text)) return refuse('standing authorization section does not state that it covers every version');
  // The grant itself must be one line that both authorizes and names publishing: the word
  // APPROVED in the review condition must never read as the owner's grant, and a negated grant
  // ("no longer authorizes") is a revocation.
  const grantLines = text.split('\n').filter((line) => /\b(?:authoriz\w*|grants?|permits?)\b/i.test(line) && /\bpublish/i.test(line));
  if (grantLines.length === 0) return refuse('standing authorization section does not explicitly grant publishing (no line both authorizes and names publish)');
  const negated = text.split('\n').find((line) => /\b(?:revoked|withdrawn|suspended|rescinded|on\s+hold)\b/i.test(line)
    || (/\b(?:not|never|no\s+longer)\b/i.test(line) && /\b(?:authoriz\w*|grants?|permits?)\b/i.test(line)));
  if (negated) return refuse(`standing authorization section contains a negated or revoked grant ('${negated.trim().slice(0, 140)}')`);
  return { ok: true, file, commit, text, sha: createHash('sha256').update(text).digest('hex') };
}

function requireHostSource(options) {
  const inspected = inspectHostSource(options);
  if (!inspected.ok) fail(inspected.reason);
  return inspected;
}

export async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const verifyResult = args['verify-result'] ?? process.env.UKIT_RELEASE_VERIFY_RESULT;
  const reviewReceipt = args['review-receipt'] ?? process.env.UKIT_RELEASE_REVIEW_RECEIPT;
  if (!verifyResult || !reviewReceipt) {
    console.error(`[release:publish-guard] usage: node scripts/release/publish-guard.mjs --verify-result <result.json> --review-receipt <receipt.json> [--dry-run]`);
    console.error(`  env form (used by prepublishOnly): UKIT_RELEASE_VERIFY_RESULT=<result.json> UKIT_RELEASE_REVIEW_RECEIPT=<receipt.json> npm publish`);
    console.error(`  npm publish stays blocked until a PASSING verify-release run (per-phase native exits bound to the official step list), an independent exactly-APPROVED review derived from a native reviewer session, and an owner authorization (the standing grant in ${STANDING_GRANT_FILE}, or a genuine host-source message naming the candidate) are supplied.`);
    process.exit(EXIT_USAGE);
  }
  const now = Date.now();
  const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const version = pkg.version;
  const candidate = candidateFingerprint(rootDir);

  // 1) Official verification evidence — result.json as written by scripts/release/verify-release.mjs.
  if (!existsSync(verifyResult)) fail(`verification evidence not found: ${verifyResult}. Run 'yarn release:verify' and pass its "run evidence" result.json (UKIT_RELEASE_VERIFY_RESULT).`);
  let run;
  try { run = JSON.parse(readFileSync(verifyResult, 'utf8')); } catch (error) { fail(`verification evidence is not valid JSON: ${verifyResult} (${error.message})`); }
  if (run.result !== 'passed') fail(`verify-release result is '${run.result}', not 'passed' — a failed or still-running run never gates a publish.`);
  if (run.exitCode !== 0) fail(`verify-release exitCode ${run.exitCode} !== 0.`);
  if (!Array.isArray(run.phases)) fail(`per-phase evidence missing from ${verifyResult} — re-run 'yarn release:verify' (result.json must carry the official phases list bound to the verifier's step definition).`);
  if (run.phases.length !== releaseSteps.length) {
    fail(`phase evidence incomplete: ${run.phases.length} recorded, ${releaseSteps.length} official phases (${releaseSteps.map((s) => s.label).join(' | ')}) — a run may not declare its own step list.`);
  }
  run.phases.forEach((phase, index) => {
    if (phase.label !== releaseSteps[index].label) {
      fail(`phase ${index} is '${phase.label}' but the official verifier phase is '${releaseSteps[index].label}' — result.json phases are not bound to the real step list.`);
    }
    if (phase.nativeExitCode !== 0 || phase.terminationReason !== 'native-exit' || phase.signal !== null) {
      fail(`phase '${phase.label}' did not end in native exit 0 (nativeExitCode=${phase.nativeExitCode}, terminationReason=${phase.terminationReason}, signal=${phase.signal}) — deadline/signal terminations never gate a publish.`);
    }
    if (phase.candidateBefore !== candidate || phase.candidateAfter !== candidate) {
      fail(`candidate drift: bytes changed during phase '${phase.label}' (${phase.candidateBefore} -> ${phase.candidateAfter}, current ${candidate}) — no PASS applies to the current bytes. Re-run 'yarn release:verify'.`);
    }
  });
  if (run.candidate !== candidate) fail(`candidate drift: verified fingerprint ${run.candidate} !== current candidate ${candidate}. Re-run 'yarn release:verify'.`);
  const startedAt = Date.parse(run.startedAt);
  const finishedAt = Date.parse(run.finishedAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(finishedAt) || startedAt > finishedAt) fail('verification run timestamps are missing or inconsistent.');

  // 2) Independent review receipt with real transcript provenance and an anchored final verdict.
  if (!existsSync(reviewReceipt)) fail(`review receipt not found: ${reviewReceipt} — independent review evidence is mandatory (UKIT_RELEASE_REVIEW_RECEIPT).`);
  let receipt;
  try { receipt = JSON.parse(readFileSync(reviewReceipt, 'utf8')); } catch (error) { fail(`review receipt is not valid JSON: ${reviewReceipt} (${error.message})`); }
  if (receipt.schema !== RECEIPT_SCHEMA) fail(`review receipt schema '${receipt.schema}' is not '${RECEIPT_SCHEMA}' — arbitrary attestation files are not accepted.`);
  if (receipt.version !== version) fail(`receipt targets version '${receipt.version}' but package.json is '${version}' — candidate identity mismatch.`);
  if (receipt.candidate !== candidate) fail(`receipt fingerprint drift: receipt ${receipt.candidate} !== current candidate ${candidate}.`);
  const verdict = typeof receipt.verdict === 'string' ? receipt.verdict.trim() : '';
  if (verdict !== 'APPROVED') fail(`final delta verdict must be exactly APPROVED (found: '${verdict || '<missing>'}'). REVIEW_PENDING / CHANGES_REQUESTED / CHANGES-REQUESTED and every other verdict block publish.`);
  const reviewer = receipt.reviewer ?? {};
  if (typeof reviewer.model !== 'string' || !reviewer.model || typeof reviewer.executorModel !== 'string' || !reviewer.executorModel) {
    fail('receipt must name both reviewer.model and reviewer.executorModel (a disclosed fallback still requires both fields).');
  }
  if (reviewer.model === reviewer.executorModel) fail(`reviewer.model must differ from executorModel ('${reviewer.model}') — a self-review is not an independent review.`);
  let fallback = null;
  if (reviewer.identityFallback === true) {
    if (typeof reviewer.fallbackReason !== 'string' || !reviewer.fallbackReason) fail('disclosed reviewer identity fallback requires a non-empty reviewer.fallbackReason.');
    fallback = reviewer.fallbackReason;
  }
  const reviewedAt = Date.parse(receipt.reviewedAt);
  if (!Number.isFinite(reviewedAt)) fail('receipt.reviewedAt is missing or not an ISO timestamp.');
  if (reviewedAt < finishedAt) fail(`stale review: reviewedAt ${receipt.reviewedAt} predates the verified run's finishedAt (${run.finishedAt}) — re-review the current candidate.`);
  if (reviewedAt > now + FUTURE_SKEW_MS) fail(`receipt.reviewedAt ${receipt.reviewedAt} is future-dated.`);
  const evidence = receipt.evidence ?? {};
  const transcriptRaw = typeof evidence.transcript === 'string' ? evidence.transcript : '';
  const transcript = [path.resolve(transcriptRaw), path.resolve(path.dirname(path.resolve(reviewReceipt)), transcriptRaw)]
    .find((resolved) => transcriptRaw && existsSync(resolved));
  if (!transcript) fail(`review transcript not found: ${transcriptRaw || '<missing>'} — a receipt without its reviewer transcript is an unproven attestation.`);
  const transcriptSha = sha256File(transcript);
  if (!evidence.transcriptSha256 || evidence.transcriptSha256 !== transcriptSha) fail(`transcript sha256 mismatch (receipt says ${evidence.transcriptSha256 ?? '<missing>'}, file hashes to ${transcriptSha}) — the transcript changed after the receipt was signed.`);
  const transcriptText = readFileSync(transcript, 'utf8');
  if (!transcriptText.includes(candidate)) fail(`review transcript does not contain the exact candidate fingerprint — the verdict cannot be bound to this candidate.`);
  const finals = [...transcriptText.matchAll(/^.*\bfinal\s+(?:delta\s+)?verdict\s*[:—-]\s*(.+)$/gim)];
  if (finals.length !== 1) fail(`review transcript must contain exactly one final verdict declaration (found ${finals.length}).`);
  const finalValue = finals[0][1].trim();
  if (finalValue !== 'APPROVED') fail(`transcript final verdict must be exactly APPROVED (found: '${finalValue}') — NOT APPROVED, CHANGES-REQUESTED, REVIEW_PENDING, REJECTED or any other terminal verdict blocks publish.`);
  const conflicting = transcriptText.match(/\b(?:verdict|decision)\s*[:—-]\s*(?:NOT\s+APPROVED|REJECTED?|CHANGES[_\s-]REQUESTED|REVIEW[_\s]PENDING|NEEDS[_\s-]CHANGES|BLOCKED|DECLINED)\b/i);
  if (conflicting) fail(`review transcript contains a conflicting terminal verdict ('${conflicting[0].trim()}') alongside the final APPROVED — publish blocked.`);
  if (!transcriptText.includes(version)) fail(`review transcript does not mention candidate version ${version}.`);
  // Required-findings gate: the owner requires unresolved required findings to block a publish.
  const requiredFindings = receipt.findings?.required;
  if (!Array.isArray(requiredFindings)) fail('review receipt must declare findings.required (an array; use [] when the review has zero required findings).');
  for (const finding of requiredFindings) {
    if (!finding || typeof finding.text !== 'string' || !finding.text) fail('each findings.required entry must carry the finding text.');
    if (finding.resolved !== true) fail(`unresolved required finding blocks publish: '${finding.text}'.`);
    if (typeof finding.resolution !== 'string' || !finding.resolution) fail(`resolved required finding '${finding.text}' must carry its resolution note.`);
    if (!transcriptText.includes(finding.text)) fail(`required finding '${finding.text}' is not bound in the review transcript.`);
    if (!transcriptText.includes(finding.resolution)) fail(`required finding resolution '${finding.resolution}' is not bound in the review transcript.`);
  }
  const unresolvedLine = transcriptText.split('\n').find((line) => /\bunresolved\s+required\b/i.test(line
    .replace(/\b(?:no|zero)\s+unresolved\s+required\s+(?:findings?|minors?|work)\b/gi, '')
    .replace(/\bunresolved\s+required\s+(?:findings?|minors?|work)\s*:\s*(?:none|0)\b/gi, '')));
  if (unresolvedLine) fail(`review transcript declares unresolved required work ('${unresolvedLine.trim().slice(0, 140)}') — the owner requires unresolved required findings to block publish.`);

  // Review provenance: the final verdict must be derivable from a NATIVE assistant message in an
  // independent reviewer host session — never from an arbitrary self-written markdown file.
  const reviewSession = evidence.reviewSession ?? {};
  if (!reviewSession.transcript || !reviewSession.messageUuid || !reviewSession.host) {
    fail('review provenance missing: the receipt must cite a native reviewer assistant message (evidence.reviewSession with host/transcript/messageUuid/contentSha256) — the final verdict is derived from that message, not from the markdown transcript');
  }
  const inspectedReview = requireHostSource({ transcript: reviewSession.transcript, messageUuid: reviewSession.messageUuid, role: 'assistant', rootDir, host: reviewSession.host });
  if (reviewSession.contentSha256 !== inspectedReview.sha) {
    fail(`reviewer assistant message hash mismatch: receipt cites ${reviewSession.contentSha256 ?? '<missing>'}, host message hashes to ${inspectedReview.sha} — the cited review message was altered or mis-cited.`);
  }
  // The receipt transcript must BE the native assistant message text: findings, conflict and
  // unresolved checks above therefore run on the native reviewer words, never a parallel
  // self-written markdown narrative.
  if (transcriptText !== inspectedReview.text) {
    fail('receipt transcript is not the exact text of the cited native assistant message — the final review is derived exclusively from the native reviewer message');
  }
  const ownerSourceRef = receipt.authorization?.source ?? {};
  const authorization = receipt.authorization ?? {};
  if (authorization.by !== 'user') fail(`authorization.by must be 'user' (found '${authorization.by ?? '<missing>'}') — agents cannot authorize their own publish.`);
  // Standing form only when the receipt cites no per-version source at all: a receipt that names
  // a source is always judged on that source (a refused message never falls back to the grant).
  const standing = authorization.standing === true && authorization.source === undefined;
  let standingGrant = null;
  if (standing) {
    standingGrant = inspectStandingGrant({ rootDir, packageName: pkg.name });
    if (!standingGrant.ok) fail(standingGrant.reason);
  }
  const inspectedOwner = standing ? null : requireHostSource({ transcript: ownerSourceRef.transcript ?? '', messageUuid: ownerSourceRef.messageUuid, role: 'user', rootDir, host: ownerSourceRef.host });
  // Distinct reviewer identity: a different native source file, and — between two subagents — a
  // different verified native agentId. Subagents INHERIT the parent sessionId, so an equal
  // sessionId between an owner main-session message and a reviewer subagent is expected and fine;
  // what must differ is the acting agent (file / agentId), not the session id.
  if (inspectedOwner && inspectedReview.realpath === inspectedOwner.realpath) {
    fail('review provenance cites the owner authorization source — the reviewer must be a distinct native session/agent from the executor owner');
  }
  if (inspectedOwner && inspectedReview.layout === 'subagent' && inspectedOwner.layout === 'subagent' && inspectedReview.agentId === inspectedOwner.agentId) {
    fail('review provenance cites the same subagent actor as the owner authorization — reviewer agentId must differ from the owner agentId');
  }
  if (inspectedReview.observedModel) {
    if (reviewer.model !== inspectedReview.observedModel) fail(`reviewer.model '${reviewer.model}' does not match the model observed in the native reviewer message ('${inspectedReview.observedModel}')`);
  } else if (reviewer.identityFallback !== true) {
    fail('native reviewer message exposes no model metadata — the receipt must disclose reviewer.identityFallback with a fallbackReason');
  }
  const nativeReviewedAt = Date.parse(inspectedReview.timestamp ?? '');
  if (!Number.isFinite(nativeReviewedAt)) fail('native reviewer message carries no timestamp — review recency cannot be bound.');
  if (nativeReviewedAt < finishedAt) fail(`stale native review: reviewer message timestamp (${inspectedReview.timestamp}) predates the verified run's finishedAt (${run.finishedAt}) — re-review the current candidate.`);
  if (nativeReviewedAt > now + FUTURE_SKEW_MS) fail(`native reviewer message timestamp ${inspectedReview.timestamp} is future-dated.`);

  // 3) Explicit owner authorization bound to a genuine host source message (no invented inline text).
  // The standing grant covers every version by its own wording, so only the per-version form must
  // name the candidate; every denial/pending/grant/condition check below runs on both forms.
  const ownerText = standing ? standingGrant.text : inspectedOwner.text;
  if (!standing) {
    if (ownerSourceRef.contentSha256 !== inspectedOwner.sha) fail(`owner message hash mismatch: source cites ${ownerSourceRef.contentSha256 ?? '<missing>'}, host message hashes to ${inspectedOwner.sha} — the authorization was altered or mis-cited.`);
    if (!(ownerText.includes(version) || ownerText.includes(candidate))) fail(`owner authorization does not reference this candidate (needs version ${version} or fingerprint ${candidate.slice(0, 12)}…) — name it, or cite the standing authorization recorded in ${STANDING_GRANT_FILE} (authorization.standing: true).`);
  }
  // Denial detection is sentence-scoped and deterministic: a publication-denial sentence that is
  // explicitly scoped to unapproved/unreviewed candidates is a gate CONDITION (the genuine owner
  // message contains "Do not publish an unapproved candidate."), not an unconditional denial.
  // Pending markers always refuse — a pending state cannot authorize a publish now.
  const DENIAL = /\b(?:do\s*not\s*(?:publish|ship)|don'?t\s*(?:publish|ship)|never\s+(?:publish|ship)|publish(?:ing)?\s+is\s+(?:denied|blocked|revoked|forbidden|prohibited|not\s+permitted)|not\s+authorized\s+to\s+publish)\b/i;
  const APPROVAL_CONDITION = /\b(?:unapproved|not\s+approved|while\s+required\s+(?:fixes|findings|changes|minors)|until\s+(?:the\s+)?(?:final\s+)?(?:review|verification|approval|gates?))/i;
  for (const sentence of ownerText.split(/(?<=[.!?])\s+/)) {
    if (!DENIAL.test(sentence)) continue;
    if (!APPROVAL_CONDITION.test(sentence)) {
      fail(`owner message contains an unconditional publication denial ('${sentence.trim().slice(0, 140)}') — only a prohibition scoped to unapproved/unreviewed candidates may coexist with a publish grant.`);
    }
  }
  const pending = ownerText.match(/\b(?:approval\s+pending|pending\s+approval)\b/i);
  if (pending) fail(`owner message contains a pending marker ('${pending[0]}') — a pending state can never read as a grant.`);
  if (!/\bpublish/i.test(ownerText) || !/\b(?:authoriz|approv|grant|consent|order|instruct)/i.test(ownerText)) fail('owner message does not explicitly grant publishing for this candidate.');
  if (!/\b(?:verify|verification|review|gates?)/i.test(ownerText)) fail('owner authorization is not candidate-scoped conditional: the cited message must state publish conditions (official verification PASS + independent APPROVED review).');

  // All prerequisites hold. Decision record lives under .ukit/storage/ (fingerprint-excluded, no circularity).
  const dryRun = args.dryRun === true || /^(?:1|true)$/i.test(String(process.env.npm_config_dry_run ?? ''));
  const decision = {
    schema: 'ukit-release-publish-decision/1',
    version, candidate, dryRun,
    verified: {
      result: run.result, exitCode: run.exitCode, candidate: run.candidate, finishedAt: run.finishedAt,
      phases: run.phases.length, resultSha256: sha256File(verifyResult),
    },
    review: {
      verdict, reviewedAt: new Date(reviewedAt).toISOString(), reviewer, fallback,
      transcript, transcriptSha256: transcriptSha, receiptSha256: sha256File(reviewReceipt),
      nativeReviewMessage: {
        host: reviewSession.host, transcript: inspectedReview.realpath, messageUuid: reviewSession.messageUuid,
        layout: inspectedReview.layout, sessionId: inspectedReview.sessionId, agentId: inspectedReview.agentId,
        timestamp: inspectedReview.timestamp, observedModel: inspectedReview.observedModel, contentSha256: inspectedReview.sha,
      },
    },
    authorization: standing
      ? { by: authorization.by, mode: 'standing', file: STANDING_GRANT_FILE, commit: standingGrant.commit, contentSha256: standingGrant.sha }
      : {
        by: authorization.by, mode: 'message', host: ownerSourceRef.host, transcript: inspectedOwner.realpath,
        messageUuid: ownerSourceRef.messageUuid, role: ownerSourceRef.role ?? 'user', contentSha256: inspectedOwner.sha,
        sessionId: inspectedOwner.sessionId, layout: inspectedOwner.layout,
      },
    decidedAt: new Date().toISOString(),
    guard: 'scripts/release/publish-guard-core.mjs',
  };
  const decisionPath = path.join(rootDir, DECISION_DIR, `publish-${version}.json`);
  mkdirSync(path.dirname(decisionPath), { recursive: true });
  writeFileSync(decisionPath, `${JSON.stringify(decision, null, 2)}\n`);
  console.log(`[release:publish-guard] PASS: candidate ${candidate.slice(0, 12)}… (${version}) is verified (${run.phases.length} official native-exit phases), independently APPROVED (native reviewer session bound), and owner-authorized from ${standing ? `the standing grant in ${STANDING_GRANT_FILE}` : 'a genuine host source'}${dryRun ? ' (dry-run)' : ''}.`);
  if (fallback) console.log(`[release:publish-guard] DISCLOSED reviewer identity fallback: ${fallback}`);
  console.log(`[release:publish-guard] decision record: ${path.join(DECISION_DIR, `publish-${version}.json`)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();

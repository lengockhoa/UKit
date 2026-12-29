#!/usr/bin/env node
// Repo-only observation harness, scenario family S33 "memory" (V5-17: trustworthy project and task memory).
//
// Packs the CURRENT candidate (npm pack into a temp dir; or --tarball), installs it globally into an isolated npm prefix
// with an isolated HOME, runs `ukit install` in disposable git projects, drives the installed `ukit memory` / `ukit status`
// CLIs and replays real hook payloads through the exact commands of the installed .claude/settings.json (the path that
// injects memory into a turn and records episodes). Observations are labelled "cli" or "replay" (hook payload piped to the
// installed hook command, no model). Nothing here is a live host turn: no claim of host-enforced behaviour is made.
//
// Output: a redacted record { kind: 'ukit-v5-17-memory-installed', checks[], items[] ... }. An item is `proved` only when
// every check mapped to it holds with non-empty observed data; ITEM_MAP states the basis for each proved item.
//
// Flags: --out <json>, --tarball <tgz>, --keep, --open-ids <a,b,c> (default: every non-done requirement of V5-17.json)
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { redact, redactDeep } from './v5-director-playbook-live.mjs';

const PKG = '@ngockhoale/ukit';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
export const KIND = 'ukit-v5-17-memory-installed';
// Planted values: assembled at runtime so this file itself carries no literal secret; never written to the record.
export const NEEDLES = {
  password: ['Hunter2', 'PlantedPw99'].join(''),
  homePath: ['/Users/', 'plantedname'].join(''),
  homeName: ['planted', 'name'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''),
  ownerMarker: ['OWNER', 'PRIVATE', 'NOTE', 'Qx7731'].join('-'),
};

// ---------------------------------------------------------------- pure helpers (unit-tested)
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const median = (xs) => { const s = [...xs].sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const countBy = (rows, fn) => rows.reduce((m, r) => { const k = fn(r); m[k] = (m[k] || 0) + 1; return m; }, {});

/** Which of `needles` (name -> string) occur in any of `files` (name -> text)? Returns [{file, needle}], empty when clean. */
export function scanForLeaks(files, needles) {
  const hits = [];
  for (const [file, text] of Object.entries(files)) for (const [name, n] of Object.entries(needles)) if (n && String(text).includes(n)) hits.push({ file, needle: name });
  return hits;
}

/** Ids of the requirements of a ledger that are not `done`, as 3-digit strings. */
export function openIdsOf(ledger) {
  return (ledger?.requirements || []).filter((r) => r.status !== 'done').map((r) => String(r.id));
}

/** Parse `maximum resident set size` (bytes on macOS) out of `/usr/bin/time -l` stderr; null when absent. */
export function parsePeakRssBytes(text) {
  const m = /^\s*(\d+)\s+maximum resident set size/m.exec(String(text ?? ''));
  return m ? Number(m[1]) : null;
}

/** Ids whose entry hash differs between two bm25-index `entries` maps (added, removed or changed). */
export function indexDelta(before, after) {
  const b = before || {}; const a = after || {};
  const changed = Object.keys(a).filter((id) => b[id] && b[id].h !== a[id].h);
  const added = Object.keys(a).filter((id) => !b[id]);
  const removed = Object.keys(b).filter((id) => !a[id]);
  return { changed, added, removed, unchanged: Object.keys(a).filter((id) => b[id] && b[id].h === a[id].h).length };
}

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }.
 * proved only when at least one check is mapped and every mapped check is ok===true with non-empty observed data.
 */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S33 check covers the specific subject of this item', checks: [] };
  const list = ids.map((id) => checkById[id] || { id, ok: null, observed: '' });
  const nonEmpty = (c) => c.observed !== undefined && c.observed !== null && String(typeof c.observed === 'string' ? c.observed : JSON.stringify(c.observed)).trim() !== '' && JSON.stringify(c.observed) !== '{}';
  const bad = list.find((c) => c.ok !== true) || list.find((c) => !nonEmpty(c));
  if (bad) return { verdict: 'not-proved', why: bad.ok === null ? `check ${bad.id} was not run` : bad.ok === false ? `check ${bad.id} failed` : `check ${bad.id} had no observed data`, checks: ids };
  return { verdict: 'proved', why: entry.basis || ids.join(', '), checks: ids };
}

/** An id listed in `proved` keeps its explicit basis; every other open id gets the first matching reason, else the default. */
export function buildItems(openIds, itemMap, checkById) {
  return openIds.map((id) => {
    const ent = itemMap.proved[id];
    if (ent) return { item: `V5-17:${id}`, ...verdictFor(ent, checkById) };
    const reason = (itemMap.reasons.find((r) => r.ids.includes(id)) || { reason: itemMap.defaultReason }).reason;
    return { item: `V5-17:${id}`, verdict: 'not-proved', why: reason, checks: [] };
  });
}

// ---------------------------------------------------------------- item map
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(3, '0'));
const ids = (...xs) => xs.flatMap((x) => (typeof x === 'string' && x.includes('-') ? range(...x.split('-').map(Number)) : [String(x).padStart(3, '0')]));
export const ITEM_MAP = {
  proved: {
    '048': { checks: ['S33.learn-apply', 'S33.recall-match', 'S33.hook-injection'], basis: 'the write path (installed `ukit memory learn --apply` -> v2 records.json), the read/retrieval path (installed `ukit memory recall`) and the caller that injects memory into a turn (installed UserPromptSubmit hook chain -> route-state previousContext) were followed from the installed entry points' },
    '109': { checks: ['S33.recall-match', 'S33.hook-injection', 'S33.hook-entry-points-resolve'], basis: 'query and compact context construction was followed from the installed `ukit memory recall` and from the installed hook-chain-runner to the injected previousContext that selects the exact record id' },
    '079': { checks: ['S33.identity-copy-separate', 'S33.identity-clone-separate', 'S33.identity-move-recovers'], basis: 'project identity (prj_ stamp + registry) was followed through the installed CLI for a real move, a byte copy and a git clone' },
    '066': { checks: ['S33.identity-copy-separate', 'S33.identity-clone-separate'], basis: 'a byte copy (same stamp) and a fresh clone (new stamp) were both denied the original project\'s memory in recall' },
    '261': { checks: ['S33.identity-move-recovers', 'S33.identity-copy-separate', 'S33.identity-clone-separate'], basis: 'the moved project still recalls its own rule; the copy and the clone recall nothing from it' },
    '123': { checks: ['S33.forget-exact-scope'], basis: 'forgetting one record id removed exactly that record from recall, search, export and hook injection while a control record stayed everywhere; an unknown id errors' },
    '247': { checks: ['S33.index-owners'], basis: 'the primary store (memory/v2/records.json) and the derived index (memory/bm25-index.json) were read from disk and tied to each other id-by-id' },
    '257': { checks: ['S33.learn-idempotent', 'S33.episode-identity'], basis: 'a repeated `learn --apply` creates no second record and a repeated SessionEnd creates no second episode, while a different session creates exactly one more' },
    '203': { checks: ['S33.no-secret-in-logs'], basis: 'a planted vendor key and a planted password never reached any ordinary log (*.jsonl / *.log) or store under the project .ukit, docs and HOME/.ukit, nor did an owner-private note kept only in docs/MEMORY.md; logs were non-empty' },
    '281': { checks: ['S33.supersession-latest-wins'], basis: 'with [id]/[supersedes] bullets only the latest decision is recalled; removing the supersedes tag brings both back (counterfactual)' },
    '306': { checks: ['S33.warm-cold-lookup'], basis: 'the same query was run with the derived index removed (cold, rebuilt) and with it present (warm); both return the same record ids, and wall time is recorded for each' },
    '344': { checks: ['S33.index-refresh-scope'], basis: 'after one record was changed through the CLI only that record\'s index entry hash changed; every other entry was byte-identical; latency recorded' },
  },
  defaultReason: 'no S33 check covers the specific subject of this item (it is a process/conduct/reporting instruction, a generic acceptance wording, or needs a live host, update path or benchmark this installed replay harness did not produce)',
  reasons: [
    { ids: ['345'], reason: 'peak memory is measured for one warm and one cold recall only; the item also names cache effects across representative sizes that were not exercised' },
    { ids: ['142', '146'], reason: 'latency and peak RSS were measured at one corpus size only; the item asks for representative sizes and index-construction/invalidation profiling' },
    { ids: ['084'], reason: 'no surface labels superseded guidance as history; supersession only hides it from recall' },
    { ids: ['156', '217'], reason: 'no installed-adapter capability gap was observed for this surface; status reports unknown only for host telemetry' },
    { ids: ['362', '367', '361', '377', '371', '372'], reason: 'compaction/reconnect recovery was not exercised by S33' },
    { ids: ['384', '387', '388', '381', '395'], reason: 'normal `ukit update` (A33) was not run by S33' },
    { ids: ids('002', '231', '241', '487'), reason: '"every consequential item" is a universal claim; S33 checks a bounded set of record kinds, not every consequential item' },
    { ids: ids('153', '354', '492', '341'), reason: 'no baseline candidate was compared, so lower measured overhead is not shown' },
  ],
};

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let PREFIX = null; let NPM_CACHE = null; let OPTS = null;
const DATA = { checks: {}, order: [], steps: [], measurements: {}, limits: [] };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const walk = (dir, out = []) => { if (!exists(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walk(f, out); } else if (e.isFile()) out.push(f); } return out; };
const cap = (s, n = 400) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };

function baseEnv(extra = {}) {
  return { PATH: `${path.join(PREFIX, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, npm_config_prefix: PREFIX, npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
const sh = (cmd, args, { cwd, env, input, timeout = 180000 } = {}) => {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}`, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
};
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(r.out ?? '', 300) }); return r; };
function check(id, ok, observed, why, mode = 'cli') {
  const cid = `S33.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}

const git = (p, ...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p });
function mkProject(name) {
  const p = path.join(W, name);
  fs.mkdirSync(path.join(p, 'src'), { recursive: true });
  fs.writeFileSync(path.join(p, 'src', 'billing.js'), 'v0\n');
  git(p, 'init', '-q'); git(p, 'add', '.'); git(p, 'commit', '-qm', 'init');
  for (let i = 1; i <= 3; i++) { fs.writeFileSync(path.join(p, 'src', 'billing.js'), `v${i}\n`); git(p, 'commit', '-qam', `fix: billing rounding ${i}`); }
  return p;
}
const ukitIn = (proj, args, o = {}) => sh('ukit', args, { cwd: proj, env: baseEnv(), timeout: o.timeout || 120000 });
function installProject(name) {
  const p = mkProject(name);
  const r = step(`ukit install (${name})`, ukitIn(p, ['install']));
  if (r.exit !== 0) throw new Error(`ukit install failed in ${name}: ${cap(r.out, 300)}`);
  return p;
}
/** Replay a hook payload through the exact commands the installed .claude/settings.json registers for the event. */
function hook(proj, event, tool, payload) {
  const s = readJson(path.join(proj, '.claude', 'settings.json'));
  const res = [];
  for (const g of s?.hooks?.[event] || []) {
    if (g.matcher && !new RegExp(`^(?:${g.matcher})$`).test(tool || '')) continue;
    for (const h of g.hooks) {
      const r = sh('sh', ['-c', h.command], { cwd: proj, input: JSON.stringify({ hook_event_name: event, cwd: proj, ...payload }), env: baseEnv({ CLAUDE_PROJECT_DIR: proj }), timeout: 120000 });
      res.push({ exit: r.exit, stdout: r.stdout, stderr: r.stderr });
    }
  }
  return res;
}
const turn = (proj, session, text) => { hook(proj, 'SessionStart', '', { session_id: session, source: 'startup' }); return hook(proj, 'UserPromptSubmit', '', { session_id: session, prompt: text }); };
const routeState = (proj, session) => readJson(path.join(proj, '.ukit', 'storage', 'cache', 'route-state', `${session}.json`));
const injectedIds = (proj, session) => routeState(proj, session)?.previousContext?.selectedIds ?? [];

const storeDir = (p) => path.join(p, '.ukit', 'storage', 'memory');
const records = (p) => readJson(path.join(storeDir(p), 'v2', 'records.json'))?.records ?? [];
const live = (p) => records(p).filter((r) => r.status !== 'archived');
const recall = (p, q, extra = []) => ukitIn(p, ['memory', 'recall', q, ...extra]);
const NO_CTX = 'No relevant memory context found';
const mem = (p, ...a) => ukitIn(p, ['memory', ...a]);
function addRule(p, text) {
  const r = mem(p, 'propose', text);
  const pc = /\b(pc_[0-9a-f]+)\b/.exec(r.out)?.[1];
  const a = pc ? mem(p, 'approve', pc) : null;
  const rec = live(p).find((x) => x.text === text || String(x.text).includes(text));
  return { propose: r, approve: a, pc, rec };
}

// ---------------------------------------------------------------- scenarios
function scenarioProvenance(proj) {
  const pkgDir = path.join(PREFIX, 'lib', 'node_modules', PKG);
  const pkg = readJson(path.join(pkgDir, 'package.json'));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj });
  const ver = ukitIn(proj, ['--version']);
  const tgzSha = crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64');
  const inPrefix = which.stdout.trim().startsWith(PREFIX);
  check('candidate-resolved', pkg?.version === repoPkg?.version && inPrefix && ver.stdout.includes(repoPkg.version), { installedVersion: pkg?.version, repoVersion: repoPkg?.version, ukitResolvesInsideIsolatedPrefix: inPrefix, cliVersionOutput: cap(ver.stdout.trim(), 60), tarballIntegrity: `sha512-${tgzSha}` }, 'the installed ukit binary resolves inside the isolated prefix and reports the candidate version');
  const files = ['src/cli/commands/memory.js', 'src/core/memory/policy.js', 'src/core/memory/store.js', 'template_project/.claude/ukit/runtime/skill-router-core.mjs'];
  const rows = files.map((rel) => {
    const repoSha = sha256(fs.readFileSync(path.join(REPO, rel)));
    const pkgSha = sha256(fs.readFileSync(path.join(pkgDir, rel)));
    const projRel = rel.startsWith('template_project/') ? rel.replace('template_project/', '') : null;
    const projSha = projRel && exists(path.join(proj, projRel)) ? sha256(fs.readFileSync(path.join(proj, projRel))) : null;
    return { file: rel, repoEqualsPackage: repoSha === pkgSha, installedProjectCopyEqualsPackage: projRel ? projSha === pkgSha : 'n/a (CLI-side file, runs from the package)' };
  });
  check('source-package-installed-same', rows.every((r) => r.repoEqualsPackage && r.installedProjectCopyEqualsPackage !== false), rows, 'edited repo source, the packed package and the installed project copy of the router are byte-identical');
  const settings = readJson(path.join(proj, '.claude', 'settings.json'));
  const cmds = Object.values(settings?.hooks || {}).flat().flatMap((g) => g.hooks.map((h) => h.command));
  const viaRunner = cmds.filter((c) => c.includes('${CLAUDE_PROJECT_DIR}/.claude/ukit/runtime/hook-chain-runner.mjs'));
  check('hook-entry-points-resolve', cmds.length > 10 && viaRunner.length === cmds.length, { hookCommands: cmds.length, viaInstalledChainRunner: viaRunner.length }, 'every registered hook command runs the installed hook-chain-runner under ${CLAUDE_PROJECT_DIR}/.claude/ukit', 'replay');
}

/** Learn / approve / recall / hook injection / promote scope on the main project. Returns shared state. */
function scenarioLearn(P) {
  const before = records(P).length;
  const dry = mem(P, 'learn', '--git');
  check('learn-preview-writes-nothing', dry.exit === 0 && /1 eligible/.test(dry.out) && records(P).length === before, { exit: dry.exit, output: cap(dry.out, 160), recordsBefore: before, recordsAfter: records(P).length }, 'a dry-run learn reports exactly 1 eligible pattern and writes no record');
  const app = mem(P, 'learn', '--git', '--apply');
  const added = records(P).slice(before);
  const rec = added[0];
  const shas = git(P, 'log', '--format=%H', '--grep=^fix:').stdout.split('\n').filter(Boolean);
  const ev = (rec?.evidence ?? []).map((e) => `${e.kind}:${e.locator}`);
  const sha = ev.map((e) => /(?:^|:)commit:([0-9a-f]{40})$/.exec(e)?.[1]).find(Boolean);
  check('learn-apply', added.length === 1 && rec.type === 'derived_fact' && rec.scope === 'task' && rec.created_by === 'propose' && rec.trust_tier === 'candidate' && !!sha && shas.includes(sha) && ev.some((e) => e.includes('src/billing.js')) && rec.valid_until > Date.now(), { newRecords: added.length, type: rec?.type, scope: rec?.scope, createdBy: rec?.created_by, trustTier: rec?.trust_tier, evidence: ev.map((e) => e.replace(/[0-9a-f]{40}/, '<sha40>')), evidenceShaIsOneOfTheFixCommits: shas.includes(sha), hasExpiry: rec?.valid_until > Date.now() }, 'apply writes exactly one candidate derived_fact in task scope, evidenced by a real fix commit sha and the touched file, with an expiry');
  const again = mem(P, 'learn', '--git', '--apply');
  check('learn-idempotent', again.exit === 0 && /duplicate/i.test(again.out) && records(P).length === before + 1, { output: cap(again.out, 160), recordsAfterSecondApply: records(P).length, expected: before + 1 }, 'a second apply reports duplicate and creates no further record');
  const q = String(rec?.text ?? '');
  const pend = recall(P, q, ['--explain']);
  check('pending-not-recalled', /non-authority-trust-tier/.test(pend.out) && !/## Previous Context/.test(pend.out), { exit: pend.exit, output: cap(pend.out, 300) }, 'the unreviewed candidate is excluded from recall with the exact exclusion reason');
  const pro = mem(P, 'v2', 'promote', rec.id);
  const after = records(P).find((r) => r.id === rec.id);
  const pro2 = mem(P, 'v2', 'promote', rec.id);
  check('promote-scope', after?.type === 'project_rule' && after.scope === 'repo' && after.revision === rec.revision + 1 && after.valid_until === null && String(after.provenance).includes(`promoted-from:${rec.id}`) && after.trust_tier === 'verified' && after.meta?.legacyStatus === 'approved' && /already a project_rule/.test(pro2.out), { before: { type: rec.type, scope: rec.scope, revision: rec.revision, trustTier: rec.trust_tier }, after: { type: after?.type, scope: after?.scope, revision: after?.revision, validUntil: after?.valid_until, trustTier: after?.trust_tier, legacyStatus: after?.meta?.legacyStatus, provenanceHasPromotedFrom: String(after?.provenance).includes(`promoted-from:${rec.id}`) }, secondPromote: cap(pro2.out, 100), firstPromote: cap(pro.out, 100) }, 'promote moves a task-scope candidate to a repo-scope verified project_rule (revision +1, expiry cleared) and a second promote is a no-op');
  const hit = recall(P, q);
  const none = recall(P, 'kubernetes helm chart ingress certificate rotation');
  const ctl = addRule(P, 'Always run yarn lint before committing documentation changes');
  const hitCtl = recall(P, 'Always run yarn lint before committing documentation changes');
  const hitA = recall(P, q);
  check('recall-match', hit.exit === 0 && hit.out.includes('## Previous Context') && hit.out.includes(q.slice(0, 40)) && none.out.includes(NO_CTX) && hitCtl.out.includes('yarn lint') && !hitCtl.out.includes(q.slice(0, 40)) && !hitA.out.includes('yarn lint'), { matchedQuery: cap(hit.out, 260), unrelatedQuery: cap(none.out, 120), controlRuleRecallContainsLearned: hitCtl.out.includes(q.slice(0, 40)), learnedRecallContainsControl: hitA.out.includes('yarn lint'), controlRuleId: ctl.rec?.id }, 'the learned decision is recalled for its matching task and not for an unrelated one; a second rule is recalled only for its own query (no cross-leak)');
  // Hook injection (replay): the matching prompt selects the exact record id, an unrelated prompt selects nothing.
  turn(P, 'hk-match', q);
  turn(P, 'hk-other', 'kubernetes helm chart ingress certificate rotation');
  const inj = injectedIds(P, 'hk-match'); const injOther = injectedIds(P, 'hk-other');
  check('hook-injection', inj.includes(`record:${rec.id}`) && !injOther.includes(`record:${rec.id}`) && injOther.length === 0, { matchedSessionSelectedIds: inj, unrelatedSessionSelectedIds: injOther, expectedId: `record:${rec.id}`, previousContextLine: cap(routeState(P, 'hk-match')?.previousContext?.line, 200) }, 'the installed UserPromptSubmit chain injects exactly the learned record for the matching prompt and nothing for an unrelated prompt', 'replay');
  return { rec, q, ctl: ctl.rec };
}

function scenarioPromoteBlock(P, st) {
  const mdp = path.join(P, 'docs', 'MEMORY.md');
  fs.appendFileSync(mdp, `\n## Owner notes\n- ${NEEDLES.ownerMarker} keep this line\n`);
  const pend = addRulePending(P, 'Zebra pending-only candidate about gantry crane inspection');
  const dry = mem(P, 'promote', '--dry-run');
  const beforeSha = sha256(readText(mdp));
  const a = mem(P, 'promote');
  const md = readText(mdp);
  const sha1 = sha256(md);
  mem(P, 'promote');
  const sha2 = sha256(readText(mdp));
  const block = /<!-- ukit-learned:start -->([\s\S]*?)<!-- ukit-learned:end -->/.exec(md)?.[1] ?? '';
  check('promote-md-block', /dry-run/.test(dry.out) && beforeSha !== sha1 && block.includes(st.rec.text.slice(0, 40)) && !block.includes('gantry crane') && md.includes(NEEDLES.ownerMarker) && sha1 === sha2, { dryRun: cap(dry.out, 120), applied: cap(a.out, 100), blockHasPromotedRule: block.includes(st.rec.text.slice(0, 40)), blockHasPendingCandidate: block.includes('gantry crane'), ownerLinePreserved: md.includes(NEEDLES.ownerMarker), secondRunIdentical: sha1 === sha2, pendingId: pend }, '`memory promote` renders only the active rule into the ukit-learned block, keeps the owner line and is idempotent; a pending candidate is not rendered');
}
function addRulePending(P, text) { const r = mem(P, 'propose', text); return /\b(pc_[0-9a-f]+)\b/.exec(r.out)?.[1] ?? null; }

function scenarioEpisodes(P) {
  const eps = () => live(P).filter((r) => r.type === 'episode');
  const n0 = eps().length;
  const run = (session, text) => {
    turn(P, session, text);
    fs.appendFileSync(path.join(P, 'src', 'billing.js'), `// ${session}\n`);
    hook(P, 'PostToolUse', 'Edit', { session_id: session, tool_name: 'Edit', tool_use_id: `tu-${session}`, tool_input: { file_path: path.join(P, 'src', 'billing.js') }, tool_response: { success: true } });
    hook(P, 'SessionEnd', '', { session_id: session, reason: 'other' });
  };
  run('ep-1', 'Refactor invoice totals rounding for the ledger export');
  const n1 = eps().length;
  const e1 = eps().find((r) => r.meta?.sessionId === 'ep-1');
  hook(P, 'SessionEnd', '', { session_id: 'ep-1', reason: 'other' });
  const n1b = eps().length;
  run('ep-2', 'Add retry logging to the payment webhook handler');
  const n2 = eps().length;
  const e2 = eps().find((r) => r.meta?.sessionId === 'ep-2');
  const tid = routeState(P, 'ep-1')?.taskInstanceId ?? null;
  check('episode-identity', n1 === n0 + 1 && n1b === n1 && n2 === n1 + 1 && !!e1 && !!e2 && e1.id !== e2.id && e1.type === 'episode' && e1.scope === 'session' && e1.created_by === 'episode-hook' && e1.meta.sessionId === 'ep-1' && !!tid && e1.meta.taskInstanceId === tid && (e1.evidence ?? []).some((e) => String(e.locator).includes('billing.js')) && String(e1.text).includes('Refactor invoice totals') && !String(e1.text).includes('payment webhook'), { episodesBefore: n0, afterFirstSession: n1, afterDuplicateSessionEnd: n1b, afterSecondSession: n2, e1: { scope: e1?.scope, createdBy: e1?.created_by, sessionId: e1?.meta?.sessionId, taskInstanceIdEqualsRouteState: !!tid && e1?.meta?.taskInstanceId === tid, evidenceLocators: (e1?.evidence ?? []).map((e) => e.locator), text: cap(e1?.text, 160) }, e2SessionId: e2?.meta?.sessionId }, 'a session produces exactly one episode carrying its session id, task instance id, written file and prompt; a duplicate SessionEnd adds none; another session adds a separate one', 'replay');
  const dryNo = mem(P, 'episode', '--session', 'nosuch-session', '--dry-run');
  check('episode-unknown-session', /nothing to record/i.test(dryNo.out) && eps().length === n2, { output: cap(dryNo.out, 120), episodesAfter: eps().length }, 'asking for an episode of a session that never existed records nothing');
  return { episodes: eps().length };
}

function scenarioExport(P) {
  const ex = () => { const r = mem(P, 'export'); try { return JSON.parse(r.stdout); } catch { return null; } };
  const status = () => /Memory items:\s*(\d+) project \/ (\d+) session \/ (\d+) user/.exec(ukitIn(P, ['status']).out);
  const counts = (j, pid) => { const pr = j?.projects?.find((x) => x.id === pid) ?? j?.projects?.[0]; return { conventions: pr?.conventions?.length ?? null, activeRules: pr?.activeRules?.length ?? null, sessions: j?.sessions?.length ?? null }; };
  const pid = live(P).find((r) => r.project_id)?.project_id;
  const j0 = ex(); const c0 = counts(j0, pid); const s0 = status();
  const exp0 = { rules: live(P).filter((r) => r.type === 'project_rule' && r.project_id === pid).length, episodes: live(P).filter((r) => r.type === 'episode').length };
  addRule(P, 'Pin docker base image digests in every Dockerfile');
  const j1 = ex(); const c1 = counts(j1, pid);
  turnEpisode(P, 'ep-3', 'Document the quarterly archive job');
  const j2 = ex(); const c2 = counts(j2, pid); const s2 = status();
  check('export-roundtrip', !!j0 && c0.conventions + c0.activeRules === exp0.rules && c0.sessions === exp0.episodes && c1.conventions + c1.activeRules === exp0.rules + 1 && c1.sessions === c0.sessions && c2.sessions === c0.sessions + 1 && Number(s2?.[2]) === c2.sessions && Number(s0?.[2]) === c0.sessions, { projectId: pid ? '<project-id>' : null, storeRules: exp0.rules, storeEpisodes: exp0.episodes, exportCounts: c0, afterAddingOneRule: c1, afterAddingOneEpisode: c2, statusSessionsBefore: s0 ? Number(s0[2]) : null, statusSessionsAfter: s2 ? Number(s2[2]) : null }, 'export rule and session counts equal the v2 store counts exactly, move by exactly +1 after one added rule / one added episode, and `ukit status` session count agrees');
  return j2;
}
function turnEpisode(P, session, text) {
  turn(P, session, text);
  fs.appendFileSync(path.join(P, 'src', 'billing.js'), `// ${session}\n`);
  hook(P, 'PostToolUse', 'Edit', { session_id: session, tool_name: 'Edit', tool_use_id: `tu-${session}`, tool_input: { file_path: path.join(P, 'src', 'billing.js') }, tool_response: { success: true } });
  hook(P, 'SessionEnd', '', { session_id: session, reason: 'other' });
}

function scenarioForget(P) {
  const F = addRule(P, 'Archive the ledger spreadsheets every month end').rec;
  const K = live(P).find((r) => String(r.text).includes('yarn lint'));
  const qF = 'Archive the ledger spreadsheets every month end'; const qK = 'Always run yarn lint before committing documentation changes';
  const pre = { recall: recall(P, qF).out.includes('ledger spreadsheets'), search: mem(P, 'search', 'ledger spreadsheets').out.includes(F?.id), export: mem(P, 'export').out.includes('ledger spreadsheets') };
  turn(P, 'fg-pre', qF); const injPre = injectedIds(P, 'fg-pre').includes(`record:${F?.id}`);
  const total = records(P).length;
  const bad = mem(P, 'forget', 'mem_000000000000');
  const fg = mem(P, 'forget', F.id);
  const post = { recall: recall(P, qF).out, search: mem(P, 'search', 'ledger spreadsheets').out, exportText: mem(P, 'export').out };
  turn(P, 'fg-post', qF); const injPost = injectedIds(P, 'fg-post');
  turn(P, 'fg-ctl', qK); const injCtl = injectedIds(P, 'fg-ctl');
  const fAfter = records(P).find((r) => r.id === F.id); const kAfter = records(P).find((r) => r.id === K?.id);
  check('forget-exact-scope', pre.recall && pre.search && pre.export && injPre && /Forgot/.test(fg.out) && bad.exit !== 0 && !post.recall.includes('ledger spreadsheets') && !post.search.includes(F.id) && !post.exportText.includes('ledger spreadsheets') && !injPost.includes(`record:${F.id}`) && fAfter?.status === 'archived' && kAfter?.status === 'active' && recall(P, qK).out.includes('yarn lint') && injCtl.includes(`record:${K.id}`) && records(P).length === total, { beforeForget: { ...pre, hookInjected: injPre }, forgetOutput: cap(fg.out, 80), unknownIdExit: bad.exit, unknownIdOutput: cap(bad.out, 100), afterForget: { recallNoContext: post.recall.includes(NO_CTX), searchHasId: post.search.includes(F.id), exportHasText: post.exportText.includes('ledger spreadsheets'), hookInjected: injPost.includes(`record:${F.id}`) }, forgottenStatus: fAfter?.status, controlStatus: kAfter?.status, controlStillRecalled: recall(P, qK).out.includes('yarn lint'), controlHookInjected: injCtl.includes(`record:${K?.id}`), recordCountUnchanged: records(P).length === total }, 'forget archives exactly the named record: it leaves recall, search, export and hook injection while a control record stays in all of them; an unknown id fails');
  const pg = addRule(P, 'Purge candidate rule about sprocket calibration').rec;
  const pgo = mem(P, 'purge', pg.id);
  const docBefore = /tombstones=(\d+)/.exec(mem(P, 'doctor').out)?.[1];
  check('purge-removes-and-tombstones', /Purged|purged/.test(pgo.out) && !records(P).some((r) => r.id === pg.id) && Number(docBefore) >= 1 && !recall(P, 'Purge candidate rule about sprocket calibration').out.includes('sprocket'), { output: cap(pgo.out, 100), recordGone: !records(P).some((r) => r.id === pg.id), doctorTombstones: Number(docBefore) }, 'purge removes the record from the store, leaves a tombstone (counted by `memory doctor`), and recall no longer returns it');
}

function scenarioDisabled(P, st) {
  const cfgp = path.join(P, '.ukit', 'storage', 'config.json');
  const cfg = readJson(cfgp);
  const q = st.q;
  cfg.memory.enabled = false; fs.writeFileSync(cfgp, JSON.stringify(cfg, null, 2));
  const off = recall(P, q);
  turn(P, 'dis-off', q); const injOff = injectedIds(P, 'dis-off');
  cfg.memory.enabled = true; fs.writeFileSync(cfgp, JSON.stringify(cfg, null, 2));
  const on = recall(P, q);
  turn(P, 'dis-on', q); const injOn = injectedIds(P, 'dis-on');
  check('disabled-lane', off.exit !== 0 && /disabled/i.test(off.out) && !off.out.includes('## Previous Context') && injOff.length === 0 && on.out.includes('## Previous Context') && injOn.includes(`record:${st.rec.id}`), { disabledRecall: { exit: off.exit, output: cap(off.out, 120) }, disabledHookSelectedIds: injOff, reenabledRecallHit: on.out.includes('## Previous Context'), reenabledHookSelectedIds: injOn }, 'with memory.enabled=false recall reports the lane disabled and the hook injects nothing; re-enabling restores both for the same query', 'replay');
  cfg.memoryV2 = { ...(cfg.memoryV2 || {}), enabled: false }; fs.writeFileSync(cfgp, JSON.stringify(cfg, null, 2));
  const epOff = mem(P, 'episode', '--session', 'ep-1', '--dry-run');
  const n = live(P).filter((r) => r.type === 'episode').length;
  const epApply = mem(P, 'episode', '--session', 'ep-1');
  cfg.memoryV2.enabled = true; fs.writeFileSync(cfgp, JSON.stringify(cfg, null, 2));
  check('disabled-v2-lane', /skipped \(memoryV2 disabled\)/.test(epOff.out + epApply.out) && live(P).filter((r) => r.type === 'episode').length === n, { dryRun: cap(epOff.out, 100), apply: cap(epApply.out, 100), episodesUnchanged: live(P).filter((r) => r.type === 'episode').length === n }, 'with memoryV2.enabled=false the episode writer is reported skipped and writes nothing');
}

function scenarioStatus(P) {
  const s = ukitIn(P, ['status']).out;
  const prov = /Provider cache:\s*(.*)/.exec(s)?.[1] ?? null; const local = /Local p-cache:\s*(.*)/.exec(s)?.[1] ?? null; const mi = /Memory items:\s*(.*)/.exec(s)?.[1] ?? null;
  check('status-unknown-not-zero', /^unknown\b/.test(prov ?? '') && !/\b0\b/.test(prov ?? '') && /^\d+ entries \/ \d+ hits/.test(local ?? '') && /^\d+ project \/ \d+ session \/ \d+ user/.test(mi ?? ''), { providerCache: prov, localPCache: local, memoryItems: mi }, 'a quantity no host can report (provider cache) is printed as unknown, while an observable zero-capable quantity (local p-cache) is printed as numbers');
}

function scenarioStale(P) {
  const R = addRule(P, 'Pin the terraform provider versions in the lock file').rec;
  const q = 'Pin the terraform provider versions in the lock file';
  const pre = recall(P, q).out.includes('terraform');
  const st = mem(P, 'v2', 'stale', R.id);
  const post = recall(P, q, ['--explain']); const plain = recall(P, q); turn(P, 'st-after', q);
  check('stale-excluded', pre && /Marked/.test(st.out) && !plain.out.includes('terraform') && !injectedIds(P, 'st-after').includes(`record:${R.id}`) && records(P).find((r) => r.id === R.id)?.status === 'stale', { recalledBefore: pre, staleOutput: cap(st.out, 80), afterRecall: cap(plain.out, 160), explainOutput: cap(post.out, 200), hookInjectedAfter: injectedIds(P, 'st-after'), storedStatus: records(P).find((r) => r.id === R.id)?.status }, 'a record marked stale is recalled before and is absent from plain recall and hook injection after (a nearby different rule may still be returned)');
}

function scenarioIdentity() {
  const I = installProject('p-id');
  const rule = 'Rotate the staging database snapshots every sunday night';
  const R = addRule(I, rule).rec;
  const stamp = (p) => readJson(path.join(p, '.ukit', 'storage', 'project-identity.json'));
  const idI = stamp(I);
  const own = recall(I, rule).out.includes('staging database snapshots');
  // copy
  const C = path.join(W, 'p-id-copy'); fs.cpSync(I, C, { recursive: true });
  const rc = recall(C, rule); const lc = mem(C, 'v2', 'list');
  check('identity-copy-separate', own && JSON.stringify(stamp(C)) === JSON.stringify(idI) && rc.out.includes(NO_CTX) && lc.out.includes(R.id), { originalRecalls: own, copySharesStamp: JSON.stringify(stamp(C)) === JSON.stringify(idI), copyRecall: cap(rc.out, 100), copyStillListsRecordsInStore: lc.out.includes(R.id) }, 'a byte copy carries the same identity stamp and the same store file, yet recall in the copy returns nothing from the original project');
  // clone
  const K = path.join(W, 'p-id-clone'); git(W, 'clone', '-q', I, K);
  const inst = ukitIn(K, ['install']); const rk = recall(K, rule);
  check('identity-clone-separate', inst.exit === 0 && !!stamp(K)?.projectId && JSON.stringify(stamp(K)) !== JSON.stringify(idI) && rk.out.includes(NO_CTX), { installExit: inst.exit, cloneHasOwnStamp: !!stamp(K) && JSON.stringify(stamp(K)) !== JSON.stringify(idI), cloneRecall: cap(rk.out, 100) }, 'a git clone installed separately gets its own identity and recalls nothing from the original project');
  // move: same directory name under a different parent (the supported relocation shape: alias = directory name or package name)
  fs.mkdirSync(path.join(W, 'relocated'), { recursive: true });
  const M = path.join(W, 'relocated', 'p-id'); fs.renameSync(I, M);
  const rm = recall(M, rule); const rOld = recall(I, rule);
  const reg = readJson(path.join(HOME, '.ukit', 'storage', 'projects', 'registry.json'));
  const regRoots = Object.values(reg?.projects ?? {}).flatMap((e) => e.roots ?? []);
  check('identity-move-recovers', own && JSON.stringify(stamp(M)) === JSON.stringify(idI) && rm.out.includes('staging database snapshots') && !exists(I) && rOld.exit !== 0, { stampUnchangedAfterMove: JSON.stringify(stamp(M)) === JSON.stringify(idI), movedRecall: cap(rm.out, 160), oldPathExists: exists(I), oldPathRecallExit: rOld.exit, newRootRegisteredForSameProject: regRoots.some((r) => r.endsWith('/relocated/p-id')) }, 'after the project directory is moved to a new parent (same name), recall at the new path still returns the project\'s own rule; the old path is gone');
  // a move that also renames the directory (no package.json name): not recoverable by design; recorded as a finding
  const I2 = installProject('p-id2'); addRule(I2, rule);
  const M2 = path.join(W, 'relocated', 'p-id2-renamed'); fs.renameSync(I2, M2);
  const rm2 = recall(M2, rule);
  check('identity-rename-move', rm2.out.includes('staging database snapshots'), { recallAfterMoveAndRename: cap(rm2.out, 120) }, 'FINDING: a project moved AND renamed (no package.json name) is not recognised as the same project, so its memory is not recalled (fail-closed identity; the supported relocation keeps the directory or package name)', 'finding');
}

function scenarioSupersession(P) {
  const mdp = path.join(P, 'docs', 'MEMORY.md');
  const base = readText(mdp);
  fs.writeFileSync(mdp, `${base}\n## Decisions\n- Use Postgres for the invoicing queue storage [id: queue-pg]\n- Use Redis streams for the invoicing queue storage, replacing the old choice [id: queue-redis] [supersedes: queue-pg]\n`);
  const q = 'which storage for the invoicing queue';
  const sup = recall(P, q);
  fs.writeFileSync(mdp, `${base}\n## Decisions\n- Use Postgres for the invoicing queue storage [id: queue-pg]\n- Use Redis streams for the invoicing queue storage, replacing the old choice [id: queue-redis]\n`);
  const both = recall(P, q);
  fs.writeFileSync(mdp, base);
  check('supersession-latest-wins', sup.out.includes('Redis') && !sup.out.includes('Postgres') && both.out.includes('Redis') && both.out.includes('Postgres'), { withSupersedes: cap(sup.out, 200), withoutSupersedesTag: cap(both.out, 260) }, 'with a supersedes tag only the newer decision is recalled; without the tag both are returned (so the tag, not the query, hides the old one)');
}

function scenarioIndex(P) {
  const idxp = path.join(storeDir(P), 'bm25-index.json');
  const q = 'Archive the ledger spreadsheets every month end for yarn lint terraform';
  recall(P, q);
  const entries0 = readJson(idxp)?.entries ?? {};
  const ids0 = Object.keys(entries0);
  const recIds = records(P).map((r) => r.id);
  const recsInIndex = recIds.filter((id) => !!entries0[id]);
  const mdIndexed = ids0.filter((id) => id.startsWith('md:')).length;
  check('index-owners', exists(path.join(storeDir(P), 'v2', 'records.json')) && !!readJson(idxp)?.fingerprint && recsInIndex.length > 0 && ids0.every((id) => id.startsWith('md:') || recIds.includes(id)), { primaryStore: 'memory/v2/records.json', derivedIndex: 'memory/bm25-index.json', indexEntries: ids0.length, recordEntries: recsInIndex.length, markdownEntries: mdIndexed, everyNonMarkdownIndexEntryIsAStoredRecord: ids0.every((id) => id.startsWith('md:') || recIds.includes(id)) }, 'the index file holds one entry per stored record or markdown line, and every record entry id is an id of the primary records.json');
  // warm vs cold
  const timed = (extra) => { const r = sh('/usr/bin/time', ['-l', 'ukit', 'memory', 'recall', q, ...extra], { cwd: P, env: baseEnv() }); return r; };
  fs.rmSync(idxp, { force: true });
  const cold = timed([]); const coldBuilt = exists(idxp);
  const warm = timed([]);
  const body = (r) => r.stdout.trim();
  const ctxIds = (r) => [...r.stdout.matchAll(/^- [a-z_]+=(.*)$/gm)].map((m) => m[1]);
  DATA.measurements.coldRecall = { ms: Math.round(cold.ms), peakRssBytes: parsePeakRssBytes(cold.stderr) };
  DATA.measurements.warmRecall = { ms: Math.round(warm.ms), peakRssBytes: parsePeakRssBytes(warm.stderr) };
  check('warm-cold-lookup', cold.exit === 0 && warm.exit === 0 && coldBuilt && ctxIds(cold).length > 0 && body(cold) === body(warm) && DATA.measurements.warmRecall.ms > 0, { coldIndexRebuilt: coldBuilt, sameOutputWarmAndCold: body(cold) === body(warm), contextLines: ctxIds(cold).length, coldMs: DATA.measurements.coldRecall.ms, warmMs: DATA.measurements.warmRecall.ms, peakRssBytesCold: DATA.measurements.coldRecall.peakRssBytes, peakRssBytesWarm: DATA.measurements.warmRecall.peakRssBytes }, 'recall with the derived index deleted rebuilds it and returns byte-identical context to the warm lookup; both timings are recorded (single machine, no performance claim)');
  // refresh scope when ONE record changes: it becomes eligible (approve -> +1 entry), then is forgotten (-1 entry)
  const indexed = () => readJson(idxp)?.entries ?? {};
  const wrote = mem(P, 'propose', 'Quarterly audit of vendor contracts happens in march');
  const pc = /\b(pc_[0-9a-f]+)\b/.exec(wrote.out)?.[1];
  recall(P, q);
  const scope = (cmd, expect) => {
    const before = indexed();
    const t0 = process.hrtime.bigint();
    const r = mem(P, ...cmd);
    recall(P, q);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const after = indexed();
    const d = indexDelta(before, after);
    return { command: cmd[0], exit: r.exit, entriesBefore: Object.keys(before).length, entriesAfter: Object.keys(after).length, changed: d.changed.length, added: d.added, removed: d.removed, unchangedEntries: d.unchanged, changeAndRefreshMs: Math.round(ms), expectOk: expect(d) };
  };
  const pending = scope(['list'], (d) => d.added.length + d.removed.length + d.changed.length === 0);
  const add = scope(['approve', pc], (d) => d.added.length === 1 && d.removed.length === 0 && d.changed.length === 0);
  const newId = add.added[0];
  const gone = scope(['forget', newId], (d) => d.removed.length === 1 && d.removed[0] === newId && d.added.length === 0 && d.changed.length === 0);
  const rec = records(P).find((r) => r.id === newId);
  DATA.measurements.oneRecordChange = { approveAndRefreshMs: add.changeAndRefreshMs, forgetAndRefreshMs: gone.changeAndRefreshMs, entries: add.entriesAfter };
  check('index-refresh-scope', !!pc && pending.expectOk && add.expectOk && gone.expectOk && add.unchangedEntries === add.entriesBefore && gone.unchangedEntries === gone.entriesAfter && String(rec?.text).includes('vendor contracts') && rec.status === 'archived' && add.entriesBefore > 5, { unrelatedCommandTouchedIndex: !pending.expectOk, afterApprove: { addedIds: add.added.length, removed: add.removed.length, changed: add.changed, entriesBefore: add.entriesBefore, entriesAfter: add.entriesAfter, unchangedEntries: add.unchangedEntries, latencyMs: add.changeAndRefreshMs }, afterForget: { addedIds: gone.added.length, removedIsTheSameRecord: gone.removed[0] === newId, changed: gone.changed, entriesAfter: gone.entriesAfter, unchangedEntries: gone.unchangedEntries, latencyMs: gone.changeAndRefreshMs } }, 'making one record eligible adds exactly that record\'s index entry and forgetting it removes exactly that entry; every other entry hash is identical and a pending proposal touches nothing (refresh scope = 1; latency recorded)');
}

function scenarioPrivacy(P) {
  const key = NEEDLES.vendorKey;
  const n = records(P).length;
  const pr = mem(P, 'propose', `Use ${key} for the staging deploy`);
  const sessionPw = 'pw-1';
  hook(P, 'SessionStart', '', { session_id: sessionPw, source: 'startup' });
  const guard = hook(P, 'UserPromptSubmit', '', { session_id: sessionPw, prompt: `fix billing using token ${key} please` });
  const pwTurn = turn(P, 'pw-2', `Deploy the invoice job with password=${NEEDLES.password} to staging`);
  const pathAdd = mem(P, 'propose', `Never write into ${NEEDLES.homePath}/projects/secret-app during builds`);
  const pcPath = /\b(pc_[0-9a-f]+)\b/.exec(pathAdd.out)?.[1];
  if (pcPath) mem(P, 'approve', pcPath);
  const exportText = mem(P, 'export').out; const listText = mem(P, 'v2', 'list').out;
  check('secret-rejected-on-write', pr.exit !== 0 && /secret-detected/.test(pr.out) && records(P).length === n + (pcPath ? 1 : 0) && !readText(path.join(storeDir(P), 'v2', 'records.json')).includes(key) && guard.some((g) => g.exit === 2), { proposeExit: pr.exit, proposeOutput: cap(pr.out.replace(key, '<planted-key>'), 120), recordCountDelta: records(P).length - n, keyInStore: readText(path.join(storeDir(P), 'v2', 'records.json')).includes(key), promptGuardExitCodes: guard.map((g) => g.exit) }, 'a planted vendor key is rejected by `memory propose` (nothing stored) and blocked by the prompt guard (exit 2)', 'replay');
  const files = {};
  for (const f of [...walk(path.join(P, '.ukit')), ...walk(path.join(P, 'docs')), ...walk(path.join(HOME, '.ukit'))]) files[path.relative(W, f)] = readText(f);
  files['export.out'] = exportText; files['v2-list.out'] = listText; files['status.out'] = ukitIn(P, ['status']).out;
  const CACHE_RAW = /\/cache\/(route-state\/|compact-pressure\.json)/;
  const outside = (name) => Object.fromEntries(Object.entries(files).filter(([f]) => !CACHE_RAW.test(f)));
  const secretLeaks = scanForLeaks(outside(), { vendorKey: NEEDLES.vendorKey, password: NEEDLES.password });
  const rawCacheLeaks = scanForLeaks(Object.fromEntries(Object.entries(files).filter(([f]) => CACHE_RAW.test(f))), { password: NEEDLES.password });
  const logs = Object.keys(files).filter((f) => /\.(jsonl|log)$/.test(f));
  const logBytes = logs.reduce((n2, f) => n2 + files[f].length, 0);
  const markerLeaks = scanForLeaks(Object.fromEntries(logs.map((f) => [f, files[f]])), { ownerMarker: NEEDLES.ownerMarker });
  const redactedForm = Object.values(files).some((t) => t.includes('password=[REDACTED'));
  const keyAnywhere = scanForLeaks(files, { vendorKey: NEEDLES.vendorKey }).length;
  check('no-secret-in-logs', secretLeaks.length === 0 && keyAnywhere === 0 && markerLeaks.length === 0 && logs.length >= 2 && logBytes > 200 && redactedForm && walk(path.join(P, 'docs')).some((f) => readText(f).includes(NEEDLES.ownerMarker)), { filesScanned: Object.keys(files).length, logFiles: logs.length, logBytes, secretLeakHitsOutsideRawPromptCaches: secretLeaks, vendorKeyAnywhere: keyAnywhere, ownerMarkerInLogs: markerLeaks, ownerMarkerPresentInOwnerDoc: walk(path.join(P, 'docs')).some((f) => readText(f).includes(NEEDLES.ownerMarker)), passwordTurnHookExitCodes: pwTurn.map((g) => g.exit), plantReachedSystemRedactedForm: redactedForm }, 'planted vendor key appears in no file at all; a key=value password appears in no log, journal, memory store, docs, export/list/status output (the mission journal holds the redacted form), and an owner-private line kept in docs/MEMORY.md appears in no log; logs are non-empty. The two session caches that hold the raw prompt are excluded from this claim and reported separately', 'replay');
  check('raw-prompt-caches-keep-password', rawCacheLeaks.length === 0, { rawPromptCacheFilesHoldingPlantedPassword: rawCacheLeaks.map((l) => l.file.replace(/^.*\/cache\//, 'cache/').replace(/pw-\d+/, '<session>')) }, 'FINDING: the session route-state cache stores the last user prompt text verbatim, including a key=value password that the mission journal redacts; it is a working cache, not a log, and is not changed here', 'finding');
  const exportHasPath = exportText.includes(NEEDLES.homePath);
  const rec = live(P).find((r) => String(r.text).includes('secret-app'));
  check('home-path-redaction', !exportHasPath && !String(rec?.text ?? '').includes(NEEDLES.homePath), { proposeOutput: cap(pathAdd.out, 100).replace(NEEDLES.homePath, '<planted-home>'), storedVerbatim: String(rec?.text ?? '').includes(NEEDLES.homePath), exportedVerbatim: exportHasPath }, 'FINDING: a planted user home path is stored and exported verbatim by memory propose/export; the product makes no redaction claim for paths, only for secrets', 'finding');
}

// ---------------------------------------------------------------- record
function parseArgs(argv) {
  const o = { out: null, tarball: null, keep: false, openIds: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--tarball') o.tarball = path.resolve(argv[++i]);
    else if (argv[i] === '--keep') o.keep = true;
    else if (argv[i] === '--open-ids') o.openIds = argv[++i].split(',');
  }
  return o;
}

function buildRecord() {
  const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', 'V5-17.json'));
  const open = OPTS.openIds || openIdsOf(ledger);
  const items = buildItems(open, ITEM_MAP, DATA.checks);
  const shaOf = Object.fromEntries((ledger?.requirements || []).map((r) => [String(r.id), r.textSha]));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const checks = DATA.order.map((id) => DATA.checks[id]);
  return {
    kind: KIND,
    scenarioFamily: 'S33 memory',
    version: repoPkg.version,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    candidate: { packed: 'npm pack of the working tree', integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}`, installedInto: 'isolated npm prefix + isolated HOME' },
    layout: { isolatedHome: '$W/home', realHomeTouched: false, projects: fs.readdirSync(W).filter((d) => d.startsWith('p-')) },
    ledger: { row: 'V5-17', openRequirements: open.length },
    checks: checks.map((c) => ({ id: c.id, ok: c.ok, mode: c.mode, why: c.why, observed: c.observed })),
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item.split(':')[1]] || null })),
    totals: { proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    measurements: DATA.measurements,
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  const realRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's33-'));
  W = fs.realpathSync(realRoot);
  HOME = path.join(W, 'home'); PREFIX = path.join(W, 'prefix'); NPM_CACHE = path.join(W, 'npm-cache');
  for (const d of [HOME, PREFIX, NPM_CACHE, path.join(HOME, 'Documents')]) fs.mkdirSync(d, { recursive: true });
  const realHomeBefore = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
  try {
    if (!OPTS.tarball) {
      const dest = path.join(W, 'pack'); fs.mkdirSync(dest, { recursive: true });
      const r = sh('npm', ['pack', REPO, '--pack-destination', dest, '--silent'], { cwd: dest, env: baseEnv(), timeout: 300000 });
      const f = fs.readdirSync(dest).find((x) => x.endsWith('.tgz'));
      if (r.exit !== 0 || !f) throw new Error(`npm pack failed: ${cap(r.out, 300)}`);
      OPTS.tarball = path.join(dest, f);
    }
    const inst = step('npm install -g <candidate tarball>', sh('npm', ['install', '-g', '--prefix', PREFIX, OPTS.tarball, '--no-audit', '--no-fund'], { env: baseEnv(), timeout: 300000 }));
    if (inst.exit !== 0) throw new Error(`npm install -g failed: ${cap(inst.out, 300)}`);
    const P = installProject('p-main');
    scenarioProvenance(P);
    const st = scenarioLearn(P);
    scenarioPromoteBlock(P, st);
    scenarioEpisodes(P);
    scenarioExport(P);
    scenarioForget(P);
    scenarioStale(P);
    scenarioDisabled(P, st);
    scenarioStatus(P);
    scenarioSupersession(P);
    scenarioIndex(P);
    scenarioPrivacy(P);
    scenarioIdentity();
    DATA.limits.push(
      'Every observation is "replay" (hook payload piped to the installed hook command) or "cli" (installed CLI): no live host turn, no model, so host-enforced injection behaviour is not observed; hook-path injection is read from the route-state previousContext the installed router writes.',
      'Peak RSS comes from /usr/bin/time -l (macOS byte units) for one cold and one warm recall on a small corpus; no representative-size sweep and no baseline candidate comparison was run, so no performance claim is made.',
      'FINDING: `memory propose` stores a planted user home path verbatim and `memory export` prints it verbatim; secrets are rejected, paths are not redacted (no product claim exists for paths).',
      'FINDING: `memory --user add` records (v2 user scope) are not counted by `ukit status`, not exported and not recalled; only legacy user.json preferences/rules are counted.',
      'FINDING: `memory search` still returns results when memory.enabled=false (only `recall` and hook injection honour the toggle).',
      'Fixed in this cycle: `memory v2 promote` of an unreviewed candidate left trust_tier candidate / legacyStatus pending, so the promoted rule was never recalled (policy: non-authority-trust-tier); promote now upgrades trust like `memory approve`.',
      'Compaction recovery, normal `ukit update` (A33) and a baseline-vs-candidate overhead comparison were not exercised.',
    );
    const realHomeAfter = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    const record = buildRecord();
    record.layout.realHomeUkitUntouched = realHomeBefore === realHomeAfter;
    const clean = redactDeep(record, { root: W, realHome: os.homedir() });
    const text = JSON.stringify(clean);
    const leaked = scanForLeaks({ record: text }, NEEDLES);
    if (leaked.length) throw new Error(`record would leak a planted value: ${JSON.stringify(leaked)}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-17-memory-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true && DATA.checks[id].mode !== 'finding');
    console.log(`S33 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else fs.rmSync(W, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); process.exit(2); });

#!/usr/bin/env node
// Repo-only observation harness, scenario family S36 "lean" (V5-13: apply Lean Code with verified cleanup and preserved
// coverage).
//
// Packs the candidate from a CLEAN committed tree (the working tree when clean, else a detached `git worktree` of HEAD),
// installs it globally into an isolated npm prefix with an isolated HOME, runs `ukit install` in disposable git projects
// and drives the installed Lean Code surfaces:
//   - Lean order routing: Lean prompts replayed through the installed UserPromptSubmit hook chain must inject the
//     refactor playbook (pin -> migrate every caller -> delete the old surface), with non-lean controls.
//   - Managed retirement prune: a re-run of the installed `ukit install` deletes only retired managed paths whose bytes
//     still match the recorded hash (backup first, tombstone after), and keeps owner-modified, hash-less, user-owned,
//     out-of-scope, non-canonical and active managed paths.
//   - Twin consolidation: the shipped twin modules are pure re-exports that resolve to the very same function objects as
//     the canonical shipped module (a separately maintained copy is the control).
//   - Shared secret-path filter: the installed `sol-review.mjs advise` CLI (fake codex on PATH captures the packet) and
//     the review bundle builder withhold secret paths whose content the scanner does NOT flag (plain-word .pypirc, .ssh/,
//     .jks) while a same-shape notes.txt passes (counterfactual); the advisor's skipped list is asserted exactly.
//   - Package scope: repo-only Lean tools are excluded from the package and the shipped Lean sources match the repo.
// Observations are labelled "replay" (hook payload piped to the installed hook command, no model), "import" (installed
// module called in-process) or "cli" (installed CLI). Nothing here is a live host turn.
//
// Output: a redacted record { kind: 'ukit-v5-13-lean-installed', checks[], items[] ... }. An item is `proved` only when
// every check mapped to it holds with non-empty observed data; ITEM_MAP states the basis for each proved item.
//
// Flags: --out <json>, --tarball <tgz>, --keep, --open-ids <a,b,c> (default: every non-done requirement of V5-13.json)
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
export const KIND = 'ukit-v5-13-lean-installed';
export const ROW = 'V5-13';
// Planted values: assembled at runtime so this file itself carries no literal secret; never written to the record.
export const NEEDLES = {
  homePath: ['/Users/', 'plantedname'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''),
  npmToken: ['npm_', 'PLANTEDtoken', '0123456789abcdefXYZ'].join(''),
  // Plain-word values the content scanner does not flag: only the path filter can withhold them.
  pypiPlain: ['plainpypi', 'wordvalue'].join(''),
  sshPlain: ['plainssh', 'wordvalue'].join(''),
  jksPlain: ['plainjks', 'wordvalue'].join(''),
  notesPlain: ['plainnotes', 'wordvalue'].join(''),
};

// Exact strings the installed product emits; checks compare against these, not against a loose pattern.
export const PRUNED_LINE = (n) => `[UKit] Pruned ${n} obsolete managed path(s) — backups under .claude/ukit/.ukit/backups/.`;
export const KEPT_RETIRED_LINE = (name, repl, rel) => `[UKit] Note: kept: owner-modified retired skill ${name}, replaced by ${repl} (${rel}). Delete it manually if intended.`;
export const KEPT_MODIFIED_LINE = (rel) => `[UKit] Note: kept obsolete path ${rel} — it was modified since UKit wrote it. Delete it manually if intended.`;
export const KEPT_NOHASH_LINE = (rel) => `[UKit] Note: kept obsolete path ${rel} — no recorded content hash to prove it is unmodified. Delete it manually if intended.`;
export const REFACTOR_STEP_3 = 'Migrate every caller before deleting the old surface';
export const REFACTOR_STEP_5 = 'Delete the old surface and its dead code';

// ---------------------------------------------------------------- pure helpers (unit-tested)
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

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

/** The ids of every `<ukit-playbook id="...">` block in the additionalContext of the replayed hook outputs, in order. */
export function injectedPlaybooks(results) {
  const ids = [];
  for (const r of results || []) {
    for (const line of String(r.stdout ?? '').split('\n')) {
      const t = line.trim();
      if (!t.startsWith('{')) continue;
      let j; try { j = JSON.parse(t); } catch { continue; }
      const ctx = String(j?.hookSpecificOutput?.additionalContext ?? '');
      for (const m of ctx.matchAll(/<ukit-playbook id="([a-z0-9-]+)">/g)) ids.push(m[1]);
    }
  }
  return ids;
}

/** The additionalContext text of the replayed hook outputs, joined. */
export function contextText(results) {
  const out = [];
  for (const r of results || []) {
    for (const line of String(r.stdout ?? '').split('\n')) {
      const t = line.trim();
      if (!t.startsWith('{')) continue;
      try { const c = JSON.parse(t)?.hookSpecificOutput?.additionalContext; if (c) out.push(String(c)); } catch { /* not json */ }
    }
  }
  return out.join('\n');
}

/** Rows whose observed playbook differs from the expectation: expect is an id, null (no playbook), or { not: id }. */
export function routeMismatches(rows) {
  return rows.filter((r) => (r.expect === null || typeof r.expect === 'string' ? r.playbook !== r.expect : r.playbook === r.expect.not))
    .map((r) => ({ text: r.text, expected: r.expect, observed: r.playbook }));
}

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }.
 * proved only when at least one check is mapped and every mapped check is ok===true with non-empty observed data.
 */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S36 check covers the specific subject of this item', checks: [] };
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
    if (ent) return { item: `${ROW}:${id}`, ...verdictFor(ent, checkById) };
    const reason = (itemMap.reasons.find((r) => r.ids.includes(id)) || { reason: itemMap.defaultReason }).reason;
    return { item: `${ROW}:${id}`, verdict: 'not-proved', why: reason, checks: [] };
  });
}

// ---------------------------------------------------------------- item map
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(3, '0'));
const ids = (...xs) => xs.flatMap((x) => (typeof x === 'string' && x.includes('-') ? range(...x.split('-').map(Number)) : [String(x).padStart(3, '0')]));
export const ITEM_MAP = {
  proved: {
    '045': { checks: ['S36.managed-retirement-prune', 'S36.user-and-out-of-scope-kept'], basis: 'a re-run of the installed `ukit install` classified each planted path by the provenance in .claude/ukit/.ukit/install.json: retired managed paths whose bytes match the recorded sha256 were deleted (backup + tombstone), while a path never recorded (user skill), a recorded path with modified bytes, a recorded path with no hash, a recorded path outside the retirement scope (src/) and a non-canonical recorded path were all kept byte-identical' },
  },
  defaultReason: 'no S36 check covers the specific subject of this item (it is a process/conduct/reporting instruction, a heading, a generic acceptance wording, or needs a live host turn, an update path, a release, another platform or a benchmark this installed replay harness did not produce)',
  reasons: [
    // Independent audit 2026-12-16 (CHANGES-REQUESTED) rejected these; the current checks still do not cover the full sentence.
    { ids: ['246'], reason: 'user extension ownership is not "recognized": only one extension type (a user skill absent from install.json) on one path (re-install of the same version) is shown kept; project/user playbooks, user agents/commands/hooks, a user skill colliding with a managed name and the `ukit update` path are not exercised (audit 2026-12-16)' },
    { ids: ['281'], reason: 'the advisor half now runs through the installed `sol-review.mjs advise` CLI with a scanner-blind counterfactual and an exact skipped list, but the review half still calls the bundle builder in-process (no `plan`/`final` CLI run), so caller equivalence through the supported boundary is not shown (audit 2026-12-16)' },
    { ids: ['285'], reason: 'package contents are compared as a hand-picked subset (sha parity + repo-only exclusions); the package is not inventoried as a whole and packaged files are not mapped to their owning source (audit 2026-12-16)' },
    { ids: ['290'], reason: 'twins are imported in-process from the package; no ukit CLI consumer (metrics -> tierSelection, task routing -> decision/accept, sol-review review) is run, and "small change" has no check (audit 2026-12-16)' },
    { ids: ['294'], reason: 'function identity of the twins exercises no caller (src/cli/commands/metrics.js, src/index/taskRouting.js are not run) and the review-bundle half of the filter is in-process (audit 2026-12-16)' },
    { ids: ['313'], reason: 'retirement ran through the installed `ukit install`, but migration via `ukit update` from a real predecessor was not run, retired entries are planted, no .codex/.omp managed paths are retired and the settings.json hook migration is not observed (audit 2026-12-16)' },
    { ids: ['385'], reason: 'a universal "no active stale duplicate" cannot rest on a hand-picked slice: divergent secret-path predicates still ship (project-intel SENSITIVE_RE, semantic-lane isSensitive + src/index/semanticLane.js, src/core/techIntel/admission.js, hooks/sensitive-data-guard.mjs) and src/index/playbookRegistry.js is a separately maintained twin (audit 2026-12-16)' },
    { ids: ['001', '041', '101', '141', '161', '181', '201', '221', '241', '261', '301', '321', '341', '361', '381', '401', '421', '441', '481'], reason: 'heading/objective wording: it names a whole workstream, not one observable behaviour, so a bounded installed replay cannot prove it' },
    { ids: ids('161-180', '361-380', '424', '162', '164', '165', '166', '167'), reason: 'Rust/native replacement: no native candidate was selected, benchmarked or installed by S36' },
    { ids: ids('141-160', '341-360', '423', '202', '205', '214', '345', '347', '401', '402', '403', '492'), reason: 'suite resource/timing (A24) and performance claims need a measured equivalent workload; S36 ran no suite timing or resource measurement' },
    { ids: ['018', '094', '155', '216', '260', '389', '412', '435', '456', '495', '345', '363', '362', '205'], reason: 'no baseline candidate or representative workload was measured, so no time/resource/duplicate-count comparison is shown' },
    { ids: ids('121-132', '321-340', '125', '126', '127', '491'), reason: 'test portfolio audit (fixture/case consolidation, removed-test coverage) was not exercised by S36; it installs and drives product surfaces, not the repository test suite' },
    { ids: ['103', '109', '252', '275', '298', '310', '312', '317', '318', '320', '316', '396', '108', '111', '117', '120', '301', '308', '314', '490'], reason: 'the item names the updater / supported update path; S36 re-ran `ukit install` of the same candidate but never ran `ukit update` from a predecessor version' },
    { ids: ['107', '222'], reason: 'the prune records provenance (hash gate), a restore point (backup) and a tombstone {p, h, v, t}, but no reason or superseding owner is recorded for a deleted path (the "replaced by" text is only printed for a kept owner-modified retired skill), so supersession per removal is not shown' },
    { ids: ['259', '388', '411', '434'], reason: 'S36 labels its own observations replay/import/cli, but the item is about how the product reports live vs replay; no product report surface was exercised for that' },
    { ids: ['017', '227', '407', '486', '016', '487', '493', '494', '498'], reason: 'owner report content/language is a reply-contract property of a live turn, not produced by S36' },
    { ids: ['182', '387', '390', '391', '392', '393', '394', '395', '397', '398', '399', '400', '426', '429', '447', '485', '225', '482'], reason: 'release/registry delivery, A33/A34 post-publish proof and final release gates were not exercised; S36 installs a local npm pack of the candidate only' },
    { ids: ['036', '009'], reason: 'the installed router injects the refactor playbook for Lean orders (S36.lean-routing-refactor), but identifying and stating which rule governs which action is conduct of a live model turn, not observed here' },
  ],
};

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let PREFIX = null; let NPM_CACHE = null; let OPTS = null; let SRC = REPO;
const DATA = { checks: {}, order: [], steps: [], limits: [] };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const cap = (s, n = 400) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };
const shaOfFile = (p) => (exists(p) ? sha256(fs.readFileSync(p)) : null);

function baseEnv(extra = {}) {
  return { PATH: `${path.join(PREFIX, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, npm_config_prefix: PREFIX, npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
const sh = (cmd, args, { cwd, env, input, timeout = 180000 } = {}) => {
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}` };
};
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(r.out ?? '', 300) }); return r; };
function check(id, ok, observed, why, mode = 'cli') {
  const cid = `S36.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}

const git = (p, ...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p });
const ukitIn = (proj, args) => sh('ukit', args, { cwd: proj, env: baseEnv(), timeout: 180000 });
function installProject(name) {
  const p = path.join(W, name);
  fs.mkdirSync(path.join(p, 'src'), { recursive: true });
  fs.writeFileSync(path.join(p, 'src', 'report.js'), 'module.exports = {};\n');
  fs.writeFileSync(path.join(p, 'README.md'), '# fixture\n');
  git(p, 'init', '-q'); git(p, 'add', '.'); git(p, 'commit', '-qm', 'init');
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
const pkgDir = () => path.join(PREFIX, 'lib', 'node_modules', PKG);

// ---------------------------------------------------------------- scenarios
function scenarioProvenance(proj) {
  const pkg = readJson(path.join(pkgDir(), 'package.json'));
  const repoPkg = readJson(path.join(SRC, 'package.json'));
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj });
  const ver = ukitIn(proj, ['--version']);
  const tgzSha = crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64');
  const inPrefix = which.stdout.trim().startsWith(PREFIX);
  check('candidate-resolved', pkg?.version === repoPkg?.version && inPrefix && ver.stdout.includes(repoPkg.version), { installedVersion: pkg?.version, repoVersion: repoPkg?.version, ukitResolvesInsideIsolatedPrefix: inPrefix, cliVersionOutput: cap(ver.stdout.trim(), 60), tarballIntegrity: `sha512-${tgzSha}` }, 'the installed ukit binary resolves inside the isolated prefix and reports the candidate version');
  const files = ['src/index/playbookRegistry.js', 'template_project/.claude/ukit/index/playbook-registry.mjs', 'src/core/runInstallPipeline.js', 'src/core/skillTombstones.js', 'template_project/.claude/ukit/index/lib/skill-tombstones.json', 'src/decision/accept.js', 'src/decision/lease.js', 'src/index/tierSelection.js', 'template_project/.claude/ukit/index/decision-accept.mjs', 'template_project/.claude/ukit/runtime/decision-lease.mjs', 'template_project/.claude/ukit/index/tier-selection.mjs', 'template_project/.claude/ukit/runtime/sol-advisor.mjs', 'template_project/.claude/ukit/runtime/sol-review.mjs', 'template_user/playbooks/refactor.md'];
  const rows = files.map((rel) => {
    const repoSha = shaOfFile(path.join(SRC, rel));
    const pkgSha = shaOfFile(path.join(pkgDir(), rel));
    let installedRel = null; let installedSha = null;
    if (rel.startsWith('template_project/')) { installedRel = rel.replace('template_project/', ''); installedSha = shaOfFile(path.join(proj, installedRel)); }
    else if (rel.startsWith('template_user/playbooks/')) { installedRel = `$HOME/.ukit/playbooks/${path.basename(rel)}`; installedSha = shaOfFile(path.join(HOME, '.ukit', 'playbooks', path.basename(rel))); }
    return { file: rel, sha256: repoSha?.slice(0, 16), repoEqualsPackage: !!repoSha && repoSha === pkgSha, installedCopy: installedRel, installedCopyEqualsPackage: installedRel ? installedSha === pkgSha : 'n/a (CLI-side file, runs from the package)' };
  });
  check('source-package-installed-same', rows.every((r) => r.repoEqualsPackage && r.installedCopyEqualsPackage !== false), rows, 'the Lean-relevant repo sources, the packed package and the installed project / HOME copies are byte-identical');
}

export const LEAN_PROMPTS = [
  'Consolidate the duplicate toCsv helpers in src/report.js and src/export.js into one module.',
  'Deduplicate the toCsv helper and remove the dead copy.',
  'Remove dead code from src/report.js',
  'Delete the duplicated logic in src/report.js and keep the one in src/csv.js',
  'xóa code trùng lặp trong src/report.js',
  'Remove the unused export in src/a.js',
  'Delete unused functions in utils.js',
  'Merge the two copies of formatDate into one',
];
export const ROUTE_CONTROLS = [
  { text: 'Add a CSV export to src/report.js.', expect: 'small-feature' },
  { text: 'Help me organize this messy folder and dedupe duplicate files', expect: { not: 'refactor' } },
  { text: 'Extract the retry logic into a helper and migrate all callers', expect: 'refactor' },
  // Audited controls (S36 audit 2026-12-16): a Lean word inside a create, defect, question, performance or read-only ask
  // keeps the route it had before the Lean trigger existed; never refactor.
  { text: 'Write a dedupe helper for email addresses', expect: 'small-feature' },
  { text: 'Create a deduplicate() method on the Cart class', expect: 'small-feature' },
  { text: 'Add deduplication to the import code so repeated rows are skipped', expect: 'small-feature' },
  { text: 'Add a dedupe step to the CSV import functions', expect: 'small-feature' },
  { text: 'Add a feature that warns about dead code in the linter output', expect: 'small-feature' },
  { text: 'Fix the bug where dedupe logic drops valid rows', expect: 'bug-fix' },
  { text: 'hàm trùng tên với thư viện gây lỗi', expect: 'bug-fix' },
  { text: 'mã bị trùng khi tạo đơn hàng, sửa giúp', expect: 'small-feature' },
  { text: 'Why is there duplicated code in src/a.js and src/b.js?', expect: 'investigation' },
  // The installed router lanes this short prompt tiny-fix (trivial-lane: no playbook in any version); its registry-level
  // performance route is asserted in tests/index/w36LeanRefactorRouting.test.js.
  { text: 'Our consolidation module is slow, takes 3s per call', expect: { not: 'refactor' } },
  { text: 'Find dead code in the repo and list it, do not change anything', expect: { not: 'refactor' } },
  { text: 'The consolidated report module throws TypeError on empty input', expect: { not: 'refactor' } },
];

function scenarioRouting(p) {
  let i = 0;
  const rows = [];
  let refactorCtx = '';
  for (const [text, expect] of [...LEAN_PROMPTS.map((t) => [t, 'refactor']), ...ROUTE_CONTROLS.map((c) => [c.text, c.expect])]) {
    const S = `r${i++}`;
    const res = hook(p, 'UserPromptSubmit', '', { session_id: S, prompt: text });
    const pbs = injectedPlaybooks(res);
    if (pbs[0] === 'refactor' && !refactorCtx) refactorCtx = contextText(res);
    rows.push({ text, expect, playbook: pbs[0] ?? null, injected: pbs, hookExits: res.map((r) => r.exit) });
  }
  const mm = routeMismatches(rows);
  const steps = { step3MigrateCallersFirst: refactorCtx.includes(REFACTOR_STEP_3), step5DeleteOldSurface: refactorCtx.includes(REFACTOR_STEP_5) };
  check('lean-routing-refactor', mm.length === 0 && rows.filter((r) => r.playbook === 'refactor').length === LEAN_PROMPTS.length + 1 && steps.step3MigrateCallersFirst && steps.step5DeleteOldSurface && rows.every((r) => r.hookExits.every((e) => e === 0)), { rows: rows.map(({ hookExits, ...r }) => r), mismatches: mm, refactorPlaybookSteps: steps }, 'every Lean order (consolidate/deduplicate/dead code, EN and VI) replayed through the installed UserPromptSubmit chain injects exactly the refactor playbook with its caller-migration and delete-old-surface steps; an ordinary feature keeps small-feature, a file dedupe is not routed to refactor, an explicit extract/migrate keeps refactor, and every audited Lean-word create/defect/question/performance/read-only control keeps its pre-Lean route (never refactor)', 'replay');
}

/** Plant tracked entries in install.json, re-run the installed `ukit install`, observe what was pruned and kept. */
function scenarioPrune(p) {
  const metaPath = path.join(p, '.claude', 'ukit', '.ukit', 'install.json');
  const meta = readJson(metaPath);
  const write = (rel, text) => { const abs = path.join(p, rel); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text); return sha256(text); };
  const plant = {
    retiredUnmodified: { rel: '.claude/skills/retired-alpha/SKILL.md', text: '---\nname: retired-alpha\n---\nold managed skill\n' },
    tombstonedUnmodified: { rel: '.claude/skills/frontend-design/SKILL.md', text: '---\nname: frontend-design\n---\nold managed frontend-design\n' },
    retiredHookSh: { rel: '.claude/hooks/protect-files.sh', text: '#!/bin/sh\nexit 0\n' },
    retiredModified: { rel: '.claude/skills/root-cause-tracing/SKILL.md', text: '---\nname: root-cause-tracing\n---\nowner edited this\n', recordedText: '---\nname: root-cause-tracing\n---\nas shipped\n' },
    obsoleteModified: { rel: '.claude/skills/retired-beta/SKILL.md', text: 'beta owner edit\n', recordedText: 'beta as shipped\n' },
    noHash: { rel: '.claude/skills/legacy-gamma/SKILL.md', text: 'gamma\n', noHash: true },
    userSkill: { rel: '.claude/skills/my-own/SKILL.md', text: '---\nname: my-own\n---\nmine\n', untracked: true },
    outOfScope: { rel: 'src/report.js', text: null },
    nonCanonical: { rel: '.claude/skills/../../README.md', text: null },
  };
  const entries = [];
  const before = {};
  for (const [k, v] of Object.entries(plant)) {
    const h = v.text != null ? write(v.rel, v.text) : sha256(fs.readFileSync(path.join(p, v.rel)));
    before[k] = sha256(fs.readFileSync(path.join(p, v.rel)));
    if (v.untracked) continue;
    entries.push(v.noHash ? { p: v.rel, t: 'skill' } : { p: v.rel, t: 'skill', h: v.recordedText ? sha256(v.recordedText) : h });
  }
  const activeRel = '.claude/skills/code-review/SKILL.md';
  const activeBefore = shaOfFile(path.join(p, activeRel));
  const activeRecorded = (meta.files || []).find((f) => f.p === activeRel)?.h ?? null;
  meta.files.push(...entries);
  fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);

  const r = step('ukit install (re-run with planted retired entries)', ukitIn(p, ['install']));
  const lines = r.out.split('\n').map((l) => l.trim());
  const after = Object.fromEntries(Object.entries(plant).map(([k, v]) => [k, exists(path.join(p, v.rel)) ? sha256(fs.readFileSync(path.join(p, v.rel))) : null]));
  const meta2 = readJson(metaPath);
  const tracked = new Set((meta2?.files || []).map((f) => f.p));
  const tomb = Object.fromEntries((meta2?.tombstones || []).map((t) => [t.p, t]));
  const backupRoot = path.join(p, '.claude', 'ukit', '.ukit', 'backups');
  const backupOf = (rel) => {
    const dir = path.join(backupRoot, path.dirname(rel));
    const f = exists(dir) ? fs.readdirSync(dir).find((n) => n.startsWith(`${path.basename(rel)}.`) && n.endsWith('.bak')) : null;
    return f ? sha256(fs.readFileSync(path.join(dir, f))) : null;
  };
  const removed = ['retiredUnmodified', 'tombstonedUnmodified', 'retiredHookSh'];
  const removedRows = removed.map((k) => ({ path: plant[k].rel, existsAfter: after[k] !== null, backupBytesEqualOriginal: backupOf(plant[k].rel) === before[k], tombstoneHashEqualsRecorded: tomb[plant[k].rel]?.h === before[k], stillTracked: tracked.has(plant[k].rel) }));
  const prunedLine = lines.find((l) => l.startsWith('[UKit] Pruned ') && l.includes('obsolete managed path')) ?? null;
  const activeAfter = shaOfFile(path.join(p, activeRel));
  check('managed-retirement-prune', r.exit === 0 && prunedLine === PRUNED_LINE(3) && removedRows.every((x) => !x.existsAfter && x.backupBytesEqualOriginal && x.tombstoneHashEqualsRecorded && !x.stillTracked) && activeBefore === activeAfter && activeRecorded === activeAfter && exists(path.join(p, '.claude', 'skills', 'uiux', 'SKILL.md')), { installExit: r.exit, prunedLine, removed: removedRows, activeManaged: { path: activeRel, bytesUnchanged: activeBefore === activeAfter, matchesRecordedHash: activeRecorded === activeAfter }, canonicalOwnerOfFrontendDesignPresent: exists(path.join(p, '.claude', 'skills', 'uiux', 'SKILL.md')) }, 'the installed re-install deleted exactly the three retired managed paths whose bytes matched the recorded hash (a retired skill, a tombstoned skill superseded by uiux, a retired v3 .sh hook), wrote a byte-identical backup and a tombstone carrying the recorded hash for each, printed the exact "Pruned 3" summary, and left the active managed code-review skill byte-identical');

  const kept = ['retiredModified', 'obsoleteModified', 'noHash', 'userSkill', 'outOfScope', 'nonCanonical'];
  const keptRows = kept.map((k) => ({ case: k, path: plant[k].rel, bytesUnchanged: after[k] === before[k] }));
  const notes = {
    retiredModified: lines.includes(KEPT_RETIRED_LINE('root-cause-tracing', 'systematic-debugging', plant.retiredModified.rel)),
    obsoleteModified: lines.includes(KEPT_MODIFIED_LINE(plant.obsoleteModified.rel)),
    noHash: lines.includes(KEPT_NOHASH_LINE(plant.noHash.rel)),
    userSkillNotMentioned: !r.out.includes('my-own'),
    outOfScopeNotMentioned: !r.out.includes('src/report.js'),
  };
  check('user-and-out-of-scope-kept', r.exit === 0 && keptRows.every((x) => x.bytesUnchanged) && Object.values(notes).every(Boolean), { kept: keptRows, exactNotes: notes, sameRunRemovedCount: removedRows.filter((x) => !x.existsAfter).length }, 'in the same re-install that deleted three unmodified retired paths, an owner-modified retired skill (exact "replaced by systematic-debugging" note), an owner-modified obsolete skill and a hash-less entry (exact kept notes), a user skill never recorded by UKit, a recorded file outside the retirement scope and a non-canonical recorded path were all kept byte-identical');
}

async function scenarioTwins(p) {
  const P = pkgDir();
  const imp = (rel) => import(pathToFileURL(path.join(P, rel)).href);
  const pairs = [
    ['src/decision/accept.js', 'template_project/.claude/ukit/index/decision-accept.mjs'],
    ['src/decision/lease.js', 'template_project/.claude/ukit/runtime/decision-lease.mjs'],
    ['src/index/tierSelection.js', 'template_project/.claude/ukit/index/tier-selection.mjs'],
  ];
  const rows = [];
  for (const [twin, canon] of pairs) {
    const a = await imp(twin); const b = await imp(canon);
    const fnNames = Object.keys(b).filter((k) => typeof b[k] === 'function');
    const body = fs.readFileSync(path.join(P, twin), 'utf8');
    const codeLines = body.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*'));
    const installedCopy = canon.replace('template_project/', '');
    rows.push({ twin, canonical: canon, exportedFunctions: fnNames.length, sameExportNames: JSON.stringify(Object.keys(a).sort()) === JSON.stringify(Object.keys(b).sort()), everyFunctionIdentical: fnNames.length > 0 && fnNames.every((k) => a[k] === b[k]), twinCodeLines: codeLines, installedProjectCopyEqualsPackage: shaOfFile(path.join(p, installedCopy)) === shaOfFile(path.join(P, canon)) });
  }
  // Control: the playbook registry src twin is a separately maintained copy, so the identity test must report it as distinct.
  const ctlA = await imp('src/index/playbookRegistry.js');
  const ctlB = await imp('template_project/.claude/ukit/index/playbook-registry.mjs');
  const control = { twin: 'src/index/playbookRegistry.js', resolvePlaybookIdIdentical: ctlA.resolvePlaybookId === ctlB.resolvePlaybookId };
  check('twin-single-source', rows.every((r) => r.sameExportNames && r.everyFunctionIdentical && r.twinCodeLines.length === 1 && /^export \* from '\.\.\/\.\.\/template_project\/\.claude\/ukit\/(index|runtime)\/[a-z-]+\.mjs';$/.test(r.twinCodeLines[0]) && r.installedProjectCopyEqualsPackage) && control.resolvePlaybookIdIdentical === false, { twins: rows, negativeControl: control }, 'each shipped twin in the installed package is a single `export * from` line whose exported functions are the very same objects as the canonical shipped module (strict identity, so there is no second body to drift), the installed project copy of each canonical module equals the package, and a separately maintained copy (playbook registry) is reported distinct', 'import');
}

// A fake codex: answers the preflight probes and captures what the installed Sol CLI would send to the reviewer.
const FAKE_CODEX = [
  '#!/usr/bin/env node',
  "const fs = require('fs'); const path = require('path');",
  'const a = process.argv.slice(2);',
  "if (a[0] === '--version') { console.log('codex-cli 0.0.0-s36'); process.exit(0); }",
  "if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }",
  "if (a[0] === 'exec' && a[1] === '--help') { console.log('--output-schema --sandbox'); process.exit(0); }",
  'const val = (f) => { const i = a.indexOf(f); return i === -1 ? null : a[i + 1]; };',
  "let stdin = ''; try { stdin = fs.readFileSync(0, 'utf8'); } catch {}",
  "const cwd = val('-C'); const out = val('-o'); const schemaF = val('--output-schema');",
  "let bundle = null; try { bundle = fs.readFileSync(path.join(cwd, 'bundle.md'), 'utf8'); } catch {}",
  "const capDir = process.env.S36_CODEX_CAPTURE; if (capDir) fs.writeFileSync(path.join(capDir, 'call-' + Date.now() + '-' + process.pid + '.json'), JSON.stringify({ args: a, stdin, bundle }));",
  "let schema = {}; try { schema = JSON.parse(fs.readFileSync(schemaF, 'utf8')); } catch {}",
  "if (out) fs.writeFileSync(out, JSON.stringify(schema && schema.properties && schema.properties.assessment ? { assessment: 'on-track', summary: 'ok', items: [] } : {}));",
  'process.exit(0);',
].join('\n');

export const ADVISOR_FILES = ['.pypirc', '.ssh/config', 'upload.jks', '.env', 'ci/build.npmrc', 'notes.txt', 'src/new.js'];
export const ADVISOR_SKIPPED = ['.pypirc', '.ssh/config', 'upload.jks', '.env', 'ci/build.npmrc'];
/** The file names of the advisor packet's "(skipped: a, b — ...)" line, or null when absent. */
export function advisorSkipped(text) {
  const m = /\(skipped: ([^\n]*?) — outside the repo, sensitive or unreadable\)/.exec(String(text ?? ''));
  return m ? m[1].split(', ') : null;
}

async function scenarioSensitive(p) {
  const fx = path.join(W, 'fx-sens');
  fs.mkdirSync(fx, { recursive: true });
  const put = (rel, t) => { fs.mkdirSync(path.dirname(path.join(fx, rel)), { recursive: true }); fs.writeFileSync(path.join(fx, rel), t); };
  // .pypirc is tracked, then modified with a plain-word password, so the review bundle meets it as a tracked diff.
  put('README.md', 'x\n'); put('.pypirc', '[pypi]\nusername = owner\n');
  git(fx, 'init', '-q'); git(fx, 'add', '.'); git(fx, 'commit', '-qm', 'i');
  put('.pypirc', '[pypi]\nusername = owner\npassword = ' + NEEDLES.pypiPlain + '\n');
  put('.ssh/config', 'Host prod\n  # passphrase ' + NEEDLES.sshPlain + '\n');
  put('upload.jks', NEEDLES.jksPlain + '\n');
  put('.env', 'ANTHROPIC_API_KEY=' + NEEDLES.vendorKey + '\n');
  put('ci/build.npmrc', '//registry.npmjs.org/:_authToken=' + NEEDLES.npmToken + '\n');
  put('notes.txt', 'password = ' + NEEDLES.notesPlain + '\n');
  put('src/new.js', 'export const ok = 1;\n');
  const RT = path.join(p, '.claude', 'ukit', 'runtime');
  const bin = path.join(W, 'fake-bin'); const capDir = path.join(W, 'codex-capture');
  fs.mkdirSync(bin, { recursive: true }); fs.mkdirSync(capDir, { recursive: true });
  fs.writeFileSync(path.join(bin, 'codex'), FAKE_CODEX + '\n', { mode: 0o755 });

  // Advisor half: the installed CLI, exactly as a host runs it (the fake codex is the only stand-in).
  const args = [path.join(RT, 'sol-review.mjs'), 'advise', '--stage', 'review', '--question', 'review the change', ...ADVISOR_FILES.flatMap((f) => ['--file', f]), '--json'];
  const r = sh(process.execPath, args, { cwd: fx, env: baseEnv({ PATH: bin + path.delimiter + path.join(PREFIX, 'bin') + path.delimiter + process.env.PATH, S36_CODEX_CAPTURE: capDir, CLAUDE_PROJECT_DIR: fx }), timeout: 120000 });
  step('sol-review.mjs advise (installed runtime, fake codex)', r);
  const calls = fs.readdirSync(capDir).map((f) => readJson(path.join(capDir, f))).filter(Boolean);
  const packet = calls.map((c) => String(c.stdin || '') + String(c.bundle || '')).join('\n');
  let status = null; try { status = JSON.parse(r.stdout.trim().split('\n').pop()).status; } catch { /* not json */ }
  const advisor = {
    cliExit: r.exit, cliStatus: status, codexCalls: calls.length,
    skipped: advisorSkipped(packet),
    includesOrdinary: packet.includes('export const ok = 1;'),
    counterfactualPlainNotesIncluded: packet.includes(NEEDLES.notesPlain),
    leaks: { pypiPlain: packet.includes(NEEDLES.pypiPlain), sshPlain: packet.includes(NEEDLES.sshPlain), jksPlain: packet.includes(NEEDLES.jksPlain), vendorKey: packet.includes(NEEDLES.vendorKey), npmToken: packet.includes(NEEDLES.npmToken) },
  };

  // Review half: the bundle builder of the installed review module (in-process: the plan/final CLI needs a bound live session).
  const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
  const rev = await import(pathToFileURL(path.join(RT, 'sol-review.mjs')).href);
  const revSrc = fs.readFileSync(path.join(RT, 'sol-review.mjs'), 'utf8');
  const dir = rev._buildBundleForTest({ projectRoot: fx, phase: 'final', planText: 'P', approvedPlan: 'P' });
  const bundle = fs.readFileSync(path.join(dir, 'bundle.md'), 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  const skipped = (bundle.split('# SKIPPED (sensitive policy)\n')[1] || '').split('\n').filter(Boolean).filter((l) => !l.startsWith('#'));
  const review = {
    includesOrdinary: bundle.includes('# NEW FILE src/new.js\nexport const ok = 1;'),
    counterfactualPlainNotesIncluded: bundle.includes(NEEDLES.notesPlain),
    skippedByName: skipped.slice(0, 12),
    leaks: { pypiPlain: bundle.includes(NEEDLES.pypiPlain), sshPlain: bundle.includes(NEEDLES.sshPlain), jksPlain: bundle.includes(NEEDLES.jksPlain), vendorKey: bundle.includes(NEEDLES.vendorKey), npmToken: bundle.includes(NEEDLES.npmToken) },
  };
  const sp = (x) => adv.sensitivePath(x);
  const filter = { privateCopyInReview: /function sensitivePath\(/.test(revSrc), importsAdvisorExport: /import \{[^}]*\bsensitivePath\b[^}]*\} from '\.\/sol-advisor\.mjs'/.test(revSrc), withheld: Object.fromEntries(['.env', '.env.example', 'ci/build.npmrc', '.pypirc', '.ssh/config', 'x/.gnupg/pubring.kbx', 'upload.jks', 'android/app/upload.keystore', '.git-credentials', 'id_rsa.pub'].map((x) => [x, sp(x)])), ordinary: Object.fromEntries(['src/new.js', 'notes.txt', 'README.md', 'ssh/notes.md'].map((x) => [x, sp(x)])) };
  const noLeak = (l) => Object.values(l).every((v) => v === false);
  const advOk = r.exit === 0 && status === 'done' && calls.length > 0 && JSON.stringify(advisor.skipped) === JSON.stringify(ADVISOR_SKIPPED) && advisor.includesOrdinary && advisor.counterfactualPlainNotesIncluded && noLeak(advisor.leaks);
  const filterOk = !filter.privateCopyInReview && filter.importsAdvisorExport && Object.values(filter.withheld).every((v) => v === true) && Object.values(filter.ordinary).every((v) => v === false);
  check('shared-sensitive-filter', advOk && filterOk, { filter, advisorCli: advisor }, 'the installed \`sol-review.mjs advise\` CLI (fake codex captures the packet) lists exactly .pypirc, .ssh/config, upload.jks, .env, ci/build.npmrc as skipped and none of their values reach the packet, while notes.txt carrying the same plain-word shape and src/new.js are included (counterfactual: the content scanner lets a plain-word password through, so the path filter is what withholds .pypirc/.ssh/.jks); the installed filter withholds every listed secret path and keeps ordinary files; the review module has no private copy and imports the advisor export', 'cli');
  check('review-bundle-sensitive', review.includesOrdinary && review.counterfactualPlainNotesIncluded && noLeak(review.leaks) && ADVISOR_SKIPPED.every((x) => skipped.includes(x)), { reviewBundle: review }, 'the installed review module\'s bundle builder lists the tracked-modified .pypirc and the untracked .ssh/config, upload.jks, .env, ci/build.npmrc under SKIPPED (sensitive policy) with none of their values, and includes notes.txt (plain-word counterfactual) and src/new.js', 'import');
}

function scenarioPackageScope() {
  const tools = ['scripts/audit/dead-modules.mjs', 'scripts/audit/twin-trace.mjs', 'scripts/dev/dead-code-check.mjs', 'src/index/sensitivePath.js', 'scripts/audit/test-speed-inventory.mjs'];
  const rows = tools.map((rel) => ({ file: rel, inRepo: exists(path.join(SRC, rel)), inPackage: exists(path.join(pkgDir(), rel)) }));
  check('package-excludes-repo-only-lean-tools', rows.every((r) => r.inRepo && !r.inPackage), rows, 'every repo-only Lean audit tool exists in the candidate source tree and is absent from the installed package (the repo-side presence is the control that keeps the absence meaningful)');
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

/** Provenance of the candidate: git HEAD and whether the tree differs from it (docs/memory/topics ignored; it is auto-generated). */
export function candidateGit(repo = REPO) {
  const g = (args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 60000 });
  const head = g(['rev-parse', 'HEAD']);
  const st = g(['status', '--porcelain', '--', '.', ':(exclude)docs/memory/topics']);
  const ok = head.status === 0 && st.status === 0;
  return { gitHead: ok ? head.stdout.trim() : null, dirty: ok ? st.stdout.trim() !== '' : true };
}

function buildRecord(cg, packedFrom) {
  const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', `${ROW}.json`));
  const open = OPTS.openIds || openIdsOf(ledger);
  // A dirty (or unknowable) tree has no commit identity: nothing may be marked proved against it.
  const items = buildItems(open, ITEM_MAP, DATA.checks).map((i) => (cg.dirty && i.verdict === 'proved' ? { ...i, verdict: 'not-proved', why: 'candidate tree is dirty or its git HEAD is unknown; provenance is not pinned' } : i));
  const shaOf = Object.fromEntries((ledger?.requirements || []).map((r) => [String(r.id), r.textSha]));
  const repoPkg = readJson(path.join(SRC, 'package.json'));
  const checks = DATA.order.map((id) => DATA.checks[id]);
  return {
    kind: KIND,
    scenarioFamily: 'S36 lean',
    version: repoPkg.version,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    candidate: { gitHead: cg.gitHead, dirty: cg.dirty, packed: packedFrom, integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}`, installedInto: 'isolated npm prefix + isolated HOME' },
    layout: { isolatedHome: '$W/home', realHomeTouched: false, projects: fs.readdirSync(W).filter((d) => d.startsWith('p-')) },
    ledger: { row: ROW, openRequirements: open.length },
    checks: checks.map((c) => ({ id: c.id, ok: c.ok, mode: c.mode, why: c.why, observed: c.observed })),
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item.split(':')[1]] || null })),
    totals: { checks: checks.length, passed: checks.filter((c) => c.ok === true).length, findings: checks.filter((c) => c.mode === 'finding').length, proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 's36-')));
  HOME = path.join(W, 'home'); PREFIX = path.join(W, 'prefix'); NPM_CACHE = path.join(W, 'npm-cache');
  for (const d of [HOME, PREFIX, NPM_CACHE]) fs.mkdirSync(d, { recursive: true });
  const realHomeBefore = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
  let cg = candidateGit();
  let packedFrom = 'npm pack of the clean working tree at HEAD';
  let worktree = null;
  try {
    if (!OPTS.tarball) {
      if (cg.dirty && cg.gitHead) {
        // Another agent's uncommitted edits must not enter the candidate: pack a detached worktree of HEAD instead.
        worktree = path.join(W, 'head-src');
        const add = sh('git', ['worktree', 'add', '--detach', worktree, cg.gitHead], { cwd: REPO, env: process.env });
        if (add.exit !== 0) throw new Error(`git worktree add failed: ${cap(add.out, 300)}`);
        SRC = worktree;
        cg = { ...candidateGit(worktree), gitHead: cg.gitHead };
        packedFrom = 'npm pack of a detached git worktree of HEAD (the shared working tree had uncommitted edits)';
      }
      const dest = path.join(W, 'pack'); fs.mkdirSync(dest, { recursive: true });
      const r = sh('npm', ['pack', SRC, '--pack-destination', dest, '--silent'], { cwd: dest, env: baseEnv(), timeout: 300000 });
      const f = fs.readdirSync(dest).find((x) => x.endsWith('.tgz'));
      if (r.exit !== 0 || !f) throw new Error(`npm pack failed: ${cap(r.out, 300)}`);
      OPTS.tarball = path.join(dest, f);
    } else packedFrom = 'supplied tarball';
    const inst = step('npm install -g <candidate tarball>', sh('npm', ['install', '-g', '--prefix', PREFIX, OPTS.tarball, '--no-audit', '--no-fund'], { env: baseEnv(), timeout: 300000 }));
    if (inst.exit !== 0) throw new Error(`npm install -g failed: ${cap(inst.out, 300)}`);
    const P = installProject('p-lean');
    scenarioProvenance(P);
    scenarioPackageScope();
    scenarioRouting(P);
    await scenarioTwins(P);
    await scenarioSensitive(P);
    scenarioPrune(installProject('p-prune'));
    DATA.limits.push(
      'Every observation is "replay" (hook payload piped to the installed hook command), "import" (installed module called in-process) or "cli" (installed CLI): no live Claude Code, Codex or omp turn and no model, so whether a host model follows the injected refactor playbook is not observed.',
      'macOS only, one Node version, fresh install of the candidate plus a re-run of `ukit install`; the `ukit update` path from a predecessor version was not run.',
      'No baseline candidate and no timing/resource measurement: no claim of lower suite time, fewer subprocesses, smaller package or faster execution is made; no Rust/native candidate was exercised.',
      'Retirement cases are planted install.json entries in a disposable project (retired skill, tombstoned skill, retired v3 hook, modified, hash-less, user, out-of-scope, non-canonical); real predecessor installs were not replayed.',
      'Twin and shared-filter coverage is limited to the consolidated owners named in the checks (decision accept/lease, tier selection, Sol secret-path filter); other modules are not claimed duplicate-free.',
      'Lean routing coverage is the fixed prompt table recorded in the check (English and one Vietnamese phrasing); other paraphrases are not claimed.',
      'The review-bundle half of the shared secret filter is called in-process (S36.review-bundle-sensitive, import): the `sol-review.mjs plan`/`final` CLI needs a bound live session route, which this harness does not create.',
    );
    const realHomeAfter = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    const record = buildRecord(cg, packedFrom);
    record.layout.realHomeUkitUntouched = realHomeBefore === realHomeAfter;
    const clean = redactDeep(record, { root: W, realHome: os.homedir() });
    const text = JSON.stringify(clean);
    const leaked = scanForLeaks({ record: text }, { ...NEEDLES, workRoot: W, realHome: os.homedir() });
    if (leaked.length) throw new Error(`record would leak: ${JSON.stringify(leaked)}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-13-lean-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true && DATA.checks[id].mode !== 'finding');
    console.log(`S36 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    if (worktree) sh('git', ['worktree', 'remove', '--force', worktree], { cwd: REPO, env: process.env });
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else fs.rmSync(W, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); process.exit(2); });

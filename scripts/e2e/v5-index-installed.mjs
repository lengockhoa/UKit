#!/usr/bin/env node
// Repo-only observation harness, scenario family S28 "index / file intelligence / safe patch" (V5-18: snapshot-correct
// source discovery, scoped deterministic edits, measured incremental indexing).
//
// Packs the CURRENT candidate (npm pack into a temp dir; or --tarball), installs it globally into an isolated npm prefix
// with an isolated HOME, runs `ukit install` in a disposable git project (JS + a Rust crate + a CRLF file + a UTF-8 BOM
// file) and drives the INSTALLED helpers under .claude/ukit/index (refresh-index, query-index, triage, resolve-context,
// safe-patch, anchor-search) as separate processes. A second, larger "realistic" corpus (the installed package's own
// source, ~450 JS files) is indexed for labeled precision and for timings. Nothing here is a live host turn.
//
// Modes: "cli" (installed helper as a process), "module" (installed module imported, used where the CLI has no seam),
// "compare" (installed vs repo source), "measure" (timing/RSS), "finding" (observation that is not an item proof).
// An item is `proved` only when every check mapped to it holds with non-empty observed data; ITEM_MAP states the basis.
//
// Flags: --out <json>, --tarball <tgz>, --keep, --open-ids <a,b,c> (default: every non-done requirement of V5-18.json)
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
export const KIND = 'ukit-v5-18-index-installed';
export const NEEDLES = {
  homePath: ['/Users/', 'plantedname'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''),
};
const HELPERS = ['refresh-index', 'query-index', 'triage', 'resolve-context', 'safe-patch', 'route-task', 'anchor-search'];

// ---------------------------------------------------------------- pure helpers (unit-tested)
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const median = (xs) => { const s = [...xs].sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const scanForLeaks = (files, needles) => Object.entries(files).flatMap(([file, text]) => Object.entries(needles).filter(([, n]) => n && String(text).includes(n)).map(([needle]) => ({ file, needle })));
export const openIdsOf = (ledger) => (ledger?.requirements || []).filter((r) => r.status !== 'done').map((r) => String(r.id));

/** Parse peak RSS in bytes from `/usr/bin/time -l` (macOS, bytes) or `-v` (Linux, kbytes) stderr; null when absent. */
export function parseMaxRss(stderr) {
  const mac = /(\d+)\s+maximum resident set size/.exec(stderr || '');
  if (mac) return Number(mac[1]);
  const lin = /Maximum resident set size \(kbytes\):\s*(\d+)/.exec(stderr || '');
  return lin ? Number(lin[1]) * 1024 : null;
}

/** Deterministic sample: every item once, ordered by a hash of its key, first n. */
export const pickSample = (rows, keyFn, n) => [...rows].sort((a, b) => (sha256(keyFn(a)) < sha256(keyFn(b)) ? -1 : 1)).slice(0, n);

/** Unique top-level function definitions of a corpus: [{name,file,line}] where the name is defined exactly once. */
export function uniqueFunctions(files) {
  const defs = new Map(); const all = new Map();
  for (const [file, text] of Object.entries(files)) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      const m = /^export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]{5,})\s*\(/.exec(line);
      if (m) { const a = defs.get(m[1]) || []; a.push({ name: m[1], file, line: i + 1 }); defs.set(m[1], a); }
    });
    for (const m of text.matchAll(/\b(?:function|class|const|let|var)\s*\*?\s*([A-Za-z_$][\w$]{5,})\b/g)) all.set(m[1], (all.get(m[1]) || 0) + 1);
  }
  return [...defs.values()].filter((a) => a.length === 1 && all.get(a[0].name) === 1).map((a) => a[0]);
}

/** Single-line error-message literals that occur exactly once in the corpus: [{literal,file}]. */
export function uniqueLiterals(files) {
  const found = new Map();
  for (const [file, text] of Object.entries(files)) {
    for (const m of text.matchAll(/new Error\(\s*'([A-Za-z][A-Za-z ,.:;()-]{24,90})'\s*[),]/g)) found.set(m[1], [...(found.get(m[1]) || []), file]);
  }
  const out = [];
  for (const [literal, where] of found) {
    if (new Set(where).size !== 1 || where.length !== 1) continue;
    if (literal.trim().split(/\s+/).length < 5) continue;
    const total = Object.values(files).reduce((s, t) => s + t.split(literal).length - 1, 0);
    if (total === 1) out.push({ literal, file: where[0] });
  }
  return out;
}

/** Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }. */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S28 check covers the specific subject of this item', checks: [] };
  const list = ids.map((id) => checkById[id] || { id, ok: null, observed: '' });
  const nonEmpty = (c) => c.observed !== undefined && c.observed !== null && JSON.stringify(c.observed) !== '""' && JSON.stringify(c.observed) !== '{}';
  const bad = list.find((c) => c.ok !== true) || list.find((c) => !nonEmpty(c));
  if (bad) return { verdict: 'not-proved', why: bad.ok === null ? `check ${bad.id} was not run` : bad.ok === false ? `check ${bad.id} failed` : `check ${bad.id} had no observed data`, checks: ids };
  return { verdict: 'proved', why: entry.basis || ids.join(', '), checks: ids };
}

export function buildItems(openIds, itemMap, checkById) {
  return openIds.map((id) => {
    const ent = itemMap.proved[id];
    if (ent) return { item: `V5-18:${id}`, ...verdictFor(ent, checkById) };
    const reason = (itemMap.reasons.find((r) => r.ids.includes(id)) || { reason: itemMap.defaultReason }).reason;
    return { item: `V5-18:${id}`, verdict: 'not-proved', why: reason, checks: [] };
  });
}

// ---------------------------------------------------------------- item map
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(3, '0'));
export const ITEM_MAP = {
  proved: {
    '242': { checks: ['S28.labeled-symbol-precision'], basis: 'the installed query-index --symbol was run as a process on a ~450-file real JS corpus (the installed package source) for 60 labeled symbols' },
    '243': { checks: ['S28.path-and-literal-vs-live'], basis: 'exact-path queries and unique error-message literal queries were compared with the expected file computed independently by scanning the live corpus' },
    '245': { checks: ['S28.source-vs-installed-same'], basis: 'the repo source helpers and the installed helpers print identical output for symbol, path and context queries on the same fixture' },
    '246': { checks: ['S28.candidate-resolved', 'S28.cold-vs-incremental'], basis: 'the candidate tarball integrity/version and the cold-build timing were recorded in the same run' },
    '103': { checks: ['S28.duplicate-symbols'], basis: 'two same-named functions in different files are both returned with their own file:line and flagged needs-confirmation; same-named methods of two classes in one file are both returned with their owning class' },
    '104': { checks: ['S28.stale-edit-refresh'], basis: 'after an edit the reported symbol line equals the line of that symbol in the live file bytes, and a new symbol appears' },
    '126': { checks: ['S28.safepatch-crlf-bom-exact', 'S28.safepatch-scope-preserved'], basis: 'CRLF/BOM/no-final-newline bytes outside the anchor, file mode, sibling files and another uncommitted user edit are byte-identical after the patch' },
    '222': { checks: ['S28.native-js-parity-and-cost'], basis: 'the same cold-index workload ran with the native backend and the JS reference: artifact parity, median latency and peak RSS are all recorded' },
    '223': { checks: ['S28.time-to-correct-context'], basis: 'wall time from an edit to a correct, verified query answer (edit -> refresh-on-query -> symbol at the right line) was measured, not primitive throughput' },
    '261': { checks: ['S28.worktree-same-symbol', 'S28.stale-edit-refresh', 'S28.same-size-edit-digest'], basis: 'two worktrees with the same symbol name answer with their own path/line; a foreign index is rebuilt; an edit and a same-size edit with restored mtime are both detected by content digest' },
    '281': { checks: ['S28.stale-edit-refresh', 'S28.rename-delete-no-ghost', 'S28.incremental-scope'], basis: 'edit, rename and delete are reflected on the next query with no ghost hit, and a one-file change re-parses exactly one code file while unaffected symbol records stay byte-identical' },
    '287': { checks: ['S28.cold-vs-incremental'], basis: 'cold build (baseline), no-hint incremental and hinted incremental refresh were timed with peak RSS on the same ~450-file corpus, medians of 3' },
    '301': { checks: ['S28.parser-insufficient-fallback'], basis: 'a Lua symbol (no parser) is absent from the index, found by the anchor-search fallback at the exact line, patched exactly; with the index unwritable the query itself falls back to bounded source search' },
    '307': { checks: ['S28.labeled-symbol-precision'], basis: 'precision@1 and the exact error cases of 60 labeled symbol lookups are recorded' },
    '321': { checks: ['S28.safepatch-refusals', 'S28.digest-mismatch', 'S28.safepatch-crlf-bom-exact'], basis: 'the patch succeeds on the exact current target and is refused with no write on ambiguous/missing anchor, repeated old text, out-of-window old text, wrong or stale digest, path escape, symlink escape, non-UTF-8 and missing file' },
    '336': { checks: ['S28.safepatch-crlf-bom-exact', 'S28.safepatch-refusals'], basis: 'every edit was made through the installed safe-patch CLI, not the source module' },
    '340': { checks: ['S28.safepatch-refusals', 'S28.digest-mismatch', 'S28.safepatch-crlf-bom-exact'], basis: 'allowed paths (escape refused), occurrence (ambiguous/repeated refused), content revision (digest) and transformation (CRLF/BOM/literal $) were each exercised on the installed CLI' },
    '341': { checks: ['S28.concurrent-patches-serialized', 'S28.concurrent-writer-refused', 'S28.concurrent-index-builds'], basis: 'parallel patch processes, an intruding writer and parallel index builds each ended consistent: every reported patch is on disk, the intruder is not overwritten, artifacts agree' },
    '345': { checks: ['S28.concurrent-patches-serialized'], basis: 'eight competing writer processes on one file were serialized: all reported patched and all eight edits are present' },
    '364': { checks: ['S28.cold-vs-incremental', 'S28.query-latency'], basis: 'cold indexing, incremental update and warm query latency were measured on the same corpus' },
    '365': { checks: ['S28.native-js-parity-and-cost', 'S28.native-selection-and-ownership'], basis: 'whole installed invocations with the native binary and with UKIT_NATIVE=0 were timed, so native boundary cost is inside the measured difference; native calls were counted' },
    '402': { checks: ['S28.candidate-resolved', 'S28.clean-consumer-install'], basis: 'the packed candidate was installed into an isolated prefix and `ukit install` ran in a fresh git project that had no prior UKit state' },
    '403': { checks: ['S28.index-built-symbols', 'S28.safepatch-crlf-bom-exact'], basis: 'source query (symbol at file:line in JS and Rust) and precise edit were run through the installed entry points' },
    '404': { checks: ['S28.native-selection-and-ownership'], basis: 'a counting wrapper showed the native backend is selected by default and bypassed with UKIT_NATIVE=0; the index is owned by the project under .cache/index and the helper by that project .claude/ukit' },
    '445': { checks: ['S28.helpers-same', 'S28.source-vs-installed-same'], basis: 'repo source, packed package and installed project copies of the index/patch helpers are byte-identical and behave identically' },
  },
  defaultReason: 'no S28 check covers the specific subject of this item (it is a process/conduct instruction, a generic acceptance wording, or needs live host/owner evidence this installed harness cannot produce)',
  reasons: [
    { ids: ['089', '094', '099', '293', '294', '295', '297'], reason: 'the item names dependency invalidation; imports.json stores the unresolved import specifier and no dependent re-index or dependency invalidation was observed, so the sentence is only partly covered' },
    { ids: ['142', '144', '150', '155', '158', '160', '350', '356'], reason: 'writer ownership policy (canonical worktree/assignment ownership) was not exercised; safe-patch serializes by file lock and digest, which is not the ownership mechanism the item names' },
    { ids: ['270', '274', '275'], reason: 'the item names revision (git revision) as part of snapshot identity; only content digest and project root were exercised' },
    { ids: ['267'], reason: 'the item names reuse of a shared index; the identical-content copy was rebuilt conservatively (S28.shared-index-reuse-decision records reused=false), so safe rebuild was observed but safe reuse was not' },
    { ids: ['405', '298', '252'], reason: 'update from a supported predecessor was not exercised (only a fresh install of the candidate)' },
    { ids: ['164'], reason: 'startup, peak RSS and warm index behavior were measured but native transfer size is not exposed by the installed CLI, so "transfer" was not measured' },
    { ids: ['361', '367', '372', '377', '378'], reason: 'whether the native backend is an improvement is a measured observation (see S28.native-js-parity-and-cost: nativeFaster, rssRatio); the heading requires an improved whole-workflow result with bounded memory and is not claimed from this single-machine run' },
    { ids: ['500'], reason: 'a stale result across distinct worktrees with the same symbol name was attempted and NOT reproduced (the installed index detects a foreign index and rebuilds); the instruction to reproduce one is therefore not fulfilled as written' },
    { ids: ['387', '288', '311', '334'], reason: 'permitted recovery after a failed edit was not exercised beyond "refused, file unchanged"' },
  ],
};

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let PREFIX = null; let NPM_CACHE = null; let OPTS = null;
const DATA = { checks: {}, order: [], steps: [], measurements: {}, limits: [], findings: [] };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const cap = (s, n = 500) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };
const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
const sha = (p) => sha256(fs.readFileSync(p));
const walk = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (!['.git', '.cache', 'node_modules'].includes(e.name)) walk(f, out); } else if (e.isFile()) out.push(f); } return out; };

function baseEnv(extra = {}) {
  return { PATH: `${path.join(PREFIX, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, npm_config_prefix: PREFIX, npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
function sh(cmd, args, { cwd, env, input, timeout = 180000 } = {}) {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}`, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
}
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(r.out, 300) }); return r; };
function check(id, ok, observed, why, mode = 'cli') {
  const cid = `S28.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}
const git = (cwd, ...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...a], { cwd });
const helperPath = (proj, name) => path.join(proj, '.claude', 'ukit', 'index', `${name}.mjs`);
/** Run an installed helper as a process. `root` adds --root so one project's helpers can serve another tree. */
function helper(proj, name, args, { root = null, env = {}, timed = false, timeout = 240000 } = {}) {
  const a = [helperPath(proj, name), ...args, ...(root ? ['--root', root] : [])];
  const e = baseEnv({ CLAUDE_PROJECT_DIR: root || proj, ...env });
  if (timed && exists('/usr/bin/time')) {
    const r = sh('/usr/bin/time', [process.platform === 'darwin' ? '-l' : '-v', process.execPath, ...a], { cwd: root || proj, env: e, timeout });
    return { ...r, maxRss: parseMaxRss(r.stderr) };
  }
  return { ...sh(process.execPath, a, { cwd: root || proj, env: e, timeout }), maxRss: null };
}
const symbolRows = (out) => [...out.matchAll(/^\d+\. (\S+) (\S+?):(\d+) kind=(\S+) score=(\d+) reason=(\S+)(?: parent=(\S+))?$/gm)].map((m) => ({ name: m[1], file: m[2], line: Number(m[3]), kind: m[4], reason: m[6], parent: m[7] || null }));
const needsConfirm = (out) => (out.match(/needs-confirmation: true/g) || []).length;
const lineOf = (file, n) => fs.readFileSync(file, 'utf8').split(/\r?\n/)[n - 1] ?? '';
const idxDir = (root) => path.join(root, '.cache', 'index');
const meta = (root) => readJson(path.join(idxDir(root), 'meta.json'));

// ---------------------------------------------------------------- fixture
const FIX = {
  'src/a.js': 'export function alphaWidget(x) {\n  return x + 1;\n}\nexport function dupName() { return "a"; }\n',
  'src/b.js': 'export function dupName() { return "b"; }\n',
  'src/cls.js': 'export class Foo {\n  run() { return 1; }\n}\nexport class Bar {\n  run() { return 2; }\n}\n',
  'src/side.js': 'export const side = 1;\n',
  'src/noeol.js': 'export function noEolFn() { return "x"; }',
  'src/del.js': 'export function deletedSym() { return 1; }\n',
  'src/ren_old.js': 'export function renamedSym() { return 1; }\n',
  'crate/Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\n',
  'crate/src/lib.rs': 'pub struct Gadget { pub n: u32 }\npub fn rust_gadget_make(n: u32) -> Gadget {\n    Gadget { n }\n}\n',
  'tool.sh': '#!/bin/sh\necho old\n',
  'notes.lua': 'local M = {}\nfunction luaFn(x)\n  return x + 1\nend\nreturn M\n',
};
const CRLF = Buffer.from('export function crlfFn() {\r\n  return "old";\r\n}\r\n');
const BOM = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('export function bomFn() {\n  return "old";\n}\n')]);

function mkFixture(name) {
  const p = path.join(W, name);
  for (const [rel, text] of Object.entries(FIX)) { fs.mkdirSync(path.dirname(path.join(p, rel)), { recursive: true }); fs.writeFileSync(path.join(p, rel), text); }
  fs.writeFileSync(path.join(p, 'src/crlf.js'), CRLF);
  fs.writeFileSync(path.join(p, 'src/bom.js'), BOM);
  fs.chmodSync(path.join(p, 'tool.sh'), 0o755);
  git(p, 'init', '-q'); git(p, 'add', '-A'); git(p, 'commit', '-qm', 'init');
  return p;
}

// ---------------------------------------------------------------- scenarios
function scenarioProvenance(proj) {
  const pkgDir = path.join(PREFIX, 'lib', 'node_modules', PKG);
  const pkg = readJson(path.join(pkgDir, 'package.json'));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj });
  const ver = sh('ukit', ['--version'], { cwd: proj });
  const inPrefix = which.stdout.trim().startsWith(PREFIX);
  check('candidate-resolved', pkg?.version === repoPkg?.version && inPrefix && ver.stdout.includes(repoPkg.version), { installedVersion: pkg?.version, repoVersion: repoPkg?.version, ukitResolvesInsideIsolatedPrefix: inPrefix, cliVersionOutput: cap(ver.stdout.trim(), 60), tarballIntegrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}` }, 'the installed ukit binary resolves inside the isolated prefix and reports the candidate version of the packed tarball');
  const rels = [...HELPERS.map((h) => `template_project/.claude/ukit/index/${h}.mjs`), 'template_project/.claude/ukit/index/lib/index-core.mjs', 'template_project/.claude/ukit/runtime/text-profile.mjs', 'template_project/.claude/ukit/runtime/safe-patch-core.mjs', 'template_project/.claude/ukit/runtime/async-lock.mjs'];
  const rows = rels.map((rel) => {
    const projRel = rel.replace('template_project/', '');
    const a = sha(path.join(REPO, rel)); const b = sha(path.join(pkgDir, rel)); const c = exists(path.join(proj, projRel)) ? sha(path.join(proj, projRel)) : null;
    return { file: projRel, repoEqualsPackage: a === b, installedEqualsPackage: c === b };
  });
  check('helpers-same', rows.every((r) => r.repoEqualsPackage && r.installedEqualsPackage), rows, 'repo source, the packed package and the installed project copy of every index/patch helper (and the libraries they import) are byte-identical');
  const settingsOk = exists(path.join(proj, '.claude', 'settings.json'));
  const idx = meta(proj);
  check('clean-consumer-install', settingsOk && exists(path.join(proj, '.claude', 'ukit', 'index', 'safe-patch.mjs')) && idx?.schemaVersion > 0, { hadUkitStateBefore: false, settingsJson: settingsOk, helpersInstalled: HELPERS.filter((h) => exists(helperPath(proj, h))), indexSchemaVersionAfterInstall: idx?.schemaVersion }, 'a fresh git project with no prior UKit state received the installed helpers, settings and a first index through `ukit install`');
}

function scenarioIndex(proj) {
  const r0 = helper(proj, 'refresh-index', ['--force']);
  const sym = (n, root) => { const r = helper(proj, 'query-index', ['--symbol', n], { root }); return { r, rows: symbolRows(r.stdout) }; };
  const expectLine = (rel, re) => fs.readFileSync(path.join(proj, rel), 'utf8').split(/\r?\n/).findIndex((l) => re.test(l)) + 1;
  const cases = [['alphaWidget', 'src/a.js', /alphaWidget/], ['rust_gadget_make', 'crate/src/lib.rs', /rust_gadget_make/], ['crlfFn', 'src/crlf.js', /crlfFn/], ['bomFn', 'src/bom.js', /bomFn/], ['noEolFn', 'src/noeol.js', /noEolFn/]];
  const got = cases.map(([n, f, re]) => { const { rows } = sym(n); return { symbol: n, expected: `${f}:${expectLine(f, re)}`, observed: rows.map((x) => `${x.file}:${x.line}`) }; });
  const none = sym('definitelyNotASymbolQwx');
  const m = meta(proj);
  check('index-built-symbols', r0.exit === 0 && /completed/.test(r0.stdout) && got.every((g) => g.observed.length === 1 && g.observed[0] === g.expected) && none.rows.length === 0 && /no matches/.test(none.r.stdout) && m?.schemaVersion >= 14, { refreshExit: r0.exit, schemaVersion: m?.schemaVersion, artifacts: fs.readdirSync(idxDir(proj)).filter((f) => f.endsWith('.json')).length, cases: got, unknownSymbol: cap(none.r.stdout.trim(), 60) }, 'JS (including a CRLF file, a BOM file and a file with no final newline) and Rust symbols are reported at exactly the file:line found by reading the file; an unknown symbol reports no matches');

  // duplicates across files and across classes in one file
  const dup = sym('dupName');
  const run = sym('run');
  const dupOwners = dup.rows.map((x) => `${x.file}:${x.line}`).sort();
  const runParents = run.rows.map((x) => `${x.parent}@${x.file}:${x.line}`).sort();
  const q = sym('Foo.run');
  DATA.measurements.qualifiedLookup = { query: 'Foo.run', rows: q.rows.map((x) => `${x.parent}@${x.file}:${x.line}`), note: 'observation only: qualified Class.method lookup' };
  check('duplicate-symbols', JSON.stringify(dupOwners) === JSON.stringify(['src/a.js:4', 'src/b.js:1']) && needsConfirm(dup.r.stdout) === 2 && JSON.stringify(runParents) === JSON.stringify(['Bar@src/cls.js:5', 'Foo@src/cls.js:2']), { dupName: { owners: dupOwners, needsConfirmationMarks: needsConfirm(dup.r.stdout) }, methodRun: runParents, qualifiedFooRun: DATA.measurements.qualifiedLookup.rows }, 'dupName (two files) returns both owners with file:line and two needs-confirmation marks; run() of Foo and Bar in one file returns both rows with their parent class (before the S28 fix the second class method was dropped)');
  DATA.limits.push(`Qualified lookup "Foo.run" returned ${q.rows.length} rows (see measurements.qualifiedLookup): the symbol query matches names, not Class.method qualifiers.`);
}

function scenarioWorktrees(proj) {
  const mkWt = (n) => { const p = path.join(W, n); const r = git(proj, 'worktree', 'add', '-q', p, '-b', n); if (r.exit !== 0) throw new Error(`worktree add failed: ${cap(r.out, 200)}`); return p; };
  const wtB = mkWt('wt-b'); const wtC = mkWt('wt-c');
  fs.writeFileSync(path.join(wtB, 'src/a.js'), '// pad\n// pad\n// pad\nexport function alphaWidget(x) {\n  return x * 9;\n}\n');
  const q = (root) => helper(proj, 'query-index', ['--symbol', 'alphaWidget'], { root });
  const mainR = q(proj); const wtR = q(wtB);
  const mainRows = symbolRows(mainR.stdout); const wtRows = symbolRows(wtR.stdout);
  const ownIndex = exists(idxDir(wtB)) && idxDir(wtB) !== idxDir(proj);
  check('worktree-same-symbol', mainRows.length === 1 && wtRows.length === 1 && mainRows[0].line === 1 && wtRows[0].line === 4 && lineOf(path.join(wtB, 'src/a.js'), 4).includes('alphaWidget') && ownIndex, { main: mainRows.map((x) => `${x.file}:${x.line}`), worktreeB: wtRows.map((x) => `${x.file}:${x.line}`), worktreeBLiveLine4: lineOf(path.join(wtB, 'src/a.js'), 4), separateIndexDir: ownIndex }, 'the same symbol name in two worktrees resolves to each tree\'s own line; each worktree has its own .cache/index');
  // foreign index: copy main index (alphaWidget at line 1) into a tree where it is at line 4
  const wtD = path.join(W, 'wt-d'); git(proj, 'worktree', 'add', '-q', wtD, '-b', 'wt-d');
  fs.writeFileSync(path.join(wtD, 'src/a.js'), '// pad\n// pad\n// pad\nexport function alphaWidget(x) {\n  return x * 7;\n}\n');
  fs.mkdirSync(path.join(wtD, '.cache'), { recursive: true });
  fs.cpSync(idxDir(proj), idxDir(wtD), { recursive: true });
  const fpMain = meta(proj)?.sourceFingerprint?.digest;
  const dR = q(wtD); const dRows = symbolRows(dR.stdout);
  check('foreign-index-rebuilt', /stale index refreshed/.test(dR.out) && dRows.length === 1 && dRows[0].line === 4 && meta(wtD)?.sourceFingerprint?.digest !== fpMain, { notice: (dR.out.match(/stale index refreshed[^\n]*/) || [''])[0].replace(/last=\S+/, 'last=<ts>'), answeredLine: dRows[0]?.line, copiedFingerprint: fpMain, fingerprintAfter: meta(wtD)?.sourceFingerprint?.digest }, 'an index copied from another worktree (symbol at line 1) is not served in a tree where the symbol is at line 4: it is rebuilt and the live line is reported', 'cli');
  // identical content: copy index into identical worktree wt-c
  fs.mkdirSync(path.join(wtC, '.cache'), { recursive: true });
  fs.cpSync(idxDir(proj), idxDir(wtC), { recursive: true });
  const fpC0 = meta(wtC)?.sourceFingerprint?.digest;
  const cR = q(wtC); const cRows = symbolRows(cR.stdout);
  const reused = !/stale index refreshed/.test(cR.out);
  check('shared-index-reuse-decision', /stale index refreshed/.test(dR.out) && cRows.length === 1 && cRows[0].line === 1 && fpC0 !== undefined && fpC0 === fpMain, { differentContent: { rebuilt: /stale index refreshed/.test(dR.out), fingerprintsEqual: false }, identicalContent: { reused, fingerprintsEqual: fpC0 === fpMain, answeredLine: cRows[0]?.line }, rule: 'observation: a copied index is never served when content differs; an identical-content copy was ' + (reused ? 'reused' : 'rebuilt (conservative)') }, 'a copied index is rebuilt when content differs (never served stale) and answers correctly for an identical tree; whether the identical copy was reused or rebuilt is recorded (see reused)', 'cli');
  for (const w of [wtB, wtC, wtD]) { git(proj, 'worktree', 'remove', '--force', w); }
}

function scenarioStale(proj) {
  const fresh = helper(proj, 'refresh-index', []);
  const a = path.join(proj, 'src/a.js');
  const before = helper(proj, 'query-index', ['--symbol', 'alphaWidget'], { root: proj });
  fs.writeFileSync(a, `// pad\n// pad\n// pad\n${fs.readFileSync(a, 'utf8')}export function betaGadget() { return 2; }\n`);
  const staleProbe = sh(process.execPath, ['--input-type=module', '-e', `import * as c from ${JSON.stringify(pathToFileURL(path.join(proj, '.claude/ukit/index/lib/index-core.mjs')).href)}; const r = await c.inspectIndexStaleness({ rootDir: ${JSON.stringify(proj)}, generatedAtMs: await c.getIndexArtifactGeneratedAt({ rootDir: ${JSON.stringify(proj)} }) }); console.log(JSON.stringify({ stale: r.stale }));`], { cwd: proj });
  const staleBefore = (() => { try { return JSON.parse(staleProbe.stdout.trim().split('\n').pop()).stale; } catch { return null; } })();
  const ref = helper(proj, 'refresh-index', []);
  const after = helper(proj, 'query-index', ['--symbol', 'alphaWidget'], { root: proj }); const beta = helper(proj, 'query-index', ['--symbol', 'betaGadget'], { root: proj });
  const aRow = symbolRows(after.stdout)[0]; const bRow = symbolRows(beta.stdout)[0];
  const parsed = Number((/parsed: (\d+)/.exec(ref.stdout) || [])[1]); const reused = Number((/reused: (\d+)/.exec(ref.stdout) || [])[1]);
  check('stale-edit-refresh', /skipped \(cache fresh\)/.test(fresh.stdout) && staleBefore === true && /completed/.test(ref.stdout) && parsed === 1 && aRow?.line === 4 && lineOf(a, aRow.line).includes('alphaWidget') && bRow?.line === 8 && lineOf(a, bRow.line).includes('betaGadget') && symbolRows(before.stdout)[0].line === 1, { unchangedRefresh: cap(fresh.stdout.split('\n')[0], 60), oldLine: symbolRows(before.stdout)[0].line, staleReportedAfterEdit: staleBefore, refresh: { parsed, reused, mode: (/mode: (\S+)/.exec(ref.stdout) || [])[1] }, newLine: aRow?.line, liveLineText: lineOf(a, aRow?.line), newSymbol: `${bRow?.file}:${bRow?.line}` }, 'an unchanged tree refreshes as "skipped (cache fresh)"; after inserting 3 lines and a symbol the installed staleness check reports stale, refresh re-parses exactly the one changed file, and the symbol is reported at its new live line with the new symbol present');
  // same size, same mtime
  const whole = Math.floor(Date.now() / 1000) - 5; fs.utimesSync(a, whole, whole); helper(proj, 'refresh-index', []);
  const orig = fs.readFileSync(a); const st = fs.statSync(a);
  fs.writeFileSync(a, Buffer.from(orig.toString('utf8').replace('x + 1', 'x + 2'))); fs.utimesSync(a, whole, whole);
  const sameSize = fs.statSync(a).size === st.size && Math.floor(fs.statSync(a).mtimeMs) === Math.floor(st.mtimeMs);
  const r2 = helper(proj, 'refresh-index', []);
  const rec = readJson(path.join(idxDir(proj), 'files.json')).items.find((f) => f.filePath === 'src/a.js');
  check('same-size-edit-digest', sameSize && /completed/.test(r2.stdout) && rec.sha256 === sha(a), { sizeAndMtimeUnchanged: sameSize, refresh: cap(r2.stdout.split('\n').slice(0, 2).join(' | '), 80), indexedDigestEqualsLive: rec.sha256 === sha(a) }, 'an edit that keeps size and mtime identical still makes the index stale (content digest) and the recorded digest equals the live bytes');
  // rename / delete without manual refresh
  git(proj, 'add', '-A');
  fs.rmSync(path.join(proj, 'src/del.js')); fs.renameSync(path.join(proj, 'src/ren_old.js'), path.join(proj, 'src/ren_new.js'));
  const dq = helper(proj, 'query-index', ['--symbol', 'deletedSym'], { root: proj }); const rq = helper(proj, 'query-index', ['--symbol', 'renamedSym'], { root: proj });
  const pq = helper(proj, 'query-index', ['src/del.js'], { root: proj });
  const files = readJson(path.join(idxDir(proj), 'files.json')).items.map((f) => f.filePath); const syms = readJson(path.join(idxDir(proj), 'symbols.json')).items;
  const ghosts = [...files.filter((f) => /del\.js|ren_old\.js/.test(f)), ...syms.filter((s) => /del\.js|ren_old\.js/.test(s.filePath)).map((s) => s.filePath)];
  check('rename-delete-no-ghost', symbolRows(dq.stdout).length === 0 && JSON.stringify(symbolRows(rq.stdout).map((x) => x.file)) === '["src/ren_new.js"]' && !pq.stdout.split('\n').some((l) => /^\d+\. src\/del\.js/.test(l)) && ghosts.length === 0, { deletedSymbol: cap(dq.stdout.trim(), 50), renamedSymbolNow: symbolRows(rq.stdout).map((x) => `${x.file}:${x.line}`), pathQueryForDeletedFile: cap(pq.stdout.trim().split('\n')[0], 70), ghostEntriesInArtifacts: ghosts }, 'queried straight after a delete and a rename (no manual refresh) the deleted symbol is gone, the renamed symbol is at its new path, a path query does not return the deleted file, and neither old path is left in files.json/symbols.json');
  // incremental scope with hint: unaffected records untouched
  const symsBefore = JSON.stringify(readJson(path.join(idxDir(proj), 'symbols.json')).items.filter((s) => s.filePath !== 'src/a.js'));
  fs.appendFileSync(a, 'export function gammaConst() { return 3; }\n');
  const hint = helper(proj, 'refresh-index', ['--changed', 'src/a.js']);
  const symsAfter = JSON.stringify(readJson(path.join(idxDir(proj), 'symbols.json')).items.filter((s) => s.filePath !== 'src/a.js'));
  const total = Number((/files: (\d+)/.exec(hint.stdout) || [])[1]); const hp = Number((/parsed: (\d+)/.exec(hint.stdout) || [])[1]); const hr = Number((/reused: (\d+)/.exec(hint.stdout) || [])[1]);
  const codeFiles = readJson(path.join(idxDir(proj), 'symbols.json')).items.reduce((s, x) => s.add(x.filePath), new Set()).size;
  check('incremental-scope', /mode: incremental/.test(hint.stdout) && hp === 1 && hr >= 5 && symsBefore === symsAfter && !!readJson(path.join(idxDir(proj), 'symbols.json')).items.find((s) => s.name === 'gammaConst'), { hintedRefresh: { mode: (/mode: (\S+)/.exec(hint.stdout) || [])[1], files: total, parsed: hp, reused: hr, filesWithSymbols: codeFiles }, unaffectedSymbolRecordsByteIdentical: symsBefore === symsAfter, newSymbolIndexed: true, newSymbolKind: 'function' }, 'a hinted refresh of one changed file runs in incremental mode, parses 1 file, reuses the others, leaves every other file\'s symbol record byte-identical and indexes the new symbol');
}

function scenarioSafePatch(proj) {
  const sp = (file, anchor, oldS, newS, extra = []) => helper(proj, 'safe-patch', ['--file', file, '--anchor', anchor, '--old', oldS, '--new', newS, '--json', ...extra]);
  const P = (rel) => path.join(proj, rel);
  // user edit elsewhere + sibling snapshot
  fs.appendFileSync(P('src/side.js'), 'export const userEdit = "uncommitted";\n');
  const siblings = ['src/side.js', 'src/b.js', 'src/cls.js', 'crate/src/lib.rs', 'src/ren_new.js'];
  const sibBefore = Object.fromEntries(siblings.map((f) => [f, sha(P(f))]));
  const tool0 = fs.statSync(P('tool.sh'));
  // CRLF
  const crlf0 = fs.readFileSync(P('src/crlf.js'));
  const r1 = sp('src/crlf.js', 'crlfFn', 'return "old";', 'return "$&-$1";');
  const exp1 = Buffer.from(crlf0.toString('latin1').replace('return "old";', () => 'return "$&-$1";'), 'latin1');
  const crlf1 = fs.readFileSync(P('src/crlf.js'));
  const r1b = sp('src/crlf.js', 'crlfFn', 'return "$&-$1";', 'const v = 1;\nreturn v;');
  const exp2 = Buffer.from(exp1.toString('latin1').replace('return "$&-$1";', () => 'const v = 1;\r\nreturn v;'), 'latin1');
  // second patch: the LF in --new must come out as CRLF (the continuation indent is the caller's own text)
  const crlf2 = fs.readFileSync(P('src/crlf.js'));
  const countCrlf = (b) => (b.toString('latin1').match(/\r\n/g) || []).length; const countBareLf = (b) => (b.toString('latin1').match(/(?<!\r)\n/g) || []).length;
  // BOM
  const bom0 = fs.readFileSync(P('src/bom.js'));
  const r2 = sp('src/bom.js', 'bomFn', 'return "old";', 'return "new";');
  const bom1 = fs.readFileSync(P('src/bom.js'));
  const expBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(bom0.subarray(3).toString('utf8').replace('return "old";', 'return "new";'))]);
  // no final newline
  const ne0 = fs.readFileSync(P('src/noeol.js'));
  const r3 = sp('src/noeol.js', 'noEolFn', 'return "x";', 'return "y";');
  const ne1 = fs.readFileSync(P('src/noeol.js'));
  const j1 = (() => { try { return JSON.parse(r1.stdout); } catch { return null; } })();
  check('safepatch-crlf-bom-exact', r1.exit === 0 && r1b.exit === 0 && r2.exit === 0 && r3.exit === 0 && crlf1.equals(exp1) && crlf2.equals(exp2) && countBareLf(crlf2) === 0 && bom1.equals(expBom) && bom1.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) && ne1.equals(Buffer.from(ne0.toString('utf8').replace('"x"', '"y"'))) && ne1[ne1.length - 1] === 0x7d && j1?.sha256?.after === sha256(crlf1), { crlf: { patchedBytesEqualExpected: crlf1.equals(exp1), literalDollarPatternKept: crlf1.toString().includes('"$&-$1"'), multiLineReplacementEqualsExpected: crlf2.equals(exp2), crlfLinesAfter: countCrlf(crlf2), bareLfAfter: countBareLf(crlf2) }, bom: { bytesEqualExpected: bom1.equals(expBom), bomStillFirst3: bom1.subarray(0, 3).toString('hex') }, noFinalNewline: { stillNoFinalNewline: ne1[ne1.length - 1] !== 0x0a, bytesEqualExpected: ne1.equals(Buffer.from(ne0.toString('utf8').replace('"x"', '"y"'))) }, reportedProfile: j1?.after?.profile, jsonDigestEqualsLiveDigest: j1?.sha256?.after === sha256(crlf1) }, 'through the installed CLI a CRLF file, a UTF-8 BOM file and a file without final newline come out byte-identical to the independently computed expected bytes (only the anchor text changed); a $& pattern in the replacement stays literal; an LF in --new becomes CRLF in the CRLF file');
  const sibAfter = Object.fromEntries(siblings.map((f) => [f, sha(P(f))]));
  const tool1 = fs.statSync(P('tool.sh'));
  const t = sp('tool.sh', 'echo', 'echo old', 'echo new');
  const tool2 = fs.statSync(P('tool.sh'));
  check('safepatch-scope-preserved', JSON.stringify(sibBefore) === JSON.stringify(sibAfter) && fs.readFileSync(P('src/side.js'), 'utf8').includes('userEdit') && t.exit === 0 && (tool2.mode & 0o777) === (tool0.mode & 0o777) && tool2.uid === tool0.uid && fs.readFileSync(P('tool.sh'), 'utf8') === '#!/bin/sh\necho new\n' && tool1.mtimeMs === tool0.mtimeMs, { siblingDigestsUnchanged: JSON.stringify(sibBefore) === JSON.stringify(sibAfter), siblingsChecked: siblings, uncommittedUserEditKept: true, modeBefore: (tool0.mode & 0o777).toString(8), modeAfter: (tool2.mode & 0o777).toString(8), ownerUnchanged: tool2.uid === tool0.uid, targetContent: JSON.stringify(fs.readFileSync(P('tool.sh'), 'utf8')) }, 'patching one file leaves sibling files and an uncommitted user edit elsewhere byte-identical; the target keeps its executable mode and owner and changes only the anchored text');

  // refusals
  fs.writeFileSync(P('refuse.js'), `dup dup\nunique line\n${'filler\n'.repeat(30)}far target\nfar target\n`);
  fs.writeFileSync(P('bin.dat'), Buffer.from([0xff, 0xfe, 0x00, 0x01, 0x80]));
  const outside = path.join(W, 'outside.txt'); fs.writeFileSync(outside, 'outside secret\n');
  try { fs.symlinkSync(outside, P('link.js')); } catch { /* checked below */ }
  const outsideBefore = sha(outside);
  const cases = [
    ['ambiguous-anchor', ['refuse.js', 'dup', 'dup dup', 'X'], /Anchor is ambiguous/, 'refuse.js'],
    ['missing-anchor', ['refuse.js', 'nope-nope', 'unique line', 'X'], /Anchor is not-found/, 'refuse.js'],
    ['repeated-old-text', ['refuse.js', 'unique', 'far target', 'X', '--context-lines', '60'], /occurrence is 2/, 'refuse.js'],
    ['old-outside-window', ['refuse.js', 'unique', 'filler\nfar', 'X', '--context-lines', '2'], /occurrence is 0|outside the bounded anchor window/, 'refuse.js'],
    ['wrong-expect-sha', ['refuse.js', 'unique', 'unique line', 'X', '--expect-sha', '0'.repeat(64)], /Stale snapshot/, 'refuse.js'],
    ['path-escape', ['../outside.txt', 'outside', 'outside secret', 'X'], /escapes project root|Path escapes|outside/i, null],
    ['symlink-escape', ['link.js', 'outside', 'outside secret', 'X'], /escapes project root/, null],
    ['non-utf8', ['bin.dat', 'x', 'x', 'y'], /not strict UTF-8/, 'bin.dat'],
    ['missing-file', ['no-such-file.js', 'x', 'x', 'y'], /ENOENT|no such file|not found/i, null],
  ];
  const results = cases.map(([name, a, re, tracked]) => {
    const before = tracked ? sha(P(tracked)) : null;
    const r = sp(a[0], a[1], a[2], a[3], a.slice(4));
    return { case: name, exit: r.exit, messageMatched: re.test(r.stderr), message: cap(r.stderr.trim(), 110), fileUnchanged: tracked ? sha(P(tracked)) === before : true };
  });
  const outsideSame = sha(outside) === outsideBefore;
  check('safepatch-refusals', results.every((x) => x.exit !== 0 && x.messageMatched && x.fileUnchanged) && outsideSame, { cases: results, outsideFileUnchanged: outsideSame }, 'nine refusal conditions each exit non-zero with the named reason and write nothing (target digest unchanged; the file outside the project is untouched through both the ../ path and the symlink)');

  // digest mismatch
  const dg = P('digest.js'); fs.writeFileSync(dg, 'let k = 1;\n');
  const s0 = sha(dg);
  fs.writeFileSync(dg, 'let k = 1; // edited elsewhere\n');
  const stale = sp('digest.js', 'let k', '1;', '2;', ['--expect-sha', s0]);
  const staleUnchanged = fs.readFileSync(dg, 'utf8') === 'let k = 1; // edited elsewhere\n';
  const s1 = sha(dg);
  const good = sp('digest.js', 'let k', '1;', '2;', ['--expect-sha', s1]);
  const after = fs.readFileSync(dg, 'utf8');
  const reuse = sp('digest.js', 'let k', '2;', '3;', ['--expect-sha', s1]);
  check('digest-mismatch', stale.exit !== 0 && /Stale snapshot/.test(stale.stderr) && staleUnchanged && good.exit === 0 && after === 'let k = 2; // edited elsewhere\n' && reuse.exit !== 0 && /Stale snapshot/.test(reuse.stderr) && fs.readFileSync(dg, 'utf8') === after, { staleDigest: { exit: stale.exit, fileUnchanged: staleUnchanged }, currentDigest: { exit: good.exit, result: JSON.stringify(after) }, reusingPreviousDigestAfterPatch: { exit: reuse.exit, fileUnchanged: fs.readFileSync(dg, 'utf8') === after } }, 'a patch bound to an old digest is refused with no write; bound to the current digest it succeeds; reusing that digest after the patch is refused again');

  // concurrent writer through the module seam (an external writer between read and write)
  const ctxt = P('intruder.js'); fs.writeFileSync(ctxt, 'const x = 10;\nconst y = 20;\n');
  const mod = pathToFileURL(helperPath(proj, 'safe-patch')).href;
  const code = `import { applySafePatch } from ${JSON.stringify(mod)}; import fs from 'node:fs'; let err = null; try { await applySafePatch({ projectRoot: ${JSON.stringify(proj)}, filePath: 'intruder.js', anchor: 'const x', oldString: '10', newString: '9', beforeCommit: async () => { fs.writeFileSync('intruder.js', 'const x = 10;\\nconst y = 2;\\n'); } }); } catch (e) { err = String(e.message); } console.log(JSON.stringify({ err }));`;
  const mr = sh(process.execPath, ['--input-type=module', '-e', code], { cwd: proj });
  const merr = (() => { try { return JSON.parse(mr.stdout.trim().split('\n').pop()).err; } catch { return null; } })();
  check('concurrent-writer-refused', /Stale snapshot: file changed while the patch was being prepared/.test(merr || '') && fs.readFileSync(ctxt, 'utf8') === 'const x = 10;\nconst y = 2;\n', { error: merr, finalContent: JSON.stringify(fs.readFileSync(ctxt, 'utf8')) }, 'a writer that changes the file between the patch\'s read and write makes the patch refuse; the intruder\'s bytes are what remain (nothing is overwritten)', 'module');

  // parallel safe-patch processes
  const N = 8; const rp = P('race.txt');
  fs.writeFileSync(rp, `${Array.from({ length: 40 }, (_, i) => `line${i} marker${i}`).join('\n')}\n`);
  const t0 = Date.now();
  const kids = Array.from({ length: N }, (_, i) => new Promise((resolve) => {
    const c = spawnAsync(process.execPath, [helperPath(proj, 'safe-patch'), '--file', 'race.txt', '--anchor', `line${i * 5} `, '--old', `marker${i * 5}`, '--new', `PATCHED${i * 5}`], { cwd: proj, env: baseEnv({ CLAUDE_PROJECT_DIR: proj }) });
    c.then(resolve);
  }));
  return Promise.all(kids).then((rs) => {
    const text = fs.readFileSync(rp, 'utf8');
    const reported = rs.filter((r) => r.code === 0).length; const present = (text.match(/PATCHED\d+/g) || []).length;
    const untouched = text.replace(/PATCHED\d+/g, 'M').split('\n').length === 41;
    check('concurrent-patches-serialized', reported === N && present === N && untouched, { processes: N, reportedPatched: reported, editsPresentInFile: present, lostUpdates: reported - present, wallMs: Date.now() - t0, exits: rs.map((r) => r.code), refusals: rs.filter((r) => r.code !== 0).map((r) => cap(r.err.trim(), 100)) }, 'eight safe-patch processes patch different lines of one file at the same time: every process reported patched and all eight edits are in the final file (a lost update would show reportedPatched > editsPresentInFile)');
  });
}

function spawnAsync(cmd, args, { cwd, env }) {
  return import('node:child_process').then(({ spawn }) => new Promise((resolve) => {
    const c = spawn(cmd, args, { cwd, env, timeout: 300000 }); let err = ''; let out = '';
    c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { err += b; });
    c.on('close', (code) => resolve({ code, err, out }));
  }));
}

async function scenarioConcurrentIndex(proj) {
  const kids = [
    ...Array.from({ length: 4 }, () => spawnAsync(process.execPath, [helperPath(proj, 'refresh-index'), '--force'], { cwd: proj, env: baseEnv({ CLAUDE_PROJECT_DIR: proj }) })),
    ...Array.from({ length: 2 }, () => spawnAsync(process.execPath, [helperPath(proj, 'query-index'), '--symbol', 'alphaWidget'], { cwd: proj, env: baseEnv({ CLAUDE_PROJECT_DIR: proj }) })),
  ];
  const rs = await Promise.all(kids);
  const m = meta(proj); const counts = {};
  for (const [name, n] of Object.entries(m.artifactItemCounts || {})) counts[name] = { recorded: n, actual: readJson(path.join(idxDir(proj), name))?.items?.length };
  const consistent = Object.values(counts).every((c) => c.recorded === c.actual);
  const queries = rs.slice(4).map((r) => symbolRows(r.out));
  check('concurrent-index-builds', rs.every((r) => r.code === 0) && consistent && Object.keys(counts).length >= 4 && queries.every((q) => q.length === 1 && q[0].file === 'src/a.js'), { processes: { refreshForce: 4, query: 2 }, exits: rs.map((r) => r.code), artifactCounts: counts, queriesAnswered: queries.map((q) => q.map((x) => `${x.file}:${x.line}`)) }, 'four forced rebuilds and two queries started together all exit 0, every artifact count recorded in meta.json equals the artifact actually on disk, and both queries answered from a consistent index');
}

function scenarioFallback(proj) {
  const lua = path.join(proj, 'notes.lua');
  const symQ = helper(proj, 'query-index', ['--symbol', 'luaFn'], { root: proj });
  const idxHas = readJson(path.join(idxDir(proj), 'symbols.json')).items.some((s) => s.filePath === 'notes.lua');
  const anc = helper(proj, 'anchor-search', ['--file', 'notes.lua', '--query', 'function luaFn', '--json']);
  const aj = (() => { try { return JSON.parse(anc.stdout); } catch { return null; } })();
  const patch = helper(proj, 'safe-patch', ['--file', 'notes.lua', '--anchor', 'function luaFn', '--old', 'return x + 1', '--new', 'return x + 2', '--json']);
  const expectedLine = fs.readFileSync(lua, 'utf8').split('\n').findIndex((l) => l.includes('function luaFn')) + 1;
  // index unavailable: unwritable .cache in a scratch project
  const scratch = path.join(W, 'scratch-fb'); fs.mkdirSync(path.join(scratch, 'src'), { recursive: true }); fs.writeFileSync(path.join(scratch, 'src/f.js'), '\n\nexport function fbSym() {}\n'); git(scratch, 'init', '-q');
  fs.mkdirSync(path.join(scratch, '.cache')); fs.chmodSync(path.join(scratch, '.cache'), 0o500);
  const fb = helper(proj, 'query-index', ['--symbol', 'fbSym'], { root: scratch });
  fs.chmodSync(path.join(scratch, '.cache'), 0o700);
  const fbHit = /fallback-search/.test(fb.stdout) && /src\/f\.js:3/.test(fb.stdout);
  check('parser-insufficient-fallback', symbolRows(symQ.stdout).length === 0 && !idxHas && aj?.count === 1 && aj?.matches?.[0]?.line === expectedLine && patch.exit === 0 && fs.readFileSync(lua, 'utf8') === FIX['notes.lua'].replace('x + 1', 'x + 2') && fbHit, { luaSymbolInIndex: idxHas, symbolQuery: cap(symQ.stdout.trim(), 40), anchorSearchLine: aj?.matches?.[0]?.line, expectedLine, patchedExactly: fs.readFileSync(lua, 'utf8') === FIX['notes.lua'].replace('x + 1', 'x + 2'), indexUnwritableQuery: cap(fb.stdout.trim().split('\n').slice(0, 2).join(' | '), 140) }, 'the installed parser has no Lua support so the index lacks luaFn; anchor-search finds the exact line, safe-patch edits exactly that text; and when the index cannot be written the symbol query itself answers from bounded source search at the exact file:line');
}

function scenarioSourceVsInstalled(proj) {
  const run = (script, args, root) => sh(process.execPath, [script, ...args, '--root', root], { cwd: root, env: baseEnv({ CLAUDE_PROJECT_DIR: root }) });
  const norm = (s) => s.replace(/stale index refreshed \(last=[^)]*\)\n?/g, '').replace(/last=\S+/g, '').trim();
  const pairs = [['query-index', ['--symbol', 'alphaWidget']], ['query-index', ['--symbol', 'dupName']], ['query-index', ['src/bom.js']], ['resolve-context', ['fix alphaWidget', '--target', 'src/a.js']], ['triage', ['TypeError in alphaWidget']]];
  const rows = pairs.map(([h, a]) => {
    const srcOut = run(path.join(REPO, 'template_project/.claude/ukit/index', `${h}.mjs`), a, proj);
    const insOut = run(helperPath(proj, h), a, proj);
    return { helper: h, args: a.join(' '), identical: norm(srcOut.stdout) === norm(insOut.stdout) && srcOut.exit === insOut.exit, exits: [srcOut.exit, insOut.exit], outputLines: norm(insOut.stdout).split('\n').length };
  });
  const route = sh(process.execPath, [helperPath(proj, 'route-task'), 'fix alphaWidget in src/a.js'], { cwd: proj, env: baseEnv({ CLAUDE_PROJECT_DIR: proj }) });
  check('source-vs-installed-same', rows.every((r) => r.identical && r.outputLines > 1), { pairs: rows, routeTaskExit: route.exit }, 'repo-source helpers (run from the repo working tree) and installed helpers print identical output and exit codes for symbol, path, context and triage queries on the same fixture', 'compare');
}

// ---------------------------------------------------------------- realistic corpus: precision, literal search, timings
function scenarioCorpus(proj) {
  const pkgDir = path.join(PREFIX, 'lib', 'node_modules', PKG);
  const corpus = path.join(W, 'corpus');
  for (const rel of ['src', 'template_project/.claude/ukit']) fs.cpSync(path.join(pkgDir, rel), path.join(corpus, rel), { recursive: true, filter: (s) => !/node_modules|\.cache|\.test\.|\/native(\/|$)/.test(path.relative(pkgDir, s)) });
  git(corpus, 'init', '-q'); git(corpus, 'add', '-A'); git(corpus, 'commit', '-qm', 'corpus');
  const files = {};
  for (const f of walk(corpus)) if (/\.(m?js)$/.test(f)) files[path.relative(corpus, f)] = fs.readFileSync(f, 'utf8');
  const nFiles = Object.keys(files).length;
  const nBytes = Object.values(files).reduce((s, t) => s + t.length, 0);

  const cold = (env = {}) => { rm(idxDir(corpus)); return helper(proj, 'refresh-index', [], { root: corpus, timed: true, env }); };
  const first = cold();
  const q1 = helper(proj, 'query-index', ['--symbol', 'definitelyNotASymbolQwx'], { root: corpus });
  if (first.exit !== 0 || q1.exit !== 0) throw new Error(`corpus index failed: ${cap(first.out, 200)}`);

  // labeled precision
  const sample = pickSample(uniqueFunctions(files), (d) => d.name, 60);
  const labeled = sample.map((d) => { const r = helper(proj, 'query-index', ['--symbol', d.name], { root: corpus }); const rows = symbolRows(r.stdout); return { name: d.name, expected: `${d.file}:${d.line}`, top: rows[0] ? `${rows[0].file}:${rows[0].line}` : null, candidates: rows.length, ok: !!rows[0] && `${rows[0].file}:${rows[0].line}` === `${d.file}:${d.line}` }; });
  const errors = labeled.filter((x) => !x.ok);
  const precision = labeled.filter((x) => x.ok).length / (labeled.length || 1);
  check('labeled-symbol-precision', nFiles >= 300 && labeled.length === 60 && precision >= 0.9, { corpus: { codeFiles: nFiles, bytes: nBytes, source: 'installed package src + .claude/ukit runtime (real hand-written code)' }, labeledCases: labeled.length, correctAtTop1: labeled.filter((x) => x.ok).length, precisionAt1: Number(precision.toFixed(4)), errors: errors.map((e) => ({ name: e.name, expected: e.expected, top: e.top, candidates: e.candidates })), threshold: 'precision@1 >= 0.90 (set before the run)' }, 'for 60 symbols defined exactly once in a ~450-file corpus, the installed `query-index --symbol` returns the labeled file:line first; the errors are listed');

  // path + literal
  const paths = pickSample(Object.keys(files), (f) => f, 12);
  const pathRes = paths.map((f) => { const r = helper(proj, 'query-index', [f, '--no-outline'], { root: corpus }); const top = (/^1\. (\S+)/m.exec(r.stdout) || [])[1]; return { path: f, top, ok: top === f }; });
  const lits = pickSample(uniqueLiterals(files), (d) => d.literal, 12);
  const litRes = lits.map((d) => { const r = helper(proj, 'query-index', [d.literal, '--no-outline'], { root: corpus }); const tops = [...r.stdout.matchAll(/^\d+\. (\S+)/gm)].map((m) => m[1]).slice(0, 3); return { literalWords: d.literal.split(/\s+/).length, expected: d.file, top3: tops, rank: tops.indexOf(d.file) + 1, ok: tops.includes(d.file) }; });
  check('path-and-literal-vs-live', pathRes.length === 12 && pathRes.every((x) => x.ok) && litRes.length >= 8 && litRes.every((x) => x.ok), { exactPath: { cases: pathRes.length, correctAtTop1: pathRes.filter((x) => x.ok).length, misses: pathRes.filter((x) => !x.ok) }, literal: { cases: litRes.length, foundInTop3: litRes.filter((x) => x.ok).length, atRank1: litRes.filter((x) => x.rank === 1).length, misses: litRes.filter((x) => !x.ok).map((x) => ({ expected: x.expected, top3: x.top3 })) }, expectedComputedBy: 'independent scan of the live corpus files (defining file / sole file containing the literal)', threshold: 'every sampled path at rank 1 and every sampled literal within the top 3 (set before the run)' }, 'exact file-path queries return that file first and unique error-message literals return their only containing file within the top 3, both compared with the expected file computed by an independent scan of the live corpus');

  // timings
  const N = 3;
  const runCold = (env) => Array.from({ length: N }, () => cold(env));
  const native = runCold({}); const snapNative = snapshotArtifacts(corpus);
  const js = runCold({ UKIT_NATIVE: '0' }); const snapJs = snapshotArtifacts(corpus);
  const med = (rs, k = 'ms') => median(rs.map((r) => r[k]));
  const mb = (b) => (b === null || b === undefined ? null : Number((b / 1048576).toFixed(1)));
  const parity = Object.keys(snapNative).map((k) => ({ artifact: k, equal: snapNative[k] === snapJs[k] }));
  // incremental: edit one file then (a) no-hint refresh, (b) hinted refresh
  const target = path.join(corpus, 'src', Object.keys(files).find((f) => f.startsWith('src/') && files[f].length > 500).replace(/^src\//, ''));
  const touchEdit = (i) => fs.appendFileSync(target, `\nexport const s28Probe${i} = ${i};\n`);
  cold({});
  const incNo = []; const incHint = [];
  for (let i = 0; i < N; i += 1) { touchEdit(`a${i}`); incNo.push(helper(proj, 'refresh-index', [], { root: corpus, timed: true })); }
  for (let i = 0; i < N; i += 1) { touchEdit(`b${i}`); incHint.push(helper(proj, 'refresh-index', ['--changed', path.relative(corpus, target)], { root: corpus, timed: true })); }
  const parsedNo = incNo.map((r) => Number((/parsed: (\d+)/.exec(r.stdout) || [])[1])); const parsedHint = incHint.map((r) => Number((/parsed: (\d+)/.exec(r.stdout) || [])[1]));
  const qLat = Array.from({ length: 5 }, () => helper(proj, 'query-index', ['--symbol', sample[0].name], { root: corpus }));
  const qLatNoise = helper(proj, 'query-index', ['--symbol', sample[0].name], { root: corpus });
  const baseline = sh(process.execPath, ['-e', '0'], { cwd: corpus });
  DATA.measurements.corpus = { codeFiles: nFiles, bytes: nBytes, runsPerCell: N, machine: `${os.type()} ${os.arch()} node ${process.version}`, nodeStartupMs: Math.round(baseline.ms), coldNativeMs: native.map((r) => Math.round(r.ms)), coldJsMs: js.map((r) => Math.round(r.ms)), coldNativeRssMb: native.map((r) => mb(r.maxRss)), coldJsRssMb: js.map((r) => mb(r.maxRss)), incrementalNoHintMs: incNo.map((r) => Math.round(r.ms)), incrementalHintMs: incHint.map((r) => Math.round(r.ms)), incrementalRssMb: incNo.map((r) => mb(r.maxRss)), parsedPerIncrementalNoHint: parsedNo, parsedPerIncrementalHint: parsedHint, warmQueryMs: qLat.map((r) => Math.round(r.ms)), note: 'single-machine wall-clock of whole `node` helper processes (includes node startup); informational' };
  const coldN = med(native); const coldJ = med(js); const rssN = median(native.map((r) => r.maxRss).filter((x) => x)); const rssJ = median(js.map((r) => r.maxRss).filter((x) => x));
  const incMed = med(incNo); const incHintMed = med(incHint);
  check('cold-vs-incremental', coldN > 0 && incMed > 0 && incHintMed > 0 && incMed < coldN && incHintMed < coldN && parsedNo.every((p) => p === 1) && parsedHint.every((p) => p === 1) && rssN !== null && median(incNo.map((r) => r.maxRss)) !== null, { corpusCodeFiles: nFiles, coldBuildMsMedian: Math.round(coldN), incrementalNoHintMsMedian: Math.round(incMed), incrementalHintMsMedian: Math.round(incHintMed), incrementalOverColdRatio: Number((incMed / coldN).toFixed(3)), parsedFilesPerIncrementalRun: parsedNo, peakRssMb: { cold: mb(rssN), incrementalNoHint: mb(median(incNo.map((r) => r.maxRss))), incrementalHint: mb(median(incHint.map((r) => r.maxRss))) }, baselineDefinition: 'cold build (index directory removed) of the same corpus on the same machine', runsPerCell: N }, 'on the same ~450-file corpus the cold build is the baseline: a one-file edit refreshed without and with a --changed hint is faster than the cold build, re-parses exactly one file in all 3 runs, and peak RSS was measured for each', 'measure');
  check('query-latency', qLat.every((r) => r.exit === 0 && symbolRows(r.stdout).length >= 1) && qLatNoise.exit === 0, { warmSymbolQueryMsMedian: Math.round(median(qLat.map((r) => r.ms))), warmSymbolQueryMsAll: qLat.map((r) => Math.round(r.ms)), nodeStartupMsOnly: Math.round(baseline.ms), runs: qLat.length }, 'warm `query-index --symbol` latency (whole process, index fresh) measured over 5 runs next to bare node startup', 'measure');

  // native vs js
  const rssRatio = rssN && rssJ ? Number((rssN / rssJ).toFixed(3)) : null;
  const nativeFaster = coldN < coldJ;
  DATA.measurements.nativeVsJs = { coldNativeMsMedian: Math.round(coldN), coldJsMsMedian: Math.round(coldJ), nativeFaster, speedupJsOverNative: Number((coldJ / coldN).toFixed(3)), rssNativeMb: mb(rssN), rssJsMb: mb(rssJ), rssRatio, parity };
  check('native-js-parity-and-cost', parity.every((p) => p.equal) && coldN > 0 && coldJ > 0 && rssN !== null && rssJ !== null, DATA.measurements.nativeVsJs, 'the same cold index of the corpus with the native backend and with UKIT_NATIVE=0 produces identical artifacts (files, symbols, imports, calls, relations) and both latency and peak RSS were measured (3 runs each); whether native is faster is recorded as nativeFaster, not assumed', 'measure');
  // time to correct context
  cold({}); const tcc = [];
  for (let i = 0; i < N; i += 1) {
    fs.appendFileSync(target, `\nexport function s28Fresh${i}Fn() { return ${i}; }\n`);
    const t0 = process.hrtime.bigint(); const r = helper(proj, 'query-index', ['--symbol', `s28Fresh${i}Fn`], { root: corpus }); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const rows = symbolRows(r.stdout).filter((x) => x.reason === 'exact'); const lines = fs.readFileSync(target, 'utf8').split('\n'); const live = lines.findIndex((l) => l.includes(`function s28Fresh${i}Fn`)) + 1;
    tcc.push({ ms: Math.round(ms), correct: rows.length === 1 && rows[0].line === live && rows[0].file === path.relative(corpus, target), expectedLine: live });
  }
  const warm = Math.round(median(qLat.map((r) => r.ms)));
  check('time-to-correct-context', tcc.every((t) => t.correct), { editToCorrectAnswerMs: tcc.map((t) => t.ms), medianMs: median(tcc.map((t) => t.ms)), correctEveryRun: tcc.map((t) => t.correct), warmQueryMedianMs: warm, comparison: 'edit-to-correct-answer (query refreshes the stale index itself) vs a warm query on an unchanged index' }, 'right after an edit, one `query-index --symbol` call refreshes the stale index and returns the new symbol at its live line; the wall time of that call (time to the correct context) is recorded next to the warm-query time', 'measure');
  return { corpus, native, js };
}

function snapshotArtifacts(root) {
  const out = {};
  for (const name of ['files.json', 'symbols.json', 'imports.json', 'calls.json', 'relations.json']) {
    const j = readJson(path.join(idxDir(root), name)); out[name] = sha256(JSON.stringify(j?.items ?? null));
  }
  return out;
}

function scenarioNative(proj, corpus) {
  const nativeBin = path.join(proj, '.claude', 'ukit', 'native', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  const log = path.join(W, 'native-calls.log'); rm(log);
  const wrapper = path.join(W, 'native-wrap.sh');
  fs.writeFileSync(wrapper, `#!/bin/sh\necho call >> "${log}"\nexec "${nativeBin}" "$@"\n`); fs.chmodSync(wrapper, 0o755);
  const count = () => (exists(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0);
  rm(idxDir(corpus)); const withNative = helper(proj, 'refresh-index', [], { root: corpus, env: { UKIT_NATIVE_BIN: wrapper } });
  const nCalls = count(); rm(log); rm(idxDir(corpus));
  const off = helper(proj, 'refresh-index', [], { root: corpus, env: { UKIT_NATIVE_BIN: wrapper, UKIT_NATIVE: '0' } });
  const offCalls = count();
  const man = readJson(path.join(proj, '.claude', 'ukit', 'native', 'manifest.json'));
  const binExists = exists(nativeBin);
  check('native-selection-and-ownership', binExists && withNative.exit === 0 && nCalls > 0 && off.exit === 0 && offCalls === 0 && exists(idxDir(corpus)) && !exists(path.join(proj, '.cache', 'index', 'corpus')), { nativeBinaryInstalledInProject: binExists, manifest: man ? { platform: man.platform, protocol: man.protocol, version: man.version, sha256Matches: sha(nativeBin) === man.sha256 } : null, nativeCallsDuringBuild: nCalls, nativeCallsWithUKIT_NATIVE0: offCalls, indexOwnedByTargetTree: 'corpus/.cache/index', helperOwnedByProject: '.claude/ukit/index' }, 'a counting wrapper installed as the native binary is invoked during an index build by default (>0 calls) and never when UKIT_NATIVE=0; the installed binary matches its manifest digest; the index is written under the indexed tree\'s .cache/index while the helper lives in the installing project', 'measure');
}

// ---------------------------------------------------------------- main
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
  const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', 'V5-18.json'));
  const open = OPTS.openIds || openIdsOf(ledger);
  const items = buildItems(open, ITEM_MAP, DATA.checks);
  const shaOf = Object.fromEntries((ledger?.requirements || []).map((r) => [String(r.id), r.textSha]));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  return {
    kind: KIND,
    scenarioFamily: 'S28 index / file intelligence / safe patch',
    version: repoPkg.version,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    candidate: { packed: 'npm pack of the working tree', integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}`, installedInto: 'isolated npm prefix + isolated HOME' },
    layout: { isolatedHome: '$W/home', realHomeTouched: false, projects: fs.readdirSync(W).filter((d) => ['p-', 'corpus', 'scratch'].some((x) => d.startsWith(x))) },
    ledger: { row: 'V5-18', openRequirements: open.length },
    checks: DATA.order.map((id) => ({ id, ok: DATA.checks[id].ok, mode: DATA.checks[id].mode, why: DATA.checks[id].why, observed: DATA.checks[id].observed })),
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item.split(':')[1]] || null })),
    totals: { proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    measurements: DATA.measurements,
    findings: DATA.findings,
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 's28-')));
  HOME = path.join(W, 'home'); PREFIX = path.join(W, 'prefix'); NPM_CACHE = path.join(W, 'npm-cache');
  for (const d of [HOME, PREFIX, NPM_CACHE]) fs.mkdirSync(d, { recursive: true });
  const realHomeBefore = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
  try {
    if (!OPTS.tarball) {
      const dest = path.join(W, 'pack'); fs.mkdirSync(dest, { recursive: true });
      const r = sh('npm', ['pack', REPO, '--pack-destination', dest, '--silent'], { cwd: dest, timeout: 300000 });
      const f = fs.readdirSync(dest).find((x) => x.endsWith('.tgz'));
      if (r.exit !== 0 || !f) throw new Error(`npm pack failed: ${cap(r.out, 300)}`);
      OPTS.tarball = path.join(dest, f);
    }
    const inst = step('npm install -g <candidate tarball>', sh('npm', ['install', '-g', '--prefix', PREFIX, OPTS.tarball, '--no-audit', '--no-fund'], { timeout: 300000 }));
    if (inst.exit !== 0) throw new Error(`npm install -g failed: ${cap(inst.out, 300)}`);
    const proj = mkFixture('p-fix');
    const ui = step('ukit install (p-fix)', sh('ukit', ['install'], { cwd: proj, timeout: 240000 }));
    if (ui.exit !== 0) throw new Error(`ukit install failed: ${cap(ui.out, 300)}`);
    scenarioProvenance(proj);
    scenarioIndex(proj);
    scenarioWorktrees(proj);
    scenarioSourceVsInstalled(proj);
    scenarioStale(proj);
    await scenarioSafePatch(proj);
    await scenarioConcurrentIndex(proj);
    scenarioFallback(proj);
    const { corpus } = scenarioCorpus(proj);
    scenarioNative(proj, corpus);
    DATA.limits.push(
      'Every observation is a process run of an installed helper (or an import of the installed module where the CLI has no seam); no live host turn, no model, so host-enforced behaviour is not observed.',
      'The realistic corpus is the installed package\'s own JS source (~450 files, ~8 MB), not a customer repository; timings are single-machine wall-clock of whole node processes (including node startup) and make no performance claim. Rust symbols were checked on a one-crate fixture only, not at corpus scale.',
      'Dependency invalidation was not demonstrated: imports.json stores the unresolved import specifier, so deleting an imported file leaves the edge unchanged and no dependent re-index was observed.',
      'safe-patch serializes writers of one file with a cross-process lock; a writer that does not use safe-patch (an editor) can still write between its read and write, and is then caught only by the digest re-check (S28.concurrent-writer-refused), not prevented.',
      'The symbol query matches names, not Class.method qualifiers (measurements.qualifiedLookup); duplicate names are returned as candidates marked needs-confirmation, never auto-selected.',
      'The literal search lane (query-index with an error-message-like string) covers single-line quoted error messages only; arbitrary code literals and non-error strings returned "no matches" in probing (see S28.path-and-literal-vs-live scope).',
      'Update from a supported predecessor package, Windows, Linux and a non-arm64 native binary were not exercised; one darwin run.',
    );
    const realHomeAfter = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    const record = buildRecord();
    record.layout.realHomeUkitUntouched = realHomeBefore === realHomeAfter;
    const scrub = (s) => s.replace(/(?:\/private)?\/var\/folders\/[^\s'"]*/g, '$TMP/<scratch>').replace(/\/tmp\/s28-[^\s'"/]*/g, '$TMP/<scratch>');
    const clean = JSON.parse(scrub(JSON.stringify(redactDeep(record, { root: W, realHome: os.homedir() }))));
    const leaked = scanForLeaks({ record: JSON.stringify(clean) }, NEEDLES);
    if (leaked.length) throw new Error(`record would leak a planted value: ${JSON.stringify(leaked)}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-18-index-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true && DATA.checks[id].mode !== 'finding');
    console.log(`S28 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else rm(W);
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); process.exit(2); });

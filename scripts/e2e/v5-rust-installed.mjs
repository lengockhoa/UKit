#!/usr/bin/env node
// Repo-only observation harness, scenario family S35 "rust" (V5-16: support Rust projects and measured native
// implementation).
//
// Packs the CLEAN COMMITTED candidate (HEAD is resolved once to a pinned commit, then `git archive <commit>` -> npm pack; uncommitted files of other work in the worktree
// never enter the package), installs it globally into an isolated npm prefix with an isolated HOME, runs `ukit install`
// in disposable git projects (a standalone cargo crate, a cargo workspace with three members, a JS project with a nested
// cargo crate, an input-change workspace and a plain JS control project) and drives the INSTALLED product: project-intel
// stack detection, skill routing (route-task CLI for Claude and Codex, the Claude UserPromptSubmit hook chain replayed
// through the installed .claude/settings.json, the Codex skills symlink), the Rust symbol index and query-index, the
// installed verification plan (exact command arrays and the verify-context CLI), installed bug triage (runtime triage.mjs
// and `ukit index triage`) on a REAL `cargo check` error, test-runner detection (test-batches plan/run) and real
// `cargo test` runs of the exact planned commands. Observations are labelled "cli" (installed CLI/helper process),
// "replay" (hook payload piped to the installed hook command, no model), "import" (installed project module called
// in-process) or "cargo" (real cargo process). Nothing here is a live host model turn.
//
// Output: a redacted record { kind: 'ukit-v5-16-rust-installed', checks[], items[] ... }. An item is `proved` only when
// every check mapped to it holds with non-empty observed data; ITEM_MAP states the basis for each proved item.
//
// Flags: --out <json>, --tarball <tgz>, --keep, --open-ids <a,b,c> (default: every non-done requirement of V5-16.json)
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
export const KIND = 'ukit-v5-16-rust-installed';
export const LEDGER_ROW = 'V5-16';
// Planted values: assembled at runtime so this file itself carries no literal secret; never written to the record.
export const NEEDLES = {
  homePath: ['/Users/', 'plantedname'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''),
};
// Product fixes made for S35; the packed candidate must contain them.
export const FIX_COMMITS = ['3ce392c4', '45808163', '54536b6f', '012d88a3', '2b66b1f1', '8bdfec86', '5e6cef0b'];

// ---------------------------------------------------------------- expected values (stated before inspecting output)
export const EXPECT = {
  // tests/roundtrip.rs links the crate's public API, so the index relates it to edits of crate sources and the plan
  // adds its --test run after the module run (default-feature runs first, then one feature run).
  crateParser: ['cargo test -p ledger-core --locked parser', 'cargo test -p ledger-core --locked --test roundtrip', 'cargo test --features fast -p ledger-core --locked parser'],
  crateIntegration: ['cargo test -p ledger-core --locked --test roundtrip'],
  crateLib: ['cargo test -p ledger-core --locked', 'cargo test -p ledger-core --locked --test roundtrip'],
  wsCoreParser: ['cargo test -p core-lib --locked parser', 'cargo test --features fast -p core-lib --locked parser', 'cargo test -p app --locked'],
  wsCoreIntegration: ['cargo test -p core-lib --locked --test api'],
  wsUtil: ['cargo test -p util --locked'],
  mixedNative: ['cargo test -p fastcore --manifest-path native/Cargo.toml --locked hash'],
  // a src/bin target is its own libtest harness: --bin, not a name filter (the pre-fix filter ran 0 tests, exit 0)
  binTool: ['cargo test -p bc --locked --bin tool'],
  binToolPreFixFilter: 'cargo test -p bc --locked tool',
  ranBinTool: ['tests::doubles_two'],
  ranWsUtil: ['tests::clamps'],
  triageCrate: 'cargo test -p ledger-core --locked parser',
  triageWorkspace: 'cargo test -p core-lib --locked parser',
  // libtest names each binary's executed tests; a filter or feature change shows up here.
  ranCrateParser: ['parser::tests::parses_plain'],
  ranCrateParserFast: ['parser::tests::parses_fast', 'parser::tests::parses_plain'],
  ranCrateIntegration: ['roundtrip_summary'],
  ranWsApp: ['tests::run_uses_core'],
  ranMixed: ['hash::tests::hash_is_stable'],
  inputs: {
    base: ['cargo test -p core-lib parser', 'cargo test --features fast -p core-lib parser', 'cargo test -p app'],
    lock: ['cargo test -p core-lib --locked parser', 'cargo test --features fast -p core-lib --locked parser', 'cargo test -p app --locked'],
    toolchain: ['cargo +stable test -p core-lib --locked parser', 'cargo +stable test --features fast -p core-lib --locked parser', 'cargo test -p app --locked'],
    newDependent: ['cargo +stable test -p core-lib --locked parser', 'cargo +stable test --features fast -p core-lib --locked parser', 'cargo test -p app --locked', 'cargo test -p util --locked'],
    featureRemoved: ['cargo +stable test -p core-lib --locked parser', 'cargo test -p app --locked', 'cargo test -p util --locked'],
  },
};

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

/** libtest output -> sorted names of the tests that ran with status ok/FAILED (ignored/filtered tests excluded). */
export function libtestRan(stdout) {
  const out = [];
  for (const m of String(stdout ?? '').matchAll(/^test (\S+) \.\.\. (ok|FAILED)$/gm)) out.push(m[1]);
  return out.sort();
}

/** cargo stderr -> sorted unique crate names cargo compiled. */
export function compiledCrates(stderr) {
  return [...new Set([...String(stderr ?? '').matchAll(/^\s*Compiling (\S+) v/gm)].map((m) => m[1]))].sort();
}

/** The value after `<key>: ` on the first line starting with it, or null. */
export function lineValue(text, key) {
  const line = String(text ?? '').split('\n').find((l) => l.startsWith(`${key}: `));
  return line == null ? null : line.slice(key.length + 2).trim();
}

const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
export { sameList };

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }.
 * proved only when at least one check is mapped and every mapped check is ok===true with non-empty observed data.
 */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S35 check covers the specific subject of this item', checks: [] };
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
    if (ent) return { item: `${LEDGER_ROW}:${id}`, ...verdictFor(ent, checkById) };
    const reason = (itemMap.reasons.find((r) => r.ids.includes(id)) || { reason: itemMap.defaultReason }).reason;
    return { item: `${LEDGER_ROW}:${id}`, verdict: 'not-proved', why: reason, checks: [] };
  });
}

// ---------------------------------------------------------------- item map
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(3, '0'));
const ids = (...xs) => xs.flatMap((x) => (typeof x === 'string' && x.includes('-') ? range(...x.split('-').map(Number)) : [String(x).padStart(3, '0')]));
export const ITEM_MAP = {
  proved: {
    291: { checks: ['S35.inputs-reevaluated', 'S35.inputs-actionable'], basis: 'material inputs of the installed Rust path were changed one at a time in one workspace (a real `cargo generate-lockfile` Cargo.lock added, a crate rust-toolchain.toml added, an unrelated member gaining a path dependency with the lockfile regenerated, the gated feature removed from the manifest): the long-lived in-process plan module and a fresh verify-context CLI returned the new exact command list after each change; after each change real cargo executed every command of the new list with exit 0 and the expected libtest names, the installed triage CLI (its result cache no longer reuses a cargo recommendation) recommended the new first command, route-task --target (each input state routed as a fresh session) kept the rust skill with the new first command as next step, and the installed test-batches runner still detected cargo' },
  },
  defaultReason: 'no S35 check covers the specific subject of this item (it is a process/conduct/reporting instruction, a heading, a generic acceptance wording, or needs a live host turn, a native/prebuilt artifact, an update path, a release, another platform or a benchmark this installed harness did not produce)',
  reasons: [
    { ids: ['241'], reason: 'standalone crate, 3-member workspace, JS project with a nested crate and a src/bin target (S35.cargo-bin-target) are proved with real cargo, but the support level the workstream claims is wider: excluded/vendored crates, a root-package workspace, a mixed repo with a root Cargo.toml plus package.json and a workspace-inherited path dependency are not in any S35 fixture, so ownership at the claimed level is not established (independent audit 2026-12-16)' },
    { ids: ['255'], reason: 'the plan selects the direct path dependent app for a core-lib edit and real cargo runs app\'s test, but no change to core-lib was in place when it ran, no counterfactual shows a broken dependent being caught, and the installed planner selects direct dependents only (one level): transitive dependents (core <- app <- cli) are neither supported nor exercised (independent audit 2026-12-16)' },
    { ids: ['289'], reason: 'process/evidence instruction: the record is re-run on a candidate that contains every corrective change, but no product mechanism that invalidates an earlier accepted verification after an edit (instead of reusing it) was exercised, and Rust language guidance is observed only as skill selection, not guidance content (independent audit 2026-12-16)' },
    { ids: ['044'], reason: 'feature-dependent ownership is observed (S35.plan-crate, S35.cargo-crate-targeted: a #[cfg(feature = "fast")] module gets exactly one --features fast run that runs the gated test), but target-specific ownership (#[cfg(target_os/target_arch ..)] code, [target.*] dependency tables) was not exercised, so the sentence is only half covered' },
    { ids: ['001', '041', '061', '081', '101', '121', '141', '161', '181', '201', '221', '301', '321', '341', '361', '401', '421', '441', '461', '481'], reason: 'workstream-level objective (establish the current implementation of a whole area, prove an area at the claimed support level, run the combined end-to-end journey, decide delivery scope): S35 covers only the Cargo-workflow slice of it, so the objective as a whole is not established' },
    { ids: ['267', '004', '482'], reason: 'acceptance case A26 (and the other A-references) is not defined anywhere in the repository; S35 records commands, output, scope and timing but cannot claim they satisfy an undefined acceptance case' },
    { ids: ['261', '076', '488', '276'], reason: 'S35 measured targeted cargo feedback (exact commands, tests run, elapsed time cold/warm) but no baseline or stated latency target exists, so "quick" and the applicable integrated coverage level are not established' },
    { ids: ['021', '305', '309', '310', '402', '094', '418', '202'], reason: 'no profiling of a bottleneck and no baseline-vs-candidate measurement of a native or runner change was performed' },
    { ids: ['122', '131', '164', '172', '178', '192', '196', '362', '368', '372', '378', '391', '395', '437', '430', '349'], reason: 'native/prebuilt topology, npm platform matrix and missing-target diagnosis were not exercised: S35 covers Cargo workflow support in installed projects only, on macOS' },
    { ids: ['231'], reason: 'S35 drives the installed entry points (ukit CLI, project helpers, hook commands) and pins the Rust-path sources byte-identical from the pinned candidate commit to package to project, but it did not trace each Cargo operation call chain from the entry point to its owning caller' },
    { ids: ['166', '223', '229', '429', '277', '300'], reason: 'only a fresh install of the candidate on one adapter set was run; the update path, omp skill loading and the accepted master revision were not exercised' },
    { ids: ['253', '258', '259', '455', '487', '296', '292'], reason: 'S35 labels its own observations cli/replay/import/cargo, but the item is about how the product captures or reports live vs replayed evidence; no product report surface was exercised for that' },
    { ids: ['059', '089', '120', '150', '211', '073', '069', '077', '078', '075'], reason: 'custom settings, profiles, concurrency, handoff and provenance policies of the verification path were not varied by S35' },
    { ids: ['082', '090', '091', '093', '095', '096', '099'], reason: 'managed Skill/Playbook ownership and lifecycle were not exercised beyond routing the installed rust skill' },
  ],
};

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let PREFIX = null; let NPM_CACHE = null; let OPTS = null; let CARGO = null; let PIN = 'HEAD';
const DATA = { checks: {}, order: [], steps: [], limits: [], timings: [] };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const cap = (s, n = 400) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };

function baseEnv(extra = {}) {
  return { PATH: `${path.join(PREFIX, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, npm_config_prefix: PREFIX, npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
// cargo runs with an isolated CARGO_HOME and offline; the toolchain itself is read from the machine's rustup home.
const cargoEnv = () => baseEnv({ CARGO_HOME: path.join(W, 'cargo-home'), RUSTUP_HOME: process.env.RUSTUP_HOME || path.join(os.homedir(), '.rustup'), CARGO_NET_OFFLINE: 'true', CARGO_TERM_COLOR: 'never', CARGO_INCREMENTAL: '0' });
const sh = (cmd, args, { cwd, env, input, timeout = 180000 } = {}) => {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}`, ms: Date.now() - t0 };
};
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(r.out ?? '', 300) }); return r; };
function check(id, ok, observed, why, mode = 'cli') {
  const cid = `S35.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}

const git = (p, ...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p });
const ukitIn = (proj, args) => sh('ukit', args, { cwd: proj, env: baseEnv(), timeout: 180000 });
const helper = (proj, script, args, env = baseEnv()) => sh('node', [path.join(proj, '.claude', 'ukit', 'index', script), ...args], { cwd: proj, env, timeout: 600000 });
/** Run one planned cargo command string (plain tokens, no shell) in `cwd`. */
function cargoRun(cwd, command) {
  const [bin, ...args] = command.split(' ');
  const r = sh(bin, args, { cwd, env: cargoEnv(), timeout: 600000 });
  DATA.timings.push({ project: path.basename(cwd), command, exit: r.exit, elapsedMs: r.ms });
  return { command, exit: r.exit, ran: libtestRan(r.stdout), compiled: compiledCrates(r.stderr), elapsedMs: r.ms, stdout: r.stdout, stderr: r.stderr };
}
const writeFiles = (dir, files) => { for (const [rel, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body); } };

function makeProject(name, files, { lockDirs = [] } = {}) {
  const p = path.join(W, name);
  writeFiles(p, { '.gitignore': '/target\n', 'README.md': `# ${name}\n`, ...files });
  if (CARGO) for (const d of lockDirs) step(`cargo generate-lockfile (${name}/${d || '.'})`, sh('cargo', ['generate-lockfile', '--offline', '--manifest-path', path.join(p, d, 'Cargo.toml')], { cwd: p, env: cargoEnv() }), 'cargo');
  else for (const d of lockDirs) writeFiles(p, { [path.join(d, 'Cargo.lock')]: 'version = 4\n' });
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
/** The skill list a replayed UserPromptSubmit hook chain injects (paths of SKILL.md files), or null. */
function hookSkills(proj, session, prompt) {
  const outs = hook(proj, 'UserPromptSubmit', '', { session_id: session, prompt }).map((r) => r.stdout).join('\n');
  const m = /skills: ((?:\.claude\/skills\/[\w-]+\/SKILL\.md(?:, )?)+)/.exec(outs);
  return m ? m[1].split(', ').map((s) => s.split('/')[2]) : null;
}
const routeSkills = (proj, prompt, extra = []) => { const r = helper(proj, 'route-task.mjs', [prompt, ...extra]); return { exit: r.exit, skills: (lineValue(r.stdout, 'skills') ?? '').split(', ').filter(Boolean), next: lineValue(r.stdout, 'next') }; };
const projectModule = async (proj, rel) => import(`${pathToFileURL(path.join(proj, '.claude', 'ukit', 'index', rel)).href}?t=${Date.now()}`);

// ---------------------------------------------------------------- fixtures
const PARSER_RS = [
  'pub fn parse_amount(s: &str) -> Option<i64> { s.trim().parse().ok() }',
  '',
  '#[cfg(feature = "fast")]',
  'pub fn parse_fast(s: &str) -> i64 { s.bytes().fold(0, |a, b| a * 10 + (b - b\'0\') as i64) }',
  '',
  '#[cfg(test)]',
  'mod tests {',
  '    use super::*;',
  '    #[test]',
  '    fn parses_plain() { assert_eq!(parse_amount(" 42 "), Some(42)); }',
  '    #[cfg(feature = "fast")]',
  '    #[test]',
  '    fn parses_fast() { assert_eq!(parse_fast("42"), 42); }',
  '}',
  '',
].join('\n');
const CRATE = {
  'Cargo.toml': '[package]\nname = "ledger-core"\nversion = "0.1.0"\nedition = "2021"\n\n[features]\nfast = []\n',
  'src/lib.rs': [
    'pub mod parser;',
    '',
    'pub trait Summarize {',
    '    fn summary(&self) -> String;',
    '}',
    '',
    'pub struct Ledger {',
    '    pub entries: Vec<i64>,',
    '}',
    '',
    'impl Ledger {',
    '    pub fn new() -> Self { Ledger { entries: Vec::new() } }',
    '    pub fn total_balance(&self) -> i64 { self.entries.iter().sum() }',
    '}',
    '',
    'impl Summarize for Ledger {',
    '    fn summary(&self) -> String { format!("{} entries", self.entries.len()) }',
    '}',
    '',
    'pub mod fmt {',
    '    pub fn pad_amount(v: i64) -> String { format!("{:>8}", v) }',
    '}',
    '',
    '#[cfg(test)]',
    'mod tests {',
    '    use super::*;',
    '    #[test]',
    '    fn total_is_sum() { let l = Ledger { entries: vec![1, 2] }; assert_eq!(l.total_balance(), 3); }',
    '}',
    '',
  ].join('\n'),
  'src/parser.rs': PARSER_RS,
  'tests/roundtrip.rs': 'use ledger_core::{Ledger, Summarize};\n\n#[test]\nfn roundtrip_summary() { assert_eq!(Ledger::new().summary(), "0 entries"); }\n',
};
const WORKSPACE = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\nresolver = "2"\n',
  'crates/core/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\nedition = "2021"\n\n[features]\nfast = []\n',
  'crates/core/src/lib.rs': 'pub mod parser;\n\npub fn add(a: i64, b: i64) -> i64 { a + b }\n',
  'crates/core/src/parser.rs': PARSER_RS,
  'crates/core/tests/api.rs': '#[test]\nfn api_add() { assert_eq!(core_lib::add(2, 3), 5); }\n',
  'crates/app/Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\ncore-lib = { path = "../core" }\n',
  'crates/app/src/lib.rs': 'pub fn run() -> i64 { core_lib::add(1, 2) }\n\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn run_uses_core() { assert_eq!(super::run(), 3); }\n}\n',
  'crates/util/Cargo.toml': '[package]\nname = "util"\nversion = "0.1.0"\nedition = "2021"\n',
  'crates/util/src/lib.rs': 'pub fn clamp(v: i64) -> i64 { v.max(0) }\n\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn clamps() { assert_eq!(super::clamp(-1), 0); }\n}\n',
};
const MIXED = {
  'package.json': '{\n  "name": "mixed-web",\n  "version": "1.0.0",\n  "scripts": { "test": "node --test" }\n}\n',
  'src/app.js': 'export function render(n) { return String(n); }\n',
  'native/Cargo.toml': '[package]\nname = "fastcore"\nversion = "0.1.0"\nedition = "2021"\n',
  'native/src/lib.rs': 'pub mod hash;\n',
  'native/src/hash.rs': 'pub fn hash(s: &str) -> u64 { s.bytes().fold(5381u64, |h, b| h.wrapping_mul(33) ^ b as u64) }\n\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn hash_is_stable() { assert_eq!(super::hash(""), 5381); }\n}\n',
};
const BIN = {
  'Cargo.toml': '[package]\nname = "bc"\nversion = "0.1.0"\nedition = "2021"\n',
  'src/lib.rs': 'pub fn double(v: i64) -> i64 { v * 2 }\n',
  'src/bin/tool.rs': 'fn main() { println!("{}", bc::double(2)); }\n\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn doubles_two() { assert_eq!(bc::double(2), 4); }\n}\n',
};
const JS = {
  'package.json': '{\n  "name": "web",\n  "version": "1.0.0",\n  "scripts": { "test": "vitest run" }\n}\n',
  'src/parser.js': 'export function parseAmount(s) { return Number(s.trim()); }\n',
  'src/report.js': 'export function buildReport(rows) { return rows.length; }\n',
  'tests/parser.test.js': 'import { parseAmount } from "../src/parser.js";\nimport { test, expect } from "vitest";\ntest("parses", () => expect(parseAmount(" 4 ")).toBe(4));\n',
};

// ---------------------------------------------------------------- scenarios
function scenarioProvenance(proj) {
  const pkgDir = path.join(PREFIX, 'lib', 'node_modules', PKG);
  const pkg = readJson(path.join(pkgDir, 'package.json'));
  const repoPkg = JSON.parse(sh('git', ['show', `${PIN}:package.json`], { cwd: REPO }).stdout || '{}');
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj });
  const ver = ukitIn(proj, ['--version']);
  const inPrefix = which.stdout.trim().startsWith(PREFIX);
  check('candidate-resolved', pkg?.version === repoPkg?.version && inPrefix && ver.stdout.includes(repoPkg.version), { installedVersion: pkg?.version, headVersion: repoPkg?.version, ukitResolvesInsideIsolatedPrefix: inPrefix, cliVersionOutput: cap(ver.stdout.trim(), 60) }, 'the installed ukit binary resolves inside the isolated prefix and reports the version of the pinned candidate commit');
  const files = ['src/bug/triageBug.js', 'src/index/routeCatalog.js', 'src/index/verificationPlan.js', 'template_project/.claude/ukit/index/verification-plan.mjs', 'template_project/.claude/ukit/index/lib/index-core.mjs', 'template_project/.claude/ukit/index/route-catalog.mjs', 'template_project/.claude/ukit/index/route-task.mjs', 'template_project/.claude/ukit/index/triage.mjs', 'template_project/.claude/ukit/index/query-index.mjs', 'template_project/.claude/ukit/index/verify-context.mjs', 'template_project/.claude/ukit/index/test-batches.mjs', 'template_project/.claude/ukit/index/test-batches-adapters.mjs', 'template_project/.claude/ukit/index/project-intel.mjs', 'template_project/.claude/skills/rust/SKILL.md'];
  const rows = files.map((rel) => {
    const head = spawnSync('git', ['show', `${PIN}:${rel}`], { cwd: REPO, timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
    const headSha = head.status === 0 ? sha256(head.stdout) : null;
    const pkgSha = exists(path.join(pkgDir, rel)) ? sha256(fs.readFileSync(path.join(pkgDir, rel))) : null;
    const projRel = rel.startsWith('template_project/') ? rel.replace('template_project/', '') : null;
    const projSha = projRel && exists(path.join(proj, projRel)) ? sha256(fs.readFileSync(path.join(proj, projRel))) : null;
    return { file: rel, headEqualsPackage: headSha !== null && headSha === pkgSha, installedProjectCopyEqualsPackage: projRel ? projSha === pkgSha : 'n/a (CLI-side file, runs from the package)' };
  });
  check('source-package-installed-same', rows.every((r) => r.headEqualsPackage && r.installedProjectCopyEqualsPackage !== false), rows, 'the Rust-path sources at the pinned candidate commit, the packed package and the installed project copies are byte-identical');
  const anc = FIX_COMMITS.map((c) => ({ commit: c, ancestorOfCandidate: spawnSync('git', ['merge-base', '--is-ancestor', c, PIN], { cwd: REPO, timeout: 60000 }).status === 0 }));
  check('fixes-in-candidate', anc.every((a) => a.ancestorOfCandidate), anc, 'all S35 product fix commits are ancestors of the pinned candidate commit');
}

async function scenarioDetection(P) {
  const intel = (p) => { const r = helper(p, 'project-intel.mjs', ['collect', '--root', '.']); let j = null; try { j = JSON.parse(r.stdout); } catch { /* recorded as null */ } return { exit: r.exit, project: j?.project ? { name: j.project.name, source: j.project.source, workspaces: j.project.workspaces } : null, languages: j?.inventory?.languages ?? null, manifests: j?.manifests ?? null }; };
  const o = { crate: intel(P.crate), workspace: intel(P.workspace), mixed: intel(P.mixed), js: intel(P.js) };
  const has = (x, k) => Object.prototype.hasOwnProperty.call(x?.languages || {}, k);
  check('stack-detect', o.crate.project?.name === 'ledger-core' && o.crate.project?.source === 'Cargo.toml' && o.crate.languages?.Rust === 3 && sameList(o.crate.manifests, ['Cargo.toml'])
    && o.workspace.languages?.Rust === 5 && ['Cargo.toml', 'crates/app/Cargo.toml', 'crates/core/Cargo.toml', 'crates/util/Cargo.toml'].every((m) => o.workspace.manifests?.includes(m))
    && o.mixed.languages?.Rust === 2 && has(o.mixed, 'JavaScript') && o.mixed.manifests?.includes('native/Cargo.toml') && o.mixed.manifests?.includes('package.json')
    && !has(o.js, 'Rust') && !o.js.manifests?.some((m) => /Cargo\.toml$/.test(m)), o,
  'installed project-intel detects the standalone crate (name/source from Cargo.toml, 3 .rs files), all 4 workspace manifests and 5 .rs files, the mixed project as Rust (2 .rs) + JavaScript with native/Cargo.toml, and no Rust in the JS control');

  const prompt = 'fix the parser bug in src/parser.rs';
  const ctlPrompt = 'fix the parser bug in src/parser.js';
  const r = {
    claudeCli: routeSkills(P.crate, prompt), codexCli: routeSkills(P.crate, prompt, ['--adapter', 'codex']),
    claudeHook: hookSkills(P.crate, 'rs1', prompt), withTarget: routeSkills(P.crate, 'fix the parser bug', ['--target', 'src/parser.rs']),
    workspaceHook: hookSkills(P.workspace, 'rw1', 'why does crates/core/src/parser.rs reject negative amounts?'),
    controlCli: routeSkills(P.js, ctlPrompt), controlCodex: routeSkills(P.js, ctlPrompt, ['--adapter', 'codex']), controlHook: hookSkills(P.js, 'rj1', ctlPrompt),
    // .rs hosts/URLs in a JS project are not Rust source files (S35 audit)
    controlRsHostCli: routeSkills(P.js, 'point the API base url at api.shop.rs and fix the login bug'),
    controlRsUrlHook: hookSkills(P.js, 'rj2', 'fix the header layout, see example at https://www.b92.rs/page'),
    controlDocsRsCodex: routeSkills(P.js, 'update docs.rs link in README', ['--adapter', 'codex']),
  };
  const codexLink = path.join(P.crate, '.codex', 'skills');
  const codexSkill = { isSymlink: fs.lstatSync(codexLink).isSymbolicLink(), resolvesToClaudeSkill: fs.realpathSync(path.join(codexLink, 'rust', 'SKILL.md')) === fs.realpathSync(path.join(P.crate, '.claude', 'skills', 'rust', 'SKILL.md')), skillName: lineValue(fs.readFileSync(path.join(codexLink, 'rust', 'SKILL.md'), 'utf8'), 'name') };
  check('rust-skill-route', r.claudeCli.skills[0] === 'rust' && r.codexCli.skills[0] === 'rust' && r.claudeHook?.[0] === 'rust' && r.workspaceHook?.[0] === 'rust' && r.withTarget.skills[0] === 'rust' && r.withTarget.next === EXPECT.triageCrate
    && !r.controlCli.skills.includes('rust') && !r.controlCodex.skills.includes('rust') && Array.isArray(r.controlHook) && !r.controlHook.includes('rust')
    && !r.controlRsHostCli.skills.includes('rust') && Array.isArray(r.controlRsUrlHook) && !r.controlRsUrlHook.includes('rust') && !r.controlDocsRsCodex.skills.includes('rust')
    && codexSkill.isSymlink && codexSkill.resolvesToClaudeSkill && codexSkill.skillName === 'rust', { ...r, codexSkill },
  'a prompt naming a .rs file selects the installed rust skill first on the route-task CLI (Claude and Codex adapters) and on the replayed Claude UserPromptSubmit hook (crate and workspace); with --target the next step is the crate\'s cargo command; the Codex skills dir is a symlink resolving to the same rust SKILL.md; the same prompt naming a .js file in the JS control selects no rust skill, nor do JS-control prompts naming a .rs host (api.shop.rs), a .rs URL (https://www.b92.rs/page) or docs.rs', 'replay');
}

function scenarioIndex(P) {
  const syms = readJson(path.join(P.crate, '.cache', 'index', 'symbols.json'))?.items || [];
  const row = (s) => [s.name, s.type, s.parent ?? null, s.filePath, s.line];
  const lib = syms.filter((s) => s.filePath === 'src/lib.rs').map(row);
  const parser = syms.filter((s) => s.filePath === 'src/parser.rs').map(row);
  const want = [
    ['Summarize', 'type', null, 'src/lib.rs', 3], ['summary', 'method', 'Summarize', 'src/lib.rs', 4], ['Ledger', 'type', null, 'src/lib.rs', 7],
    ['new', 'method', 'Ledger', 'src/lib.rs', 12], ['total_balance', 'method', 'Ledger', 'src/lib.rs', 13], ['summary', 'method', 'Ledger', 'src/lib.rs', 17],
    ['pad_amount', 'function', null, 'src/lib.rs', 21],
  ];
  const key = (x) => JSON.stringify(x);
  const missing = want.filter((w) => !lib.some((l) => key(l) === key(w)));
  const parseAmount = parser.find((p) => p[0] === 'parse_amount');
  const parseFast = parser.find((p) => p[0] === 'parse_fast');
  check('index-rust-symbols', missing.length === 0 && parseAmount?.[4] === 1 && parseFast?.[4] === 4, { srcLibRs: lib, srcParserRs: parser, missingExpected: missing },
    'the installed index of the standalone crate contains the trait (Summarize), its declared method, the struct, the inherent impl methods new/total_balance with parent Ledger, the trait impl method summary with parent Ledger, the free fn inside the inline module fmt, and both parser.rs functions (plain and feature-gated) at their exact lines');
  const mods = syms.filter((s) => ['parser', 'fmt', 'tests'].includes(s.name) && /\.rs$/.test(s.filePath)).map(row);
  check('index-mod-symbols', mods.length > 0, { moduleSymbols: mods, note: '`pub mod parser;` and `pub mod fmt { .. }` are not emitted as symbols; module files are still indexed as files and their items are' },
    'finding: Rust `mod` declarations are not indexed as symbols (open gap, not fixed in S35)', 'finding');
  const q = (term) => { const r = helper(P.crate, 'query-index.mjs', [term]); const first = /^1\. (\S+) \(score=[\d.]+\)\n\s+reasons: ([^\n]+)/m.exec(r.stdout); return { term, exit: r.exit, top: first?.[1] ?? null, reasons: first?.[2] ?? null }; };
  const qs = [q('total_balance'), q('Summarize'), q('parse_fast')];
  check('query-index-rust', qs[0].top === 'src/lib.rs' && /symbol_exact:total_balance/.test(qs[0].reasons) && qs[1].top === 'src/lib.rs' && /symbol_exact:summarize/i.test(qs[1].reasons) && qs[2].top === 'src/parser.rs' && /symbol_exact:parse_fast/.test(qs[2].reasons), qs,
    'the installed query-index ranks the defining file first with an exact-symbol reason for an impl method, a trait and a feature-gated fn');
}

async function plansOf(proj, targets) {
  const mod = await projectModule(proj, 'verification-plan.mjs');
  const out = {};
  for (const t of targets) {
    const plan = await mod.deriveVerificationPlan({ rootDir: proj, intent: 'fix the parser bug', targetFile: t });
    const cli = helper(proj, 'verify-context.mjs', ['--root', '.', '--target', t, 'fix the parser bug']);
    out[t] = { commands: plan.commands, fallback: plan.fallbackCommands ?? [], cliCommandsLine: lineValue(cli.stdout, 'commands') };
  }
  return out;
}
// verify-context shows at most 2 commands and may fold a shared prefix; it must lead with the plan's first command
// and, for a one-command plan, show exactly it.
const cliShows = (row) => typeof row.cliCommandsLine === 'string' && (row.commands.length === 1 ? row.cliCommandsLine === row.commands[0] : row.cliCommandsLine.startsWith(`${row.commands[0]}, `));

async function scenarioPlans(P) {
  const c = await plansOf(P.crate, ['src/parser.rs', 'tests/roundtrip.rs', 'src/lib.rs']);
  check('plan-crate', sameList(c['src/parser.rs'].commands, EXPECT.crateParser) && sameList(c['tests/roundtrip.rs'].commands, EXPECT.crateIntegration) && sameList(c['src/lib.rs'].commands, EXPECT.crateLib) && Object.values(c).every(cliShows), c,
    'installed plan, standalone crate: a src module gets `-p ledger-core --locked parser` plus one `--features fast` run (the module has #[cfg(feature = "fast")] and the feature is declared), the integration test gets `--test roundtrip`, the crate root gets the whole package; the verify-context CLI shows the same commands', 'import');
  const w = await plansOf(P.workspace, ['crates/core/src/parser.rs', 'crates/core/tests/api.rs', 'crates/util/src/lib.rs']);
  check('plan-workspace', sameList(w['crates/core/src/parser.rs'].commands, EXPECT.wsCoreParser) && sameList(w['crates/core/tests/api.rs'].commands, EXPECT.wsCoreIntegration) && sameList(w['crates/util/src/lib.rs'].commands, EXPECT.wsUtil) && Object.values(w).every(cliShows), w,
    'installed plan, workspace: a core-lib module change selects core-lib (plain + feature) and its path dependent app, not util; an integration test file selects only its --test; a util change selects only util', 'import');
  const m = await plansOf(P.mixed, ['native/src/hash.rs', 'src/app.js']);
  check('plan-mixed', sameList(m['native/src/hash.rs'].commands, EXPECT.mixedNative) && sameList(m['src/app.js'].commands, []) && sameList(m['src/app.js'].fallback, ['npm test']) && sameList(m['native/src/hash.rs'].fallback, ['npm test']) && cliShows(m['native/src/hash.rs']), m,
    'installed plan, JS project with a nested crate (no root Cargo.toml): the Rust module is addressed through --manifest-path native/Cargo.toml with its own lockfile; the JS file gets no cargo command, only the package-manager fallback `npm test`', 'import');
  return { c, w, m };
}

function scenarioCargo(P) {
  if (!CARGO) { for (const id of ['cargo-crate-targeted', 'cargo-workspace-scope', 'cargo-mixed', 'counterfactual-broken-test', 'triage-real-cargo-error']) check(id, null, null, 'cargo not available on this machine', 'cargo'); return; }
  // standalone crate: each planned command, then a warm rerun of the first
  const plain = cargoRun(P.crate, EXPECT.crateParser[0]);
  const fast = cargoRun(P.crate, EXPECT.crateParser[2]);
  const integ = cargoRun(P.crate, EXPECT.crateIntegration[0]);
  const warm = cargoRun(P.crate, EXPECT.crateParser[0]);
  const whole = cargoRun(P.crate, 'cargo test --locked');
  const strip = (r) => ({ command: r.command, exit: r.exit, testsRan: r.ran, compiled: r.compiled, elapsedMs: r.elapsedMs });
  check('cargo-crate-targeted', plain.exit === 0 && sameList(plain.ran, EXPECT.ranCrateParser) && fast.exit === 0 && sameList(fast.ran, EXPECT.ranCrateParserFast) && integ.exit === 0 && sameList(integ.ran, EXPECT.ranCrateIntegration) && warm.exit === 0 && sameList(warm.ran, EXPECT.ranCrateParser) && whole.exit === 0 && whole.ran.length > plain.ran.length,
    { plain: strip(plain), feature: strip(fast), integration: strip(integ), warmRerun: strip(warm), wholeCrateForScale: strip(whole) },
    'real cargo runs the exact planned commands in the installed crate: the plain filter runs only parses_plain, the feature command also runs parses_fast, the integration command runs only roundtrip_summary; the whole-crate run (scale reference) runs more tests', 'cargo');

  // workspace: the core-lib plan never compiles util; util's own command does (counterfactual)
  const ws = EXPECT.wsCoreParser.map((cmd) => cargoRun(P.workspace, cmd));
  const utilRun = cargoRun(P.workspace, EXPECT.wsUtil[0]);
  const appRun = ws[2];
  check('cargo-workspace-scope', ws.every((r) => r.exit === 0) && sameList(ws[0].ran, EXPECT.ranCrateParser) && sameList(ws[1].ran, EXPECT.ranCrateParserFast) && sameList(appRun.ran, EXPECT.ranWsApp) && ws.every((r) => !r.compiled.includes('util')) && ws[0].compiled.includes('core-lib') && appRun.compiled.includes('app') && utilRun.exit === 0 && utilRun.compiled.includes('util') && sameList(utilRun.ran, ['tests::clamps']),
    { corePlanRuns: ws.map(strip), utilCounterfactual: strip(utilRun) },
    'real cargo in the installed workspace: the core-lib plan runs core-lib\'s parser tests (plain, then with the feature) and the dependent app\'s test against core-lib; none of those commands compiles util, while util\'s own planned command does', 'cargo');

  const mx = cargoRun(P.mixed, EXPECT.mixedNative[0]);
  check('cargo-mixed', mx.exit === 0 && sameList(mx.ran, EXPECT.ranMixed) && sameList(mx.compiled, ['fastcore']), strip(mx), 'real cargo, run from the JS project root, executes the planned --manifest-path command for the nested crate and runs its test', 'cargo');

  // counterfactual: a broken expectation makes the same targeted command and the installed test runner fail
  const parserPath = path.join(P.crate, 'src', 'parser.rs');
  const good = fs.readFileSync(parserPath, 'utf8');
  fs.writeFileSync(parserPath, good.replace('Some(42)); }', 'Some(43)); }'));
  const broken = cargoRun(P.crate, EXPECT.crateParser[0]);
  const batchFail = batchRun(P.crate);
  fs.writeFileSync(parserPath, good);
  const fixed = cargoRun(P.crate, EXPECT.crateParser[0]);
  const batchPass = batchRun(P.crate);
  check('counterfactual-broken-test', broken.exit === 101 && /^test parser::tests::parses_plain \.\.\. FAILED$/m.test(broken.stdout) && batchFail.verdict === 'FAIL' && batchFail.exitCode !== 0 && fixed.exit === 0 && batchPass.verdict === 'PASS' && batchPass.exitCode === 0,
    { brokenTargeted: { exit: broken.exit, failedLine: (/^test parser::tests::parses_plain \.\.\. FAILED$/m.exec(broken.stdout) || [null])[0] }, testBatchesWhileBroken: batchFail, restoredTargeted: { exit: fixed.exit, testsRan: fixed.ran }, testBatchesRestored: batchPass },
    'a deliberately wrong assertion makes the planned targeted command exit 101 naming the failing test and the installed test-batches runner return FAIL; restoring it gives exit 0 and PASS', 'cargo');

  // triage of a real cargo error (type error in parser.rs), crate and workspace; JS control keeps npm
  const realError = (proj, rel) => {
    const f = path.join(proj, rel); const src = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, src.replace('s.trim().parse().ok()', 's.trim()'));
    const r = sh('cargo', ['check', '--locked'], { cwd: proj, env: cargoEnv(), timeout: 600000 });
    fs.writeFileSync(f, src);
    const tail = r.stderr.split('\n').filter((l) => !/^\s*(Compiling|Checking|Finished|Blocking|Locking)\b/.test(l)).join('\n').trim();
    return { exit: r.exit, code: (/error\[(E\d+)\]/.exec(r.stderr) || [])[1] ?? null, location: (/--> (\S+?):\d+:\d+/.exec(r.stderr) || [])[1] ?? null, text: tail.slice(0, 1500) };
  };
  const tri = (proj, sig) => {
    const rt = helper(proj, 'triage.mjs', [sig]);
    const cli = ukitIn(proj, ['index', 'triage', sig]);
    return { runtimeSuspects: lineValue(rt.stdout, 'suspects'), runtimeTest: lineValue(rt.stdout, 'test'), cliTest: (/^\s*test: (.+)$/m.exec(cli.stdout) || [])[1]?.trim() ?? null, cliExit: cli.exit };
  };
  const eCrate = realError(P.crate, 'src/parser.rs');
  const eWs = realError(P.workspace, 'crates/core/src/parser.rs');
  const tCrate = tri(P.crate, eCrate.text);
  const tWs = tri(P.workspace, eWs.text);
  const tJs = tri(P.js, 'TypeError: rows.map is not a function\n    at buildReport (src/report.js:1:47)');
  check('triage-real-cargo-error', eCrate.exit === 101 && eCrate.code === 'E0308' && eCrate.location === 'src/parser.rs' && tCrate.runtimeSuspects?.startsWith('src/parser.rs') && tCrate.runtimeTest === EXPECT.triageCrate && tCrate.cliTest === EXPECT.triageCrate
    && eWs.exit === 101 && eWs.location === 'crates/core/src/parser.rs' && tWs.runtimeSuspects?.startsWith('crates/core/src/parser.rs') && tWs.runtimeTest === EXPECT.triageWorkspace && tWs.cliTest === EXPECT.triageWorkspace
    && /^npm test -- /.test(tJs.runtimeTest ?? '') && /^npm test -- /.test(tJs.cliTest ?? ''),
  { crate: { cargoCheck: { exit: eCrate.exit, code: eCrate.code, location: eCrate.location, firstLine: eCrate.text.split('\n')[0] }, ...tCrate }, workspace: { cargoCheck: { exit: eWs.exit, code: eWs.code, location: eWs.location }, ...tWs }, jsControl: tJs },
  'a real `cargo check` type error (E0308 in parser.rs) fed to the installed runtime triage and to `ukit index triage` puts parser.rs first and recommends the owning crate\'s planned cargo command (crate and workspace member); the JS control keeps npm test', 'cargo');
}

function batchRun(proj) {
  const r = helper(proj, 'test-batches.mjs', ['run', '--json'], cargoEnv());
  let j = null; try { j = JSON.parse(r.stdout); } catch { /* recorded */ }
  return { exit: r.exit, framework: j?.framework ?? null, verdict: j?.verdict ?? null, exitCode: j?.exitCode ?? null, counts: j?.counts ?? null, files: j ? Object.keys(j.fileResults || {}).sort() : null, failedIds: j?.failedIds ?? null };
}
function scenarioRunner(P) {
  const plan = (proj) => { const r = helper(proj, 'test-batches.mjs', ['plan', '--json']); let j = null; try { j = JSON.parse(r.stdout); } catch { /* recorded */ } return { exit: r.exit, framework: j?.framework ?? null, verdict: j?.verdict ?? null, error: j?.error ? cap(j.error, 120) : null, files: j ? (j.batches || []).flatMap((b) => b.files).sort() : null }; };
  const o = { crate: plan(P.crate), workspace: plan(P.workspace), js: plan(P.js) };
  const ok = o.crate.framework === 'cargo' && o.workspace.framework === 'cargo' && o.js.framework === null && o.js.verdict === 'INCOMPLETE' && o.js.exit === 2 && sameList(o.crate.files, ['src/lib.rs', 'tests/roundtrip.rs']) && sameList(o.workspace.files, ['crates/app/src/lib.rs', 'crates/core/src/lib.rs', 'crates/core/tests/api.rs', 'crates/util/src/lib.rs']) && o.workspace.files?.includes('crates/core/tests/api.rs');
  const run = CARGO ? batchRun(P.workspace) : null;
  check('test-runner-detect', ok && (!CARGO || (run.framework === 'cargo' && run.verdict === 'PASS' && run.exitCode === 0 && run.counts?.passed > 0 && run.counts?.failed === 0)), { plan: o, workspaceRun: run },
    'the installed test-batches runner detects cargo in the crate and the workspace (planning exactly their test-bearing files incl. integration tests) and does not claim cargo in the JS control (no vitest installed there, so it reports INCOMPLETE, exit 2); a real batched run of the workspace is PASS with zero failures');
}

// Expected libtest names for a planned workspace command (stated per crate/feature, not read from the output).
const expectedRan = (cmd) => (/--features fast/.test(cmd) ? EXPECT.ranCrateParserFast : / -p core-lib /.test(cmd) ? EXPECT.ranCrateParser : / -p app\b/.test(cmd) ? EXPECT.ranWsApp : / -p util\b/.test(cmd) ? EXPECT.ranWsUtil : null);

async function scenarioInputs() {
  const p = makeProject('p-inputs', WORKSPACE, { lockDirs: [] });
  const mod = await projectModule(p, 'verification-plan.mjs');
  const T = 'crates/core/src/parser.rs';
  const SIG = 'error[E0308]: mismatched types\n --> crates/core/src/parser.rs:1:60';
  // A real lockfile (cargo writes it on any build without --locked); a planted stand-in would make --locked fail.
  const relock = (why) => {
    if (!CARGO) { writeFiles(p, { 'Cargo.lock': 'version = 4\n' }); return null; }
    const r = step(`cargo generate-lockfile (p-inputs: ${why})`, sh('cargo', ['generate-lockfile', '--offline'], { cwd: p, env: cargoEnv() }), 'cargo');
    return r.exit;
  };
  const take = async (label) => {
    const plan = await mod.deriveVerificationPlan({ rootDir: p, intent: 'fix the parser bug', targetFile: T });
    const cargoPlan = await mod.deriveCargoCommands({ rootDir: p, targets: [T] });
    const cli = helper(p, 'verify-context.mjs', ['--root', '.', '--target', T, 'fix the parser bug']);
    const tri = helper(p, 'triage.mjs', [SIG]);
    // Each input state is routed as a fresh session: route-task's anti-loop rescue (by design) replaces `next` with
    // execute-current-milestone when the same no-write milestone repeats across routes, which is not a Rust signal.
    for (const f of ['skill-router-state.json', 'route-cache.json']) fs.rmSync(path.join(p, '.claude', 'ukit', f), { force: true });
    const route = routeSkills(p, 'fix the parser bug', ['--target', T]);
    const bp = helper(p, 'test-batches.mjs', ['plan', '--json']);
    let runner = null; try { runner = JSON.parse(bp.stdout).framework ?? null; } catch { /* recorded as null */ }
    const runs = CARGO ? cargoPlan.commands.map((c) => { const r = cargoRun(p, c); return { command: c, exit: r.exit, testsRan: r.ran, expectedRan: expectedRan(c) }; }) : null;
    return { label, inProcessPlan: plan.commands, cargoCommands: cargoPlan.commands, cliCommandsLine: lineValue(cli.stdout, 'commands'), triageTest: lineValue(tri.stdout, 'test'), routeFirstSkill: route.skills[0] ?? null, routeNext: route.next, runnerFramework: runner, runs };
  };
  const rows = [await take('base')];
  // the base runs (no --locked) let cargo write a lockfile; remove it so the lock input below is introduced on its own
  fs.rmSync(path.join(p, 'Cargo.lock'), { force: true });
  const lockExits = [relock('lock input')]; rows.push(await take('lock'));
  writeFiles(p, { 'crates/core/rust-toolchain.toml': '[toolchain]\nchannel = "stable"\n' }); rows.push(await take('toolchain'));
  writeFiles(p, { 'crates/util/Cargo.toml': '[package]\nname = "util"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\ncore-lib = { path = "../core" }\n' });
  lockExits.push(relock('util gained a path dependency')); rows.push(await take('newDependent'));
  writeFiles(p, { 'crates/core/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\nedition = "2021"\n' }); rows.push(await take('featureRemoved'));
  const bad = rows.filter((r) => !sameList(r.inProcessPlan, EXPECT.inputs[r.label]) || !sameList(r.cargoCommands, EXPECT.inputs[r.label]) || !cliShows({ commands: EXPECT.inputs[r.label], cliCommandsLine: r.cliCommandsLine }));
  const distinct = new Set(rows.map((r) => JSON.stringify(r.inProcessPlan))).size;
  check('inputs-reevaluated', bad.length === 0 && distinct === rows.length, { rows: rows.map(({ runs, ...r }) => r), mismatches: bad.map((r) => r.label), distinctPlans: distinct },
    'each material input change (root Cargo.lock added, crate rust-toolchain.toml added, util gains a path dependency on core-lib, feature `fast` removed from the manifest) changes the installed plan to the stated new command list in the same long-lived module instance and in a fresh CLI process; no step reuses the previous plan', 'import');
  if (!CARGO) { check('inputs-actionable', null, null, 'cargo not available on this machine', 'cargo'); return; }
  const actionable = rows.map((r) => ({
    label: r.label,
    allRunsPass: r.runs.length === EXPECT.inputs[r.label].length && r.runs.every((x) => x.exit === 0 && sameList(x.testsRan, x.expectedRan)),
    triageFollows: r.triageTest === EXPECT.inputs[r.label][0],
    routeFollows: r.routeFirstSkill === 'rust' && r.routeNext === EXPECT.inputs[r.label][0],
    runnerCargo: r.runnerFramework === 'cargo',
  }));
  check('inputs-actionable', lockExits.every((e) => e === 0) && actionable.every((a) => a.allRunsPass && a.triageFollows && a.routeFollows && a.runnerCargo),
    { lockfileGeneratedBy: 'cargo generate-lockfile --offline', lockExits, perInput: actionable, runs: rows.map((r) => ({ label: r.label, runs: r.runs })) },
    'after each input change real cargo executes every command of the re-evaluated list from the workspace root with exit 0 and exactly the expected tests (the lockfile is a real cargo lockfile, regenerated when a manifest dependency changes); the installed triage recommends the new first command for a real-shaped cargo error in parser.rs, route-task --target (a fresh routing session per input state) keeps the rust skill with the new first command as next step, and test-batches still detects cargo', 'cargo');
}

async function scenarioBin(P) {
  const plans = await plansOf(P.bin, ['src/bin/tool.rs']);
  const row = plans['src/bin/tool.rs'];
  const planOk = sameList(row.commands, EXPECT.binTool) && cliShows(row);
  if (!CARGO) { check('cargo-bin-target', null, plans, 'cargo not available on this machine', 'cargo'); return; }
  const run = cargoRun(P.bin, EXPECT.binTool[0]);
  const preFix = cargoRun(P.bin, EXPECT.binToolPreFixFilter);
  const strip = (r) => ({ command: r.command, exit: r.exit, testsRan: r.ran, filteredOut: Number((/(\d+) filtered out/.exec(r.stdout) || [])[1] ?? NaN) });
  check('cargo-bin-target', planOk && run.exit === 0 && sameList(run.ran, EXPECT.ranBinTool) && preFix.exit === 0 && preFix.ran.length === 0, { plan: plans, planned: strip(run), preFixFilterCounterfactual: strip(preFix) },
    'an edit to a src/bin target plans `--bin tool` (in-process and verify-context CLI) and real cargo runs the bin\'s own test; the pre-fix name-filter command `cargo test -p bc --locked tool` exits 0 while running no test at all (the false green the fix removes)', 'cargo');
}

function scenarioJsControl(P) {
  return plansOf(P.js, ['src/report.js']).then((j) => {
    const row = j['src/report.js'];
    check('js-control', sameList(row.commands, []) && sameList(row.fallback, ['npm test']) && row.cliCommandsLine === 'none', j, 'the JS control project gets no cargo command: no targeted command and only the package-manager fallback `npm test` (no Rust ownership is invented)', 'import');
  });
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

/**
 * Provenance of the candidate. HEAD is resolved ONCE to a pinned commit (other work may commit to this worktree while
 * the scenario runs); the package is packed from the tree extracted by `git archive <commit>` (tracked files of that
 * commit only: untracked files and uncommitted worktree changes are not packed). The extracted tree is hashed with
 * `git write-tree` and compared to <commit>^{tree}; any difference, an unknown commit or a failed archive makes it dirty.
 * Source comparison, fix ancestry and the version all read the same pinned commit. The worktree's own uncommitted/untracked files are
 * counted separately (they are excluded from the package, not part of the candidate).
 */
export function candidateGit(repo = REPO, { archived = true, packedTree = null, commit = 'HEAD' } = {}) {
  const g = (args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 60000 });
  const head = g(['rev-parse', `${commit}^{commit}`]);
  const headTree = g(['rev-parse', `${commit}^{tree}`]);
  const now = g(['rev-parse', 'HEAD']);
  const tracked = g(['status', '--porcelain', '--untracked-files=no']);
  const untracked = g(['status', '--porcelain', '--untracked-files=all']);
  const ok = head.status === 0 && headTree.status === 0 && tracked.status === 0 && untracked.status === 0;
  const count = (r) => r.stdout.split('\n').filter(Boolean).length;
  const treeOk = ok && archived && packedTree === headTree.stdout.trim();
  return {
    gitHead: ok ? head.stdout.trim() : null,
    headTree: ok ? headTree.stdout.trim() : null,
    packedTree,
    packedTreeEqualsHead: treeOk,
    dirty: !treeOk,
    worktreeHeadAtRecord: now.status === 0 ? now.stdout.trim() : null,
    packedTreeScope: 'git archive <pinned commit>: tracked files of that commit only; untracked files and uncommitted worktree changes are excluded from the package',
    worktreeTrackedChangesNotPacked: ok ? count(tracked) : null,
    worktreeUntrackedNotPacked: ok ? count(untracked) - count(tracked) : null,
  };
}

function buildRecord(archived, packedTree) {
  const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', `${LEDGER_ROW}.json`));
  const open = OPTS.openIds || openIdsOf(ledger);
  const cg = candidateGit(REPO, { archived, packedTree, commit: PIN });
  const items = buildItems(open, ITEM_MAP, DATA.checks).map((i) => (cg.dirty && i.verdict === 'proved' ? { ...i, verdict: 'not-proved', why: 'candidate was not packed from a clean committed tree or its git HEAD is unknown; provenance is not pinned' } : i));
  const shaOf = Object.fromEntries((ledger?.requirements || []).map((r) => [String(r.id), r.textSha]));
  const repoPkg = JSON.parse(sh('git', ['show', `${PIN}:package.json`], { cwd: REPO }).stdout || '{}');
  const checks = DATA.order.map((id) => DATA.checks[id]);
  return {
    kind: KIND,
    scenarioFamily: 'S35 rust',
    version: repoPkg.version,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    toolchain: CARGO,
    candidate: { ...cg, packed: OPTS.packedFrom, integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}`, installedInto: 'isolated npm prefix + isolated HOME' },
    layout: { isolatedHome: '$W/home', realHome: 'not read or written for ~/.ukit or ~/.claude: HOME, the npm prefix/cache and CARGO_HOME point inside $W (rustup toolchains are read via RUSTUP_HOME)', projects: fs.readdirSync(W).filter((d) => d.startsWith('p-')).sort() },
    ledger: { row: LEDGER_ROW, openRequirements: open.length },
    checks: checks.map((c) => ({ id: c.id, ok: c.ok, mode: c.mode, why: c.why, observed: c.observed })),
    timings: DATA.timings,
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item.split(':')[1]] || null })),
    totals: { checks: checks.length, passed: checks.filter((c) => c.ok === true).length, findings: checks.filter((c) => c.mode === 'finding').length, proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  const realRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's35-'));
  W = fs.realpathSync(realRoot);
  HOME = path.join(W, 'home'); PREFIX = path.join(W, 'prefix'); NPM_CACHE = path.join(W, 'npm-cache');
  for (const d of [HOME, PREFIX, NPM_CACHE, path.join(W, 'cargo-home')]) fs.mkdirSync(d, { recursive: true });
  // Pin the candidate once: other work may commit to this worktree while the scenario runs.
  const pin = spawnSync('git', ['rev-parse', 'HEAD^{commit}'], { cwd: REPO, encoding: 'utf8' });
  if (pin.status !== 0) throw new Error('cannot resolve HEAD');
  PIN = pin.stdout.trim();
  let archived = false; let packedTree = null;
  try {
    if (!OPTS.tarball) {
      // Pack the pinned commit, not the worktree: other work's uncommitted files must not enter the candidate.
      const src = path.join(W, 'candidate-src'); fs.mkdirSync(src, { recursive: true });
      const ar = sh('sh', ['-c', 'git -C "$1" archive --format=tar "$3" | tar -x -C "$2"', 'archive', REPO, src, PIN], { timeout: 300000 });
      if (ar.exit !== 0) throw new Error(`git archive failed: ${cap(ar.out, 300)}`);
      archived = true;
      const dest = path.join(W, 'pack'); fs.mkdirSync(dest, { recursive: true });
      const r = sh('npm', ['pack', src, '--pack-destination', dest, '--silent'], { cwd: dest, env: baseEnv(), timeout: 300000 });
      const f = fs.readdirSync(dest).find((x) => x.endsWith('.tgz'));
      if (r.exit !== 0 || !f) throw new Error(`npm pack failed: ${cap(r.out, 300)}`);
      OPTS.tarball = path.join(dest, f);
      OPTS.packedFrom = 'npm pack of the tree extracted by `git archive <pinned commit>`';
      // Hash the packed tree (after packing, so the throwaway .git never enters the tarball) to compare with <commit>^{tree}.
      const wt = sh('sh', ['-c', 'cd "$1" && git init -q && git -c core.autocrlf=false -c core.safecrlf=false add -f -- . && git write-tree', 'tree', src], { timeout: 300000 });
      packedTree = wt.exit === 0 ? wt.stdout.trim().split('\n').pop() : null;
    } else OPTS.packedFrom = 'caller-supplied tarball (provenance not pinned)';
    const inst = step('npm install -g <candidate tarball>', sh('npm', ['install', '-g', '--prefix', PREFIX, OPTS.tarball, '--no-audit', '--no-fund'], { env: baseEnv(), timeout: 300000 }));
    if (inst.exit !== 0) throw new Error(`npm install -g failed: ${cap(inst.out, 300)}`);
    const cv = spawnSync('cargo', ['--version'], { encoding: 'utf8', timeout: 60000, env: cargoEnv() });
    const rv = spawnSync('rustc', ['--version'], { encoding: 'utf8', timeout: 60000, env: cargoEnv() });
    CARGO = cv.status === 0 ? { cargo: cv.stdout.trim(), rustc: rv.stdout.trim() } : null;
    const P = {
      crate: makeProject('p-crate', CRATE, { lockDirs: [''] }),
      workspace: makeProject('p-workspace', WORKSPACE, { lockDirs: [''] }),
      mixed: makeProject('p-mixed', MIXED, { lockDirs: ['native'] }),
      js: makeProject('p-js', JS),
      bin: makeProject('p-bin', BIN, { lockDirs: [''] }),
    };
    scenarioProvenance(P.crate);
    await scenarioDetection(P);
    scenarioIndex(P);
    await scenarioPlans(P);
    await scenarioJsControl(P);
    // cargo runs first on cold target dirs so the compile-scope observations are not masked by an earlier build.
    scenarioCargo(P);
    await scenarioBin(P);
    scenarioRunner(P);
    await scenarioInputs();
    DATA.limits.push(
      'Observations are "cli" (installed CLI/helper process), "replay" (hook payload piped to the installed hook command), "import" (installed project module called in-process) or "cargo" (real cargo process): no live Claude Code, Codex or omp model turn.',
      'omp was not exercised: its skill loading from .claude/skills (claude provider) is not observed; Codex is covered by the route-task --adapter codex CLI and the .codex/skills symlink only.',
      'macOS only, one Node version, one Rust toolchain; cargo ran offline with an isolated CARGO_HOME but read the machine\'s rustup toolchain (RUSTUP_HOME); fixtures have no crates.io dependencies.',
      'Fresh install of the candidate only; the `ukit update` path from a predecessor was not run.',
      'Timings (elapsedMs per cargo command, cold then warm) are recorded but there is no baseline or latency target, so no "quick"/"faster" claim is made; no profiling or native/prebuilt artifact was exercised.',
      'Fixtures carry a `/target` .gitignore as `cargo new` creates; `ukit install` itself does not add /target to .gitignore, and without it the index/project-intel would include target/ files (observed during preparation, not fixed).',
      'Rust `mod` declarations are not indexed as symbols (finding check S35.index-mod-symbols); module files and their items are.',
      'The rust prompt signal for a named `.rs` file is a file-token rule (no host label, URL segment or bare docs.rs); it is not gated on Rust evidence in the project, so a prompt naming e.g. `src/x.rs` in a non-Rust project still adds the rust skill.',
      'Dependents are selected one level deep (direct path dependents); transitive dependents and a broken-dependent counterfactual were not exercised.',
    );
    const record = buildRecord(archived, packedTree);
    const clean = redactDeep(record, { root: W, realHome: os.homedir() });
    const text = JSON.stringify(clean);
    const leaked = scanForLeaks({ record: text }, { ...NEEDLES, workRoot: W, realHome: os.homedir() });
    if (leaked.length) throw new Error(`record would leak: ${JSON.stringify(leaked)}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-16-rust-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true && DATA.checks[id].mode !== 'finding');
    console.log(`S35 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else fs.rmSync(W, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); process.exit(2); });

// @test-size small — shared read-only + fixture helpers for the b36 lane-2 driving tests
// (index discovery + safe-patch behaviour pins). Vitest-free by design (plain Errors, the
// b35 lane2-helpers.mjs shape): assertions throw in-run as test failures.
//
// Lane 2 pool (b36 pool-plan.md §Lane 2, 18 rows — every row's sentence sha16 re-verified
// against docs/release/v5-trace/V5-18.json at write time):
//   V5-18:041 · 045 · 052 · 059 · 068 · 132 · 141 · 158 · 171 · 173 · 176 · 181 · 189 ·
//   192 · 200 · 201 · 203 · 221 (all partial in the current ledger, gap shape
//   "Implement directive …: no test pins this exact behaviour; related index/safe-patch
//   tests do not cover it").
//
// The real driving entry points this lane drives (pool-plan §Lane 2 header):
//   src/index/buildIndex.js + src/index/queryIndex.js (thin adapters over the single
//     implementation template_project/.claude/ukit/index/lib/index-core.mjs),
//   src/index/resolveContext.js, src/index/routeCatalog.js / routeResolver.js,
//   src/native/prebuilds.js (+ the installed loader template_project/.claude/ukit/index/lib/native.mjs),
//   the safe-patch helper (template_project/.claude/ukit/index/safe-patch.mjs — the file the
//     install pipeline ships as `<project>/.claude/ukit/index/safe-patch.mjs`),
//   npm pack → isolated `npm i -g` → real `ukit install` → the installed consumer runtime,
//   scripts/install/sync-installed-mirror.mjs (the template-sync component-regeneration owner),
//   and the shipped comparator harness scripts/bench/speed-compare.mjs for the measured rows.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const LEDGER_WS = 'V5-18';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// The 18 lane-2 master sentences, byte-exact (pool-plan §Lane 2, `\|` already unescaped).
// Identity is asserted per row in-test: sha16(sentence) prefix === the row's ledger textSha.
export const SENTENCES = {
  '041': '[Implement Discovery and production callers] Establish the current implementation and expected effect of existing source CLI, managed Skill, and parser tools.',
  '045': 'Measure retrieval and repeated read cost before rewriting.',
  '052': 'Scope discovery and production callers to the smallest actual code or configuration change that fulfills its acceptance contract.',
  '059': 'Keep legitimate custom settings and ownership protections effective along existing source CLI, managed Skill, and parser tools.',
  '068': 'Keep the owner of worktree and snapshot identity responsible for canonical state and permit other roles to contribute scoped evidence.',
  '132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps deterministic editing preconditions.',
  '141': '[Implement Concurrent reads and writes] Establish the current implementation and expected effect of snapshot boundaries, writer ownership, and invalidation.',
  '158': 'Reuse findings from unchanged evidence when they already establish the real behavior of snapshot boundaries, writer ownership, and invalidation.',
  '171': 'Use the repository’s real schema and entry points for measured Rust inspector choice where their semantics are sufficient.',
  '173': 'Reassess the chosen change for measured Rust inspector choice if it expands affected callers, supported behavior, or owner authority.',
  '176': 'Keep enough exact evidence for another authorized session to continue measured Rust inspector choice from current state.',
  '181': '[Implement Scope, recovery, and preservation] Establish the current implementation and expected effect of partial edits, diagnostics, and ownership.',
  '189': 'Retain explicit requirement and scope references while changing partial edits, diagnostics, and ownership.',
  '192': 'Identify dependencies that must be resolved before partial edits, diagnostics, and ownership can safely perform the intended effect.',
  '200': 'Specify how partial edits, diagnostics, and ownership hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '201': '[Implement Installed and updated entry behavior] Establish the current implementation and expected effect of package, managed Skill, and actual consumer.',
  '203': 'Regenerate package components through existing owners.',
  '221': '[Implement Final fidelity and speed report] Establish the current implementation and expected effect of actual verified lookup, edit scope, and metrics.',
};

// Real driving entry points (all files must exist in the worktree — asserted once below).
export const INDEX_BUILD_ENTRY = 'src/index/buildIndex.js';
export const INDEX_QUERY_ENTRY = 'src/index/queryIndex.js';
export const RESOLVE_CONTEXT_ENTRY = 'src/index/resolveContext.js';
export const ROUTE_CATALOG_ENTRY = 'src/index/routeCatalog.js';
export const ROUTE_RESOLVER_ENTRY = 'src/index/routeResolver.js';
export const PREBUILDS_ENTRY = 'src/native/prebuilds.js';
export const SAFE_PATCH_ENTRY = 'template_project/.claude/ukit/index/safe-patch.mjs';
export const INDEX_CORE_ENTRY = 'template_project/.claude/ukit/index/lib/index-core.mjs';
export const NATIVE_LOADER_ENTRY = 'template_project/.claude/ukit/index/lib/native.mjs';
export const MIRROR_SYNC_ENTRY = 'scripts/install/sync-installed-mirror.mjs';
export const SPEED_COMPARE_ENTRY = 'scripts/bench/speed-compare.mjs';

// Flip-safe gap tie: the fragment of EVERY lane-2 row's own recorded gap text that names the
// proof shape this lane records. Asserted only while the row is partial; a flipped row carries
// its tie in the auditor-gated closure record instead (b34 expectGapTie pattern).
export const GAP_TIE_FRAGMENT = 'no test pins this exact behaviour';

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === String(id));
  if (!req) throw new Error(`ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(exact master sentence) 16-hex
// prefix === the row's ledger textSha, plus the flip-safe gap tie while the row is partial.
export const expectRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const got = sha16(SENTENCES[String(id)]);
  if (got !== row.textSha) throw new Error(`${ws}:${id} sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP_TIE_FRAGMENT)) throw new Error(`${ws}:${id} partial gap no longer names the unpinned behaviour (${GAP_TIE_FRAGMENT})`);
  } else if (row.status !== 'done') {
    throw new Error(`${ws}:${id} unexpected ledger status ${row.status}`);
  }
  return row;
};

// The it() title contract: byte-contains the `[V5-18:NNN]` item id prefix AND the exact master
// sentence (asserted against vitest's current test name by the driving tests).
export const rowTitle = (id, suffix) => `[V5-18:${id}] "${SENTENCES[id]}"${suffix ? ` — ${suffix}` : ''}`;

// Temp-dir fixture helper with teardown (testing-quality: every fixture releases what it builds).
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    teardown: () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); },
  };
};

// The small fixture project every index/safe-patch drive runs over (never the worktree itself —
// all writes land in os.tmpdir and are torn down by the caller).
export const FIXTURE_FILES = {
  'src/util/math.js': 'export function addAnswer(a, b) {\n  return a + b + 41;\n}\nexport function mulAnswer(a, b) {\n  return a * b;\n}\n',
  'src/util/string.js': 'export function shout(text) {\n  return String(text).toUpperCase();\n}\n',
  'src/app/main.js': 'import { addAnswer } from "../util/math.js";\nimport { shout } from "../util/string.js";\n\nexport function run() {\n  return shout(`sum ${addAnswer(1, 2)}`);\n}\n',
  'tests/util/math.test.js': 'import { test, expect } from "vitest";\nimport { addAnswer } from "../src/util/math.js";\n\ntest("add", () => {\n  expect(addAnswer(1, 2)).toBe(44);\n});\n',
  'README.md': '# b36 lane2 fixture\n',
};
export const EDIT_TARGET = 'src/app/main.js';
export const EDIT_ANCHOR = 'export function run';
export const EDIT_OLD = 'return shout(`sum ${addAnswer(1, 2)}`);';
export const EDIT_NEW = 'return shout(`sum2 ${addAnswer(1, 2)}`);';

export const writeFixtureFiles = (root, extra = {}) => {
  for (const [rel, content] of Object.entries({ ...FIXTURE_FILES, ...extra })) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return Object.keys({ ...FIXTURE_FILES, ...extra });
};

// A disposable git repo fixture (real git init + commit; the worktree row adds a linked worktree).
export const makeGitFixture = (base, name, extra = {}) => {
  const root = path.join(base, name);
  fs.mkdirSync(root, { recursive: true });
  writeFixtureFiles(root, extra);
  const git = (args) => {
    const r = spawnSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', ...args], { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
    return r.stdout?.trim();
  };
  git(['init', '-q', '-b', 'main', '.']);
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  return { root, git };
};

// Every file a fixture root gained, relative to it (scoped-write assertions).
export const walkFiles = (dir) => {
  const acc = [];
  const walk = (cur) => {
    for (const d of fs.readdirSync(cur, { withFileTypes: true })) {
      const p = path.join(cur, d.name);
      if (d.isDirectory()) walk(p);
      else acc.push(path.relative(dir, p).split(path.sep).join('/'));
    }
  };
  walk(dir);
  return acc.sort();
};

export const metaArtifact = (root) => JSON.parse(fs.readFileSync(path.join(root, '.cache/index/meta.json'), 'utf8'));

// A real child-process index build over an arbitrary root (per-build resource isolation for the
// measured rows; the child imports the REAL installed-template index-core implementation).
const childDriverSource = (indexCoreUrl) => `
(async () => {
  const mod = await import(${JSON.stringify(indexCoreUrl)});
  const root = process.env.B36_ROOT;
  const args = { rootDir: root, deadlineMs: 180000 };
  if (process.env.B36_CHANGED) args.changedFiles = [process.env.B36_CHANGED];
  const t0 = performance.now();
  const s = await mod.buildCodeIndex(args);
  const ru = process.resourceUsage();
  process.stdout.write(JSON.stringify({ childElapsedMs: performance.now() - t0, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 }, summary: { mode: s.mode, fileCount: s.fileCount, symbolCount: s.symbolCount, importCount: s.importCount, parsedCodeFileCount: s.parsedCodeFileCount, reusedCodeFileCount: s.reusedCodeFileCount, reuseBasis: s.reuseBasis ?? null } }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

export const indexCoreUrl = () => new URL(`../../../${INDEX_CORE_ENTRY}`, import.meta.url).href;

export const runIndexBuildChild = (root, { changedFiles = null } = {}) => {
  const env = { ...process.env, B36_ROOT: root };
  if (changedFiles) env.B36_CHANGED = changedFiles;
  const r = spawnSync(process.execPath, ['-e', childDriverSource(indexCoreUrl())], { cwd: ROOT, env, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout) throw new Error(`the index build child failed (${r.status}): ${String(r.stderr || r.stdout).slice(-400)}`);
  const out = JSON.parse(r.stdout);
  if (!out?.summary) throw new Error('the index build child recorded no summary');
  return out;
};

// The shipped comparator harness (the measured rows record through it, never with hardcoded ms).
export { baselineRecord, captureResource, comparisonRecord, comparisonRow, fairComparison, repeatedWorkClaim, repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim } from '../../../scripts/bench/speed-compare.mjs';

// The real host identity a measured record binds (structural fields only).
export const hostIdentity = () => ({ platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length });
export const gitCommitOf = () => execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// A native-prebuilds fixture package: one real (content-bearing) target binary with a valid
// checksum manifest, exactly the layout `npm pack` ships under prebuilds/.
export const makePrebuildFixture = (base, { key = `${process.platform}-${process.arch}`, protocol = 1, shaOverride = null } = {}) => {
  const packageRoot = path.join(base, 'package');
  const projectRoot = path.join(base, 'project');
  fs.mkdirSync(path.join(packageRoot, 'prebuilds', key), { recursive: true });
  fs.mkdirSync(projectRoot, { recursive: true });
  const bytes = Buffer.from(`ukit-native b36 probe payload for ${key}`);
  const bin = path.join(packageRoot, 'prebuilds', key, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  fs.writeFileSync(bin, bytes);
  const sha = shaOverride ?? createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(path.join(packageRoot, 'prebuilds/manifest.json'), JSON.stringify({ protocol, version: '0.0.0-b36-probe', targets: { [key]: { sha256: sha, size: bytes.length } } }, null, 2));
  return { packageRoot, projectRoot, bin, sha, manifestPath: path.join(packageRoot, 'prebuilds/manifest.json') };
};

// ---------------------------------------------------------------------------
// Installed-consumer harness (pool-plan risk note 2: the b35 lane-4 pattern — npm pack →
// installed copy in a temp dir → real entry points; no real registry involved). npm pack ONCE
// per worker, `npm i -g` the real tarball into an isolated npm prefix with an isolated HOME,
// then a real `ukit install` into a disposable consumer project.
// ---------------------------------------------------------------------------
let installCtx = null;
let installPromise = null;

const buildInstall = () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b36-l2-inst-')));
  const packDir = path.join(base, 'pack');
  fs.mkdirSync(packDir);
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 600_000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  if (!fs.existsSync(tgz)) throw new Error(`npm pack produced no tarball: ${out}`);
  const prefix = path.join(base, 'prefix');
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  const inst = spawnSync('npm', ['i', '-g', tgz, '--prefix', prefix, '--no-audit', '--no-fund'], { encoding: 'utf8', timeout: 600_000, env: { ...process.env, HOME: home } });
  if (inst.status !== 0) throw new Error(`the isolated global install failed: ${inst.stderr || inst.stdout}`);
  const bin = path.join(prefix, 'bin', 'ukit');
  const installedPackageJson = path.join(prefix, 'lib', 'node_modules', '@ngockhoale', 'ukit', 'package.json');
  if (!fs.existsSync(bin)) throw new Error(`the installed ukit binary is missing: ${bin}`);
  return { base, packDir, tgz, prefix, home, bin, installedPackageJson, tarballName: path.basename(tgz) };
};

export const ensureInstalled = () => {
  installPromise ??= Promise.resolve().then(() => { installCtx = buildInstall(); return installCtx; });
  return installPromise;
};

export const disposeInstalled = () => {
  if (installCtx?.base) fs.rmSync(installCtx.base, { recursive: true, force: true });
  installCtx = null;
  installPromise = null;
};

// A disposable consumer project under the installed-harness base + the real `ukit install` into it.
export const makeConsumerProject = (ctx, name) => {
  const root = path.join(ctx.base, name);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'README.md'), `# ${name} consumer fixture\n`);
  const git = (args) => {
    const r = spawnSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=T', ...args], { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
    return r.stdout?.trim();
  };
  git(['init', '-q', '-b', 'main', '.']);
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  const run = spawnSync(ctx.bin, ['install'], { cwd: root, encoding: 'utf8', timeout: 600_000, env: { ...process.env, HOME: ctx.home } });
  if (run.status !== 0) throw new Error(`the real installed ukit install failed (${run.status}): ${run.stderr || run.stdout}`);
  return { root, git, run };
};

// The tracked-repo tree copy for the mirror-sync fixture drive (the b33/b34 generation pattern),
// plus the one runtime dependency the sync owner's own imports need inside the fixture.
export const copyTrackedRepo = (dest) => {
  fs.mkdirSync(dest, { recursive: true });
  const rels = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT }).toString().split('\0').filter(Boolean);
  let copied = 0;
  for (const rel of rels) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(dest, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    copied += 1;
  }
  fs.cpSync(path.join(ROOT, 'node_modules/yaml'), path.join(dest, 'node_modules/yaml'), { recursive: true });
  return { copied, tracked: rels.length };
};

// The entry-point existence contract: every real entry point this lane drives is present.
export const expectEntryPoints = () => {
  for (const rel of [INDEX_BUILD_ENTRY, INDEX_QUERY_ENTRY, RESOLVE_CONTEXT_ENTRY, ROUTE_CATALOG_ENTRY, ROUTE_RESOLVER_ENTRY, PREBUILDS_ENTRY, SAFE_PATCH_ENTRY, INDEX_CORE_ENTRY, NATIVE_LOADER_ENTRY, MIRROR_SYNC_ENTRY, SPEED_COMPARE_ENTRY, TRACE_DIR, `${TRACE_DIR}/${LEDGER_WS}.json`]) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`the lane's real entry point is missing: ${rel}`);
  }
  return true;
};

export const pathOf = (rel) => path.join(ROOT, rel);
export { fileURLToPath };

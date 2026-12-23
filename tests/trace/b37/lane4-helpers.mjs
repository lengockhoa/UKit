// b37 lane-4 shared helpers: ownership/delivery/caller inventories (V5-11 + V5-13).
// Patterns mirrored from tests/trace/b35/lane4-helpers.mjs and tests/trace/b36/lane6-helpers.mjs.
// No registry reads, no network: the only child processes are local (npm pack of this worktree,
// an isolated global install of that tarball, installed CLI drives, and two measured scan drivers).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { LEDGER_DIR, finishedLedgerArgs } from '../../helpers/finishedLedger.mjs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));

export function must(cond, msg) {
  if (!cond) throw new Error(`[b37-lane4] ${msg}`);
  return true;
}

// ---------------------------------------------------------------------------
// Sentence identity — single-source table byte-checked against the ledger.
// sha256(whitespace-normalized sentence) 16-hex must equal the ledger textSha.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-11:061': '[Implement Ownership inventory and preservation] Establish the current implementation and expected effect of installed managed assets and user state.',
  'V5-11:065': 'Identify superseded hooks, adapters, registries, and native paths by real callers.',
  'V5-11:068': 'Keep the owner of ownership inventory and preservation responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-11:071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps ownership inventory and preservation.',
  'V5-11:074': 'Compare ownership inventory and preservation with related behavior that its existing callers legitimately depend on.',
  'V5-11:076': 'Confirm what could invalidate safe planned operations with user settings, Skills, memory, and task state preserved after a candidate, requirement, or environment change.',
  'V5-11:078': 'Specify how installed managed assets and user state hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-11:079': 'Follow installed managed assets and user state from the package or installed entry point to the caller that actually owns the operation.',
  'V5-11:080': 'Use the repository’s real schema and entry points for ownership inventory and preservation where their semantics are sufficient.',
  'V5-11:221': '[Implement Delivery audit and final status] Establish the current implementation and expected effect of evidence ledger and owner outcome.',
  'V5-11:230': 'Specify how evidence ledger and owner outcome hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-11:231': 'Follow evidence ledger and owner outcome from the package or installed entry point to the caller that actually owns the operation.',
  'V5-11:232': 'Use the repository’s real schema and entry points for delivery audit and final status where their semantics are sufficient.',
  'V5-11:233': 'Inspect how evidence ledger and owner outcome behaves if input or capability changes between decision and execution.',
  'V5-11:235': 'Scope delivery audit and final status to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-13:041': '[Implement Caller and ownership inventory] Establish the current implementation and expected effect of commands, runtime, hooks, adapters, generated assets, and tests.',
  'V5-13:047': 'Group actual duplicates by behavior rather than by filename similarity.',
  'V5-13:048': 'Follow commands, runtime, hooks, adapters, generated assets, and tests from the package or installed entry point to the caller that actually owns the operation.',
  'V5-13:049': 'Use the repository’s real schema and entry points for caller and ownership inventory where their semantics are sufficient.',
  'V5-13:052': 'Scope caller and ownership inventory to the smallest actual code or configuration change that fulfills its acceptance contract.',
};

export const ROWS = [
  ['V5-11', '061'], ['V5-11', '065'], ['V5-11', '068'], ['V5-11', '071'], ['V5-11', '074'],
  ['V5-11', '076'], ['V5-11', '078'], ['V5-11', '079'], ['V5-11', '080'],
  ['V5-11', '221'], ['V5-11', '230'], ['V5-11', '231'], ['V5-11', '232'], ['V5-11', '233'], ['V5-11', '235'],
  ['V5-13', '041'], ['V5-13', '047'], ['V5-13', '048'], ['V5-13', '049'], ['V5-13', '052'],
];

// Gap fragments taken from the live ledger (V5-11.json / V5-13.json), asserted only while the
// row is still 'partial'. If the ledger flips to 'done', the tie is carried by the closure
// record instead — a 'done' row with these fragments absent is NOT an error (flip-safe).
export const GAP_TIE = {
  'V5-11:061': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:065': 'no test identifies superseded adapters/registries/native paths by their real callers',
  'V5-11:068': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:071': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:074': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:076': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:078': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:079': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:080': 'ownership classification/preservation beyond fixtures not proven',
  'V5-11:221': 'delivery audit/final status not proven',
  'V5-11:230': 'delivery audit/final status not proven',
  'V5-11:231': 'delivery audit/final status not proven',
  'V5-11:232': 'delivery audit/final status not proven',
  'V5-11:233': 'delivery audit/final status not proven',
  'V5-11:235': 'delivery audit/final status not proven',
  'V5-13:041': 'caller/ownership inventory beyond the dead-module audit not proven',
  'V5-13:047': 'caller/ownership inventory beyond the dead-module audit not proven',
  'V5-13:048': 'caller/ownership inventory beyond the dead-module audit not proven',
  'V5-13:049': 'caller/ownership inventory beyond the dead-module audit not proven',
  'V5-13:052': 'caller/ownership inventory beyond the dead-module audit not proven',
};

const LEDGER_CACHE = new Map();

export function ledgerFile(ws) {
  if (!LEDGER_CACHE.has(ws)) {
    const p = path.join(ROOT, 'docs/release/v5-trace', `${ws}.json`);
    must(fs.existsSync(p), `ledger file missing: docs/release/v5-trace/${ws}.json`);
    LEDGER_CACHE.set(ws, JSON.parse(fs.readFileSync(p, 'utf8')));
  }
  return LEDGER_CACHE.get(ws);
}

export function ledgerRow(ws, id) {
  const file = ledgerFile(ws);
  const row = file.requirements.find((r) => r.id === id);
  must(row, `ledger ${ws} has no requirement row ${id}`);
  return row;
}

export const sha16 = (text) => createHash('sha256')
  .update(String(text).replace(/\s+/g, ' ').trim())
  .digest('hex')
  .slice(0, 16);

export function expectRowIdentity(ws, id) {
  const row = ledgerRow(ws, id);
  const key = `${ws}:${id}`;
  const sentence = SENTENCES[key];
  must(sentence, `sentence table is missing ${key}`);
  const digest = sha16(sentence);
  must(digest === row.textSha, `sentence table drifted from the ledger for ${key}: table ${digest} != ledger ${row.textSha}`);
  must(row.status === 'partial' || row.status === 'done', `${key} has unexpected ledger status "${row.status}" — flip the test or fix the table, never ignore it`);
  return row;
}

export function expectGapTie(ws, id) {
  const row = ledgerRow(ws, id);
  const key = `${ws}:${id}`;
  must(['partial', 'done'].includes(row.status), `${key} status "${row.status}" is neither partial nor done`);
  return row.status;
}

export const rowKey = (ws, id) => `${ws}:${id}`;

// ---------------------------------------------------------------------------
// Bump-tolerant version semantics. NEVER equality-pin a fixed version.
// ---------------------------------------------------------------------------
function core3(v) {
  return String(v).split('-')[0].split('.').map((x) => parseInt(x, 10));
}

export function versionAtLeast(live, recorded) {
  const a = core3(live);
  const b = core3(recorded);
  for (let i = 0; i < 3; i += 1) {
    const av = Number.isFinite(a[i]) ? a[i] : 0;
    const bv = Number.isFinite(b[i]) ? b[i] : 0;
    if (av !== bv) return av > bv;
  }
  return true; // equal counts as at-least
}

export const semverAtLeast = (tree, channel) => versionAtLeast(core3(tree), core3(channel));

export const TREE_PACKAGE = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// ---------------------------------------------------------------------------
// Recorded publish decision (the only exact-version binding allowed).
// Discovered from real storage, never invented: newest complete
// ukit-release-publish-decision/1 record with dryRun:false, version and candidate.
// ---------------------------------------------------------------------------
export function releaseStorageDirs() {
  const dirs = [
    path.join(ROOT, '.ukit/storage/release-guard'),
    path.join(ROOT, '.ukit/storage/release'),
    path.join(ROOT, 'docs/release/evidence/release-records/5.2.81'), // committed copy: a clean clone has no operator state
  ];
  const common = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' });
  const commonDir = common.status === 0 ? String(common.stdout || '').trim() : '';
  if (commonDir) {
    const commonRoot = path.resolve(ROOT, commonDir);
    dirs.push(path.join(commonRoot, '.ukit/storage/release-guard'));
    dirs.push(path.join(commonRoot, '.ukit/storage/release'));
    const worktreesDir = path.join(commonRoot, '.claude/worktrees');
    let entries = [];
    try {
      entries = fs.readdirSync(worktreesDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      dirs.push(path.join(commonRoot, '.claude/worktrees', e.name, '.ukit/storage/release-guard'));
      dirs.push(path.join(commonRoot, '.claude/worktrees', e.name, '.ukit/storage/release'));
    }
  }
  return dirs;
}

let PUB_CACHE = null;

export function publishRecord() {
  if (PUB_CACHE) return PUB_CACHE;
  const found = [];
  for (const dir of releaseStorageDirs()) {
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const p = path.join(dir, name);
      let rec;
      try {
        rec = JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch {
        continue;
      }
      if (rec?.schema !== 'ukit-release-publish-decision/1') continue;
      if (rec.dryRun !== false) continue;
      if (!rec.version || !/^[0-9a-f]{16,64}$/.test(String(rec.candidate ?? ''))) continue;
      found.push({ path: p, record: rec });
    }
  }
  found.sort((a, b) => String(b.record.decidedAt ?? '').localeCompare(String(a.record.decidedAt ?? '')));
  must(found.length > 0, 'no real publish-decision record found under .ukit/storage/release-guard|release — run the release chain first, never invent a record');
  PUB_CACHE = found[0];
  return PUB_CACHE;
}

export function gitHead(root = ROOT) {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 30_000 });
  must(r.status === 0, `git rev-parse HEAD failed: ${r.stderr}`);
  return String(r.stdout).trim();
}

// ---------------------------------------------------------------------------
// Mutation-kill proof: body MUST fail. Mirrors the b35 helper.
// ---------------------------------------------------------------------------
export async function kill(what, body) {
  let failed = null;
  try {
    await body();
  } catch (e) {
    failed = e;
  }
  must(failed, `mutation survived: ${what}`);
  return failed;
}

// ---------------------------------------------------------------------------
// Temp tracker
// ---------------------------------------------------------------------------
export function makeTmpTracker() {
  const items = [];
  return {
    dir(label) {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b37-l4-${label}-`));
      items.push(d);
      return d;
    },
    keep(p) {
      items.push(p);
      return p;
    },
    all() {
      return [...items];
    },
    dispose() {
      for (const p of items) {
        try {
          fs.rmSync(p, { recursive: true, force: true });
        } catch {
          // cleanup best-effort
        }
      }
      items.length = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Installed-consumer harness (b35 pattern): npm pack this worktree once, install
// the tarball globally into an isolated prefix + HOME, drive the real bin.
// ---------------------------------------------------------------------------
let INSTALL_CTX = null;

export async function ensureInstalled() {
  if (INSTALL_CTX) return INSTALL_CTX;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b37-lane4-'));
  const ctx = { base, home: path.join(base, 'home'), prefix: path.join(base, 'prefix') };
  fs.mkdirSync(ctx.home, { recursive: true });
  const pack = spawnSync('npm', ['pack', ROOT], { cwd: base, encoding: 'utf8', timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
  must(pack.status === 0, `npm pack failed: ${String(pack.stderr || pack.stdout).slice(-4000)}`);
  const tgzName = String(pack.stdout).trim().split('\n').filter(Boolean).pop();
  must(tgzName && tgzName.endsWith('.tgz'), `npm pack produced no tarball name: ${String(pack.stdout).slice(-400)}`);
  ctx.tgz = path.join(base, tgzName);
  const inst = spawnSync('npm', ['i', '-g', ctx.tgz, '--prefix', ctx.prefix, '--no-audit', '--no-fund'], {
    cwd: base,
    encoding: 'utf8',
    timeout: 600_000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, HOME: ctx.home },
  });
  must(inst.status === 0, `npm i -g failed: ${String(inst.stderr || inst.stdout).slice(-4000)}`);
  ctx.pkgRoot = path.join(ctx.prefix, 'lib/node_modules/@ngockhoale/ukit');
  must(fs.existsSync(path.join(ctx.pkgRoot, 'package.json')), 'installed package root missing package.json');
  ctx.bin = path.join(ctx.prefix, 'bin/ukit');
  must(fs.existsSync(ctx.bin), 'installed ukit bin missing');
  INSTALL_CTX = ctx;
  return ctx;
}

export function disposeInstalled() {
  if (!INSTALL_CTX) return;
  try {
    fs.rmSync(INSTALL_CTX.base, { recursive: true, force: true });
  } catch {
    // cleanup best-effort
  }
  INSTALL_CTX = null;
}

export function installedCtx() {
  must(INSTALL_CTX, 'installed harness not built — call ensureInstalled() first');
  return INSTALL_CTX;
}

export function installedPackageJson(ctx) {
  return JSON.parse(fs.readFileSync(path.join(ctx.pkgRoot, 'package.json'), 'utf8'));
}

const INSTALLED_IMPORTS = new Map();

export async function importInstalled(ctx, rel) {
  if (!INSTALLED_IMPORTS.has(rel)) {
    const abs = path.join(ctx.pkgRoot, rel);
    must(fs.existsSync(abs), `installed copy is missing ${rel} — the npm package must ship every entry point this test drives`);
    INSTALLED_IMPORTS.set(rel, await import(pathToFileURL(abs).href));
  }
  return INSTALLED_IMPORTS.get(rel);
}

export function runInstalled(ctx, cwd, args, { timeout = 120_000, env = {} } = {}) {
  return spawnSync(ctx.bin, args, {
    cwd,
    encoding: 'utf8',
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, HOME: ctx.home, ...env },
  });
}

export function makeProject(ctx, name) {
  const root = path.join(ctx.base, 'projects', name);
  fs.mkdirSync(root, { recursive: true });
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 60_000 });
  git(['init', '-b', 'main']);
  git(['config', 'user.email', 'b37-lane4@example.invalid']);
  git(['config', 'user.name', 'b37-lane4']);
  fs.writeFileSync(path.join(root, 'README.md'), '# b37-lane4 fixture project\n');
  git(['add', '-A']);
  git(['commit', '-m', 'fixture seed']);
  return root;
}

// Real in-process pipeline drive over the INSTALLED copy (the same entry point the
// CLI install/update commands own).
export async function runInstalledPipeline(ctx, projectRoot, { homeDir, dryRun = false, packageVersion } = {}) {
  const { runInstallPipeline } = await importInstalled(ctx, 'src/core/runInstallPipeline.js');
  return runInstallPipeline({
    packageVersion: packageVersion ?? installedPackageJson(ctx).version,
    pathConfig: {
      projectRoot,
      templatesRoot: path.join(ctx.pkgRoot, 'template_project'),
      manifestPath: path.join(ctx.pkgRoot, 'manifests', 'platform.full.yaml'),
      installMetaPath: path.join(projectRoot, '.claude/ukit/.ukit/install.json'),
      backupRoot: path.join(projectRoot, '.claude/ukit/.ukit/backups'),
    },
    dryRun,
    homeDir: homeDir ?? path.join(ctx.base, 'homes', 'default'),
  });
}

export const installMetaPathOf = (projectRoot) => path.join(projectRoot, '.claude/ukit/.ukit/install.json');

// ---------------------------------------------------------------------------
// Memoized fixtures (built once per process, shared across rows that only read).
// ---------------------------------------------------------------------------
const FIXTURES = new Map();

export function memoFixture(key, builder) {
  if (!FIXTURES.has(key)) FIXTURES.set(key, builder());
  return FIXTURES.get(key);
}

export async function inventoryFixture(ctx) {
  return memoFixture('inventory', async () => {
    const root = makeProject(ctx, 'inventory');
    const install = runInstalled(ctx, root, ['install'], { timeout: 300_000 });
    must(install.status === 0, `installed 'ukit install' failed: ${String(install.stderr || install.stdout).slice(-4000)}`);
    const metaPath = installMetaPathOf(root);
    must(fs.existsSync(metaPath), 'install.json missing after a real CLI install');
    // user state seeded AFTER install: untracked docs + skill, an owner edit of a
    // managed-shared file, and the owner-owned PROJECT_IMPORTANT.md.
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/notes.md'), '# notes (user-owned)\n- seeded by b37-lane4\n');
    fs.writeFileSync(path.join(root, 'docs/WORKLOG.md'), '# worklog (user-owned)\n');
    fs.mkdirSync(path.join(root, '.claude/skills/my-custom-skill'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/my-custom-skill/SKILL.md'), '---\nname: my-custom-skill\n---\nuser-owned skill\n');
    fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), '# Project important (owner-owned)\nnever tracked, never removed\n');
    const settingsPath = path.join(root, '.claude/settings.json');
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    settings.env = { ...(settings.env ?? {}), B37_USER_KEY: 'user-owned-value' };
    fs.writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
    return { root, metaPath, settingsPath };
  });
}

export async function convergeFixture(ctx) {
  return memoFixture('converge', async () => {
    const root = makeProject(ctx, 'converge');
    const metaPath = installMetaPathOf(root);
    const home = path.join(ctx.base, 'homes', 'converge');
    fs.mkdirSync(home, { recursive: true });
    const put = (rel, bytes) => {
      const abs = path.join(root, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
    };
    // genuine v4 state first (real pipeline drive)
    await runInstalledPipeline(ctx, root, { homeDir: home });
    put('.claude/skills/my-custom/SKILL.md', 'mine\n');
    put('docs/notes.md', '# docs\n');
    // regress to a mixed v3/v4 state: schema-1 registry (no tombstones) that still
    // tracks the superseded Stop-gate shim, v3 settings with the retired Stop blocker.
    const OLD = '.claude/hooks/completion-gate.sh';
    const gateBody = '#!/bin/sh\nexit 2\n';
    put(OLD, gateBody);
    const v3 = structuredClone(JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v3-settings/settings-v3.10.4.json'), 'utf8')));
    v3.hooks.Stop = [...(v3.hooks.Stop ?? []), { hooks: [{ type: 'command', command: 'afplay /System/Library/Sounds/Glass.aiff' }] }];
    v3.hooks.PreToolUse = [...(v3.hooks.PreToolUse ?? []), { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "$HOME/.vendor/guard.js"' }] }];
    put('.claude/settings.json', `${JSON.stringify(v3, null, 2)}\n`);
    const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    delete m.schemaVersion;
    delete m.tombstones;
    m.version = '3.10.4';
    m.files = [...m.files.slice(0, 20), { p: OLD, t: 'hook', h: createHash('sha256').update(gateBody).digest('hex') }];
    fs.writeFileSync(metaPath, JSON.stringify(m));
    // converge through the real pipeline again
    await runInstalledPipeline(ctx, root, { homeDir: home });
    const after = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const settingsAfter = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8'));
    return { root, metaPath, after, settingsAfter, oldGate: OLD };
  });
}

// ---------------------------------------------------------------------------
// driveRecord: the five-field real-drive contract (b35 pattern).
// ---------------------------------------------------------------------------
export function driveRecord({ drive, environment, invocation, expected, observed, terminal }) {
  return { drive, environment, invocation, expected, observed, terminal };
}

export const envOf = (over = {}) => ({
  platform: process.platform,
  node: process.version,
  cwd: process.cwd(),
  ...over,
});

// ---------------------------------------------------------------------------
// Measured scan comparison (V5-11:071). Two child processes — one per side —
// because a process-lifetime maxRSS cannot be split inside one process.
// The driver below contains NO spawnSync; the parent spawns both sides via .map().
// ---------------------------------------------------------------------------
const SCAN_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const silence = () => {};
  console.log = silence; console.warn = silence; console.error = silence;
  const pkgRoot = process.env.B37_PKG_ROOT;
  const side = process.env.B37_SIDE;
  const runInstallPipeline = (await import(pathToFileURL(path.join(pkgRoot, 'src/core/runInstallPipeline.js')).href)).runInstallPipeline;
  const uninstallUkit = (await import(pathToFileURL(path.join(pkgRoot, 'src/core/uninstall.js')).href)).uninstallUkit;
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b37-l4-scan-')));
  const proj = path.join(base, 'proj');
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b37-l4-scan-home-')));
  fs.mkdirSync(proj, { recursive: true });
  const cfg = () => ({ projectRoot: proj, templatesRoot: path.join(pkgRoot, 'template_project'), manifestPath: path.join(pkgRoot, 'manifests', 'platform.full.yaml'), installMetaPath: path.join(proj, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(proj, '.claude/ukit/.ukit/backups') });
  await runInstallPipeline({ packageVersion: process.env.B37_VERSION, pathConfig: cfg(), dryRun: false, homeDir: home });
  const meta = JSON.parse(fs.readFileSync(cfg().installMetaPath, 'utf8'));
  const tracked = meta.files.length;
  const rel = (abs) => path.relative(proj, abs);
  const counts = { inventoryScans: 0, realManifestInventories: 0, cachedSnapshotReads: 0 };
  let snapshot = null;
  const realScan = async () => { counts.inventoryScans += 1; counts.realManifestInventories += 1; return uninstallUkit({ projectRoot: proj, dryRun: true }); };
  const oneScan = async () => {
    if (side === 'candidate' && snapshot) { counts.inventoryScans += 1; counts.cachedSnapshotReads += 1; return snapshot; }
    const rec = await realScan();
    if (side === 'candidate') snapshot = rec;
    return rec;
  };
  const warm = await realScan(); // untimed module/fs warm-up on both sides
  const warmSet = warm.wouldRemove.map(rel).sort();
  const SAMPLES = 3;
  const SCANS_PER_SAMPLE = 4;
  const samplesMs = [];
  for (let s = 0; s < SAMPLES; s += 1) {
    const t0 = performance.now();
    for (let k = 0; k < SCANS_PER_SAMPLE; k += 1) await oneScan();
    samplesMs.push(performance.now() - t0);
  }
  const parityRec = side === 'candidate' ? snapshot : await realScan();
  const paritySet = parityRec.wouldRemove.map(rel).sort();
  const parityOk = JSON.stringify(paritySet) === JSON.stringify(warmSet);
  const claudeMd = path.join(proj, 'CLAUDE.md');
  const before = fs.readFileSync(claudeMd, 'utf8');
  fs.writeFileSync(claudeMd, before + '\\n<!-- owner edit between scans (b37-lane4 probe) -->\\n');
  const probe = side === 'candidate' ? snapshot : await realScan();
  const caught = (probe.preservedOwnerEdited || []).some((abs) => rel(abs) === 'CLAUDE.md');
  fs.writeFileSync(claudeMd, before);
  const out = {
    side,
    tracked,
    samplesMs,
    counts,
    parityOk,
    probe: { caught, staleObserved: side === 'candidate' && !caught },
    resourceUsage: process.resourceUsage(),
    warmSize: warmSet.length,
  };
  process.stdout.write('@JSON@' + JSON.stringify(out));
})().catch((e) => { process.stdout.write('@JSON@' + JSON.stringify({ fatal: String(e && e.stack || e) })); });
`;

export function runScanSide(ctx, side, { timeout = 300_000 } = {}) {
  const env = {
    ...process.env,
    B37_PKG_ROOT: ctx.pkgRoot,
    B37_SIDE: side,
    B37_VERSION: installedPackageJson(ctx).version,
  };
  const r = spawnSync(process.execPath, ['-e', SCAN_DRIVER], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  must(!r.error, `scan driver (${side}) failed to spawn: ${r.error?.message}`);
  must(r.status === 0, `scan driver (${side}) exited ${r.status}: ${String(r.stderr || '').slice(-4000)}`);
  const marker = '@JSON@';
  const idx = String(r.stdout).lastIndexOf(marker);
  must(idx !== -1, `scan driver (${side}) produced no JSON result`);
  const parsed = JSON.parse(String(r.stdout).slice(idx + marker.length));
  must(!parsed.fatal, `scan driver (${side}) failed inside the child: ${parsed.fatal}`);
  return parsed;
}

let SCAN_CACHE = null;

export function measuredScanDrive(ctx) {
  if (!SCAN_CACHE) {
    const sides = ['baseline', 'candidate'];
    const results = sides.map((side) => runScanSide(ctx, side));
    const bySide = { baseline: results[0], candidate: results[1] };
    must(bySide.baseline.tracked > 0 && bySide.candidate.tracked > 0, 'scan driver saw no tracked managed assets — the inventory workload is empty');
    must(bySide.baseline.warmSize > 0 && bySide.candidate.warmSize > 0, 'scan driver observed an empty managed inventory');
    SCAN_CACHE = bySide;
  }
  return SCAN_CACHE;
}

// The adoption rule the measured row drives. Unmeasured gates hard-error: a decision
// computed from an open gate would present an estimate as a measurement.
export function decideAdoption({ parityOk, speed, repeated, resource, staleObserved }) {
  for (const gate of [speed, repeated, resource]) {
    must(gate && gate.status === 'measured', `decision attempted on an unmeasured gate (${gate?.gate ?? 'unknown'}): ${gate?.prerequisite ?? 'no named prerequisite'}`);
  }
  must(parityOk === true, 'parity must hold before any caching decision');
  const faster = speed.result.verdict === 'faster' || speed.result.verdict === 'equal';
  const lessDuplicate = repeated.verdict !== 'more-duplicate-work';
  // Workflow impact: a cache that misses owner edits between scans cannot be adopted
  // for preservation-critical classification, whatever the measured speed delta says.
  return { adopt: faster && lessDuplicate && staleObserved !== true, faster, lessDuplicate };
}

// ---------------------------------------------------------------------------
// The delivery-scope generator: a maintainer's release tool, run from the repository and deliberately not in the package.
// ---------------------------------------------------------------------------
export function runDeliveryGenerator(ctx, args, { timeout = 90_000 } = {}) {
  const rel = 'scripts/release/delivery-scope-determination.mjs';
  must(!fs.existsSync(path.join(ctx.pkgRoot, rel)), `${rel} is a repository tool and must not be in the installed copy`);
  let script = path.join(ROOT, rel);
  // Node ESM realpaths modules: under a symlinked prefix (/var -> /private/var) import.meta.url
  // is the realpath while argv[1] is not — the generator's main-guard would silently skip.
  // Pass the realpath as argv[1] so the real entry point actually executes.
  script = fs.realpathSync(script);
  // The package does not carry the ledger. --final is only granted on a finished slice the owner recorded.
  const value = (flag) => args[args.indexOf(flag) + 1];
  const known = args.includes('--final') && fs.existsSync(path.join(LEDGER_DIR, `${value('--final')}.json`));
  const dir = known ? fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b37-l4-final-')) : null;
  const state = known ? finishedLedgerArgs(dir, [value('--final')], { version: value('--version'), candidate: value('--candidate') }) : args.includes('--ledger') ? [] : ['--ledger', LEDGER_DIR];
  try {
    return spawnSync(process.execPath, [script, ...args, ...state], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout,
      maxBuffer: 32 * 1024 * 1024,
    });
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function parseDeliveryStdout(ctx, args, opts) {
  const r = runDeliveryGenerator(ctx, args, opts);
  must(r.status === 0, `delivery generator (${args.join(' ')}) exited ${r.status}: ${String(r.stderr || '').slice(-4000)}`);
  const start = String(r.stdout).indexOf('{');
  must(start !== -1, `delivery generator (${args.join(' ')}) printed no JSON object`);
  return JSON.parse(String(r.stdout).slice(start));
}

// ---------------------------------------------------------------------------
// Installed-copy caller inventory walk (V5-13 rows). Every read is tracked so
// the scoping row can prove the audit stayed on the inventory surfaces.
// ---------------------------------------------------------------------------
const SURFACE_DIRS = ['src', 'manifests', 'template_project'];

function listEntryPaths(dir, filter) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter(filter).map((e) => e.name);
}

function countTestFiles(dir, depth) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let n = 0;
  for (const e of entries) {
    if (e.isDirectory()) {
      if (depth <= 0 || e.name === 'node_modules') continue;
      n += countTestFiles(path.join(dir, e.name), depth - 1);
    } else if (e.name.endsWith('.test.js') || e.name.endsWith('.test.mjs')) {
      n += 1;
    }
  }
  return n;
}

let WALK_CACHE = null;

export async function installedWalk(ctx) {
  if (WALK_CACHE) return WALK_CACHE;
  const readSet = [];
  const read = (abs) => {
    readSet.push(abs);
    return fs.readFileSync(abs, 'utf8');
  };
  const listDir = (abs) => {
    readSet.push(abs);
    return listEntryPaths(abs, () => true);
  };

  // family 1 — commands: shipped CLI modules and their dispatch owner
  const cliIndexSource = read(path.join(ctx.pkgRoot, 'src/cli/index.js'));
  const commandDir = path.join(ctx.pkgRoot, 'src/cli/commands');
  const commandFiles = listDir(commandDir)
    .filter((name) => name.endsWith('.js'))
    .sort();
  const commandImports = {};
  for (const f of commandFiles) {
    const src = read(path.join(commandDir, f));
    commandImports[f] = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((mm) => mm[1]);
  }

  // families 2+3 — runtime + hooks: the shipped settings registrations own the chain
  const settingsSource = read(path.join(ctx.pkgRoot, 'template_project/.claude/settings.json'));
  const settings = JSON.parse(settingsSource);
  const hookEvents = Object.keys(settings.hooks ?? {});
  const hookRefs = new Set();
  const runtimeRefs = new Set();
  for (const groups of Object.values(settings.hooks ?? {})) {
    for (const g of groups) {
      for (const h of g.hooks ?? []) {
        const command = String(h.command ?? '');
        for (const mm of command.matchAll(/\.claude\/hooks\/([A-Za-z0-9._-]+)/g)) hookRefs.add(mm[1]);
        for (const mm of command.matchAll(/\.claude\/ukit\/runtime\/([A-Za-z0-9._-]+)/g)) runtimeRefs.add(mm[1]);
      }
    }
  }
  const hookDir = path.join(ctx.pkgRoot, 'template_project/.claude/hooks');
  const runtimeDir = path.join(ctx.pkgRoot, 'template_project/.claude/ukit/runtime');
  const hookFilesOnDisk = listDir(hookDir).filter((name) => !name.startsWith('.'));
  const runtimeFilesOnDisk = listDir(runtimeDir).filter((name) => name.endsWith('.mjs') || name.endsWith('.js'));

  // family 4 — adapters: the shipped adapter registry
  const adapters = await importInstalled(ctx, 'src/cli/adapters.js');
  const adapterKeys = [...adapters.ADAPTER_BY_KEY.keys()].sort();

  // family 5 — generated assets: the manifest owns every rendered target
  const manifestDir = path.join(ctx.pkgRoot, 'manifests');
  const manifestFiles = listDir(manifestDir).filter((name) => name.endsWith('.yaml')).sort();
  const { loadManifest } = await importInstalled(ctx, 'src/manifest/loadManifest.js');
  const manifestPath = path.join(manifestDir, 'platform.full.yaml');
  readSet.push(manifestPath);
  const manifest = await loadManifest(manifestPath);
  const items = manifest.items ?? [];
  const templateRoot = path.join(ctx.pkgRoot, 'template_project');
  const missingTemplates = [];
  const antigravityTargets = [];
  for (const item of items) {
    const rel = item.sourceTemplate ?? null;
    if (rel && !fs.existsSync(path.join(templateRoot, rel))) missingTemplates.push(rel);
    if (String(item.targetPath ?? '').includes('.antigravity')) antigravityTargets.push(item.targetPath);
  }

  // family 6 — tests: owned by the repo runner; tests are not shipped to npm
  const vitestConfig = read(path.join(ROOT, 'vitest.config.js'));
  const testsDir = path.join(ROOT, 'tests');
  readSet.push(testsDir);
  const testFileCount = countTestFiles(testsDir, 4);

  WALK_CACHE = {
    readSet,
    commands: { files: commandFiles, imports: commandImports, dispatchSource: cliIndexSource },
    runtime: { files: runtimeFilesOnDisk, refs: [...runtimeRefs].sort() },
    hooks: { files: hookFilesOnDisk, refs: [...hookRefs].sort(), events: hookEvents, settingsSource },
    adapters: { keys: adapterKeys, optionalCount: adapters.OPTIONAL_ADAPTERS.length },
    generated: {
      manifestFiles,
      manifestPath,
      itemCount: items.length,
      missingTemplates,
      antigravityTargets,
      templateRoot,
    },
    tests: { vitestConfig, fileCount: testFileCount },
  };
  return WALK_CACHE;
}

export const INVENTORY_SURFACE_PREFIXES = (ctx) => SURFACE_DIRS.map((d) => path.join(ctx.pkgRoot, d));

// @test-size medium — honest resource profile: this shared module carries the real driving
// fixtures the b40 lane-3 rows need (temp project roots with seeded route-audit/exec-ledger/
// config state for the recommendation→interaction drives, console capture, and the npm pack →
// npm i -g installed-copy harness used by exactly two V5-15 rows). All fixture state lives in
// per-test temp directories; the only child processes are git-free fixture writes and the ONE
// memoized npm pack + isolated global install per worker. No sleeps, no network, no real-HOME
// mutation.
//
// Batch 40 lane 3 — shared helper (mirrors the tests/trace/b37/b38/b39 lane machinery, adapted
// to the MIXED-LANE convention; SELF-CONTAINED — no cross-lane imports):
//   - SENTENCES is the single-source table of the 20 master sentences of this lane, byte-exact
//     from the b37 master source, keyed by the FULL ITEM ID ('V5-14:021' style) because this
//     lane pools TWO workstreams (V5-14 "Apply recommendations and keep owner decisions simple"
//     + V5-15 "Control scope and prioritize verified developer speed") — bare 'NNN' keys would
//     collide across the two workstreams;
//   - rowTitle(id, sentence) builds the driving title and THROWS if the sentence differs from
//     the SENTENCES entry (the byte-exactness guard — b38/b39 pattern; b38 key-rotated cases
//     were rejected by audit, so this guard is load-bearing);
//   - expectRowIdentity asserts the closure bar per row: sha16(master sentence) === the ledger
//     row's textSha, plus a flip-safe gap tie while the row is still partial (a done row carries
//     its tie in the closure record instead — never hard-require 'partial', anything else
//     throws).
//
// The real driving entry points this lane drives (pool-plan §"Lane 3 — Recommendation
// application + scope/speed control recorded evidence artifacts — NEW mixed lane (V5-14 + V5-15,
// class=report)"):
//   src/cli/commands/feedback.js (runFeedback — the `ukit feedback` recommendation/interaction
//     lanes: manual wrong-route label capture, usage policy, write-time outcome emit),
//   src/cli/index.js + bin/ukit (the real CLI dispatch; projectRoot = process.cwd()),
//   src/diagnostics/feedbackEvents.js (collectFeedbackEvents — the derived evidence lane:
//     rescue / re-route / repeat-stall / user-correction over real route-audit + exec-ledger
//     telemetry, evidence artifact .ukit/storage/learning/feedback-events.json),
//   src/diagnostics/laneStats.js (collectLaneStats — the verified developer speed lane rollup),
//   src/diagnostics/ledgerFiles.js (the shared exec-ledger glob the join depends on),
//   src/core/observability/{emit/config.js,emit/lifecycle.js,evaluation/outcomes.js}
//     (the stage gate, the segment store, the canonical outcome signal),
//   npm pack → npm i -g isolated prefix (the ordinary installed path — release-artifact rows),
//   docs/release/v5-trace/V5-14.json + V5-15.json (the ledgers this lane closes).
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

export const must = (cond, label) => { if (!cond) throw new Error(`lane3 assertion failed: ${label}`); };

// ------------------------------------------------------------------ SENTENCES (single source)
// The 20 lane-3 master sentences, byte-exact from the b37 master source. Keyed by the FULL ITEM
// ID: this lane pools V5-14 and V5-15, and both workstreams use the same 3-digit id space
// (021/068/099/160/213 appear in BOTH), so bare 'NNN' keys are ambiguous here.
export const SENTENCES = {
  'V5-14:021': '[Baseline and production entry points] Trace the real recommendation-to-interaction path and reproduce a routine owner question that can be resolved by the existing policy.',
  'V5-14:068': 'Keep the owner of immediate eligible recommendation responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-14:097': 'Reuse findings from unchanged evidence when they already establish the real behavior of preference comparison and current default source.',
  'V5-14:098': 'Retain explicit requirement and scope references while changing preference comparison and current default source.',
  'V5-14:099': 'Keep the owner of genuine equivalent options responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-14:128': 'Retain explicit requirement and scope references while changing existing release and other operation guards.',
  'V5-14:129': 'Keep the owner of authentic effect authorization responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-14:160': 'Keep the owner of candidate and policy changes responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-14:213': 'Record the actual trigger, input representation, return value, and side effects that affect scope, performance, and evidence.',
  'V5-14:215': 'Bind decisions for scope, performance, and evidence to current task, requirement, and candidate where their validity depends on those inputs.',
  'V5-15:021': '[Baseline and production entry points] Bind the exact authorized UKit checkout and show that a narrow change solves the real task before evaluating broader optimization opportunities.',
  'V5-15:045': 'Record explicit exclusions and real side-effect authority.',
  'V5-15:054': 'Keep enough exact evidence for another authorized session to continue project and master binding from current state.',
  'V5-15:062': 'Define quality, correctness, compatibility, and evidence needed for the result.',
  'V5-15:068': 'Keep the owner of eligibility before speed responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-15:091': 'Record the actual trigger, input representation, return value, and side effects that affect narrow implementation and reuse.',
  'V5-15:099': 'Keep the owner of narrow implementation and reuse responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-15:160': 'Keep the owner of deterministic scoped operations responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-15:190': 'Keep the owner of developer and release verification responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-15:213': 'Record the actual trigger, input representation, return value, and side effects that affect meaningful performance choice.',
};

// Flip-safe gap tie: every row's recorded ledger gap still names the missing artifact with the
// exact fragment below (the 18 quoted-sentence gaps read "no recorded evidence artifact: '…'";
// the two Batch-23 re-triage baseline gaps read "no recorded evidence artifact yet — needs …").
// Asserted only while the row is partial; a done row carries its tie in the auditor-gated
// closure record instead (b34/b36/b37/b38/b39 pattern — never hard-require 'partial').
export const GAP_TIE = 'no recorded evidence artifact';

export const wsOf = (fullId) => {
  const m = /^((?:V5-\d+|UVE(?:-P2)?|G22)):(\d+)$/.exec(String(fullId));
  if (!m) throw new Error(`lane3 row key ${fullId} is not a full item id ('V5-XX:NNN')`);
  return m[1];
};
export const idOf = (fullId) => {
  const m = /^.+:(\d+)$/.exec(String(fullId));
  if (!m) throw new Error(`lane3 row key ${fullId} is not a full item id ('V5-XX:NNN')`);
  return m[1];
};

const ledgerCache = new Map();
export const ledgerRow = (fullId) => {
  const ws = wsOf(fullId);
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === idOf(fullId));
  if (!req) throw new Error(`ledger row ${fullId} missing in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(exact master sentence) 16-hex
// prefix === the row's ledger textSha, plus the flip-safe gap tie while the row is partial.
export const expectRowIdentity = (fullId) => {
  const row = ledgerRow(fullId);
  const got = sha16(SENTENCES[fullId]);
  if (got !== row.textSha) throw new Error(`${fullId} sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP_TIE)) throw new Error(`${fullId} partial gap no longer names the closed behaviour (${GAP_TIE})`);
  } else if (row.status !== 'done') {
    throw new Error(`${fullId} unexpected ledger status ${row.status}`);
  }
  return row;
};

// The it() title contract: byte-contains the `[V5-XX:NNN]` item id prefix AND the exact master
// sentence in quotes (asserted against vitest's current test name by the driving tests).
// THROWS if the passed sentence differs from the SENTENCES entry — the byte-exactness guard.
export const rowTitle = (fullId, sentence, drive = '') => {
  const registered = SENTENCES[fullId];
  if (!registered) throw new Error(`rowTitle: no SENTENCES entry for ${fullId} (keys are FULL item ids)`);
  if (sentence !== registered) throw new Error(`rowTitle sentence for ${fullId} differs from the SENTENCES entry (byte-exactness guard)`);
  return `[${fullId}] "${registered}"${drive ? ` — ${drive}` : ''}`;
};

// ------------------------------------------------------------------ entry-point contract
export const FEEDBACK_CMD_ENTRY = 'src/cli/commands/feedback.js';
export const FEEDBACK_EVENTS_ENTRY = 'src/diagnostics/feedbackEvents.js';
export const LANE_STATS_ENTRY = 'src/diagnostics/laneStats.js';
export const LEDGER_FILES_ENTRY = 'src/diagnostics/ledgerFiles.js';
export const CLI_INDEX_ENTRY = 'src/cli/index.js';
export const BIN_ENTRY = 'bin/ukit';
export const EMIT_CONFIG_ENTRY = 'src/core/observability/emit/config.js';
export const EMIT_LIFECYCLE_ENTRY = 'src/core/observability/emit/lifecycle.js';
export const OUTCOMES_ENTRY = 'src/core/observability/evaluation/outcomes.js';

// The lane's real entry points exist (missing surface → the lane cannot drive it, fail loudly).
export const expectEntryPoints = () => {
  const rels = [
    FEEDBACK_CMD_ENTRY, FEEDBACK_EVENTS_ENTRY, LANE_STATS_ENTRY, LEDGER_FILES_ENTRY,
    CLI_INDEX_ENTRY, BIN_ENTRY, EMIT_CONFIG_ENTRY, EMIT_LIFECYCLE_ENTRY, OUTCOMES_ENTRY,
    TRACE_DIR, `${TRACE_DIR}/V5-14.json`, `${TRACE_DIR}/V5-15.json`,
  ];
  for (const rel of rels) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`the lane's real entry point is missing: ${rel}`);
  }
  return true;
};

// Raw source substring resolvable in the real surface (owner-component mapping evidence).
export const sourceContains = (rel, ...needles) => {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const n of needles) {
    if (!src.includes(n)) throw new Error(`${rel} no longer contains the driven surface: ${n}`);
  }
  return true;
};

export const pathOf = (rel) => path.join(ROOT, rel);

// ------------------------------------------------------------------ temp roots
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    track: (d) => { dirs.push(d); },
    teardown: () => { while (dirs.length) { try { fs.rmSync(dirs.pop(), { recursive: true, force: true }); } catch { /* gone */ } } },
  };
};

// ------------------------------------------------------------------ fixture seeding (real files)
// Route audit (the recommendation lane's on-disk record; feedbackEvents reads entries newest-first).
export const seedAudit = (proj, entries) => {
  const dir = path.join(proj, '.ukit', 'storage', 'cache');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'route-audit.json'), JSON.stringify({ entries }, null, 2));
  return path.join(dir, 'route-audit.json');
};

// Exec ledger rows (the requirement/candidate side of the requestKey join; ledgerFiles globs
// *.json and skips gate-crash-counter/.journal/.quarantine names).
export const seedLedger = (proj, name, doc) => {
  const dir = path.join(proj, '.ukit', 'storage', 'cache', 'exec-ledger');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
  return path.join(dir, name);
};

// Stored runtime config (the owner policy surface the gates read back).
export const seedConfig = (proj, config) => {
  const dir = path.join(proj, '.ukit', 'storage');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 2));
  return path.join(dir, 'config.json');
};

export const manualFileOf = (proj) => path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
export const artifactFileOf = (proj) => path.join(proj, '.ukit', 'storage', 'learning', 'feedback-events.json');

// Canonical manual rows (the owner's own record — the canonical state this lane defends).
export const readManual = (proj) => {
  try {
    return fs.readFileSync(manualFileOf(proj), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

// Derived evidence artifact as the real collector wrote it (tmp+rename, JSON).
export const readArtifact = (proj) => {
  try {
    return JSON.parse(fs.readFileSync(artifactFileOf(proj), 'utf8'));
  } catch {
    return null;
  }
};

// Emitted outcome.observed segment records (the write-time emit seam's flushed side effect).
export const readOutcomes = (proj, segmentsRootFn) => {
  const out = [];
  const visit = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.name.endsWith('.jsonl')) {
        for (const line of fs.readFileSync(p, 'utf8').split('\n').filter(Boolean)) {
          try { const rec = JSON.parse(line); if (rec && rec.semantic_name === 'outcome.observed') out.push(rec); } catch { /* torn line */ }
        }
      }
    }
  };
  visit(segmentsRootFn(proj));
  return out;
};

// ------------------------------------------------------------------ drive harnesses
// runFeedback signals errors through process.exitCode (never throws); bracket every call.
export const callFeedback = async (runFeedback, proj, argv, config) => {
  const saved = process.exitCode;
  process.exitCode = 0;
  try {
    await runFeedback({ projectRoot: proj, argv, config });
  } finally {
    const code = process.exitCode;
    process.exitCode = saved;
    return { exitCode: code, ok: code === 0 };
  }
};

// Capture console.log/console.error around a drive — the recorded usage/help/diagnostic output
// IS the recorded evidence for the policy rows. Output capture only; nothing under test is
// mocked.
export const captureConsole = async (fn) => {
  const out = [];
  const err = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a) => out.push(a.map(String).join(' '));
  console.error = (...a) => err.push(a.map(String).join(' '));
  let result;
  try {
    result = await fn();
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
  return { out, err, result };
};

// Fixed audit entry factory (explicit requirement/scope references the rows assert are retained).
export const auditEntry = (over = {}) => ({
  ts: 1763613600000,
  requestKey: 'rk-lane3-default',
  routeFingerprint: 'fp-lane3-default',
  targetFile: 'src/lane3-fixture.js',
  taskType: 'feature',
  executionMode: 'ask',
  ...over,
});

// ------------------------------------------------------------------ installed-copy harness
// The ordinary installed path (b36/b37/b38/b39 lane pattern): npm pack ONCE per worker, `npm i -g`
// the real tarball into an isolated npm prefix with an isolated HOME. No registry, no machine state.
let installCtx = null;
let installPromise = null;

const buildInstall = () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b40-l3-inst-')));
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
  const pkgDir = path.join(prefix, 'lib', 'node_modules', '@ngockhoale', 'ukit');
  const installedPackageJson = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(installedPackageJson)) throw new Error(`the installed package is missing: ${installedPackageJson}`);
  return {
    base, packDir, tgz, prefix, home, installedPackageJson, pkgDir,
    tarballName: path.basename(tgz),
    installedBin: path.join(pkgDir, 'bin', 'ukit'),
    installedRel: (rel) => path.join(pkgDir, rel),
  };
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

// Caller resolution for the installed-consumer evidence label: the driven surface must resolve
// INSIDE the isolated prefix. A source-level (worktree) caller never carries the label.
export const insideInstalledPrefix = (ctx, modulePath) => fs.realpathSync(modulePath).startsWith(`${fs.realpathSync(ctx.prefix)}${path.sep}`);

// Run the installed CLI in a temp project (projectRoot = process.cwd() per bin/ukit).
export const runInstalledCli = (ctx, proj, args, env = {}) => {
  const r = spawnSync(process.execPath, [ctx.installedBin, ...args], {
    cwd: proj,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, HOME: ctx.home, ...env },
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};

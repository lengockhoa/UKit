// @test-size large — honest resource profile: this shared module carries the real driving
// harnesses the b37 lane-2 rows need — the npm pack → isolated `npm i -g` → real `ukit install`
// installed-consumer harness (child processes, install), the generic node child driver, and the
// probe child runner (spawnSync with a PATH-stubbed env). In-process drives (adapter fixtures,
// index builds, safe-patch, prebuilds) need no children; only the rows that drive an installed
// path or a CLI pay for them, memoized once per worker.
//
// Batch 37 lane 2 — shared helper (mirrors tests/trace/b36/lane2-helpers.mjs + lane1-helpers.mjs):
//   - SENTENCES is the single-source table of the 20 master sentences of this lane, byte-exact
//     from the master prompt source (docs/UKit-v5-ALL-PROMPTS.txt, requirements 081/288-300 of
//     V5-02 and 051/112/159/174/177/188 of V5-18), number prefix stripped;
//   - expectRowIdentity asserts the closure bar per row: sha16(master sentence) === the ledger
//     row's textSha, plus a flip-safe gap tie while the row is still partial (a done row carries
//     its tie in the closure record instead — never hard-require 'partial', anything else throws);
//   - rowTitle builds the b36 build-rows title contract: `[V5-02:081] "<sentence>" — <drive>`.
//
// The real driving entry points this lane drives (pool-plan §"Lane 2 — Native Goal adapter
// clauses + index/safe-patch (V5-02+V5-18)"):
//   template_project/.claude/ukit/runtime/mission/native-goal.mjs (the shipped native Goal adapter),
//   template_project/.claude/ukit/runtime/mission/goal.mjs (goalSupport + the dispatch chain),
//   template_project/.claude/ukit/runtime/mission/plan.mjs + journal.mjs (candidate + prompt records),
//   scripts/bench/native-goal-probe.mjs (the probe harness, repo tree — scripts/bench/** is
//     excluded from the npm package except speed-compare/decision-runtime-metrics),
//   the INSTALLED adapter copy `<consumer>/.claude/ukit/runtime/mission/native-goal.mjs`
//     (npm pack → npm i -g → real ukit install, the ordinary installed path),
//   src/index/buildIndex.js + src/index/queryIndex.js + src/index/resolveContext.js,
//   template_project/.claude/ukit/index/safe-patch.mjs,
//   src/native/prebuilds.js + template_project/.claude/ukit/index/lib/native.mjs.
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256Bytes = (bytes) => createHash('sha256').update(bytes).digest('hex');

// ------------------------------------------------------------------ SENTENCES (single source)
// The 20 lane-2 master sentences, byte-exact (sha16-verified against the live ledger rows below
// by expectRowIdentity — a drift on either side fails loudly).
export const SENTENCES = {
  'V5-02:081': '[Implement Native Goal capability] Establish the current implementation and expected effect of installed host adapters and Goal or hook APIs.',
  'V5-02:288': 'Capture actual error, wait, or recovery status if native Goal capability cannot reach its passing outcome.',
  'V5-02:289': 'Recheck accepted proof for installed host adapters and Goal or hook APIs after a corrective change instead of reusing a result invalidated by that change.',
  'V5-02:290': 'Use the ordinary installed path for native Goal capability where source-level tests would miss packaging or adapter behavior.',
  'V5-02:291': 'Reevaluate verified native activation or supported UKit continuation per exercised mode if material inputs change before final integration.',
  'V5-02:292': 'Treat an effect claimed for native Goal capability as open until the actual authoritative result can be observed.',
  'V5-02:293': 'Confirm the relevant user-facing result or supported diagnostic of installed host adapters and Goal or hook APIs is usable in the normal workflow.',
  'V5-02:294': 'Exercise installed host adapters and Goal or hook APIs through a supported runtime boundary with the intended fixture and policy.',
  'V5-02:295': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along installed host adapters and Goal or hook APIs.',
  'V5-02:296': 'Keep a missing authentic observation for native Goal capability visible with an exact prerequisite rather than recording a pass.',
  'V5-02:297': 'Check that valid unaffected state remains usable when a material input to installed host adapters and Goal or hook APIs changes.',
  'V5-02:298': 'When applicable, confirm native Goal capability behaves correctly after the supported update or resume path.',
  'V5-02:299': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect verified native activation or supported UKit continuation per exercised mode.',
  'V5-02:300': 'Verify installed host adapters and Goal or hook APIs uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-18:051': 'Reassess the chosen change for discovery and production callers if it expands affected callers, supported behavior, or owner authority.',
  'V5-18:112': 'Reassess the chosen change for parser and symbol precision if it expands affected callers, supported behavior, or owner authority.',
  'V5-18:159': 'Retain explicit requirement and scope references while changing snapshot boundaries, writer ownership, and invalidation.',
  'V5-18:174': 'Scope measured Rust inspector choice to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-18:177': 'Define the real ready condition for measured Rust inspector choice using observable policy, source, and execution state.',
  'V5-18:188': 'Reuse findings from unchanged evidence when they already establish the real behavior of partial edits, diagnostics, and ownership.',
};

// Flip-safe gap ties: the fragment of each row's OWN recorded ledger gap that this lane's proof
// closes. Asserted only while the row is partial; a done row carries its tie in the auditor-gated
// closure record instead (b34/b36 pattern — never hard-require 'partial').
export const GAP_TIES = {
  'V5-02:081': 'no direct test yet',
  'V5-18:051': 'no test pins this exact behaviour',
  'V5-18:112': 'no test pins this exact behaviour',
  'V5-18:159': 'no test pins this exact behaviour',
  'V5-18:174': 'no test pins this exact behaviour',
  'V5-18:177': 'no test pins this exact behaviour',
  'V5-18:188': 'no test pins this exact behaviour',
};
// The stale batch-23 gap text shared by the remaining V5-02 rows (the adapter now exists; the
// closure proof replaces it).
const STALE_NO_ADAPTER_GAP = 'no native adapter exists to exercise or observe';

export const wsOf = (itemId) => itemId.split(':')[0];
export const idOf = (itemId) => itemId.split(':')[1];

const ledgerCache = new Map();
export const ledgerRow = (itemId) => {
  const ws = wsOf(itemId);
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === idOf(itemId));
  if (!req) throw new Error(`ledger row ${itemId} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(exact master sentence) 16-hex
// prefix === the row's ledger textSha, plus the flip-safe gap tie while the row is partial.
export const expectRowIdentity = (itemId) => {
  const row = ledgerRow(itemId);
  const got = sha16(SENTENCES[itemId]);
  if (got !== row.textSha) throw new Error(`${itemId} sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  if (row.status === 'partial') {
    const tie = GAP_TIES[itemId] ?? STALE_NO_ADAPTER_GAP;
    if (!String(row.gap ?? '').includes(tie)) throw new Error(`${itemId} partial gap no longer names the closed behaviour (${tie})`);
  } else if (row.status !== 'done') {
    throw new Error(`${itemId} unexpected ledger status ${row.status}`);
  }
  return row;
};

// The it() title contract: byte-contains the `[V5-WS:NNN]` item id prefix AND the exact master
// sentence in quotes (asserted against vitest's current test name by the driving tests).
export const rowTitle = (itemId, suffix) => `[${itemId}] "${SENTENCES[itemId]}"${suffix ? ` — ${suffix}` : ''}`;

// ------------------------------------------------------------------ temp roots
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    teardown: () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); },
  };
};

// ------------------------------------------------------------------ Claude transcript fixtures
// Real record shapes from the observed claude 2.1.332 surface (native-goal.mjs header): a
// goal_status attachment, a `goal` local_command stdout record, and plain non-goal records.
export const goalAttachmentRecord = ({ ts, met = false, sentinel = null, condition, reason = null, version = '2.1.332', entrypoint = 'cli', sidechain = false }) => ({
  type: 'attachment', timestamp: ts, ...(sidechain ? { isSidechain: true } : {}), ...(version ? { version } : {}), ...(entrypoint ? { entrypoint } : {}),
  attachment: { type: 'goal_status', met, ...(sentinel === null ? {} : { sentinel }), condition, ...(reason ? { reason } : {}) },
});
export const goalLocalCommandRecord = ({ ts, stdout, args = '', version = '2.1.332', entrypoint = 'cli' }) => ({
  type: 'system', subtype: 'local_command', timestamp: ts, ...(version ? { version } : {}), ...(entrypoint ? { entrypoint } : {}),
  commandRun: { command: 'goal', args },
  content: `<local-command-stdout>${stdout}</local-command-stdout>`,
});
export const nonGoalRecord = ({ ts, text }) => ({ type: 'user', timestamp: ts, message: { role: 'user', content: text } });

export const writeClaudeTranscript = (file, records) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
};

// ------------------------------------------------------------------ Codex app-server fixture
// A fake `codex app-server` child injected through readCodexNativeGoal's `spawnImpl` seam: replies
// to the adapter's JSON-RPC initialize (id 1) and thread/goal/get (id 2) over real pipes. Modes:
//   ok      — reply per `goal`/`error` config (the honest server shape);
//   silent  — never replies (the adapter's bounded wait fires: app-server-timeout);
//   exit    — the server process exits immediately (app-server-exited);
//   error   — spawn emits 'error' (codex-not-runnable);
//   throw   — the spawn itself throws (codex-not-runnable);
//   epipe   — stdin closes early (app-server-exited, never an uncaught crash).
export const makeCodexSpawnImpl = ({ goal = null, error = null, userAgent = 'codex/0.172.0 (b37-fixture)', mode = 'ok' } = {}) => {
  const calls = [];
  const spawnImpl = (bin, args, opts) => {
    calls.push({ bin, args, opts });
    if (mode === 'throw') throw new Error('b37 fixture spawn failure');
    const child = new EventEmitter();
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    child.stdin = stdin;
    child.stdout = stdout;
    if (mode === 'error') { queueMicrotask(() => child.emit('error', new Error('b37 fixture spawn error'))); return child; }
    if (mode === 'exit') { queueMicrotask(() => child.emit('exit', 1, null)); return child; }
    let buf = '';
    stdin.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (mode === 'silent') continue;
        if (m.id === 1) stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { userAgent } })}\n`);
        else if (m.id === 2) stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, ...(error ? { error } : { result: { goal } }) })}\n`);
      }
    });
    stdin.on('error', () => {});
    if (mode === 'epipe') queueMicrotask(() => stdin.emit('error', new Error('EPIPE')));
    return child;
  };
  spawnImpl.calls = calls;
  return spawnImpl;
};

// ------------------------------------------------------------------ mission store seeding
export const MID = 'M-1';

export function seedMission(root, sessions = ['s1']) {
  const m = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(path.join(m, MID), { recursive: true });
  const map = {};
  for (const s of sessions) map[s] = { missionId: MID };
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: map }));
  return m;
}

export const missionDirOf = (root, missionId = MID) => path.join(root, '.ukit', 'storage', 'mission', missionId);
export const eventsFileOf = (root, missionId = MID) => path.join(missionDirOf(root, missionId), 'events.jsonl');

export function readMissionEvents(root, missionId = MID) {
  const f = eventsFileOf(root, missionId);
  return fs.existsSync(f)
    ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];
}

// ------------------------------------------------------------------ index fixture project
export const FIXTURE_FILES = {
  'src/util/math.js': 'export function addAnswer(a, b) {\n  return a + b + 41;\n}\nexport function mulAnswer(a, b) {\n  return a * b;\n}\n',
  'src/util/string.js': 'export function shout(text) {\n  return String(text).toUpperCase();\n}\n',
  'src/app/main.js': 'import { addAnswer } from "../util/math.js";\nimport { shout } from "../util/string.js";\n\nexport function run() {\n  return shout(`sum ${addAnswer(1, 2)}`);\n}\n',
  'tests/util/math.test.js': 'import { test, expect } from "vitest";\nimport { addAnswer } from "../src/util/math.js";\n\ntest("add", () => {\n  expect(addAnswer(1, 2)).toBe(44);\n});\n',
  'README.md': '# b37 lane2 fixture\n',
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

// ------------------------------------------------------------------ native prebuilds fixture
export const makePrebuildFixture = (base, { key = `${process.platform}-${process.arch}`, protocol = 1, shaOverride = null } = {}) => {
  const packageRoot = path.join(base, 'package');
  const projectRoot = path.join(base, 'project');
  fs.mkdirSync(path.join(packageRoot, 'prebuilds', key), { recursive: true });
  fs.mkdirSync(projectRoot, { recursive: true });
  const bytes = Buffer.from(`ukit-native b37 probe payload for ${key}`);
  const bin = path.join(packageRoot, 'prebuilds', key, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  fs.writeFileSync(bin, bytes);
  const sha = shaOverride ?? createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(path.join(packageRoot, 'prebuilds/manifest.json'), JSON.stringify({ protocol, version: '0.0.0-b37-probe', targets: { [key]: { sha256: sha, size: bytes.length } } }, null, 2));
  return { packageRoot, projectRoot, bin, sha, manifestPath: path.join(packageRoot, 'prebuilds/manifest.json') };
};

// ---------------------------------------------------------------------------
// Installed-consumer harness (the ordinary installed path, b36 lane-4 pattern): npm pack ONCE
// per worker, `npm i -g` the real tarball into an isolated npm prefix with an isolated HOME, then
// a real `ukit install` into a disposable consumer project. No registry, no user machine state.
// ---------------------------------------------------------------------------
let installCtx = null;
let installPromise = null;

const buildInstall = () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b37-l2-inst-')));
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

// The installed adapter copy the ordinary installed path ships into a consumer project.
export const installedAdapterPath = (consumerRoot) => path.join(consumerRoot, '.claude', 'ukit', 'runtime', 'mission', 'native-goal.mjs');

// Generic node child run for the installed-adapter drives: the driver source is built once per
// call (an interpolated literal — it contains NO loops and NO spawns), the child imports the
// INSTALLED adapter by absolute path and prints one JSON line.
export const runNodeChild = (driverSource, { cwd, env = {}, timeout = 120_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driverSource], { cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout?.trim()) throw new Error(`the node child failed (${r.status}): ${String(r.stderr || r.stdout).slice(-400)}`);
  return JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
};

// The probe child: the REAL scripts/bench/native-goal-probe.mjs over --claude-transcript fixtures.
// PATH is stubbed to an empty dir so the host-version probes (codex/omp/claude) deterministically
// report installed:false and the probe runs host-independent — no host binary is required, no
// process.env of THIS process is mutated.
export const runProbeChild = ({ transcripts, out = null, timeout = 120_000 } = {}) => {
  const stubPath = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b37-path-')));
  const args = [path.join(ROOT, 'scripts', 'bench', 'native-goal-probe.mjs')];
  for (const t of transcripts) args.push('--claude-transcript', t);
  if (out) args.push('--out', out);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PATH: stubPath } });
  if (r.status !== 0 || !r.stdout) throw new Error(`the probe child failed (${r.status}): ${String(r.stderr || r.stdout).slice(-400)}`);
  return JSON.parse(r.stdout);
};

// ------------------------------------------------------------------ entry-point contract
export const ADAPTER_ENTRY = 'template_project/.claude/ukit/runtime/mission/native-goal.mjs';
export const GOAL_ENTRY = 'template_project/.claude/ukit/runtime/mission/goal.mjs';
export const PLAN_ENTRY = 'template_project/.claude/ukit/runtime/mission/plan.mjs';
export const JOURNAL_ENTRY = 'template_project/.claude/ukit/runtime/mission/journal.mjs';
export const PROBE_ENTRY = 'scripts/bench/native-goal-probe.mjs';
export const INDEX_BUILD_ENTRY = 'src/index/buildIndex.js';
export const INDEX_QUERY_ENTRY = 'src/index/queryIndex.js';
export const RESOLVE_CONTEXT_ENTRY = 'src/index/resolveContext.js';
export const SAFE_PATCH_ENTRY = 'template_project/.claude/ukit/index/safe-patch.mjs';
export const PREBUILDS_ENTRY = 'src/native/prebuilds.js';
export const NATIVE_LOADER_ENTRY = 'template_project/.claude/ukit/index/lib/native.mjs';

export const expectEntryPoints = () => {
  const rels = [ADAPTER_ENTRY, GOAL_ENTRY, PLAN_ENTRY, JOURNAL_ENTRY, PROBE_ENTRY, INDEX_BUILD_ENTRY, INDEX_QUERY_ENTRY, RESOLVE_CONTEXT_ENTRY, SAFE_PATCH_ENTRY, PREBUILDS_ENTRY, NATIVE_LOADER_ENTRY, TRACE_DIR, `${TRACE_DIR}/V5-02.json`, `${TRACE_DIR}/V5-18.json`];
  for (const rel of rels) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`the lane's real entry point is missing: ${rel}`);
  }
  return true;
};

export const pathOf = (rel) => path.join(ROOT, rel);

// @test-size small — shared read-only + harness helpers for the b37 lane-5 driving test
// (obligation distinct-cases + decision-wait + audit, pool-plan §Lane 5, 20 rows across
// workstreams V5-10 / V5-14 / V5-15). Vitest-free by design (plain Errors, b36
// lane5-helpers.mjs pattern): assertions throw in-run as test failures.
//
// Lane-5 pool (every row's sentence resolved verbatim from the owner master prompts file via the
// ledger's sources[0] line ref and re-verified at write time against docs/release/v5-trace/
// {V5-10,V5-14,V5-15}.json — 20/20 textSha matched on the RAW sentence, all rows partial):
//   V5-10: 051 · 052 · 112 · 160 · 161 · 173 · 174 · 190 · 193
//   V5-14: 050 · 051 · 064 · 132 · 172 · 173
//   V5-15: 052 · 071 · 084 · 086 · 223
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import * as wp3 from '../../mission/_wp3-helpers.js';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Real runtime modules under test (imported through pathToFileURL so drivers and tests share them).
export const runtimeUrl = (rel) => pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit', rel)).href;
export const scriptUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href;

// Lane-5 rows hash the RAW sentence: sha256(sentence) 16-hex prefix with NO whitespace folding
// (verified against all three ledgers: all 20 rows match raw).
export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
// Byte-stability digest of a state object (b26 d-unaffected-state pattern).
export const digest = (v) => sha256(JSON.stringify(v));

// The lane-5 master sentences, byte-exact (resolved from the master prompts file at the ledger's
// sources[0] line refs, sha-verified; bracket-tag sentences keep their tag exactly as recorded).
export const SENTENCES = {
  'V5-10:051': 'Reassess the chosen change for obligation inventory if it expands affected callers, supported behavior, or owner authority.',
  'V5-10:052': 'Scope obligation inventory to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-10:112': 'Reassess the chosen change for candidate drift and scope if it expands affected callers, supported behavior, or owner authority.',
  'V5-10:160': 'Keep the owner of applicability and existing gates responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-10:161': '[Implement Final native-exit verification] Establish the current implementation and expected effect of repository release verifier and applicable platform gates.',
  'V5-10:173': 'Reassess the chosen change for final native-exit verification if it expands affected callers, supported behavior, or owner authority.',
  'V5-10:174': 'Scope final native-exit verification to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-10:190': 'Keep the owner of package and registry provenance responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-10:193': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps package and registry provenance.',
  'V5-14:050': 'Inspect how latest owner choice, valid default, and current recommendation behaves if input or capability changes between decision and execution.',
  'V5-14:051': 'Reassess the chosen change for decision precedence if it expands affected callers, supported behavior, or owner authority.',
  'V5-14:064': 'Use the normal dispatcher or effect owner.',
  'V5-14:132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps authentic effect authorization.',
  'V5-14:172': 'Inspect how task state, queue, and continuation owner behaves if input or capability changes between decision and execution.',
  'V5-14:173': 'Reassess the chosen change for permission wait and independent progress if it expands affected callers, supported behavior, or owner authority.',
  'V5-15:052': 'Scope project and master binding to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-15:071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps eligibility before speed.',
  'V5-15:084': 'Limit changes to the affected one or more owners.',
  'V5-15:086': 'Avoid unnecessary cross-module churn and new abstractions.',
  'V5-15:223': 'Confirm required behavior, ordinary callers, and valid existing user state.',
};

export const ROW_IDS = Object.keys(SENTENCES);

export const sentenceOf = (id) => {
  const row = SENTENCES[String(id)];
  if (!row) throw new Error(`lane5 sentence missing for ${id}`);
  return row;
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  const [ws, n] = String(id).split(':');
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === String(n));
  if (!req) throw new Error(`ledger row ${id} must exist in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Flip-safe gap ties (b34/b35/b36 + sibling-lane pattern): the auditor-gated apply flips accepted
// rows to done once this batch closes, so the ledger status must never be hard-pinned to 'partial'.
// While a row is partial its recorded gap must still name the row — for the "no test proves, as a
// distinct case" / "no test body demonstrating this behaviour" families the tie fragment is a
// literal fragment OF that sentence (the gap quotes it, truncated); rows with bespoke gap wording
// carry a distinctive piece of the recorded gap itself. All 20 fragments were verified contained
// in the current ledger gaps at write time.
export const GAP_TIE = {
  'V5-10:051': 'no test reassesses an inventory change that expands callers',
  'V5-10:052': 'scope-minimisation instruction; no test proves it',
  'V5-10:112': 'Reassess the chosen change for candidate drift and scope if it expands affected callers, s',
  'V5-10:160': 'Keep the owner of applicability and existing gates responsible for canonical state and per',
  'V5-10:161': 'Evidence that the Final native-exit verification workstream',
  'V5-10:173': 'Reassess the chosen change for final native-exit verification if it expands affected calle',
  'V5-10:174': 'Scope final native-exit verification to the smallest actual code or configuration change t',
  'V5-10:190': 'Keep the owner of package and registry provenance responsible for canonical state and perm',
  'V5-10:193': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction ',
  'V5-14:050': 'owner choice/default under input/capability change not inspected',
  'V5-14:051': 'Reassess the chosen change for decision precedence if it expands affected callers, supported behavio',
  'V5-14:064': 'normal dispatcher picking it up not shown',
  'V5-14:132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps auth',
  'V5-14:172': 'Inspect how task state, queue, and continuation owner behaves if input or capability changes between',
  'V5-14:173': 'Reassess the chosen change for permission wait and independent progress if it expands affected calle',
  'V5-15:052': 'Scope project and master binding to the smallest actual code or configuration change that fulfills i',
  'V5-15:071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps elig',
  'V5-15:084': 'Limit changes to the affected one or more owners.',
  'V5-15:086': 'Avoid unnecessary cross-module churn and new abstractions.',
  'V5-15:223': 'Confirm required behavior, ordinary callers, and valid existing user state.',
};

// Sentence identity for one pooled row (the closure bar): raw sha256(master sentence) 16-hex
// prefix === the row's ledger textSha on BOTH statuses; while the row is partial the gap tie is
// asserted, and a done row is accepted with the tie carried by the closure record. Any other
// status (na/open) is still a hard error.
export const expectRowIdentity = (id) => {
  const row = ledgerRow(id);
  const got = sha16(sentenceOf(id));
  if (got !== row.textSha) throw new Error(`${id} raw sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  if (row.status === 'partial') {
    const fragment = GAP_TIE[String(id)];
    if (!fragment || !String(row.gap ?? '').replace(/\s+/g, ' ').includes(fragment)) throw new Error(`${id} partial ledger gap must still name this row (fragment: ${fragment ?? 'unregistered'}) — got: ${String(row.gap ?? '').replace(/\s+/g, ' ').slice(0, 200)}`);
  } else if (row.status !== 'done') {
    throw new Error(`${id} unexpected ledger status '${row.status}' (expected the pooled 'partial' row pre-flip or 'done' post-flip)`);
  }
  return row;
};

// Mutation-kill proof (b34/b35/b36 kill() pattern): body runs green against the REAL shipped code;
// kill() runs the SAME body against the in-test broken variant (the named mutant class) and
// requires the body to FAIL there. A negative assert that cannot fire proves nothing.
export const kill = (what, body) => {
  let fired = false;
  let message = '';
  try {
    body();
  } catch (error) {
    fired = true;
    message = String(error?.message ?? '').split('\n')[0];
  }
  if (!fired) throw new Error(`mutation-kill (${what}): the paired negative assert must fire on the broken variant${message ? ` — it did not (last message: ${message})` : ''}`);
};

// Temp-dir fixture helper with teardown (every fixture releases what it builds).
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    teardown: () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); },
  };
};

// A disposable git project root (a real candidate state for evidence/provenance binding): git init
// -b main, identity config, one seeded commit. `git` helper runs in that root.
export const makeGitProject = (tracker, name, { files = { 'src/a.js': 'export const a = 1;\n', 'README.md': '# fixture\n' } } = {}) => {
  const root = tracker.tmp(`ukit-b37-l5-${name}-`);
  const git = (args) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return String(r.stdout ?? '').trim();
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@example.invalid']);
  git(['config', 'user.name', 'T']);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  return { root, git };
};

// Give a mission root a real candidate state (git + seed commit) so candidateOf()/bindFiles()
// bind evidence to a real candidate. Called AFTER the mission journal exists: mission files are
// untracked and candidateOf() hashes only `git diff HEAD`, so journal writes never drift it.
export const gitifyMissionRoot = (projectRoot, { file = 'src/a.js', content = 'export const a = 1;\n' } = {}) => {
  fs.mkdirSync(path.join(projectRoot, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, file), content);
  const git = (args) => {
    const r = spawnSync('git', ['-C', projectRoot, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return String(r.stdout ?? '').trim();
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@example.invalid']);
  git(['config', 'user.name', 'T']);
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  return { git };
};

// Relative file list of a directory tree (for before/after file-set assertions).
export const walkFiles = (dir, pre = '') =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walkFiles(path.join(dir, e.name), `${pre}${e.name}/`) : [`${pre}${e.name}`]);

// Mission flow re-exports (the _wp3-helpers capture path: recordPrompt -> applyPrompt -> persist).
export const missionSetup = wp3.setup;
export const missionFeed = wp3.feed;
export const missionCleanRoots = wp3.cleanRoots;
export const loadGraph = wp3.loadGraph;
export const persistGraph = wp3.persistGraph;
export const createGraph = wp3.createGraph;

// Bound AC evidence the real graph.recordEvidence accepts (C7 run binding + per-file hashes).
export const boundRunEvidence = ({ ref, files, kind = 'test', producer = null, command = '', extra = {} } = {}) => ({
  kind,
  ref,
  runBound: { exitCode: 0, via: 'run', ts: Date.now() },
  ...(files?.length ? { files } : {}),
  ...(producer ? { producer } : {}),
  ...(command ? { command } : {}),
  ...extra,
});

// ---------------------------------------------------------------------------
// Measured side in a fresh child process (b36 runMeasuredSide pattern, eval form): the driver
// source is a FIXED constant string per comparison (never built by interpolating into a loop);
// inputs reach it only via env (B37_ROOT / B37_FIXTURE / B37_SIDE). The child prints exactly one
// JSON line ({side, samplesMs, resource, counts, ...}) that the parent parses as the recorded
// observation. process.resourceUsage() is per-process, so each side runs in its own child.
// ---------------------------------------------------------------------------
export const runMeasuredEval = (code, { env = {}, timeout = 180_000 } = {}) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '--eval', code], {
    cwd: ROOT, encoding: 'utf8', timeout,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) throw new Error(`measured driver failed (exit ${r.status})\nstdout: ${r.stdout?.slice(-1200)}\nstderr: ${r.stderr?.slice(-1200)}`);
  const line = (r.stdout ?? '').split('\n').map((s) => s.trim()).filter(Boolean).pop();
  if (!line) throw new Error('measured driver printed no JSON line');
  return JSON.parse(line);
};

// The publish-guard subprocess (real entry point invocation; b34 runGuard shape).
export const GUARD = path.join(ROOT, 'scripts/release/publish-guard.mjs');
export const runGuard = (args, cwd, timeout = 60_000) =>
  spawnSync('node', [GUARD, ...args], { cwd, encoding: 'utf8', timeout });

// A disposable committed git consumer for verifier/guard fixtures (package.json + git seed).
export const makeGuardFixture = (tracker, name) => {
  const root = tracker.tmp(`ukit-b37-l5-guard-${name}-`);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-guard-fixture', version: '3.4.72' })}\n`);
  const git = (args) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return String(r.stdout ?? '').trim();
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@example.invalid']);
  git(['config', 'user.name', 'T']);
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  return { root, git };
};

// ---------------------------------------------------------------------------
// The REAL verifier harness (w108 pattern): a disposable committed git consumer + a stubbed
// yarn/npm toolchain on PATH + the repo's own scripts/release/verify-release.mjs entry point,
// run in the caller-provided consumer root (so file-set assertions can walk that root). Every
// phase of a 'pass' run ends in native exit 0 (a stub yarn that satisfies the core-batch queue).
// ---------------------------------------------------------------------------
const VERIFIER_ENV = { UKIT_VERIFY_CONCURRENCY: '1', UKIT_VERIFY_PROBE: 'b37-l5-161' };
const PASSING_YARN = [
  '#!/bin/sh',
  'if [ -n "$UKIT_CORE_QUEUE_DIR" ]; then',
  '  mkdir -p "$UKIT_CORE_QUEUE_DIR"',
  '  [ -f "$UKIT_CORE_QUEUE_DIR/queue.json" ] || printf \'[["fixture.test.js"]]\' > "$UKIT_CORE_QUEUE_DIR/queue.json"',
  '  : > "$UKIT_CORE_QUEUE_DIR/done-0"',
  'fi',
  'exit 0',
].join('\n');

// Run one real verifier pass in the given consumer root; returns the parsed result.json + the
// run evidence dir. `roots` collects every temp dir for teardown; the evidence dir (under
// os.tmpdir, outside the consumer) is removed after parse.
export const verifierPassIn = async (consumerRoot, roots) => {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b37-l5-bin-'));
  roots.push(binDir);
  const tool = (name, body) => {
    fs.writeFileSync(path.join(binDir, name), `#!/bin/sh\n${body}\n`);
    fs.chmodSync(path.join(binDir, name), 0o755);
  };
  tool('yarn', PASSING_YARN);
  tool('npm', 'exit 0');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/verify-release.mjs')], {
    cwd: consumerRoot, encoding: 'utf8', timeout: 180_000,
    env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}`, ...VERIFIER_ENV },
  });
  const evidenceDir = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
  if (!evidenceDir) throw new Error(`the verifier recorded no run evidence directory (exit ${r.status})\nstdout: ${r.stdout?.slice(-800)}\nstderr: ${r.stderr?.slice(-800)}`);
  roots.push(evidenceDir);
  const run = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'result.json'), 'utf8'));
  return { run, evidenceDir, exitCode: r.status, consumerRoot: fs.realpathSync(consumerRoot) };
};

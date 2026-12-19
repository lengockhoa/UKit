// @test-size small — shared read-only + harness helpers for the b36 lane-5 driving tests
// (obligation/closure distinct-case proofs, pool-plan §Lane 5, 18 rows, workstream V5-10).
// Vitest-free by design (plain Errors, b35 lane4-helpers.mjs pattern): assertions throw in-run
// as test failures.
//
// Lane-5 pool (every row's sentence sha16 re-verified at write time against
// docs/release/v5-trace/V5-10.json — 18/18 matched, status partial):
//   002 · 041 · 042 · 045 · 061 · 068 · 071 · 094 · 099 · 101 · 121 · 129 · 141 · 155 · 171 · 181 · 196 · 230
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import * as wp3 from '../../mission/_wp3-helpers.js';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_WS = 'V5-10';
export const TRACE_DIR = 'docs/release/v5-trace';

// Real runtime modules under test (imported through pathToFileURL so the drivers and tests share them).
export const runtimeUrl = (rel) => pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit', rel)).href;
export const scriptUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href;

// Lane-5 rows hash the RAW sentence: sha256(sentence) 16-hex prefix with NO whitespace folding.
// (Verified against V5-10.json: all 18 rows match raw; folding would break them — e.g. 171's
// U+2019 "repository’s" and the pool-plan's escaped "\|" cells.)
export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
// Byte-stability digest of a state object (b26 d-unaffected-state pattern).
export const digest = (v) => sha256(JSON.stringify(v));

// The lane-5 master sentences, byte-exact (copied from the pool-plan with "\|" unescaped).
export const SENTENCES = {
  '002': 'Your task is to close only when every applicable requirement has authentic current proof and correctly distinguish implementation, package, registry, and consumer evidence.',
  '041': '[Implement Obligation inventory] Establish the current implementation and expected effect of complete master, accepted steering, and canonical gate.',
  '042': 'Build from the immutable original and effective owner revision.',
  '045': 'Associate each requirement with intended behavior and evidence owner.',
  '061': '[Implement Receipt provenance] Establish the current implementation and expected effect of trusted job, attempt, owner, and executed scope.',
  '068': 'Keep the owner of receipt provenance responsible for canonical state and permit other roles to contribute scoped evidence.',
  '071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps receipt provenance.',
  '094': 'Use a credible measured comparison when selecting a new primitive for operation effect reconciliation and no false completion.',
  '099': 'Keep the owner of replay and uncertainty responsible for canonical state and permit other roles to contribute scoped evidence.',
  '101': '[Implement Candidate drift and scope] Establish the current implementation and expected effect of source, dirty inputs, configuration, and dependency impact.',
  '121': '[Implement Review disposition] Establish the current implementation and expected effect of Sol and required independent review gates.',
  '129': 'Keep the owner of review disposition responsible for canonical state and permit other roles to contribute scoped evidence.',
  '141': '[Implement Applicability and existing gates] Establish the current implementation and expected effect of task type, Playbook, and policy.',
  '155': 'Use a credible measured comparison when selecting a new primitive for task type, Playbook, and policy.',
  '171': 'Use the repository’s real schema and entry points for final native-exit verification where their semantics are sufficient.',
  '181': '[Implement Package and registry provenance] Establish the current implementation and expected effect of artifact verification, publish, and installed consumer.',
  '196': 'Compare package and registry provenance with related behavior that its existing callers legitimately depend on.',
  '230': 'Specify how normal sol-review or task entry to closure hands off a verified result or precise outstanding prerequisite to the next real caller.',
};

export const sentenceOf = (id) => {
  const row = SENTENCES[String(id)];
  if (!row) throw new Error(`lane5 sentence missing for V5-10:${id}`);
  return row;
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has(TRACE_WS)) ledgerCache.set(TRACE_WS, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${TRACE_WS}.json`), 'utf8')));
  const req = ledgerCache.get(TRACE_WS).requirements.find((r) => r.id === String(id));
  if (!req) throw new Error(`ledger row V5-10:${id} must exist in ${TRACE_DIR}/${TRACE_WS}.json`);
  return req;
};

// Flip-safe gap ties (b34/b35 + sibling-lane pattern): the auditor-gated apply flips accepted rows
// to done once this batch closes, so the ledger status must never be hard-pinned to 'partial'.
// While a row is partial its recorded gap must still name the row — where the gap quotes the master
// sentence (the "no test proves, as a distinct case" / Batch-23 shapes) the tie fragment is a
// literal fragment OF that sentence; rows 002/042/045/068 carry bespoke gap wording, so their
// fragment is a distinctive piece of the recorded gap itself. Once the row flips to done the tie is
// carried by the committed closure record, so the containment check is skipped. Every fragment is
// verified contained in the current ledger gap (all 18 rows checked at write time).
export const GAP_TIE = {
  '002': 'Integrated tests/consumer proof of the stated goal.',
  '041': 'effect of complete master, accepted steering, and canonical gate',
  '042': 'nothing shows work built from the original plus effective revision content',
  '045': 'each requirement associated with intended behaviour and an evidence owner',
  '061': 'effect of trusted job, attempt, owner, and executed scope',
  '068': 'owner of receipt provenance keeping canonical state while others contribute scoped evidence',
  '071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction',
  '094': 'Use a credible measured comparison when selecting a new primitive for operation effect reconciliation',
  '099': 'Keep the owner of replay and uncertainty responsible for canonical state and permit other roles to contribute',
  '101': 'effect of source, dirty inputs, configuration, and dependency impact',
  '121': 'effect of Sol and required independent review gates',
  '129': 'Keep the owner of review disposition responsible for canonical state and permit other roles to contribute',
  '141': 'effect of task type, Playbook, and policy',
  '155': 'Use a credible measured comparison when selecting a new primitive for task type, Playbook, and policy',
  '171': 'Use the repository’s real schema and entry points for final native-exit verification',
  '181': 'effect of artifact verification, publish, and installed consumer',
  '196': 'Compare package and registry provenance with related behavior that its existing callers',
  '230': 'Specify how normal sol-review or task entry to closure hands off a verified result',
};

// Sentence identity for one pooled row (the closure bar): raw sha256(master sentence) 16-hex
// prefix === the row's ledger textSha on BOTH statuses; while the row is partial the gap tie is
// asserted, and a done row is accepted with the tie carried by the closure record. Any other
// status (na/open) is still a hard error.
export const expectRowIdentity = (id) => {
  const row = ledgerRow(id);
  const got = sha16(sentenceOf(id));
  if (got !== row.textSha) throw new Error(`V5-10:${id} raw sha256(master sentence) prefix ${got} !== ledger textSha ${row.textSha}`);
  if (row.status === 'partial') {
    const fragment = GAP_TIE[String(id)];
    if (!fragment || !String(row.gap ?? '').includes(fragment)) throw new Error(`V5-10:${id} partial ledger gap must still name this row (fragment: ${fragment ?? 'unregistered'}) — got: ${String(row.gap ?? '').slice(0, 200)}`);
  } else if (row.status !== 'done') {
    throw new Error(`V5-10:${id} unexpected ledger status '${row.status}' (expected the pooled 'partial' row pre-flip or 'done' post-flip)`);
  }
  return row;
};

// Mutation-kill proof (b34/b35 kill() pattern): body runs green against the REAL shipped code;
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

// A disposable git project root (a real candidate state for evidence binding): git init -b main,
// identity config, one seeded commit. `write` overwrites a tracked file for drift drives.
export const makeGitProject = (tracker, name) => {
  const root = tracker.tmp(`ukit-b36-l5-${name}-`);
  const git = (args) => {
    const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return String(r.stdout ?? '').trim();
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@example.invalid']);
  git(['config', 'user.name', 'T']);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(root, 'README.md'), `# ${name} fixture\n`);
  git(['add', '-A']);
  git(['commit', '-qm', 'seed']);
  return { root, git };
};

// Give a mission root a real candidate state (git + seed commit) so candidateOf() binds evidence.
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
// The REAL verifier harness (w108 pattern, b33 m-measured-helpers): a disposable committed git
// consumer + a stubbed yarn/npm toolchain on PATH + the repo's own scripts/release/verify-release.mjs
// entry point. Outcome 'pass' | 'fail' | 'spawn-error'; 'spawn-error' gives the child a PATH with
// no yarn so spawn('yarn') fails with ENOENT (nativeExitCode null) — a non-native termination.
// Each outcome is captured ONCE per worker process (memoized) and torn down after parse.
// ---------------------------------------------------------------------------
const VERIFIER_ENV = { UKIT_VERIFY_CONCURRENCY: '1', UKIT_VERIFY_PROBE: 'b36-l5-171' };
const PASSING_YARN = [
  '#!/bin/sh',
  'if [ -n "$UKIT_CORE_QUEUE_DIR" ]; then',
  '  mkdir -p "$UKIT_CORE_QUEUE_DIR"',
  '  [ -f "$UKIT_CORE_QUEUE_DIR/queue.json" ] || printf \'[["fixture.test.js"]]\' > "$UKIT_CORE_QUEUE_DIR/queue.json"',
  '  : > "$UKIT_CORE_QUEUE_DIR/done-0"',
  'fi',
  'exit 0',
].join('\n');

export const verifierRunCapture = async (outcome) => {
  const roots = [];
  try {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b36-l5-ver-${outcome}-`));
    const binDir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b36-l5-bin-${outcome}-`));
    roots.push(root, binDir);
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
    spawnSync('git', ['init', '-q', root]);
    spawnSync('git', ['-C', root, 'add', 'package.json']);
    spawnSync('git', ['-C', root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1']);
    const tool = (name, body, mode = 0o755) => {
      fs.writeFileSync(path.join(binDir, name), `#!/bin/sh\n${body}\n`);
      fs.chmodSync(path.join(binDir, name), mode);
    };
    // 'spawn-error' gives the child a PATH with NO yarn at all (git stays reachable via /usr/bin):
    // spawn('yarn') fails with ENOENT — a real non-native termination, never a stub exit code.
    const spawnError = outcome === 'spawn-error';
    if (!spawnError) {
      if (outcome === 'pass') tool('yarn', PASSING_YARN);
      else tool('yarn', 'echo "yarn stub boom: 3 failing" >&2\nexit 1');
      tool('npm', 'exit 0');
    }
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/verify-release.mjs')], {
      cwd: root, encoding: 'utf8', timeout: 120_000,
      env: { ...process.env, PATH: spawnError ? '/usr/bin:/bin:/usr/sbin' : `${binDir}${path.delimiter}${process.env.PATH}`, ...VERIFIER_ENV },
    });
    const evidenceDir = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
    if (!evidenceDir) throw new Error(`the verifier recorded no run evidence directory (exit ${r.status})\nstdout: ${r.stdout?.slice(-800)}\nstderr: ${r.stderr?.slice(-800)}`);
    roots.push(evidenceDir);
    const run = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'result.json'), 'utf8'));
    const failedIdx = run.phases.findIndex((p) => p.nativeExitCode !== 0 || p.terminationReason !== 'native-exit');
    const failedPhase = failedIdx >= 0 ? run.phases[failedIdx] : null;
    return {
      outcome, run, evidenceDir, failedIdx, failedPhase,
      phaseLog: failedPhase ? fs.readFileSync(path.join(evidenceDir, `phase-${failedIdx}.log`), 'utf8') : null,
      invocation: run.invocation,
      // Realpath now (before teardown): macOS /var/folders -> /private/var/folders.
      consumerRoot: fs.realpathSync(root),
    };
  } finally {
    for (const p of roots) fs.rmSync(p, { recursive: true, force: true });
  }
};

const captureMemo = new Map();
export const memoizedVerifierRun = (outcome) => {
  if (!captureMemo.has(outcome)) {
    captureMemo.set(outcome, verifierRunCapture(outcome).catch((e) => { captureMemo.delete(outcome); throw e; }));
  }
  return captureMemo.get(outcome);
};

// ---------------------------------------------------------------------------
// The packaged-artifact harness (b34 p-finalcheck-harness pattern): one real `npm pack` of the
// current candidate per worker process — artifact bytes, sha256, extracted file list, and a
// candidate fingerprint over the sorted packaged contents.
// ---------------------------------------------------------------------------
let packCtx = null;
let packPromise = null;

const walkFiles = (dir, pre = '') =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walkFiles(path.join(dir, e.name), `${pre}${e.name}/`) : [`${pre}${e.name}`]);

const buildPack = () => {
  const packDir = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b36-l5-pack-')));
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  const tarballSha = createHash('sha256').update(fs.readFileSync(tgz)).digest('hex');
  const extractDir = path.join(packDir, 'extract');
  fs.mkdirSync(extractDir);
  execFileSync('tar', ['-xzf', tgz, '-C', extractDir], { timeout: 120_000 });
  const packagedRoot = path.join(extractDir, 'package');
  const hash = createHash('sha256');
  const packagedFiles = walkFiles(packagedRoot).sort();
  for (const rel of packagedFiles) {
    hash.update(JSON.stringify(rel));
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(packagedRoot, rel)));
    hash.update('\0');
  }
  return {
    packDir, tgz, tarballSha, packagedRoot, packagedFiles,
    packagedFingerprint: hash.digest('hex'),
    packagedPackageJson: JSON.parse(fs.readFileSync(path.join(packagedRoot, 'package.json'), 'utf8')),
    repoPackageJson: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')),
  };
};

export const ensurePacked = () => {
  packPromise ??= Promise.resolve().then(() => { packCtx = buildPack(); return packCtx; });
  return packPromise;
};
export const disposePacked = () => {
  if (packCtx?.packDir) fs.rmSync(packCtx.packDir, { recursive: true, force: true });
  packCtx = null;
  packPromise = null;
};

// The publish-guard subprocess (real entry point invocation; b34 runGuard shape).
export const GUARD = path.join(ROOT, 'scripts/release/publish-guard.mjs');
export const runGuard = (args, cwd = ROOT, timeout = 60_000) =>
  spawnSync('node', [GUARD, ...args], { cwd, encoding: 'utf8', timeout });

// A publish-review receipt fixture the guard parses (its validation order is
// schema -> version -> candidate -> verdict -> reviewer fields, so a leg can target one check).
export const receiptFixture = (file, { schema = 'ukit-release-review-receipt/1', version, candidate, verdict = 'APPROVED', reviewerModel = 'reviewer-x', executorModel = 'executor-x', extra = {} } = {}) => {
  const receipt = { schema, version, candidate, verdict, reviewer: { model: reviewerModel, executorModel }, reviewedAt: new Date().toISOString(), ...extra };
  fs.writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`);
  return receipt;
};

// Run one measured side in a fresh child process: the driver prints exactly one JSON line
// ({side, samplesMs, resource, counters, ...}); the parent parses it as the recorded observation.
export const runMeasuredSide = (driverPath, { env = {}, timeout = 120_000 } = {}) => {
  const r = spawnSync(process.execPath, [driverPath], { cwd: ROOT, encoding: 'utf8', timeout, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`measured driver ${path.basename(driverPath)} failed (exit ${r.status})\nstdout: ${r.stdout?.slice(-1200)}\nstderr: ${r.stderr?.slice(-1200)}`);
  const line = (r.stdout ?? '').split('\n').map((s) => s.trim()).filter(Boolean).pop();
  if (!line) throw new Error(`measured driver ${path.basename(driverPath)} printed no JSON line`);
  return JSON.parse(line);
};

import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, mkdtempSync, openSync, closeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { candidateFingerprint } from './candidate-state.mjs';
import { engageFreeze } from './freeze.mjs';
import { npmCacheDir, npmRegistryEnv, releaseSteps } from './release-steps.mjs';
import { runTmpPreflight } from './tmp-preflight.mjs';
import { foldPending, undoneChunks } from './core-plan.mjs';
import { adaptiveHeavyCap, buildEdges, carriedPhases, defaultConcurrency, heavyConcurrency, runDag } from './release-dag.mjs';

const rootDir = process.cwd();

// Every program started here runs in a process group of its own (the deadline kills the whole tree), so a Ctrl-C or a closed
// terminal does not reach it: end those groups before this process ends, or a phase keeps running without a lock or a freeze.
const liveChildren = new Set();
function killTree(child) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { liveChildren.forEach(killTree); process.exit(130); });

const STEP_TIMEOUT_MS = Number(process.env.UKIT_VERIFY_STEP_TIMEOUT_MS) || 10 * 60 * 1000; // 10 min
const REGISTRY_TIMEOUT_MS = Number(process.env.UKIT_VERIFY_REGISTRY_TIMEOUT_MS) || 60 * 1000; // 1 min
const PACK_TIMEOUT_MS = Number(process.env.UKIT_VERIFY_PACK_TIMEOUT_MS) || 3 * 60 * 1000;

const postPublish = process.argv.includes('--post-publish');
// Collect-all: run every phase to completion and report ALL failures (default: first failure aborts siblings).
const collectAll = process.argv.includes('--collect-all') || process.env.UKIT_VERIFY_COLLECT_ALL === '1';

// The result.json of an earlier run on the same bytes that did not finish: only what it leaves open runs.
const resumeFile = process.argv.includes('--resume') ? process.argv[process.argv.indexOf('--resume') + 1] ?? '' : null;

// --suite <dir>: every test phase checks a finished whole-suite run on GitHub for this commit instead of running the files here.
// Without it every test runs on this machine: only for a runner, never on the owner's Mac.
const suiteDir = process.argv.includes('--suite') ? path.resolve(process.argv[process.argv.indexOf('--suite') + 1] ?? '') : null;

if (postPublish) {
  const localVersion = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')).version;
  const registryVersion = await readRegistryVersion();

  console.log(`[release:verify] Registry parity (post-publish)`);
  console.log(`[release:verify] package.json   = ${localVersion}`);
  console.log(`[release:verify] npm registry   = ${registryVersion}`);

  if (registryVersion !== localVersion) {
    console.error(
      `[release:verify] FAILED: registry version ${registryVersion} !== package.json ${localVersion}`,
    );
    process.exit(1);
  }
  // Dist-tag `latest` and the published tarball integrity must match this exact candidate (local pack).
  const meta = parseJson(await readBounded('npm', ['view', `@ngockhoale/ukit@${localVersion}`, 'dist-tags', 'dist.integrity', '--json'], REGISTRY_TIMEOUT_MS));
  const packed = parseJson(await readBounded('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], PACK_TIMEOUT_MS));
  const latest = meta?.['dist-tags']?.latest ?? '<unavailable>';
  const published = meta?.['dist.integrity'] ?? '<unavailable>';
  const local = (Array.isArray(packed) ? packed[0]?.integrity : null) ?? '<unavailable>';
  console.log(`[release:verify] dist-tag latest = ${latest}`);
  console.log(`[release:verify] integrity      = ${published === local ? 'match' : `registry ${published} != local pack ${local}`}`);
  if (latest !== localVersion || published === '<unavailable>' || published !== local) {
    console.error('[release:verify] FAILED: dist-tag latest or tarball integrity does not match this candidate');
    process.exit(1);
  }
  // --source-parity (PROJECT_IMPORTANT §4.3): the git tag v<version> is HEAD (the packed tree) with no packaged file
  // modified, exists on origin at the same commit, and the latest published GitHub Release is that tag (not a
  // draft/prerelease). Any unreadable source fails closed.
  if (process.argv.includes('--source-parity')) {
    const tag = `v${localVersion}`;
    const localSha = (await readBounded('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], REGISTRY_TIMEOUT_MS)).trim() || '<missing>';
    const remote = await readBounded('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`], REGISTRY_TIMEOUT_MS);
    const refs = Object.fromEntries(remote.split('\n').filter(Boolean).map((l) => l.split(/\s+/).reverse()));
    const remoteSha = refs[`refs/tags/${tag}^{}`] ?? refs[`refs/tags/${tag}`] ?? '<missing>';
    const releases = parseJson(await readBounded('gh', ['release', 'list', '--limit', '30', '--json', 'tagName,isLatest,isDraft,isPrerelease'], REGISTRY_TIMEOUT_MS));
    const release = Array.isArray(releases) ? releases.find((r) => r.tagName === tag) : null;
    const ghLatest = Array.isArray(releases) ? (releases.find((r) => r.isLatest)?.tagName ?? '<none>') : '<unavailable>';
    // The integrity check above packs the working tree: the tag only proves provenance when it names HEAD and no
    // packaged file differs from HEAD (tracked edits or untracked files inside the pack list).
    const head = (await readBounded('git', ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], REGISTRY_TIMEOUT_MS)).trim() || '<missing>';
    const packedFiles = new Set((Array.isArray(packed) ? packed[0]?.files ?? [] : []).map((f) => f.path));
    const status = await readChecked('git', ['status', '--porcelain', '--untracked-files=all', '-z'], REGISTRY_TIMEOUT_MS);
    const changedPaths = [];
    const entries = status.stdout.split('\0');
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e) continue;
      changedPaths.push(e.slice(3));
      if (/^[RC]|^.[RC]/.test(e)) changedPaths.push(entries[++i] ?? ''); // rename/copy: the original path follows
    }
    // An unreadable status (timeout, non-zero exit) fails closed: it is never taken as a clean tree.
    const dirty = status.ok ? changedPaths.filter((p) => packedFiles.has(p)) : ['<git status unavailable>'];
    console.log(`[release:verify] git tag local  = ${tag} ${localSha}`);
    console.log(`[release:verify] git HEAD       = ${head}${dirty.length ? ` (packaged files differ from HEAD: ${dirty.slice(0, 5).join(', ')})` : ''}`);
    console.log(`[release:verify] git tag origin = ${remoteSha}`);
    console.log(`[release:verify] GitHub latest  = ${ghLatest}${release ? (release.isDraft ? ' (tag release is a draft)' : release.isPrerelease ? ' (tag release is a prerelease)' : '') : ` (no release for ${tag})`}`);
    if (localSha === '<missing>' || head !== localSha || packedFiles.size === 0 || dirty.length || remoteSha !== localSha || !release || release.isDraft || release.isPrerelease || ghLatest !== tag) {
      console.error(`[release:verify] FAILED: git tag/GitHub Release parity does not match ${tag}`);
      process.exit(1);
    }
  }

  console.log('\n[release:verify] All release checks passed.');
  process.exit(0);
}


let lockPath = null;
function acquireVerifyLock() {
  if (process.env.UKIT_RELEASE_VERIFY_ACTIVE === '1' || process.env.VITEST || process.env.UKIT_VERIFY_NO_LOCK === '1') return;
  lockPath = path.join(os.tmpdir(), `ukit-release-verify-${crypto.createHash('sha1').update(rootDir).digest('hex').slice(0, 10)}.lock`);
  if (existsSync(lockPath)) {
    const pid = Number(readFileSync(lockPath, 'utf8').trim());
    let alive = false;
    try { process.kill(pid, 0); alive = Number.isInteger(pid) && pid > 0 && pid !== process.pid; } catch { /* stale */ }
    if (alive) {
      console.error(`[release:verify] another release:verify is already running for this repo (pid ${pid}). Wait for it (or read its output) — do NOT start a second full run; two concurrent suites slow each other and cause flaky failures.`);
      process.exit(3);
    }
  }
  writeFileSync(lockPath, String(process.pid));
  process.env.UKIT_RELEASE_VERIFY_ACTIVE = '1';
  const release = () => { try { if (readFileSync(lockPath, 'utf8').trim() === String(process.pid)) unlinkSync(lockPath); } catch { /* gone */ } };
  process.on('exit', release);
}

acquireVerifyLock();

// A bloated os.tmpdir() (leaked fixtures) slows hooks past their deadline; prune stale UKit fixtures first.
if (!process.env.VITEST && process.env.UKIT_VERIFY_NO_TMP_PREFLIGHT !== '1') {
  try { runTmpPreflight(); } catch (error) { console.warn(`[release:verify] tmp preflight skipped: ${error.message}`); }
}

const steps = suiteDir ? releaseSteps.map(({ fromSuite, ...s }) => (fromSuite ? { ...s, command: process.execPath, args: ['scripts/release/suite-evidence.mjs', suiteDir, ...fromSuite] } : s)) : releaseSteps;

const runDirectory = mkdtempSync(path.join(os.tmpdir(), 'ukit-release-run-'));
// Only the core lanes share the work queue; other phases (and test children they spawn) never see it.
const coreQueueDir = path.join(runDirectory, 'core-queue');
const isCoreLane = (step) => step.label.startsWith('Core test suite');
const candidate = candidateFingerprint(rootDir);
// Invocation provenance: how this run was launched and under which platform/toolchain/configuration it executed.
// Only UKIT_VERIFY_* knobs are recorded (never the wider environment, which may carry credentials).
function gitHeadOrNull() {
  try { return execFileSync('git', ['-C', rootDir, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
}
function fileShaOrNull(rel) {
  try { return crypto.createHash('sha256').update(readFileSync(path.join(rootDir, rel))).digest('hex'); } catch { return null; }
}
const invocation = {
  argv: process.argv.slice(2), cwd: rootDir, node: process.version, platform: process.platform, arch: process.arch,
  coreTests: suiteDir ? 'whole suite on GitHub' : 'this machine', osRelease: os.release(), cpus: os.cpus().length, totalMemMb: Math.round(os.totalmem() / 1048576), gitHead: gitHeadOrNull(),
  installed: fileShaOrNull('yarn.lock') && fileShaOrNull('node_modules/.yarn-integrity'), collectAll, config: Object.fromEntries(Object.entries(process.env).filter(([k]) => /^UKIT_VERIFY_/.test(k)).sort()),
};
const run = { pid: process.pid, candidate, invocation, startedAt: new Date().toISOString(), phase: null, result: 'running', exitCode: null, expectedPhases: steps.length, phases: [] };
// Replaced in one step: a phase (or --resume) that reads the record while it is written must not see an empty file.
const persistRun = () => { const file = path.join(runDirectory, 'result.json'); writeFileSync(`${file}.tmp`, `${JSON.stringify(run, null, 2)}\n`); renameSync(`${file}.tmp`, file); };
persistRun();
const none = () => steps.map(() => null);
const earlier = resumeFile === null ? { phases: none(), reason: null } : (() => {
  let previous; try { previous = JSON.parse(readFileSync(resumeFile, 'utf8')); } catch { return { phases: none(), reason: 'the earlier result.json cannot be read' }; }
  return carriedPhases({ steps, previous, candidate, invocation, coreDone: (from) => undoneChunks(path.join(path.dirname(path.resolve(from ?? resumeFile)), 'core-queue'))?.length === 0 });
})();
if (resumeFile !== null) run.resumed = { from: path.resolve(resumeFile), carried: earlier.phases.filter(Boolean).map((p) => p.label), reason: earlier.reason };
run.coreTests = invocation.coreTests;
const thaw = engageFreeze(rootDir, { candidate });
process.on('exit', thaw);
console.log(`[release:verify] Candidate ${candidate}; run evidence ${runDirectory}`);
if (resumeFile !== null) console.log(`[release:verify] Resume: ${run.resumed.carried.length} of ${steps.length} phases carried over${earlier.reason ? ` (${earlier.reason})` : ''}`);
process.on('exit', (code) => {
  run.exitCode = code;
  if (run.result === 'running') run.result = 'failed';
  if (run.result !== 'passed' && !run.gate) run.gate = { decision: 'refuse', reason: `verifier exited ${code} before a PASS` };
  run.finishedAt = new Date().toISOString();
  persistRun();
});
function candidateDrifted() {
  if (candidateFingerprint(rootDir) === candidate) return false;
  console.error('[release:verify] FAILED: candidate changed during verification; no PASS applies to the current bytes.');
  return true;
}
function assertCandidate() {
  if (candidateFingerprint(rootDir) !== candidate) {
    console.error('[release:verify] FAILED: candidate changed during verification; no PASS applies to the current bytes.');
    process.exit(1);
  }
}

// Hook point: a release-worktree preflight (scripts/release/prepare-release-worktree.mjs, lives on
// branch v5/relprep) would run here, before the candidate is frozen into phases. Not integrated at this base.

let memoryProbe = () => null;
try {
  const tb = await import(pathToFileURL(path.join(rootDir, 'template_project/.claude/ukit/index/test-batches.mjs')).href);
  memoryProbe = tb.availableMemoryMb;
} catch { /* optional: without a probe the cap uses cpu count only */ }
const cap = defaultConcurrency({ freeMemMb: memoryProbe() });
const staticHeavyCap = heavyConcurrency({ cap });
const heavyCap = ({ runningHeavy = 0, ownLoad = null } = {}) => adaptiveHeavyCap({ cap, freeMemMb: memoryProbe(), runningHeavy, ownLoad });
const MIN_FREE_MB = 800; // do not start another heavy phase while the machine is nearly out of memory
const canStart = () => { const mb = memoryProbe(); return mb == null || mb >= MIN_FREE_MB; };
try { foldPending(rootDir); } catch { /* timing history is a planning hint only */ }
const edges = buildEdges(steps);
const results = new Array(steps.length).fill(null);
const t0 = Date.now();
const fmt = (ms) => `${(ms / 1000).toFixed(1)}s`;
console.log(`[release:verify] DAG: ${steps.length} phases${collectAll ? ', collect-all (every phase runs; all failures reported)' : ''}, concurrency cap ${cap} (heavy phases adaptive, now ${heavyCap()}; static ${staticHeavyCap}); per-phase logs in ${runDirectory}`);
const running = new Set();
let firstFailure = null;
const livePhase = () => { if (firstFailure !== null) return; run.phase = [...running].map((i) => steps[i].label).join(' | ') || null; };

async function executeStep(index, signal) {
  const step = steps[index];
  if (candidateDrifted()) return false; // never start a phase on changed bytes; running siblings still get recorded
  if (earlier.phases[index]) {
    results[index] = { ...earlier.phases[index], carriedFrom: earlier.phases[index].carriedFrom ?? path.resolve(resumeFile) };
    run.phases = results.filter(Boolean); persistRun();
    console.log(`[release:verify] CARRIED [${index + 1}/${steps.length}] ${step.label} (passed on these exact bytes at ${results[index].finishedAt})`);
    return true;
  }
  const logFile = path.join(runDirectory, `phase-${index}.log`);
  const env = { ...step.env, ...(isCoreLane(step) ? { UKIT_CORE_QUEUE_DIR: coreQueueDir, ...(suiteDir ? { UKIT_CORE_SUITE_DIR: suiteDir } : {}) } : {}), UKIT_RELEASE_VERIFY: '1', UKIT_VERIFY_PROGRESS_FILE: path.join(runDirectory, `phase-${index}-progress.json`) };
  // Only this run's core lanes may see a queue dir: an inherited one (verifier nested inside an outer lane) must not leak.
  if (!isCoreLane(step)) delete env.UKIT_CORE_QUEUE_DIR;
  if (!isCoreLane(step) || !suiteDir) delete env.UKIT_CORE_SUITE_DIR;
  const candidateBefore = candidateFingerprint(rootDir);
  const startedAt = new Date().toISOString();
  running.add(index); livePhase(); persistRun();
  console.log(`[release:verify] START  [${index + 1}/${steps.length}] ${step.label} (+${fmt(Date.now() - t0)}) > ${step.command} ${step.args.join(' ')}`);
  const phaseResult = await runStep({ ...step, env }, logFile, signal);
  const candidateAfter = candidateFingerprint(rootDir);
  const finishedAt = new Date().toISOString();
  running.delete(index); livePhase();
  const ok = phaseResult.nativeExitCode === 0 && phaseResult.terminationReason === 'native-exit' && !phaseResult.signal;
  const entry = { label: step.label, command: step.command, args: step.args, ...phaseResult, startedAt, finishedAt, logFile, candidate, candidateBefore, candidateAfter };
  if (firstFailure !== null && !collectAll) {
    // Late or aborted sibling after the run already failed: its output is never merged into phases.
    run.discardedPhases = [...(run.discardedPhases ?? []), entry];
    persistRun();
    console.error(`[release:verify] DISCARDED [${index + 1}/${steps.length}] ${step.label} (finished after the run failed; not merged)`);
    return false;
  }
  results[index] = entry;
  run.phases = results.filter(Boolean);
  run.phaseResult = phaseResult;
  if (!ok) { if (firstFailure === null) { firstFailure = index; run.phase = step.label; } run.failedPhases = [...(run.failedPhases ?? []), step.label]; }
  persistRun();
  console.log(`[release:verify] ${ok ? 'FINISH' : 'FAILED'} [${index + 1}/${steps.length}] ${step.label} elapsed ${fmt(phaseResult.elapsedMs)} (+${fmt(Date.now() - t0)})`);
  if (!ok) {
    let tail = '';
    try { tail = readFileSync(logFile, 'utf8').split('\n').slice(-60).join('\n'); } catch { /* no log */ }
    console.error(`[release:verify] --- log tail: ${logFile} ---\n${tail}\n[release:verify] --- end log tail ---`);
  }
  if (ok && candidateDrifted()) { if (firstFailure === null) { firstFailure = index; run.phase = step.label; } return false; }
  return ok;
}

const dag = await runDag({ steps, edges, cap, heavyCap, execute: executeStep, canStart, collectAll });
try { foldPending(rootDir); } catch { /* best effort */ }
if (dag.failed !== null) {
  run.result = 'failed';
  persistRun();
  if (collectAll) {
    console.error(`[release:verify] FAILED: ${dag.failedAll.length} of ${steps.length} phase(s) failed:`);
    for (const i of dag.failedAll) console.error(`[release:verify]   - [${i + 1}/${steps.length}] ${steps[i].label} (log ${path.join(runDirectory, `phase-${i}.log`)})`);
  }
  // Let nothing be scheduled; runDag already waited for running phases (aborted via signal).
  const skippedLabels = dag.skipped.map((i) => steps[i].label);
  run.skippedPhases = skippedLabels; // never run: recorded as not-run, never as passed
  run.gate = { decision: 'refuse', reason: `phase failed: ${steps[dag.failed].label}` };
  persistRun();
  console.error(`[release:verify] FAILED at step: ${steps[dag.failed].label}${skippedLabels.length ? `; not run: ${skippedLabels.length} phase(s)` : ''}`);
  console.error(`[release:verify] Same files again, only what is still open: yarn release:verify --resume ${path.join(runDirectory, 'result.json')}`);
  process.exit(results[dag.failed]?.nativeExitCode || 1);
}
assertCandidate();
if (steps.some((s, i) => isCoreLane(s) && !earlier.phases[i])) { // carried lanes: checked against the queue of the run they come from
  const undone = undoneChunks(coreQueueDir);
  if (undone === null || undone.length) {
    console.error(`[release:verify] FAILED: core work queue ${undone === null ? 'was never published' : `has ${undone.length} chunk(s) without a pass marker (${undone.map((i) => i + 1).join(', ')})`}; refusing PASS.`);
    process.exit(1);
  }
}
run.phases = results; // canonical releaseSteps order, one entry per official phase
if (run.phases.length !== steps.length || run.phases.some((p) => !p) || run.phases.some((p) => p.nativeExitCode !== 0 || p.signal)) {
  console.error('[release:verify] FAILED: a phase has no result; refusing PASS.');
  process.exit(1);
}
const mismatched = run.phases.filter((p) => p.candidate !== candidate || p.candidateBefore !== candidate || p.candidateAfter !== candidate);
if (mismatched.length) {
  console.error(`[release:verify] FAILED: ${mismatched.length} phase(s) did not run against the frozen candidate (${mismatched.map((p) => p.label).join('; ')}); refusing PASS.`);
  process.exit(1);
}
run.phase = null;
run.gate = { decision: 'pass', reason: `${steps.length} official phases ended in native exit 0 on candidate ${candidate}` };
run.result = 'passed';
persistRun();
console.log(`\n[release:verify] All release checks passed in ${fmt(Date.now() - t0)}.`);

function spawnBounded(command, args, opts, timeoutMs) {
  const child = spawn(command, args, { ...opts, detached: true });
  child.ukitTimedOut = false;
  const watchdog = setTimeout(() => {
    child.ukitTimedOut = true;
    if (!postPublish && opts.env?.UKIT_VERIFY_PROGRESS_FILE) try {
      const snapshot = execFileSync('ps', ['-axo', 'pid,ppid,pgid,stat,etime,time,comm'], {
        encoding: 'utf8', timeout: 1000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
      });
      writeFileSync(path.join(runDirectory, 'deadline-processes.txt'), snapshot);
    } catch (error) {
      writeFileSync(path.join(runDirectory, 'deadline-processes.txt'), `unavailable: ${error.code || error.message}\n`);
    }
    killTree(child);
  }, timeoutMs);
  watchdog.unref();
  // 'close' (not 'exit'): a reader settles on 'close', so the deadline must stay armed until the pipes drain too
  liveChildren.add(child);
  child.on('close', () => { clearTimeout(watchdog); liveChildren.delete(child); });
  child.on('error', () => { clearTimeout(watchdog); liveChildren.delete(child); });
  return child;
}

function runStep({ command, args, env }, logFile, signal) {
  return new Promise((resolve) => {
    const started = Date.now();
    const logFd = openSync(logFile, 'w');
    const child = spawnBounded(command, args, {
      cwd: rootDir,
      env,
      stdio: ['ignore', logFd, logFd],
    }, STEP_TIMEOUT_MS);
    let aborted = false;
    const onAbort = () => { aborted = true; try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } };
    if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
    const done = (result) => { try { closeSync(logFd); } catch { /* closed */ } signal?.removeEventListener('abort', onAbort); resolve(result); };

    child.on('exit', (code, sig) => {
      if (child.ukitTimedOut) {
        console.error(`[release:verify] step timed out after ${STEP_TIMEOUT_MS}ms — child killed; phase progress: ${env.UKIT_VERIFY_PROGRESS_FILE}`);
      }
      done({ pid: child.pid, nativeExitCode: code, signal: sig,
        terminationReason: child.ukitTimedOut ? 'phase-deadline' : aborted ? 'aborted-after-sibling-failure' : sig ? 'signal' : 'native-exit',
        elapsedMs: Date.now() - started });
    });
    child.on('error', (error) => {
      done({ pid: child.pid ?? null, nativeExitCode: null, signal: null, terminationReason: 'spawn-error', error: error.message, elapsedMs: Date.now() - started });
    });
  });
}

// Registry reads skip yarn v1's injected registry mirror (`yarn release:verify`), same as the staged release.
function registryEnv() { return { ...npmRegistryEnv(process.env), npm_config_cache: npmCacheDir }; } // hoisted: called from top-level code above

function readRegistryVersion() {
  return new Promise((resolve) => {
    const child = spawnBounded('npm', ['view', '@ngockhoale/ukit', 'version'], {
      cwd: rootDir,
      env: registryEnv(),
      stdio: ['ignore', 'pipe', 'inherit'],
    }, REGISTRY_TIMEOUT_MS);

    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('close', () => {
      if (child.ukitTimedOut) {
        console.error(`[release:verify] registry version check timed out after ${REGISTRY_TIMEOUT_MS}ms — child killed (check npm/network)`);
        resolve('<unavailable>');
        return;
      }
      const version = stdout.trim();
      resolve(version.length > 0 ? version : '<unavailable>');
    });
    child.on('error', () => resolve('<unavailable>'));
  });
}

function parseJson(text) { try { return JSON.parse(text); } catch { return null; } }
function readChecked(command, args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawnBounded(command, args, { cwd: rootDir, env: registryEnv(), stdio: ['ignore', 'pipe', 'ignore'] }, timeoutMs);
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('close', (code) => resolve({ ok: !child.ukitTimedOut && code === 0, stdout })); // close: stdout fully drained
    child.on('error', () => resolve({ ok: false, stdout: '' }));
  });
}
function readBounded(command, args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawnBounded(command, args, { cwd: rootDir, env: registryEnv(), stdio: ['ignore', 'pipe', 'ignore'] }, timeoutMs);
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('close', () => resolve(child.ukitTimedOut ? '' : stdout)); // close: stdout fully drained
    child.on('error', () => resolve(''));
  });
}

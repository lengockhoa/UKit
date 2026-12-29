#!/usr/bin/env node
/**
 * land-worktree.mjs — task-scoped, base-relative worktree landing
 * (C97 TASK-C97-009 · MODULE04-SPEC FR-M4-001/002/004 · §7–§14).
 *
 * The shipped 3c samples in handoff-fullstack.md / handoff-implement.md landed
 * executor work with `git -C "$WORKTREE" diff --name-only | ... cp ...`. That
 * enumerates only UNSTAGED tracked changes, so a committed milestone and a
 * staged change never arrived, a deletion could not be propagated by copying a
 * missing file, and whitespace/newline paths split on `read`. This helper
 * replaces that loop with one complete, deterministic contract:
 *
 *   node .claude/ukit/index/land-worktree.mjs --scope <json> --receipt <json>
 *
 * It snapshots the source worktree's FINAL content relative to an explicit,
 * immutable base commit — committed + staged + unstaged + nonignored untracked,
 * with deletions, rename origins (`--no-renames` → delete + add) and binary /
 * executable / symlink semantics — then applies that exact delta to a distinct
 * destination worktree in the same Git common repository. Nothing is landed
 * until the whole patch preflights; a receipt is written only after the landed
 * result is re-verified byte-exact. The source HEAD and index are never
 * modified, and no cleanup is performed here (that is TASK-C97-010).
 *
 * Safety posture (fail-closed, no mutation on any refusal):
 *   - one schema for scope + receipt (schemaVersion 1), fixed by SPEC §7;
 *   - explicit identities (base/heads/roots) — no cwd inference;
 *   - same Git common repository, distinct roots, base an ancestor of both heads;
 *   - tracked-clean destination; untracked files colliding with a target path
 *     (or under a target directory) refuse; unrelated untracked files tolerated;
 *   - every old/new delta path must be an approved target (no scope drift);
 *   - no symlink ancestor traversal for a target path;
 *   - receipt path must exist outside the source worktree and outside the target
 *     set, and must not already exist (exclusive creation);
 *   - all Git calls are bounded (timeout + kill), arguments are arrays — never
 *     shell interpolation; the isolated index is a task-owned temp file.
 *
 * CLI: node land-worktree.mjs --scope <json> --receipt <json> | --help
 * exit 0 landed/no-op; exit 2 validation/preflight/refusal; exit 1 runtime /
 * apply / receipt failure (never claimed as success). stdout is one JSON object:
 *   { status: "landed" | "refused" | "error", taskId, reason, changedPaths, receiptPath }
 * stderr is a bounded diagnostic that never includes file contents.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { reconcileTaskRecord } from '../runtime/task-record-reconciliation.mjs';
import { forceAddPresent, isInsideOrEqual, realPath, resolveReal } from './lib/kit.mjs';

const GIT_TIMEOUT_MS = (() => {
  const raw = Number(process.env.UKIT_LAND_GIT_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 20000;
})();
const MAX_BUFFER = 256 * 1024 * 1024;

const USAGE = `land-worktree.mjs — task-scoped base-relative worktree landing

Usage:
  node land-worktree.mjs --scope <json-path> --receipt <new-json-path>
  node land-worktree.mjs --adopt-applied --scope <json-path> --receipt <new-json-path>
  node land-worktree.mjs --reconcile-metadata <proof-json> --scope <json-path> --receipt <new-json-path>
  node land-worktree.mjs --help

Scope JSON (schemaVersion 1): taskId, baseCommit, sourceRoot, destinationRoot,
sourceHead, destinationHead, targetPaths[].
The receipt path must be a NEW file outside the source worktree and outside the
target set. Landing is refused (worker-not-terminated) while any delegated worker claim exists
for the task in the destination claims store (claims-unreadable if the store cannot be read); the
check and the landing mutation run under the same claims lock, so no claim transition can interleave.

--adopt-applied reconciles a landing whose bytes are ALREADY committed in the destination HEAD
without a receipt: nothing is applied; every delta path's blob+mode in the destination HEAD must equal
the source snapshot (else adopt-mismatch), and the receipt is explicitly marked adoption
"already-applied". Same worker-claim fence, scope and cleanliness checks as a normal landing.

--reconcile-metadata is a separate, no-apply history comparison. Proof schemaVersion:1 holds
records[{path,status?,additions[{text,evidence}]}] and evidence[{id,kind:"commit",commit,path,sha256}
or {id,kind:"file",path,sha256}]. Commit evidence must be retained destination history; file evidence
is a caller-pinned audit artifact, not independent semantic approval. Only this task record can have
evidenced blocked-status/append-only review or recovery progression; requirements/AC/dependencies
and existing verdict bytes remain exact. Audit provenance before supplying proof. Other delta paths
must be byte-identical. Receipt status is reconciled, NEVER landed, completion or cleanup authority.
Both modes retain the full scope; do not omit changed paths to make equality pass.

exit 0 landed/no-op/reconciled; exit 2 refusal/validation; exit 1 runtime error.`;

// --- bounded process helpers ------------------------------------------------

function gitText(dir, args, extraEnv) {
  const res = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    timeout: GIT_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_BUFFER,
    ...(extraEnv ? { env: { ...process.env, ...extraEnv } } : {}),
  });
  return res;
}

function gitBytes(dir, args, extraEnv) {
  return spawnSync('git', ['-C', dir, ...args], {
    encoding: 'buffer',
    timeout: GIT_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_BUFFER,
    ...(extraEnv ? { env: { ...process.env, ...extraEnv } } : {}),
  });
}

// --- exit contract -----------------------------------------------------------

class Refusal extends Error {} // exit 2 — validation / preflight / refusal
class RuntimeFailure extends Error {} // exit 1 — apply / receipt / verify failure

function emit(status, taskId, reason, changedPaths, receiptPath) {
  process.stdout.write(`${JSON.stringify({
    status,
    taskId: taskId ?? null,
    reason,
    changedPaths: changedPaths ?? [],
    receiptPath: receiptPath ?? null,
    ...(status === 'landed' && leftOut.length ? { leftOut } : {}),
  })}\n`);
}

function refuse(taskId, reason, diagnostic) {
  if (diagnostic) process.stderr.write(`land-worktree: ${reason}: ${diagnostic}\n`);
  emit('refused', taskId, reason, [], null);
  if (inClaimsLock) throw new LandExit(2);
  process.exit(2);
}

function runtimeError(taskId, reason, diagnostic) {
  if (diagnostic) process.stderr.write(`land-worktree: ${reason}: ${diagnostic}\n`);
  emit('error', taskId, reason, [], null);
  if (inClaimsLock) throw new LandExit(1);
  process.exit(1);
}

// --- args --------------------------------------------------------------------

const argv = process.argv.slice(2);
let scopePath = null;
let receiptPath = null;
let adoptApplied = false;
let leftOut = [];
let scopeTargets = [];
let reconciliationPath = null;
let reconciliationPreflight = false;
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === '--help' || a === '-h') {
    process.stdout.write(`${USAGE}\n`);
    process.exit(0);
  } else if (a === '--preflight') {
    reconciliationPreflight = true;
  } else if (a === '--reconcile-metadata') {
    reconciliationPath = argv[++i];
    if (!reconciliationPath) { process.stderr.write('land-worktree: missing reconciliation proof\n'); process.exit(2); }
  } else if (a === '--adopt-applied') {
    adoptApplied = true;
  } else if (a === '--scope') {
    scopePath = argv[++i];
    if (scopePath === undefined) { process.stderr.write('land-worktree: missing value for --scope\n'); process.exit(2); }
  } else if (a === '--receipt') {
    receiptPath = argv[++i];
    if (receiptPath === undefined) { process.stderr.write('land-worktree: missing value for --receipt\n'); process.exit(2); }
  } else {
    process.stderr.write(`land-worktree: unknown argument: ${a}\n${USAGE}\n`);
    process.exit(2);
  }
}
if (reconciliationPreflight && !reconciliationPath) {
  process.stderr.write('land-worktree: --preflight requires --reconcile-metadata\n');
  process.exit(2);
}
if (!scopePath || !receiptPath) {
  process.stderr.write(`land-worktree: --scope and --receipt are both required\n${USAGE}\n`);
  process.exit(2);
}

// Stale-worker landing authority. The trusted source is the hook-written claims store in the
// destination project (never caller-supplied flags): while ANY delegated worker claim for the task
// exists -- active, or expired (lease expiry is not proof the worker ended) -- landing is refused
// (worker-not-terminated). An unreadable store or unloadable runtime refuses too (fail closed).
// The check runs INSIDE the claims lock and the lock is held through apply+verify+receipt, so a
// claim transition (grant/takeover/release) cannot interleave with the landing mutation.
let inClaimsLock = false;
class LandExit extends Error { constructor(code) { super('land-exit'); this.exitCode = code; } }
const RUNTIME_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'runtime');
const LAND_LOCK_BUDGET_MS = 5000;

async function barrier(name) {
  const dir = process.env.UKIT_LAND_BARRIER_DIR; // deterministic race-test hook; inert when unset
  if (!dir) return;
  try { fs.writeFileSync(path.join(dir, `${name}.reached`), ''); } catch { return; } // bad dir == unset
  const go = path.join(dir, `${name}.go`);
  const end = Date.now() + 30000;
  while (!fs.existsSync(go) && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
}

async function workerAuthorityClear(taskId, root) {
  try {
    const mod = await import(pathToFileURL(path.join(RUNTIME_DIR, 'resumable-run.mjs')).href);
    const r = await mod.readTaskClaim(root, taskId);
    if (r.unreadable) return 'claims-unreadable';
    if (r.claimed && String(r.claim.owner || '').startsWith('deleg:')) return 'worker-not-terminated';
    return null;
  } catch { return 'claims-unreadable'; }
}

// --- scope validation --------------------------------------------------------

const SCOPE_KEYS = [
  'schemaVersion', 'taskId', 'baseCommit', 'sourceRoot', 'destinationRoot',
  'sourceHead', 'destinationHead', 'targetPaths',
];

function readScope() {
  let raw;
  try {
    raw = fs.readFileSync(scopePath, 'utf8');
  } catch (e) {
    refuse(null, 'invalid-scope', 'scope file unreadable');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    refuse(null, 'invalid-scope', 'scope is not valid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    refuse(null, 'invalid-scope', 'scope must be a JSON object');
  }
  for (const key of Object.keys(parsed)) {
    if (!SCOPE_KEYS.includes(key)) refuse(parsed.taskId, 'invalid-scope', `unknown key: ${key}`);
  }
  if (parsed.schemaVersion !== 1) refuse(parsed.taskId, 'invalid-scope', 'schemaVersion must be 1');
  const { taskId, baseCommit, sourceRoot, destinationRoot, sourceHead, destinationHead, targetPaths } = parsed;
  if (typeof taskId !== 'string' || !/^TASK-(?:[A-Z]\d{1,3}-)?\d{3,4}$/.test(taskId)) {
    refuse(taskId, 'invalid-scope', 'taskId must be an exact TASK-001 or TASK-C97-009 style token');
  }
  for (const [k, v] of Object.entries({ baseCommit, sourceRoot, destinationRoot, sourceHead, destinationHead })) {
    if (typeof v !== 'string' || v.length === 0) refuse(taskId, 'invalid-scope', `${k} must be a nonempty string`);
  }
  if (!Array.isArray(targetPaths) || targetPaths.length === 0) {
    refuse(taskId, 'invalid-scope', 'targetPaths must be a nonempty array');
  }
  const seen = new Set();
  for (const p of targetPaths) {
    if (typeof p !== 'string' || p.length === 0) refuse(taskId, 'invalid-scope', 'targetPaths entries must be nonempty strings');
    if (p.includes('\0')) refuse(taskId, 'invalid-scope', 'targetPaths entries must not contain NUL');
    if (p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)) refuse(taskId, 'invalid-scope', 'targetPaths must be repo-relative');
    const parts = p.split('/');
    if (parts.some((seg) => seg === '..' || seg === '.git' || seg === '')) {
      refuse(taskId, 'invalid-scope', `target path has a disallowed component: ${JSON.stringify(p)}`);
    }
    if (seen.has(p)) refuse(taskId, 'invalid-scope', `duplicate target path: ${JSON.stringify(p)}`);
    seen.add(p);
  }
  return { taskId, baseCommit, sourceRoot, destinationRoot, sourceHead, destinationHead, targetPaths };
}

// --- main --------------------------------------------------------------------

async function main() {
  const scope = readScope();
  const { taskId, targetPaths } = scope;
  const targets = new Set(targetPaths);

  // Receipt authority (SPEC §7): outside the source worktree and outside the
  // target set, and never an existing file (exclusive creation).
  const receiptAbs = resolveReal(receiptPath);
  if (fs.existsSync(receiptAbs)) refuse(taskId, 'receipt-exists', 'receipt path already exists');
  // Resolve the source root early so the receipt containment check is exact.
  const sourceRoot = realPath(scope.sourceRoot);
  if (isInsideOrEqual(receiptAbs, sourceRoot)) {
    refuse(taskId, 'receipt-in-source', 'receipt path is inside the source worktree');
  }

  // Roots must be real, registered, and distinct.
  if (!fs.existsSync(sourceRoot)) refuse(taskId, 'invalid-scope', 'sourceRoot does not exist');
  const destinationRoot = realPath(scope.destinationRoot);
  if (!fs.existsSync(destinationRoot)) refuse(taskId, 'invalid-scope', 'destinationRoot does not exist');
  if (sourceRoot === destinationRoot) refuse(taskId, 'same-root', 'source and destination roots are the same');

  // Receipt must not be equal to, inside, or a directory-ancestor of any target
  // path — nor share a target's directory, where landing writes (SPEC §7:
  // "equal to/inside any scope target path"; a receipt dropped in a directory
  // landing creates files in is not an authority location and could be
  // clobbered). The recommended location is coordinator-owned, outside both.
  const receiptRel = path.relative(destinationRoot, receiptAbs);
  if (receiptRel && receiptRel !== '..' && !receiptRel.startsWith(`..${path.sep}`) && !path.isAbsolute(receiptRel)) {
    const relPosix = receiptRel.split(path.sep).join('/');
    const receiptDir = path.posix.dirname(relPosix);
    for (const t of targetPaths) {
      if (relPosix === t
        || relPosix.startsWith(`${t}/`)
        || t.startsWith(`${relPosix}/`)
        || path.posix.dirname(t) === receiptDir) {
        refuse(taskId, 'receipt-in-target', 'receipt path is inside the target set');
      }
    }
  }

  // Same Git common repository (linked worktrees of one repo), distinct roots.
  const commonSrc = gitText(sourceRoot, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const commonDst = gitText(destinationRoot, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (commonSrc.status !== 0 || commonDst.status !== 0) {
    refuse(taskId, 'not-a-repo', 'a root is not a Git worktree');
  }
  if (realPath(commonSrc.stdout.trim()) !== realPath(commonDst.stdout.trim())) {
    refuse(taskId, 'other-repo', 'source and destination are not in the same Git common repository');
  }

  // Base commit must resolve and be an ancestor of BOTH worktree heads.
  const baseResolved = gitText(sourceRoot, ['rev-parse', '--verify', '--quiet', `${scope.baseCommit}^{commit}`]);
  if (baseResolved.status !== 0 || !baseResolved.stdout.trim()) {
    refuse(taskId, 'invalid-base', 'baseCommit does not resolve to a commit');
  }
  const base = baseResolved.stdout.trim();
  if (base !== scope.baseCommit) refuse(taskId, 'invalid-base', 'baseCommit must be the full resolved commit OID');

  const srcHeadActual = gitText(sourceRoot, ['rev-parse', 'HEAD']);
  const dstHeadActual = gitText(destinationRoot, ['rev-parse', 'HEAD']);
  if (srcHeadActual.status !== 0 || dstHeadActual.status !== 0) {
    refuse(taskId, 'head-drift', 'a worktree HEAD could not be resolved');
  }
  const srcHead = srcHeadActual.stdout.trim();
  const dstHead = dstHeadActual.stdout.trim();
  if (srcHead !== scope.sourceHead) refuse(taskId, 'head-drift', 'source HEAD does not match the scope');
  if (dstHead !== scope.destinationHead) refuse(taskId, 'head-drift', 'destination HEAD does not match the scope');
  for (const head of [srcHead, dstHead]) {
    if (gitText(sourceRoot, ['merge-base', '--is-ancestor', base, head]).status !== 0) {
      refuse(taskId, 'base-not-ancestor', 'baseCommit is not an ancestor of a worktree HEAD');
    }
  }

  // No unmerged index on either side.
  for (const root of [sourceRoot, destinationRoot]) {
    const unmerged = gitText(root, ['ls-files', '-u']);
    if (unmerged.status === 0 && unmerged.stdout.trim()) {
      refuse(taskId, 'unmerged-index', 'a worktree has unmerged index entries');
    }
  }

  // Snapshot the source's FINAL tree via an isolated, task-owned temp index.
  // Never the real index; never a source patch command.
  const tmpIndex = path.join(os.tmpdir(), `ukit-land-${process.pid}-${crypto.randomBytes(6).toString('hex')}.index`);
  let snapshotTree;
  try {
    const env = { GIT_INDEX_FILE: tmpIndex };
    for (const args of [['read-tree', 'HEAD'], ['add', '-A'], ['write-tree']]) {
      const r = gitText(sourceRoot, args, env);
      if (r.status !== 0) runtimeError(taskId, 'snapshot-failed', r.stderr.split('\n')[0]);
      if (args[0] === 'write-tree') snapshotTree = r.stdout.trim();
      if (args[0] === 'add') forceAdd(sourceRoot, env, stagedAdditions(sourceRoot), taskId, 'snapshot-failed');
    }
  } finally {
    try { fs.rmSync(tmpIndex, { force: true }); } catch { /* absent */ }
  }

  scopeTargets = targetPaths;
  leftOut = leftOutPaths(sourceRoot, snapshotTree, targetPaths);

  // Source concurrency detection: the source HEAD/index must still match the
  // fingerprint taken before the snapshot.
  if (gitText(sourceRoot, ['rev-parse', 'HEAD']).stdout.trim() !== srcHead) {
    refuse(taskId, 'source-drift', 'source HEAD changed during preflight');
  }

  // Deterministic delta: `--no-renames` makes rename = delete + add, so the
  // changed-path set and the scope-equality check are exact.
  const nameStatus = gitText(sourceRoot, ['diff', '--name-status', '-z', '--no-renames', base, snapshotTree]);
  if (nameStatus.status !== 0) runtimeError(taskId, 'diff-failed', nameStatus.stderr.split('\n')[0]);
  const deltaPaths = parseNameStatusZ(nameStatus.stdout);

  // Authority: every delta path must be an approved target (no scope expansion).
  for (const p of deltaPaths) {
    if (!targets.has(p)) refuse(taskId, 'scope-drift', `out-of-scope change: ${JSON.stringify(p)}`);
  }

  // Symlink-ancestor traversal: no target path may have a symlink parent in the
  // destination.
  for (const t of targetPaths) {
    const parts = t.split('/');
    let cur = destinationRoot;
    for (let i = 0; i < parts.length - 1; i += 1) {
      cur = path.join(cur, parts[i]);
      try {
        if (fs.lstatSync(cur).isSymbolicLink()) {
          refuse(taskId, 'symlink-ancestor', 'a target path has a symlink ancestor in the destination');
        }
      } catch { break; /* ancestor does not exist yet — fine */ }
    }
  }

  // Destination cleanliness (SPEC FR-M4-002): no tracked modification or staged
  // change anywhere; no untracked file colliding with an old/new target path or
  // living under a target directory. Unrelated untracked files are tolerated.
  const toleratedUntracked = checkDestinationClean(destinationRoot, targetPaths, taskId);

  // Build the exact binary patch and preflight the WHOLE thing before mutation.
  // The user's git settings (diff.noprefix, diff.context, an external or textconv diff) must not reshape the patch.
  const patch = gitBytes(sourceRoot, ['diff', '--binary', '--full-index', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color',
    '--unified=3', '--src-prefix=a/', '--dst-prefix=b/', base, snapshotTree]);
  if (patch.status !== 0) runtimeError(taskId, 'diff-failed', String(patch.stderr).split('\n')[0]);
  const patchBuf = patch.stdout;
  const patchSha256 = crypto.createHash('sha256').update(patchBuf).digest('hex');
  const scopeSha256 = crypto.createHash('sha256').update(fs.readFileSync(scopePath)).digest('hex');

  // Everything from here to the receipt runs under the claims lock with the authority checked
  // inside it (fence + mutation are one critical section; see workerAuthorityClear).
  await barrier('pre-lock');
  const lockMod = await import(pathToFileURL(path.join(RUNTIME_DIR, 'async-lock.mjs')).href).catch(() => null);
  const claimsMod = await import(pathToFileURL(path.join(RUNTIME_DIR, 'resumable-run.mjs')).href).catch(() => null);
  if (!lockMod || !claimsMod) refuse(taskId, 'claims-unreadable', 'claims runtime unavailable');
  let exitCode = 0;
  try {
    fs.mkdirSync(path.dirname(claimsMod.taskClaimsPath(destinationRoot)), { recursive: true });
    const outcome = await lockMod.withAsyncLock(claimsMod.taskClaimsPath(destinationRoot), { deadlineMs: LAND_LOCK_BUDGET_MS }, async () => {
      inClaimsLock = true;
      try {
        const blocked = await workerAuthorityClear(taskId, destinationRoot);
        if (blocked) refuse(taskId, blocked, 'a delegated worker claim exists for this task');
        await barrier('in-lock');
        landLocked();
      } finally { inClaimsLock = false; }
    });
    if (!outcome.ok) refuse(taskId, 'claims-busy', 'could not take the claims lock');
  } catch (e) {
    if (!(e instanceof LandExit)) throw e;
    exitCode = e.exitCode;
  }
  process.exit(exitCode);

  function reconcileLocked() {
    const stable = () => {
      if (gitText(sourceRoot, ['rev-parse', 'HEAD']).stdout.trim() !== srcHead
        || gitText(destinationRoot, ['rev-parse', 'HEAD']).stdout.trim() !== dstHead) refuse(taskId, 'head-drift', 'HEAD moved during reconciliation');
      checkDestinationClean(destinationRoot, targetPaths, taskId);
      if (computeWorktreeTree(sourceRoot) !== snapshotTree) refuse(taskId, 'source-drift', 'source snapshot moved during reconciliation');
    };
    stable();
    if (adoptApplied) refuse(taskId, 'invalid-proof', 'reconciliation and adoption are separate operations');
    let proof;
    try { proof = JSON.parse(fs.readFileSync(reconciliationPath, 'utf8')); } catch { refuse(taskId, 'invalid-proof', 'proof unreadable'); }
    if (proof?.schemaVersion !== 1 || !Array.isArray(proof.records) || !Array.isArray(proof.evidence)) refuse(taskId, 'invalid-proof', 'invalid proof schema');
    const evidence = new Map();
    const evidenceRefs = [];
    for (const e of proof.evidence) {
      if (!e || typeof e.id !== 'string' || evidence.has(e.id) || !/^[a-f0-9]{64}$/.test(e.sha256 || '')) refuse(taskId, 'invalid-proof', 'invalid evidence identity');
      let bytes;
      if (e.kind === 'commit') {
        if (!/^[a-f0-9]{40}$/.test(e.commit || '') || !targetPaths.includes(e.path)
          || gitText(destinationRoot, ['merge-base', '--is-ancestor', e.commit, dstHead]).status !== 0) refuse(taskId, 'invalid-proof', 'evidence commit is not retained destination history');
        const r = gitBytes(destinationRoot, ['show', `${e.commit}:${e.path}`]);
        if (r.status !== 0) refuse(taskId, 'invalid-proof', 'evidence blob unavailable');
        bytes = r.stdout;
      } else if (e.kind === 'file') {
        // File evidence is explicitly scoped to the pinned proof's audit directory.
        // This authenticates declared bytes, not the narrative's semantic provenance.
        try {
          const auditDir = path.dirname(fs.realpathSync(reconciliationPath));
          const evidencePath = fs.realpathSync(e.path);
          if (path.dirname(evidencePath) !== auditDir || !fs.statSync(evidencePath).isFile()) refuse(taskId, 'invalid-proof', 'file evidence must be colocated with the proof in its audit directory');
          bytes = fs.readFileSync(evidencePath);
        } catch (e) {
          if (e instanceof LandExit) throw e;
          refuse(taskId, 'invalid-proof', 'evidence file unavailable');
        }
      } else refuse(taskId, 'invalid-proof', 'unknown evidence kind');
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== e.sha256) refuse(taskId, 'invalid-proof', 'evidence hash mismatch');
      evidence.set(e.id, bytes.toString('utf8'));
      evidenceRefs.push(e);
    }
    const records = new Map();
    for (const r of proof.records) {
      if (r?.path !== `docs/AI_HANDOFF/tasks/${taskId}.md` || records.has(r.path)) refuse(taskId, 'invalid-proof', 'only this exact task record may have a history progression');
      records.set(r.path, r);
    }
    // The scope must describe the WHOLE delta, never omit a mismatching record.
    if (targetPaths.length !== deltaPaths.length || targetPaths.some((p) => !deltaPaths.includes(p))) refuse(taskId, 'scope-drift', 'reconciliation scope must equal the complete source delta');
    const rows = [];
    for (const p of deltaPaths) {
      const entry = (root, tree) => {
        const r = gitText(root, ['ls-tree', '-z', tree, '--', p]);
        if (r.status !== 0) refuse(taskId, 'reconcile-unreadable', 'tree entry unavailable');
        const m = r.stdout.match(/^(\d+) (\w+) ([a-f0-9]+)\t/);
        return m ? { mode: m[1], type: m[2], blob: m[3] } : null;
      };
      const b = entry(sourceRoot, base), s = entry(sourceRoot, snapshotTree), d = entry(destinationRoot, dstHead);
      const row = { path: p, base: b, source: s, destination: d, result: d, kind: 'byte-identical' };
      if (JSON.stringify(s) !== JSON.stringify(d)) {
        const r = records.get(p);
        if (!r || !s || !d || s.mode !== '100644' || d.mode !== s.mode || s.type !== 'blob' || d.type !== 'blob') refuse(taskId, 'reconcile-mismatch', `unexplained mismatch at ${JSON.stringify(p)}`);
        const text = (oid) => {
          const result = gitBytes(sourceRoot, ['cat-file', 'blob', oid]);
          if (result.status !== 0) refuse(taskId, 'reconcile-unreadable', 'blob unavailable');
          const decoded = result.stdout.toString('utf8');
          if (!Buffer.from(decoded).equals(result.stdout)) refuse(taskId, 'reconcile-unreadable', 'task record is not UTF-8');
          return decoded;
        };
        try { row.progression = reconcileTaskRecord(text(s.blob), text(d.blob), r, evidence); }
        catch (e) { refuse(taskId, 'reconcile-mismatch', e.message); }
        row.kind = 'history-progression';
        records.delete(p);
      }
      rows.push(row);
    }
    if (records.size) refuse(taskId, 'invalid-proof', 'unused metadata proof');
    stable();
    const receipt = { schemaVersion: 1, receiptKind: 'metadata-reconciliation', status: 'reconciled', taskId,
      baseCommit: base, sourceHead: srcHead, destinationHead: dstHead, sourceSnapshotTree: snapshotTree,
      sourceRoot, destinationRoot, scopeSha256, proofSha256: crypto.createHash('sha256').update(fs.readFileSync(reconciliationPath)).digest('hex'),
      paths: rows, evidence: evidenceRefs, completion: false, cleanupEligible: false, createdAt: new Date().toISOString() };
    if (reconciliationPreflight) {
      process.stdout.write(`${JSON.stringify({ ...receipt, status: 'reconciliation-preflight', receiptPath: null })}\n`);
      return;
    }
    try {
      fs.mkdirSync(path.dirname(receiptAbs), { recursive: true });
      fs.writeFileSync(receiptAbs, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx' });
    } catch (e) { runtimeError(taskId, 'receipt-write-failed', e.code || e.message); }
    emit('reconciled', taskId, 'history-preserved', deltaPaths, receiptAbs);
  }

  function landLocked() {
  if (reconciliationPath) {
    reconcileLocked();
    return;
  }
  // A verified empty delta is a landed no-op: identity check only, no apply.
  if (adoptApplied) {
    for (const p of deltaPaths) {
      if (treeEntry(sourceRoot, snapshotTree, p) !== treeEntry(destinationRoot, 'HEAD', p)) {
        refuse(taskId, 'adopt-mismatch', `destination HEAD does not already hold the source snapshot at ${JSON.stringify(p)}`);
      }
    }
    writeReceipt(receiptAbs, taskId, base, sourceRoot, destinationRoot, srcHead, dstHead, snapshotTree, computeWorktreeTree(destinationRoot), patchSha256, scopeSha256, deltaPaths);
    emit('landed', taskId, 'adopted', deltaPaths, receiptAbs);
    return;
  }
  if (deltaPaths.length === 0) {
    writeReceipt(receiptAbs, taskId, base, sourceRoot, destinationRoot, srcHead, dstHead, snapshotTree, snapshotTree, patchSha256, scopeSha256, deltaPaths);
    emit('landed', taskId, 'no-op', deltaPaths, receiptAbs);
    return;
  }

  const tmpPatch = path.join(os.tmpdir(), `ukit-land-${process.pid}-${crypto.randomBytes(6).toString('hex')}.patch`);
  let dstTree;
  fs.writeFileSync(tmpPatch, patchBuf);
  try {
    const check = gitText(destinationRoot, ['apply', '--check', '--binary', '--whitespace=nowarn', tmpPatch]);
    if (check.status !== 0) {
      refuse(taskId, 'apply-conflict', check.stderr.split('\n')[0] || 'patch does not apply cleanly');
    }
    // The result is known before any file changes: git places a hunk by its context, so it can fit and still not give the source's file.
    const expectedTree = patchedTree(destinationRoot, dstHead, tmpPatch, taskId);
    const differs = deltaPaths.find((p) => treeEntry(sourceRoot, snapshotTree, p) !== treeEntry(destinationRoot, expectedTree, p));
    if (differs !== undefined) refuse(taskId, 'apply-conflict', `blob mismatch at ${JSON.stringify(differs)}: the destination already changed this file`);
    const undoAndFail = (reason, diagnostic) => runtimeError(taskId, reason, `${diagnostic}${rollback(destinationRoot, dstHead, expectedTree, deltaPaths)}`);

    // Apply. A failure here is a runtime error (exit 1) — never a success, and
    // the source is preserved; only what this landing wrote is taken back.
    const apply = gitText(destinationRoot, ['apply', '--binary', '--whitespace=nowarn', tmpPatch]);
    if (apply.status !== 0) {
      undoAndFail('apply-failed', apply.stderr.split('\n')[0] || 'git apply failed');
    }

    // Verify the landed result path-scoped: every delta path's blob in the
    // destination must equal the source snapshot's, and no unexpected delta path
    // may appear beyond the approved delta (tolerated untracked files excluded).
    dstTree = computeWorktreeTree(destinationRoot, deltaPaths, (diagnostic) => undoAndFail('verify-failed', diagnostic));
    const verified = gitText(destinationRoot, ['diff', '--name-status', '-z', '--no-renames', dstHead, dstTree]);
    const verifiedPaths = parseNameStatusZ(verified.stdout);
    const deltaSet = new Set(deltaPaths);
    const extra = verifiedPaths.filter((p) => !deltaSet.has(p) && !toleratedUntracked.has(p));
    if (extra.length > 0) {
      undoAndFail('verify-failed', `unexpected landed path: ${JSON.stringify(extra[0])}`);
    }
    for (const p of deltaPaths) {
      const expectedEntry = treeEntry(sourceRoot, snapshotTree, p);
      const actualEntry = treeEntry(destinationRoot, dstTree, p);
      if (expectedEntry !== actualEntry) {
        undoAndFail('verify-failed', `blob mismatch at ${JSON.stringify(p)}`);
      }
    }
  } finally {
    try { fs.rmSync(tmpPatch, { force: true }); } catch { /* absent */ }
  }

  writeReceipt(receiptAbs, taskId, base, sourceRoot, destinationRoot, srcHead, dstHead, snapshotTree, dstTree, patchSha256, scopeSha256, deltaPaths);
  emit('landed', taskId, 'ok', deltaPaths, receiptAbs);
  }
}

// --- helpers -----------------------------------------------------------------

function parseNameStatusZ(raw) {
  const parts = raw.split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const status = parts[i];
    if (!status) continue;
    const p = parts[i + 1];
    if (p === undefined) break;
    out.push(p);
    i += 1;
  }
  return out;
}

function branchOf(root) {
  const r = gitText(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  return r.status === 0 ? r.stdout.trim() : null;
}

// `git add -A` on a fresh index leaves out an ignored file that was force-added and is still only staged.
function stagedAdditions(root) {
  const r = gitText(root, ['diff', '--cached', '--ita-visible-in-index', '--name-only', '-z', '--no-renames', '--diff-filter=A', 'HEAD']);
  return r.status === 0 ? r.stdout.split('\0').filter(Boolean) : [];
}

// Staged additions, targets on disk and ignored files under a target folder that the snapshot does not hold: landing leaves them in the source only, so they are named.
function leftOutPaths(root, tree, targets) {
  const staged = stagedAdditions(root);
  // Only folder targets are listed: for a file target git would name its ignored parent folder, with everything else in it.
  const folders = targets.filter((p) => fs.lstatSync(path.join(root, p), { throwIfNoEntry: false })?.isDirectory());
  const ignored = [];
  for (let i = 0; i < folders.length; i += 100) {
    const r = gitText(root, ['--literal-pathspecs', 'ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory', '--', ...folders.slice(i, i + 100)]);
    if (r.status === 0) ignored.push(...r.stdout.split('\0').filter(Boolean).map((p) => p.replace(/\/$/, '')));
  }
  const named = [...new Set([...staged, ...targets, ...ignored])].filter((p) => staged.includes(p) || fs.lstatSync(path.join(root, p), { throwIfNoEntry: false }));
  // The whole tree, folders included: asking git about a folder together with a file in it names only the file.
  const listed = gitText(root, ['ls-tree', '-r', '-t', '-z', '--name-only', tree]);
  if (listed.status !== 0) return named;
  const all = listed.stdout.split('\0').filter(Boolean);
  const held = new Set(all);
  const missing = named.filter((p) => !held.has(p));
  if (!missing.length) return missing;
  // A case-only rename on a case-insensitive disk: the old name still resolves, to the very file the snapshot holds under the new one.
  const fold = (p) => p.normalize('NFC').toLowerCase();
  const inode = (p) => { const st = fs.lstatSync(path.join(root, p), { throwIfNoEntry: false }); return st ? `${st.dev}:${st.ino}` : null; };
  return missing.filter((p) => !all.some((h) => h !== p && fold(h) === fold(p) && inode(h) !== null && inode(h) === inode(p)));
}

function forceAdd(root, env, paths, fail) {
  const failed = forceAddPresent(root, paths, (args) => gitText(root, args, env));
  if (failed) fail(failed.stderr.split('\n')[0]);
}

// `extra` names landed paths: the destination's ignore rules must not hide them from verification.
// `fail` must not return.
function computeWorktreeTree(root, extra = [], fail = (diagnostic) => runtimeError(null, 'verify-failed', diagnostic)) {
  const idx = path.join(os.tmpdir(), `ukit-land-${process.pid}-${crypto.randomBytes(6).toString('hex')}.index`);
  try {
    const env = { GIT_INDEX_FILE: idx };
    // The claims lock this landing holds lives in the destination; it is never landed content. It is dropped from the temp index afterwards: an exclude pathspec makes `git add` fail when
    // the destination .gitignore ignores that path.
    for (const args of [['read-tree', 'HEAD'], ['add', '-A', '--', '.'], ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.ukit/storage/runs/claims.json.lock']]) {
      const r = gitText(root, args, env);
      if (r.status !== 0) fail(r.stderr.split('\n')[0]);
      if (args[0] === 'add') forceAdd(root, env, [...stagedAdditions(root), ...extra], fail);
    }
    const t = gitText(root, ['write-tree'], env);
    if (t.status !== 0) fail(t.stderr.split('\n')[0]);
    return t.stdout.trim();
  } finally {
    try { fs.rmSync(idx, { force: true }); } catch { /* absent */ }
  }
}

// The tree `head` becomes with the patch applied, built in a temporary index: no file is touched.
function patchedTree(root, head, patchPath, taskId) {
  const idx = path.join(os.tmpdir(), `ukit-land-${process.pid}-${crypto.randomBytes(6).toString('hex')}.index`);
  try {
    let r;
    for (const args of [['read-tree', head], ['apply', '--cached', '--binary', '--whitespace=nowarn', patchPath], ['write-tree']]) {
      r = gitText(root, args, { GIT_INDEX_FILE: idx });
      if (r.status !== 0) refuse(taskId, 'apply-conflict', String(r.stderr).split('\n')[0] || 'patch does not apply cleanly');
    }
    return r.stdout.trim();
  } finally {
    try { fs.rmSync(idx, { force: true }); } catch { /* absent */ }
  }
}

// Takes back exactly what this landing wrote (head to expectedTree); unrelated destination content is never discarded.
// Returns '' or, when git refuses, a note that names the files left changed.
function rollback(root, head, expectedTree, paths) {
  const left = () => {
    const changed = new Set(gitText(root, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', head]).stdout.split('\0'));
    return paths.filter((p) => changed.has(p) || (treeEntry(root, head, p) === null && fs.lstatSync(path.join(root, p), { throwIfNoEntry: false })));
  };
  if (!left().length) return '';
  const undo = path.join(os.tmpdir(), `ukit-land-${process.pid}-${crypto.randomBytes(6).toString('hex')}.undo.patch`);
  try {
    const exact = gitBytes(root, ['diff', '--binary', '--full-index', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color',
      '--unified=3', '--src-prefix=a/', '--dst-prefix=b/', head, expectedTree]);
    if (exact.status === 0) {
      fs.writeFileSync(undo, exact.stdout);
      if (gitText(root, ['apply', '--reverse', '--binary', '--whitespace=nowarn', undo]).status === 0) return '';
    }
  } catch { /* named below */ } finally {
    try { fs.rmSync(undo, { force: true }); } catch { /* absent */ }
  }
  return `; the destination could not be restored, these files are still changed there: ${left().map((p) => JSON.stringify(p)).join(', ')}`;
}

// blob+mode of `path` in `treeish` — null when the path is absent (a deletion).
function treeEntry(root, treeish, p) {
  const r = gitText(root, ['ls-tree', '-z', treeish, '--', p]);
  if (r.status !== 0 || !r.stdout) return null;
  // Format: "<mode> <type> <object>\t<path>\0"
  const row = r.stdout.split('\0').find((x) => x.length > 0);
  if (!row) return null;
  const [meta] = row.split('\t');
  const [mode, , object] = meta.split(' ');
  return `${mode}:${object}`;
}

function writeReceipt(absPath, taskId, base, sourceRoot, destinationRoot, srcHead, dstHead, snapshotTree, resultTree, patchSha256, scopeSha256, changedPaths) {
  const receipt = {
    schemaVersion: 1,
    taskId,
    baseCommit: base,
    sourceRoot,
    destinationRoot,
    sourceBranch: branchOf(sourceRoot),
    sourceHead: srcHead,
    destinationHeadBefore: dstHead,
    sourceSnapshotTree: snapshotTree,
    resultTree,
    patchSha256,
    scopeSha256,
    changedPaths: changedPaths.slice(),
    createdAt: new Date().toISOString(),
    status: 'landed',
    leftOut,
    targetPaths: scopeTargets,
    ...(adoptApplied ? { adoption: 'already-applied' } : {}),
  };
  try {
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx' });
    if (leftOut.length) process.stderr.write(`land-worktree: not-landed: ${leftOut.map((p) => JSON.stringify(p)).join(', ')}\n`);
  } catch (e) {
    // Apply succeeded but the receipt could not be written: report error, keep
    // the source, identify landed-but-unreceipted recovery. No cleanup.
    runtimeError(taskId, 'receipt-write-failed', e.code ?? e.message);
  }
}

function checkDestinationClean(destinationRoot, targetPaths, taskId) {
  // --untracked-files=all enumerates every untracked file individually (no
  // whole-directory collapse), so each tolerated entry is an exact path that
  // verify's delta check can exclude precisely.
  const st = gitText(destinationRoot, ['status', '--porcelain', '-z', '--untracked-files=all']);
  if (st.status !== 0) refuse(taskId, 'destination-unreadable', 'could not read the destination status');
  const entries = parsePorcelainZ(st.stdout);
  // Refuse a TRUE overlap with a target only: the target path itself, untracked
  // content under a target path (a directory occupying the target's name), or
  // an untracked file occupying a needed ancestor directory of a target. An
  // entry that merely shares an ancestor directory with a target (e.g.
  // "docs/AI_HANDOFF/RUN.md" beside "docs/AI_HANDOFF/tasks/TASK-001.md") is
  // unrelated and tolerated.
  const collides = (p) => targetPaths.some((t) => t === p || p.startsWith(`${t}/`) || t.startsWith(`${p}/`));
  const tolerated = new Set();
  const dirty = [];

  for (const { xy, path: p } of entries) {
    if (xy === '??') {
      if (collides(p)) refuse(taskId, 'destination-collision', `untracked file collides with a target path: ${JSON.stringify(p)}`);
      // An untracked nested repository / linked worktree (e.g. .worktrees/task-001) is
      // reported by status as "dir/" but recorded by `git add -A` as the gitlink "dir";
      // tolerate the gitlink spelling too so verify does not call it an unexpected landing.
      tolerated.add(p);
      if (p.length > 1 && p.endsWith('/')) tolerated.add(p.slice(0, -1));
    } else {
      // Any tracked modification or staged change anywhere refuses (FR-M4-002:
      // "tracked-clean destination" — a patch applied over unrelated tracked
      // edits would bake them into the verify snapshot and receipt resultTree).
      dirty.push(p);
    }
  }
  if (dirty.length > 0) {
    // Actionable refusal: name every dirty path (bounded) and the supported
    // recovery — the owner commits or stashes those paths, or the coordinator
    // lands into a clean destination worktree after checkpointing landed paths.
    const listed = dirty.slice(0, 8).map((p) => JSON.stringify(p)).join(', ');
    const more = dirty.length > 8 ? ` (+${dirty.length - 8} more)` : '';
    refuse(
      taskId,
      'destination-dirty',
      `tracked modification(s) at ${listed}${more} — the destination must be tracked-clean`
        + ' (no uncommitted or staged tracked change anywhere). Recovery: the owner'
        + ' commits or stashes these paths, or land into a clean destination worktree.',
    );
  }
  return tolerated;
}

// Parse `git status --porcelain -z`: NUL-separated entries, each "XY <path>".
// A rename/copy entry is followed by a second NUL-separated origin path.
function parsePorcelainZ(raw) {
  const parts = raw.split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (!entry) continue;
    const xy = entry.slice(0, 2);
    let p = entry.slice(3);
    // `-z` disables quoting, so paths are raw bytes — newline/space/backslash preserved.
    if (xy[0] === 'R' || xy[0] === 'C') i += 1; // skip the rename origin
    out.push({ xy, path: p });
  }
  return out;
}

await main();

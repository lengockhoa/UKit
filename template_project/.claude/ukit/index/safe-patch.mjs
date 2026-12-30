import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs/promises';
import os from 'node:os';
import { withAsyncLock } from '../runtime/async-lock.mjs';
import { analyzeTextFile, normalizeNewlinesForProfile, publicTextProfile, writeTextWithProfile } from '../runtime/text-profile.mjs';
import { buildLineWindow, countOccurrences, lineNumberForIndex, resolveProjectFile } from '../runtime/safe-patch-core.mjs';
import { engineOf } from '../runtime/mission/evidence.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { getRootDir } from './lib/kit.mjs';

function parseArgs(argv = process.argv.slice(2)) {
  const args = { json: false, contextLines: 8 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') args.json = true;
    else if (arg === '--file') args.file = argv[++i];
    else if (arg === '--anchor') args.anchor = argv[++i];
    else if (arg === '--old') args.oldString = argv[++i];
    else if (arg === '--new') args.newString = argv[++i];
    else if (arg === '--expect-sha') args.expectSha = argv[++i];
    else if (arg === '--context-lines') args.contextLines = Number(argv[++i]);
    else if (arg === '--help' || arg === '-h') args.help = true;
  }
  return args;
}

function usage() {
  return 'Usage: node .claude/ukit/index/safe-patch.mjs --file <path> --anchor <unique-anchor> --old <text> --new <text> [--json]';
}

// S28: the digest re-check below narrows the read-to-write gap but cannot close it, so two safe-patch processes on
// one file could both pass it and the later write silently dropped the earlier "patched" result (observed: 8 parallel
// patches, 5 reported patched, 4 present). The whole read -> verify -> write section now runs under a cross-process
// lock keyed by the file's real path; the second writer then re-reads the first writer's bytes. Fail closed: a lock
// that cannot be taken in time refuses the patch instead of writing unlocked.
export const SAFE_PATCH_LOCK_WAIT_MS = 15_000;
// Locks live in the project runtime storage so every engine (Claude Code, Codex, omp) shares them even when their
// temp directories differ; the system temp dir is only a fallback when the project storage is not writable.
async function safePatchLockDir(projectRoot) {
  for (const dir of [path.join(path.resolve(projectRoot), '.ukit', 'storage', 'locks', 'safe-patch'), path.join(os.tmpdir(), 'ukit-safe-patch-locks')]) {
    try { await fs.mkdir(dir, { recursive: true }); return dir; } catch { /* try the next location */ }
  }
  throw new Error('No writable location for the safe patch lock; nothing was written.');
}
// Files being patched by the call chain that is running: only a patch started from inside another one is nested. Two
// independent calls in one process are ordinary writers and take turns on the lock like two processes do.
const patchScope = new AsyncLocalStorage();
export async function applySafePatch(options = {}) {
  const projectRoot = options.projectRoot ?? process.cwd();
  const resolved = resolveProjectFile(projectRoot, options.filePath);
  if (!resolved) throw new Error('Missing --file.');
  let key = resolved.absolute;
  try { key = await fs.realpath(resolved.absolute); } catch { /* missing file: the unlocked path reports it */ }
  // A nested safe patch on the same file in this process would wait on its own lock; refuse it at once instead.
  const outer = patchScope.getStore() ?? [];
  if (outer.some((held) => held.active && held.key === key)) throw new Error(`A safe patch on ${resolved.relative} is already running in this process; nothing was written.`);
  const lockDir = await safePatchLockDir(projectRoot);
  const own = { key, active: true };
  let outcome;
  try {
    outcome = await withAsyncLock(path.join(lockDir, createHash('sha256').update(key).digest('hex').slice(0, 32)), { deadlineMs: SAFE_PATCH_LOCK_WAIT_MS }, () => patchScope.run([...outer, own], () => applySafePatchLocked(options)));
  } finally { own.active = false; }
  if (outcome?.ok !== true) throw new Error(`Another safe patch holds the lock on ${resolved.relative}; nothing was written, retry.`);
  return outcome.value;
}

// A file that mixes line endings is read with LF ones: the text as the file spells it, when exactly one place matches.
function onDisk(needle, profile) {
  if (profile.newline !== 'mixed' || !needle || countOccurrences(profile.text, needle).count !== 0) return needle;
  const lines = String(needle).replace(/\r\n/g, '\n').split('\n').map((line) => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // A lookahead, so that places which overlap are each counted and refused as ambiguous.
  const hits = [...profile.text.matchAll(new RegExp(`(?=(${lines.join('\r?\n')}))`, 'g'))];
  return hits.length === 1 ? hits[0][1] : needle;
}

// The new lines of a block matched in another spelling: a line kept at the start or the end of the block keeps its
// ending, a changed one takes that of the matched line at its place, an added one the last.
// Null when a kept line in between would change its ending: which old line it was cannot be told by place alone.
function endedAs(matched, text) {
  const old = matched.split(/\r?\n/); const ends = matched.match(/\r?\n/g) ?? []; const next = String(text).split(/\r?\n/);
  const most = Math.min(old.length, next.length);
  let head = 0; while (head < most && old[head] === next[head]) head += 1;
  let tail = 0; while (tail < most - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  let sure = true;
  const out = next.map((line, i) => {
    if (i === next.length - 1) return line;
    const at = i >= head && i >= next.length - tail ? i + old.length - next.length : i;
    const end = ends[Math.min(at, ends.length - 1)] ?? '\n';
    if (i >= head && i < next.length - tail && old.some((was, j) => j >= head && j < old.length - tail && j < ends.length && was === line && ends[j] !== end)) sure = false;
    return line + end;
  }).join('');
  return sure ? out : null;
}

async function applySafePatchLocked({ projectRoot = process.cwd(), filePath, anchor, oldString, newString, contextLines = 8, expectSha, beforeCommit } = {}) {
  const resolved = resolveProjectFile(projectRoot, filePath);
  if (!resolved) throw new Error('Missing --file.');
  // V5-15: the lexical check above does not follow symlinks; a link inside the project that points into another
  // project or shared location must never be written through. Compare real paths (missing file -> analyze fails below).
  const assertInsideRoot = async () => {
    try {
      const realRoot = await fs.realpath(path.resolve(projectRoot));
      const realTarget = await fs.realpath(resolved.absolute);
      const rel = path.relative(realRoot, realTarget);
      if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw Object.assign(new Error(`Path escapes project root: ${filePath}`), { code: 'ESCAPE' });
    } catch (error) {
      if (error?.code === 'ESCAPE') throw error;
    }
  };
  await assertInsideRoot();
  if (!anchor) throw new Error('Missing --anchor.');
  if (!oldString) throw new Error('Missing --old.');

  // V5-18: every precondition (snapshot digest, anchor uniqueness, old-text count, window) is checked on ONE
  // read of the bytes, and the digest of that read is re-checked immediately before the write. A concurrent
  // edit anywhere in between is refused instead of being silently rebuilt from an older read.
  const beforeProfile = await analyzeTextFile(resolved.absolute);
  // Optional staleness guard: sha256 (hex) of the file bytes as the caller last read them.
  // A mismatch means the file changed since that snapshot; refuse before touching anything.
  if (expectSha && beforeProfile.sha256 !== String(expectSha).toLowerCase()) {
    throw new Error('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
  }
  anchor = onDisk(anchor, beforeProfile);
  if (beforeProfile.binaryLike || !beforeProfile.utf8Valid) {
    // V5-18:328: a genuinely inapplicable case, classified explicitly with its scope condition (surfaced by --json).
    throw Object.assign(new Error('Target is not strict UTF-8 text; refusing safe patch.'), {
      classification: { status: 'inapplicable', reason: 'not-strict-utf8-text', scope: binaryLikeOrInvalid(beforeProfile) },
    });
  }
  const anchorHits = countOccurrences(beforeProfile.text, normalizeNewlinesForProfile(anchor, beforeProfile));
  const anchorStatus = anchorHits.count === 1 ? 'unique' : anchorHits.count === 0 ? 'not-found' : 'ambiguous';
  if (anchorStatus !== 'unique') {
    throw new Error(`Anchor is ${anchorStatus}; expected unique anchor before patching.`);
  }

  let oldForProfile = normalizeNewlinesForProfile(oldString, beforeProfile);
  let newForProfile = normalizeNewlinesForProfile(newString ?? '', beforeProfile);
  const spelled = onDisk(oldForProfile, beforeProfile);
  const ended = spelled === oldForProfile ? null : endedAs(spelled, newForProfile);
  if (ended !== null) { // the new lines end as the replaced ones do; unsure ones leave the old text unmatched
    oldForProfile = spelled;
    newForProfile = ended;
  }
  const occurrence = countOccurrences(beforeProfile.text, oldForProfile);
  if (occurrence.count !== 1) {
    throw new Error(`Patch old text occurrence is ${occurrence.count}; expected exactly 1.`);
  }

  const anchorLine = lineNumberForIndex(beforeProfile.text, anchorHits.indexes[0]);
  const oldLine = lineNumberForIndex(beforeProfile.text, occurrence.indexes[0]);
  const window = buildLineWindow(beforeProfile.text, anchorLine, Number.isFinite(contextLines) ? contextLines : 8);
  if (oldLine < window.startLine || oldLine > window.endLine) {
    throw new Error('Patch old text is outside the bounded anchor window.');
  }

  // BUG-C90-01 (FR-003): the string form of .replace treats $-sequences in the
  // replacement as patterns ($&, $', $`, $1, $<name>) — a function replacer
  // returns the new text verbatim, so `${x}`/`$&` land literally in the file.
  const nextText = beforeProfile.text.replace(oldForProfile, () => newForProfile);
  if (typeof beforeCommit === 'function') await beforeCommit();
  // Last-moment re-hash: catches writers that bypass safe-patch (they do not take the lock held around this section).
  const current = createHash('sha256').update(await fs.readFile(resolved.absolute)).digest('hex');
  if (current !== beforeProfile.sha256) {
    throw new Error('Stale snapshot: file changed while the patch was being prepared; re-read before patching.');
  }
  // A symlink swapped in after the first check is refused here, right before the write.
  await assertInsideRoot();
  await writeTextWithProfile(resolved.absolute, nextText, beforeProfile);
  const afterProfile = await analyzeTextFile(resolved.absolute);

  // V5-18/15 retain rows: the receipt retains the command that produced it and its evidence owner (the engine
  // the patch ran in, per engineOf semantics — CODEX_HOME alone never claims codex).
  const command = `safe-patch --file ${resolved.relative} --anchor ${anchor}`;
  return {
    status: 'patched',
    command: command.slice(0, 400),
    evidenceOwner: { engine: engineOf() },
    file: resolved.relative,
    anchor,
    sha256: { before: beforeProfile.sha256, after: afterProfile.sha256 },
    before: { profile: publicTextProfile(beforeProfile) },
    after: { profile: publicTextProfile(afterProfile) },
  };
}

function binaryLikeOrInvalid(profile) {
  return profile.binaryLike ? 'target:binary-like-bytes' : 'target:invalid-utf8-bytes';
}

async function main() {
  const args = parseArgs();
  if (args.help) {
    const help = usage();
    process.stdout.write(args.json ? `${JSON.stringify({ help })}\n` : `${help}\n`);
    return;
  }
  // Exit 0 would read as "patched", and a forgotten --new would delete the old text.
  if (!args.file || !args.anchor || !args.oldString || args.newString === undefined) {
    throw new Error(`Missing --file, --anchor, --old or --new; nothing was written. ${usage()}`);
  }
  let result;
  try {
    // From a sub-folder the helper still patches the project that holds it: a cwd-relative --file is rebased
    // onto that root (cwd as the root refused ../sibling files and left a stray .ukit in the sub-folder).
    const projectRoot = process.env.CLAUDE_PROJECT_DIR || getRootDir([]);
    const fromCwd = !process.env.CLAUDE_PROJECT_DIR && path.resolve(projectRoot) !== process.cwd() && args.file;
    result = await applySafePatch({
      projectRoot,
      filePath: fromCwd ? path.resolve(process.cwd(), args.file) : args.file,
      anchor: args.anchor,
      oldString: args.oldString,
      newString: args.newString,
      contextLines: args.contextLines,
      expectSha: args.expectSha,
    });
  } catch (error) {
    // Exit code semantics are unchanged (the caller still exits 1 with the same stderr); --json adds the classification.
    // The refused patch keeps the same retention as a patched one: command, evidence owner, exact status.
    if (args.json && error?.classification) {
      const command = `safe-patch --file ${args.file}${args.anchor ? ` --anchor ${args.anchor}` : ''}`;
      process.stdout.write(`${JSON.stringify({ ...error.classification, command: command.slice(0, 400), evidenceOwner: { engine: engineOf() }, file: args.file, message: error.message })}\n`);
    }
    throw error;
  }
  if (args.json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    process.stdout.write(`[ukit:safe-patch] patched ${result.file} anchor=${JSON.stringify(result.anchor)} newline=${result.after.profile.newline} bom=${result.after.profile.hasBom ? 'yes' : 'no'}\n`);
  }
}

if (process.argv[1] && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(`[ukit:safe-patch] ERROR: ${error?.message || error}\n`);
    process.exit(1);
  });
}

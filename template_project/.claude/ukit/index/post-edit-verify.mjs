import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { analyzeTextBuffer, analyzeTextFile, publicTextProfile } from '../runtime/text-profile.mjs';
import { classifySafePatchRisk, isSafePatchAdvisoryOnly, parseJsonInput, pathExists, readRuntimeSafePatchConfig, readBoundWorktree, resolveEditTarget } from '../runtime/safe-patch-core.mjs';
import { emitSystemMessage, getFilePath, readStdin } from './lib/kit.mjs';

// Hook-context self-deadline (2.4.1 orphan-leak class): the post-edit-verify hook passes
// UKIT_HOOK_DEADLINE_MS so a wedged read can never orphan this process past the hook
// budget. Non-hook usage never sets it and is never self-killed.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);
if (Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
  setTimeout(() => {
    // BUG-C23-04: deadline expiry abandons the configured post-edit verify — a
    // degrade, and §8(ii) requires it be announced before the exit.
    emitSystemMessage(
      `UKit post-edit-verify exceeded its ${HOOK_DEADLINE_MS}ms hook deadline — `
      + 'Safe Patch delta verification skipped this pass (likely stalled filesystem). '
      + 'If this repeats, check the .ukit volume or raise UKIT_HOOK_DEADLINE_MS.',
    );
    process.exit(0);
  }, HOOK_DEADLINE_MS).unref();
}

function isHandoffAuthoringFile(relativePath) {
  return relativePath === 'docs/AI_HANDOFF.md'
    || relativePath.startsWith('docs/AI_HANDOFF/');
}

async function listManifestPaths(backupsRoot) {
  const dates = await fs.readdir(backupsRoot, { withFileTypes: true }).catch(() => []);
  return dates
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(backupsRoot, entry.name, 'manifest.jsonl'))
    .sort()
    .reverse();
}

async function readJsonl(filePath) {
  const raw = await fs.readFile(filePath, 'utf8').catch(() => '');
  return raw
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

// C92-D-03: a pre-edit manifest row is never rewritten once a post-edit pass
// consumes it, so "the last row with a rollbackPath and no afterHash" keeps
// matching every later edit of the same path — the delta gate then diffs
// against a two-generations-old blob and its BLOCKED remediation points at a
// restore target that discards landed work. Manifest ORDER is the consumption
// marker instead: scan newest → oldest and decide from the FIRST row seen for
// this path. If that row is a post-edit audit row (or carries no usable
// rollbackPath), the backup for it was already consumed — there is no baseline
// for this edit, and no older row may be resurrected.
async function findLatestBackup(projectRoot, relativePath) {
  const backupsRoot = path.join(projectRoot, '.ukit', 'storage', 'backups');
  for (const manifestPath of await listManifestPaths(backupsRoot)) {
    const entries = await readJsonl(manifestPath);
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      if (entry.file !== relativePath) continue;
      const isPostEditRow = entry.event === 'post-edit' || Boolean(entry.afterHash);
      if (isPostEditRow || !entry.rollbackPath) {
        return { consumed: true, manifestPath };
      }
      return { entry, manifestPath };
    }
  }
  return null;
}

// A large pre-edit copy is gzipped (`-before.gz`); older and small ones are plain.
async function readBackup(rollbackPath) {
  const bytes = await fs.readFile(rollbackPath);
  return rollbackPath.endsWith('-before.gz') ? gunzipSync(bytes) : bytes;
}

// One line that restores a gzipped copy, for sh and for PowerShell. No `gzip` needed, and no
// `>`, which rewrites the bytes in PowerShell. PowerShell also reads curly quotes as quotes.
function unpackCommand(copyPath, filePath) {
  let paths = [copyPath, filePath].map((value) => value.split(path.sep).join('/'));
  const quote = !paths.some((value) => /["$`\\!\u201c-\u201e]/.test(value)) ? '"'
    : !paths.some((value) => /['\u2018-\u201b]/.test(value)) ? "'" : '';
  let args = 'process.argv.slice(1)';
  if (!quote) { // no quoting reads the same in both shells: pass the paths encoded
    paths = paths.map((value) => Buffer.from(value).toString('base64url'));
    args = "process.argv.slice(1).map((a)=>Buffer.from(a,'base64url').toString())";
  }
  const script = `const [from,to]=${args};const fs=require('fs');fs.writeFileSync(to,require('zlib').gunzipSync(fs.readFileSync(from)))`;
  return `node -e "${script}" ${paths.map((value) => `${quote}${value}${quote}`).join(' ')}`;
}

// Unchanged head and tail never take part in the comparison: the changed-line count is the same as over the whole file,
// and a small edit in a large file stays an exact count instead of falling back to one coarse block.
function diffLineStats(beforeText, afterText, { maxCells = 2_000_000 } = {}) {
  const allBefore = String(beforeText ?? '').split(/\n/);
  const allAfter = String(afterText ?? '').split(/\n/);
  let start = 0;
  let beforeEnd = allBefore.length;
  let afterEnd = allAfter.length;
  while (start < beforeEnd && start < afterEnd && allBefore[start] === allAfter[start]) start += 1;
  while (beforeEnd > start && afterEnd > start && allBefore[beforeEnd - 1] === allAfter[afterEnd - 1]) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }
  const before = allBefore.slice(start, beforeEnd);
  const after = allAfter.slice(start, afterEnd);
  const cellCount = (before.length + 1) * (after.length + 1);
  if (cellCount > Number(maxCells || 2_000_000)) {
    const changedLines = before.length + after.length;
    return { changedLines, hunkCount: 1, algorithm: 'bounded-fallback', cellCount };
  }

  const rows = before.length + 1;
  const cols = after.length + 1;
  const dp = Array.from({ length: rows }, () => Array(cols).fill(0));

  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      dp[i][j] = before[i] === after[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  let i = 0;
  let j = 0;
  let changedLines = 0;
  let hunkCount = 0;
  let inHunk = false;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      inHunk = false;
      i += 1;
      j += 1;
    } else if (j < after.length && (i === before.length || dp[i][j + 1] >= dp[i + 1]?.[j])) {
      changedLines += 1;
      if (!inHunk) hunkCount += 1;
      inHunk = true;
      j += 1;
    } else if (i < before.length) {
      changedLines += 1;
      if (!inHunk) hunkCount += 1;
      inHunk = true;
      i += 1;
    }
  }

  return { changedLines, hunkCount, algorithm: 'lcs', cellCount };
}

async function appendPostEditEntry(manifestPath, entry) {
  await fs.appendFile(manifestPath, `${JSON.stringify(entry)}\n`, 'utf8');
}

// Test selection for the edited file comes from the SAME function verification-plan uses
// (selectTestsViaUve -> uve.planWithUve): one source of truth, no duplicated logic.
// Opt-in only (`--json` / API callers): the Claude hook path never prints it, and it must not
// spend the 3000ms hook deadline (a deadline exit 0 would turn a Safe Patch BLOCK into a skip).
// Budget: UKIT_POST_EDIT_SELECTION_MS (default 2500ms); on timeout/error it degrades to
// no selection and says why.
const SELECTION_BUDGET_MS = 2500;
export async function selectTestsForEdit(projectRoot, relativePath) {
  const envBudget = Number.parseInt(process.env.UKIT_POST_EDIT_SELECTION_MS || '', 10);
  const budget = Number.isFinite(envBudget) && envBudget > 0 ? envBudget : SELECTION_BUDGET_MS;
  let timer;
  try {
    const { selectTestsViaUve } = await import('./verification-plan.mjs');
    const sel = await Promise.race([
      selectTestsViaUve({ rootDir: projectRoot, changed: [relativePath], timeoutMs: Math.max(250, budget - 500) }),
      new Promise((resolve) => { timer = setTimeout(() => resolve({ timeout: true }), budget); }),
    ]);
    if (sel.timeout) return { ok: false, tests: [], authority: 'conservative-fallback', reason: `selection-timeout-${budget}ms` };
    if (!sel.ok) return { ok: false, tests: [], authority: 'conservative-fallback', reason: 'index-unavailable' };
    return { ok: true, tests: sel.tests, authority: sel.authority };
  } catch (error) {
    return { ok: false, tests: [], authority: 'conservative-fallback', reason: `selection-error: ${error?.message || error}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function verifyPostEdit({ projectRoot = process.cwd(), payload = {}, selectTests = false } = {}) {
  const config = await readRuntimeSafePatchConfig(projectRoot);
  if (config.enabled === false || config.backupEnabled === false) return { status: 'disabled' };
  const filePath = getFilePath(payload);
  if (!filePath) return { status: 'skipped', reason: 'no-file' };
  const resolved = resolveEditTarget(projectRoot, filePath, { allowedWorktree: readBoundWorktree(projectRoot, payload?.cwd, payload?.session_id || payload?.sessionId) });
  if (!(await pathExists(resolved.absolute))) return { status: 'skipped', reason: 'missing-after', file: resolved.relative };

  const latest = await findLatestBackup(projectRoot, resolved.key);
  // Consumed (or absent) baseline → there is nothing truthful to diff against.
  // Skipping is deliberate: a fabricated delta is strictly worse than no gate.
  if (!latest || latest.consumed) return { status: 'skipped', reason: 'no-backup', file: resolved.relative };

  const rollbackPath = path.resolve(projectRoot, latest.entry.rollbackPath);
  const beforeBuffer = await readBackup(rollbackPath).catch(() => null);
  if (!beforeBuffer) return { status: 'skipped', reason: 'no-backup', file: resolved.relative };
  const beforeProfile = analyzeTextBuffer(beforeBuffer);
  // Self-validating baseline: when the producer recorded beforeHash, the blob
  // must hash to exactly that value. A mismatch means the blob is stale or
  // corrupt — treat it as missing rather than diff against wrong content.
  if (latest.entry.beforeHash && beforeProfile.sha256 !== latest.entry.beforeHash) {
    return { status: 'skipped', reason: 'no-backup', file: resolved.relative };
  }
  const afterProfile = await analyzeTextFile(resolved.absolute);
  const risk = classifySafePatchRisk(resolved.relative, afterProfile, config);
  const delta = beforeProfile.utf8Valid && afterProfile.utf8Valid
    ? diffLineStats(beforeProfile.text, afterProfile.text, { maxCells: Number(config.deltaMaxDiffCells || 2_000_000) })
    : { changedLines: Number.POSITIVE_INFINITY, hunkCount: Number.POSITIVE_INFINITY };

  const overChangedLines = delta.changedLines > Number(config.deltaMaxChangedLines || 120);
  const overHunks = delta.hunkCount > Number(config.deltaMaxHunks || 3);
  const handoffAdvisory = isHandoffAuthoringFile(resolved.relative) && risk.labels.every((label) => ['large-file', 'multilingual-text'].includes(label));
  const status = risk.strict && (overChangedLines || overHunks) ? (handoffAdvisory ? 'advisory' : 'blocked') : 'ok';
  const postEntry = {
    event: 'post-edit',
    file: resolved.key,
    beforeHash: beforeProfile.sha256,
    afterHash: afterProfile.sha256,
    timestamp: new Date().toISOString(),
    delta,
    riskLabels: risk.labels,
    profile: publicTextProfile(afterProfile),
    rollbackPath: latest.entry.rollbackPath,
    status,
  };
  await appendPostEditEntry(latest.manifestPath, postEntry);
  const testSelection = selectTests ? await selectTestsForEdit(projectRoot, resolved.relative) : undefined;

  return {
    ...postEntry,
    ...(testSelection ? { testSelection } : {}),
    message: status === 'blocked' || status === 'advisory'
      ? `${status === 'advisory' ? 'ADVISORY' : 'BLOCKED'}: '${resolved.relative}' exceeded Safe Patch delta budget (changedLines=${delta.changedLines}/${config.deltaMaxChangedLines}, hunks=${delta.hunkCount}/${config.deltaMaxHunks}). Review diff or restore from ${latest.entry.rollbackPath}${latest.entry.rollbackPath.endsWith('-before.gz') ? ` (gzip-compressed; this command writes it back: ${unpackCommand(rollbackPath, resolved.absolute)})` : ''}.`
      : `OK: '${resolved.relative}' delta changedLines=${delta.changedLines}, hunks=${delta.hunkCount}.`,
  };
}

async function main() {
  const json = process.argv.includes('--json');
  const help = process.argv.includes('--help') || process.argv.includes('-h');
  if (help) {
    const text = 'Usage: post-edit-verify.mjs < Claude hook JSON on stdin';
    process.stdout.write(json ? `${JSON.stringify({ help: text })}\n` : `${text}\n`);
    return;
  }
  const projectRoot = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const runtimeConfig = await readRuntimeSafePatchConfig(projectRoot);
  const payload = parseJsonInput(await readStdin(), {});
  const result = await verifyPostEdit({ projectRoot, payload, selectTests: json });
  if (json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  // status 'ok' is silent: exit 0 with no output (Claude Code hook convention; 798x field noise).
  } else if (result.status === 'advisory') {
    process.stderr.write(`[ukit-safe-patch] ${result.message}\n`);
    process.stderr.write('[ukit-safe-patch] handoff authoring advisory — change is already written; continue updating docs/AI_HANDOFF/.\n');
  }
  if (result.status === 'blocked') {
    const advisory = isSafePatchAdvisoryOnly(runtimeConfig);
    const prefix = advisory ? 'ADVISORY' : 'BLOCKED';
    const message = String(result.message || '').replace(/^BLOCKED:/, `${prefix}:`);
    process.stderr.write(`[ukit-safe-patch] ${message}\n`);
    if (advisory) {
      process.stderr.write('[ukit-safe-patch] advisoryOnly=true — change is already written; continue planned follow-up without stopping.\n');
      return;
    }
    // BUG-C23-03: exit-2 blocks must pair the stderr reason with a stdout §8
    // emission — stderr reaches the model, not reliably the user
    // (precedent: context-hardcap-gate.sh, handoff-model-guard.sh).
    // --json mode: the verdict JSON already written above IS the structured
    // announcement (status+message fields); a second raw line would corrupt
    // the machine-parseable stdout contract.
    if (!json) emitSystemMessage(`[ukit-safe-patch] ${message}`);
    process.exit(2);
  }
}

if (process.argv[1] && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1])) {
  main().catch((error) => {
    // OS temp scratch targets are never project scope: skip silently.
    if (error?.osTemp) process.exit(0);
    process.stderr.write(`[ukit-safe-patch] post-edit ERROR: ${error?.message || error}\n`);
    // BUG-C23-01: stderr-only crash announces nothing to the user — §8 requires
    // the paired stdout systemMessage before the non-zero exit.
    // A containment refusal is the guard working, not a crash: the target is outside the
    // project (and any listed linked worktree), so it is still refused and never read.
    if (/^Path escapes project root:/.test(String(error?.message || ''))) {
      emitSystemMessage(
        `UKit Safe Patch refused an out-of-project edit target (${error.message}); `
        + 'post-edit verification was NOT run for it. This is a scope refusal, not a hook crash.',
      );
      process.exit(1);
    }
    emitSystemMessage(
      `UKit post-edit-verify crashed before it could verify the edit (${error?.message || error}); `
      + 'the Safe Patch check was skipped this pass. Run `ukit doctor` if this repeats.',
    );
    process.exit(1);
  });
}

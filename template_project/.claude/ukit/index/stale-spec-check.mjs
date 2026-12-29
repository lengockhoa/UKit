import { analyzeTextFile, normalizeNewlinesForProfile, publicTextProfile } from '../runtime/text-profile.mjs';
import { TRANSIENT_FS_CODES, withTransientFsRetry } from '../runtime/async-lock.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  classifySafePatchRisk,
  countOccurrences,
  isSafePatchAdvisoryOnly,
  lineNumberForIndex,
  parseJsonInput,
  readRuntimeSafePatchConfig,
  resolveProjectFile,
  summarizeSnippet,
} from '../runtime/safe-patch-core.mjs';
import { emitSystemMessage, extraTargets, getFilePath, readStdin } from './lib/kit.mjs';

// Hook-context self-deadline (2.4.1 orphan-leak class): the stale-spec-guard hook passes
// UKIT_HOOK_DEADLINE_MS so a wedged read can never orphan this process past the hook
// budget. Non-hook usage never sets it and is never self-killed.
const isCli = Boolean(process.argv[1]) && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1]);

// BUG-C23-04: deadline expiry abandons the configured stale-spec check — a
// degrade, and §8(ii) requires it be announced. Shared with the in-proc step.
export function staleSpecLateMessage(ms) {
  return `UKit stale-spec-check exceeded its ${ms}ms hook deadline — `
    + 'Safe Patch spec verification skipped this pass (likely stalled filesystem). '
    + 'If this repeats, check the .ukit volume or raise UKIT_HOOK_DEADLINE_MS.';
}

export function staleSpecCrashMessage(error) {
  return `UKit stale-spec-check crashed before it could verify the edit (${error?.message || error}); `
    + 'the Safe Patch spec check was skipped this pass. Run `ukit doctor` if this repeats.';
}

// CLI only: the in-proc chain step (hooks/stale-spec-guard.mjs) imports this module and owns its deadline.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);
if (isCli && Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
  setTimeout(() => {
    emitSystemMessage(staleSpecLateMessage(HOOK_DEADLINE_MS));
    process.exit(0);
  }, HOOK_DEADLINE_MS).unref();
}

// C44: the target reads below can surface a transient kernel EAGAIN on external
// volumes. Retry them inside a bounded slice of the hook deadline; on final
// failure rethrow with a transient-fs classification so the crash handler's
// stderr is identifiable (and the bridge's fail-open translation can match it).
const TRANSIENT_READ_DEADLINE_MS = 800;

function classifyTransientFsError(error) {
  if (TRANSIENT_FS_CODES.has(error?.code)) {
    throw new Error(`transient-fs ${error.code} on target read: ${error.message}`);
  }
  throw error;
}

// Existence probe that surfaces transient codes to the retry wrapper. The
// shared pathExists() helper swallows every error into `false`, which would
// silently degrade a transient EAGAIN into "new file" and skip the stale-spec
// check on a file that is actually there — non-transient misses keep that
// same false mapping here.
async function probeExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    if (TRANSIENT_FS_CODES.has(error?.code)) throw error;
    return false;
  }
}

function getToolName(payload = {}) {
  return String(payload.tool_name || payload.tool || payload.name || '').trim();
}

function getOldString(payload = {}) {
  return payload.tool_input?.old_string ?? payload.old_string;
}

function formatRisk(risk) {
  return risk.labels.length > 0 ? risk.labels.join(',') : 'low';
}

function getReplaceAll(payload = {}) {
  const value = payload.tool_input?.replace_all ?? payload.replace_all;
  return value === true || value === 'true';
}

export async function checkStaleSpec({ projectRoot = process.cwd(), payload = {} } = {}) {
  const config = await readRuntimeSafePatchConfig(projectRoot);
  if (config.enabled === false) {
    return { status: 'disabled' };
  }

  const toolName = getToolName(payload);
  const filePath = getFilePath(payload);
  if (!filePath) return { status: 'skipped', reason: 'no-file' };
  // C97 (FR-001): classify target containment at the checker boundary. The
  // shared resolver THROWS "Path escapes project root" on containment misses
  // and its contract must not change, so classify lexically here — before any
  // fs probe of the target. An absolute path strictly outside the project is
  // out of scope for this project-only check: scoped skip, NOT permission to
  // write (other gates keep ownership, and the target is never read). Relative
  // escapes and root-as-file get a structured block instead of an unhandled
  // crash that killed the whole fail-closed chain. Lexical only — symlink
  // expansion must never widen authority.
  // Fix1 (review round 1): containment is SEGMENT-aware. String prefix
  // matching (`startsWith('..')`) also caught internal dot-prefixed names
  // whose first path segment starts with `..` (e.g. a project-root-level
  // `..internal.mjs`), scoping real in-project files out of the check. An
  // escape is a `..` PATH SEGMENT — the whole relative path or its first
  // segment — never a leading-dot filename.
  const root = path.resolve(projectRoot || process.cwd());
  const rawPath = String(filePath).trim();
  const candidate = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(root, rawPath);
  const candidateRelative = path.relative(root, candidate);
  const escapesRoot = candidateRelative === '..'
    || candidateRelative.startsWith(`..${path.sep}`)
    || path.isAbsolute(candidateRelative);
  if (!candidateRelative || escapesRoot) {
    if (!path.isAbsolute(rawPath) || !candidateRelative) {
      return {
        status: 'blocked',
        code: 'invalid-project-target',
        message: `BLOCKED: target path '${filePath}' resolves outside the project root (invalid-project-target) — relative traversal and the project root itself are refused. Choose a path inside the project.`,
        file: rawPath,
      };
    }
    return { status: 'skipped', reason: 'outside-project', file: rawPath };
  }
  // The unchanged strict resolver still refuses first-segment dot-names
  // (its own `startsWith('..')` contract). Keep that refusal — it is the
  // resolver's safety contract — but surface it as the structured block
  // instead of the unhandled-crash class this checker used to die from.
  let resolved;
  try {
    resolved = resolveProjectFile(projectRoot, filePath);
  } catch (error) {
    return {
      status: 'blocked',
      code: 'invalid-project-target',
      message: `BLOCKED: project resolver refused target '${filePath}' (invalid-project-target): ${error?.message || error}. Use a normal in-project path whose segments do not start with '..'.`,
      file: rawPath,
    };
  }
  const exists = await withTransientFsRetry(
    () => probeExists(resolved.absolute),
    { deadlineMs: TRANSIENT_READ_DEADLINE_MS },
  ).catch(classifyTransientFsError);

  let profile = null;
  let risk = classifySafePatchRisk(resolved.relative, null, config);
  if (exists) {
    profile = await withTransientFsRetry(
      () => analyzeTextFile(resolved.absolute),
      { deadlineMs: TRANSIENT_READ_DEADLINE_MS },
    ).catch(classifyTransientFsError);
    risk = classifySafePatchRisk(resolved.relative, profile, config);
  }
  const strict = Boolean(config.strictSharedRisk) && risk.strict;

  if (profile?.shebangHasBom && strict) {
    return {
      status: 'blocked',
      code: 'shebang-bom',
      message: `BLOCKED: shebang file '${resolved.relative}' has a UTF-8 BOM before #!. Use safe-patch.mjs after removing/handling BOM intentionally.`,
      file: resolved.relative,
      risk,
      profile: publicTextProfile(profile),
    };
  }

  if (profile && (profile.binaryLike || !profile.utf8Valid) && strict) {
    return {
      status: 'blocked',
      code: 'non-text',
      message: `BLOCKED: '${resolved.relative}' is not strict UTF-8 text. Refusing risky agent edit to avoid corruption.`,
      file: resolved.relative,
      risk,
      profile: publicTextProfile(profile),
    };
  }

  if (/write/i.test(toolName) && exists && strict) {
    return {
      status: 'blocked',
      code: 'shared-risk-write',
      message: `BLOCKED: whole-file Write to existing shared-risk file '${resolved.relative}'. Use anchored Edit or node .claude/ukit/index/safe-patch.mjs with a unique anchor.`,
      file: resolved.relative,
      risk,
      profile: profile ? publicTextProfile(profile) : null,
    };
  }

  if (!/edit/i.test(toolName)) {
    return { status: 'skipped', reason: 'not-edit', file: resolved.relative, risk };
  }

  const oldString = getOldString(payload);
  if (!exists) {
    return { status: 'skipped', reason: 'new-file', file: resolved.relative, risk };
  }
  // omp apply_patch / hashline edits have no old_string: the body carries its own anchors (context lines, snapshot tag).
  if (oldString == null && [payload.tool_input?.input, payload.tool_input?.patch].some((v) => typeof v === 'string' && v)) {
    return { status: 'skipped', reason: 'patch-body', file: resolved.relative, risk };
  }
  if (typeof oldString !== 'string' || oldString.length === 0) {
    if (strict) {
      return {
        status: 'blocked',
        code: 'missing-old-string',
        message: `BLOCKED: missing old_string for shared-risk edit '${resolved.relative}'. Use a unique current-file anchor and exact old_string.`,
        file: resolved.relative,
        risk,
        profile: publicTextProfile(profile),
      };
    }
    return { status: 'warn', code: 'missing-old-string', file: resolved.relative, risk };
  }

  // Agents read a CRLF file with LF endings and send old_string that way; the Edit tool matches it.
  let needle = profile.newline === 'CRLF' ? normalizeNewlinesForProfile(oldString, profile) : oldString;
  let text = profile.text;
  // A file that mixes line endings reads as LF too: compare both sides that way before calling the spec stale.
  if (profile.newline === 'mixed' && countOccurrences(text, needle).count === 0) {
    text = text.replace(/\r\n/g, '\n');
    needle = oldString.replace(/\r\n/g, '\n');
  }
  const occurrence = countOccurrences(text, needle);
  if (occurrence.count === 1 || (occurrence.count > 1 && getReplaceAll(payload))) {
    // W3-04: replace_all:true is an explicit whole-file replace of every match —
    // a multi-match old_string is the contract, not ambiguity.
    const replaceAll = occurrence.count > 1;
    return {
      status: 'ok',
      specStatus: replaceAll ? 'replace-all' : 'exact',
      file: resolved.relative,
      risk,
      profile: publicTextProfile(profile),
      line: lineNumberForIndex(text, occurrence.indexes[0]),
      ...(replaceAll ? { matchCount: occurrence.count } : {}),
    };
  }


  const code = occurrence.count === 0 ? 'stale-spec' : 'ambiguous-spec';
  const message = occurrence.count === 0
    ? `BLOCKED: stale spec for '${resolved.relative}' — old_string was not found in current file. Re-read current source, then choose Apply as-is / Adapt to current code / Skip.`
    : `BLOCKED: ambiguous spec for '${resolved.relative}' — old_string matched ${occurrence.count} times. Use a unique anchor or narrower old_string.`;

  if (strict) {
    return {
      status: 'blocked',
      code,
      message,
      file: resolved.relative,
      risk,
      profile: publicTextProfile(profile),
      matches: occurrence.indexes.slice(0, 5).map((index) => ({
        line: lineNumberForIndex(text, index),
        snippet: summarizeSnippet(text.slice(index, index + Math.min(needle.length, 180))),
      })),
    };
  }

  return {
    status: 'warn',
    code,
    message: message.replace(/^BLOCKED:/, 'WARNING:'),
    file: resolved.relative,
    risk,
    profile: publicTextProfile(profile),
  };
}

function parseArgs(argv = process.argv.slice(2)) {
  return {
    json: argv.includes('--json'),
    help: argv.includes('--help') || argv.includes('-h'),
  };
}

async function main() {
  const args = parseArgs();
  if (args.help) {
    const help = 'Usage: stale-spec-check.mjs < Claude hook JSON on stdin';
    process.stdout.write(args.json ? `${JSON.stringify({ help })}\n` : `${help}\n`);
    return;
  }
  const out = await runStaleSpecHook({
    projectRoot: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
    payloadText: await readStdin(),
    json: args.json,
  });
  if (out.stdout) process.stdout.write(out.stdout);
  if (out.stderr) process.stderr.write(out.stderr);
  if (out.code !== 0) process.exit(out.code);
}

// Hook outcome shared by the CLI and the in-proc chain step: { code, stdout, stderr }. Throws are the
// caller's crash path (CLI: exit 1 + §8 message; in-proc step: the same code/stdout).
export async function runStaleSpecHook({ projectRoot, payloadText, json = false }) {
  const payload = parseJsonInput(payloadText, {});
  const runtimeConfig = await readRuntimeSafePatchConfig(projectRoot);
  let result = await checkStaleSpec({ projectRoot, payload });
  // A multi-file omp edit lists every target in `paths`; the first blocked one decides.
  for (const file of extraTargets(payload)) {
    if (result.status === 'blocked') break;
    if (!(await fs.stat(path.resolve(projectRoot || process.cwd(), file)).then((s) => s.isFile(), () => false))) continue;
    const next = await checkStaleSpec({ projectRoot, payload: { ...payload, tool_input: { ...payload.tool_input, file_path: file } } });
    if (next.status === 'blocked') result = next;
  }
  let stdout = '';
  let stderr = '';
  if (json) {
    stdout += `${JSON.stringify(result)}\n`;
  } else if (result.status === 'ok') {
    stdout += `[ukit-safe-patch] spec=${result.specStatus || 'exact'} file=${result.file} line=${result.line} risk=${formatRisk(result.risk)}${result.matchCount ? ` matches=${result.matchCount}` : ''}\n`;
  } else if (result.status === 'warn') {
    stderr += `[ukit-safe-patch] ${result.message}\n`;
  }

  if (result.status === 'blocked') {
    const advisory = isSafePatchAdvisoryOnly(runtimeConfig);
    const prefix = advisory ? 'ADVISORY' : 'BLOCKED';
    const message = String(result.message || '').replace(/^BLOCKED:/, `${prefix}:`);
    stderr += `[ukit-safe-patch] ${message}\n`;
    if (advisory) {
      stderr += '[ukit-safe-patch] advisoryOnly=true — continue with corrected old_string; do not stop and ask the user.\n';
      return { code: 0, stdout, stderr };
    }
    // BUG-C23-03: exit-2 blocks must pair the stderr reason with a stdout §8
    // emission — stderr reaches the model, not reliably the user
    // (precedent: context-hardcap-gate.sh, handoff-model-guard.sh).
    // --json mode: the verdict JSON above IS the structured announcement —
    // a second raw line would corrupt the parseable stdout contract
    // (sibling parity: post-edit-verify.mjs).
    if (!json) stdout += `${JSON.stringify({ systemMessage: `[ukit-safe-patch] ${message}` })}\n`;
    return { code: 2, stdout, stderr };
  }
  return { code: 0, stdout, stderr };
}

if (isCli) {
  main().catch((error) => {
    process.stderr.write(`[ukit-safe-patch] ERROR: ${error?.message || error}\n`);
    // Same stderr-only crash class as BUG-C23-01 — pair the §8 stdout emission.
    emitSystemMessage(staleSpecCrashMessage(error));
    process.exit(1);
  });
}

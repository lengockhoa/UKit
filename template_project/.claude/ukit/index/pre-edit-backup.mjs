import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { analyzeTextFile, publicTextProfile } from '../runtime/text-profile.mjs';
import { classifySafePatchRisk, parseJsonInput, pathExists, readRuntimeSafePatchConfig, readBoundWorktree, resolveEditTarget } from '../runtime/safe-patch-core.mjs';
import { fileURLToPath } from 'node:url';
import { extraTargets, getFilePath, readStdin } from './lib/kit.mjs';

const isCli = Boolean(process.argv[1]) && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1]);

// Hook-context self-deadline (2.4.1 orphan-leak class): the pre-edit-backup hook passes
// UKIT_HOOK_DEADLINE_MS so a wedged read can never orphan this process past the hook
// budget. Non-hook usage never sets it and is never self-killed. CLI only: the in-proc
// chain step (hooks/pre-edit-backup.mjs) imports this module and owns its own deadline.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);
if (isCli && Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
  setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
}

// Large copies are stored gzipped, about a quarter of the size. Small ones stay plain, and
// so do huge ones: compressing those could run past the hook deadline.
const GZIP_FROM_BYTES = 64 * 1024;
const GZIP_UP_TO_BYTES = 8 * 1024 * 1024;

function getToolName(payload = {}) {
  return String(payload.tool_name || payload.tool || payload.name || '').trim() || 'Edit/Write';
}

async function pruneOldBackups(projectRoot, config) {
  const retentionDays = Number(config.backupRetentionDays || 30);
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return;
  const backupsRoot = path.join(projectRoot, '.ukit', 'storage', 'backups');
  const entries = await fs.readdir(backupsRoot, { withFileTypes: true }).catch(() => []);
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  await Promise.all(entries.map(async (entry) => {
    if (!entry.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) return;
    const backupTime = Date.parse(`${entry.name}T00:00:00.000Z`);
    if (!Number.isFinite(backupTime) || backupTime >= cutoffMs) return;
    await fs.rm(path.join(backupsRoot, entry.name), { recursive: true, force: true });
  }));
}

export async function backupIfNeeded({ projectRoot, payload }) {
  const config = await readRuntimeSafePatchConfig(projectRoot);
  if (config.enabled === false || config.backupEnabled === false) return { status: 'disabled' };
  await pruneOldBackups(projectRoot, config);
  const filePath = getFilePath(payload);
  if (!filePath) return { status: 'skipped', reason: 'no-file' };
  const resolved = resolveEditTarget(projectRoot, filePath, { allowedWorktree: readBoundWorktree(projectRoot, payload?.cwd, payload?.session_id || payload?.sessionId) });
  if (!(await pathExists(resolved.absolute))) return { status: 'skipped', reason: 'new-file', file: resolved.relative };
  const profile = await analyzeTextFile(resolved.absolute);
  const risk = classifySafePatchRisk(resolved.relative, profile, config);
  if (!risk.strict) return { status: 'skipped', reason: 'low-risk', file: resolved.relative };

  const session = new Date().toISOString().slice(0, 10);
  const backupRoot = path.join(projectRoot, '.ukit', 'storage', 'backups', session);
  const filesDir = path.join(backupRoot, 'files');
  await fs.mkdir(filesDir, { recursive: true });
  const packed = profile.size >= GZIP_FROM_BYTES && profile.size <= GZIP_UP_TO_BYTES;
  const backupName = `${profile.sha256}-before${packed ? '.gz' : ''}`;
  const rollbackPath = path.join(filesDir, backupName);
  if (packed) {
    // Same permissions as the source, as a plain copy keeps them.
    const { mode } = await fs.stat(resolved.absolute);
    const bytes = gzipSync(await fs.readFile(resolved.absolute), { level: 1 });
    await fs.writeFile(rollbackPath, bytes, { mode: mode | 0o200 });
  } else {
    await fs.copyFile(resolved.absolute, rollbackPath);
  }
  const manifestPath = path.join(backupRoot, 'manifest.jsonl');
  const entry = {
    // C92-D-03: explicit row typing — post-edit-verify consumes a baseline by
    // manifest order, so readers must be able to tell a pre-edit backup row
    // from a post-edit audit row without inferring it from field presence.
    event: 'pre-edit',
    file: resolved.key,
    beforeHash: profile.sha256,
    profile: publicTextProfile(profile),
    tool: getToolName(payload),
    timestamp: new Date().toISOString(),
    riskLabels: risk.labels,
    rollbackPath: path.relative(projectRoot, rollbackPath).replace(/\\/g, '/'),
  };
  await fs.appendFile(manifestPath, `${JSON.stringify(entry)}\n`, 'utf8');
  return { status: 'backed-up', ...entry };
}

// Hook outcome shared by the CLI and the in-proc chain step: { code, stdout, stderr }.
// A multi-file omp edit lists every target in `paths`: each one gets its backup and its worktree check.
export async function runBackupHook({ projectRoot, payloadText }) {
  const payload = parseJsonInput(payloadText, {});
  const out = await backupOne(projectRoot, payload);
  for (const file of extraTargets(payload)) {
    if (out.deny) break;
    if (!(await fs.stat(path.resolve(projectRoot || process.cwd(), file)).then((s) => s.isFile(), () => false))) continue;
    const next = await backupOne(projectRoot, { ...payload, tool_input: { ...payload.tool_input, file_path: file } });
    if (next.deny) return next;
    out.code = out.code || next.code;
    out.stdout += next.stdout;
    out.stderr += next.stderr;
  }
  return out;
}

async function backupOne(projectRoot, payload) {
  try {
    const result = await backupIfNeeded({ projectRoot, payload });
    const stdout = result.status === 'backed-up' ? `[ukit-safe-patch] backup=${result.rollbackPath} file=${result.file}${result.rollbackPath.endsWith('.gz') ? ' (the copy is gzip-compressed)' : ''}\n` : '';
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    if (error?.osTemp) return { code: 0, stdout: '', stderr: '' }; // OS temp scratch target: silent skip
    // V5-15: a task bound to one worktree must not write into a sibling; that refusal is a real deny, not an advisory backup failure.
    if (error?.siblingWorktree) {
      const reason = `${error.message} (target is inside sibling worktree ${error.siblingWorktree}; this task is bound to another worktree, so sibling-worktree writes are refused)`;
      return { code: 1, stdout: `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } })}\n`, stderr: `[ukit-safe-patch] backup ERROR: ${error.message}\n`, deny: true };
    }
    return { code: 1, stdout: '', stderr: `[ukit-safe-patch] backup ERROR: ${error?.message || error}\n` };
  }
}

async function main() {
  const out = await runBackupHook({ projectRoot: process.env.CLAUDE_PROJECT_DIR || process.cwd(), payloadText: await readStdin() });
  if (out.stdout) process.stdout.write(out.stdout);
  if (out.stderr) process.stderr.write(out.stderr);
  if (out.code !== 0) process.exit(out.code);
}

if (isCli) {
  main().catch((error) => {
    process.stderr.write(`[ukit-safe-patch] backup ERROR: ${error?.message || error}\n`);
    process.exit(1);
  });
}

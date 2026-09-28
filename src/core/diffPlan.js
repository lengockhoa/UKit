import fs from 'node:fs/promises';
import { isSymlinkTo } from './fileOps.js';
import { GATEWAY_RESILIENCE_ENV_DEFAULTS } from './gatewayResilienceEnv.js';
import { isOmpConfigTarget, mergeOmpConfig } from './ompConfigMerge.js';

const GATEWAY_RESILIENCE_KEYS = new Set(Object.keys(GATEWAY_RESILIENCE_ENV_DEFAULTS));

// Read errors split in two: ENOENT is the ONLY state that means "absent" (→ a
// 'create' plan). Every other error — EACCES, EISDIR, EIO, ENOTDIR — means the
// target may exist but cannot be compared. Collapsing those into `null` would
// look identical to "missing" and the apply step would either overwrite the
// live file atomically with no .bak (W2-C4) or crash mid-install on a 'wx'
// create (W2-C6). Unreadable targets get a non-write action instead.
async function readFileOrStatus(filePath, encoding = 'utf8') {
  try {
    if (encoding === null) {
      return { status: 'ok', content: await fs.readFile(filePath) };
    }
    return { status: 'ok', content: await fs.readFile(filePath, encoding) };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { status: 'missing' };
    }
    return { status: 'unreadable', error };
  }
}

function conflictResult(entry, error) {
  const code = error?.code ?? 'unknown';
  console.warn(
    `[UKit] Warning: cannot read ${entry.targetPath} (${code}) — leaving it untouched instead of treating it as absent. Fix permissions or remove it manually.`,
  );
  return { ...entry, exists: true, action: 'conflict', existingContent: null };
}

async function checkLinkStatus(targetPath, linkTarget) {
  try {
    const stat = await fs.lstat(targetPath);
    if (!stat.isSymbolicLink()) {
      return 'update'; // exists but is not a symlink — needs replacing
    }
    return (await isSymlinkTo(targetPath, linkTarget)) ? 'unchanged' : 'update';
  } catch {
    return 'create'; // does not exist
  }
}

// Settings.json uses a strategy where only the gateway-resilience env keys (managed by
// applyGatewayResilienceEnv post-apply) are ignored during the diff. Every other top-level
// key — including the rest of the env block — is still compared byte-for-byte against the
// template, so a template-side change to e.g. CLAUDE_CODE_AUTO_COMPACT_WINDOW still triggers
// a real reinstall. Without this carve-out, the managed gateway keys written by the post-apply
// step would cause a spurious "update" on every subsequent install.
//
// `permissions.defaultMode` is user-owned: the user picks their permission mode
// (bypassPermissions / plan / acceptEdits / default) and UKit must never change it.
// It is excluded from the drift comparison AND re-injected into the rendered content
// before write (mergeSettingsJson), so an install/update can never flip the user's mode.
// When the user has NOT set it, the template's shipped default applies on create/update.
const USER_OWNED_PERMISSION_KEYS = new Set(['defaultMode']);

function parseSettingsJson(content) {
  if (typeof content !== 'string') return null;
  try {
    const parsed = JSON.parse(content);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// Strip user-owned permission keys from a parsed permissions object for comparison.
// Returns a new object; never mutates the input.
function stripUserOwnedPermissionKeys(permissions) {
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) {
    return permissions;
  }
  const stripped = { ...permissions };
  for (const key of USER_OWNED_PERMISSION_KEYS) delete stripped[key];
  return stripped;
}

// Merge rendered settings.json with the user's existing file: the rendered template
// wins every key EXCEPT user-owned permission keys (currently permissions.defaultMode),
// which keep the value the user set. Returns the merged JSON as a string, or the
// rendered content unchanged when either side is unparseable.
export function mergeSettingsJson(existingContent, renderedContent) {
  const existing = parseSettingsJson(existingContent);
  const rendered = parseSettingsJson(renderedContent);
  if (!existing || !rendered) return renderedContent;
  const merged = { ...rendered };
  if (existing.permissions && typeof existing.permissions === 'object' && !Array.isArray(existing.permissions)) {
    const mergedPermissions = { ...(rendered.permissions && typeof rendered.permissions === 'object' ? rendered.permissions : {}) };
    for (const key of USER_OWNED_PERMISSION_KEYS) {
      if (key in existing.permissions) mergedPermissions[key] = existing.permissions[key];
    }
    merged.permissions = mergedPermissions;
  }
  return `${JSON.stringify(merged, null, 2)}\n`;
}

function settingsJsonIgnoresGatewayEnvDiff(existingContent, renderedContent) {
  if (typeof existingContent !== 'string' || typeof renderedContent !== 'string') {
    return false;
  }
  let parsedExisting;
  let parsedRendered;
  try {
    parsedExisting = JSON.parse(existingContent);
    parsedRendered = JSON.parse(renderedContent);
  } catch {
    return false;
  }
  if (!parsedExisting || typeof parsedExisting !== 'object' || Array.isArray(parsedExisting)) {
    return false;
  }
  if (!parsedRendered || typeof parsedRendered !== 'object' || Array.isArray(parsedRendered)) {
    return false;
  }

  for (const key of Object.keys(parsedRendered)) {
    if (key === 'env') continue;
    if (!(key in parsedExisting)) return false;
    const renderedValue = key === 'permissions'
      ? stripUserOwnedPermissionKeys(parsedRendered[key])
      : parsedRendered[key];
    const existingValue = key === 'permissions'
      ? stripUserOwnedPermissionKeys(parsedExisting[key])
      : parsedExisting[key];
    if (JSON.stringify(existingValue) !== JSON.stringify(renderedValue)) {
      return false;
    }
  }

  // Reverse direction: an existing top-level key that the template does NOT ship is also
  // drift. Catches template key REMOVAL (e.g. a previous template shipped `permissions`
  // and the new one dropped it) and user-side additions. The `merge_env_overwrite_with_backup`
  // strategy is a narrowed overwrite — the only carve-out is the UKit-managed gateway env
  // keys below — so every other byte mismatch must reinstall, in either direction.
  for (const key of Object.keys(parsedExisting)) {
    if (key === 'env') continue;
    if (!(key in parsedRendered)) return false;
  }

  const templateEnv = parsedRendered.env && typeof parsedRendered.env === 'object' && !Array.isArray(parsedRendered.env)
    ? parsedRendered.env
    : {};
  const fileEnv = parsedExisting.env && typeof parsedExisting.env === 'object' && !Array.isArray(parsedExisting.env)
    ? parsedExisting.env
    : {};

  // Only enforce template env keys that are NOT UKit-managed. UKit-managed keys
  // (CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK, CLAUDE_STREAM_IDLE_TIMEOUT_MS) are owned by
  // applyGatewayResilienceEnv — it adds them post-apply and preserves user overrides.
  for (const key of Object.keys(templateEnv)) {
    if (GATEWAY_RESILIENCE_KEYS.has(key)) continue;
    if (JSON.stringify(fileEnv[key]) !== JSON.stringify(templateEnv[key])) {
      return false;
    }
  }

  // Reverse direction for env: an env key in the file that the template does NOT ship
  // (and that is not UKit-managed) is also drift — a removed template env key, or a
  // user-added env key, must reinstall. UKit-managed gateway keys remain carved out
  // because applyGatewayResilienceEnv owns them post-apply.
  for (const key of Object.keys(fileEnv)) {
    if (GATEWAY_RESILIENCE_KEYS.has(key)) continue;
    if (!(key in templateEnv)) return false;
  }

  return true;
}

function resolveFileAction(entry, existingContent) {
  const exists = existingContent !== null;
  const binaryEntry = Buffer.isBuffer(entry.renderedContent);

  let action;
  if (!exists) {
    action = 'create';
  } else if (entry.mergeStrategy === 'append' && !binaryEntry) {
    action = existingContent.endsWith(entry.renderedContent) ? 'unchanged' : 'update';
  } else if (entry.mergeStrategy === 'prepend' && !binaryEntry) {
    action = existingContent.startsWith(entry.renderedContent) ? 'unchanged' : 'update';
  } else if (binaryEntry) {
    action = Buffer.isBuffer(existingContent) && existingContent.equals(entry.renderedContent)
      ? 'unchanged'
      : entry.mergeStrategy === 'skip'
        ? 'skip'
        : 'update';
  } else if (isOmpConfigTarget(entry.targetPath) && typeof existingContent === 'string' && typeof entry.renderedContent === 'string') {
    // SPEC §7 step 9: `.omp/config.yml` gets a semantic, comment-safe migration
    // merge — the action compares the MERGED text against the existing file, so
    // preserved user regions do not count as drift.
    const merged = mergeOmpConfig(existingContent, entry.renderedContent);
    action = merged.text === existingContent ? 'unchanged' : 'update';
    return { ...entry, renderedContent: merged.text, migrationReport: merged.report, exists, action, existingContent };
  } else if (entry.mergeStrategy === 'merge_env_overwrite_with_backup' && typeof existingContent === 'string') {
    // Settings.json: ignore UKit-managed gateway resilience env keys (post-apply written
    // and may carry user overrides). All other top-level keys — and the rest of the env
    // block — must still match the template, so genuine template updates still reinstall.
    // User-owned permission keys (permissions.defaultMode) are excluded from the drift
    // check AND merged back into the content that gets written, so install/update can
    // never flip the user's chosen permission mode.
    const merged = mergeSettingsJson(existingContent, entry.renderedContent);
    action = settingsJsonIgnoresGatewayEnvDiff(existingContent, entry.renderedContent) ? 'unchanged' : 'update';
    return { ...entry, renderedContent: merged, exists, action, existingContent };
  } else if (existingContent === entry.renderedContent) {
    action = 'unchanged';
  } else if (entry.mergeStrategy === 'skip') {
    action = 'skip';
  } else {
    action = 'update';
  }

  return { ...entry, exists, action, existingContent };
}

// A `mergeStrategy: skip` target must never be classified as "missing" just because it
// cannot be READ — a directory, broken symlink, FIFO/device, or unreadable (EACCES) file
// at the seed path all mean "exists, do not touch". An lstat that fails for a reason
// OTHER than ENOENT (W2-C6: EACCES on a parent, ELOOP, ENOTDIR) proves nothing at all —
// treating it as "absent" would send a 'create' action to apply, whose exclusive 'wx'
// write then crashes mid-install on a target that may have been there all along.
// Existence for skip entries is decided by lstat (no symlink follow, no device open —
// reading a FIFO would hang).
async function resolveSkipEntryAction(entry) {
  let stat;
  try {
    stat = await fs.lstat(entry.targetPath);
  } catch (statError) {
    if (statError?.code === 'ENOENT') {
      // Truly absent — seed it. The apply step still uses an exclusive 'wx'
      // create so a target appearing between diff and apply is not clobbered.
      return { ...entry, exists: false, action: 'create', existingContent: null };
    }
    return conflictResult(entry, statError);
  }

  // Only a regular, readable file can prove byte-equality for an 'unchanged' verdict.
  // Anything else — directory, symlink (valid or broken), FIFO, socket, device, or a
  // file we cannot read — is simply 'skip': present, owner-owned, hands off.
  if (!stat.isFile() || stat.isSymbolicLink()) {
    return { ...entry, exists: true, action: 'skip', existingContent: null };
  }
  const read = await readFileOrStatus(
    entry.targetPath,
    Buffer.isBuffer(entry.renderedContent) ? null : 'utf8',
  );
  if (read.status !== 'ok') {
    // 'missing' here means it vanished between lstat and read; 'unreadable'
    // means present-but-inaccessible. Either way: owner territory, skip it.
    return { ...entry, exists: read.status === 'unreadable', action: 'skip', existingContent: null };
  }
  return resolveFileAction(entry, read.content);
}

export async function diffInstallPlan(plan) {
  // Check all entries in parallel
  const results = await Promise.all(
    plan.entries.map(async (entry) => {
      if (entry.type === 'link') {
        const action = await checkLinkStatus(entry.targetPath, entry.linkTarget);
        return { ...entry, exists: action !== 'create', action, existingContent: null };
      }

      if (entry.mergeStrategy === 'skip') {
        return resolveSkipEntryAction(entry);
      }

      const read = await readFileOrStatus(
        entry.targetPath,
        Buffer.isBuffer(entry.renderedContent) ? null : 'utf8',
      );
      if (read.status === 'unreadable') {
        return conflictResult(entry, read.error);
      }
      return resolveFileAction(entry, read.status === 'ok' ? read.content : null);
    }),
  );

  return results;
}

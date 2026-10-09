import fs from 'node:fs/promises';
import { isSymlinkTo } from './fileOps.js';
import { GATEWAY_RESILIENCE_ENV_DEFAULTS } from './gatewayResilienceEnv.js';
import { isOmpConfigTarget, mergeOmpConfig } from './ompConfigMerge.js';
import { mergeRuntimeConfigText } from './runtimeConfigMerge.js';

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

// Settings.json ownership model (U1). `.claude/settings.json` is a shared file: UKit ships
// a baseline and users customise it. Ownership per key:
//   UKit-owned (template always wins):  `hooks` (the safety/enforcement wiring), the
//                                       template's own `env` keys, and every `permissions.deny`
//                                       entry the template ships.
//   Additive (union, template first):   `permissions.allow|deny|ask|additionalDirectories` —
//                                       user entries are kept; the template's entries are
//                                       always present.
//   User-owned (existing wins):         `permissions.defaultMode`, and every other key the
//                                       user already has (model, effortLevel, statusLine,
//                                       enabledPlugins, unknown/future keys, user env keys…).
//   Template-filled:                    keys the user does not have take the template value.
// Gateway-resilience env keys are post-apply managed (applyGatewayResilienceEnv) and are
// ignored by the drift comparison.
const UKIT_OWNED_TOP_LEVEL_KEYS = new Set(['hooks']);
const PERMISSION_LIST_KEYS = new Set(['allow', 'deny', 'ask', 'additionalDirectories']);
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseSettingsJson(content) {
  if (typeof content !== 'string') return null;
  try {
    const parsed = JSON.parse(content);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function unionList(templateList, userList) {
  const out = Array.isArray(templateList) ? [...templateList] : [];
  if (!Array.isArray(userList)) return out;
  const seen = new Set(out.map((item) => JSON.stringify(item)));
  for (const item of userList) {
    const key = JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function mergeSettingsObjects(existing, rendered) {
  const merged = {};
  for (const key of Object.keys(rendered)) {
    if (BLOCKED_KEYS.has(key)) continue;
    merged[key] = rendered[key];
  }
  for (const [key, userValue] of Object.entries(existing)) {
    if (BLOCKED_KEYS.has(key) || UKIT_OWNED_TOP_LEVEL_KEYS.has(key)) continue;
    if (!(key in rendered)) {
      merged[key] = userValue; // unknown/user key — preserved
      continue;
    }
    const templateValue = rendered[key];
    if (key === 'permissions' && isPlainObject(userValue) && isPlainObject(templateValue)) {
      const permissions = { ...templateValue };
      for (const [pKey, pValue] of Object.entries(userValue)) {
        if (BLOCKED_KEYS.has(pKey)) continue;
        if (PERMISSION_LIST_KEYS.has(pKey)) {
          permissions[pKey] = unionList(templateValue[pKey], pValue);
        } else {
          permissions[pKey] = pValue; // defaultMode + unknown permission keys are user-owned
        }
      }
      merged.permissions = permissions;
    } else if (key === 'env' && isPlainObject(userValue) && isPlainObject(templateValue)) {
      merged.env = { ...userValue, ...templateValue };
    } else if (key === 'permissions' || key === 'env') {
      // user value has the wrong shape (e.g. permissions: "x") — template shape wins
      merged[key] = templateValue;
    } else {
      merged[key] = userValue; // user-owned scalar/section (model, effortLevel, …)
    }
  }
  return merged;
}

// Merge rendered settings.json with the user's existing file per the ownership model above.
// Returns the merged JSON as a string, or the rendered content unchanged when either side is
// unparseable (the caller still takes a timestamped backup before writing).
export function mergeSettingsJson(existingContent, renderedContent) {
  const existing = parseSettingsJson(existingContent);
  const rendered = parseSettingsJson(renderedContent);
  if (!existing || !rendered) return renderedContent;
  return `${JSON.stringify(mergeSettingsObjects(existing, rendered), null, 2)}\n`;
}

function withoutGatewayEnv(settings) {
  if (!isPlainObject(settings.env)) return settings;
  const env = { ...settings.env };
  for (const key of GATEWAY_RESILIENCE_KEYS) delete env[key];
  return { ...settings, env };
}

function settingsJsonIgnoresGatewayEnvDiff(existingContent, renderedContent) {
  const existing = parseSettingsJson(existingContent);
  const rendered = parseSettingsJson(renderedContent);
  if (!existing || !rendered) return false;
  const merged = mergeSettingsObjects(existing, rendered);
  return JSON.stringify(canonicalize(withoutGatewayEnv(merged)))
    === JSON.stringify(canonicalize(withoutGatewayEnv(existing)));
}

// Key-order-insensitive structure for comparison (arrays keep order).
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonicalize(value[k])]));
  }
  return value;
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
  } else if (entry.id === 'runtime-config' && typeof existingContent === 'string' && typeof entry.renderedContent === 'string') {
    // U2: .ukit/storage/config.json is user-owned state seeded from the template — merge
    // by ownership instead of overwriting (see runtimeConfigMerge.js).
    const merged = mergeRuntimeConfigText(existingContent, entry.renderedContent);
    action = merged.changed ? 'update' : 'unchanged';
    return { ...entry, renderedContent: merged.text, migrationReport: merged.report, exists, action, existingContent };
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

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import YAML from 'yaml';
import { contentHashes, isSymlinkTo } from './fileOps.js';
import { GATEWAY_RESILIENCE_ENV_DEFAULTS } from './gatewayResilienceEnv.js';
import { mergeManagedTemplate, recordFor, renamesFor } from './managedTemplateMerge.js';
import { isOmpConfigTarget, mergeOmpConfig } from './ompConfigMerge.js';
import { mergeOmpProjectConfig } from './ompProjectConfig.js';
import { keepOwnerComments } from './ompOwnerText.js';
import { mergeRuntimeConfigText } from './runtimeConfigMerge.js';

const GATEWAY_RESILIENCE_KEYS = new Set(Object.keys(GATEWAY_RESILIENCE_ENV_DEFAULTS));

// Read errors split in two: ENOENT is the ONLY state that means "absent" (→ a
// 'create' plan). Every other error — EACCES, EISDIR, EIO, ENOTDIR — means the
// target may exist but cannot be compared. Collapsing those into `null` would
// look identical to "missing" and the apply step would either overwrite the
// live file atomically with no .bak (W2-C4) or crash mid-install on a 'wx'
// create (W2-C6). Unreadable targets get a non-write action instead.
// CR-13: managed AI_HANDOFF templates. Replace only when the installed file is still the
// content UKit last recorded (its sha256 in install.json); an owner-edited or legacy
// (no recorded hash) file is merged by `## ` section (see managedTemplateMerge.js) — no
// sidecar file is ever written.
// Root instruction files: with no recorded baseline (v3 upgrade) UKit sections are refreshed, owner-only sections kept.
// `trackedPaths` (absolute targets the last install recorded; null = not known) limits that to files UKit wrote.
const ROOT_INSTRUCTION_IDS = new Set(['root-claude-md', 'root-agents-md']);
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function resolveManagedTemplateAction(entry, recordedHashes, recordedSections = null, trackedPaths = null) {
  const template = Buffer.isBuffer(entry.renderedContent) ? entry.renderedContent : Buffer.from(entry.renderedContent, 'utf8');
  const templateHash = sha256(template);

  // A symlink or non-regular target is owner content, never a managed copy we may
  // replace: following it would read/write outside the project. lstat first so a
  // symlink to a readable file is not mistaken for a normal managed file.
  let lstat = null;
  try {
    lstat = await fs.lstat(entry.targetPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      return conflictResult(entry, error); // unreadable parent etc. — never treat as absent
    }
  }
  if (lstat && (lstat.isSymbolicLink() || !lstat.isFile())) {
    return conflictResult(entry, { code: lstat.isSymbolicLink() ? 'ESYMLINK' : 'ENOTFILE' });
  }

  const read = await readFileOrStatus(entry.targetPath, null);
  if (read.status === 'missing') {
    // ONLY a confirmed absence permits create; unreadable must never overwrite.
    return {
      ...entry, exists: false, action: 'create', existingContent: null, managedHash: templateHash,
      managedSections: recordFor(template.toString('utf8'), { markdown: /\.md$/i.test(entry.targetPath) }),
    };
  }
  if (read.status !== 'ok') {
    return conflictResult(entry, read.error);
  }
  const installed = read.content;
  const installedHash = sha256(installed);
  const markdown = /\.md$/i.test(entry.targetPath);
  const templateText = template.toString('utf8');
  const managedSections = recordFor(templateText, { markdown });
  if (installedHash === templateHash) {
    return { ...entry, exists: true, action: 'unchanged', existingContent: installed, managedHash: templateHash, managedSections };
  }
  if (differsOnlyByCrlf(entry.targetPath, installed, template)) {
    return { ...entry, exists: true, action: 'unchanged', existingContent: installed, managedHash: installedHash, managedSections };
  }
  if (contentHashes(installed).includes(recordedHashes?.get(entry.targetPath))) {
    return { ...entry, exists: true, action: 'update', existingContent: installed, managedHash: templateHash, managedSections };
  }
  // Owner-edited (or legacy, no recorded hash): merge by section, never a sidecar.
  const ownerText = decodeOwnerText(installed);
  if (ownerText === null) {
    console.warn(`[UKit] Warning: ${entry.targetPath} is not saved as UTF-8 — left untouched, so UKit's rules are not in it. Save it as UTF-8, then run \`ukit install\`.`);
    return { ...entry, exists: true, action: 'conflict', existingContent: null };
  }
  const merged = mergeManagedTemplate({
    existing: ownerText,
    template: templateText,
    recorded: recordedSections?.get(entry.targetPath) ?? null,
    markdown,
    renames: renamesFor(entry.targetPath),
    // Only a file an earlier install wrote (v3 kept no baseline). The owner's own CLAUDE.md found by a first install is
    // not UKit's: a section of theirs under a heading UKit also uses ("## Working Rules") stays as they wrote it.
    refreshUnbaselined: ROOT_INSTRUCTION_IDS.has(entry.id) && (trackedPaths === null || trackedPaths.has(entry.targetPath)),
  });
  const base = { ...entry, exists: true, existingContent: installed, managedSections: merged.sections, mergeNotices: merged.notices };
  if (!merged.changed) {
    return { ...base, action: 'unchanged', managedHash: null };
  }
  const mergedBuf = Buffer.from(merged.content, 'utf8');
  return {
    ...base,
    action: 'update',
    renderedContent: mergedBuf,
    managedHash: sha256(mergedBuf) === templateHash ? templateHash : null,
  };
}

// The owner's text when it can be read without losing a character, else null. UTF-8, or UTF-16 with a BOM (what
// Windows PowerShell writes for `echo x > CLAUDE.md`). A NUL means UTF-16/32 without a usable BOM, or no text at all.
function decodeOwnerText(bytes) {
  const mark = bytes.subarray(0, 2).toString('hex');
  let text = null;
  if (mark === 'fffe' || mark === 'feff') {
    if (bytes.length % 2) return null;
    const units = Buffer.from(bytes.subarray(2));
    if (mark === 'feff') units.swap16();
    text = units.toString('utf16le');
    if (/\p{Surrogate}/u.test(text)) return null;
  } else {
    text = bytes.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(bytes)) return null;
  }
  return text.includes('\0') ? null : text;
}

// A CRLF checkout (git autocrlf) of an unedited file is not drift. Shell scripts are excluded: bash rejects CRLF.
function differsOnlyByCrlf(targetPath, installed, shipped) {
  if (/\.sh$/i.test(targetPath) || installed.includes('\0')) return false;
  const lf = (value) => Buffer.from(value).toString('latin1').replace(/\r\n/g, '\n');
  return lf(installed) === lf(shipped);
}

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
//
// One-time defaults migrations (orchestrator tier + effort), provenance-guarded:
//   v1 `orchestrator-opus-medium-v1`: shipped sonnet/high -> opus/medium (main = Tier 3).
//   v2 `orchestrator-sonnet-v2`: shipped opus/medium -> sonnet/medium (main = Tier 2; Tier 3 is
//      reached through pinned agents, not the main session).
//   v3 `orchestrator-opus-v3` (owner direction 2026-12-11): shipped sonnet/medium -> opus/medium
//      (main = Tier 3 orchestrator; coding lanes are handed to Tier 2 workers automatically).
// A key is migrated ONLY when the file is UKit-tracked, v3 has not run (install.json
// `settingsDefaultsMigration`), and the user's values still equal a default UKit provably shipped:
//   - marker === v2 id: the file was managed through the sonnet era; migrate only when the FULL pair
//     is still exactly model "sonnet" + effortLevel "medium" (a changed effort = deliberate edit);
//   - marker === v1 id: the file was managed through the opus era; the FULL pair "opus" + "medium"
//     already equals the v3 template, so nothing changes;
//   - install.json `settingsShippedDefaults` (recorded when UKit created the file) equals the full pair;
//   - no marker (very old install): legacy sonnet/high chain straight to the template
//     (model sonnet -> opus, effortLevel high -> medium), key by key.
// A bare value match without provenance never overwrites anything; settings.local.json and user
// settings (never edited by UKit) always win at runtime.
export const SETTINGS_DEFAULTS_MIGRATION_ID = 'orchestrator-opus-v3';
export const SETTINGS_DEFAULTS_MIGRATION_V2_ID = 'orchestrator-sonnet-v2';
export const SETTINGS_DEFAULTS_MIGRATION_V1_ID = 'orchestrator-opus-medium-v1';
const LEGACY_SHIPPED_SETTINGS = { model: 'sonnet', effortLevel: 'high' };
const V1_SHIPPED_SETTINGS = { model: 'opus', effortLevel: 'medium' };
const V2_SHIPPED_SETTINGS = { model: 'sonnet', effortLevel: 'medium' };
const UKIT_OWNED_TOP_LEVEL_KEYS = new Set(['hooks']);
const PERMISSION_LIST_KEYS = new Set(['allow', 'deny', 'ask', 'additionalDirectories']);
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseSettingsJson(content) {
  if (typeof content !== 'string') return null;
  try {
    const parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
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

function pairMatches(existing, pair) {
  return isPlainObject(pair) && typeof pair.model === 'string' && typeof pair.effortLevel === 'string'
    && existing.model === pair.model && existing.effortLevel === pair.effortLevel;
}

// Keys whose old shipped default is provably still in place and should take the new template value.
function legacyDefaultKeys(existing, rendered, options) {
  const { migrateDefaults = false, migrationMarker = null, shippedDefaults = null } = options ?? {};
  if (!migrateDefaults || migrationMarker === SETTINGS_DEFAULTS_MIGRATION_ID) return [];
  const differs = (key) => key in rendered && rendered[key] !== existing[key];
  const pairProven = (migrationMarker === SETTINGS_DEFAULTS_MIGRATION_V1_ID && pairMatches(existing, V1_SHIPPED_SETTINGS))
    || (migrationMarker === SETTINGS_DEFAULTS_MIGRATION_V2_ID && pairMatches(existing, V2_SHIPPED_SETTINGS))
    || pairMatches(existing, shippedDefaults);
  if (pairProven) return ['model', 'effortLevel'].filter(differs);
  if (migrationMarker) return [];
  return Object.keys(LEGACY_SHIPPED_SETTINGS).filter((key) => existing[key] === LEGACY_SHIPPED_SETTINGS[key] && differs(key));
}

export function settingsDefaultsMigrationKeys(existingContent, renderedContent, options = { migrateDefaults: true }) {
  const existing = parseSettingsJson(existingContent);
  const rendered = parseSettingsJson(renderedContent);
  return existing && rendered ? legacyDefaultKeys(existing, rendered, options) : [];
}

// Hook entries UKit retired (completion-gate.sh is live again: the template registers it on Stop). Their registrations are dropped on update even when the
// project still references them; listed by basename, matched only under UKit's own hook dir.
export const RETIRED_UKIT_HOOK_SCRIPTS = Object.freeze(['task-watchdog.sh']);
const HOOK_SCRIPT_REF = /\.claude[\\/](?:hooks|ukit)[\\/][^"'\s:]+/g;

function hookScriptBasenames(command) {
  if (typeof command !== 'string') return [];
  return (command.match(HOOK_SCRIPT_REF) || []).map((ref) => ref.split(/[\\/]/).pop());
}

function renderedHookBasenames(renderedHooks) {
  const names = new Set();
  for (const groups of Object.values(isPlainObject(renderedHooks) ? renderedHooks : {})) {
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const hook of Array.isArray(group?.hooks) ? group.hooks : []) {
        for (const name of hookScriptBasenames(hook?.command)) names.add(name);
      }
    }
  }
  return names;
}

// Provenance: a hook is UKit-managed when its command runs UKit's chain runner or references a
// script UKit ships (current template) or retired, under `.claude/hooks|ukit/`. Everything else —
// user hooks, third-party hooks, user scripts that happen to live in `.claude/hooks/` — is preserved.
export function isUkitManagedHook(hook, ukitNames) {
  const names = hookScriptBasenames(hook?.command);
  return names.some((name) => name === 'hook-chain-runner.mjs' || ukitNames.has(name) || RETIRED_UKIT_HOOK_SCRIPTS.includes(name));
}
// (task-watchdog.sh is still a current template step, so in settings.json it is always managed and
// re-supplied by the template only where the template registers it — never under Stop.)

// Template hooks win; user/third-party hook entries from the existing file are carried over under
// their original event + matcher. UKit-managed entries (current or retired) are never carried over,
// so a legacy UKit Stop registration disappears while a user's own Stop hook survives.
function mergeHooks(existingHooks, renderedHooks) {
  const merged = isPlainObject(renderedHooks) ? JSON.parse(JSON.stringify(renderedHooks)) : {};
  if (!isPlainObject(existingHooks)) return merged;
  const ukitNames = renderedHookBasenames(renderedHooks);
  for (const [event, groups] of Object.entries(existingHooks)) {
    if (BLOCKED_KEYS.has(event) || !Array.isArray(groups)) continue;
    for (const group of groups) {
      if (!isPlainObject(group) || !Array.isArray(group.hooks)) continue;
      const kept = group.hooks.filter((hook) => !isUkitManagedHook(hook, ukitNames));
      if (!kept.length) continue;
      const carried = { ...group, hooks: kept };
      const list = Array.isArray(merged[event]) ? merged[event] : (merged[event] = []);
      const key = JSON.stringify(carried);
      if (!list.some((g) => JSON.stringify(g) === key)) list.push(carried);
    }
  }
  return merged;
}

function mergeSettingsObjects(existing, rendered, options = {}) {
  const migrated = new Set(legacyDefaultKeys(existing, rendered, options));
  const merged = {};
  for (const key of Object.keys(rendered)) {
    if (BLOCKED_KEYS.has(key)) continue;
    merged[key] = rendered[key];
  }
  if ('hooks' in rendered || 'hooks' in existing) merged.hooks = mergeHooks(existing.hooks, rendered.hooks);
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
      merged[key] = migrated.has(key) ? templateValue : userValue; // user-owned scalar/section (model, effortLevel, …)
    }
  }
  return merged;
}

// Re-serialized files keep the file's own newline style. settings.json gets no BOM back: nothing shows a host reads one.
function keepNewlines(original, text) {
  return original.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
}

function keepBom(original, text) {
  return original.startsWith('\uFEFF') ? `\uFEFF${text}` : text;
}

// Merge rendered settings.json with the user's existing file per the ownership model above.
// Returns the merged JSON as a string, or the rendered content unchanged when either side is
// unparseable (the caller still takes a timestamped backup before writing).
export function mergeSettingsJson(existingContent, renderedContent, options = {}) {
  const existing = parseSettingsJson(existingContent);
  const rendered = parseSettingsJson(renderedContent);
  if (!existing || !rendered) return renderedContent;
  return keepNewlines(existingContent, `${JSON.stringify(mergeSettingsObjects(existing, rendered, options), null, 2)}\n`);
}

// Key names in the order the owner wrote them (objects only, no values): the merge puts UKit's keys first.
function keyOrderOf(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.entries(value).map(([key, child]) => [key, keyOrderOf(child)]);
}

function inKeyOrder(value, order) {
  if (!order || !value || typeof value !== 'object' || Array.isArray(value)) return value;
  const known = new Map(order);
  const keys = [...known.keys(), ...Object.keys(value).filter((key) => !known.has(key))];
  return Object.fromEntries(keys.filter((key) => Object.hasOwn(value, key)).map((key) => [key, inKeyOrder(value[key], known.get(key))]));
}

// What install records about the owner's settings.json: its layout and key names only, never a value.
export function settingsFormatOf(text) {
  if (typeof text !== 'string') return null;
  const body = text.replace(/^\uFEFF/, '');
  return {
    bom: text.startsWith('\uFEFF'),
    eol: body.includes('\r\n') ? '\r\n' : '\n',
    finalNewline: body.endsWith('\n'),
    indent: /\n([ \t]+)/.exec(body)?.[1] ?? '',
    keyOrder: keyOrderOf(parseSettingsJson(text)),
  };
}

// The layout plus which of the owner's list entries UKit also ships, with their positions, and which env keys already
// held UKit's value: only public template strings, never an owner value. A file that already runs UKit's hooks is not the owner's original, so it proves nothing.
export function settingsRecordOf(existingContent, templateRender) {
  const format = settingsFormatOf(existingContent);
  const existing = parseSettingsJson(existingContent);
  if (!existing || existingContent.includes('hook-chain-runner')) return format;
  const { permissions: shipped, env: shippedEnv } = parseSettingsJson(templateRender) ?? {};
  const shared = {};
  const env = Object.keys(shippedEnv ?? {}).filter((key) => existing.env?.[key] === shippedEnv[key]);
  if (env.length > 0) shared.env = env;
  for (const key of PERMISSION_LIST_KEYS) {
    const list = existing.permissions?.[key];
    if (!Array.isArray(list) || !Array.isArray(shipped?.[key])) continue;
    shared[key] = list.flatMap((item, at) => (shipped[key].includes(item) ? [[at, item]] : []));
  }
  return { ...format, shared };
}

// Before a later install merges: what the owner has taken out since is no longer theirs to get back.
// `content` is the file on disk, null when it is gone.
export function settingsRecordStill(format, content) {
  if (!format?.shared) return format;
  const current = content === null ? {} : parseSettingsJson(content);
  if (!current) return format;
  const prune = (order, value) => order && order.flatMap(([key, child]) => (isPlainObject(value) && Object.hasOwn(value, key)
    ? [[key, prune(child, value[key])]] : []));
  const keyOrder = prune(format.keyOrder, current);
  const shared = Object.fromEntries(Object.entries(format.shared).map(([name, list]) => [name, list.filter((entry) => (name === 'env'
    ? Object.hasOwn(current.env ?? {}, entry)
    : Array.isArray(current.permissions?.[name]) && current.permissions[name].includes(entry[1])))]));
  // An emptied record must not read as "the file was {} before UKit".
  return { ...format, keyOrder: keyOrder?.length || format.keyOrder?.length === 0 ? keyOrder : null, shared };
}

function writeInFormat(value, { bom, eol, finalNewline, indent, keyOrder }) {
  const newline = eol === '\r\n' ? '\r\n' : '\n';
  const text = JSON.stringify(inKeyOrder(value, keyOrder), null, indent).replace(/\n/g, newline);
  return `${bom ? '\uFEFF' : ''}${text}${finalNewline ? newline : ''}`;
}

// Uninstall view of the shared file: what is left once UKit's own entries are taken out (the reverse of the ownership
// model above). `null` = nothing of the owner's is in there, so the file can go. An unreadable file is kept as it is.
// `format` (see settingsFormatOf) lays the result out like the file the first install found.
export function ownerSettingsRemainder(currentContent, templateContent, { gatewayDefaults = {}, shippedDefaults = null, format = null } = {}) {
  const current = parseSettingsJson(currentContent);
  const template = parseSettingsJson(templateContent);
  if (!current || !template) return currentContent;
  const same = (a, b) => JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
  // With a record of the owner's original, a key it named stays even when its value equals a UKit default.
  const had = new Map((format?.shared && format.keyOrder) || []);
  const hadIn = (section) => new Set((had.get(section) ?? []).map(([name]) => name));
  const left = {};
  for (const [key, value] of Object.entries(current)) {
    if (BLOCKED_KEYS.has(key)) continue;
    if (key === 'hooks') {
      const names = renderedHookBasenames(template.hooks);
      const hooks = {};
      for (const [event, groups] of Object.entries(isPlainObject(value) ? value : {})) {
        const kept = (Array.isArray(groups) ? groups : [])
          .map((g) => ({ ...g, hooks: (Array.isArray(g?.hooks) ? g.hooks : []).filter((h) => !isUkitManagedHook(h, names)) }))
          .filter((g) => g.hooks.length > 0);
        if (kept.length > 0) hooks[event] = kept;
      }
      if (Object.keys(hooks).length > 0 || had.has(key)) left.hooks = hooks;
    } else if (key === 'env' && isPlainObject(value)) {
      const owned = hadIn(key);
      // Install overwrites the template's env keys, so one is the owner's only if it already held UKit's value.
      const unchanged = new Set(format?.shared?.env);
      const env = Object.fromEntries(Object.entries(value).filter(([k, v]) => (k in (template.env ?? {})
        ? unchanged.has(k)
        : owned.has(k) || !(k in gatewayDefaults && String(gatewayDefaults[k]) === String(v)))));
      if (Object.keys(env).length > 0 || had.has(key)) left.env = env;
    } else if (key === 'permissions' && isPlainObject(value)) {
      const permissions = {};
      const owned = hadIn(key);
      for (const [pKey, pValue] of Object.entries(value)) {
        const shipped = template.permissions?.[pKey];
        if (PERMISSION_LIST_KEYS.has(pKey) && Array.isArray(pValue)) {
          const own = pValue.filter((item) => !(Array.isArray(shipped) ? shipped : []).some((t) => same(t, item)));
          for (const [at, item] of format?.shared?.[pKey] ?? []) {
            if (pValue.includes(item)) own.splice(at, 0, item);
          }
          if (own.length > 0 || owned.has(pKey)) permissions[pKey] = own;
        } else if (owned.has(pKey) || !same(pValue, shipped ?? null)) permissions[pKey] = pValue;
      }
      if (Object.keys(permissions).length > 0 || had.has(key)) left.permissions = permissions;
    } else if (had.has(key) || !(key in template) || !(same(value, template[key]) || same(value, shippedDefaults?.[key] ?? null))) {
      left[key] = value;
    }
  }
  // The owner's recorded layout; an owner file that was `{}` to begin with stays.
  if (format && (Object.keys(left).length > 0 || format.keyOrder?.length === 0)) return writeInFormat(left, format);
  const text = remainderText(left);
  return text === null ? null : keepNewlines(currentContent, text);
}

function remainderText(left) {
  return Object.keys(left).length > 0 ? `${JSON.stringify(left, null, 2)}\n` : null;
}

function withoutGatewayEnv(settings) {
  if (!isPlainObject(settings.env)) return settings;
  const env = { ...settings.env };
  for (const key of GATEWAY_RESILIENCE_KEYS) delete env[key];
  return { ...settings, env };
}

function settingsJsonIgnoresGatewayEnvDiff(existingContent, renderedContent, options = {}) {
  const existing = parseSettingsJson(existingContent);
  const rendered = parseSettingsJson(renderedContent);
  if (!existing || !rendered) return false;
  const merged = mergeSettingsObjects(existing, rendered, options);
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

// The text UKit's last run left behind. A proof synthesized for an old ledger (`legacyStub`) is not that text: such an
// install created the file from the template. Without any record the file on disk is the starting point.
/**
 * Whether the run that journaled `record` for an owner's .omp/config.yml got as far as writing it. An owner edit made
 * after a run that wrote nothing also differs from the original, so look for a key only UKit would have brought.
 */
export function ompRecordWasWritten(record, currentText) {
  if (currentText === record.originalText) return false;
  try {
    const keys = (text) => Object.keys(YAML.parse(text) ?? {});
    const before = keys(record.originalText);
    const added = keys(record.installedText).filter((key) => !before.includes(key));
    const current = keys(currentText);
    return added.length === 0 || added.some((key) => current.includes(key));
  } catch {
    return false;
  }
}

function ompInstalledBase(ownership, existingText, renderedText) {
  if (ownership?.legacyStub) return renderedText;
  return typeof ownership?.installedText === 'string' ? ownership.installedText : existingText;
}

function ompMergedText(baseText, renderedText, ownership) {
  try {
    const projected = mergeOmpProjectConfig(baseText, renderedText, ownership).text;
    const merged = mergeOmpConfig(projected, renderedText);
    if (merged.report.parseError) return baseText;
    const text = keepNewlines(baseText, keepOwnerComments(baseText, merged.text, ownership, renderedText));
    return text.startsWith('\uFEFF') ? text : keepBom(baseText, text);
  } catch {
    return baseText;
  }
}

// What UKit itself ensured in the file: the merged text, but with compaction values
// the user overrode shown as UKit's rendered defaults — so uninstall can tell a
// user-owned override (differs → kept) from a UKit-installed value (same → removed).
function ukitInstalledText(mergedText, renderedText) {
  try {
    const merged = YAML.parseDocument(mergedText);
    const defaults = YAML.parse(renderedText)?.compaction;
    const current = merged.get('compaction');
    if (!isPlainObject(defaults) || !current || typeof current.get !== 'function') return mergedText;
    let differs = false;
    for (const [key, value] of Object.entries(defaults)) {
      if (current.get(key) !== value) {
        differs = true;
        current.set(key, value);
      }
    }
    // Same rule for UKit's per-agent task compaction overrides: a user-set value is
    // shown as the shipped default so uninstall treats it as user-owned.
    const defaultOverrides = YAML.parse(renderedText)?.task?.agentCompactionThresholdOverrides;
    if (isPlainObject(defaultOverrides)) {
      for (const [agent, value] of Object.entries(defaultOverrides)) {
        const currentValue = merged.getIn(['task', 'agentCompactionThresholdOverrides', agent]);
        if (currentValue !== undefined && currentValue !== value) {
          differs = true;
          merged.setIn(['task', 'agentCompactionThresholdOverrides', agent], value);
        }
      }
    }
    // Agents the user added are not UKit's: drop them from the installed view.
    const userMap = merged.getIn(['task', 'agentCompactionThresholdOverrides']);
    if (isPlainObject(defaultOverrides) && userMap && typeof userMap.items !== 'undefined') {
      const extra = userMap.items.filter((p) => !(String(p.key?.value ?? p.key) in defaultOverrides));
      for (const p of extra) {
        differs = true;
        merged.deleteIn(['task', 'agentCompactionThresholdOverrides', String(p.key?.value ?? p.key)]);
      }
    }
    return differs ? String(merged) : mergedText;
  } catch {
    return mergedText;
  }
}

function resolveFileAction(entry, existingContent, ompOwnership = null, settingsMigration = null) {
  const exists = existingContent !== null;
  const binaryEntry = Buffer.isBuffer(entry.renderedContent);

  let action;
  if (!exists) {
    action = 'create';
    if (isOmpConfigTarget(entry.targetPath) && typeof entry.renderedContent === 'string') {
      return {
        ...entry,
        exists,
        action,
        existingContent,
        ompOwnership: { originalText: null, installedText: entry.renderedContent },
      };
    }
  } else if (entry.mergeStrategy === 'overwrite_with_backup' && entry.id !== 'runtime-config' && !isOmpConfigTarget(entry.targetPath)
    && differsOnlyByCrlf(entry.targetPath, existingContent, entry.renderedContent)) {
    action = 'unchanged';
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
    // Compaction first (ownership-aware, surgical, comment-preserving); the approval
    // merge then runs over that text, so user compaction values survive verbatim.
    let projectMerge = null;
    try {
      projectMerge = mergeOmpProjectConfig(existingContent, entry.renderedContent, ompOwnership);
    } catch {
      projectMerge = null; // unparsable → mergeOmpConfig reports parseError below
    }
    const merged = mergeOmpConfig(projectMerge ? projectMerge.text : existingContent, entry.renderedContent);
    if (merged.report.parseError) {
      // Unparseable existing file (or broken template): never replace the user's file
      // with the template — leave it untouched and let install report it.
      return { ...entry, renderedContent: existingContent, migrationReport: merged.report, exists, action: 'unchanged', existingContent };
    }
    merged.text = keepOwnerComments(existingContent, merged.text, ompOwnership, entry.renderedContent);
    // The merge writes LF: give an existing file back its own BOM and newline style.
    merged.text = keepNewlines(existingContent, merged.text);
    if (!merged.text.startsWith('\uFEFF')) merged.text = keepBom(existingContent, merged.text);
    // An EOL-only difference keeps the file as it is on disk.
    if (differsOnlyByCrlf(entry.targetPath, existingContent, merged.text)) merged.text = existingContent;
    action = merged.text === existingContent ? 'unchanged' : 'update';
    // installedText is what UKit alone would have produced: carried forward from the record, never read back from a
    // file the owner may have edited since, or uninstall would take those edits for UKit's and undo them.
    const installed = ompInstalledBase(ompOwnership, existingContent, entry.renderedContent) === existingContent
      ? merged.text
      : ompMergedText(ompInstalledBase(ompOwnership, existingContent, entry.renderedContent), entry.renderedContent, ompOwnership);
    const ownership = projectMerge?.ownership
      ? { originalText: projectMerge.ownership.originalText, installedText: ukitInstalledText(installed, entry.renderedContent) }
      : null;
    return {
      ...entry,
      renderedContent: merged.text,
      migrationReport: merged.report,
      ompOwnership: ownership,
      ompOwnershipWarning: projectMerge?.warning ?? null,
      exists,
      action,
      existingContent,
    };
  } else if (entry.mergeStrategy === 'merge_env_overwrite_with_backup' && typeof existingContent === 'string') {
    // Settings.json: ignore UKit-managed gateway resilience env keys (post-apply written
    // and may carry user overrides). All other top-level keys — and the rest of the env
    // block — must still match the template, so genuine template updates still reinstall.
    // User-owned permission keys (permissions.defaultMode) are excluded from the drift
    // check AND merged back into the content that gets written, so install/update can
    // never flip the user's chosen permission mode.
    const mergeOptions = {
      migrateDefaults: settingsMigration?.pending === true,
      migrationMarker: settingsMigration?.marker ?? null,
      shippedDefaults: settingsMigration?.shippedDefaults ?? null,
    };
    const merged = mergeSettingsJson(existingContent, entry.renderedContent, mergeOptions);
    action = settingsJsonIgnoresGatewayEnvDiff(existingContent, entry.renderedContent, mergeOptions) ? 'unchanged' : 'update';
    const migratedKeys = mergeOptions.migrateDefaults ? settingsDefaultsMigrationKeys(existingContent, entry.renderedContent, mergeOptions) : [];
    return { ...entry, renderedContent: merged, templateRender: entry.renderedContent, exists, action, existingContent, ...(migratedKeys.length ? { settingsDefaultsMigrated: migratedKeys } : {}) };
  } else if (entry.id === 'runtime-config' && typeof existingContent === 'string' && typeof entry.renderedContent === 'string') {
    // U2: .ukit/storage/config.json is user-owned state seeded from the template — merge
    // by ownership instead of overwriting (see runtimeConfigMerge.js).
    const merged = mergeRuntimeConfigText(existingContent, entry.renderedContent);
    merged.text = keepNewlines(existingContent, merged.text);
    if (!merged.text.startsWith('\uFEFF')) merged.text = keepBom(existingContent, merged.text);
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
async function resolveSkipEntryAction(entry, ompOwnership = null) {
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
  return resolveFileAction(entry, read.content, ompOwnership);
}

export async function diffInstallPlan(plan, { ompOwnership = null, settingsMigration = null, recordedManagedHashes = null, recordedManagedSections = null, trackedPaths = null } = {}) {
  // Check all entries in parallel
  const results = await Promise.all(
    plan.entries.map(async (entry) => {
      if (entry.type === 'link') {
        const action = await checkLinkStatus(entry.targetPath, entry.linkTarget);
        return { ...entry, exists: action !== 'create', action, existingContent: null };
      }

      if (entry.mergeStrategy === 'skip') {
        return resolveSkipEntryAction(entry, ompOwnership);
      }

      if (entry.mergeStrategy === 'managed_template') {
        // templateRender keeps the pristine template bytes (renderedContent may become the merge result).
        return {
          ...(await resolveManagedTemplateAction(entry, recordedManagedHashes, recordedManagedSections, trackedPaths)),
          templateRender: entry.renderedContent,
        };
      }

      const read = await readFileOrStatus(
        entry.targetPath,
        Buffer.isBuffer(entry.renderedContent) ? null : 'utf8',
      );
      if (read.status === 'unreadable') {
        return conflictResult(entry, read.error);
      }
      return resolveFileAction(entry, read.status === 'ok' ? read.content : null, ompOwnership, settingsMigration);
    }),
  );

  return results;
}

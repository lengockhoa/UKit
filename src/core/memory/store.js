import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readJsonIfExists, writeJson, withFileLock } from '../fileOps.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { runHygiene } from './hygiene.js';
import { redactWritePayload } from './writeGuard.js';
import { isSensitiveDataGateEnabled } from '../sensitiveValueScanner.js';
import { readRecordStore } from './recordStore.js';

// ---- Memory v2 facade (SPEC §3/§11) ----
// Every exported signature and CLI output shape is preserved. When the v2
// store is active — `v2/records.json` exists, or lazy `ensureMigrated` inside
// storeV2's read path just ran the v1→v2 migration — reads/writes delegate to
// storeV2 records. Otherwise the legacy file-based path below runs unchanged.
// storeV2/migrate are lazy-imported to keep this module decoupled and to match
// the storeV2↔migrate cycle-avoidance pattern.

async function storeV2() {
  return import('./storeV2.js');
}

async function v2Active(projectRoot, { homeDir } = {}) {
  try {
    const config = await loadRuntimeConfig(projectRoot, { homeDir });
    if (config?.memoryV2?.enabled === false) return false;
  } catch {
    // unreadable config → default enabled, keep going
  }

  const v2 = await storeV2();
  // loadRecords triggers ensureMigrated (lazy migration) when autoMigrate is
  // on; records.json existing afterwards — or already — means v2 mode.
  await v2.loadRecords(projectRoot, { homeDir });
  try {
    await fs.access(buildRuntimePaths(projectRoot).memoryV2RecordsPath);
    return true;
  } catch {
    return false;
  }
}

const LEGACY_CONVENTION_PROVENANCE = new Set([
  'legacy:conventions',
  'propose-approved',
]);

function parsePreferenceText(text) {
  const raw = String(text ?? '');
  const idx = raw.indexOf(' = ');
  if (idx <= 0) return null;
  const key = raw.slice(0, idx).trim();
  const valueRaw = raw.slice(idx + 3);
  let value = valueRaw;
  try {
    value = JSON.parse(valueRaw);
  } catch {
    // keep string form
  }
  return [key, value];
}

function recordDecisionParts(text, whatLength) {
  const raw = String(text ?? '');
  if (whatLength === raw.length) return { what: raw };
  const idx = Number.isInteger(whatLength) && raw.startsWith(' — ', whatLength) ? whatLength : raw.indexOf(' — ');
  if (idx <= 0) return { what: raw };
  return { what: raw.slice(0, idx), why: raw.slice(idx + 3) };
}

function summarizeSessionText(text) {
  const raw = String(text ?? '');
  const idx = raw.indexOf(' — ');
  const task = idx > 0 ? raw.slice(0, idx) : raw;
  const outcomeMatch = /outcome: ([^—]+)/.exec(raw);
  const outcome = outcomeMatch ? outcomeMatch[1].trim() : 'unknown';
  return `${task} — ${outcome}`;
}

function recordsToMemoryItems(records, runtimePaths) {
  // list/export keep legacy semantics — all non-archived records stay visible
  // (TTL-expired episodes included; recall applies isRecordUsable on top).
  const usable = records.filter((record) => record.status !== 'archived');

  // ---- user item (always emitted, like the legacy path) ----
  const preferences = {};
  const rules = [];
  for (const record of usable.filter((r) => r.scope === 'user')) {
    if (record.type === 'project_rule') {
      rules.push(record.text);
    } else {
      const parsed = parsePreferenceText(record.text);
      if (parsed) preferences[parsed[0]] = parsed[1];
    }
  }
  const userMemory = { preferences, rules, updatedAt: Date.now() };

  // ---- project items grouped by project_id ----
  const projectIds = [...new Set(
    usable
      .filter((r) => typeof r.project_id === 'string' && r.project_id)
      .map((r) => r.project_id),
  )];
  const projectItems = projectIds.map((projectId) => {
    const scoped = usable.filter((r) => r.project_id === projectId && r.type !== 'episode');
    const conventions = scoped
      .filter((r) => r.type === 'project_rule'
        && (LEGACY_CONVENTION_PROVENANCE.has(r.provenance)
          || r.meta?.legacyStatus === 'approved'))
      .map((r) => r.text);
    const activeRules = scoped
      .filter((r) => r.type === 'project_rule' && !conventions.includes(r.text))
      .map((r) => r.text);
    const decisions = scoped
      .filter((r) => r.type === 'derived_fact' && r.provenance === 'legacy:decisions')
      .map((r) => ({ id: r.meta?.id ?? r.id, ...recordDecisionParts(r.text, r.meta?.whatLength), when: r.created_at }));
    const profileFacts = scoped
      .filter((r) => r.type === 'derived_fact' && r.provenance === 'legacy:project-profile')
      .map((r) => r.text);
    const content = {
      id: projectId,
      name: projectId,
      architecture: profileFacts[0] ?? null,
      techStack: profileFacts.slice(1),
      conventions,
      activeRules,
      decisions,
      patternCandidates: [],
      sessions: [],
      updatedAt: usable
        .filter((r) => r.project_id === projectId)
        .reduce((max, r) => Math.max(max, r.created_at ?? 0), 0),
    };
    return {
      id: `project:${projectId}`,
      type: 'project',
      summary: summarizeProjectMemory(content),
      searchableText: createSearchableText('project', content),
      sourcePath: path.join(runtimePaths.projectsDir, `${sanitizeProjectId(projectId)}.json`),
      content,
    };
  });

  // ---- session items from episode records ----
  const sessionItems = usable
    .filter((r) => r.type === 'episode')
    .map((record) => {
      const legacyId = record.meta?.legacyId ?? record.id;
      const content = {
        id: legacyId,
        projectId: record.project_id ?? null,
        taskDescription: String(record.text ?? '').split(' — ')[0],
        outcome: summarizeSessionText(record.text).split(' — ').pop(),
        keyActions: [],
        nextSteps: [],
        filesChanged: [],
        startedAt: record.created_at ?? null,
        endedAt: record.created_at ?? null,
      };
      return {
        id: `session:${legacyId}`,
        type: 'session',
        summary: summarizeSessionMemory(content),
        searchableText: createSearchableText('session', content),
        sourcePath: path.join(runtimePaths.sessionsDir, `${legacyId}.json`),
        content,
      };
    });

  return [
    {
      id: 'user:user',
      type: 'user',
      summary: summarizeUserMemory(userMemory),
      searchableText: createSearchableText('user', userMemory),
      sourcePath: runtimePaths.userMemoryPath,
      content: userMemory,
    },
    ...projectItems,
    ...sessionItems,
  ];
}

// The user/project/session shape has no place for a pending pattern candidate, a
// procedure, an observation or a fact from any other source, so the export lists
// those records as they are.
function recordsOutsideItems(records) {
  const listed = (record) => record.type === 'episode'
    || (record.scope === 'user' && (record.type === 'project_rule' || Boolean(parsePreferenceText(record.text))))
    || (Boolean(typeof record.project_id === 'string' && record.project_id)
      && (record.type === 'project_rule'
        || (record.type === 'derived_fact'
          && ['legacy:decisions', 'legacy:project-profile'].includes(record.provenance))));
  return records
    // A record held for review is stored as archived; `memory list --pending` shows it, so the export does too.
    .filter((record) => awaitsReview(record) || (record.status !== 'archived' && !listed(record)))
    .map((record) => ({
      id: record.id,
      type: record.type,
      scope: record.scope,
      projectId: record.project_id ?? null,
      status: record.status,
      trustTier: record.trust_tier ?? null,
      provenance: record.provenance ?? null,
      text: record.text,
      createdAt: record.created_at ?? null,
    }));
}

function defaultUserMemory() {
  return {
    preferences: {},
    rules: [],
    updatedAt: Date.now(),
  };
}

async function readMemoryJson(filePath) {
  try {
    return await readJsonIfExists(filePath);
  } catch (error) {
    console.warn(`[UKit] Ignoring corrupt memory JSON file ${filePath}: ${error?.message ?? String(error)}`);
    return null;
  }
}

// Copies of a damaged file kept next to it: the first one ever and the newest of the rest.
const KEPT_DAMAGED_COPIES = 5;

// False when this damage is already kept. The copy gets its name only once it is complete.
async function keepDamagedCopy(filePath, aside) {
  const digest = crypto.createHash('sha1').update(await fs.readFile(filePath)).digest('hex').slice(0, 12);
  const dir = path.dirname(filePath);
  const prefix = `${path.basename(filePath)}.corrupt-`;
  const kept = (await fs.readdir(dir)).filter((name) => name.startsWith(prefix) && !name.endsWith('.tmp')).sort();
  if (kept.some((name) => name.endsWith(`-${digest}`))) return null;
  const name = `${prefix}${aside}-${digest}`;
  const temp = path.join(dir, `${name}.${process.pid}.tmp`);
  try {
    await fs.copyFile(filePath, temp);
    await fs.rename(temp, path.join(dir, name));
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => {}); // a half-written copy (full disk) must not pile up
    throw error;
  }
  for (const old of kept.slice(1, Math.max(1, kept.length + 2 - KEPT_DAMAGED_COPIES))) {
    await fs.rm(path.join(dir, old), { force: true }).catch(() => {});
  }
  return path.join(dir, name);
}

// For a file about to be rewritten: what cannot be read must not be replaced by an empty document.
// Damaged JSON is first copied next to the file (one copy and one message per damage); any other
// read failure, or a copy that fails, refuses the write by throwing.
async function readForRewrite(filePath) {
  let damage;
  try {
    const doc = await readJsonIfExists(filePath);
    if (doc === null || (typeof doc === 'object' && !Array.isArray(doc))) return doc;
    damage = 'not a JSON object';
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    damage = error.message;
  }
  const aside = await keepDamagedCopy(filePath, Date.now());
  if (aside) console.warn(`[UKit] Memory file ${filePath} could not be read (${damage}). Its content is kept in ${aside}; a new file is written in its place.`);
  return null;
}

async function readDirectoryJsonItems(dirPath) {
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) {
      continue;
    }

    const fullPath = path.join(dirPath, entry.name);
    const content = await readMemoryJson(fullPath);
    if (content) {
      items.push({
        fileName: entry.name,
        filePath: fullPath,
        content,
      });
    }
  }

  return items.sort((left, right) => left.fileName.localeCompare(right.fileName));
}

function summarizeUserMemory(userMemory) {
  const preferenceCount = Object.keys(userMemory.preferences ?? {}).length;
  const ruleCount = Array.isArray(userMemory.rules) ? userMemory.rules.length : 0;
  return `${preferenceCount} preferences, ${ruleCount} rules`;
}

function summarizeProjectMemory(projectMemory) {
  const decisionCount = Array.isArray(projectMemory.decisions) ? projectMemory.decisions.length : 0;
  const conventionCount = Array.isArray(projectMemory.conventions) ? projectMemory.conventions.length : 0;
  const techStack = Array.isArray(projectMemory.techStack) ? projectMemory.techStack.join(', ') : '';
  return `${projectMemory.name ?? projectMemory.id ?? 'project'} — ${decisionCount} decisions, ${conventionCount} conventions${techStack ? ` — ${techStack}` : ''}`;
}

function summarizeSessionMemory(sessionMemory) {
  const task = sessionMemory.taskDescription ?? sessionMemory.id ?? 'session';
  const outcome = sessionMemory.outcome ?? 'unknown';
  return `${task} — ${outcome}`;
}

function createSearchableText(type, content) {
  if (type === 'user') {
    return [
      JSON.stringify(content.preferences ?? {}),
      ...(content.rules ?? []),
    ].join('\n');
  }

  if (type === 'project') {
    return [
      content.name,
      content.architecture,
      ...(content.techStack ?? []),
      ...(content.activeRules ?? []),
      ...(content.conventions ?? []),
      ...((content.decisions ?? []).flatMap((decision) => [decision.what, decision.why])),
    ].filter(Boolean).join('\n');
  }

  return [
    content.taskDescription,
    content.outcome,
    ...(content.keyActions ?? []),
    ...(content.nextSteps ?? []),
    ...(content.filesChanged ?? []),
  ].filter(Boolean).join('\n');
}

// An export gets pasted elsewhere. The write gate only flags long credential values, so `password` values of any
// length are masked here, and the home folder (which carries the account name) is written as `~`.
// Quoted values, closed or not, and `=` values are masked; a bare `password: word` only when it has a digit or
// a symbol, so prose such as `password: required` stays. A call such as `password = getPassword()` is code.
const EXPORT_PASSWORD_RE = /(?<![A-Za-z0-9])((?:password|passwd|pwd)(?:["']?\s*:\s*|\s*=(?!=)\s*))(?!\[REDACTED|[$<{%]|(?:process\.env|os\.environ|env|config|options|this|self)\.|[A-Za-z_$][\w$.]*\([\w$., ]*\))(?:"(?=[^"\\\n]|\\[\s\S])[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*(?:"|\\?$)|'(?=[^'\\\n]|\\[\s\S])[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*(?:'|\\?$)|([^\s"'&;,)\]}]{4}[^\s"'&;,)\]}]*))/gim;

// The whole bare token is taken before it is judged, so a long run of `password:` is read once.
function maskPassword(hit, prefix, bare) {
  const plainWord = bare !== undefined && !prefix.trimEnd().endsWith('=') && !/[0-9!@#^*]/.test(bare);
  return plainWord ? hit : `${prefix}[REDACTED:password]`;
}

// The regex engine can run out of stack on a value of many megabytes; such a value is masked whole.
function maskPasswords(value) {
  try {
    return value.replace(EXPORT_PASSWORD_RE, maskPassword);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return '[REDACTED:password]';
  }
}

function scrubExport(data, { config, homeDir = os.homedir() }) {
  const home = String(homeDir).replace(/[\\/]+$/, '');
  const homeRe = home.length > 1
    ? new RegExp(`(?<=^|[^\\p{L}\\p{N}_.~-]|(?:^|\\s)-[A-Za-z])(?<!\\/[^\\s\\/"'=:,;()\\[\\]{}<>|]{1,255})${home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_.-])`, 'gmu')
    : null;
  const secrets = isSensitiveDataGateEnabled(config);
  const walk = (value) => {
    if (typeof value === 'string') {
      const masked = secrets ? maskPasswords(value) : value;
      return homeRe ? masked.replace(homeRe, '~') : masked;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)]));
    }
    return value;
  };
  return walk(data);
}

// `requireReadable` is for the backup lane (`ukit memory export`): an unreadable
// store loads as no records, and an export of that looks like an empty memory.
// `scrub: false` is for comparing a new note with stored ones: like with like, and nothing is printed.
export async function exportMemory(projectRoot, { homeDir, requireReadable = false, scrub = true } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  // FR-023/025: export is a bulk read lane — redact at the store boundary so
  // every caller (CLI, future lanes) gets defense-in-depth, not just the CLI.
  const config = await loadRuntimeConfig(projectRoot, { homeDir });
  const redact = (data) => {
    const gated = redactWritePayload({ meta: data }, { config }).payload.meta;
    return scrub ? scrubExport(gated, { config, homeDir }) : gated;
  };
  const active = await v2Active(projectRoot, { homeDir });
  if (requireReadable) {
    const { unreadLegacyFiles } = await import('./migrate.js');
    const damaged = await unreadLegacyFiles(projectRoot, { legacyInUse: !active });
    if (damaged.length > 0) {
      throw new Error(`cannot read ${damaged.join(', ')} - damaged, so the export would leave that memory out. Nothing was exported; repair or move the file, then run it again.`);
    }
  }
  if (active) {
    const v2 = await storeV2();
    const { state, records } = await v2.loadRecordsDetailed(projectRoot, { homeDir });
    if (requireReadable && ['corrupt', 'unsupported-schema', 'migrating'].includes(state)) {
      // A migration also fails on a store it cannot read, which is then the thing to report.
      const unreadable = state !== 'migrating' || ['corrupt', 'unsupported-schema']
        .includes((await readRecordStore(runtimePaths.memoryV2RecordsPath)).state);
      const why = unreadable ? 'damaged or from a newer UKit' : 'its migration has not finished';
      throw new Error(`cannot read ${runtimePaths.memoryV2RecordsPath} - ${why}. Nothing was exported; run \`ukit memory doctor\`.`);
    }
    const items = recordsToMemoryItems(records, runtimePaths);
    const user = items.find((item) => item.type === 'user')?.content ?? defaultUserMemory();
    const otherRecords = recordsOutsideItems(records);
    return redact({
      user,
      projects: items.filter((item) => item.type === 'project').map((item) => item.content),
      sessions: items.filter((item) => item.type === 'session').map((item) => item.content),
      ...(otherRecords.length > 0 ? { otherRecords } : {}),
    });
  }

  const user = (await readMemoryJson(runtimePaths.userMemoryPath)) ?? defaultUserMemory();
  const projects = (await readDirectoryJsonItems(runtimePaths.projectsDir)).map((item) => item.content);
  const sessions = (await readDirectoryJsonItems(runtimePaths.sessionsDir)).map((item) => item.content);

  return redact({ user, projects, sessions });
}

// Read-compat: corrupt legacy files still surface the same warning the legacy
// read path emits, so `ukit memory list` output stays identical post-migration.
async function warnOnCorruptLegacyFiles(runtimePaths) {
  await readMemoryJson(runtimePaths.userMemoryPath);
  for (const dirPath of [runtimePaths.projectsDir, runtimePaths.sessionsDir]) {
    let entries = [];
    try {
      entries = await fs.readdir(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        await readMemoryJson(path.join(dirPath, entry.name));
      }
    }
  }
}

export async function listMemoryItems(projectRoot, { homeDir } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  if (await v2Active(projectRoot, { homeDir })) {
    const v2 = await storeV2();
    const records = await v2.loadRecords(projectRoot, { homeDir });
    await warnOnCorruptLegacyFiles(runtimePaths);
    return recordsToMemoryItems(records, runtimePaths);
  }

  const userMemory = (await readMemoryJson(runtimePaths.userMemoryPath)) ?? defaultUserMemory();
  const projectMemories = await readDirectoryJsonItems(runtimePaths.projectsDir);
  const sessionMemories = await readDirectoryJsonItems(runtimePaths.sessionsDir);

  return [
    {
      id: 'user:user',
      type: 'user',
      summary: summarizeUserMemory(userMemory),
      searchableText: createSearchableText('user', userMemory),
      sourcePath: runtimePaths.userMemoryPath,
      content: userMemory,
    },
    ...projectMemories.map((item) => ({
      id: `project:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'project',
      summary: summarizeProjectMemory(item.content),
      searchableText: createSearchableText('project', item.content),
      sourcePath: item.filePath,
      content: item.content,
    })),
    ...sessionMemories.map((item) => ({
      id: `session:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'session',
      summary: summarizeSessionMemory(item.content),
      searchableText: createSearchableText('session', item.content),
      sourcePath: item.filePath,
      content: item.content,
    })),
  ];
}

async function forgetMemoryItemV2(projectRoot, memoryId, runtimePaths, { homeDir } = {}) {
  const v2 = await storeV2();
  const { mutateMemory } = await import('./mutateMemory.js');
  // The first refusal of a record that a `type:id` spelling names: it must be reported, not read as
  // "nothing matched".
  let rejected;
  const refused = new Set();
  const archiveAll = async (records) => {
    let archived = 0;
    for (const record of records) {
      // A superseded (already archived) record is still marked forgotten so expand stops serving it.
      if (record.status !== 'archived' || record.reason !== 'forgotten') {
        const res = await mutateMemory(
          { kind: 'project', projectRoot, homeDir },
          { op: 'forget', payload: { id: record.id } },
        );
        if (res.status === 'ok') archived += 1;
        else if (res.reason === 'ambiguous-id') {
          rejected ??= res;
          refused.add(record.id);
        }
      }
    }
    return archived;
  };
  // Record ids the forget covered (already-archived included), so callers can scrub their cited notes.
  const idsOf = (records) => records.map((r) => r.id).filter((id) => id && !refused.has(id));

  if (memoryId === 'user:user' || memoryId === 'user') {
    const userRecords = await v2.queryRecords(projectRoot, { scope: 'user', homeDir });
    const archived = await archiveAll(userRecords);
    if (rejected) return { removed: archived > 0, type: 'user', path: null, ids: idsOf(userRecords), rejected };
    await writeJson(runtimePaths.userMemoryPath, defaultUserMemory());
    // The reset above always removes user memory — `removed` reports that the
    // forget happened, not how many v2 records were archived.
    return { removed: true, type: 'user', path: runtimePaths.userMemoryPath, ids: idsOf(userRecords) };
  }

  const id = String(memoryId);
  const records = await v2.loadRecords(projectRoot, { homeDir });
  // V5-17: a plain v2 record id (`mem_...`, what `memory list/recall` print) or a stored id is
  // forgotten directly; the `type:id` forms below are the legacy spellings.
  // `note:9` is a stored id, not one of those spellings.
  const separatorIndex = id.indexOf(':');
  const spelled = separatorIndex > 0 && separatorIndex < id.length - 1
    && ['session', 'project', 'user'].includes(id.slice(0, separatorIndex));
  // A record stored under the typed text is that record, whatever the text looks like.
  const res = await mutateMemory({ kind: 'project', projectRoot, homeDir }, { op: 'forget', payload: { id } });
  if (!spelled || res.status === 'ok' || res.reason === 'ambiguous-id') {
    if (res.status !== 'ok') {
      return { removed: false, type: null, path: null, rejected: res.reason === 'ambiguous-id' ? res : undefined };
    }
    // The legacy project/user files hold the same text without the record id.
    for (const record of res.matches) {
      if (typeof record.text === 'string' && record.text) await purgeLegacyMirror(projectRoot, record);
    }
    return { removed: true, type: 'record', path: null, ids: res.matches.map((r) => r.id), matches: res.matches };
  }
  const type = id.slice(0, separatorIndex);
  const rawId = id.slice(separatorIndex + 1);
  if (rawId.includes('/') || rawId.includes('\\') || rawId === '..') {
    return { removed: false, type, path: null };
  }

  const matched = type === 'session'
    ? records.filter((r) => r.type === 'episode' && (r.meta?.legacyId === rawId || r.id === rawId))
    : type === 'project'
      ? records.filter((r) => r.project_id === rawId)
      : [];
  const archived = await archiveAll(matched);

  // Keep the legacy mirror in sync so a later read-compat consumer cannot
  // resurrect a forgotten item.
  const baseDir = type === 'project'
    ? runtimePaths.projectsDir
    : type === 'session'
      ? runtimePaths.sessionsDir
      : null;
  // A refused record is still live, so the legacy file beside it stays too.
  let legacyRemoved = false;
  if (baseDir && !rejected) {
    try {
      await fs.unlink(path.join(baseDir, `${rawId}.json`));
      legacyRemoved = true;
    } catch {
      legacyRemoved = false;
    }
  }

  return { removed: archived > 0 || legacyRemoved, type: baseDir ? type : null, path: null, ids: idsOf(matched), rejected };
}

/** A forgotten or purged record's text must also leave the legacy project/user files that mirror it. */
export async function purgeLegacyMirror(projectRoot, record) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const text = String(record?.text ?? '');
  // Compare the joined form: `what` may hold the separator itself.
  const sameDecision = (d) => (d?.why ? `${d.what} — ${d.why}` : d?.what) === text;
  const without = (list, gone) => (Array.isArray(list) ? list.filter((item) => !gone(item)) : list);
  const rewrite = async (filePath, edit) => {
    await withFileLock(filePath, async () => {
      const data = await readMemoryJson(filePath);
      if (!data) return true;
      const before = JSON.stringify(data);
      edit(data);
      if (JSON.stringify(data) !== before) await writeJson(filePath, data);
      return true;
    });
  };

  if (record?.project_id) {
    await rewrite(projectMemoryPath(runtimePaths, record.project_id), (memory) => {
      memory.conventions = without(memory.conventions, (c) => c === text);
      memory.patternCandidates = without(memory.patternCandidates, (c) => c?.text === text);
      memory.decisions = without(memory.decisions, sameDecision);
    });
  }
  // user.json mirrors user rules only: the owner's identical rule there outlives a project record.
  if (record?.scope === 'user') {
    await rewrite(runtimePaths.userMemoryPath, (memory) => {
      memory.rules = without(memory.rules, (r) => r === text);
    });
  }
}

export async function forgetMemoryItem(projectRoot, memoryId, { homeDir } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  if (await v2Active(projectRoot, { homeDir })) {
    return forgetMemoryItemV2(projectRoot, memoryId, runtimePaths, { homeDir });
  }
  if (memoryId === 'user:user' || memoryId === 'user') {
    await writeJson(runtimePaths.userMemoryPath, defaultUserMemory());
    return { removed: true, type: 'user', path: runtimePaths.userMemoryPath };
  }

  const id = String(memoryId);
  const separatorIndex = id.indexOf(':');
  if (separatorIndex <= 0 || separatorIndex === id.length - 1) {
    return { removed: false, type: null, path: null };
  }

  const type = id.slice(0, separatorIndex);
  const rawId = id.slice(separatorIndex + 1);
  if (rawId.includes('/') || rawId.includes('\\') || rawId === '..') {
    return { removed: false, type, path: null };
  }

  const baseDir = type === 'project'
    ? runtimePaths.projectsDir
    : type === 'session'
      ? runtimePaths.sessionsDir
      : null;
  if (!baseDir) {
    return { removed: false, type: null, path: null };
  }

  const targetPath = path.join(baseDir, `${rawId}.json`);
  const relativeTarget = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  if (!relativeTarget || /^\.\.(?=$|[\\/])/.test(relativeTarget) || path.isAbsolute(relativeTarget)) {
    return { removed: false, type, path: null };
  }

  try {
    await fs.unlink(targetPath);
    return { removed: true, type, path: targetPath };
  } catch {
    return { removed: false, type, path: targetPath };
  }
}

function normalizePatternText(text) {
  return String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function sanitizeProjectId(projectId) {
  return String(projectId).replace(/[\\/]/g, '-');
}

function projectMemoryPath(runtimePaths, projectId) {
  return path.join(runtimePaths.projectsDir, `${sanitizeProjectId(projectId)}.json`);
}

async function readProjectMemoryForId(runtimePaths, projectId) {
  const filePath = projectMemoryPath(runtimePaths, projectId);
  const existing = await readMemoryJson(filePath);
  const memory = {
    id: projectId,
    conventions: [],
    patternCandidates: [],
    ...existing,
  };
  return { filePath, memory };
}

const DEFAULT_MAX_ARCHIVED_SESSIONS = 50;

// Same end-time key `archiveSessions` uses to decide whether a session is expired, so
// "oldest" means the same thing on both sides of the archive boundary.
function archivedSessionEndTime(session) {
  const endedAt = Number(session?.endedAt ?? session?.startedAt ?? 0);
  return Number.isFinite(endedAt) ? endedAt : 0;
}

async function appendSessionArchive(runtimePaths, projectId, archivedSessions, maxArchivedSessions) {
  if (!archivedSessions || archivedSessions.length === 0) {
    return;
  }

  // Math.max(1, …): a fractional cap in (0,1) would floor to 0 and `slice(-0)`
  // silently disables the bound — exactly the unbounded-growth class this caps.
  const cap = Number.isFinite(maxArchivedSessions) && maxArchivedSessions > 0
    ? Math.max(1, Math.floor(maxArchivedSessions))
    : DEFAULT_MAX_ARCHIVED_SESSIONS;
  const archivePath = path.join(runtimePaths.projectsDir, `${sanitizeProjectId(projectId)}.archive.json`);
  const existing = (await readForRewrite(archivePath)) ?? { sessions: [] };
  const sessions = Array.isArray(existing.sessions) ? existing.sessions : [];

  // The cap must drop the OLDEST sessions, not simply the earliest-written ones: appending
  // and slicing capped the count but evicted by insertion position, so a session archived
  // late carrying an older end time survived while a newer one written earlier was
  // dropped. Ties keep insertion order, which is what the old equal-timestamp behavior did.
  const kept = [...sessions, ...archivedSessions]
    .map((session, index) => ({ session, index }))
    .sort((left, right) => {
      const delta = archivedSessionEndTime(left.session) - archivedSessionEndTime(right.session);
      return delta !== 0 ? delta : left.index - right.index;
    })
    .slice(-cap)
    .map((entry) => entry.session);

  await writeJson(archivePath, { sessions: kept });
}

async function persistProjectMemoryWithHygiene(projectRoot, runtimePaths, projectId, filePath, memory) {
  const runtimeConfig = await loadRuntimeConfig(projectRoot);
  const memoryConfig = runtimeConfig.memory ?? {};
  const hygieneConfig = {
    archiveAfterDays: memoryConfig.archiveAfterDays,
    maxSessionsKept: memoryConfig.maxSessions,
    maxPatternCandidates: memoryConfig.maxPatternCandidates,
    ...(memoryConfig.redactSecrets === false ? { redactPatterns: [] } : {}),
  };

  const { projectMemory: hygienicMemory, archivedSessions } = runHygiene(memory, hygieneConfig);
  await appendSessionArchive(runtimePaths, projectId, archivedSessions, memoryConfig.maxArchivedSessions);
  await writeJson(filePath, hygienicMemory);
  return hygienicMemory;
}

// W2-B1: the whole read → mutate → persist chain on <id>.json (plus the
// <id>.archive.json append inside persist) runs under withFileLock — the
// same serialization mutateRecordStore gives the v2 doc. Without it two
// writers (learn + approve, parallel hooks) read the same snapshot and the
// last write silently eats the other's mutation.
//
// `mutate(memory)` returns:
//   - { result }             → persist, resolve with result;
//   - { skip: true, result } → skip the write, resolve with result;
//   - falsy / no `result`    → persist, resolve with the persisted (hygienic) memory.
// A lock-wait timeout THROWS (mutateRecordStore convention): returning the
// computed entry as if persisted would tell callers a dropped write landed.
async function mutateProjectMemory(projectRoot, runtimePaths, projectId, mutate) {
  const filePath = projectMemoryPath(runtimePaths, projectId);
  let cause;
  const outcome = await withFileLock(filePath, async () => {
    const existing = await readForRewrite(filePath);
    const memory = { id: projectId, conventions: [], patternCandidates: [], ...existing };
    const mutation = await mutate(memory);
    const skip = mutation?.skip === true;
    const explicitResult = mutation != null && typeof mutation === 'object' && 'result' in mutation;
    const result = explicitResult ? mutation.result : mutation;
    if (skip) return result;
    const persisted = await persistProjectMemoryWithHygiene(projectRoot, runtimePaths, projectId, filePath, memory);
    return explicitResult ? result : persisted;
  }, { onDrop: (dropped) => { cause = dropped?.cause; } });
  if (outcome === undefined) {
    const why = cause ? `could not write the lock (${cause})` : 'lock wait expired';
    throw new Error(`mutateProjectMemory: ${why} for ${filePath} — mutation skipped`);
  }
  return outcome;
}

// The v2 store already holds the change when this runs. A failed old-format copy (full disk,
// busy lock) is a warning: reporting an error would tell the user the change was lost.
async function mirrorToLegacy(projectRoot, runtimePaths, projectId, mutate) {
  try {
    await mutateProjectMemory(projectRoot, runtimePaths, projectId, mutate);
  } catch {
    console.warn(`[UKit] Saved. The compatibility copy ${projectMemoryPath(runtimePaths, projectId)} could not be written (disk full, or the file is busy).`);
  }
}

export async function runProjectHygiene(projectRoot, projectId) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  return mutateProjectMemory(projectRoot, runtimePaths, projectId, () => ({}));
}


/** Quarantined by the write check (same text in another scope, or the opposite of an active rule) and not decided yet. */
const awaitsReview = (record) => record.status === 'archived' && record.reason !== 'forgotten'
  && record.meta?.review_status === 'pending' && record.meta?.legacyStatus === 'pending';

function patternCandidateFromRecord(record) {
  const isLearningCandidate = record.provenance === 'learning-candidate';
  return {
    id: record.meta?.id ?? record.id,
    text: record.text,
    category: record.meta?.category ?? null,
    detectedFrom: record.meta?.detectedFrom ?? null,
    detectedAt: record.meta?.detectedAt ?? record.created_at ?? null,
    // Learning candidates carry C11 status 'proposed'; the pending listing
    // keeps the legacy 'pending' label so consumers see one shape.
    status: record.meta?.legacyStatus
      ?? (isLearningCandidate && record.meta?.status === 'proposed' ? 'pending' : record.meta?.status)
      ?? 'pending',
    ...(isLearningCandidate ? {
      kind: 'learning-candidate',
      candidateStatus: record.meta?.status ?? 'proposed',
      scope: record.meta?.scope ?? null,
      proposalType: record.meta?.proposalType ?? null,
      condition: record.meta?.condition ?? null,
      proposedDelta: record.meta?.proposedDelta ?? null,
      evidenceRefs: record.meta?.evidenceRefs ?? [],
      conflicts: record.meta?.conflicts ?? [],
    } : {}),
    ...(awaitsReview(record) ? { reviewReason: record.meta.review_reason } : {}),
    _recordId: record.id,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

async function proposePatternCandidateV2(projectRoot, projectId, candidate, { homeDir } = {}) {
  const v2 = await storeV2();
  const normalizedText = normalizePatternText(candidate?.text);
  if (!normalizedText) {
    throw new Error('proposePatternCandidate requires candidate.text');
  }

  const existing = (await v2.queryRecords(projectRoot, { projectId, homeDir }))
    .filter((record) => record.provenance === 'pattern-candidate'
      || String(record.provenance ?? '').includes('pattern-candidate'))
    .find((record) => record.meta?.legacyStatus === 'pending'
      && (normalizePatternText(record.text) === normalizedText
        || (candidate?.signature && record.meta?.signature === candidate.signature)));
  if (existing) {
    return patternCandidateFromRecord(existing);
  }

  const entry = {
    id: `pc_${crypto.randomBytes(6).toString('hex')}`,
    text: candidate.text,
    category: candidate?.category ?? null,
    detectedFrom: candidate?.detectedFrom ?? null,
    detectedAt: Date.now(),
    status: 'pending',
  };
  if (candidate?.signature) entry.signature = candidate.signature;

  const stored = await v2.addRecord(projectRoot, {
    type: 'derived_fact',
    scope: 'task',
    text: entry.text,
    provenance: 'pattern-candidate',
    confidence: 0.4,
    createdBy: 'propose',
    projectId,
    // Unreviewed until `memory approve`: candidate tier keeps it out of every
    // recall path; approval flips it to verified and clears the expiry.
    // Only mined lessons ask for an expiry (candidate.ttlDays); a hand-written
    // `memory propose` candidate stays pending until a person decides.
    trustTier: 'candidate',
    validUntil: Number(candidate?.ttlDays) > 0 ? Date.now() + Number(candidate.ttlDays) * DAY_MS : null,
    evidence: (Array.isArray(candidate?.evidence) ? candidate.evidence : []).map((ev) => ({
      kind: ev.kind,
      locator: ev.locator,
      observed_at: Date.now(),
      fingerprint: null,
      trust_tier: 'verified',
    })),
    meta: { ...entry, legacyStatus: 'pending' },
  }, { homeDir });
  return awaitsReview(stored) ? { ...entry, reviewReason: stored.meta.review_reason } : entry;
}

async function listPendingPatternCandidatesV2(projectRoot, projectId, { homeDir } = {}) {
  const v2 = await storeV2();
  return (await v2.queryRecords(projectRoot, { projectId, homeDir }))
    .filter((record) => record.type === 'derived_fact'
      && (record.status !== 'archived' || awaitsReview(record))
      && (record.meta?.legacyStatus === 'pending'
        // Learning candidates (TASK-008) surface through the same pending
        // listing — no second store. C11 'proposed' maps to 'pending'.
        || (record.provenance === 'learning-candidate' && record.meta?.status === 'proposed')))
    .map(patternCandidateFromRecord);
}

async function resolvePatternCandidateV2(projectRoot, projectId, candidateId, decision, { homeDir } = {}) {
  const v2 = await storeV2();
  const records = await v2.queryRecords(projectRoot, { projectId, homeDir });
  // Only candidate records are resolvable — matching every record by meta.id
  // let a delta-overlay (meta.id 'ov_*') be "approved" into a project_rule or
  // archived, corrupting the overlay store.
  const target = records.find((record) => (
    String(record.provenance ?? '').includes('pattern-candidate')
      || record.provenance === 'learning-candidate'
  ) && (record.meta?.id === candidateId || record.id === candidateId));
  if (!target) {
    throw new Error(`Pattern candidate not found: ${candidateId}`);
  }
  // "Approved" on a forgotten record would report a rule that stays archived and is never recalled.
  if (decision === 'approve' && target.status === 'archived' && target.reason === 'forgotten') {
    throw new Error(`Pattern candidate ${candidateId} was forgotten — propose the text again to approve it.`);
  }

  let updated;
  const isLearningCandidate = target.provenance === 'learning-candidate';
  if (decision === 'approve') {
    updated = await v2.updateRecord(projectRoot, target.id, {
      type: 'project_rule',
      scope: 'repo',
      confidence: 0.9,
      provenance: `${target.provenance ?? 'pattern-candidate'};promoted-from:${target.id}`,
      // Approval is a trust transition — the promoted record is authoritative.
      trust_tier: 'verified',
      // A promoted rule must not inherit a mined lesson's expiry.
      valid_until: null,
      // A person decided: a quarantined candidate, or one rejected earlier,
      // takes effect like any other.
      ...(awaitsReview(target) || target.meta?.legacyStatus === 'rejected' ? { status: 'active' } : {}),
      meta: {
        ...target.meta,
        ...(target.meta?.review_status ? { review_status: 'resolved' } : {}),
        legacyStatus: 'approved',
        // Keep the C11 status field in sync for learning candidates.
        ...(isLearningCandidate ? { status: 'approved' } : {}),
      },
    }, { homeDir });
  } else {
    updated = await v2.updateRecord(projectRoot, target.id, {
      status: 'archived',
      meta: {
        ...target.meta,
        ...(target.meta?.review_status ? { review_status: 'resolved' } : {}),
        legacyStatus: 'rejected',
        ...(isLearningCandidate ? { status: 'rejected' } : {}),
      },
    }, { homeDir });
  }
  // updateRecord answers null when nothing was written (writer stage 'off', record gone).
  if (!updated) {
    throw new Error(`Pattern candidate ${candidateId} was not changed: the memory writer is disabled by rollout stage, or the record is gone.`);
  }
  return patternCandidateFromRecord(updated);
}

export async function proposePatternCandidate(projectRoot, projectId, candidate, { homeDir } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  if (await v2Active(projectRoot, { homeDir })) {
    const entry = await proposePatternCandidateV2(projectRoot, projectId, candidate, { homeDir });
    // Mirror into the legacy project file (hygiene + conventions) so the
    // untouched-on-disk legacy format stays read-compatible.
    await mirrorToLegacy(projectRoot, runtimePaths, projectId, (memory) => {
      const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
      if (patternCandidates.some((existing) => existing.id === entry.id)) {
        return { skip: true, result: entry };
      }
      memory.patternCandidates = [...patternCandidates, entry];
      return { result: entry };
    });
    return entry;
  }

  const normalizedText = normalizePatternText(candidate?.text);
  if (!normalizedText) {
    throw new Error('proposePatternCandidate requires candidate.text');
  }

  return mutateProjectMemory(projectRoot, runtimePaths, projectId, (memory) => {
    const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
    const existingPending = patternCandidates.find(
      (entry) => entry.status === 'pending'
        && (normalizePatternText(entry.text) === normalizedText
          || (candidate?.signature && entry.signature === candidate.signature)),
    );
    if (existingPending) {
      return { skip: true, result: existingPending };
    }

    const entry = {
      id: `pc_${crypto.randomBytes(6).toString('hex')}`,
      text: candidate.text,
      category: candidate?.category ?? null,
      detectedFrom: candidate?.detectedFrom ?? null,
      detectedAt: Date.now(),
      status: 'pending',
    };
    if (candidate?.signature) entry.signature = candidate.signature;

    memory.patternCandidates = [...patternCandidates, entry];
    return { result: entry };
  });
}

export async function listPendingPatternCandidates(projectRoot, projectId, { homeDir } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  if (await v2Active(projectRoot, { homeDir })) {
    return listPendingPatternCandidatesV2(projectRoot, projectId, { homeDir });
  }

  const { memory } = await readProjectMemoryForId(runtimePaths, projectId);
  const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
  return patternCandidates.filter((entry) => entry.status === 'pending');
}

export async function resolvePatternCandidate(projectRoot, projectId, candidateId, decision, { homeDir } = {}) {
  if (decision !== 'approve' && decision !== 'reject') {
    throw new Error(`Unknown decision: ${decision}`);
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  if (await v2Active(projectRoot, { homeDir })) {
    const resolved = await resolvePatternCandidateV2(projectRoot, projectId, candidateId, decision, { homeDir });
    // Mirror the resolution into the legacy project file.
    await mirrorToLegacy(projectRoot, runtimePaths, projectId, (memory) => {
      const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
      const target = patternCandidates.find((entry) => entry.id === candidateId);
      if (target) {
        target.status = resolved.status;
        if (decision === 'approve') {
          const conventions = Array.isArray(memory.conventions) ? memory.conventions : [];
          if (!conventions.includes(target.text)) {
            memory.conventions = [...conventions, target.text];
          }
        }
        return {};
      }
      if (decision === 'approve') {
        const conventions = Array.isArray(memory.conventions) ? memory.conventions : [];
        if (!conventions.includes(resolved.text)) {
          memory.conventions = [...conventions, resolved.text];
          return {};
        }
      }
      return { skip: true };
    });
    return resolved;
  }

  return mutateProjectMemory(projectRoot, runtimePaths, projectId, (memory) => {
    const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
    const target = patternCandidates.find((entry) => entry.id === candidateId);
    if (!target) {
      throw new Error(`Pattern candidate not found: ${candidateId}`);
    }

    target.status = decision === 'approve' ? 'approved' : 'rejected';
    if (decision === 'approve') {
      const conventions = Array.isArray(memory.conventions) ? memory.conventions : [];
      if (!conventions.includes(target.text)) {
        memory.conventions = [...conventions, target.text];
      }
    }

    return { result: target };
  });
}

export async function countMemoryItems(projectRoot, { homeDir } = {}) {
  const exported = await exportMemory(projectRoot, { homeDir });
  // Notes added with `ukit memory --user add` live in their own user-level store, not in the legacy user
  // memory, so status showed "0 user" right after the user had added some.
  const { userMemoryStats } = await import('./userMemory.js');
  const userStore = await userMemoryStats({ homeDir }).catch(() => null);
  return {
    projectCount: exported.projects.length,
    sessionCount: exported.sessions.length,
    userCount: Object.keys(exported.user.preferences ?? {}).length + (exported.user.rules ?? []).length
      + (userStore?.byStatus?.active ?? 0),
  };
}

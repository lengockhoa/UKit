import {
  exportMemory,
  forgetMemoryItem,
  listMemoryItems,
  listPendingPatternCandidates,
  proposePatternCandidate,
  purgeLegacyMirror,
  resolvePatternCandidate,
  runProjectHygiene,
} from '../../core/memory/store.js';
import {
  getRecord,
  loadRecords,
  loadRecordsDetailed,
  queryRecords,
  stats as v2Stats,
} from '../../core/memory/storeV2.js';
import {
  getUserRecord,
  queryUserRecords,
  userMemoryStats,
} from '../../core/memory/userMemory.js';
import { runMigration } from '../../core/memory/migrate.js';
import { resolveProjectIdentity } from '../../core/memory/projectIdentity.js';
import { createBackup, restoreBackup, diagnoseStore } from '../../core/memory/storeBackup.js';
import { mutateMemory } from '../../core/memory/mutateMemory.js';
import { readRecordStore } from '../../core/memory/recordStore.js';
import { redactWritePayload } from '../../core/memory/writeGuard.js';
import { checkProposalText } from '../../core/memory/writeGate.js';
import { deletePromptCacheEntries } from '../../core/token/index.js';
import { bm25IndexPath } from '../../core/memory/bm25Cache.js';
import { expand, getContextInjection, search } from '../../core/memory/retrieval.js';
import { inspectRuntimeConfig, loadRuntimeConfig } from '../../core/runtimeConfig.js';
import { buildRuntimePaths } from '../../core/runtimePaths.js';
import { buildUserPaths } from '../../core/userPaths.js';
import { pathExists } from '../../core/fileOps.js';
import { detectProjectContext } from '../../context/detectProjectContext.js';
import { backfillEpisodes, episodeText, readRouteState, resolveLedger, writeEpisode } from '../../core/memory/episodes.js';
import { archiveLegacyEpisodes, purgeArchivedEpisode, restoreArchivedEpisodes } from '../../core/memory/episodeArchive.js';
import { loadMarkdownDocs, normalizeMemorySources } from '../../core/memory/recallEngine.js';
import { scrubTopicNotes } from '../../core/memory/topicPages.js';

// A damaged record store reads as "no records": say so on stderr, or a list/search/recall that finds nothing
// looks like an empty memory instead of an unreadable one.
async function warnDamagedStore(projectRoot, homeDir) {
  try {
    const { state } = await loadRecordsDetailed(projectRoot, { homeDir });
    if (state === 'corrupt' || state === 'unsupported-schema') {
      console.error('[UKit] WARNING: the memory store is damaged or from a newer UKit, so records are missing from this result. Run `ukit memory doctor`.');
    }
  } catch { /* the command itself reports what it can read */ }
}

// A forgotten/purged rule must not survive in the `## ukit-learned` block: agents read docs/MEMORY.md directly.
async function scrubLearnedBlock(projectRoot, ids, records = []) {
  const memoryMdPath = path.join(projectRoot, 'docs', 'MEMORY.md');
  const ref = (id) => `<!--\\s*mem:${escapeRe(id)}\\s*-->[^\\r\\n]*`;
  try {
    const text = await fs.readFile(memoryMdPath, 'utf8');
    const next = text.replace(learnedBlockRe('g'), (block) => ids.reduce((out, id) => {
      // The stored text first: a rule may itself hold lines that start like a bullet.
      const stored = records.find((record) => record?.id === id)?.text;
      const exact = stored
        ? out.replace(new RegExp(`\\r?\\n- \\[(?:project_rule|procedure)\\] ${String(stored).split(/\r?\n/).map(escapeRe).join('\\r?\\n')}\\s*${ref(id)}`, 'g'), '')
        : out;
      // Then whatever bullet carries the id, for a line the owner reworded by hand.
      return exact.replace(new RegExp(`\\r?\\n- \\[(?:project_rule|procedure)\\] (?:(?!\\r?\\n- \\[|<!--\\s*mem:)[\\s\\S])*?${ref(id)}`, 'g'), '');
    }, block));
    if (next !== text) await writeTextAtomic(memoryMdPath, next);
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn(`[UKit] WARNING: could not remove forgotten rules from docs/MEMORY.md (${error?.message || error}) — remove them by hand.`);
  }
}

// Recovery copies under a memory folder: backups, the pre-migration backup, quarantine and damaged files.
// Everything else there is live data and is never named for deletion.
function isKeptCopy(relative) {
  const parts = relative.split(path.sep);
  return parts[0] === 'backups' || parts[0].startsWith('v1-backup-') || parts.includes('quarantine')
    || parts.at(-1).includes('.corrupt-');
}

// Purge does not rewrite those copies (a backup is verified by its checksums), so say which of them
// still hold the removed text. The whole stored string is matched, never a record id and never a
// part of a longer text, so a copy that only holds some other record is not named.
async function warnKeptCopies(memoryRoots, records) {
  const needles = records.flatMap((record) => (typeof record.text === 'string' && record.text
    ? [JSON.stringify(record.text)] : []));
  if (needles.length === 0) return;
  const holding = [];
  for (const memoryRoot of new Set(memoryRoots)) {
    const entries = await fs.readdir(memoryRoot, { recursive: true, withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const file = path.join(entry.parentPath ?? entry.path, entry.name);
      if (!entry.isFile() || !isKeptCopy(path.relative(memoryRoot, file))) continue;
      const content = await fs.readFile(file, 'utf8').catch(() => '');
      if (needles.some((needle) => content.includes(needle))) holding.push(file);
    }
  }
  if (holding.length > 0) {
    console.log(`[UKit] The text is still in ${holding.length} recovery ${holding.length === 1 ? 'copy' : 'copies'} under the memory folder (backups, quarantined or damaged files). Deleting a copy removes it for good, together with everything else that copy holds:`);
    for (const file of holding) console.log(`  ${file}`);
  }
}

// A scrub that cannot rewrite a page must not pass silently: the forgotten text would survive there.
async function scrubAndWarn(projectRoot, ids) {
  const res = await scrubTopicNotes(projectRoot, [...new Set(ids)]).catch((error) => ({ failed: [`(${error?.message || error})`] }));
  if (res?.failed?.length) console.warn(`[UKit] WARNING: could not scrub forgotten notes from topic page(s): ${res.failed.join(', ')} — remove them by hand.`);
}
import { captureAnchors } from '../../../template_project/.claude/ukit/runtime/memory-validity.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);

function extractFlag(args, flag) {
  const index = args.indexOf(flag);
  if (index < 0) return { value: null, rest: args };
  const value = args[index + 1];
  // A missing value — or the next flag swallowed as the value — used to pass
  // silently (e.g. `--project --category bug` set projectId='--category').
  if (typeof value !== 'string' || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}.`);
  }
  return {
    value,
    rest: [...args.slice(0, index), ...args.slice(index + 2)],
  };
}

async function listAllPendingPatternCandidates(projectRoot, runtimePaths, { homeDir } = {}) {
  // v2 mode: pending pattern candidates live as derived_fact records with
  // meta.legacyStatus === 'pending' (facade handles the conversion).
  // Respect memoryV2.enabled — without this check loadRecords would run the
  // lazy v1→v2 migration even when the whole v2 lane is disabled.
  let v2Enabled = true;
  try {
    const { config } = await inspectRuntimeConfig(projectRoot, { homeDir });
    if (config?.memoryV2?.enabled === false) v2Enabled = false;
  } catch {
    // unreadable config → default enabled
  }
  const records = v2Enabled ? await loadRecords(projectRoot, { homeDir }) : [];
  if (records.length > 0) {
    const projectIds = new Set(records.map((r) => r.project_id).filter(Boolean));
    const results = [];
    for (const projectId of projectIds) {
      const pending = await listPendingPatternCandidates(projectRoot, projectId, { homeDir });
      for (const candidate of pending) {
        results.push({ ...candidate, projectId });
      }
    }
    return results;
  }

  let entries = [];
  try {
    entries = await fs.readdir(runtimePaths.projectsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const results = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const projectId = entry.name.replace(/\.json$/, '');
    const pending = await listPendingPatternCandidates(projectRoot, projectId, { homeDir });
    for (const candidate of pending) {
      results.push({ ...candidate, projectId });
    }
  }
  return results;
}
// FR-025: guard rejections surface labels only — never the matched value or
// record body. Returns true when the result was a handled rejection.
const GATE_FIXES = {
  'too-large': 'shorten the text (one line); put detail in docs/memory/',
  'no-evidence': 'name an existing file, a commit sha or an episode id as evidence',
  'near-duplicate': 'update the existing record instead, or replace it with supersedes',
};
function listRecords(records) {
  for (const r of records) {
    const storedAs = r.storedId && r.storedId !== r.id ? ` (stored as ${r.storedId})` : '';
    console.log(`  ${r.id}${storedAs} [${r.type}/${r.status}${r.unreadable ? ', written by a newer UKit' : ''}] ${String(r.text ?? '').slice(0, 80)}`);
  }
}

// Every record stored under the typed id goes; when that was more than one, say which.
function reportShared(matches) {
  if (!(matches?.length > 1)) return;
  console.log(`[UKit] ${matches.length} records had this id:`);
  listRecords(matches);
}

function printGuardRejection(res) {
  if (res.reason === 'ambiguous-id') {
    console.log(`[UKit] rejected: ambiguous-id — "${res.id}" matches ${res.matches.length} records, so ${res.partial ? 'they were not' : 'nothing was'} changed:`);
    listRecords(res.matches);
    // One stored as r-5 and one stored literally under r-5's mem_ id: every spelling reaches both.
    console.log('  No id you can type names only one of them: change one of the two ids in records.json.');
    process.exitCode = 1;
    return;
  }
  // Write-gate rejections (3.5.4): one line with the typed reason and what makes
  // it pass, and a non-zero exit so an agent cannot mistake it for success.
  if (res.code && GATE_FIXES[res.code]) {
    console.log(`[UKit] rejected: ${res.reason} (to pass: ${GATE_FIXES[res.code]})`);
    process.exitCode = 1;
    return;
  }
  const reason = res.reason ?? 'secret-detected';
  if (reason === 'invalid-record') {
    console.log('[UKit] rejected: invalid-record (a field value is not allowed: check --type, --scope and --status)');
  } else {
    const labels = Array.isArray(res.labels) && res.labels.length > 0
      ? res.labels.join(', ')
      : 'unknown';
    console.log(`[UKit] rejected: ${reason} (${labels})`);
  }
  // Every rejected write is a failure: a non-zero exit on every CLI write path.
  process.exitCode = 1;
}

// Shared mutateMemory error mapping for CLI write ops: conflict/not-found/
// corrupt become thrown errors; rejected prints labels and returns quietly.
function handleMutationResult(res, { notFoundMessage }) {
  if (res.status === 'ok') return res;
  if (res.status === 'not-found') throw new Error(notFoundMessage);
  if (res.status === 'conflict') {
    throw new Error(`Write conflict (${res.reason ?? 'revision-mismatch'}) — a concurrent writer won; re-run the command.`);
  }
  // M06 rollout flag (SPEC §9): writer stage 'off'/killSwitch surfaces as a
  // typed disabled message, not a failure — the write lane is intentionally
  // gated, exit-code class unchanged.
  if (res.status === 'disabled' && res.reason === 'rollout-stage') {
    console.log('[UKit] memory writer disabled by rollout stage');
    return res;
  }
  if (res.status === 'rejected') {
    printGuardRejection(res);
    return res;
  }
  throw new Error(`Memory write failed: ${res.status}${res.reason ? ` — ${res.reason}` : ''}`);
}


// ---- `ukit memory v2` ops (SPEC §11) ----

async function runMemoryV2(projectRoot, homeDir, args) {
  const [opRaw, ...rest] = args;
  const op = (opRaw ?? 'list').toLowerCase();

  if (op === 'list') {
    const typeFlag = extractFlag(rest, '--type');
    const scopeFlag = extractFlag(typeFlag.rest, '--scope');
    const statusFlag = extractFlag(scopeFlag.rest, '--status');
    const records = await queryRecords(projectRoot, {
      type: typeFlag.value ?? undefined,
      scope: scopeFlag.value ?? undefined,
      status: statusFlag.value ?? undefined,
      homeDir,
    });
    if (records.length === 0) {
      console.log('[UKit] No memory v2 records found.');
      return;
    }
    for (const record of records) {
      const scopeLabel = record.project_id ?? record.scope;
      console.log(`${record.id} [${record.type}/${scopeLabel}/${record.status}] — ${record.text}`);
    }
    return;
  }

  if (op === 'show') {
    const id = rest.join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory v2 show <id>');
    }
    const record = await getRecord(projectRoot, id, { homeDir });
    if (!record) {
      throw new Error(`Memory v2 record not found: ${id}`);
    }
    console.log(JSON.stringify(record, null, 2));
    return;
  }

  if (op === 'confirm') {
    // Re-anchor a note to its named files' current state (clears the
    // "[source changed since noted — verify]" marker). Record id or markdown path:line.
    const id = rest.join(' ').trim();
    if (!id) {
      throw new Error('Missing id. Usage: ukit memory v2 confirm <record-id | path:line>');
    }
    let doc = null;
    const record = await getRecord(projectRoot, id, { homeDir });
    if (record) {
      doc = { id: `record:${record.id}`, type: record.type, provenance: record.provenance, text: record.text, evidence: record.evidence };
    } else {
      const { config } = await inspectRuntimeConfig(projectRoot, { homeDir });
      const mdDocs = await loadMarkdownDocs(projectRoot, normalizeMemorySources(config), { config }).catch(() => []);
      doc = mdDocs.find((d) => d.provenance === id || d.id === id) ?? null;
    }
    if (!doc) {
      throw new Error(`Memory item not found: ${id}`);
    }
    const n = await captureAnchors(projectRoot, [doc]);
    if (n === null) {
      throw new Error(`The anchor store was busy, so ${id} was not re-anchored. Run the command again.`);
    }
    console.log(n > 0
      ? `[UKit] confirmed ${id}: anchored to current source state.`
      : `[UKit] ${id} names no existing file; nothing to anchor.`);
    return;
  }

  if (op === 'promote') {
    const id = rest.join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory v2 promote <id>');
    }
    const record = await getRecord(projectRoot, id, { homeDir });
    if (!record) {
      throw new Error(`Memory v2 record not found: ${id}`);
    }
    if (record.type === 'project_rule') {
      console.log(`[UKit] ${id} is already a project_rule — nothing to do.`);
      return;
    }
    if (record.type !== 'derived_fact' && record.type !== 'episode') {
      throw new Error(`Cannot promote ${record.type} records (only derived_fact or episode).`);
    }
    const isUnreviewedCandidate = record.trust_tier === 'candidate' || record.meta?.legacyStatus === 'pending';
    // Promotion counts as approval only for the candidates `memory approve` accepts (pattern / learning
    // candidates). Anything else unreviewed — e.g. tech-intel claims mined from untrusted artifacts — must not
    // become a verified rule through this path.
    const isLearningCandidate = record.provenance === 'learning-candidate';
    const approvable = String(record.provenance ?? '').includes('pattern-candidate') || isLearningCandidate;
    if (isUnreviewedCandidate && !approvable) {
      throw new Error(`Cannot promote unreviewed ${record.provenance ?? 'unknown'} record ${id}: only pattern or learning candidates can be approved; review it through its own workflow.`);
    }
    // Explicit approval only — no auto-promotion (SPEC §11,
    // memoryV2.promotion.episodeToRuleRequiresApproval). The write goes
    // through mutateMemory with expectedRevision so a concurrent writer
    // surfaces as a conflict instead of a silent clobber (FR-023).
    const res = await mutateMemory(
      { kind: 'project', projectRoot, homeDir },
      {
        op: 'update',
        actor: 'agent',
        payload: {
          id,
          patch: {
            type: 'project_rule',
            scope: 'repo',
            provenance: `${record.provenance ?? 'manual'};promoted-from:${record.id}`,
            // FR-018: episodes carry a ~90d valid_until — a promoted rule must
            // not inherit it or it silently expires from recall.
            valid_until: null,
            // Explicit promotion IS the approval: an unreviewed candidate
            // (trust_tier 'candidate' / legacyStatus 'pending') would otherwise
            // become a project_rule that recall still excludes.
            ...(isUnreviewedCandidate
              ? { trust_tier: 'verified', confidence: 0.9, meta: { ...record.meta, legacyStatus: 'approved', ...(isLearningCandidate ? { status: 'approved' } : {}) } }
              : {}),
          },
        },
        expectedRevision: record.revision,
      },
    );
    const handled = handleMutationResult(res, {
      notFoundMessage: `Memory v2 record not found: ${id}`,
    });
    if (handled.status !== 'ok') return;
    console.log(`[UKit] Promoted ${handled.record.id} → project_rule.`);
    return;
  }

  if (op === 'stale') {
    const id = rest.join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory v2 stale <id>');
    }
    const record = await getRecord(projectRoot, id, { homeDir });
    if (!record) {
      throw new Error(`Memory v2 record not found: ${id}`);
    }
    const res = await mutateMemory(
      { kind: 'project', projectRoot, homeDir },
      {
        op: 'update',
        actor: 'agent',
        payload: { id, patch: { status: 'stale' } },
        expectedRevision: record.revision,
      },
    );
    const handled = handleMutationResult(res, {
      notFoundMessage: `Memory v2 record not found: ${id}`,
    });
    if (handled.status !== 'ok') return;
    console.log(`[UKit] Marked ${id} as stale.`);
    return;
  }

  if (op === 'migrate') {
    const dryRun = rest.includes('--dry-run');
    const result = await runMigration(projectRoot, { dryRun, homeDir });
    if (dryRun) {
      // Per-record plan: counts per action + ids only — never record bodies.
      const counts = {};
      for (const entry of result.plan) {
        counts[entry.action] = (counts[entry.action] ?? 0) + 1;
      }
      const countText = Object.entries(counts).map(([a, n]) => `${a}=${n}`).join(' ') || 'none';
      console.log(`[UKit] migrate dry-run: ${countText} (migrated=${result.migrated} skipped=${result.skipped} corrupt=${result.corruptFiles ?? 0})`);
      if (result.corruptFiles > 0) {
        console.warn(`[UKit] ${result.corruptFiles} corrupt legacy file(s) skipped: ${result.corrupt.join(', ')}`);
      }
      for (const entry of result.plan) {
        console.log(`[UKit]   ${entry.action} ${entry.id} (${entry.source}) — ${entry.reason}`);
      }
      return;
    }

    if (result.corruptFiles > 0) {
      console.warn(
        `[UKit] ${result.corruptFiles} corrupt legacy file(s) NOT migrated: ${result.corrupt.join(', ')}`
        + ' — migration marker withheld; repair or remove them and re-run.',
      );
    }
    if (result.migrated === 0) {
      console.log(result.corruptFiles > 0
        ? '[UKit] Nothing migratable yet — corrupt legacy files remain (see above).'
        : '[UKit] Nothing to migrate (marker present or no legacy memory).');
      return;
    }
    console.log(`[UKit] Migrated ${result.migrated} record(s) to v2.`);
    console.log(`[UKit] Backup: ${result.backupDir ?? 'none'} — marker: ${result.corruptFiles > 0 ? 'withheld (corrupt files remain)' : result.markerPath}`);
    const stats = await v2Stats(projectRoot, { homeDir });
    console.log(`[UKit] v2 store: ${stats.total} record(s) — ${JSON.stringify(stats.byType)}`);
    return;
  }
  throw new Error(`Unknown memory v2 op: ${op}. Expected list|show|confirm|promote|stale|migrate.`);
}

// ---- `ukit memory --user` — user-level store at ~/.ukit (FR-011) ----
// Same v2 record document, no v1→v2 migration (the user layer starts at v2).
// Ops: list|add|get|update|forget|purge|stats; an optional `v2` token is accepted so
// `memory --user v2 add` and `memory --user add` are equivalent. Any other
// subcommand under --user is a misuse error — v1 lanes stay project-level.

const USER_MEMORY_OPS = new Set(['list', 'add', 'get', 'update', 'forget', 'purge', 'stats']);

// The user store has no project config; honour the current project's memory.writeGate.
async function userWriteGate(projectRoot, homeDir) {
  try {
    const { config } = await inspectRuntimeConfig(projectRoot, { homeDir });
    return config?.memory?.writeGate;
  } catch {
    return undefined;
  }
}

async function runUserMemory(homeDir, args, projectRoot = process.cwd()) {
  const rest = (args[0] ?? '').toLowerCase() === 'v2' ? args.slice(1) : args;
  const op = (rest[0] ?? 'list').toLowerCase();
  const opArgs = rest.slice(1);

  if (!USER_MEMORY_OPS.has(op)) {
    throw new Error(
      `--user only supports v2 ops (list|add|get|update|forget|purge|stats); got "${op}".`,
    );
  }

  if (op === 'list') {
    const typeFlag = extractFlag(opArgs, '--type');
    const scopeFlag = extractFlag(typeFlag.rest, '--scope');
    const statusFlag = extractFlag(scopeFlag.rest, '--status');
    const records = await queryUserRecords({
      type: typeFlag.value ?? undefined,
      scope: scopeFlag.value ?? undefined,
      status: statusFlag.value ?? undefined,
    }, { homeDir });
    if (records.length === 0) {
      console.log('[UKit] No user memory records found.');
      return;
    }
    for (const record of records) {
      const scopeLabel = record.project_id ?? record.scope;
      console.log(`${record.id} [${record.type}/${scopeLabel}/${record.status}] — ${record.text}`);
    }
    return;
  }

  if (op === 'add') {
    const typeFlag = extractFlag(opArgs, '--type');
    const scopeFlag = extractFlag(typeFlag.rest, '--scope');
    const provenanceFlag = extractFlag(scopeFlag.rest, '--provenance');
    const textFlag = extractFlag(provenanceFlag.rest, '--text');
    const text = [textFlag.value, ...textFlag.rest].filter(Boolean).join(' ').trim();
    if (!text) {
      throw new Error('Missing record text. Usage: ukit memory --user add [--type <type>] [--scope <scope>] <text>');
    }
    const res = await mutateMemory(
      { kind: 'user', homeDir },
      {
        op: 'add',
        actor: 'agent',
        writeGate: await userWriteGate(projectRoot, homeDir),
        payload: {
          type: typeFlag.value ?? 'derived_fact',
          scope: scopeFlag.value ?? 'user',
          text,
          provenance: provenanceFlag.value ?? 'cli',
          createdBy: 'cli',
        },
      },
    );
    if (res.status === 'ok') {
      console.log(`[UKit] Added user record ${res.record.id}.`);
      return;
    }
    if (res.status === 'duplicate') {
      console.log(`[UKit] User record already exists${res.record ? ` (${res.record.id})` : ''}.`);
      return;
    }
    if (res.status === 'rejected') {
      printGuardRejection(res);
      return;
    }
    throw new Error(`User memory add failed: ${res.status}${res.reason ? ` — ${res.reason}` : ''}`);
  }

  if (op === 'get') {
    const id = opArgs.join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory --user get <id>');
    }
    const record = await getUserRecord(id, { homeDir });
    if (!record) {
      throw new Error(`User memory record not found: ${id}`);
    }
    console.log(JSON.stringify(record, null, 2));
    return;
  }

  if (op === 'update') {
    const id = opArgs[0];
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory --user update <id> [--status <s>] [--type <t>] [--scope <s>] [text]');
    }
    const statusFlag = extractFlag(opArgs.slice(1), '--status');
    const typeFlag = extractFlag(statusFlag.rest, '--type');
    const scopeFlag = extractFlag(typeFlag.rest, '--scope');
    const textFlag = extractFlag(scopeFlag.rest, '--text');
    const text = [textFlag.value, ...textFlag.rest].filter(Boolean).join(' ').trim();
    const patch = {};
    if (statusFlag.value != null) patch.status = statusFlag.value;
    if (typeFlag.value != null) patch.type = typeFlag.value;
    if (scopeFlag.value != null) patch.scope = scopeFlag.value;
    if (text) patch.text = text;
    if (Object.keys(patch).length === 0) {
      throw new Error('Nothing to update. Pass --status/--type/--scope or new text.');
    }
    const res = await mutateMemory(
      { kind: 'user', homeDir },
      { op: 'update', actor: 'agent', writeGate: await userWriteGate(projectRoot, homeDir), payload: { id, patch } },
    );
    const handled = handleMutationResult(res, {
      notFoundMessage: `User memory record not found: ${id}`,
    });
    if (handled.status !== 'ok') return;
    console.log(`[UKit] Updated user record ${handled.record.id}.`);
    return;
  }

  if (op === 'forget') {
    const id = opArgs.join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory --user forget <id>');
    }
    // forget = archive semantics (SPEC G5) — the record stays in the store
    // with status:'archived' so tombstone/review invariants hold.
    const res = await mutateMemory(
      { kind: 'user', homeDir },
      { op: 'forget', payload: { id } },
    );
    const handled = handleMutationResult(res, {
      notFoundMessage: `User memory record not found: ${id}`,
    });
    if (handled.status !== 'ok') return;
    console.log(`[UKit] Forgot user record ${id}.`);
    reportShared(handled.matches);
    return;
  }

  if (op === 'purge') {
    const confirm = opArgs.includes('--confirm');
    const id = opArgs.filter((a) => a !== '--confirm').join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory --user purge <id> --confirm');
    }
    if (!confirm) {
      throw new Error(`Refusing to purge user record ${id} — re-run with --confirm.`);
    }
    const res = await mutateMemory(
      { kind: 'user', homeDir },
      { op: 'purge', payload: { id }, confirmScope: 'user' },
    );
    const handled = handleMutationResult(res, {
      notFoundMessage: `User memory record not found: ${id}`,
    });
    if (handled.status !== 'ok') return;
    console.log(`[UKit] Purged ${id} (tombstone recorded).`);
    reportShared(handled.matches);
    await warnKeptCopies([buildUserPaths({ homeDir }).memoryRoot, buildRuntimePaths(projectRoot).memoryRoot], handled.matches);
    return;
  }
  // op === 'stats'
  const stats = await userMemoryStats({ homeDir });
  console.log(`[UKit] User memory: total=${stats.total} byType=${JSON.stringify(stats.byType)} byStatus=${JSON.stringify(stats.byStatus)} invalidSkipped=${stats.invalidSkipped}`);
}

// ---- `ukit memory promote` — MEMORY.md `## ukit-learned` lane (SPEC §7a) ----

const LEARNED_START = '<!-- ukit-learned:start -->';
const LEARNED_END = '<!-- ukit-learned:end -->';
const MEM_REF_RE = /<!--\s*mem:(mem_[0-9a-f]{12})\s*-->/g;

/** Why a candidate needs a closer look before it is approved; empty for an ordinary one. */
const reviewNote = ({ reviewReason }) => (!reviewReason ? '' : reviewReason === 'contradiction'
  ? ' (says the opposite of an active rule: if you approve it, remove the old one with `ukit memory forget <id>`, ids: `ukit memory list`)'
  : ' (the same text is already stored for another scope or project name)');

// A project whose name another project already has gets no memory back (policy: never serve one project's rules to
// another), so saying only "Approved" would promise a recall that cannot happen.
async function warnSharedName(projectRoot, homeDir) {
  const identity = await resolveProjectIdentity(projectRoot, { homeDir, mint: false }).catch(() => null);
  if (identity?.ambiguous) console.log('[UKit] WARNING: another project on this machine has the same folder or package name, so this rule will NOT be recalled here. Give this project its own folder name and package.json name, run `ukit install`, then propose and approve the rule again.');
}

// Approved promotable records: active project_rule/procedure belonging to the
// project (or already listed in the block), not bulk-migrated v1 leftovers (created_by 'migration'), and not
// still-pending candidates (meta.legacyStatus 'pending').
// `listed` keeps a rule the block already shows: the project's name follows its folder or
// package.json, and a rename must not take approved rules out of docs/MEMORY.md.
function promotableRecords(records, projectId, listed) {
  return records.filter((r) =>
    (r.type === 'project_rule' || r.type === 'procedure')
    && r.status === 'active'
    && r.created_by !== 'migration'
    && r.meta?.legacyStatus !== 'pending'
    && (r.project_id == null || r.project_id === projectId || listed.has(r.id)));
}

const LEARNED_ENTRY_RE = /^- \[(?:project_rule|procedure)\] (?:(?!\r?\n- \[|<!--\s*mem:)[\s\S])*?<!--\s*mem:([\w-]+)\s*-->/gm;

/** id -> line(s) of the rules the current block lists, in file order. */
function learnedEntries(content) {
  const block = content.match(learnedBlockRe(''))?.[0] ?? '';
  return new Map([...block.matchAll(LEARNED_ENTRY_RE)].map((m) => [m[1], m[0]]));
}

// An id this store has never held was written from another copy of the project (a teammate's
// clone, a second git worktree): its line stays. A rule forgotten or purged here goes.
function renderLearnedBlock(listed, promotable, known) {
  const fresh = new Map(promotable.map((r) => [r.id, `- [${r.type}] ${r.text}  <!-- mem:${r.id} -->`]));
  const entries = [];
  for (const [id, line] of listed) {
    if (fresh.has(id)) entries.push(fresh.get(id));
    else if (!known.has(id)) entries.push(line);
    fresh.delete(id);
  }
  entries.push(...fresh.values());
  return {
    block: [LEARNED_START, '## ukit-learned', ...entries, LEARNED_END].join('\n'),
    count: entries.length,
  };
}

// Ids already referenced in mem:<id> comments OUTSIDE the managed block are
// user-promoted manually — promote must not duplicate them inside the block.
function externallyReferencedIds(content) {
  const withoutBlock = content.replace(learnedBlockRe('g'), '');
  const ids = new Set();
  for (const m of withoutBlock.matchAll(MEM_REF_RE)) ids.add(m[1]);
  return ids;
}

// A start marker and the next end marker with no other start between them. A marker that lost its partner by hand
// belongs to no block: it must neither swallow the notes next to it nor hide the real block.
function learnedBlockRe(flags) {
  return new RegExp(`${escapeRe(LEARNED_START)}(?:(?!${escapeRe(LEARNED_START)})[\\s\\S])*?${escapeRe(LEARNED_END)}`, flags);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function writeTextAtomic(filePath, text) {
  // A linked file (a shared MEMORY.md) is written where it lives: renaming over the link would
  // leave the old text in the target and turn the link into a separate copy.
  const target = await fs.realpath(filePath).catch(async () => {
    const link = await fs.readlink(filePath).catch(() => null);
    if (!link) return filePath;
    // A relative link counts from where its folder really is: `docs` may be a link too.
    const dir = await fs.realpath(path.dirname(filePath)).catch(() => path.dirname(filePath));
    return path.resolve(dir, link);
  });
  await fs.mkdir(path.dirname(target), { recursive: true });
  // The rename replaces the file, so carry its permissions over to the new one.
  const mode = await fs.stat(target).then((st) => st.mode & 0o7777, () => null);
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  // Created with the mode, so the text is never readable by more users than the target allows;
  // chmod then restores the bits the umask took away.
  try {
    await fs.writeFile(tmp, text, mode === null ? {} : { mode });
    if (mode !== null) await fs.chmod(tmp, mode);
    await fs.rename(tmp, target);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {}); // a half-written file (full disk) must not stay in docs/
    throw error;
  }
}

async function runMemoryPromote(projectRoot, homeDir, args) {
  const dryRun = args.includes('--dry-run');
  const projectId = (await detectProjectContext(projectRoot, { homeDir })).project.name;
  const memoryMdPath = path.join(projectRoot, 'docs', 'MEMORY.md');

  let existing = '';
  try {
    existing = await fs.readFile(memoryMdPath, 'utf8');
  } catch (error) {
    // C90-11: ENOENT is the only safe fallback — any other read failure
    // (EACCES, EIO, EISDIR…) means MEMORY.md exists but is unreadable, and
    // proceeding would overwrite it with a fresh block, destroying the
    // user's content. Abort with the original error.
    if (error?.code !== 'ENOENT') {
      throw new Error(
        `memory promote: cannot read ${memoryMdPath} (${error?.code ?? error})`
        + ' — fix permissions or remove the file before promoting.',
      );
    }
  }

  const outsideIds = externallyReferencedIds(existing);
  const records = await loadRecords(projectRoot, { homeDir });
  const listed = learnedEntries(existing);
  for (const id of outsideIds) listed.delete(id);
  const promotable = promotableRecords(records, projectId, listed)
    .filter((r) => !outsideIds.has(r.id));
  const { tombstones } = await readRecordStore(buildRuntimePaths(projectRoot).memoryV2RecordsPath);
  const known = new Set([...records, ...(tombstones ?? [])].map((entry) => entry.id));

  const { block, count } = renderLearnedBlock(listed, promotable, known);

  if (dryRun) {
    console.log('[UKit] memory promote (dry-run) — rendered block:');
    console.log(block);
    console.log(`[UKit] promoted: ${count} records → docs/MEMORY.md (dry-run)`);
    return;
  }

  // A CRLF file stays CRLF: the block and its separators take the file's own line ending.
  const crlfCount = (existing.match(/\r\n/g) ?? []).length;
  const eol = crlfCount > 0 && crlfCount >= (existing.match(/\n/g) ?? []).length - crlfCount ? '\r\n' : '\n';
  const fileBlock = block.replace(/\n/g, eol);
  let next;
  if (learnedBlockRe('').test(existing)) {
    next = existing.replace(learnedBlockRe(''), () => fileBlock);
  } else if (existing.length > 0) {
    next = `${existing.replace(/\s*$/, '')}${eol}${eol}${fileBlock}${eol}`;
  } else {
    next = `${block}\n`;
  }

  await writeTextAtomic(memoryMdPath, next);
  console.log(`[UKit] promoted: ${count} records → docs/MEMORY.md`);
}

// ---- `ukit memory episode` — session episode from exec-ledger (SPEC §7b) ----
// Record shape + dedupe live in core/memory/episodes.js (shared with the
// self-improve backfill).

async function runMemoryEpisode(projectRoot, homeDir, args) {
  const dryRun = args.includes('--dry-run');
  const sessionFlag = extractFlag(args, '--session').value;

  const { config } = await inspectRuntimeConfig(projectRoot, { homeDir });
  if (config?.memoryV2?.enabled === false) {
    console.log('[UKit] episode: skipped (memoryV2 disabled)');
    return;
  }

  // SessionStart trigger: finished tasks of earlier ledgers (idle) and of the open session
  // (spool only), bounded to the newest 25 ledgers. Same dedupe keys as SessionEnd.
  if (args.includes('--start')) {
    const s = await backfillEpisodes(projectRoot, { config, homeDir, limit: 25, spoolsOnly: true });
    console.log(`[UKit] episode --start: recorded=${s.recorded} skipped=${s.skipped} failed=${s.failed}${s.reason ? ` reason=${s.reason}` : ''}`);
    return;
  }

  const { ledger, ledgerKey } = await resolveLedger(projectRoot, sessionFlag ?? process.env.UKIT_SESSION_ID);
  if (!ledger) {
    console.log('[UKit] episode: nothing to record');
    return;
  }

  if (dryRun) {
    const sessionId = ledger.sessionId ?? ledger.sessionKey ?? ledgerKey.replace(/\.json$/, '');
    const routeState = await readRouteState(projectRoot, ledger.sessionKey ?? sessionId);
    const text = episodeText(ledger, sessionId, { routeState, projectRoot });
    console.log(text ? `[UKit] episode (dry-run): ${text}` : '[UKit] episode (dry-run): no successful write — nothing to record');
    return;
  }

  const res = await writeEpisode(projectRoot, { ledger, ledgerKey, config, homeDir });
  if (res.status === 'empty') {
    console.log('[UKit] episode: no successful write — nothing to record');
    return;
  }
  if (res.status === 'duplicate') {
    console.log('[UKit] episode: already recorded');
    return;
  }
  if (res.status === 'rejected') {
    printGuardRejection(res.result);
    return;
  }
  if (res.status !== 'recorded') {
    throw new Error(`episode write failed: ${res.reason}`);
  }
  console.log(`[UKit] episode: recorded ${res.id} for session ${res.sessionId}`);
}

// ---- `ukit memory backup|restore|doctor` — operator lane (SPEC §9, FR-011) ----
// Output is counts/ids/paths only — never record bodies. `doctor` is strictly
// read-only; `--dry-run` flags write nothing. `--user` targets the user store
// at ~/.ukit instead of the project store (dispatch happens before the generic
// --user lane so these subcommands keep their own flag semantics).

async function runMemoryStoreOps(subcommand, { projectRoot, homeDir, isUser, rest }) {
  if (subcommand === 'backup') {
    const outFlag = extractFlag(rest, '--out');
    const { backupDir, manifest } = await createBackup({
      projectRoot: isUser ? null : projectRoot,
      homeDir: isUser ? homeDir : undefined,
      outDir: outFlag.value ?? undefined,
      includeUser: isUser,
    });
    console.log(`[UKit] Backup written: ${backupDir}`);
    for (const store of manifest.stores) {
      console.log(
        `[UKit]   ${store.kind}: state=${store.state} records=${store.recordCount} tombstones=${store.tombstoneCount} file=${store.file ?? 'none'}`,
      );
    }
    return;
  }

  if (subcommand === 'restore') {
    const dryRun = rest.includes('--dry-run');
    const positional = rest.filter((a) => a !== '--dry-run');
    const backupDir = positional.join(' ').trim();
    if (!backupDir) {
      throw new Error('Missing backup dir. Usage: ukit memory restore <backupDir> [--dry-run] [--user]');
    }
    const result = await restoreBackup(backupDir, {
      projectRoot: isUser ? null : projectRoot,
      homeDir,
      dryRun,
      includeUser: isUser, // false still restores a folder that holds only a user backup
    });
    // A folder without a readable manifest is not a backup: say so instead of reporting a successful empty restore.
    if (result.plan.some((entry) => entry.kind === 'manifest')) {
      throw new Error(`${backupDir} is not a memory backup folder (no valid manifest.json). Nothing was restored.`);
    }
    for (const entry of result.plan) {
      const detail = entry.reason ?? (entry.records != null ? `records=${entry.records}` : `added=${entry.added ?? 0}`);
      console.log(`[UKit]   ${entry.kind}: ${entry.action} ${detail}`);
    }
    console.log(
      dryRun
        ? `[UKit] restore dry-run: ${result.plan.length} plan entr(ies), restored=0 skipped=${result.skipped} — nothing written.`
        : `[UKit] Restored ${result.restored} record(s), skipped ${result.skipped}.`,
    );
    return;
  }

  if (subcommand === 'doctor') {
    const { stores } = await diagnoseStore({
      projectRoot: isUser ? null : projectRoot,
      homeDir: isUser ? homeDir : undefined,
    });
    for (const store of stores) {
      console.log(
        `[UKit] ${store.kind}: state=${store.state} generation=${store.generation} records=${store.recordCount} tombstones=${store.tombstoneCount} quarantine=${store.quarantine.length}`,
      );
      if (store.state !== 'ok') {
        const paths = isUser ? buildUserPaths({ homeDir }) : buildRuntimePaths(projectRoot);
        const quarantineDir = path.join(path.dirname(paths.memoryV2RecordsPath), 'quarantine');
        console.log(`[UKit]   quarantine-dir: ${quarantineDir}`);
        for (const q of store.quarantine) {
          console.log(`[UKit]   quarantined: ${q}`);
        }
        if (store.hint) console.log(`[UKit]   hint: ${store.hint}`);
      }
    }
    return;
  }
}

export async function runMemory({ projectRoot, cwd = projectRoot, homeDir = os.homedir(), argv = [] }) {
  const userFlagIndex = argv.indexOf('--user');
  const isUser = userFlagIndex >= 0;
  const runtimePaths = buildRuntimePaths(projectRoot);

  const argvRest = isUser
    ? [...argv.slice(0, userFlagIndex), ...argv.slice(userFlagIndex + 1)]
    : argv;
  const [subcommandRaw, ...rest] = argvRest;
  const subcommand = (subcommandRaw ?? 'list').toLowerCase();

  if (HELP_FLAGS.has(subcommand)) {
    printMemoryHelp();
    return;
  }

  // Operator lane runs without the runtime gate: doctor must report
  // state=missing on a project with no store yet, and backup/restore are
  // exactly the tools used before/without a full install.
  if (subcommand === 'backup' || subcommand === 'restore' || subcommand === 'doctor') {
    await runMemoryStoreOps(subcommand, { projectRoot, homeDir, isUser, rest });
    return;
  }

  // 3.5.4: `check` only reads the markdown memory sources (cap, size, secrets,
  // near-duplicates, supersession), so it runs without the runtime gate too.
  // Exit 1 on violations; --json for machines.
  if (subcommand === 'check') {
    const { runMemoryCheck } = await import('../../core/memory/memoryCheckRun.js');
    const res = await runMemoryCheck(projectRoot, rest, { cwd });
    console.log(res.output);
    if (!res.ok) process.exitCode = 1;
    return;
  }

  // 3.5.5: topic pages (docs/memory/topics/*.md) are generated from the index and
  // the edit graph; build/list/show/check need no runtime gate.
  if (subcommand === 'topic') {
    const { runTopicCommand } = await import('../../core/memory/topicCommand.js');
    const res = await runTopicCommand(projectRoot, rest, { cwd });
    console.log(res.output);
    if (!res.ok) process.exitCode = 1;
    return;
  }

  // --user operates on ~/.ukit and does not require the project runtime.
  if (!isUser && !(await pathExists(runtimePaths.runtimeRoot))) {
    throw new Error('Shared UKit runtime not found. Run `ukit install` first.');
  }





  if (isUser) {
    await runUserMemory(homeDir, argvRest, projectRoot);
    return;
  }

  if (subcommand === 'v2') {
    await runMemoryV2(projectRoot, homeDir, rest);
    return;
  }

  if (subcommand === 'list') {
    if (rest.includes('--pending')) {
      const pending = await listAllPendingPatternCandidates(projectRoot, runtimePaths, { homeDir });
      if (pending.length === 0) {
        console.log('[UKit] No pending pattern candidates.');
        return;
      }

      for (const candidate of pending) {
        console.log(`${candidate.id} [${candidate.projectId}] — ${candidate.text}${reviewNote(candidate)}`);
      }
      return;
    }

    await warnDamagedStore(projectRoot, homeDir);
    const items = await listMemoryItems(projectRoot, { homeDir });
    if (items.length === 0) {
      console.log('[UKit] No memory items found.');
      return;
    }

    for (const item of items) {
      console.log(`${item.id} — ${item.summary}`);
    }
    return;
  }

  if (subcommand === 'propose') {
    const projectFlag = extractFlag(rest, '--project');
    const categoryFlag = extractFlag(projectFlag.rest, '--category');
    const text = categoryFlag.rest.join(' ').trim();
    if (!text) {
      throw new Error('Missing pattern text. Usage: ukit memory propose "<text>" [--category <name>] [--project <id>]');
    }

    const projectId = projectFlag.value ?? (await detectProjectContext(projectRoot, { homeDir })).project.name;
    // 3.5.4 gate: size, secrets, near-duplicate of pending/approved candidates.
    const { config: gateConfig } = await inspectRuntimeConfig(projectRoot, { homeDir });
    const pending = await listPendingPatternCandidates(projectRoot, projectId, { homeDir });
    const exported = await exportMemory(projectRoot, { homeDir, scrub: false });
    const approved = (exported.projects.find((p) => p.id === projectId)?.conventions ?? [])
      .map((t, i) => ({ id: `approved convention #${i + 1}`, text: t }));
    const gate = checkProposalText({
      text,
      existing: [...pending.map((c) => ({ id: c.id, text: c.text })), ...approved],
      config: gateConfig,
      projectId,
    });
    if (!gate.ok) {
      printGuardRejection(gate.code === 'secret-detected'
        ? { reason: gate.reason, labels: gate.labels }
        : gate);
      process.exitCode = 1;
      return;
    }
    const candidate = await proposePatternCandidate(projectRoot, projectId, {
      text,
      category: categoryFlag.value,
      detectedFrom: 'cli',
    }, { homeDir });

    console.log(`[UKit] Proposed ${candidate.id} (${candidate.status}) for project ${projectId}.${reviewNote(candidate)}`);
    await warnSharedName(projectRoot, homeDir);
    console.log('[UKit] Review with `ukit memory list --pending`, then `ukit memory approve <id>`.');
    return;
  }

  if (subcommand === 'learn') {
    const applyFlag = rest.includes('--apply');
    const gitFlag = rest.includes('--git');
    // --dry-run is an explicit no-op alias of the default (preview only).
    if (applyFlag && rest.includes('--dry-run')) {
      throw new Error('memory learn: --dry-run and --apply are mutually exclusive');
    }
    const knownFlags = new Set(['--apply', '--git', '--dry-run']);
    const minFlag = extractFlag(rest, '--min');
    const projectFlag = extractFlag(minFlag.rest, '--project');
    for (const arg of projectFlag.rest) {
      if (arg.startsWith('--') && !knownFlags.has(arg)) {
        throw new Error(`Unknown flag for memory learn: ${arg}`);
      }
    }
    const minCount = minFlag.value != null ? Number(minFlag.value) : undefined;
    if (minFlag.value != null && (!Number.isFinite(minCount) || minCount < 1)) {
      throw new Error(`Invalid --min value: ${minFlag.value}`);
    }
    const projectId = projectFlag.value ?? (await detectProjectContext(projectRoot, { homeDir })).project.name;

    const { proposeFromPatterns, proposeFromReedits } = await import('../../learning/patternProposals.js');
    // Decision plane (unic-decision) only refines the ambiguous cases, downgrade-only;
    // stage off (default) or an unreachable provider leaves the rule result.
    const { resolveLessonStage, createLessonClient } = await import('../../learning/lessonClass.js');
    const learnConfig = await loadRuntimeConfig(projectRoot, { homeDir }).catch(() => null);
    const stage = resolveLessonStage(learnConfig);
    const client = createLessonClient({ config: learnConfig, projectRoot, homeDir });
    const result = await proposeFromPatterns(projectRoot, projectId, {
      minCount,
      dryRun: !applyFlag,
      client,
      stage,
    });
    if (gitFlag) {
      // Explicit command only: spawns git, so never part of a hook path.
      const { mineGitReedits } = await import('../../learning/reeditMiner.js');
      const reedits = await mineGitReedits(projectRoot, { minFixes: minCount ?? 3 });
      const git = await proposeFromReedits(projectRoot, projectId, { reedits, dryRun: !applyFlag, client, stage });
      if (git.decision && result.decision) {
        for (const k of ['asked', 'answered', 'changed']) result.decision[k] += git.decision[k];
      }
      result.proposed.push(...git.proposed);
      result.eligible += git.proposed.filter((p) => p.status !== 'skipped').length;
      if (git.error && !result.error) result.error = git.error;
    }
    if (result.error) {
      console.log(`[UKit] memory learn: ${result.error}`);
    }

    if (!applyFlag) {
      console.log(`[UKit] memory learn (dry-run) — ${result.patternsScanned} pattern(s) scanned, ${result.eligible} eligible.`);
      for (const entry of result.proposed) {
        console.log(`  [${entry.status}] ${entry.signature} — ${entry.text}`);
      }
      // Repeat the scope the preview used: without --git, --min or --project the apply run
      // proposes a different set (the --git candidates shown above were never written).
      const quoteArg = (value) => (/^[\w.:/@-]+$/.test(value) ? value : `"${value.replace(/(["\\$`])/g, '\\$1')}"`);
      const applyArgs = ['--apply'];
      if (gitFlag) applyArgs.push('--git');
      if (minFlag.value != null) applyArgs.push('--min', quoteArg(minFlag.value));
      if (projectFlag.value != null) applyArgs.push('--project', quoteArg(projectFlag.value));
      console.log(`[UKit] Run \`ukit memory learn ${applyArgs.join(' ')}\` to write pending candidates.`);
      return;
    }

    const proposed = result.proposed.filter((p) => p.status === 'proposed').length;
    const duplicates = result.proposed.filter((p) => p.status === 'duplicate').length;
    const skipped = result.proposed.filter((p) => p.status === 'skipped').length;
    for (const entry of result.proposed) {
      console.log(`  [${entry.status}] ${entry.signature} — ${entry.text}`);
    }
    console.log(`[UKit] memory learn: proposed ${proposed}, duplicate ${duplicates}, skipped ${skipped} for project ${projectId}.`);
    if (result.decision && result.decision.stage !== 'off') {
      const d = result.decision;
      console.log(`[UKit] decision plane (stage ${d.stage}): asked ${d.asked}, answered ${d.answered}, changed ${d.changed}${d.answered === 0 && d.asked > 0 ? ' (provider gave no valid answer; rule results kept)' : ''}.`);
    }
    if (proposed > 0) {
      console.log('[UKit] Review with `ukit memory list --pending`, then `ukit memory approve <id>`.');
    }
    return;
  }

  if (subcommand === 'approve' || subcommand === 'reject') {
    const projectFlag = extractFlag(rest, '--project');
    const explicitProjectId = projectFlag.value;
    const candidateArgs = projectFlag.rest;
    const candidateId = candidateArgs.join(' ').trim();
    if (!candidateId) {
      throw new Error(`Missing candidate id. Usage: ukit memory ${subcommand} <candidateId> [--project <id>]`);
    }

    const projectId = explicitProjectId ?? (await detectProjectContext(projectRoot, { homeDir })).project.name;
    const resolved = await resolvePatternCandidate(
      projectRoot,
      projectId,
      candidateId,
      subcommand === 'approve' ? 'approve' : 'reject',
      { homeDir },
    );

    console.log(`[UKit] ${resolved.status === 'approved' ? 'Approved' : 'Rejected'} ${candidateId}.`);
    if (resolved.status === 'approved') await warnSharedName(projectRoot, homeDir);
    return;
  }

  if (subcommand === 'hygiene') {
    const explicitProjectId = extractFlag(rest, '--project').value;
    const projectId = explicitProjectId ?? (await detectProjectContext(projectRoot, { homeDir })).project.name;

    const result = await runProjectHygiene(projectRoot, projectId);
    console.log(`[UKit] Ran hygiene for project ${projectId}.`);
    console.log(`[UKit]   conventions=${result.conventions.length}, decisions=${result.decisions.length}, sessions=${result.sessions.length}`);
    return;
  }

  if (subcommand === 'search') {
    const taskFlag = extractFlag(rest, '--task');
    const query = taskFlag.rest.join(' ').trim();
    if (!query) {
      throw new Error('Missing query. Usage: ukit memory search <query>');
    }

    const projectContext = await detectProjectContext(projectRoot, { homeDir });
    const results = await search(query, 'all', 10, {
      projectRoot,
      // Stable registry id (M01-05) — never the display name. Null/ambiguous
      // is still passed through: policy denies repo-bound records rather than
      // silently widening to cross-repo results.
      projectId: projectContext.project.id ?? null,
      projectAliases: projectContext.project.aliases ?? [],
      homeDir,
      taskId: taskFlag.value ?? undefined,
    });
    if (results.length === 0) {
      await warnDamagedStore(projectRoot, homeDir);
      console.log('[UKit] No memory matches found.');
      return;
    }

    for (const result of results) {
      // FR-007: `<id> — <snippet> [<freshness≠fresh>] (<kind>:<locator>)` —
      // tag only when the resolved state is not fresh; citation only when the
      // hit carries one. Ids/locators/labels only — never meta or bodies.
      const snippet = result.snippet ?? result.summary;
      const tag = result.freshness && result.freshness.state !== 'fresh'
        ? ` [${result.freshness.state}]`
        : '';
      const cite = result.citation
        ? ` (${result.citation.kind}:${result.citation.locator})`
        : '';
      console.log(`${result.id} — ${snippet}${tag}${cite}`);
    }
    return;
  }

  if (subcommand === 'expand') {
    // V5-17: `--task <id>` keeps another task's task-scope record unreadable.
    const taskFlag = extractFlag(rest, '--task');
    const id = taskFlag.rest.join(' ').trim();
    if (!id) {
      throw new Error('Missing memory id. Usage: ukit memory expand <id>');
    }

    const projectContext = await detectProjectContext(projectRoot, { homeDir });
    const result = await expand(id, {
      projectRoot,
      projectId: projectContext.project.id ?? null,
      projectAliases: projectContext.project.aliases ?? [],
      homeDir,
      ...(taskFlag.value ? { taskId: taskFlag.value } : {}),
    });
    // FR-007: the hit block carries citation/freshness/reasons — provenance
    // surface only, never record meta. Legacy lane has no hit; its
    // fullContent is the pre-existing expansion surface.
    if (result.hit) {
      console.log(JSON.stringify(result.hit, null, 2));
    } else if (!result.fullContent) {
      // Nothing readable under this id (unknown, forgotten, or another project's): say so and fail,
      // without echoing the id back (a forgotten record's id must not reappear in output).
      console.error('[UKit] No memory item with that id is readable here. Find ids with `ukit memory list` or `ukit memory search <query>`.');
      process.exitCode = 1;
      return;
    } else {
      console.log(result.fullContent);
    }
    console.log(`relatedItems: ${(result.relatedItems ?? []).join(', ') || 'none'}`);
    return;
  }

  if (subcommand === 'recall') {
    const explain = rest.includes('--explain');
    const asJson = rest.includes('--json');
    // V5-17: `--task <id>` restricts task-scope records to that task.
    const taskFlag = extractFlag(rest, '--task');
    const taskId = taskFlag.value ?? undefined;
    const query = taskFlag.rest.filter((arg) => arg !== '--explain' && arg !== '--json').join(' ').trim();
    if (!query) {
      throw new Error('Missing task/query. Usage: ukit memory recall <task>');
    }

    const runtimeConfigInspection = await inspectRuntimeConfig(projectRoot, { homeDir });
    if (!runtimeConfigInspection.valid) {
      throw new Error('Runtime config is invalid. Run `ukit doctor` or rerun `ukit install`.');
    }

    const runtimeConfig = runtimeConfigInspection.config;
    if (!runtimeConfig.memory?.enabled || !runtimeConfig.memory?.progressiveRetrieval) {
      throw new Error('Memory recall is disabled in .ukit/storage/config.json.');
    }

    const projectContext = await detectProjectContext(projectRoot, { homeDir });
    if (explain) {
      const { diagnoseRecall, formatRecallDiagnosis } = await import('../../core/memory/recallDiagnose.js');
      const diag = await diagnoseRecall(query, {
        projectRoot, homeDir,
        projectId: projectContext.project.id ?? null,
        projectAliases: projectContext.project.aliases ?? [],
        taskId,
      });
      console.log(asJson ? JSON.stringify(diag, null, 2) : formatRecallDiagnosis(diag));
      return;
    }
    const injection = await getContextInjection(query, projectContext.project.id ?? null, {
      projectAliases: projectContext.project.aliases ?? [],
      projectRoot,
      maxTokens: runtimeConfig.memory.maxInjectionTokens,
      promptCache: Boolean(runtimeConfig.tokenPipeline?.promptCache),
      inputCompression: Boolean(runtimeConfig.tokenPipeline?.inputCompression),
      homeDir,
      taskId,
    });

    if (!injection) {
      await warnDamagedStore(projectRoot, homeDir);
      console.log('[UKit] No relevant memory context found.');
      return;
    }

    console.log(injection);
    return;
  }

  if (subcommand === 'promote') {
    await runMemoryPromote(projectRoot, homeDir, rest);
    return;
  }

  if (subcommand === 'episode') {
    await runMemoryEpisode(projectRoot, homeDir, rest);
    return;
  }

  if (subcommand === 'observe') { await (await import('../../core/memory/observations.js')).runObserve(projectRoot, rest); return; }

  if (subcommand === 'archive-episodes') {
    if (rest.includes('--restore')) {
      const r = await restoreArchivedEpisodes(projectRoot, { homeDir });
      console.log(`[UKit] archive-episodes --restore: status=${r.status} restored=${r.restored} archived-file=${r.archived}`);
      return;
    }
    const r = await archiveLegacyEpisodes(projectRoot, { dryRun: rest.includes('--dry-run'), homeDir });
    console.log(`[UKit] archive-episodes: status=${r.status} archived=${r.archived} remaining=${r.remaining}${r.backupDir ? ` backup=${r.backupDir}` : ''}${r.reason ? ` reason=${r.reason}` : ''}`);
    return;
  }

  if (subcommand === 'forget') {
    const memoryId = rest.join(' ').trim();
    if (!memoryId) {
      throw new Error('Missing memory id. Usage: ukit memory forget <id>');
    }

    const result = await forgetMemoryItem(projectRoot, memoryId, { homeDir });
    if (result.rejected) {
      printGuardRejection({ ...result.rejected, partial: result.removed });
      if (!result.removed) return;
      console.log('[UKit] The other records named by that id were forgotten.');
    }
    if (!result.removed) {
      throw new Error(`Memory item not found: ${memoryId}`);
    }
    // V5-17: forget archives the record(s); their cited notes in topic pages go with them. Legacy spellings
    // (`project:<id>`, `session:<id>`, `user`) resolve to v2 record ids, which are what pages cite.
    await scrubAndWarn(projectRoot, [memoryId, ...(result.ids || [])]);
    const covered = await loadRecords(projectRoot, { homeDir }).catch(() => []);
    await scrubLearnedBlock(projectRoot, [memoryId, ...(result.ids || [])], covered);

    console.log(`[UKit] Forgot ${memoryId}.`);
    reportShared(result.matches);
    return;
  }

  if (subcommand === 'purge') {
    const memoryId = rest.join(' ').trim();
    if (!memoryId) {
      throw new Error('Missing memory id. Usage: ukit memory purge <id>');
    }
    // FR-023/§9: purge removes the record, writes a tombstone, then sweeps
    // prompt-cache entries that embedded the purged record's text.
    const res = await mutateMemory(
      { kind: 'project', projectRoot, homeDir },
      { op: 'purge', payload: { id: memoryId } },
    );
    // An archived episode is not in the live store; its copy must go too. A
    // refused purge (disabled lane, corrupt store) leaves the archive alone.
    const archived = [];
    const purgedFromArchive = (res.status === 'ok' || res.status === 'not-found')
      && await purgeArchivedEpisode(projectRoot, memoryId, archived);
    const memoryRoot = buildRuntimePaths(projectRoot).memoryRoot;
    if (res.status === 'not-found' && purgedFromArchive) {
      console.log(`[UKit] Purged ${memoryId} from the episode archive.`);
      await warnKeptCopies([memoryRoot], archived);
      return;
    }
    const handled = handleMutationResult(res, {
      notFoundMessage: `Memory record not found: ${memoryId}`,
    });
    if (handled.status !== 'ok') return;
    // The typed id may be the stored spelling of an older id; notes, cache and MEMORY.md cite the record's own.
    const purgedIds = [...new Set([memoryId, ...res.matches.map((r) => r.id)])];
    await deletePromptCacheEntries(projectRoot, { selectedIds: purgedIds });
    // V5-17: a purged record's text must not survive as a cited note in docs/memory/topics.
    await scrubAndWarn(projectRoot, purgedIds);
    // A record this version cannot read is only known from the purge result.
    await scrubLearnedBlock(projectRoot, purgedIds, res.matches);
    for (const record of res.matches) {
      if (typeof record.text === 'string' && record.text) await purgeLegacyMirror(projectRoot, record);
    }
    await fs.rm(bm25IndexPath(projectRoot), { force: true });
    console.log(`[UKit] Purged ${memoryId} (tombstone recorded).`);
    reportShared(res.matches);
    await warnKeptCopies([memoryRoot], [...res.matches, ...archived]);
    return;
  }

  if (subcommand === 'export') {
    const data = await exportMemory(projectRoot, { homeDir, requireReadable: true });
    // FR-023/025: defense-in-depth redaction at the CLI boundary too —
    // store.js exportMemory already redacts, this catches any future lane.
    const { config } = await inspectRuntimeConfig(projectRoot, { homeDir });
    const { payload: safe } = redactWritePayload({ meta: data }, { config });
    console.log(JSON.stringify(safe.meta, null, 2));
    return;
  }



  throw new Error(`Unknown memory subcommand: ${subcommand}. Run "ukit memory help".`);
}

export function printMemoryHelp() {
  console.log('UKit Memory Commands');
  console.log('Usage: ukit memory <list|search|expand|recall|forget|purge|export|propose|approve|reject|learn|promote|episode|observe|archive-episodes|check|hygiene|backup|restore|doctor> [args]');
  console.log('');
  console.log('Subcommands:');
  console.log('  list               List memory items in shared .ukit/storage/memory');
  console.log('  list --pending     List pending pattern candidates awaiting approval');
  console.log('  search <query>     Search memory summaries and content (prints freshness tag + citation)');
  console.log('  expand <id>        Print the MemoryHit block (citation/freshness/reasons) + related ids');
  console.log('  recall <task>      Print a compact previous-context block for the current task (--explain [--json]: why each hit ranked)');
  console.log('  forget <id>        Archive one memory item by id');
  console.log('  purge <id>         Remove a v2 record + tombstone it, and sweep prompt-cache entries');
  console.log('  export             Print all memory as JSON');
  console.log('  propose "<text>" [--category <name>] [--project <id>]  Propose a project convention for human approval');
  console.log('  approve <id> [--project <id>]  Approve a pending pattern candidate into project conventions');
  console.log('  reject <id> [--project <id>]   Reject a pending pattern candidate');
  console.log('  learn [--apply|--dry-run] [--git] [--min <n>] [--project <id>]  Propose pending candidates from failure patterns, and with --git from files that keep needing fix commits (preview is the default; --apply writes)');
  console.log('  promote [--dry-run]   Render approved rules/procedures into the ## ukit-learned block in docs/MEMORY.md');
  console.log('  episode [--dry-run] [--session <id>|--start]  Write a session episode record from the exec-ledger');
  console.log('  topic build <dir>|list|show <dir>|check  Module pages under docs/memory/topics (generated skeleton; stale when the directory changed)');
  console.log('  observe [--min <n>] [--json]            Propose observations from repeated content-bearing episodes (proposals only; nothing is written)');
  console.log('  check [--json] [--file <rel>]           Check docs/MEMORY.md + memory.sources against the memory rules (core cap, size, secrets, near-duplicates, supersession); exit 1 on violations');
  console.log('  archive-episodes [--dry-run|--restore]  Move content-free legacy episodes to episodes-archive.json (backup first; --restore re-adds them)');
  console.log('  hygiene [--project <id>]  Run decision-conflict resolution + session archiving now');
  console.log('  backup [--out <dir>] [--user]  Snapshot v2 store(s) + sha256 manifest into a backup dir');
  console.log('  restore <dir> [--dry-run] [--user]  Restore store(s) from a backup dir (plan only with --dry-run); if it holds project and user, --user picks the user store');
  console.log('  doctor [--user]        Diagnose v2 store state + counts + quarantine (read-only)');
  console.log('  v2 <list|show|confirm|promote|stale|migrate>  Operate on the project v2 record store (migrate supports --dry-run plan output)');
  console.log('  --user [v2] <list|add|get|update|forget|purge|stats>  Operate on the user-level store at ~/.ukit/storage/memory/v2/records.json (purge requires --confirm)');
}

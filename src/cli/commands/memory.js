import {
  exportMemory,
  forgetMemoryItem,
  listMemoryItems,
  listPendingPatternCandidates,
  proposePatternCandidate,
  resolvePatternCandidate,
  runProjectHygiene,
} from '../../core/memory/store.js';
import {
  getRecord,
  loadRecords,
  queryRecords,
  stats as v2Stats,
  updateRecord,
} from '../../core/memory/storeV2.js';
import { runMigration } from '../../core/memory/migrate.js';
import { getContextInjection, search } from '../../core/memory/retrieval.js';
import { inspectRuntimeConfig } from '../../core/runtimeConfig.js';
import { buildRuntimePaths } from '../../core/runtimePaths.js';
import { pathExists } from '../../core/fileOps.js';
import { detectProjectContext } from '../../context/detectProjectContext.js';
import fs from 'node:fs/promises';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);

function extractFlag(args, flag) {
  const index = args.indexOf(flag);
  if (index < 0) return { value: null, rest: args };
  return {
    value: args[index + 1] ?? null,
    rest: [...args.slice(0, index), ...args.slice(index + 2)],
  };
}

async function listAllPendingPatternCandidates(projectRoot, runtimePaths) {
  // v2 mode: pending pattern candidates live as derived_fact records with
  // meta.legacyStatus === 'pending' (facade handles the conversion).
  // Respect memoryV2.enabled — without this check loadRecords would run the
  // lazy v1→v2 migration even when the whole v2 lane is disabled.
  let v2Enabled = true;
  try {
    const { config } = await inspectRuntimeConfig(projectRoot);
    if (config?.memoryV2?.enabled === false) v2Enabled = false;
  } catch {
    // unreadable config → default enabled
  }
  const records = v2Enabled ? await loadRecords(projectRoot) : [];
  if (records.length > 0) {
    const projectIds = new Set(records.map((r) => r.project_id).filter(Boolean));
    const results = [];
    for (const projectId of projectIds) {
      const pending = await listPendingPatternCandidates(projectRoot, projectId);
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
    const pending = await listPendingPatternCandidates(projectRoot, projectId);
    for (const candidate of pending) {
      results.push({ ...candidate, projectId });
    }
  }
  return results;
}

// ---- `ukit memory v2` ops (SPEC §11) ----

async function runMemoryV2(projectRoot, args) {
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
    const record = await getRecord(projectRoot, id);
    if (!record) {
      throw new Error(`Memory v2 record not found: ${id}`);
    }
    console.log(JSON.stringify(record, null, 2));
    return;
  }

  if (op === 'promote') {
    const id = rest.join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory v2 promote <id>');
    }
    const record = await getRecord(projectRoot, id);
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
    // Explicit approval only — no auto-promotion (SPEC §11,
    // memoryV2.promotion.episodeToRuleRequiresApproval).
    const updated = await updateRecord(projectRoot, id, {
      type: 'project_rule',
      scope: 'repo',
      provenance: `${record.provenance ?? 'manual'};promoted-from:${record.id}`,
    });
    console.log(`[UKit] Promoted ${updated.id} → project_rule.`);
    return;
  }

  if (op === 'stale') {
    const id = rest.join(' ').trim();
    if (!id) {
      throw new Error('Missing record id. Usage: ukit memory v2 stale <id>');
    }
    const updated = await updateRecord(projectRoot, id, { status: 'stale' });
    if (!updated) {
      throw new Error(`Memory v2 record not found: ${id}`);
    }
    console.log(`[UKit] Marked ${id} as stale.`);
    return;
  }

  if (op === 'migrate') {
    const dryRun = rest.includes('--dry-run');
    const result = await runMigration(projectRoot, { dryRun });
    if (dryRun) {
      console.log(`[UKit] Dry-run: would migrate ${result.migrated} record(s), skip ${result.skipped}.`);
      return;
    }
    if (result.migrated === 0) {
      console.log('[UKit] Nothing to migrate (marker present or no legacy memory).');
      return;
    }
    console.log(`[UKit] Migrated ${result.migrated} record(s) to v2.`);
    console.log(`[UKit] Backup: ${result.backupDir ?? 'none'} — marker: ${result.markerPath}`);
    const stats = await v2Stats(projectRoot);
    console.log(`[UKit] v2 store: ${stats.total} record(s) — ${JSON.stringify(stats.byType)}`);
    return;
  }

  throw new Error(`Unknown memory v2 op: ${op}. Expected list|show|promote|stale|migrate.`);
}

export async function runMemory({ projectRoot, argv = [] }) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  if (!(await pathExists(runtimePaths.runtimeRoot))) {
    throw new Error('Shared UKit runtime not found. Run `ukit install` first.');
  }

  const [subcommandRaw, ...rest] = argv;
  const subcommand = (subcommandRaw ?? 'list').toLowerCase();

  if (HELP_FLAGS.has(subcommand)) {
    printMemoryHelp();
    return;
  }

  if (subcommand === 'v2') {
    await runMemoryV2(projectRoot, rest);
    return;
  }

  if (subcommand === 'list') {
    if (rest.includes('--pending')) {
      const pending = await listAllPendingPatternCandidates(projectRoot, runtimePaths);
      if (pending.length === 0) {
        console.log('[UKit] No pending pattern candidates.');
        return;
      }

      for (const candidate of pending) {
        console.log(`${candidate.id} [${candidate.projectId}] — ${candidate.text}`);
      }
      return;
    }

    const items = await listMemoryItems(projectRoot);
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

    const projectId = projectFlag.value ?? (await detectProjectContext(projectRoot)).project.name;
    const candidate = await proposePatternCandidate(projectRoot, projectId, {
      text,
      category: categoryFlag.value,
      detectedFrom: 'cli',
    });

    console.log(`[UKit] Proposed ${candidate.id} (${candidate.status}) for project ${projectId}.`);
    console.log('[UKit] Review with `ukit memory list --pending`, then `ukit memory approve <id>`.');
    return;
  }

  if (subcommand === 'learn') {
    const applyFlag = rest.includes('--apply');
    const knownFlags = new Set(['--apply']);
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
    const projectId = projectFlag.value ?? (await detectProjectContext(projectRoot)).project.name;

    const { proposeFromPatterns } = await import('../../learning/patternProposals.js');
    const result = await proposeFromPatterns(projectRoot, projectId, {
      minCount,
      dryRun: !applyFlag,
    });
    if (result.error) {
      console.log(`[UKit] memory learn: ${result.error}`);
    }

    if (!applyFlag) {
      console.log(`[UKit] memory learn (dry-run) — ${result.patternsScanned} pattern(s) scanned, ${result.eligible} eligible.`);
      for (const entry of result.proposed) {
        console.log(`  [${entry.status}] ${entry.signature} — ${entry.text}`);
      }
      console.log('[UKit] Run `ukit memory learn --apply` to write pending candidates.');
      return;
    }

    const proposed = result.proposed.filter((p) => p.status === 'proposed').length;
    const duplicates = result.proposed.filter((p) => p.status === 'duplicate').length;
    const skipped = result.proposed.filter((p) => p.status === 'skipped').length;
    for (const entry of result.proposed) {
      console.log(`  [${entry.status}] ${entry.signature} — ${entry.text}`);
    }
    console.log(`[UKit] memory learn: proposed ${proposed}, duplicate ${duplicates}, skipped ${skipped} for project ${projectId}.`);
    if (proposed > 0) {
      console.log('[UKit] Review with `ukit memory list --pending`, then `ukit memory approve <id>`.');
    }
    return;
  }

  if (subcommand === 'approve' || subcommand === 'reject') {
    const projectFlagIndex = rest.indexOf('--project');
    const explicitProjectId = projectFlagIndex >= 0 ? rest[projectFlagIndex + 1] : null;
    const candidateArgs = projectFlagIndex >= 0
      ? [...rest.slice(0, projectFlagIndex), ...rest.slice(projectFlagIndex + 2)]
      : rest;
    const candidateId = candidateArgs.join(' ').trim();
    if (!candidateId) {
      throw new Error(`Missing candidate id. Usage: ukit memory ${subcommand} <candidateId> [--project <id>]`);
    }

    const projectId = explicitProjectId ?? (await detectProjectContext(projectRoot)).project.name;
    const resolved = await resolvePatternCandidate(
      projectRoot,
      projectId,
      candidateId,
      subcommand === 'approve' ? 'approve' : 'reject',
    );

    console.log(`[UKit] ${resolved.status === 'approved' ? 'Approved' : 'Rejected'} ${candidateId}.`);
    return;
  }

  if (subcommand === 'hygiene') {
    const projectFlagIndex = rest.indexOf('--project');
    const explicitProjectId = projectFlagIndex >= 0 ? rest[projectFlagIndex + 1] : null;
    const projectId = explicitProjectId ?? (await detectProjectContext(projectRoot)).project.name;

    const result = await runProjectHygiene(projectRoot, projectId);
    console.log(`[UKit] Ran hygiene for project ${projectId}.`);
    console.log(`[UKit]   conventions=${result.conventions.length}, decisions=${result.decisions.length}, sessions=${result.sessions.length}`);
    return;
  }

  if (subcommand === 'search') {
    const query = rest.join(' ').trim();
    if (!query) {
      throw new Error('Missing query. Usage: ukit memory search <query>');
    }

    const results = await search(query, 'all', 10, { projectRoot });
    if (results.length === 0) {
      console.log('[UKit] No memory matches found.');
      return;
    }

    for (const result of results) {
      console.log(`${result.id} — ${result.summary}`);
    }
    return;
  }

  if (subcommand === 'recall') {
    const query = rest.join(' ').trim();
    if (!query) {
      throw new Error('Missing task/query. Usage: ukit memory recall <task>');
    }

    const runtimeConfigInspection = await inspectRuntimeConfig(projectRoot);
    if (!runtimeConfigInspection.valid) {
      throw new Error('Runtime config is invalid. Run `ukit doctor` or rerun `ukit install`.');
    }

    const runtimeConfig = runtimeConfigInspection.config;
    if (!runtimeConfig.memory?.enabled || !runtimeConfig.memory?.progressiveRetrieval) {
      throw new Error('Memory recall is disabled in .ukit/storage/config.json.');
    }

    const projectContext = await detectProjectContext(projectRoot);
    const injection = await getContextInjection(query, projectContext.project.name, {
      projectRoot,
      maxTokens: runtimeConfig.memory.maxInjectionTokens,
      promptCache: Boolean(runtimeConfig.tokenPipeline?.promptCache),
      inputCompression: Boolean(runtimeConfig.tokenPipeline?.inputCompression),
    });

    if (!injection) {
      console.log('[UKit] No relevant memory context found.');
      return;
    }

    console.log(injection);
    return;
  }

  if (subcommand === 'forget') {
    const memoryId = rest.join(' ').trim();
    if (!memoryId) {
      throw new Error('Missing memory id. Usage: ukit memory forget <id>');
    }

    const result = await forgetMemoryItem(projectRoot, memoryId);
    if (!result.removed) {
      throw new Error(`Memory item not found: ${memoryId}`);
    }

    console.log(`[UKit] Forgot ${memoryId}.`);
    return;
  }

  if (subcommand === 'export') {
    const data = await exportMemory(projectRoot);
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  throw new Error(`Unknown memory subcommand: ${subcommand}. Run "ukit memory help".`);
}

export function printMemoryHelp() {
  console.log('UKit Memory Commands');
  console.log('Usage: ukit memory <list|search|recall|forget|export|propose|approve|reject|learn|hygiene> [args]');
  console.log('');
  console.log('Subcommands:');
  console.log('  list               List memory items in shared .ukit/storage/memory');
  console.log('  list --pending     List pending pattern candidates awaiting approval');
  console.log('  search <query>     Search memory summaries and content');
  console.log('  recall <task>      Print a compact previous-context block for the current task');
  console.log('  forget <id>        Remove one memory item by id');
  console.log('  export             Print all memory as JSON');
  console.log('  propose "<text>" [--category <name>] [--project <id>]  Propose a project convention for human approval');
  console.log('  approve <id> [--project <id>]  Approve a pending pattern candidate into project conventions');
  console.log('  reject <id> [--project <id>]   Reject a pending pattern candidate');
  console.log('  learn [--apply] [--min <n>] [--project <id>]  Propose pending candidates from mined failure patterns (dry-run by default)');
  console.log('  hygiene [--project <id>]  Run decision-conflict resolution + session archiving now');
}

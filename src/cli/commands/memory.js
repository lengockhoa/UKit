import {
  exportMemory,
  forgetMemoryItem,
  listMemoryItems,
  listPendingPatternCandidates,
  proposePatternCandidate,
  resolvePatternCandidate,
  runProjectHygiene,
} from '../../core/memory/store.js';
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
  console.log('Usage: ukit memory <list|search|recall|forget|export|propose|approve|reject|hygiene> [args]');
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
  console.log('  hygiene [--project <id>]  Run decision-conflict resolution + session archiving now');
}

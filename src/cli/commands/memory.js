import {
  exportMemory,
  forgetMemoryItem,
  listMemoryItems,
} from '../../core/memory/store.js';
import { getContextInjection, search } from '../../core/memory/retrieval.js';
import { inspectRuntimeConfig } from '../../core/runtimeConfig.js';
import { buildRuntimePaths } from '../../core/runtimePaths.js';
import { pathExists } from '../../core/fileOps.js';
import { detectProjectContext } from '../../context/detectProjectContext.js';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);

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
  console.log('Usage: ukit memory <list|search|recall|forget|export> [args]');
  console.log('');
  console.log('Subcommands:');
  console.log('  list               List memory items in shared .ukit/storage/memory');
  console.log('  search <query>     Search memory summaries and content');
  console.log('  recall <task>      Print a compact previous-context block for the current task');
  console.log('  forget <id>        Remove one memory item by id');
  console.log('  export             Print all memory as JSON');
}

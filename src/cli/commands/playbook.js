import os from 'node:os';
import path from 'node:path';

import { listPlaybooks, resolvePlaybook } from '../../core/userPlaybooks.js';
import { loadRegistry } from '../../index/playbookRegistry.js';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);

export function printPlaybookHelp() {
  console.log('UKit Playbook Commands');
  console.log('Usage: ukit playbook <list|show> [args]');
  console.log('');
  console.log('Subcommands:');
  console.log('  list               List resolved playbooks (id | source | lanes)');
  console.log('  show <id>          Print the resolved playbook body and its source level');
  console.log('');
  console.log('Resolution precedence: project (.ukit/playbooks) > user (~/.ukit/playbooks) > builtin.');
}

export async function runPlaybook({ projectRoot, homeDir, argv = [], builtins, builtinDir } = {}) {
  const [subcommandRaw, ...rest] = argv;
  const subcommand = (subcommandRaw ?? 'list').toLowerCase();

  if (HELP_FLAGS.has(subcommand)) {
    printPlaybookHelp();
    return;
  }

  if (subcommand === 'list') {
    if (rest.length > 0) throw new Error(`Unknown argument(s): ${rest.join(', ')}. Run ukit playbook --help for usage.`);
    const rows = await listPlaybooks({ projectRoot, homeDir, builtins, builtinDir });
    if (rows.length === 0) {
      console.log('No playbooks found (built-ins: bug-fix, feature-implementation)');
      return;
    }
    console.log('id | source | lanes');
    for (const row of rows) {
      console.log(`${row.id} | ${row.source} | ${row.lanes.join(', ') || '-'}`);
    }
    return;
  }

  if (subcommand === 'show') {
    const id = rest[0];
    if (!id) {
      throw new Error('Missing playbook id. Usage: ukit playbook show <id>');
    }
    const playbook = await resolvePlaybook(id, { projectRoot, homeDir, builtins, builtinDir });
    if (playbook === null) {
      throw new Error(`Unknown playbook: ${id}`);
    }
    console.log(`source: ${playbook.source}`);
    // V5-06: routing (Claude/omp hook and Codex route-task) delivers the registry record, which requires `id:` + `lanes:`;
    // name the file routing actually uses and any same-id file it skips, so `show` never claims a rule routing ignores.
    for (const line of await routingLines(id, { projectRoot, homeDir, builtinDir })) console.log(line);
    console.log(playbook.body);
    return;
  }

  throw new Error(`Unknown playbook subcommand: ${subcommand}. Run ukit playbook --help for usage.`);
}

async function routingLines(id, { projectRoot, homeDir, builtinDir }) {
  try {
    // loadRegistry reads an undefined homeDir as null (no user tier); routing passes os.homedir(), so does this.
    const records = await loadRegistry({ projectRoot: projectRoot || null, homeDir: homeDir ?? os.homedir(), builtinDir: builtinDir ?? null });
    const used = records.find((r) => r.frontmatterValid && r.playbookId === id);
    const lines = [used ? `routing: ${used.source} (${used.file})` : `routing: none (no ${id}.md with id and lanes frontmatter; prompts are not routed to it)`];
    for (const r of records) {
      if (!r.frontmatterValid && path.basename(r.file, '.md') === id) lines.push(`skipped by routing: ${r.file} (${r.reason}: id and lanes are required)`);
    }
    return lines;
  } catch (e) {
    return [`routing: unknown (registry unreadable: ${String(e?.message || e).slice(0, 80)})`];
  }
}

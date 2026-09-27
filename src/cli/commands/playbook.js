import { listPlaybooks, resolvePlaybook } from '../../core/userPlaybooks.js';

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
    console.log(playbook.body);
    return;
  }

  throw new Error(`Unknown playbook subcommand: ${subcommand}. Run ukit playbook --help for usage.`);
}

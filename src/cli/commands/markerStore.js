import { migrateMarkerStore } from '../../core/markerStoreMigration.js';

export async function runMarkerStore({ projectRoot, argv = [] }) {
  const [subcommand, ...flags] = argv;
  if (!argv.includes('--help') && !argv.includes('-h') && subcommand !== undefined) {
    const unknown = subcommand === 'migrate' ? flags.filter((a) => a !== '--apply' && a !== '--writers-stopped') : [subcommand];
    if (unknown.length > 0) throw new Error(`Unknown argument(s): ${unknown.join(', ')}. Run \`ukit marker-store --help\` for usage.`);
  }
  if (subcommand !== 'migrate' || argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit marker-store migrate [--apply --writers-stopped]');
    console.log('');
    console.log('Plan (default) or apply the OMP bridge UNKNOWN marker-store migration. Apply needs --writers-stopped');
    console.log('(you closed every OMP/bridge session of this project); UKit verifies, refuses when unverifiable,');
    console.log('never kills processes and keeps the original store in a quarantine directory.');
    return;
  }
  const result = await migrateMarkerStore({ projectRoot, apply: argv.includes('--apply'), attestWritersStopped: argv.includes('--writers-stopped') });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 2;
}

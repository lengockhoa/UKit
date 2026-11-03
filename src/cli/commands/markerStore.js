import { migrateMarkerStore } from '../../core/markerStoreMigration.js';

export async function runMarkerStore({ projectRoot, argv = [] }) {
  if (argv[0] !== 'migrate' || argv.includes('--help')) {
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

import { runInstall } from './commands/install.js';
import { runDiff } from './commands/diff.js';
import { runDoctor } from './commands/doctor.js';
import { runRestore } from './commands/restore.js';
import { runUninstall } from './commands/uninstall.js';

function normalizeCommand(rawCommand) {
  if (!rawCommand) {
    return 'install';
  }

  return rawCommand.toLowerCase();
}

export async function runCli({ argv, packageRoot, projectRoot, packageVersion }) {
  const command = normalizeCommand(argv[0]);

  if (command === 'install') {
    await runInstall({ packageRoot, projectRoot, packageVersion, argv: argv.slice(1) });
    return;
  }

  if (command === 'diff') {
    await runDiff({ packageRoot, projectRoot, packageVersion });
    return;
  }

  if (command === 'doctor') {
    await runDoctor({ packageRoot, projectRoot });
    return;
  }

  if (command === 'restore') {
    await runRestore({ packageRoot, projectRoot, backupId: argv[1] });
    return;
  }

  if (command === 'uninstall') {
    await runUninstall({ projectRoot });
    return;
  }

  if (command === 'version' || command === '--version' || command === '-v') {
    console.log(`ukit ${packageVersion}`);
    return;
  }

  if (command === 'help' || command === '--help' || command === '-h') {
    console.log('UKit CLI');
    console.log('Usage: ukit [command] [args]');
    console.log('Commands:');
    console.log('  install (default)  Install/update UKit assets');
    console.log('  diff               Preview install actions without writing');
    console.log('  doctor             Validate manifest, stack, and UKit state');
    console.log('  restore [backupId] Restore latest or specified backup snapshot');
    console.log('  uninstall          Remove UKit-managed assets');
    console.log('  version            Show UKit version');
    return;
  }

  throw new Error(`Unknown command: ${command}. Run ukit help for usage.`);
}

import { runInstall } from './commands/install.js';
import { runDiff } from './commands/diff.js';
import { runDoctor } from './commands/doctor.js';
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
    await runDiff({ packageRoot, projectRoot, packageVersion, argv: argv.slice(1) });
    return;
  }

  if (command === 'doctor') {
    await runDoctor({ packageRoot, projectRoot });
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
    console.log('Usage: ukit [command] [options]');
    console.log('');
    console.log('Commands:');
    console.log('  install (default)  Install/update UKit assets into the current project');
    console.log('  diff               Preview install actions without writing any files');
    console.log('  doctor             Validate manifest, stack, docs, and UKit state');
    console.log('  uninstall          Remove all UKit-managed assets');
    console.log('  version            Show UKit version');
    console.log('');
    console.log('Options (install / diff):');
    console.log('  --tools=<list>     Comma-separated adapters to enable (default: all)');
    console.log('                     Values: claude, antigravity, codex');
    console.log('                     Example: ukit install --tools=claude,codex');
    console.log('                     Use --tools=none to disable all optional adapters');
    return;
  }

  throw new Error(`Unknown command: ${command}. Run ukit help for usage.`);
}

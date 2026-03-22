import { runInstall } from './commands/install.js';
import { runDiff } from './commands/diff.js';
import { runDoctor } from './commands/doctor.js';
import { runUninstall } from './commands/uninstall.js';

export async function runCli({ argv, packageRoot, projectRoot, packageVersion }) {
  // If argv[0] is missing or starts with -- it is a flag, not a command name.
  // Treat as the default `install` command so `ukit --tools=none` works correctly.
  const isDefaultCommand = !argv[0] || argv[0].startsWith('--');
  const command = isDefaultCommand ? 'install' : argv[0].toLowerCase();
  const commandArgv = isDefaultCommand ? argv : argv.slice(1);

  if (command === 'install') {
    await runInstall({ packageRoot, projectRoot, packageVersion, argv: commandArgv });
    return;
  }

  if (command === 'diff') {
    await runDiff({ packageRoot, projectRoot, packageVersion, argv: commandArgv });
    return;
  }

  if (command === 'doctor') {
    await runDoctor({ packageRoot, projectRoot });
    return;
  }

  if (command === 'uninstall') {
    await runUninstall({ projectRoot, argv: commandArgv });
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
    console.log('');
    console.log('Options (uninstall):');
    console.log('  --dry-run          Preview what would be removed without deleting anything');
    return;
  }

  throw new Error(`Unknown command: ${command}. Run ukit help for usage.`);
}

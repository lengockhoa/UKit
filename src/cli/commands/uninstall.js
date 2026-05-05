import path from 'node:path';
import { uninstallUkit } from '../../core/uninstall.js';

const KNOWN_UNINSTALL_FLAGS = new Set(['--dry-run', '--help', '-h']);

export async function runUninstall({ projectRoot, argv = [] }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit uninstall [options]');
    console.log('');
    console.log('Remove all UKit-managed assets from the current project.');
    console.log('');
    console.log('Options:');
    console.log('  --dry-run   Preview what would be removed without deleting anything');
    console.log('  --help, -h  Show this help message');
    return;
  }

  const unknownFlags = argv.filter((a) => a.startsWith('-') && !KNOWN_UNINSTALL_FLAGS.has(a));
  if (unknownFlags.length > 0) {
    throw new Error(
      `Unknown option(s): ${unknownFlags.join(', ')}. Run \`ukit uninstall --help\` for usage.`,
    );
  }

  const positionalArgs = argv.filter((a) => !a.startsWith('-'));
  if (positionalArgs.length > 0) {
    throw new Error(
      `Unexpected argument(s): ${positionalArgs.join(', ')}. Run \`ukit uninstall --help\` for usage.`,
    );
  }

  const dryRun = argv.includes('--dry-run');
  const result = await uninstallUkit({ projectRoot, dryRun });

  if (!result.wasInstalled) {
    console.log('[UKit] UKit does not appear to be installed in this project. Nothing to remove.');
    return;
  }

  if (dryRun) {
    console.log('[UKit] Dry-run: the following paths would be removed:');
    for (const p of result.wouldRemove) {
      console.log(`  - ${path.relative(projectRoot, p)}`);
    }
    console.log(`[UKit] Would remove ${result.wouldRemove.length} path(s). Run without --dry-run to actually uninstall.`);
    return;
  }

  console.log(`[UKit] Uninstall complete. Removed ${result.removed}/${result.attempted} managed paths.`);
  console.log('[UKit] Note: docs/PROJECT.md, docs/MEMORY.md, docs/STATUS.md, docs/TASKS.md, docs/WORKLOG.md contain user content and were preserved. Delete manually if needed.');
}

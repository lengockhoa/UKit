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

  if (!result.wasInstalled && result.interrupted) {
    console.log(`[UKit] An install was interrupted (phase: ${result.interrupted.phase}) before it recorded its files, so nothing was removed. Run \`ukit install\` to finish it, then \`ukit uninstall\`.`);
    process.exitCode = 1;
    return;
  }

  if (!result.wasInstalled) {
    console.log('[UKit] UKit does not appear to be installed in this project. Nothing to remove.');
    return;
  }

  const reportKept = (verb) => {
    for (const p of [...(result.preservedOwnerEdited ?? []), ...(result.preservedSidecars ?? [])]) {
      console.log(`[UKit] ${verb} (has your content): ${path.relative(projectRoot, p)}`);
    }
  };

  if (dryRun) {
    console.log('[UKit] Dry-run: the following paths would be removed:');
    for (const p of result.wouldRemove) {
      console.log(`  - ${path.relative(projectRoot, p)}`);
    }
    for (const p of result.preservedPaths ?? []) {
      console.log(`[UKit] Preserved ${path.basename(p)}.`);
    }
    if (result.wouldBackup && (result.backupPaths ?? []).length > 0) {
      console.log(`[UKit] Would back up to ${path.basename(result.backupPaths[0])}.`);
    }
    for (const warning of result.backupWarnings ?? []) {
      console.log(warning);
    }
    for (const p of result.restoredOriginals ?? []) {
      console.log(`[UKit] Would put back your own file from before install: ${path.relative(projectRoot, p)}`);
    }
    reportKept('Would keep');
    console.log(`[UKit] Would remove ${result.wouldRemove.length} path(s). Run without --dry-run to actually uninstall.`);
    return;
  }

  for (const p of result.preservedPaths ?? []) {
    console.log(`[UKit] Preserved ${path.basename(p)}.`);
  }
  for (const p of result.backupPaths ?? []) {
    console.log(`[UKit] Backup: ${path.basename(p)}`);
  }
  for (const warning of result.backupWarnings ?? []) {
    console.log(warning);
  }
  for (const p of result.restoredOriginals ?? []) {
    console.log(`[UKit] Put back your own file from before install: ${path.relative(projectRoot, p)}`);
  }
  reportKept('Kept');
  console.log(`[UKit] Uninstall complete. Removed ${result.removed}/${result.attempted} managed paths.`);
  console.log('[UKit] Note: docs/PROJECT.md, docs/MEMORY.md, docs/AI_HANDOFF/, docs/WORKLOG.md contain user content and were preserved. Delete manually if needed.');
}

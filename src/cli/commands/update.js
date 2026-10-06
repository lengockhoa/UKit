import { updateUkit, runInstallAfterUpdate, readInstalledGlobalVersion, UKIT_PACKAGE_NAME } from '../../core/update.js';

const KNOWN_UPDATE_FLAGS = new Set(['--help', '-h', '--no-install']);

export async function runUpdate({ packageVersion, argv = [], cwd = process.cwd() }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit update [--no-install]');
    console.log('');
    console.log('Upgrade the globally installed UKit CLI, then refresh the current project.');
    console.log(`Equivalent to: npm install -g ${UKIT_PACKAGE_NAME} && ukit install`);
    console.log('');
    console.log('  --no-install   Only upgrade the CLI; do not refresh the current project.');
    return;
  }

  const unknownFlags = argv.filter((a) => a.startsWith('-') && !KNOWN_UPDATE_FLAGS.has(a));
  if (unknownFlags.length > 0) {
    throw new Error(
      `Unknown option(s): ${unknownFlags.join(', ')}. Run \`ukit update --help\` for usage.`,
    );
  }

  const positionalArgs = argv.filter((a) => !a.startsWith('-'));
  if (positionalArgs.length > 0) {
    throw new Error(
      `Unexpected argument(s): ${positionalArgs.join(', ')}. Run \`ukit update --help\` for usage.`,
    );
  }

  console.log(`[UKit] Version before update: ${packageVersion}`);
  console.log(`[UKit] Running: npm install -g ${UKIT_PACKAGE_NAME}`);

  updateUkit();

  // This process still runs the OLD code, so report the version the update actually
  // installed (read from disk), never the stale `packageVersion`.
  const installedVersion = readInstalledGlobalVersion();
  const versionLine = installedVersion
    ? installedVersion === packageVersion
      ? `[UKit] Installed version: ${installedVersion} (already the latest)`
      : `[UKit] Updated: ${packageVersion} -> ${installedVersion}`
    : '[UKit] Updated (could not read the new version — run `ukit --version`)';
  console.log(versionLine);

  if (argv.includes('--no-install')) {
    console.log(`[UKit] Update complete${installedVersion ? ` — UKit ${installedVersion}` : ''}. Skipped project refresh (--no-install).`);
    return;
  }

  console.log('[UKit] Refreshing this project: ukit install');
  const { ran, reason } = runInstallAfterUpdate({ projectRoot: cwd });

  if (ran) {
    console.log(`[UKit] Update complete — UKit ${installedVersion ?? 'latest'} installed and project refreshed.`);
    return;
  }

  // Never report an install that did not happen. Each case gets the actionable next step.
  if (reason === 'not-a-ukit-project') {
    console.log('[UKit] Update complete. No UKit files here, so nothing was refreshed.');
    console.log('[UKit] Run `ukit install` inside a project to set it up.');
    return;
  }
  if (reason === 'global-root-query-timeout') {
    console.log('[UKit] Update complete, but locating the upgraded CLI timed out.');
    console.log('[UKit] `npm root -g` did not answer within 15s — check for a wedged npm/network, then run `ukit install` to refresh this project.');
    return;
  }
  if (reason === 'global-bin-not-found') {
    console.log('[UKit] Update complete, but the upgraded CLI could not be located.');
    console.log('[UKit] Run `ukit install` to refresh this project.');
    return;
  }
  console.log(`[UKit] CLI upgraded, but the project refresh did not finish (${reason}).`);
  console.log('[UKit] Run `ukit install` to retry.');
}

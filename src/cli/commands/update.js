import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { preflightUpdate, createUpdateSnapshot, pruneUpdateSnapshots, restoreUpdateSnapshot } from '../../core/updateSafety.js';
import { updateUkit, runInstallAfterUpdate, runAdvisorRefreshAfterUpdate, readInstalledGlobalVersion, verifyInstalledPackage, isGlobalUkitLinked, isPublishedVersion, rollbackGlobalPackage, UKIT_PACKAGE_NAME } from '../../core/update.js';
import { hasUkitInstalled } from '../../core/installedMarkers.js';
import { recordGlobalRollback } from '../../core/installJournal.js';

const KNOWN_UPDATE_FLAGS = new Set(['--help', '-h', '--no-install']);

const INSTALL_FAILURE = /^install-(failed|exited)/;

export async function runUpdate({ packageVersion, argv = [], cwd = process.cwd(), safety = { preflightUpdate, createUpdateSnapshot, pruneUpdateSnapshots, restoreUpdateSnapshot, refreshAdvisor: runAdvisorRefreshAfterUpdate, verifyInstalledPackage, isGlobalUkitLinked, isPublishedVersion, rollbackGlobalPackage, recordGlobalRollback } }) {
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

  // F5: preflight + project snapshot BEFORE anything changes. A failed preflight aborts
  // with nothing modified; the snapshot is what makes a failed project refresh recoverable.
  const refreshWanted = !argv.includes('--no-install') && hasUkitInstalled(cwd);
  let snapshot = null;
  if (refreshWanted) {
    const pre = await safety.preflightUpdate({ projectRoot: cwd });
    if (!pre.ok) {
      console.log('[UKit] Update NOT started — preflight failed, nothing was changed:');
      for (const problem of pre.problems) console.log(`  - ${problem}`);
      process.exitCode = 1;
      return;
    }
    try {
      snapshot = await safety.createUpdateSnapshot({ projectRoot: cwd, previousGlobalVersion: packageVersion, prune: false });
      console.log(`[UKit] Project snapshot saved: ${path.relative(cwd, snapshot.dir) || snapshot.dir}`);
    } catch (error) {
      console.log(`[UKit] Update NOT started — could not snapshot the project (${error.message}). Nothing was changed.`);
      process.exitCode = 1;
      return;
    }
  }

  // Nothing in the project changed yet, so the snapshot recovers nothing: kept, a few retries would push out
  // the one a failed restore still needs.
  const dropSnapshot = async () => {
    if (snapshot) await fs.rm(snapshot.dir, { recursive: true, force: true }).catch(() => {});
  };

  console.log(`[UKit] Running: npm install -g ${UKIT_PACKAGE_NAME}`);

  try {
    updateUkit();
  } catch (error) {
    await dropSnapshot();
    console.log(`[UKit] npm update failed: ${error.message}`);
    console.log('[UKit] The project was not touched. The global package may be partially installed — run `ukit --version` to check, then retry `ukit update`.');
    process.exitCode = 1;
    return;
  }

  // This process still runs the OLD code, so report the version the update actually
  // installed (read from disk), never the stale `packageVersion`.
  const installedVersion = readInstalledGlobalVersion();
  const versionLine = installedVersion
    ? installedVersion === packageVersion
      ? `[UKit] Installed version: ${installedVersion} (already the latest)`
      : `[UKit] Updated: ${packageVersion} -> ${installedVersion}`
    : '[UKit] Updated (could not read the new version — run `ukit --version`)';
  console.log(versionLine);

  // Provenance: verify the installed package against registry metadata BEFORE any new code runs.
  // A mismatch stops here; an unreachable registry only warns so offline updates keep working.
  const verification = safety.verifyInstalledPackage?.();
  if (verification?.status === 'mismatch') {
    await dropSnapshot();
    console.log('[UKit] Update ABORTED — the installed package does not match the registry metadata:');
    for (const problem of verification.problems) console.log(`  - ${problem}`);
    console.log('[UKit] The project refresh was NOT run with the new code. Check your registry/proxy, then reinstall: npm install -g ' + UKIT_PACKAGE_NAME + (installedVersion ? ` (installed: ${installedVersion})` : ''));
    process.exitCode = 1;
    return;
  }
  // Only now does the new snapshot push out an old one: an update that stopped above took nothing with it.
  if (snapshot) await safety.pruneUpdateSnapshots?.(cwd, snapshot.dir);
  if (verification?.status === 'unverifiable') {
    for (const note of verification.notes) console.log(`[UKit] Warning: ${note}`);
  }

  if (argv.includes('--no-install')) {
    safety.refreshAdvisor?.();
    console.log(`[UKit] Update complete${installedVersion ? ` — UKit ${installedVersion}` : ''}. Skipped project refresh (--no-install).`);
    return;
  }

  console.log('[UKit] Refreshing this project: ukit install');
  const { ran, reason } = runInstallAfterUpdate({ projectRoot: cwd, operationId: `update-${randomUUID().slice(0, 13)}` });

  if (ran) {
    console.log(`[UKit] Update complete — UKit ${installedVersion ?? 'latest'} installed and project refreshed.`);
    return;
  }

  // Never report an install that did not happen. Each case gets the actionable next step.
  if (reason === 'not-a-ukit-project') {
    safety.refreshAdvisor?.();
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
  // Another live install owns the project files: this run changed none of them, so restoring the snapshot
  // here would undo that other run's work.
  if (reason === 'install-busy') {
    console.log('[UKit] CLI upgraded. The project refresh did not start because another install/update of this project is still running.');
    console.log('[UKit] When it finishes, run `ukit install` to make sure this project is on the new version.');
    process.exitCode = 1;
    return;
  }
  // Roll the global CLI back to the previous version when that is safe: previous version known and
  // published, not a dev/linked install, and the version actually changed.
  async function rollbackGlobal() {
    if (!installedVersion || installedVersion === packageVersion) return false;
    if (safety.isGlobalUkitLinked?.()) {
      console.log('[UKit] Global CLI looks linked/dev (symlinked) — skipping automatic global rollback.');
      return false;
    }
    if (!safety.isPublishedVersion?.(packageVersion)) {
      console.log(`[UKit] Previous version ${packageVersion} is not a known published release — skipping automatic global rollback.`);
      return false;
    }
    console.log(`[UKit] Rolling the GLOBAL package back: npm install -g ${UKIT_PACKAGE_NAME}@${packageVersion}`);
    const rb = safety.rollbackGlobalPackage(packageVersion);
    await safety.recordGlobalRollback?.(path.join(cwd, '.claude', 'ukit', '.ukit', 'install.json'), { from: installedVersion, to: packageVersion, ok: rb.ok, reason: rb.reason });
    if (rb.ok) {
      console.log(`[UKit] Global CLI rolled back to ${packageVersion}; project files restored. Nothing is half-updated.`);
      return true;
    }
    console.log(`[UKit] Global rollback failed (${rb.reason}).`);
    return false;
  }
  console.log(`[UKit] CLI upgraded, but the project refresh did not finish (${reason}).`);
  process.exitCode = 1;
  if (snapshot && INSTALL_FAILURE.test(reason || '')) {
    let result;
    try {
      result = await safety.restoreUpdateSnapshot({ projectRoot: cwd, snapshotDir: snapshot.dir });
    } catch (error) {
      result = { ok: false, failures: [error.message], mismatches: [] };
    }
    if (result.ok) {
      console.log(`[UKit] PROJECT files restored from the snapshot and verified (${result.restored} files).`);
      if (result.remaining?.length) {
        console.log(`[UKit] Left in place: ${result.remaining.length} new path(s) the failed refresh added that could not be proven unchanged — check and remove them yourself:`);
        for (const item of result.remaining) console.log(`  - ${item}`);
      }
    } else {
      console.log('[UKit] PROJECT restore was incomplete — snapshot kept for manual recovery:');
      for (const item of [...result.failures, ...result.mismatches]) console.log(`  - ${item}`);
      console.log(`[UKit] Snapshot: ${snapshot.dir}`);
    }
    if (await rollbackGlobal()) return;
    // Never imply a full rollback: only project files were restored.
    if (installedVersion === packageVersion) {
      console.log(`[UKit] The CLI version did not change (${packageVersion}). To retry the project refresh: ukit install`);
      return;
    }
    console.log(`[UKit] The GLOBAL package was NOT rolled back — it is still ${installedVersion ?? 'the new version'}, while this project is on the previous files.`);
    console.log(`[UKit] To return to the old CLI as well: npm install -g ${UKIT_PACKAGE_NAME}@${packageVersion}`);
    console.log('[UKit] To retry the migration with the new CLI: ukit install');
    return;
  }
  console.log('[UKit] Run `ukit install` to retry.');
}

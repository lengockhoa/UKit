import { updateUkit, UKIT_PACKAGE_NAME } from '../../core/update.js';

const KNOWN_UPDATE_FLAGS = new Set(['--help', '-h']);

export async function runUpdate({ packageVersion, argv = [] }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit update');
    console.log('');
    console.log('Upgrade the globally installed UKit CLI to the latest published version.');
    console.log(`Equivalent to: npm install -g ${UKIT_PACKAGE_NAME}`);
    return;
  }

  const unknownFlags = argv.filter((a) => a.startsWith('-') && !KNOWN_UPDATE_FLAGS.has(a));
  if (unknownFlags.length > 0) {
    throw new Error(
      `Unknown option(s): ${unknownFlags.join(', ')}. Run \`ukit update --help\` for usage.`,
    );
  }

  console.log(`[UKit] Current version: ${packageVersion}`);
  console.log(`[UKit] Running: npm install -g ${UKIT_PACKAGE_NAME}`);

  updateUkit();

  console.log('[UKit] Update complete. Run `ukit --version` to confirm the new version.');
}

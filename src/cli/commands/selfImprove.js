// `ukit self-improve` — run the automatic collect → learn → apply pass now.
// Hooks trigger it detached (self-improve-trigger.mjs); this is the manual
// and the trigger's own entry point. `--if-due` honors the rate-limit stamp
// (what triggers pass); without it the pass is forced.

import { runSelfImprove } from '../../learning/selfImprove.js';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);
const KNOWN_FLAGS = new Set(['--if-due', '--json', '--quiet']);

function printUsage() {
  console.log('Usage: ukit self-improve [--if-due] [--json] [--quiet]');
  console.log('');
  console.log('Runs one self-improve pass: episode backfill, diagnostics, auto-tuning,');
  console.log('pattern proposals, telemetry collect. Hooks run it automatically.');
  console.log('');
  console.log('  --if-due   Skip when the last pass ran < 10 minutes ago (hook mode)');
  console.log('  --json     JSON output');
  console.log('  --quiet    No output (hook mode)');
}

function describeStep(stepResult) {
  const { name, status, ...rest } = stepResult;
  const details = Object.entries(rest)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.length : value}`)
    .join(' ');
  return `  ${name}: ${status}${details ? ` ${details}` : ''}`;
}

export async function runSelfImproveCommand({ projectRoot, argv = [] }) {
  if (argv.some((flag) => HELP_FLAGS.has(flag))) {
    printUsage();
    return;
  }
  const unknown = argv.filter((flag) => !KNOWN_FLAGS.has(flag));
  if (unknown.length > 0) {
    console.error(`[UKit] Unknown self-improve argument(s): ${unknown.join(', ')}`);
    printUsage();
    process.exitCode = 1;
    return;
  }
  const result = await runSelfImprove(projectRoot, { force: !argv.includes('--if-due') });
  if (argv.includes('--quiet')) return;
  if (argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (result.status !== 'ran') {
    console.log(`[UKit] self-improve: skipped (${result.reason})`);
    return;
  }
  console.log('[UKit] self-improve: ran');
  for (const stepResult of result.steps) console.log(describeStep(stepResult));
}

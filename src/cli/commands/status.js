import { buildStatusReport, formatStatusReport } from '../../core/status.js';

const KNOWN_STATUS_FLAGS = new Set(['--help', '-h']);

export async function runStatus({ projectRoot, argv = [] }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit status');
    console.log('');
    console.log('Show UKit runtime status for the current project.');
    return;
  }

  const unknownArgs = argv.filter((a) => !KNOWN_STATUS_FLAGS.has(a));
  if (unknownArgs.length > 0) {
    throw new Error(
      `Unknown option(s): ${unknownArgs.join(', ')}. Run \`ukit status --help\` for usage.`,
    );
  }

  const report = await buildStatusReport(projectRoot);
  for (const line of formatStatusReport(report)) {
    console.log(line);
  }
}

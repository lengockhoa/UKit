import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildStatusReport, formatStatusReport, formatStatusReportVi } from '../../core/status.js';

const KNOWN_STATUS_FLAGS = new Set(['--help', '-h', '--vi']);
const KNOWN_COMPACT_FLAGS = new Set(['--compact', '--session', '--vi', '--en']);
const REPORT_MODULE = '.claude/ukit/runtime/compact-report.mjs';

// `ukit status --compact`: the installed project's own module, else the one in this package.
async function printCompactReport(projectRoot, argv) {
  const at = argv.indexOf('--session');
  const session = at < 0 ? null : argv[at + 1];
  if (at >= 0 && (!session || session.startsWith('-'))) throw new Error('--session needs a session id or the path of a session file.');
  const unknown = argv.filter((a, i) => !KNOWN_COMPACT_FLAGS.has(a) && !(at >= 0 && i === at + 1));
  if (unknown.length > 0) throw new Error(`Unknown option(s): ${unknown.join(', ')}. Run \`ukit status --help\` for usage.`);
  const local = path.join(projectRoot, REPORT_MODULE);
  const file = fs.existsSync(local) ? local : fileURLToPath(new URL(`../../../template_project/${REPORT_MODULE}`, import.meta.url));
  const { sessionReport } = await import(pathToFileURL(file).href);
  const lang = argv.includes('--vi') ? 'vi' : (argv.includes('--en') ? 'en' : null);
  for (const line of await sessionReport({ projectRoot, session, lang })) console.log(line);
}

export async function runStatus({ projectRoot, argv = [] }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit status [--vi]');
    console.log('       ukit status --compact [--session <id|file>] [--vi|--en]');
    console.log('  --vi  Vietnamese routing report (hosts, presets, Director binding, fallback)');
    console.log('  --compact  How often a session compacts, what it costs, what fills the context, and the options');
    console.log('             (newest session of this project; language from language.delivery unless given)');
    console.log('');
    console.log('Show UKit runtime status for the current project.');
    return;
  }

  if (argv.includes('--compact')) {
    await printCompactReport(projectRoot, argv);
    return;
  }

  const unknownArgs = argv.filter((a) => !KNOWN_STATUS_FLAGS.has(a));
  if (unknownArgs.length > 0) {
    throw new Error(
      `Unknown option(s): ${unknownArgs.join(', ')}. Run \`ukit status --help\` for usage.`,
    );
  }

  const report = await buildStatusReport(projectRoot);
  for (const line of (argv.includes('--vi') ? formatStatusReportVi(report) : formatStatusReport(report))) {
    console.log(line);
  }
}

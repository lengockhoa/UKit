import { runInstall } from './commands/install.js';
import { runDiff } from './commands/diff.js';
import { runDoctor, printDoctorHelp, DOCTOR_HELP_FLAGS } from './commands/doctor.js';
import { runUninstall } from './commands/uninstall.js';
import { runIndexTools } from './commands/indexTools.js';
import { runStatus } from './commands/status.js';
import { runMemory } from './commands/memory.js';
import { runUpdate } from './commands/update.js';
import { runCode } from './commands/code.js';
import { runMetrics } from './commands/metrics.js';
import { runTelemetry } from './commands/telemetry.js';
import { runFeedback } from './commands/feedback.js';
import { runPlaybook } from './commands/playbook.js';
import { runDecision } from './commands/decision.js';
import { runSelfImproveCommand } from './commands/selfImprove.js';
import { runVm } from './commands/vm.js';
import { runMarkerStore } from './commands/markerStore.js';
import { runAdvisor } from './commands/advisor.js';
import { runRescue } from './commands/rescue.js';
import { hostSessionOf, runMission } from './commands/mission.js';
const GLOBAL_FLAGS = new Set(['--help', '-h', '--version', '-v']);

export async function runCli({ argv, packageRoot, projectRoot, packageVersion }) {
  // Global flags take priority — never default-route them to install.
  // After that, if argv[0] is missing or starts with -- it is an install-specific flag
  // (e.g. --tools=none), so treat it as the default `install` command.
  const first = argv[0];
  const isGlobalFlag = first && GLOBAL_FLAGS.has(first);
  const isDefaultCommand = !isGlobalFlag && (!first || first.startsWith('--'));
  const command = isDefaultCommand ? 'install' : (first ?? '').toLowerCase();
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
    if (commandArgv.some((flag) => DOCTOR_HELP_FLAGS.has(flag))) {
      printDoctorHelp();
      return;
    }

    await runDoctor({ packageRoot, projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'uninstall') {
    await runUninstall({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'index') {
    await runIndexTools({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'code') {
    await runCode({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'status') {
    await runStatus({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'memory') {
    await runMemory({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'intel') {
    const { runIntel } = await import('./commands/intel.js');
    await runIntel({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'playbook') {
    await runPlaybook({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'metrics') {
    await runMetrics({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'telemetry') {
    await runTelemetry({ projectRoot, packageRoot, argv: commandArgv });
    return;
  }

  if (command === 'feedback') {
    await runFeedback({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'self-improve') {
    await runSelfImproveCommand({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'update') {
    await runUpdate({ packageVersion, argv: commandArgv, cwd: projectRoot });
    return;
  }

  if (command === 'decision') {
    await runDecision({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'marker-store') {
    await runMarkerStore({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'advisor') {
    await runAdvisor({ argv: commandArgv, packageVersion });
    return;
  }

  if (command === 'mission') {
    await runMission({ projectRoot, argv: commandArgv, hostSession: hostSessionOf() });
    return;
  }

  if (command === 'rescue') {
    await runRescue({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'vm') {
    await runVm({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'build' && (commandArgv[0] ?? '').toLowerCase() === 'index') {
    await runIndexTools({ projectRoot, argv: ['build', ...commandArgv.slice(1)] });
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
    console.log('Team workflow: remember only `ukit install`.');
    console.log('After the first install, fill the docs baseline once, then open your AI tool and work in natural language.');
    console.log('');
    console.log('Primary command:');
    console.log('  install (default)  Install/update UKit assets into the current project');
    console.log('');
    console.log('Advanced / maintainer commands:');
    console.log('  diff               Preview install actions without writing any files');
    console.log('  doctor             Validate manifest, stack, docs, and UKit state');
    console.log('  uninstall          Remove all UKit-managed assets');
    console.log('  index              Codebase index tools (build/query/triage)');
    console.log('  code               Context compiler surface (peek/search/context/impact)');
    console.log('  status             Show UKit runtime status');
    console.log('  memory             Inspect shared UKit memory');
    console.log('  intel              Lean technical intelligence on shipped artifacts (status/decide/recon/compare/evidence)');
    console.log('  playbook           List/show playbooks (project > user > builtin)');
    console.log('  metrics            Telemetry roll-up (route outcomes, failure patterns, memory)');
    console.log('  telemetry          Flight recorder (collect/status/usage/digest/export-support/import/evaluate)');
    console.log('  feedback           Record or list wrong-route feedback labels');
    console.log('  self-improve       Run the automatic learn/tune/collect pass now (hooks run it)');
    console.log('  vm                 Agent VM driver (list/show/status/shadow-run/evidence)');
    console.log('  marker-store       Plan/apply the OMP bridge UNKNOWN marker-store migration (refuses unless writers are verified stopped)');
    console.log('  mission            Mission continuity (status/recall/detail/restore/checkpoint/capture)');
    console.log('  rescue             Context rescue (status/rebuild/resume/reset-breaker)');
    console.log('  advisor            Codex advisor: $ukit-advisor / ukit:advisor (status/install/uninstall/context)');
    console.log('  update             Upgrade the global UKit CLI to the latest version');
    console.log('  version            Show UKit version');
    console.log('');
    console.log('Options (install / diff):');
    console.log('  --tools=<list>     Comma-separated adapters to enable (default: all)');
    console.log('                     Values: claude, codex, omp');
    console.log('                     Example: ukit install --tools=claude,codex,omp');
    console.log('                     Use --tools=none to disable all optional adapters');
    console.log('  --with-codegraph   Enable CodeGraph MCP integration in CLAUDE.md');
    console.log('                     Adds routing rules that prefer codegraph_* tools for');
    console.log('                     symbol search, context building, and impact analysis.');
    console.log('                     Omit this flag to remove the section on reinstall.');
    console.log('');
    console.log('Maintainer / debug examples:');
    console.log('  ukit index build');
    console.log('  ukit index query "writeFileAtomic EACCES"');
    console.log('  ukit index triage "writeFileAtomic EACCES"');
    console.log('  ukit index hooks install');
    console.log('  ukit build index   # alias');
    console.log('');
    console.log('Options (uninstall):');
    console.log('  --dry-run          Preview what would be removed without deleting anything');
    return;
  }

  throw new Error(`Unknown command: ${command}. Run ukit help for usage.`);
}

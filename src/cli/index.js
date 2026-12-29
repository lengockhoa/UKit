// A command loads only its own module (`--help` must not parse all of them); diff stays static for the caller index.
import { runDiff } from './commands/diff.js';
const load = {
  install: () => import('./commands/install.js'),
  doctor: () => import('./commands/doctor.js'),
  uninstall: () => import('./commands/uninstall.js'),
  indexTools: () => import('./commands/indexTools.js'),
  status: () => import('./commands/status.js'),
  memory: () => import('./commands/memory.js'),
  update: () => import('./commands/update.js'),
  code: () => import('./commands/code.js'),
  metrics: () => import('./commands/metrics.js'),
  telemetry: () => import('./commands/telemetry.js'),
  feedback: () => import('./commands/feedback.js'),
  playbook: () => import('./commands/playbook.js'),
  decision: () => import('./commands/decision.js'),
  selfImprove: () => import('./commands/selfImprove.js'),
  vm: () => import('./commands/vm.js'),
  markerStore: () => import('./commands/markerStore.js'),
  advisor: () => import('./commands/advisor.js'),
  rescue: () => import('./commands/rescue.js'),
  mission: () => import('./commands/mission.js'),
};
const GLOBAL_FLAGS = new Set(['--help', '-h', '--version', '-v']);

// Commands that read or write the state of an installed project: from a subfolder they use the project above it.
const PROJECT_COMMANDS = new Set(['status', 'memory', 'intel', 'playbook', 'metrics', 'telemetry', 'feedback', 'self-improve',
  'vm', 'rescue', 'index', 'code', 'build', 'doctor', 'decision', 'marker-store']);
// These write into the current folder and never move; they only say where the installed project is.
const HERE_COMMANDS = new Set(['install', 'diff', 'uninstall', 'update']);
const FILE_POSITIONS = {
  code: (a, i) => i === 1 && ['peek', 'impact'].includes(a[0]),
  telemetry: (a, i) => i === 1 && a[0] === 'import' && 'absolute',
  intel: (a, i) => i > 0 && ['recon', 'compare'].includes(a[0]) && 'absolute',
  memory: (a, i) => (a[0] === 'topic' && i > 1 && ['build', 'show'].includes(a[1])) || (i === 1 && a[0] === 'restore' && 'absolute'),
};

async function placeCommand(command, argv, cwd) {
  if (!PROJECT_COMMANDS.has(command) && !HERE_COMMANDS.has(command)) return { projectRoot: cwd, argv };
  const { installedRoot, rebaseFileArgs } = await import('../core/projectRoot.js');
  const root = installedRoot(cwd);
  if (root === cwd || argv.some((arg) => arg === '--help' || arg === '-h')) return { projectRoot: cwd, argv };
  if (HERE_COMMANDS.has(command)) {
    console.error(`[UKit] Note: UKit is installed in ${root}; \`ukit ${command}\` works on the current folder only. Run it there to act on that project.`);
    return { projectRoot: cwd, argv };
  }
  console.error(`[UKit] Using the installed project at ${root}.`);
  return {
    projectRoot: root,
    argv: rebaseFileArgs(argv, { cwd, root, flags: ['--target', '--file'], outputs: ['--out'], positional: FILE_POSITIONS[command] }),
  };
}

export async function runCli({ argv, packageRoot, projectRoot: cwd, packageVersion }) {
  // Global flags take priority — never default-route them to install.
  // After that, if argv[0] is missing or starts with -- it is an install-specific flag
  // (e.g. --tools=none), so treat it as the default `install` command.
  const first = argv[0];
  const isGlobalFlag = first && GLOBAL_FLAGS.has(first);
  const isDefaultCommand = !isGlobalFlag && (!first || first.startsWith('--'));
  const command = isDefaultCommand ? 'install' : (first ?? '').toLowerCase();
  const { projectRoot, argv: commandArgv } = await placeCommand(command, isDefaultCommand ? argv : argv.slice(1), cwd);

  if (command === 'install') {
    await (await load.install()).runInstall({ packageRoot, projectRoot, packageVersion, argv: commandArgv });
    return;
  }

  if (command === 'diff') {
    await runDiff({ packageRoot, projectRoot, packageVersion, argv: commandArgv });
    return;
  }

  if (command === 'doctor') {
    const { runDoctor, printDoctorHelp, DOCTOR_HELP_FLAGS } = await load.doctor();
    if (commandArgv.some((flag) => DOCTOR_HELP_FLAGS.has(flag))) {
      printDoctorHelp();
      return;
    }

    await runDoctor({ packageRoot, projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'uninstall') {
    await (await load.uninstall()).runUninstall({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'index') {
    await (await load.indexTools()).runIndexTools({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'code') {
    await (await load.code()).runCode({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'status') {
    await (await load.status()).runStatus({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'memory') {
    await (await load.memory()).runMemory({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'intel') {
    const { runIntel } = await import('./commands/intel.js');
    await runIntel({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'playbook') {
    await (await load.playbook()).runPlaybook({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'metrics') {
    await (await load.metrics()).runMetrics({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'telemetry') {
    await (await load.telemetry()).runTelemetry({ projectRoot, packageRoot, argv: commandArgv });
    return;
  }

  if (command === 'feedback') {
    await (await load.feedback()).runFeedback({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'self-improve') {
    await (await load.selfImprove()).runSelfImproveCommand({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'update') {
    await (await load.update()).runUpdate({ packageVersion, argv: commandArgv, cwd: projectRoot });
    return;
  }

  if (command === 'decision') {
    await (await load.decision()).runDecision({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'marker-store') {
    await (await load.markerStore()).runMarkerStore({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'advisor') {
    await (await load.advisor()).runAdvisor({ argv: commandArgv, packageVersion });
    return;
  }

  if (command === 'mission') {
    const { hostSessionOf, runMission } = await load.mission();
    await runMission({ projectRoot, argv: commandArgv, hostSession: hostSessionOf() });
    return;
  }

  if (command === 'rescue') {
    await (await load.rescue()).runRescue({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'vm') {
    await (await load.vm()).runVm({ projectRoot, argv: commandArgv });
    return;
  }

  if (command === 'build' && (commandArgv[0] ?? '').toLowerCase() === 'index') {
    await (await load.indexTools()).runIndexTools({ projectRoot, argv: ['build', ...commandArgv.slice(1)] });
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

import {
  ADVISOR_SKILL_NAME,
  codexAdvisorStatus,
  formatCodexAdvisorReport,
  installCodexAdvisor,
  uninstallCodexAdvisor,
} from '../../core/codexAdvisor.js';
import { runReaderCli } from '../../../template_user/codex/skills/ukit-advisor/scripts/claude-session-reader.mjs';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);

export function printAdvisorHelp() {
  console.log('UKit Advisor for Codex');
  console.log('Usage: ukit advisor <status|install|uninstall> [--dry-run] [--refresh-only]');
  console.log('       ukit advisor context [--last | --session <id> | --project <path>] [--json] [--max-chars N]');
  console.log('');
  console.log('In Codex (same behavior for `ukit:advisor` and `$ukit-advisor`):');
  console.log('  ukit:advisor                     read the latest Claude Code session of the current project');
  console.log('  ukit:advisor session <id>        read that Claude Code session');
  console.log('  ukit:advisor project <path>      read the latest session of another project');
  console.log('  ukit:advisor <pasted output>     use the pasted Claude Code output');
  console.log(`  ($${ADVISOR_SKILL_NAME} is the native Codex skill; ukit:advisor is routed by a UKit block in your global Codex AGENTS.md)`);
  console.log('');
  console.log('Subcommands:');
  console.log('  status       Show skill + alias state (default)');
  console.log('  install      Install/refresh the skill and alias (also runs on `ukit install` / `ukit update`)');
  console.log('  uninstall    Remove only UKit-owned advisor files and the managed alias block');
  console.log('  context      Print a bounded, redacted, read-only digest of a Claude Code session (what the advisor reads)');
  console.log('');
  console.log('Skill path: ~/.agents/skills/ukit-advisor   Alias file: $CODEX_HOME (default ~/.codex)/AGENTS.md');
  console.log('Set UKIT_CODEX_ADVISOR=0 to stop install/update from managing it.');
}

export async function runAdvisor({ argv = [], homeDir, env, packageVersion } = {}) {
  const [subcommandRaw, ...rest] = argv;
  const subcommand = (subcommandRaw ?? 'status').toLowerCase();

  if (subcommand === 'context') {
    // Read-only: never writes Claude Code data and never starts or messages a session.
    const code = await runReaderCli(rest, { env: env ?? process.env, homeDir: homeDir ?? undefined });
    if (code) process.exitCode = code;
    return;
  }
  // A mistyped flag (e.g. `--dryrun`) used to be ignored, so `install`/`uninstall`
  // ran for real. Reject unknown options on the mutating/status subcommands.
  if (['status', 'install', 'uninstall'].includes(subcommand)) {
    const allowed = subcommand === 'install' ? ['--dry-run', '--refresh-only'] : subcommand === 'uninstall' ? ['--dry-run'] : [];
    const bad = rest.filter((a) => !allowed.includes(a));
    if (bad.length > 0) {
      throw new Error(`Unknown option(s) for advisor ${subcommand}: ${bad.join(', ')}. Run \`ukit advisor --help\`.`);
    }
  }
  const dryRun = rest.includes('--dry-run');
  const refreshOnly = rest.includes('--refresh-only');

  if (HELP_FLAGS.has(subcommand)) {
    printAdvisorHelp();
    return;
  }

  if (subcommand === 'status') {
    const s = await codexAdvisorStatus({ homeDir, env });
    console.log(`[UKit] Advisor skill: ${s.skill}${s.version ? ` (v${s.version})` : ''} — ${s.paths.skillDir}`);
    if (!s.codexHomeExists) {
      console.log(`[UKit] Advisor alias: not installed — Codex home ${s.paths.codexHome} not found (run Codex once, then \`ukit advisor install\`)`);
    } else {
      const state = s.aliasMalformed ? 'MALFORMED (unmatched BEGIN/END marker — fix it, then `ukit advisor install`)' : s.aliasInstalled ? 'installed' : (s.aliasBlocks > 1 ? `DUPLICATED (${s.aliasBlocks} blocks — run \`ukit advisor install\`)` : 'missing');
      console.log(`[UKit] Advisor alias: ${state} — ${s.aliasFile}`);
    }
    if (s.optedOut) console.log('[UKit] UKIT_CODEX_ADVISOR=0 — install/update will not manage the advisor.');
    if (s.skill === 'not-managed') console.log('[UKit] A ukit-advisor folder exists that UKit did not create — UKit leaves it untouched.');
    if (s.skill === 'managed') console.log('[UKit] If Codex does not list it, restart Codex (skills are detected at session start).');
    return;
  }

  if (subcommand === 'install') {
    const result = await installCodexAdvisor({ homeDir, env, packageVersion, dryRun, refreshOnly });
    for (const line of formatCodexAdvisorReport(result)) console.log(`[UKit]${dryRun ? ' (dry-run)' : ''} ${line}`);
    if (result.skill?.status === 'conflict') process.exitCode = 1;
    return;
  }

  if (subcommand === 'uninstall') {
    const result = await uninstallCodexAdvisor({ homeDir, env, dryRun });
    const prefix = `[UKit]${dryRun ? ' (dry-run)' : ''}`;
    console.log(`${prefix} Advisor skill: ${result.skill.status}${result.skill.kept?.length ? ` (kept your edited: ${result.skill.kept.join(', ')})` : ''}`);
    console.log(`${prefix} Advisor alias: ${result.alias.status}${result.alias.file ? ` — ${result.alias.file}` : ''}`);
    console.log(`${prefix} Note: the next \`ukit install\`/\`ukit update\` reinstalls it unless UKIT_CODEX_ADVISOR=0 is set.`);
    return;
  }

  throw new Error(`Unknown advisor subcommand: ${subcommandRaw}. Run \`ukit advisor --help\`.`);
}

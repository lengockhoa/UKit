import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { pathExists, readJsonIfExists } from '../../core/fileOps.js';
import { buildPathConfig } from '../../core/paths.js';
import { buildRuntimePaths } from '../../core/runtimePaths.js';
import { inspectRuntimeConfig } from '../../core/runtimeConfig.js';
import { loadManifest } from '../../manifest/loadManifest.js';
import { detectStack } from '../../stack/detectStack.js';
import { detectProviders } from '../../context/detectProviders.js';
import { profileSkills } from '../../core/skillProfile.js';
import {
  resolveGatewayBaseUrl,
  resolveGatewayApiKey,
  probeGateway,
} from '../../core/gatewayProbe.js';
import {
  GATEWAY_RESILIENCE_ENV_DEFAULTS,
  scanProfileResilienceEnv,
} from '../../core/gatewayResilienceEnv.js';

export const DOCTOR_HELP_FLAGS = new Set(['--help', '-h']);
const KNOWN_FLAGS = new Set([...DOCTOR_HELP_FLAGS, '--skills', '--gateway']);
const SUPPORTED_FLAGS_LIST = '--help, -h, --skills, --gateway';

export function printDoctorHelp() {
  console.log('Usage: ukit doctor [options]');
  console.log('');
  console.log('Validate manifest, stack, docs, and UKit state.');
  console.log('');
  console.log('Options:');
  console.log('  --help, -h      Show this help message');
  console.log('  --skills        Also print a skill word-count/budget report');
  console.log('  --gateway       Live gateway probe (streaming + non-streaming); advisory only');
}

export async function runDoctor({ packageRoot, projectRoot, argv = [], homeDir = os.homedir() }) {
  const unknownFlags = argv.filter((flag) => !KNOWN_FLAGS.has(flag));
  if (unknownFlags.length > 0) {
    throw new Error(`Unknown option: ${unknownFlags[0]}. Supported: ${SUPPORTED_FLAGS_LIST}`);
  }

  if (argv.some((flag) => DOCTOR_HELP_FLAGS.has(flag))) {
    printDoctorHelp();
    return;
  }

  const pathConfig = buildPathConfig({ packageRoot, projectRoot });
  const runtimePaths = buildRuntimePaths(projectRoot);
  const manifest = await loadManifest(pathConfig.manifestPath);
  const stack = await detectStack(projectRoot);
  const providers = await detectProviders(projectRoot);
  const installMeta = await readJsonIfExists(pathConfig.installMetaPath);
  const runtimeConfigInspection = await inspectRuntimeConfig(projectRoot);

  const trackedPaths = Array.isArray(installMeta?.files)
    ? installMeta.files
      .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
      .filter((entry) => typeof entry === 'string')
    : [];
  const codexAdapterTracked = trackedPaths.some((entry) => entry.startsWith('.codex/'));

  const WORKLOG_MAX_LINES = 600;
  let worklogLineCount = 0;
  try {
    const content = await fs.readFile(path.join(projectRoot, 'docs', 'WORKLOG.md'), 'utf8');
    worklogLineCount = content.split('\n').length;
  } catch {
    // file may not exist
  }

  const checks = {
    manifestLoaded: Boolean(manifest?.name),
    templatesDirExists: await pathExists(pathConfig.templatesRoot),
    ukitStateDirExists: await pathExists(pathConfig.ukitRoot),
    runtimeDirExists: await pathExists(runtimePaths.runtimeRoot),
    runtimeReadmeExists: await pathExists(path.join(projectRoot, '.ukit', 'README.md')),
    runtimeConfigExists: runtimeConfigInspection.exists,
    runtimeConfigValid: runtimeConfigInspection.valid,
    promptCacheExists: await pathExists(runtimePaths.promptCachePath),
    compactHistoryExists: await pathExists(runtimePaths.compactHistoryPath),
    compactPressureExists: await pathExists(runtimePaths.compactPressurePath),
    outputHistoryExists: await pathExists(runtimePaths.outputHistoryPath),
    userMemoryExists: await pathExists(runtimePaths.userMemoryPath),
    projectMemoryDirExists: await pathExists(runtimePaths.projectsDir),
    sessionMemoryDirExists: await pathExists(runtimePaths.sessionsDir),
    docsProjectExists: await pathExists(path.join(projectRoot, 'docs', 'PROJECT.md')),
    docsMemoryExists: await pathExists(path.join(projectRoot, 'docs', 'MEMORY.md')),
    docsAiHandoffExists: await pathExists(path.join(projectRoot, 'docs', 'AI_HANDOFF', 'ACTIVE.md')),
    docsWorklogExists: await pathExists(path.join(projectRoot, 'docs', 'WORKLOG.md')),
    docsWorklogUnderBudget: worklogLineCount <= WORKLOG_MAX_LINES,
    allProvidersConfigured: providers.allSupported,
    ...(codexAdapterTracked
      ? {
          codexReadmeExists: await pathExists(path.join(projectRoot, '.codex', 'README.md')),
          codexSettingsExists: await pathExists(path.join(projectRoot, '.codex', 'settings.json')),
          codexSettingsLocalExists: await pathExists(
            path.join(projectRoot, '.codex', 'settings.local.json'),
          ),
        }
      : {}),
  };

  const ok = (v) => (v ? '✓' : '✗');

  const providerNames = Object.keys(providers.providers);
  const providerStatus = providerNames
    .map((name) => `${name}=${ok(providers.providers[name].supported)}`)
    .join(', ');

  console.log('[UKit] Doctor report');
  console.log(`[UKit] Manifest: ${manifest.name} (v${manifest.version})`);
  console.log(`[UKit] Stack: frontend=${ok(stack.flags.frontend)}, backendApi=${ok(stack.flags.backendApi)}, postgres=${ok(stack.flags.postgres)}, typescript=${ok(stack.flags.typescript)}`);
  console.log(`[UKit] Providers: ${providerStatus}, all=${ok(providers.allSupported)}`);
  console.log('[UKit] Checks:');
  console.log(`[UKit]   ${ok(checks.manifestLoaded)}  Manifest loaded`);
  console.log(`[UKit]   ${ok(checks.templatesDirExists)}  Templates directory`);
  console.log(`[UKit]   ${ok(checks.ukitStateDirExists)}  UKit state directory`);
  console.log(`[UKit]   ${ok(checks.runtimeDirExists)}  .ukit/`);
  console.log(`[UKit]   ${ok(checks.runtimeReadmeExists)}  .ukit/README.md`);
  console.log(`[UKit]   ${ok(checks.runtimeConfigExists)}  .ukit/storage/config.json`);
  console.log(`[UKit]   ${ok(checks.runtimeConfigValid)}  Runtime config valid`);
  console.log(`[UKit]   ${ok(checks.promptCacheExists)}  .ukit/storage/cache/prompt-cache.json`);
  console.log(`[UKit]   ${ok(checks.compactHistoryExists)}  .ukit/storage/cache/compact-history.json`);
  console.log(`[UKit]   ${ok(checks.compactPressureExists)}  .ukit/storage/cache/compact-pressure.json`);
  console.log(`[UKit]   ${ok(checks.outputHistoryExists)}  .ukit/storage/cache/output-history.json`);
  console.log(`[UKit]   ${ok(checks.userMemoryExists)}  .ukit/storage/memory/user.json`);
  console.log(`[UKit]   ${ok(checks.projectMemoryDirExists)}  .ukit/storage/memory/projects/`);
  console.log(`[UKit]   ${ok(checks.sessionMemoryDirExists)}  .ukit/storage/memory/sessions/`);
  console.log(`[UKit]   ${ok(checks.docsProjectExists)}  docs/PROJECT.md`);
  console.log(`[UKit]   ${ok(checks.docsMemoryExists)}  docs/MEMORY.md`);
  console.log(`[UKit]   ${ok(checks.docsAiHandoffExists)}  docs/AI_HANDOFF/`);
  console.log(`[UKit]   ${ok(checks.docsWorklogExists)}  docs/WORKLOG.md`);
  console.log(`[UKit]   ${ok(checks.docsWorklogUnderBudget)}  docs/WORKLOG.md under budget (${worklogLineCount}/${WORKLOG_MAX_LINES} lines)`);
  if (codexAdapterTracked) {
    console.log(`[UKit]   ${ok(checks.codexReadmeExists)}  .codex/README.md`);
    console.log(`[UKit]   ${ok(checks.codexSettingsExists)}  .codex/settings.json`);
    console.log(`[UKit]   ${ok(checks.codexSettingsLocalExists)}  .codex/settings.local.json`);
  }
  console.log(`[UKit]   ${ok(checks.allProvidersConfigured)}  All providers configured`);

  if (runtimeConfigInspection.errors.length > 0) {
    console.log(`[UKit] Runtime config issues: ${runtimeConfigInspection.errors.join(' | ')}`);
  }

  if (argv.includes('--skills')) {
    const skillsDir = path.join(pathConfig.templatesRoot, '.claude', 'skills');
    const skillReport = await profileSkills(skillsDir);
    const overBudgetCount = skillReport.filter((s) => s.status === 'over-budget').length;

    console.log('');
    console.log('[UKit] Skill word-count report:');
    console.log('[UKit]   Skill | Words | Status');
    for (const skill of skillReport) {
      console.log(`[UKit]   ${skill.name} | ${skill.wordCount} | ${skill.status}`);
    }
    console.log(
      overBudgetCount > 0
        ? `[UKit]   ${overBudgetCount} skill(s) over budget — consider moving detail to a companion reference file.`
        : '[UKit]   All skills within budget.',
    );
  }

  if (argv.includes('--gateway')) {
    console.log('');
    console.log('[UKit] Gateway probe (advisory — does not affect exit code):');

    // Per-profile resilience scan. A session launched with
    // `--settings ~/.claude/profile/<name>.json` bypasses ~/.claude/settings.json, so the
    // managed keys can be missing exactly where they matter while the main settings file
    // looks healthy. Advisory only: this never enters `checks` and never touches exitCode.
    console.log(
      `[UKit]   Profile resilience scan (advisory) — managed keys: ${Object.keys(GATEWAY_RESILIENCE_ENV_DEFAULTS).join(', ')}`,
    );
    let profileScan = null;
    try {
      profileScan = await scanProfileResilienceEnv({ homeDir });
    } catch {
      profileScan = null;
    }
    if (!profileScan || profileScan.scanned.length === 0) {
      console.log('[UKit]   -  No profile files found (nothing to check).');
    } else {
      for (const entry of profileScan.scanned) {
        if (entry.missing.length === 0) {
          console.log(`[UKit]   ✓  ${entry.file}`);
          continue;
        }
        console.log(
          `[UKit]   ✗  ${entry.file} — ${entry.validJson ? `missing ${entry.missing.join(', ')}` : 'not valid JSON (assuming every managed key missing)'}`,
        );
        console.log(
          `[UKit]      remedy: add ${entry.missing.join(', ')} to the profile's "env" block; see docs/GATEWAY.md`,
        );
      }
      if (profileScan.compliant) {
        console.log('[UKit]   All scanned profile files carry the managed resilience keys.');
      }
    }

    let resolved;
    try {
      resolved = await resolveGatewayBaseUrl({ projectRoot });
    } catch {
      resolved = { baseUrl: null, source: null };
    }
    if (!resolved.baseUrl) {
      console.log('[UKit]   -  Gateway probe skipped — no custom gateway configured (ANTHROPIC_BASE_URL not set in env, project .claude/settings.json, or ~/.claude/settings.json).');
    } else {
      console.log(`[UKit]   baseUrl: ${resolved.baseUrl} (source: ${resolved.source})`);
      // Plain terminals do not export ANTHROPIC_* (the key lives in settings.json env and is
      // only injected into Claude Code sessions), so resolve the key through the same 3-tier
      // order as the baseUrl — otherwise the probe authenticates keyless and misreports.
      let keyInfo = null;
      try {
        keyInfo = await resolveGatewayApiKey({ projectRoot });
      } catch {
        keyInfo = null;
      }
      if (!keyInfo?.value) {
        console.log('[UKit]   -  No API key found (env, project settings, home settings) — probe runs unauthenticated and may 401/404.');
      }
      let result;
      try {
        result = await probeGateway({
          baseUrl: resolved.baseUrl,
          apiKey: keyInfo?.value ?? null,
          apiKeySource: keyInfo?.scheme ?? null,
        });
      } catch (error) {
        result = null;
        console.log(`[UKit]   ✗  Gateway probe threw: ${error?.message ?? String(error)}`);
      }
      if (result) {
        const s = result.streaming;
        const n = result.nonStreaming;
        console.log(`[UKit]   probed model: ${result.model}`);
        const streamingLabel = s.ok
          ? `streaming OK (events=${s.eventsReceived}, chunks=${s.chunks})`
          : `streaming FAIL (events=${s.eventsReceived}, chunks=${s.chunks}, buffered=${s.buffered}${s.error ? `, error=${s.error}` : ''})`;
        const nonStreamingLabel = n.ok
          ? `non-streaming OK (http=${n.httpOk}, isAnthropicMessage=${n.isAnthropicMessage}, request-id=${n.requestIdPresent}, bytes=${n.bodyBytes ?? 0})`
          : `non-streaming FAIL (http=${n.httpOk}, isAnthropicMessage=${n.isAnthropicMessage}, request-id=${n.requestIdPresent}${n.error ? `, error=${n.error}` : ''})`;
        console.log(`[UKit]   ${ok(s.ok)}  ${streamingLabel}`);
        console.log(`[UKit]   ${ok(n.ok)}  ${nonStreamingLabel}`);
        console.log(
          `[UKit]   ${ok(result.verdict === 'pass')}  verdict: ${result.verdict}`,
        );
        for (const hint of result.hints) {
          console.log(`[UKit]      hint: ${hint}`);
        }
      }
    }
  }

  const allPassed = Object.values(checks).every(Boolean);
  if (!allPassed) {
    console.log('[UKit] Some checks failed. Run `ukit install` to fix missing files.');
    process.exitCode = 1;
  } else {
    console.log('[UKit] All checks passed.');
  }
}

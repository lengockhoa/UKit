import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { parse } from 'yaml';
import { linkedFileInProject, parseHostJson, pathExists } from '../../core/fileOps.js';
import { readInstallMetadata } from '../../core/metadata.js';
import { describeInterruption, readJournal } from '../../core/installJournal.js';
import { binaryNameFor, sha256File } from '../../native/prebuilds.js';
import { buildPathConfig } from '../../core/paths.js';
import { buildRuntimePaths } from '../../core/runtimePaths.js';
import { inspectRuntimeConfig, readUserWindow } from '../../core/runtimeConfig.js';
import { deriveHostBudget, describeIgnoredWindow } from '../../core/compact/contextBudget.js';
import { describeWindowOverride } from '../../core/codexWindowConfig.js';
import { windowOverrides } from '../../../template_project/.claude/ukit/runtime/context-capacity.mjs';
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
import {
  inspectProjectImportant,
  inspectProjectImportantWiring,
} from '../../core/projectImportant.js';
import { runDocContractChecks } from '../../core/docContracts.js';
import { inspectUnattendedMode } from '../../core/unattendedDoctor.js';
import { inspectPermissions } from '../../core/permissionDoctor.js';
import { inspectHookChainHealth } from '../../core/hookChainDoctor.js';
import { findOpencodeArtifacts, opencodeSteerMessage } from '../../core/opencodeSteer.js';
import { buildUserPaths } from '../../core/userPaths.js';
import { pruneRegistry } from '../../core/memory/registryPrune.js';
import { loadPlaybooks } from '../../core/userPlaybooks.js';
import { userMemoryStats } from '../../core/memory/userMemory.js';
import { readRecordStore } from '../../core/memory/recordStore.js';
import { unreadLegacyFiles } from '../../core/memory/migrate.js';
import { resolveMemoryStage } from '../../core/memory/memoryFlags.js';
import { resolveProjectIdentity } from '../../core/memory/projectIdentity.js';
import {
  inspectVerificationMap,
  doctorRecipeCheck,
} from '../../index/verificationMap.js';

import { resolveSeamStages } from '../../core/observability/rollout.js';
import {
  observabilityRoot,
  segmentsRoot,
} from '../../core/observability/emit/lifecycle.js';
import { readCrashReports } from '../../core/observability/emit/crash.js';
import {
  listSegments,
  totalSegmentBytes,
  ioReason,
} from '../../core/observability/segments/internal.js';
import {
  lastProjectionStampPath,
  MIN_PROJECTION_INTERVAL_MS,
} from '../../core/observability/support/schedule.js';

export const DOCTOR_HELP_FLAGS = new Set(['--help', '-h']);
const KNOWN_FLAGS = new Set([...DOCTOR_HELP_FLAGS, '--skills', '--gateway', '--docs', '--permissions', '--conformance', '--json', '--prune-registry', '--dry-run']);
const SUPPORTED_FLAGS_LIST = '--help, -h, --skills, --gateway, --docs, --permissions, --conformance, --json, --prune-registry, --dry-run';

export function printDoctorHelp() {
  console.log('Usage: ukit doctor [options]');
  console.log('');
  console.log('Validate manifest, stack, docs, and UKit state.');
  console.log('');
  console.log('Options:');
  console.log('  --help, -h      Show this help message');
  console.log('  --skills        Also print a skill word-count/budget report');
  console.log('  --gateway       Live gateway probe (streaming + non-streaming); advisory only');
  console.log('  --docs          Run doc-contract checks (manifests/documentation.yaml projects only)');
  console.log('  --permissions   Print the full per-host permission report table');
  console.log('  --prune-registry  Remove user-registry entries whose project root provably no longer exists');
  console.log('                    (unmounted volumes, stat errors and entries with user memory are kept); add --dry-run to print counts only');
  console.log('  --json          Emit the permission report as JSON ({permissions:{...}})');
  console.log('  --conformance   Print the engine conformance matrix (enforcement class per host)');
}

function printPermissionSection(permissionReport, { verbose }) {
  console.log('[UKit] Permission report:');
  console.log(`[UKit]   declared: ${permissionReport.declared} → effective: ${permissionReport.effective} (allowUnsafeEval=${permissionReport.allowUnsafeEval})`);
  for (const [host, info] of Object.entries(permissionReport.hosts)) {
    if (!info.present) {
      if (verbose) console.log(`[UKit]   ${host}: SKIP (no UKit-managed surface)`);
      continue;
    }
    console.log(`[UKit]   ${host}: ${info.enforcement} | prompts=${info.promptCount} | deny=${info.denyCount} (missing ${info.denyMissing.length}) | eval=${info.evalSurface ?? info.evalPosture ?? 'n/a'}`);
  }
  for (const check of permissionReport.checks) {
    if (check.applicable === false) {
      if (verbose) console.log(`[UKit]   -  ${check.label} (skip: ${check.detail ?? 'not applicable'})`);
      continue;
    }
    const sev = check.severity === 'warning' ? ' (warning)' : check.severity === 'info' ? ' (info)' : '';
    console.log(`[UKit]   ${check.passed ? '✓' : '✗'}  ${check.label}${sev}`);
    if (check.detail) console.log(`[UKit]      detail: ${check.detail}`);
    if (!check.passed && check.remedy) console.log(`[UKit]      remedy: ${check.remedy}`);
  }
}

// TASK-016 / SPEC §5 DF2-FR16 — flight-recorder health, read COLD from disk.
// Doctor must never spawn a live recorder (no getRecorder/recorderHealth here —
// lifecycle.js is imported for its path helpers only), never write, rotate, or
// queue. Every disk-derived value is `unknown` when unavailable — never a
// fabricated zero. Queue/drop counters live only in the live recorder, so a
// cold read honestly reports them as unknown. Severity: FAIL-class faults are
// reserved for hard faults (segment root unwritable while the recorder seam is
// active); staleness/degraded reads are WARN-class advisories.

const FLIGHT_FAIL_REMEDY =
  'Fix permissions on .ukit/storage/observability/segments (or an ancestor) so the recorder can write, or set observability.stage to "off".';

// Writability probe that never creates anything: when the segment root itself
// is absent the recorder would create it lazily, so walk up to the nearest
// existing ancestor and probe that for W_OK instead.
async function probeWritableSegmentsRoot(segRoot) {
  let probe = segRoot;
  for (;;) {
    try {
      await fs.access(probe, fs.constants.W_OK);
      return { writable: true };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        const parent = path.dirname(probe);
        if (parent === probe) return { writable: false, reason: 'io_enoent' };
        probe = parent;
        continue;
      }
      return { writable: false, reason: ioReason(error) };
    }
  }
}

// Scheduler stamp (`ukit-last-projection/1`) read defensively — a missing or
// corrupt stamp degrades to null, matching schedule.js's own readStamp.
async function readProjectionStampAt(stampPath) {
  try {
    const parsed = JSON.parse(await fs.readFile(stampPath, 'utf8'));
    const at = parsed && typeof parsed === 'object' ? parsed.projected_at : undefined;
    if (!Number.isFinite(at)) return null;
    // `confirmed_at`: the scheduler checked again and reused this view because the evidence had not changed.
    return { at, currentAt: Number.isFinite(parsed.confirmed_at) ? Math.max(at, parsed.confirmed_at) : at };
  } catch {
    return null;
  }
}

/**
 * Read-only snapshot of the flight recorder's durable state.
 * @returns {{stage:string, seams:object, segments:object, queue:object,
 *   lastProjection:{lagMs:number|null}, crashes:object, faults:object[]}}
 */
async function inspectFlightRecorderDisk({ projectRoot, config }) {
  const seams = resolveSeamStages(config);
  const fr = {
    stage: seams?.recorder ?? 'off',
    seams,
    segments: { active: null, sealed: null, bytes: null },
    queue: { depth: null, dropped: null },
    lastProjection: { lagMs: null },
    crashes: { count: null },
    faults: [],
  };

  const obsRoot = observabilityRoot(projectRoot);
  if (!(await pathExists(obsRoot))) {
    return fr; // never recorded — all disk fields stay unknown
  }

  const segRoot = segmentsRoot(projectRoot);
  const listing = await listSegments(segRoot);
  if (listing.ok) {
    fr.segments = {
      active: listing.active ? 1 : 0,
      sealed: listing.sealed.length,
      bytes: totalSegmentBytes(listing),
    };
    if (listing.skipped.length > 0) {
      const skippedNames = listing.skipped.map((entry) => entry.name).join(', ');
      fr.faults.push({
        severity: 'warn',
        reason: 'segments_degraded',
        detail: `${listing.skipped.length} segment file(s) skipped: ${skippedNames}`,
      });
    }
  } else {
    fr.faults.push({
      severity: 'warn',
      reason: 'segments_unreadable',
      detail: listing.reason,
    });
  }

  if (fr.stage !== 'off') {
    const probe = await probeWritableSegmentsRoot(segRoot);
    if (!probe.writable) {
      fr.faults.push({
        severity: 'fail',
        reason: 'segments_root_unwritable',
        detail: `${segRoot} not writable (${probe.reason})`,
      });
    }
  }

  const stamp = await readProjectionStampAt(lastProjectionStampPath(projectRoot));
  if (stamp !== null) {
    const lagMs = Math.max(0, Date.now() - stamp.currentAt);
    fr.lastProjection = { projectedAt: stamp.at, lagMs };
    if ((seams?.projector ?? 'off') !== 'off' && lagMs > MIN_PROJECTION_INTERVAL_MS) {
      fr.faults.push({
        severity: 'warn',
        reason: 'projection_stale',
        detail: `last projection ${lagMs}ms ago exceeds ${MIN_PROJECTION_INTERVAL_MS}ms refresh interval`,
      });
    }
  }

  const crashes = readCrashReports(obsRoot);
  if (crashes.ok) {
    fr.crashes = {
      count: crashes.coverage.files,
      parsed: crashes.coverage.parsed,
      corrupt: crashes.coverage.corrupt,
      expired: crashes.coverage.expired,
    };
  } else {
    fr.crashes = { count: null, error: crashes.reason };
  }

  return fr;
}

const fmtUnknown = (value) => (value === null || value === undefined ? 'unknown' : String(value));

function printFlightRecorderSection(flightRecorder) {
  const { segments, queue, lastProjection, crashes } = flightRecorder;
  const seamText = ['recorder', 'analytics', 'projector', 'evaluation']
    .map((name) => `${name}=${flightRecorder.seams?.[name] ?? 'unknown'}`)
    .join(' ');
  const segmentText = segments.sealed === null
    ? 'unknown'
    : `active=${fmtUnknown(segments.active)} sealed=${fmtUnknown(segments.sealed)} bytes=${fmtUnknown(segments.bytes)}`;
  const lagText = lastProjection.lagMs === null || lastProjection.lagMs === undefined
    ? 'unknown'
    : `lag=${lastProjection.lagMs}ms`;
  const crashText = crashes.count === null || crashes.count === undefined
    ? `unknown${crashes.error ? ` (${crashes.error})` : ''}`
    : String(crashes.count);
  console.log(`[UKit] Flight recorder: stage: ${flightRecorder.stage} | seams: ${seamText}`);
  console.log(`[UKit]   segments: ${segmentText}`);
  console.log(`[UKit]   queue: depth=${fmtUnknown(queue.depth)} dropped=${fmtUnknown(queue.dropped)}`);
  console.log(`[UKit]   last_projection: ${lagText}`);
  console.log(`[UKit]   crashes: ${crashText}`);
  for (const fault of flightRecorder.faults) {
    console.log(`[UKit]   ${fault.severity === 'fail' ? 'FAIL' : 'WARN'}  ${fault.reason}${fault.detail ? ` — ${fault.detail}` : ''}`);
    if (fault.severity === 'fail') {
      console.log(`[UKit]      remedy: ${FLIGHT_FAIL_REMEDY}`);
    }
  }
}

// TASK-006 (BL-008) — Codex surface report. Advisory only: the section prints
// what was measured, never an assumption — hook-surface absence, the
// .codex/agents + .codex/ukit symlink state, the subagents capability cell read
// from manifests/hostCapabilities.yaml (TASK-001 probe values), and the
// advisory enforcement ceiling. It never enters `checks`/`projectChecks`, so
// it can never move the exit code.

// '.codex/agents' ships as a symlink to '../.claude/agents'. readdir follows
// the symlink, so a broken link and a missing real directory collapse into
// the same 'broken' state — readdir failing while the path itself exists
// means the entry is present but unreadable (dangling link, or a file).
async function inspectCodexDirEntry(projectRoot, name) {
  const entryPath = path.join(projectRoot, '.codex', name);
  // lstat (not pathExists/stat): the entry ships as a symlink, and a dangling
  // symlink stats ENOENT — indistinguishable from absent. lstat sees the link
  // itself, so 'broken' reports the dangling-link truth.
  let stat = null;
  try {
    stat = await fs.lstat(entryPath);
  } catch {
    return { state: 'absent', count: null };
  }
  if (!stat.isDirectory() && !stat.isSymbolicLink()) return { state: 'broken', count: null };
  try {
    const entries = await fs.readdir(entryPath);
    return {
      state: 'resolves',
      count: entries.filter((e) => e.endsWith('.md')).length,
    };
  } catch {
    return { state: 'broken', count: null };
  }
}

async function inspectCodexSurface({ projectRoot, packageRoot }) {
  const codexDir = path.join(projectRoot, '.codex');
  if (!(await pathExists(codexDir))) return { installed: false };

  const subagentsCell = { state: null, note: null };
  try {
    const caps = parse(await fs.readFile(
      path.join(packageRoot, 'manifests', 'hostCapabilities.yaml'), 'utf8',
    ));
    const cell = caps?.hosts?.codex?.subagents;
    subagentsCell.state = typeof cell?.state === 'string' ? cell.state : null;
    subagentsCell.note = typeof cell?.note === 'string' ? cell.note
      : typeof cell?.evidence === 'string' ? cell.evidence : null;
  } catch {
    // manifest absent/unreadable — state stays unknown, never assumed.
  }

  return {
    installed: true,
    readme: await pathExists(path.join(codexDir, 'README.md')),
    settings: await pathExists(path.join(codexDir, 'settings.json')),
    settingsLocal: await pathExists(path.join(codexDir, 'settings.local.json')),
    agents: await inspectCodexDirEntry(projectRoot, 'agents'),
    ukit: await inspectCodexDirEntry(projectRoot, 'ukit'),
    subagents: subagentsCell,
  };
}

// A repaired legacy file is migrated by a later memory command, but only while v2,
// auto-migration and the writer are all on. Doctor requires user.json, hence the install.
export function damagedLegacyRemedy({ config, projectId, userFileDamaged } = {}) {
  const migrates = config?.memoryV2?.enabled !== false && config?.memoryV2?.autoMigrate !== false
    && resolveMemoryStage(config, 'writer', { projectId }) !== 'off';
  return `repair or move the file${migrates ? '; a repaired file is picked up by the next `ukit memory list`' : ''}`
    + (userFileDamaged ? '; if you move user.json, run `ukit install` to recreate it' : '');
}

// Lines for `ukit doctor`: cli.json missing / invalid / older than the installed runtime,
// plus the last reason a hook refused to write episodes (episode-cli.json).
export async function inspectEpisodeCli({ projectRoot, runtimeVersion = null }) {
  const readJson = async (rel) => {
    try { return JSON.parse(await fs.readFile(path.join(projectRoot, rel), 'utf8')); } catch { return null; }
  };
  const lines = [];
  const loc = await readJson(path.join('.ukit', 'storage', 'cli.json'));
  const vnum = (v) => (/(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? '')) ?? []).slice(1).map(Number);
  const older = (a, b) => {
    const x = vnum(a); const y = vnum(b);
    if (x.length !== 3 || y.length !== 3) return false;
    for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i];
    // Same core: a prerelease (x.y.z-beta) sorts BEFORE the release (semver).
    const pre = (v) => /^\s*v?\d+\.\d+\.\d+-/.test(String(v ?? ''));
    return pre(a) && !pre(b);
  };
  if (!loc || typeof loc.node !== 'string' || typeof loc.bin !== 'string') {
    lines.push('WARN episode CLI locator (.ukit/storage/cli.json) missing or invalid - rerun ukit install');
  } else if (!(await pathExists(loc.bin)) || !(await pathExists(loc.node))) {
    lines.push('WARN episode CLI locator points at a missing node/bin - rerun ukit install');
  } else if (runtimeVersion && older(loc.version, runtimeVersion)) {
    lines.push(`WARN episode CLI locator is stale (cli.json ${loc.version} < runtime ${runtimeVersion}) - rerun ukit install`);
  }
  const state = await readJson(path.join('.ukit', 'storage', 'learning', 'episode-cli.json'));
  if (state && state.ok === false && state.reason) lines.push(`WARN episodes not written by hooks: ${state.reason} (${state.at ?? 'unknown time'})`);
  const last = await readJson(path.join('.ukit', 'storage', 'learning', 'episode-start-result.json'));
  if (last) {
    if (last.ok === true) lines.push(`episode start trigger: last run ok (recorded=${last.recorded} skipped=${last.skipped} failed=${last.failed}) at ${last.at}`);
    else if (last.ok === false) lines.push(`WARN episode start trigger: last run failed - ${last.reason} (${last.at})`);
    else lines.push(`WARN episode start trigger: last worker never finished (started ${last.at})`);
  }
  return lines;
}

function printCodexSurfaceSection(surface) {
  const mark = (v) => (v ? '✓' : '✗');
  console.log('[UKit] Codex surface checks (advisory — never affects exit code):');
  if (!surface.installed) {
    console.log('[UKit]   -  codex surface not installed (no .codex/ directory — run ukit install to add it)');
    return;
  }
  const entryLine = (label, entry) => {
    if (entry.state === 'resolves') {
      console.log(`[UKit]   ✓  ${label}: resolves${entry.count !== null ? ` (${entry.count} .md)` : ''}`);
    } else if (entry.state === 'broken') {
      console.log(`[UKit]   ✗  ${label}: broken (present but unreadable — rerun ukit install)`);
    } else {
      console.log(`[UKit]   -  ${label}: absent`);
    }
  };
  console.log(`[UKit]   ${mark(surface.readme)}  .codex/README.md`);
  console.log(`[UKit]   ${mark(surface.settings)}  .codex/settings.json`);
  console.log(`[UKit]   ${mark(surface.settingsLocal)}  .codex/settings.local.json`);
  entryLine('.codex/agents', surface.agents);
  entryLine('.codex/ukit', surface.ukit);
  const subagents = surface.subagents;
  console.log(
    `[UKit]   -  codex.subagents capability: ${subagents.state ?? 'unknown'}${subagents.note ? ` — ${subagents.note}` : ''}`,
  );
  console.log('[UKit]   -  hook surface: absent — Codex exposes no hook surface; routing is instruction-mediated via route-task.mjs');
  console.log('[UKit]   -  enforcement ceiling: advisory — codex outcome records carry enforcement: advisory');
}

// --json machine shape: null = unknown (mirrors `ukit telemetry status`).
function flightRecorderJson(flightRecorder) {
  const { segments, queue, lastProjection, crashes } = flightRecorder;
  return {
    stage: flightRecorder.stage,
    seams: { ...flightRecorder.seams },
    segments: {
      active: segments.active,
      sealed: segments.sealed,
      bytes: segments.bytes,
    },
    queue: { depth: queue.depth, dropped: queue.dropped },
    last_projection: {
      projected_at: lastProjection.projectedAt ?? null,
      lag_ms: lastProjection.lagMs,
    },
    crashes: {
      count: crashes.count ?? null,
      ...(crashes.error ? { error: crashes.error } : {}),
    },
    faults: flightRecorder.faults.map((fault) => ({
      severity: fault.severity,
      reason: fault.reason,
      ...(fault.detail ? { detail: fault.detail } : {}),
    })),
  };
}


// TASK-C85-014 (BL-014): recipe-vs-package.json check. A verification recipe
// whose named harness script is absent degrades to a capability-negotiated
// fallback RECEIPT — the report returns the receipt spec verbatim and never
// fabricates a runnable command. Advisory row only: a missing/malformed map
// or an absent harness warns, it never fails the doctor run.
export async function inspectVerificationRecipe({ projectRoot, homeDir = null, builtinPath = null } = {}) {
  const inspection = await inspectVerificationMap({ projectRoot, homeDir, builtinPath });
  if (!inspection.map) {
    return {
      status: 'warn',
      label: `verification-map recipes: unavailable (${inspection.reason || 'no-map'})`,
      detail: 'guard and stop gate fall back to pre-map verification behavior',
      remedy: 'Run ukit install to seed ~/.ukit/playbooks/verification-map.json',
      missing: [],
      checked: 0,
      source: null,
      reason: inspection.reason || 'no-map',
    };
  }
  let scripts = {};
  try {
    const pkg = parseHostJson(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8'));
    scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  } catch {
    scripts = {};
  }
  const check = doctorRecipeCheck({ map: inspection.map, packageJsonScripts: scripts });
  if (check.missing.length === 0) {
    return {
      status: 'ok',
      label: `verification-map recipes: ${check.checked} harness script(s) present`,
      missing: [],
      checked: check.checked,
      source: inspection.source,
      reason: null,
    };
  }
  return {
    status: 'warn',
    label: `verification-map recipes: ${check.missing.length} harness script(s) absent from package.json`,
    missing: check.missing,
    checked: check.checked,
    source: inspection.source,
    reason: 'absent-harness',
  };
}
export async function runDoctor({ packageRoot, projectRoot, argv = [], homeDir = os.homedir(), ompPath = 'omp' }) {
  const unknownFlags = argv.filter((flag) => !KNOWN_FLAGS.has(flag));
  if (unknownFlags.length > 0) {
    throw new Error(`Unknown option: ${unknownFlags[0]}. Supported: ${SUPPORTED_FLAGS_LIST}`);
  }

  if (argv.some((flag) => DOCTOR_HELP_FLAGS.has(flag))) {
    printDoctorHelp();
    return;
  }

  // Standalone maintenance surface: prune stale project-registry entries (counts only).
  if (argv.includes('--prune-registry')) {
    const dryRun = argv.includes('--dry-run');
    const r = await pruneRegistry({ homeDir, dryRun, keepRoots: [projectRoot] });
    console.log(`[UKit] registry prune${dryRun ? ' (dry-run, nothing written)' : ''}: status=${r.status} total=${r.total} stale=${r.stale} removed=${r.removed} keptWithMemory=${r.keptWithMemory} unproven=${r.unproven}`);
    if (r.status !== 'ok' && r.status !== 'no-registry') process.exitCode = 1;
    return;
  }

  // TASK-006 / FR-006 — `--json` is a machine surface: emit ONLY the permission
  // report object (plus TASK-016's flight-recorder snapshot), exit 1 when any
  // FAIL class fires.
  if (argv.includes('--json')) {
    const permissionReport = await inspectPermissions({ projectRoot, ompPath });
    const { config: jsonRuntimeConfig } = await inspectRuntimeConfig(projectRoot, { homeDir });
    const flightRecorder = await inspectFlightRecorderDisk({ projectRoot, config: jsonRuntimeConfig });
    console.log(JSON.stringify({
      permissions: permissionReport,
      flight_recorder: flightRecorderJson(flightRecorder),
    }, null, 2));
    const flightFailed = flightRecorder.faults.some((fault) => fault.severity === 'fail');
    if (permissionReport.failures.length > 0 || flightFailed) process.exitCode = 1;
    return;
  }

  // TASK-002 / FR-003 — `--conformance` is a standalone diagnostic surface: it
  // prints the enforcement-class matrix from manifests/engineConformance.yaml
  // and returns. Missing/malformed manifest degrades to an `unavailable` line;
  // it never throws and never affects the exit code (advisory report only).
  if (argv.includes('--conformance')) {
    const conformancePath = path.join(packageRoot, 'manifests', 'engineConformance.yaml');
    let conformance = null;
    let unavailableReason = null;
    try {
      conformance = parse(await fs.readFile(conformancePath, 'utf8'));
    } catch (error) {
      unavailableReason = error?.code === 'ENOENT'
        ? 'manifests/engineConformance.yaml not found'
        : (error?.message ?? String(error));
    }
    const classes = conformance?.classes;
    if (!unavailableReason && (conformance?.version !== 1 || !classes || typeof classes !== 'object')) {
      unavailableReason = 'unexpected manifest shape (expected version: 1 with classes)';
    }
    if (unavailableReason) {
      console.log(`[UKit]   conformance: unavailable (${unavailableReason})`);
      return;
    }
    console.log('[UKit] Engine conformance matrix:');
    for (const [className, classEntry] of Object.entries(classes)) {
      const hosts = classEntry?.hosts ?? {};
      for (const [host, cell] of Object.entries(hosts)) {
        const detail = cell?.evidence ?? cell?.note;
        console.log(`[UKit]   ${host} · ${className}: ${cell?.support ?? 'unknown'}${detail ? ` (${detail})` : ''}`);
      }
    }
    return;
  }

  const pathConfig = buildPathConfig({ packageRoot, projectRoot });
  const runtimePaths = buildRuntimePaths(projectRoot);
  const manifest = await loadManifest(pathConfig.manifestPath);
  const stack = await detectStack(projectRoot);
  const providers = await detectProviders(projectRoot);
  const installMeta = await readInstallMetadata(pathConfig.installMetaPath);
  const runtimeConfigInspection = await inspectRuntimeConfig(projectRoot, { homeDir });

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
    // FR-025 / W2-A02 — POSIX line counting: a trailing '\n' terminates the last
    // line, it does not start a new one. `split('\n').length` off-by-ones every
    // well-formed file; strip one terminator first (600-line file → 600, not 601).
    worklogLineCount = content === '' ? 0 : content.replace(/\n$/, '').split('\n').length;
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
    // What the hosts read: an install that put them there and a project that lost them is broken.
    ...(trackedPaths.includes('CLAUDE.md') ? { claudeRulesExist: await pathExists(path.join(projectRoot, 'CLAUDE.md')) } : {}),
    ...(trackedPaths.some((entry) => entry.startsWith('.claude/agents/'))
      ? { claudeAgentsDirExists: await fs.stat(path.join(projectRoot, '.claude', 'agents')).then((s) => s.isDirectory(), () => false) }
      : {}),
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

  // TASK-044 — typed PROJECT_IMPORTANT.md checks (spec §14). Each failure
  // carries a class: install-repairable | owner-action | advisory-host-limit.
  const INSTALL_REPAIR = 'Run ukit install';
  const piInspection = await inspectProjectImportant({
    projectRoot,
    config: runtimeConfigInspection.config,
  });
  const piWiring = await inspectProjectImportantWiring(projectRoot, { trackedPaths });
  const piState = piInspection.state;

  const contentCheck = (failedState, label, remedy) => ({
    label,
    passed: piState !== failedState && piState !== 'missing' && piState !== 'unsafe-type' && piState !== 'unreadable',
    applicable: piState !== 'missing' && piState !== 'unsafe-type' && piState !== 'unreadable',
    failed: piState === failedState,
    remediationClass: 'owner-action',
    remedy,
  });

  // Install will not write through such a link, so "run ukit install" would change nothing.
  const settingsLinkBlocked = await linkedFileInProject(projectRoot, path.join(projectRoot, '.claude', 'settings.json')) === null;
  const projectChecks = [
    // Without the record UKit cannot tell its own files from the owner's, so its absence never reads as a pass.
    {
      label: 'Install record .claude/ukit/.ukit/install.json (which files UKit owns)',
      passed: installMeta !== null,
      applicable: checks.ukitStateDirExists,
      remediationClass: 'install-repairable',
      remedy: `${INSTALL_REPAIR} to rebuild the missing .claude/ukit/.ukit/install.json`,
    },
    {
      label: 'PROJECT_IMPORTANT.md exists',
      passed: piState !== 'missing',
      failed: piState === 'missing',
      remediationClass: 'install-repairable',
      remedy: INSTALL_REPAIR,
    },
    {
      label: 'PROJECT_IMPORTANT.md is a regular non-symlink file',
      passed: piState !== 'unsafe-type' && piState !== 'missing',
      failed: piState === 'unsafe-type',
      applicable: piState !== 'missing',
      remediationClass: 'owner-action',
      remedy: 'Replace PROJECT_IMPORTANT.md with a regular file at the project root.',
    },
    {
      label: 'PROJECT_IMPORTANT.md is readable',
      passed: piState !== 'unreadable' && piState !== 'missing' && piState !== 'unsafe-type',
      failed: piState === 'unreadable',
      applicable: piState !== 'missing' && piState !== 'unsafe-type',
      remediationClass: 'advisory-host-limit',
      remedy: 'Check PROJECT_IMPORTANT.md file permissions; the host cannot read it.',
    },
    contentCheck('invalid-utf8', 'PROJECT_IMPORTANT.md is valid UTF-8',
      'Save PROJECT_IMPORTANT.md as valid UTF-8 without changing its intended content.'),
    contentCheck('unsafe-control', 'PROJECT_IMPORTANT.md free of unsupported control characters',
      'Remove unsupported control characters from PROJECT_IMPORTANT.md.'),
    contentCheck('empty', 'PROJECT_IMPORTANT.md is not empty',
      'Add project-owner instructions to PROJECT_IMPORTANT.md.'),
    contentCheck('oversized', 'PROJECT_IMPORTANT.md within 6,000 characters',
      'Shorten PROJECT_IMPORTANT.md to 6,000 characters or fewer (UTF-16 units; an emoji counts 2).'),
    contentCheck('secret-blocked', 'PROJECT_IMPORTANT.md free of unallowlisted secrets',
      'Redact the secret or explicitly allowlist it.'),
    {
      label: 'Runtime module .claude/ukit/runtime/project-important.mjs',
      passed: piWiring.claude.runtimeModule,
      failed: !piWiring.claude.runtimeModule,
      remediationClass: 'install-repairable',
      remedy: INSTALL_REPAIR,
    },
    {
      label: 'Hook wrapper .claude/hooks/project-important.sh installed and executable',
      passed: piWiring.claude.hookInstalled && piWiring.claude.hookExecutable,
      failed: !(piWiring.claude.hookInstalled && piWiring.claude.hookExecutable),
      remediationClass: 'install-repairable',
      remedy: INSTALL_REPAIR,
    },
    {
      label: 'Claude settings SessionStart order (project-important first)',
      passed: piWiring.claude.settingsWired,
      failed: !piWiring.claude.settingsWired,
      remediationClass: settingsLinkBlocked ? 'owner-action' : 'install-repairable',
      remedy: settingsLinkBlocked
        ? '.claude/settings.json is a link that leaves the project or leads nowhere, so ukit install does not write it. Replace it with a regular file, or point it at a file inside the project, then run ukit install.'
        : INSTALL_REPAIR,
    },
  ];
  // An interrupted install and a damaged native binary are only listed when they exist; the next install repairs both.
  const journal = await readJournal(pathConfig.installMetaPath);
  if (describeInterruption(journal)) {
    projectChecks.push({
      label: `Last install or update finished (it stopped in phase "${journal.phase ?? 'unknown'}"${journal.operation?.id ? `, ${journal.operation.id}` : ''})`,
      passed: false,
      failed: true,
      remediationClass: 'install-repairable',
      remedy: `${INSTALL_REPAIR} to resume it, unless one is running right now`,
    });
  }
  // A hook or module that is gone is skipped at run time, so the guard it carried is off while its setting reads on.
  const scripts = trackedPaths.filter((p) => /^\.claude\/(hooks|ukit\/(runtime|index))\//.test(p));
  const present = await Promise.all(scripts.map((p) => pathExists(path.join(projectRoot, p))));
  const gone = scripts.filter((_, i) => !present[i]);
  if (gone.length) {
    projectChecks.push({
      label: `Installed hook and runtime files are present (missing ${gone.length}: ${gone.slice(0, 3).join(', ')}${gone.length > 3 ? ', ...' : ''})`,
      passed: false,
      failed: true,
      remediationClass: 'install-repairable',
      remedy: `${INSTALL_REPAIR} to put them back`,
    });
  }
  const nativeDir = path.join(projectRoot, '.claude', 'ukit', 'native');
  const nativeManifest = await fs.readFile(path.join(nativeDir, 'manifest.json'), 'utf8').then(JSON.parse).catch(() => null);
  const nativeSha = nativeManifest?.sha256 ? await sha256File(path.join(nativeDir, binaryNameFor(process.platform))).catch(() => null) : null;
  if (nativeSha && nativeSha !== nativeManifest.sha256) {
    projectChecks.push({
      label: 'Native binary matches its recorded digest (checksum-mismatch: it is not used, the JavaScript fallback runs)',
      passed: false,
      failed: true,
      remediationClass: 'install-repairable',
      remedy: `${INSTALL_REPAIR} to put the packaged binary back`,
    });
  }
  if (piWiring.omp.installed) {
    projectChecks.push({
      label: 'omp bridge session_start order (project-important first)',
      passed: piWiring.omp.wired,
      failed: !piWiring.omp.wired,
      remediationClass: 'install-repairable',
      remedy: INSTALL_REPAIR,
    });
  }
  if (piWiring.codex.installed) {
    projectChecks.push({
      label: 'Codex fallback present (AGENTS.md owner-instructions section)',
      passed: piWiring.codex.wired,
      failed: !piWiring.codex.wired,
      remediationClass: 'install-repairable',
      remedy: INSTALL_REPAIR,
    });
  }
  // SPEC FR-007 — a leftover opencode.json is a WARN row: advisory only, never a
  // FAIL, never auto-fixed. Removal is the user's manual action.
  const opencodeArtifacts = findOpencodeArtifacts(projectRoot);
  if (opencodeArtifacts.length > 0) {
    projectChecks.push({
      label: opencodeSteerMessage(opencodeArtifacts),
      passed: true,
      severity: 'warning',
      remediationClass: 'advisory',
      remedy: 'Remove it manually: rm opencode.json',
    });
  }

  const { contextWindowTokens } = deriveHostBudget(runtimeConfigInspection.config?.compact);
  const ignoredWindow = describeIgnoredWindow(runtimeConfigInspection.config?.compact, await readUserWindow(homeDir));
  if (ignoredWindow) {
    projectChecks.push({
      label: ignoredWindow,
      passed: true,
      severity: 'warning',
      remediationClass: 'advisory',
      remedy: 'Keep one compact.contextWindowTokens, in the project: the window your model really accepts, or 240000.',
    });
  }
  for (const override of windowOverrides({ projectRoot, homeDir, windowTokens: contextWindowTokens })) {
    projectChecks.push({
      label: describeWindowOverride(override, contextWindowTokens),
      passed: true,
      severity: 'warning',
      remediationClass: 'advisory',
      remedy: override.key === 'CLAUDE_CODE_DISABLE_1M_CONTEXT'
        ? 'Nothing to do unless `/context` in Claude Code shows a smaller window than you set.'
        : `Remove ${override.key} there if you want the window UKit sets. UKit does not change that file.`,
    });
  }

  const memoryRecordsPath = buildRuntimePaths(projectRoot).memoryV2RecordsPath;
  if (['corrupt', 'unsupported-schema'].includes((await readRecordStore(memoryRecordsPath)).state)) {
    projectChecks.push({
      label: `cannot read ${memoryRecordsPath} - damaged or from a newer UKit`,
      passed: false,
      severity: 'warning',
      remediationClass: 'advisory',
      remedy: 'run `ukit memory doctor`',
    });
  }

  const legacyInUse = runtimeConfigInspection.config?.memoryV2?.enabled === false || !(await pathExists(memoryRecordsPath));
  const damagedLegacy = await unreadLegacyFiles(projectRoot, { legacyInUse });
  if (damagedLegacy.length > 0) {
    projectChecks.push({
      label: `cannot read ${damagedLegacy.join(', ')} - damaged, its memory is not in use`,
      passed: false,
      severity: 'warning',
      remediationClass: 'advisory',
      remedy: damagedLegacyRemedy({
        config: runtimeConfigInspection.config,
        projectId: (await resolveProjectIdentity(projectRoot, { homeDir, mint: false }).catch(() => null))?.projectId,
        userFileDamaged: damagedLegacy.includes(runtimePaths.userMemoryPath),
      }),
    });
  }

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
  if ('claudeRulesExist' in checks) console.log(`[UKit]   ${ok(checks.claudeRulesExist)}  CLAUDE.md`);
  if ('claudeAgentsDirExists' in checks) console.log(`[UKit]   ${ok(checks.claudeAgentsDirExists)}  .claude/agents/`);
  if (codexAdapterTracked) {
    console.log(`[UKit]   ${ok(checks.codexReadmeExists)}  .codex/README.md`);
    console.log(`[UKit]   ${ok(checks.codexSettingsExists)}  .codex/settings.json`);
    console.log(`[UKit]   ${ok(checks.codexSettingsLocalExists)}  .codex/settings.local.json`);
  }
  console.log(`[UKit]   ${ok(checks.allProvidersConfigured)}  All providers configured`);
  // Advisory: the .sh hooks (prompt routing, command guards) are run by bash, which e.g. Alpine does not ship.
  // Windows resolves Git Bash separately and warns per hook (hook-process.mjs).
  if (process.platform !== 'win32') {
    const onPath = await Promise.all((process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
      .map((dir) => pathExists(path.join(dir, 'bash'))));
    if (!onPath.includes(true)) {
      console.log('[UKit]   ✗  bash on PATH (warning): UKit shell hooks (prompt routing, command guards) cannot run; install bash');
    }
  }

  // FR-011 — user-layer health (~/.ukit). Advisory only: a missing or broken
  // user layer never fails the project report.
  const userPaths = buildUserPaths({ homeDir });
  if (!(await pathExists(userPaths.userRoot))) {
    console.log('[UKit] User layer: not seeded (run ukit install)');
  } else {
    const userConfigState = !runtimeConfigInspection.user.exists
      ? 'absent'
      : runtimeConfigInspection.user.parseError
        ? 'invalid'
        : 'ok';
    const userPlaybooks = await loadPlaybooks(userPaths.playbooksDir);
    const userStats = await userMemoryStats({ homeDir });
    console.log(
      `[UKit] User layer: present (${userPaths.userRoot}) | config: ${userConfigState} | playbooks: ${userPlaybooks.size} | memory records: ${userStats.total}`,
    );
  }

  // TASK-016 / SPEC §5 DF2-FR16 — flight-recorder health read cold from disk.
  // Read-only: no recorder spawn, no writes. FAIL-class faults join
  // projectChecks so they print remedies and block the exit code; WARNs stay
  // advisory and never do.
  const flightRecorder = await inspectFlightRecorderDisk({
    projectRoot,
    config: runtimeConfigInspection.config,
  });
  printFlightRecorderSection(flightRecorder);
  for (const fault of flightRecorder.faults) {
    if (fault.severity !== 'fail') continue;
    projectChecks.push({
      label: `Flight recorder: ${fault.reason}`,
      passed: false,
      remediationClass: 'owner-action',
      remedy: FLIGHT_FAIL_REMEDY,
    });
  }

  console.log('[UKit] Project rules checks:');
  for (const check of projectChecks) {
    if (check.applicable === false) continue;
    const severity = check.severity === 'warning' ? ' (warning)' : '';
    console.log(`[UKit]   ${ok(check.passed)}  ${check.label}${severity}`);
    if (check.remedy && check.severity === 'warning') {
      console.log(`[UKit]      remedy: ${check.remedy}`);
    }
  }

  // TASK-011 / SPEC §8 (FR-007): unattended-mode checks — same remediation-class
  // shape as projectChecks; install-repairable/owner-action failures block the
  // exit code, advisory never does.
  const unattended = await inspectUnattendedMode({ projectRoot, ompPath });
  console.log('[UKit] Unattended-mode checks:');
  for (const check of unattended.checks) {
    if (check.applicable === false) continue;
    console.log(`[UKit]   ${ok(check.passed)}  ${check.label}`);
    if (check.detail) console.log(`[UKit]      detail: ${check.detail}`);
    if (!check.passed && check.remedy) {
      console.log(`[UKit]      remedy: ${check.remedy}`);
    }
  }

  // TASK-006 / FR-006 — unified permission report. Compact section by default,
  // full per-host table under --permissions. FAIL classes block the exit code.
  const permissionReport = await inspectPermissions({ projectRoot, ompPath });
  printPermissionSection(permissionReport, { verbose: argv.includes('--permissions') });

  // TASK-004 / FR-005 — hook-chain failure-taxonomy watch. Advisory only:
  // warnings render as ✗ + (warning) but never enter the blocking set below.
  const hookChainHealth = await inspectHookChainHealth({ projectRoot });
  console.log('[UKit] Hook-chain checks:');
  {
    const sev = hookChainHealth.severity === 'warning' ? ' (warning)' : hookChainHealth.severity === 'info' ? ' (info)' : '';
    console.log(`[UKit]   ${ok(hookChainHealth.passed)}  ${hookChainHealth.label}${sev}`);
    if (hookChainHealth.detail) console.log(`[UKit]      detail: ${hookChainHealth.detail}`);
    if (hookChainHealth.remedy && (!hookChainHealth.passed || hookChainHealth.severity === 'warning')) {
      console.log(`[UKit]      remedy: ${hookChainHealth.remedy}`);
    }
  }

  // TASK-006 (BL-008) — codex surface report. Statements, never assumptions:
  // what is on disk and what the manifests record. Advisory only — it never
  // enters `checks` or `projectChecks` and cannot move the exit code.
  printCodexSurfaceSection(await inspectCodexSurface({ projectRoot, packageRoot }));

  // 3.5.4 — episode CLI locator. Advisory: a missing/stale cli.json makes episode hooks
  // fall back to a PATH `ukit` (refused when older than the runtime).
  if (installMeta) {
    for (const line of await inspectEpisodeCli({ projectRoot, runtimeVersion: installMeta.version })) {
      console.log(`[UKit] ${line}`);
    }
  }


  // Lean technical intelligence — optional status line, never moves the exit code.
  if (installMeta) {
    try {
      const { inspectIntelForDoctor } = await import('./intel.js');
      const line = await inspectIntelForDoctor({ projectRoot, homeDir });
      if (line) console.log(`[UKit] ${line}`);
    } catch { /* optional */ }
  }

  // TASK-C85-014 (BL-014) — verification-map recipe check. Advisory only:
  // warn rows never enter the blocking set and never fabricate a command —
  // a recipe naming an absent harness prints its fallback RECEIPT spec.
  {
    const recipe = await inspectVerificationRecipe({ projectRoot, homeDir });
    console.log('[UKit] Verification-map checks (advisory — does not affect exit code):');
    // Most projects have no such scripts: that is a fact about the project, not a fault to repair.
    const optional = recipe.reason === 'absent-harness';
    const sev = recipe.status === 'warn' && !optional ? ' (warning)' : '';
    console.log(`[UKit]   ${optional ? '-' : ok(recipe.status === 'ok')}  ${recipe.label}${sev}`);
    if (recipe.detail) console.log(`[UKit]      detail: ${recipe.detail}`);
    for (const entry of recipe.missing ?? []) {
      console.log(`[UKit]      missing: ${entry.artifactClass} → package.json script '${entry.script}'`);
      if (entry.fallback) console.log(`[UKit]      fallback: ${entry.fallback}`);
    }
    if (recipe.remedy && recipe.status === 'warn') {
      console.log(`[UKit]      remedy: ${recipe.remedy}`);
    }
    if (optional) {
      console.log('[UKit]      optional: nothing to fix. Without the script UKit accepts the fallback receipt above; a script with that name is used when you add one.');
    }
  }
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
      resolved = await resolveGatewayBaseUrl({ projectRoot, homeDir });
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
        keyInfo = await resolveGatewayApiKey({ projectRoot, homeDir });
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

  // FR-007: doc-contract checks (DOC-203 validator) — only when the project root
  // carries manifests/documentation.yaml (doc-governed maintainer repo). Downstream
  // projects get a skip advisory; error-severity failures block via exitCode 1,
  // warnings are advisory only.
  let docContractErrors = false;
  if (argv.includes('--docs')) {
    const docManifestPath = path.join(projectRoot, 'manifests', 'documentation.yaml');
    if (!(await pathExists(docManifestPath))) {
      console.log('');
      console.log('[UKit] Doc contract checks — not a doc-governed project — skipped (no manifests/documentation.yaml).');
    } else {
      const report = await runDocContractChecks({ rootDir: projectRoot });
      console.log('');
      console.log('[UKit] Doc contract checks:');
      for (const check of report.checks) {
        const mark = check.skipped ? '-' : ok(check.passed);
        const severity = check.severity === 'warning' ? ' (warning)' : '';
        console.log(`[UKit]   ${mark}  ${check.label}${severity}`);
        if (check.detail) console.log(`[UKit]      detail: ${check.detail}`);
        if (check.remedy && (!check.passed || check.severity === 'warning')) {
          console.log(`[UKit]      remedy: ${check.remedy}`);
        }
      }
      console.log(
        `[UKit]   summary: ${report.summary.passed} passed, ${report.summary.errors} errors, ${report.summary.warnings} warnings, ${report.summary.skipped} skipped`,
      );
      docContractErrors = report.summary.errors > 0;
    }
  }

  const allPassed = Object.values(checks).every(Boolean);
  const failedProjectChecks = projectChecks.filter(
    (check) => check.applicable !== false && !check.passed,
  );
  const failedUnattendedChecks = unattended.checks.filter(
    (check) => check.applicable !== false && !check.passed,
  );
  const failedPermissionChecks = permissionReport.checks.filter(
    (check) => check.applicable !== false && !check.passed && check.severity !== 'info' && check.severity !== 'warning',
  );
  const allFailedChecks = [...failedProjectChecks, ...failedUnattendedChecks, ...failedPermissionChecks];
  const blockingFailures = allFailedChecks.filter(
    (check) => check.remediationClass === 'install-repairable' || check.remediationClass === 'owner-action',
  );

  if (allFailedChecks.length > 0) {
    console.log('[UKit] Remedies:');
    for (const check of allFailedChecks) {
      console.log(`[UKit]   - [${check.remediationClass}] ${check.remedy}`);
    }
  }

  if (!allPassed || blockingFailures.length > 0 || docContractErrors) {
    console.log('[UKit] Some checks failed.');
    if (!allPassed && blockingFailures.length === 0) {
      console.log('[UKit] Re-run `ukit install` to repair install-managed files.');
    }
    process.exitCode = 1;
  } else {
    console.log('[UKit] All checks passed.');
  }
}

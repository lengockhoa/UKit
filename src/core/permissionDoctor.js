import path from 'node:path';
import fs from 'node:fs/promises';
import { parse } from 'yaml';
import { pathExists } from './fileOps.js';
import { VALID_PERMISSION_MODES } from './runtimeConfig.js';
import {
  compilePermissionPolicy,
  PERMISSION_HOSTS,
  CANONICAL_DENY,
} from './permissionPolicy.js';
import { findOpencodeArtifacts, opencodeSteerMessage } from './opencodeSteer.js';

// TASK-006 / SPEC §5 FR-006 — unified permission report across claude/omp/codex
// UKit-managed surfaces. Reads the live surfaces, compiles the semantic policy
// (single source of truth — drift between render and doctor is impossible), and
// emits { declared, effective, hosts, checks, failures } for both the human
// doctor section and `--json`.
//
// FAIL classes (each → named failing check + report.failures entry + exit 1):
//   unattended-prompt            prompt/ask reachable while permissionMode=unattended
//   omp-approval-mode-not-pinned omp approvalMode ≠ 'yolo' under unattended
//   deny-loss                    canonical deny entry missing from a host surface
//   unsafe-eval-mismatch         surface eval approval ≠ compiled evalPosture
//   unrendered-token             literal {{token}} left in a rendered artifact
// INFO: reachable prompts under interactive/safe-auto. SKIP: absent host surface.

const UNRESOLVED_TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

// Bounded scan list — UKit-managed rendered artifacts only (SPEC §6 perf).
const RENDERED_ARTIFACTS = [
  '.omp/config.yml',
  '.claude/settings.json',
  '.claude/settings.local.json',
  '.codex/settings.json',
  '.codex/settings.local.json',
];

async function readOmpConfig(projectRoot) {
  const configPath = path.join(projectRoot, '.omp', 'config.yml');
  try {
    const text = await fs.readFile(configPath, 'utf8');
    const parsed = parse(text);
    return { exists: true, parsed: parsed && typeof parsed === 'object' ? parsed : {}, parseError: null };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, parsed: null, parseError: null };
    return { exists: true, parsed: null, parseError: error?.message ?? String(error) };
  }
}

// FR-025 / W2-C3 — corrupt `.ukit/storage/config.json` / `.claude/settings.json`
// are exactly what doctor exists to diagnose: readJsonIfExists would throw the
// SyntaxError and kill the run, so both surface reads stay tolerant and the
// parse error is reported back as a finding instead.
async function readRuntimeConfigSurface(projectRoot) {
  const configPath = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  try {
    return { exists: true, parsed: JSON.parse((await fs.readFile(configPath, 'utf8')).replace(/^\uFEFF/, '')), parseError: null };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, parsed: null, parseError: null };
    return { exists: true, parsed: null, parseError: error?.message ?? String(error) };
  }
}

async function readClaudeSurface(projectRoot) {
  const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
  let settings = null;
  let exists = false;
  let parseError = null;
  try {
    settings = JSON.parse((await fs.readFile(settingsPath, 'utf8')).replace(/^\uFEFF/, ''));
    exists = true;
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      exists = true;
      parseError = error?.message ?? String(error);
    }
  }
  // A corrupt file yields no usable surface — present stays false so the corrupt
  // file's finding (its own check) is not masked as a phantom "no permissions"
  // surface or inflated into per-entry deny-loss noise.
  const permissions = parseError ? null : settings?.permissions;
  if (!permissions || typeof permissions !== 'object') {
    return { exists, parseError, present: false, deny: [], allow: [], ask: [] };
  }
  const list = (key) => (Array.isArray(permissions[key]) ? permissions[key].filter((e) => typeof e === 'string') : []);
  return {
    exists,
    parseError,
    present: true,
    deny: list('deny'),
    allow: list('allow'),
    ask: list('ask'),
  };
}

async function scanUnresolvedTokens(projectRoot) {
  const hits = [];
  for (const relPath of RENDERED_ARTIFACTS) {
    let text;
    try {
      text = await fs.readFile(path.join(projectRoot, relPath), 'utf8');
    } catch {
      continue; // absent artifact — not a token hit
    }
    for (const match of text.matchAll(UNRESOLVED_TOKEN_PATTERN)) {
      hits.push({ file: relPath, token: match[1] });
    }
  }
  return hits;
}

export async function inspectPermissions({ projectRoot, ompPath = 'omp' }) {
  const runtimeConfigSurface = await readRuntimeConfigSurface(projectRoot);
  const runtimeConfig = runtimeConfigSurface.parseError ? null : runtimeConfigSurface.parsed;
  const declaredRaw = runtimeConfig?.orchestration?.permissionMode;
  const declared = declaredRaw === undefined ? 'unattended' : declaredRaw;
  // Corrupt config → declared mode is unreadable, not 'unattended (default)':
  // failing modeValid keeps corruption from masquerading as a healthy default.
  const modeValid = !runtimeConfigSurface.parseError && VALID_PERMISSION_MODES.has(declared);
  const allowUnsafeEval = runtimeConfig?.orchestration?.allowUnsafeEval === true;

  // --- Surface reads ---------------------------------------------------------
  const omp = await readOmpConfig(projectRoot);
  const ompTools = omp.parsed?.tools ?? {};
  const approvalMap = ompTools.approval && typeof ompTools.approval === 'object' ? ompTools.approval : {};
  const bashPatterns = Array.isArray(omp.parsed?.bash?.patterns) ? omp.parsed.bash.patterns : [];

  const ompDeny = bashPatterns
    .filter((e) => e && e.approval === 'deny' && typeof e.match === 'string')
    .map((e) => e.match);
  const ompAllow = bashPatterns
    .filter((e) => e && e.approval === 'allow' && typeof e.match === 'string')
    .map((e) => e.match);
  // Reachable prompt/ask entries on the omp surface — named so the report can
  // point at the offending key instead of a bare count.
  const ompPromptEntries = [];
  if (ompTools.approvalMode === 'prompt' || ompTools.approvalMode === 'ask') {
    ompPromptEntries.push('tools.approvalMode');
  }
  for (const [key, value] of Object.entries(approvalMap)) {
    if (value === 'prompt' || value === 'ask') ompPromptEntries.push(`tools.approval.${key}`);
  }
  for (const entry of bashPatterns) {
    if (entry && (entry.approval === 'prompt' || entry.approval === 'ask')) {
      ompPromptEntries.push(`bash.patterns:${entry.match ?? '?'}`);
    }
  }
  const ompEvalSurface = approvalMap.eval;

  const claude = await readClaudeSurface(projectRoot);
  const codexPresent = await pathExists(path.join(projectRoot, '.codex'));

  // --- Per-host compiled policy ---------------------------------------------
  const hosts = {};
  const policies = {};
  const surfaceInput = {
    omp: omp.exists
      ? {
          deny: ompDeny,
          allow: ompAllow,
          ask: ompPromptEntries,
          // compile throws on non-allow/deny values — prompt/ask eval is already
          // counted as a reachable prompt, so only feed the compiler a real
          // posture value.
          ...(ompEvalSurface === 'allow' || ompEvalSurface === 'deny'
            ? { evalApproval: ompEvalSurface }
            : {}),
        }
      : null,
    claude: claude.present
      ? { deny: claude.deny, allow: claude.allow, ask: claude.ask }
      : null,
    codex: codexPresent ? {} : null,
  };

  for (const host of PERMISSION_HOSTS) {
    const present = surfaceInput[host] !== null;
    if (!present) {
      hosts[host] = { present: false, enforcement: host === 'codex' ? 'report-only' : 'enforced' };
      continue;
    }
    let policy = null;
    let compileError = null;
    if (modeValid) {
      try {
        policy = compilePermissionPolicy({
          permissionMode: declared,
          allowUnsafeEval,
          host,
          surfaces: surfaceInput[host],
        });
      } catch (error) {
        compileError = error?.message ?? String(error);
      }
    }
    policies[host] = policy;

    const surfaceDeny = surfaceInput[host]?.deny ?? [];
    const denySet = new Set(surfaceDeny);
    const denyMissing = CANONICAL_DENY
      .map((c) => c[host])
      .filter((entry) => typeof entry === 'string' && !denySet.has(entry));

    const promptCount = host === 'omp'
      ? ompPromptEntries.length
      : (surfaceInput[host]?.ask ?? []).length;

    hosts[host] = {
      present: true,
      enforcement: policy?.enforcement ?? (host === 'codex' ? 'report-only' : 'enforced'),
      effectiveMode: policy?.effectiveMode ?? declared,
      allowsPrompts: policy?.allowsPrompts ?? null,
      promptCount,
      promptEntries: surfaceInput[host]?.ask ?? [],
      denyCount: surfaceDeny.length,
      denyMissing,
      evalPosture: policy?.evalPosture ?? null,
      evalSurface: host === 'omp' ? (ompEvalSurface ?? null) : null,
      warnings: policy?.warnings ?? [],
      ...(compileError ? { compileError } : {}),
    };
  }

  const unresolvedTokens = await scanUnresolvedTokens(projectRoot);
  const legacyArtifacts = findOpencodeArtifacts(projectRoot);

  // --- Checks ----------------------------------------------------------------
  const failures = [];
  const anySurface = PERMISSION_HOSTS.some((h) => hosts[h].present);
  const totalPrompts = PERMISSION_HOSTS.reduce((n, h) => n + (hosts[h].promptCount ?? 0), 0);
  const promptsFail = declared === 'unattended' && totalPrompts > 0;
  // Report-only hosts (codex) have no permission surface by design — counting
  // their canonical deny set as "missing" would make deny-loss FAIL permanent
  // with an impossible remedy. Only enforced surfaces feed deny-loss.
  const denyMissingAll = PERMISSION_HOSTS
    .filter((h) => hosts[h].enforcement === 'enforced')
    .flatMap((h) => (hosts[h].denyMissing ?? []).map((entry) => `${h}:${entry}`));
  const evalMismatch = PERMISSION_HOSTS.some((h) =>
    (hosts[h].warnings ?? []).includes('unsafe-eval-mismatch'));
  const driftWarnings = PERMISSION_HOSTS.flatMap((h) =>
    (hosts[h].warnings ?? [])
      .filter((w) => w !== 'unsafe-eval-mismatch' && w !== 'prompt-reachable-under-unattended')
      .map((w) => `${h}:${w}`));

  // TASK-003 / cycle-41 — C34/C35 blind spot: literal prompt/ask counting never
  // sees `approvalMode: write` or a missing pin, yet unattended still needs the
  // yolo pin (C35 decided; here we only detect drift, never re-litigate it).
  const pinApplicable = omp.exists && declared === 'unattended';
  const pinFail = pinApplicable && ompTools.approvalMode !== 'yolo';

  // Preserved-pattern audit — omp bash.patterns deny/allow entries outside the
  // canonical set (post-TASK-001 shape) are merges carrying legacy/custom
  // rules; visible as advisory, never a FAIL.
  const canonicalOmpMatches = new Set(
    CANONICAL_DENY.map((c) => c.omp).filter((m) => typeof m === 'string'),
  );
  const preservedPatternMatches = bashPatterns
    .filter(
      (e) =>
        e &&
        (e.approval === 'deny' || e.approval === 'allow') &&
        typeof e.match === 'string' &&
        !canonicalOmpMatches.has(e.match) &&
        // the template's own trailing catch-all allow is rendered, not preserved
        !(e.match === '*' && e.approval === 'allow'),
    )
    .map((e) => e.match);

  if (promptsFail) failures.push('unattended-prompt');
  if (pinFail) failures.push('omp-approval-mode-not-pinned');
  if (denyMissingAll.length > 0) failures.push('deny-loss');
  if (evalMismatch) failures.push('unsafe-eval-mismatch');
  if (unresolvedTokens.length > 0) failures.push('unrendered-token');
  if (!modeValid) failures.push('invalid-permission-mode');
  if (runtimeConfigSurface.parseError) failures.push('corrupt-runtime-config');
  if (claude.parseError) failures.push('corrupt-claude-settings');

  const check = (label, passed, remediationClass, remedy, extra = {}) => ({
    label,
    passed,
    failed: !passed,
    remediationClass,
    remedy,
    ...extra,
  });

  const checks = [
    check(
      'runtime config.json parses',
      !runtimeConfigSurface.parseError,
      'owner-action',
      'Fix or remove .ukit/storage/config.json — invalid JSON hides the declared permissionMode.',
      {
        detail: runtimeConfigSurface.parseError
          ? `corrupt: ${runtimeConfigSurface.parseError}`
          : runtimeConfigSurface.exists
            ? 'parsed'
            : 'absent (defaults apply)',
      },
    ),
    check(
      'permission mode declared and valid',
      modeValid,
      'owner-action',
      `Set orchestration.permissionMode in .ukit/storage/config.json to one of: ${[...VALID_PERMISSION_MODES].join(', ')}.`,
      {
        detail: runtimeConfigSurface.parseError
          ? 'declared: unreadable (corrupt config.json) → effective: unknown'
          : `declared: ${declared}${declaredRaw === undefined ? ' (default)' : ''} → effective: ${modeValid ? declared : 'unknown'}`,
      },
    ),
    check(
      'no prompts reachable under unattended mode',
      !promptsFail,
      'owner-action',
      'Run ukit install to strip prompt/ask approvals, or switch orchestration.permissionMode to interactive/safe-auto.',
      {
        ...(anySurface ? {} : { applicable: false, detail: 'no host permission surfaces installed' }),
        ...(anySurface && !promptsFail && totalPrompts > 0
          ? { severity: 'info' }
          : {}),
        detail: anySurface
          ? `${totalPrompts} reachable prompt/ask entr(ies)${declared === 'unattended' ? '' : ` (mode ${declared} allows prompts)`}`
          : 'no host permission surfaces installed',
      },
    ),
    check(
      'omp approvalMode pinned under unattended',
      !pinFail,
      'install-repairable',
      'Run ukit install to re-pin approvalMode to yolo.',
      {
        ...(pinApplicable ? {} : { applicable: false }),
        detail: !omp.exists
          ? '.omp/config.yml absent'
          : declared !== 'unattended'
            ? `mode ${declared} allows prompts — pin not required`
            : `tools.approvalMode=${ompTools.approvalMode ?? 'absent'} (required: yolo)`,
      },
    ),
    check(
      'preserved omp bash.patterns audit',
      true,
      'advisory',
      'Review preserved entries; drop them or rerun ukit install after pruning the source config.',
      {
        ...(omp.exists ? {} : { applicable: false }),
        ...(preservedPatternMatches.length > 0 ? { severity: 'warning' } : {}),
        detail: !omp.exists
          ? '.omp/config.yml absent'
          : preservedPatternMatches.length === 0
            ? 'no non-canonical bash.patterns entries preserved'
            : `non-canonical preserved entries: ${preservedPatternMatches.join(', ')}`,
      },
    ),
    check(
      'deny coverage vs canonical set',
      denyMissingAll.length === 0,
      'install-repairable',
      'Run ukit install to restore the canonical deny entries on host surfaces.',
      {
        ...(anySurface ? {} : { applicable: false }),
        detail: denyMissingAll.length === 0
          ? 'all canonical deny entries present'
          : `missing: ${denyMissingAll.join(', ')}`,
      },
    ),
    check(
      'claude settings.json parses',
      !claude.parseError,
      'owner-action',
      'Fix or remove .claude/settings.json — invalid JSON hides the claude permission surface.',
      {
        detail: claude.parseError
          ? `corrupt: ${claude.parseError}`
          : claude.exists
            ? 'parsed'
            : 'absent (no claude permission surface)',
      },
    ),
    check(
      'eval posture matches allowUnsafeEval',
      !evalMismatch,
      'install-repairable',
      `Run ukit install to re-render eval approval (compiled posture: ${allowUnsafeEval ? 'allow' : 'deny'}), or flip orchestration.allowUnsafeEval.`,
      {
        ...(hosts.omp.present ? {} : { applicable: false, detail: '.omp/config.yml absent' }),
        detail: hosts.omp.present
          ? `knob=${allowUnsafeEval} → expected ${allowUnsafeEval ? 'allow' : 'deny'}, surface eval=${ompEvalSurface ?? 'absent'}`
          : '.omp/config.yml absent',
      },
    ),
    check(
      'no unresolved {{token}} in rendered artifacts',
      unresolvedTokens.length === 0,
      'install-repairable',
      'Run ukit install to re-render and heal literal {{tokens}}; unknown tokens are reported, never fabricated.',
      {
        detail: unresolvedTokens.length === 0
          ? 'no {{...}} literals in managed artifacts'
          : unresolvedTokens.map((t) => `${t.file}:{{${t.token}}}`).join(', '),
      },
    ),
    check(
      'no drift vs compiled policy',
      driftWarnings.length === 0,
      'advisory',
      'Review the flagged surface entries against compilePermissionPolicy output.',
      {
        ...(driftWarnings.length > 0 ? { severity: 'warning' } : {}),
        detail: driftWarnings.length === 0 ? 'surfaces consistent with compiled policy' : driftWarnings.join(', '),
      },
    ),
  ];

  if (legacyArtifacts.length > 0) {
    checks.push({
      label: opencodeSteerMessage(legacyArtifacts),
      passed: true,
      failed: false,
      severity: 'warning',
      remediationClass: 'advisory',
      remedy: 'Remove it manually: rm opencode.json',
    });
  }

  return {
    declared,
    effective: modeValid ? declared : 'unknown',
    allowUnsafeEval,
    hosts,
    checks,
    failures,
    unresolvedTokens,
    legacyArtifacts,
  };
}

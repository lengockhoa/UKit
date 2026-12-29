import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { pathExists } from './fileOps.js';
import { VALID_PERMISSION_MODES } from './runtimeConfig.js';

// TASK-011 / SPEC §8 — unattended-mode doctor checks (FR-007).
// Seven checks, each returning the projectChecks remediation-class shape:
// { label, passed, applicable?, failed, remediationClass, remedy, detail? }
// remediationClass ∈ install-repairable | owner-action | advisory.

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const INSTALL_REPAIR = 'Run ukit install';
const OMP_CONFIG_TIMEOUT_MS = 5000;
const COMPLETION_LOOP_HEADER = '## Unattended Completion Loop';

// B3 / FR-003 — the shipped template carries `{{token}}` placeholders that `ukit install`
// renders. `parse()` must not see them raw: `{{compact.autoCompactWindow}}` reads as a flow
// mapping in KEY position, and the `yaml` lib then warns "Keys with collection values will be
// stringified" on every doctor run. Same neutralization `tests/consistency/ompAgentParity.test.js`
// already applies; deliberately generic (no key-specific case) so a new placeholder is covered.
const TEMPLATE_PLACEHOLDER_PATTERN = /\{\{[^}]+\}\}/g;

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

const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;

function execOmpConfigGet(projectRoot, ompPath) {
  return new Promise((resolve) => {
    execFile(
      ompPath,
      ['config', 'get', 'tools.approvalMode'],
      { cwd: projectRoot, timeout: OMP_CONFIG_TIMEOUT_MS },
      (error, stdout) => {
        if (error) {
          resolve({ ok: false, value: null });
          return;
        }
        const value = String(stdout ?? '').replace(ANSI_PATTERN, '').trim();
        resolve({ ok: value.length > 0, value: value || null });
      },
    );
  });
}

async function readTemplateDenyMatches() {
  try {
    const text = await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', '.omp', 'config.yml'), 'utf8');
    const parsed = parse(text.replace(TEMPLATE_PLACEHOLDER_PATTERN, '0'));
    const patterns = parsed?.bash?.patterns;
    if (!Array.isArray(patterns)) return [];
    return patterns
      .filter((entry) => entry && entry.approval === 'deny' && typeof entry.match === 'string')
      .map((entry) => entry.match);
  } catch {
    return [];
  }
}

// FR-025 / W2-C3 — a corrupt `.ukit/storage/config.json` is exactly what doctor
// exists to diagnose: readJsonIfExists would throw the SyntaxError and kill the
// run, so the surface read is tolerant and the parse error becomes a finding.
async function readRuntimeConfigSurface(projectRoot) {
  const configPath = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  try {
    return { exists: true, parsed: JSON.parse((await fs.readFile(configPath, 'utf8')).replace(/^\uFEFF/, '')), parseError: null };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, parsed: null, parseError: null };
    return { exists: true, parsed: null, parseError: error?.message ?? String(error) };
  }
}

export async function inspectUnattendedMode({ projectRoot, ompPath = 'omp' }) {
  const runtimeConfigSurface = await readRuntimeConfigSurface(projectRoot);
  const runtimeConfig = runtimeConfigSurface.parseError ? null : runtimeConfigSurface.parsed;
  // A corrupt file hides its permissionMode; only a parsed (or absent) config may
  // report the 'unattended (default)' detail — corruption must never masquerade.
  const permissionModeRaw = runtimeConfigSurface.parseError
    ? '<unreadable: corrupt config.json>'
    : runtimeConfig?.orchestration?.permissionMode;
  const permissionModeValid = permissionModeRaw === undefined
    || VALID_PERMISSION_MODES.has(permissionModeRaw);
  const permissionMode = permissionModeRaw === undefined ? 'unattended' : permissionModeRaw;
  const allowUnsafeEval = runtimeConfig?.orchestration?.allowUnsafeEval === true;
  const expectedEval = allowUnsafeEval ? 'allow' : 'deny';

  const omp = await readOmpConfig(projectRoot);
  const tools = omp.parsed?.tools ?? {};
  const approvalMap = tools.approval && typeof tools.approval === 'object' ? tools.approval : {};
  const bashPatterns = Array.isArray(omp.parsed?.bash?.patterns) ? omp.parsed.bash.patterns : [];

  // Check 2 — effective approvalMode: `omp config get` first (5s timeout), YAML fallback.
  let effectiveApprovalMode = null;
  let approvalSource = null;
  if (omp.exists) {
    const ompResult = await execOmpConfigGet(projectRoot, ompPath);
    if (ompResult.ok) {
      effectiveApprovalMode = ompResult.value;
      approvalSource = 'omp config get';
    } else if (tools.approvalMode !== undefined) {
      effectiveApprovalMode = tools.approvalMode ?? null;
      approvalSource = '.omp/config.yml (omp binary unavailable)';
    }
  }

  const promptValues = [tools.approvalMode, ...Object.values(approvalMap)];
  for (const entry of bashPatterns) {
    if (entry && typeof entry === 'object' && 'approval' in entry) promptValues.push(entry.approval);
  }
  // 'ask' dead-ends under unattended exactly like 'prompt' (omp has no native
  // ask — the bridge converts it to a block). permissionDoctor already counts
  // both; counting only 'prompt' here was a fail-open gap.
  const promptPolicyCount = promptValues.filter((v) => v === 'prompt' || v === 'ask').length;

  const bridgePath = path.join(projectRoot, '.omp', 'hooks', 'pre', 'ukit-bridge.js');
  const bridgeExists = await pathExists(bridgePath);
  const requiredDenyMatches = await readTemplateDenyMatches();
  const installedDenyMatches = new Set(
    bashPatterns
      .filter((entry) => entry && entry.approval === 'deny' && typeof entry.match === 'string')
      .map((entry) => entry.match),
  );
  const missingDenyMatches = requiredDenyMatches.filter((m) => !installedDenyMatches.has(m));
  const guardState = !bridgeExists
    ? 'degraded'
    : (missingDenyMatches.length > 0 ? 'partial' : 'enabled');

  let loopGuidanceInstalled = false;
  let instructionDocExists = false;
  for (const docName of ['CLAUDE.md', 'AGENTS.md']) {
    try {
      const text = await fs.readFile(path.join(projectRoot, docName), 'utf8');
      instructionDocExists = true;
      if (text.includes(COMPLETION_LOOP_HEADER)) {
        loopGuidanceInstalled = true;
        break;
      }
    } catch {
      // file may not exist
    }
  }

  const check = (label, passed, remediationClass, remedy, extra = {}) => ({
    label,
    passed,
    failed: !passed,
    remediationClass,
    remedy,
    ...extra,
  });

  const checks = [
    // 0 — runtime config.json parses (FR-025/W2-C3): a corrupt file is an
    // owner-action finding, never a crash, and never silently treated as defaults.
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
    // 1 — permissionMode declared
    check(
      '`permissionMode` declared',
      permissionModeValid,
      'owner-action',
      `Set orchestration.permissionMode in .ukit/storage/config.json to one of: ${[...VALID_PERMISSION_MODES].join(', ')}.`,
      permissionModeRaw === undefined ? { detail: 'unattended (default)' } : {},
    ),
    // 2 — effective approvalMode is yolo
    effectiveApprovalMode === null
      ? check(
        'effective approvalMode is `yolo`',
        false,
        'install-repairable',
        INSTALL_REPAIR,
        {
          applicable: false,
          detail: omp.exists
            ? 'no tools.approvalMode readable (omp unavailable and YAML value absent)'
            : 'no .omp/config.yml project override',
        },
      )
      : check(
        'effective approvalMode is `yolo`',
        effectiveApprovalMode === 'yolo',
        'install-repairable',
        'Run ukit install to pin tools.approvalMode: yolo in .omp/config.yml.',
        { detail: `value: ${effectiveApprovalMode} (source: ${approvalSource})` },
      ),
    // 3 — eval/bash policy vs compiled posture (FR-004/FR-006): bash stays
    // allow; eval matches the allowUnsafeEval knob (deny by default — fail
    // closed), never prompt.
    check(
      'eval/bash policy matches compiled posture',
      omp.exists && approvalMap.bash === 'allow' && approvalMap.eval === expectedEval,
      'install-repairable',
      `Run ukit install to restore tools.approval.bash: allow and tools.approval.eval: ${expectedEval}.`,
      omp.exists
        ? { detail: `eval expected ${expectedEval} (allowUnsafeEval=${allowUnsafeEval}), got ${approvalMap.eval ?? 'absent'}` }
        : { applicable: false, detail: '.omp/config.yml absent' },
    ),
    // 4 — zero prompt policies
    check(
      'zero `prompt` policies',
      promptPolicyCount === 0,
      'install-repairable',
      'Run ukit install to strip `prompt` approvals (unattended mode cannot surface prompts).',
      {
        ...(omp.exists
          ? { detail: `${promptPolicyCount} prompt/ask policy(ies)` }
          : { applicable: false, detail: '.omp/config.yml absent' }),
      },
    ),
    // 5 — project override active
    check(
      'project override active',
      omp.exists,
      'advisory',
      'Run ukit install to materialize the project .omp/config.yml override.',
      omp.exists ? {} : { applicable: false, detail: '.omp/config.yml absent' },
    ),
    // 6 — completion loop guidance installed
    check(
      'completion loop guidance installed',
      loopGuidanceInstalled,
      'install-repairable',
      `Run ukit install to add the '${COMPLETION_LOOP_HEADER}' section to CLAUDE.md/AGENTS.md.`,
      instructionDocExists ? {} : { applicable: false, detail: 'no CLAUDE.md/AGENTS.md' },
    ),
    // 7 — safety guard enabled
    check(
      'safety guard enabled',
      guardState === 'enabled',
      'advisory',
      !bridgeExists
        ? 'Restore .omp/hooks/pre/ukit-bridge.js (run ukit install); guard is degraded.'
        : `Add the missing deny patterns to .omp/config.yml bash.patterns (${missingDenyMatches.length} missing).`,
      {
        ...(omp.exists || bridgeExists ? {} : { applicable: false }),
        detail: `guard state: ${guardState}${missingDenyMatches.length > 0 ? ` (${missingDenyMatches.length} deny pattern(s) missing)` : ''}`,
      },
    ),
  ];

  return {
    checks,
    summary: {
      permissionMode,
      effectiveApprovalMode,
      promptPolicyCount,
      guardState,
    },
  };
}

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { inspectUnattendedMode } from '../../src/core/unattendedDoctor.js';
import { inspectPermissions } from '../../src/core/permissionDoctor.js';
import { runDoctor } from '../../src/cli/commands/doctor.js';

// TASK-003 / B3 (SPEC §5 FR-003) — `template_project/.omp/config.yml` ships the literal
// `{{compact.autoCompactWindow}}`. Parsed raw, the `yaml` lib reads `{{...}}` as a flow
// mapping sitting in KEY position and Node warns "Keys with collection values will be
// stringified" on every `ukit doctor`. The synthetic-fixture cases below redirect the
// template read so `readTemplateDenyMatches()` can stay private, per its declared contract.
const templateFixture = vi.hoisted(() => ({ text: null }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal();
  async function readFile(filePath, ...rest) {
    const normalized = String(filePath).replace(/\\/g, '/');
    if (templateFixture.text !== null && normalized.endsWith('/template_project/.omp/config.yml')) {
      return templateFixture.text;
    }
    return actual.readFile(filePath, ...rest);
  }
  return { ...actual, readFile, default: { ...actual.default, readFile } };
});

// Hermetic: force the YAML-fallback path regardless of a host `omp` binary.
const MISSING_OMP = '/nonexistent/omp-binary-for-tests';
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATE_OMP_CONFIG = path.join(PACKAGE_ROOT, 'template_project', '.omp', 'config.yml');
const COLLECTION_VALUES_WARNING = 'Keys with collection values';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-unattended-doctor-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const CANONICAL_OMP_CONFIG = `tools:
  approvalMode: yolo
  approval:
    bash: allow
    eval: deny
    task: allow
    read: allow
    grep: allow
    write: allow
    edit: allow
    lsp: allow
    browser: allow
    computer: allow
bash:
  patterns:
    - match: "rm -rf /*"
      approval: deny
    - match: "rm -rf ~*"
      approval: deny
    - match: "rm -rf ."
      approval: deny
    - match: "rm -rf .."
      approval: deny
    - match: "git push --force*"
      approval: deny
    - match: "git push -f *"
      approval: deny
    - match: "git push --force-with-lease*"
      approval: deny
    - match: "git reset --hard*"
      approval: deny
    - match: "git clean -fd*"
      approval: deny
    - match: "git checkout .*"
      approval: deny
    - match: "git restore .*"
      approval: deny
    - match: "*> /dev/sda*"
      approval: deny
    - match: "mkfs.*"
      approval: deny
    - match: ":(){ :|:& };:*"
      approval: deny
    - match: "dd if=/dev/*"
      approval: deny
    - match: "rm -rf *"
      approval: deny
    - match: "*"
      approval: allow
`;

async function seedHealthyFixture() {
  await fs.mkdir(path.join(tmpDir, '.omp', 'hooks', 'pre'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.omp', 'config.yml'), CANONICAL_OMP_CONFIG);
  await fs.writeFile(path.join(tmpDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js'), "export default { session_start: ['project-important.sh'] };\n");
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ version: '1.4.0', orchestration: { enabled: true, permissionMode: 'unattended' } }),
  );
  await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), '# x\n\n## Unattended Completion Loop\n');
}

function checkByLabel(report, label) {
  return report.checks.find((c) => c.label === label);
}

describe('inspectUnattendedMode', () => {
  it('case 1: healthy post-009 fixture passes all 8 checks', async () => {
    await seedHealthyFixture();
    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });

    expect(report.checks).toHaveLength(8);
    for (const check of report.checks) {
      if (check.applicable === false) continue;
      expect(check.passed, `${check.label}: ${check.detail ?? ''}`).toBe(true);
    }
    expect(report.summary.permissionMode).toBe('unattended');
    expect(report.summary.effectiveApprovalMode).toBe('yolo');
    expect(report.summary.promptPolicyCount).toBe(0);
    expect(report.summary.guardState).toBe('enabled');
  });

  it('case 1b (FR-025/W2-C3): corrupt config.json is a finding, not a crash', async () => {
    await seedHealthyFixture();
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), '{corrupt json,,,');

    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });

    const parseCheck = checkByLabel(report, 'runtime config.json parses');
    expect(parseCheck).toBeDefined();
    expect(parseCheck.passed).toBe(false);
    expect(parseCheck.remediationClass).toBe('owner-action');
    // The corrupt file must not masquerade as a healthy default config.
    const modeCheck = checkByLabel(report, '`permissionMode` declared');
    expect(modeCheck.detail).not.toBe('unattended (default)');
  });

  it('case 2: eval: prompt fails eval/bash-policy and zero-prompt checks as install-repairable', async () => {
    await seedHealthyFixture();
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      CANONICAL_OMP_CONFIG.replace('    eval: deny', '    eval: prompt'),
    );

    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });

    const evalCheck = checkByLabel(report, 'eval/bash policy matches compiled posture');
    expect(evalCheck.passed).toBe(false);
    expect(evalCheck.remediationClass).toBe('install-repairable');

    const promptCheck = checkByLabel(report, 'zero `prompt` policies');
    expect(promptCheck.passed).toBe(false);
    expect(promptCheck.remediationClass).toBe('install-repairable');
    expect(report.summary.promptPolicyCount).toBe(1);
  });

  it('case 3: invalid permissionMode enum fails owner-action; absent passes with default detail', async () => {
    await seedHealthyFixture();
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ version: '1.4.0', orchestration: { enabled: true, permissionMode: 'yolo' } }),
    );

    const bad = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const badCheck = checkByLabel(bad, '`permissionMode` declared');
    expect(badCheck.passed).toBe(false);
    expect(badCheck.remediationClass).toBe('owner-action');
    expect(bad.summary.permissionMode).toBe('yolo');

    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ version: '1.4.0', orchestration: { enabled: true } }),
    );
    const absent = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const absentCheck = checkByLabel(absent, '`permissionMode` declared');
    expect(absentCheck.passed).toBe(true);
    expect(absentCheck.detail).toBe('unattended (default)');
    expect(absent.summary.permissionMode).toBe('unattended');
  });

  it('case 4: missing ukit-bridge.js fails guard check as advisory (never blocks)', async () => {
    await seedHealthyFixture();
    await fs.rm(path.join(tmpDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js'));

    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const guard = checkByLabel(report, 'safety guard enabled');
    expect(guard.passed).toBe(false);
    expect(guard.remediationClass).toBe('advisory');
    expect(report.summary.guardState).toBe('degraded');
  });

  it('approvalMode write fails check 2 with a remedy line', async () => {
    await seedHealthyFixture();
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      CANONICAL_OMP_CONFIG.replace('approvalMode: yolo', 'approvalMode: write'),
    );

    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const check = checkByLabel(report, 'effective approvalMode is `yolo`');
    expect(check.passed).toBe(false);
    expect(check.remediationClass).toBe('install-repairable');
    expect(check.remedy).toBeTruthy();
    expect(report.summary.effectiveApprovalMode).toBe('write');
  });

  it('absent .omp/config.yml marks omp-dependent checks not applicable and check 5 advisory-skipped', async () => {
    await seedHealthyFixture();
    await fs.rm(path.join(tmpDir, '.omp', 'config.yml'));

    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const override = checkByLabel(report, 'project override active');
    expect(override.applicable).toBe(false);
    expect(override.remediationClass).toBe('advisory');
  });
});

// TASK-006 / SPEC §5 FR-006 — unified permission report across claude/omp/codex.
describe('inspectPermissions', () => {
  it('clean fixture → zero failures, declared+effective mode reported', async () => {
    await seedHealthyFixture();
    const report = await inspectPermissions({ projectRoot: tmpDir, ompPath: MISSING_OMP });

    expect(report.declared).toBe('unattended');
    expect(report.effective).toBe('unattended');
    expect(report.failures).toEqual([]);
    expect(report.hosts.omp.present).toBe(true);
    const failed = report.checks.filter((c) => c.applicable !== false && !c.passed);
    expect(failed).toEqual([]);
  });

  it('omp approval prompt seeded → unattended-prompt FAIL with named check', async () => {
    await seedHealthyFixture();
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      CANONICAL_OMP_CONFIG.replace('    task: allow', '    task: prompt'),
    );

    const report = await inspectPermissions({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const promptCheck = checkByLabel(report, 'no prompts reachable under unattended mode');
    expect(promptCheck.passed).toBe(false);
    expect(report.failures).toContain('unattended-prompt');
  });

  it('canonical deny entry removed → deny-loss FAIL', async () => {
    await seedHealthyFixture();
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      CANONICAL_OMP_CONFIG.replace('    - match: "mkfs.*"\n      approval: deny\n', ''),
    );

    const report = await inspectPermissions({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const denyCheck = checkByLabel(report, 'deny coverage vs canonical set');
    expect(denyCheck.passed).toBe(false);
    expect(report.failures).toContain('deny-loss');
    expect(report.hosts.omp.denyMissing).toContain('mkfs.*');
  });

  it('eval allow + knob false → unsafe-eval-mismatch FAIL', async () => {
    await seedHealthyFixture();
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      CANONICAL_OMP_CONFIG.replace('    eval: deny', '    eval: allow'),
    );

    const report = await inspectPermissions({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const evalCheck = checkByLabel(report, 'eval posture matches allowUnsafeEval');
    expect(evalCheck.passed).toBe(false);
    expect(report.failures).toContain('unsafe-eval-mismatch');
  });

  it('unrendered {{ token in a rendered artifact → unrendered-token FAIL', async () => {
    await seedHealthyFixture();
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      `${CANONICAL_OMP_CONFIG}\ncompaction:\n  thresholdTokens: {{compact.autoCompactWindow}}\n`,
    );

    const report = await inspectPermissions({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    const tokenCheck = checkByLabel(report, 'no unresolved {{token}} in rendered artifacts');
    expect(tokenCheck.passed).toBe(false);
    expect(report.failures).toContain('unrendered-token');
    expect(report.unresolvedTokens.length).toBeGreaterThan(0);
  });

  it('non-omp install → omp checks SKIP not FAIL', async () => {
    await seedHealthyFixture();
    await fs.rm(path.join(tmpDir, '.omp'), { recursive: true, force: true });

    const report = await inspectPermissions({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    expect(report.failures).toEqual([]);
    expect(report.hosts.omp.present).toBe(false);
    const promptCheck = checkByLabel(report, 'no prompts reachable under unattended mode');
    expect(promptCheck.applicable).toBe(false);
  });

  it('interactive mode → reachable prompts are INFO not FAIL', async () => {
    await seedHealthyFixture();
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    config.orchestration.permissionMode = 'interactive';
    await fs.writeFile(configPath, JSON.stringify(config));
    await fs.writeFile(
      path.join(tmpDir, '.omp', 'config.yml'),
      CANONICAL_OMP_CONFIG.replace('    task: allow', '    task: prompt'),
    );

    const report = await inspectPermissions({ projectRoot: tmpDir, ompPath: MISSING_OMP });
    expect(report.failures).not.toContain('unattended-prompt');
    expect(report.hosts.omp.promptCount).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// TASK-003 / B3 — SPEC §5 FR-003 + §10.
// `readTemplateDenyMatches()` must strip `{{...}}` placeholders before `parse()` so
// `ukit doctor` emits no Node "Keys with collection values" warning. The strip must be
// generic (no key-specific special case) and must not change the deny set read out of the
// shipped template.
// ---------------------------------------------------------------------------

function yamlOmpConfig(denyPatterns) {
  return YAML.stringify({
    tools: { approvalMode: 'yolo', approval: { bash: 'allow', eval: 'deny' } },
    bash: {
      patterns: [
        ...denyPatterns.map((match) => ({ match, approval: 'deny' })),
        { match: '*', approval: 'allow' },
      ],
    },
  });
}

// Node delivers process warnings on a later tick, so the collector drains one macrotask
// before reading back. It records the `warning` event (counted, one per warning) and mirrors
// stderr (asserted directly, and silenced here so the deliberate raw-parse controls below do
// not pollute the suite's own output).
async function captureWarnings(fn) {
  const messages = [];
  const stderrChunks = [];
  const listener = (warning) => messages.push(warning.message);
  process.on('warning', listener);
  const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderrChunks.push(String(chunk));
    return true;
  });
  try {
    const value = await fn();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { value, messages, stderr: stderrChunks.join('') };
  } finally {
    writeSpy.mockRestore();
    process.off('warning', listener);
  }
}

// Counted on the `warning` event channel: one event per emitted warning, so the count is
// exact — Node also mirrors the same text to stderr, which would double-count a union.
function yamlWarnings({ messages }) {
  return messages.filter((message) => message.includes(COLLECTION_VALUES_WARNING));
}

// The stderr mirror, for the one case that asserts on the user-visible channel directly.
function stderrHasYamlWarning({ stderr }) {
  return stderr.includes(COLLECTION_VALUES_WARNING);
}

function denyMatchesIn(text) {
  return YAML.parse(text).bash.patterns
    .filter((entry) => entry.approval === 'deny' && typeof entry.match === 'string')
    .map((entry) => entry.match);
}

// Seeds a healthy project whose installed deny set is exactly `installedDenyPatterns`, then
// reads the guard check back. `missingDenyMatches` is template-minus-installed, so the
// reported missing count pins the template's deny set exactly.
async function guardStateFor(installedDenyPatterns) {
  await seedHealthyFixture();
  await fs.writeFile(
    path.join(tmpDir, '.omp', 'config.yml'),
    yamlOmpConfig(installedDenyPatterns),
  );
  const captured = await captureWarnings(() => inspectUnattendedMode({
    projectRoot: tmpDir,
    ompPath: MISSING_OMP,
  }));
  return {
    guard: checkByLabel(captured.value, 'safety guard enabled'),
    yamlWarnings: yamlWarnings(captured),
  };
}

describe('B3 — placeholder strip before the template .omp/config.yml parse', () => {
  afterEach(() => {
    templateFixture.text = null;
  });

  it('case 1: deny patterns still parse after the strip, equal to the pre-strip parse', async () => {
    const templateText = await fs.readFile(TEMPLATE_OMP_CONFIG, 'utf8');

    // Oracle = the pre-strip parse of the real template. Its warning is the positive control
    // proving this collector sees exactly the warning the fix must remove.
    const oracle = await captureWarnings(async () => denyMatchesIn(templateText));
    expect(yamlWarnings(oracle)).toHaveLength(1);
    const oracleDeny = oracle.value;
    expect(oracleDeny.length).toBeGreaterThan(0);

    // Both sides pin the exact set: seeding all of it satisfies the superset check, and
    // dropping one makes exactly one pattern report as missing.
    const complete = await guardStateFor(oracleDeny);
    expect(complete.guard.passed).toBe(true);
    expect(complete.guard.detail).toBe('guard state: enabled');
    expect(complete.yamlWarnings).toEqual([]);

    const dropped = await guardStateFor(oracleDeny.slice(0, -1));
    expect(dropped.guard.passed).toBe(false);
    expect(dropped.guard.detail).toBe('guard state: partial (1 deny pattern(s) missing)');
  });

  it('case 2: a {{placeholder}} under a brand-new key is stripped generically', async () => {
    // `brandNewSection.newKey` has no special handling anywhere — only a generic strip can
    // remove this token. The rest of the document must still parse.
    templateFixture.text = [
      'brandNewSection:',
      '  newKey: {{x.y}}',
      'bash:',
      '  patterns:',
      '    - match: "rm -rf /*"',
      '      approval: deny',
      '    - match: "*"',
      '      approval: allow',
      '',
    ].join('\n');

    const control = await captureWarnings(async () => YAML.parse(templateFixture.text));
    expect(yamlWarnings(control)).toHaveLength(1);

    await seedHealthyFixture();
    const captured = await captureWarnings(() => inspectUnattendedMode({
      projectRoot: tmpDir,
      ompPath: MISSING_OMP,
    }));
    expect(yamlWarnings(captured)).toEqual([]);
    expect(checkByLabel(captured.value, 'safety guard enabled').detail).toBe('guard state: enabled');
  });

  it('case 3: `ukit doctor` writes no YAML warning to stderr', async () => {
    const captured = await captureWarnings(() => runDoctor({
      packageRoot: PACKAGE_ROOT,
      projectRoot: tmpDir,
      argv: [],
      ompPath: MISSING_OMP,
    }));
    process.exitCode = undefined;
    expect(stderrHasYamlWarning(captured)).toBe(false);
  });

  it('case 4: a placeholder-free template is unchanged by the strip', async () => {
    const placeholderFree = [
      'tools:',
      '  approvalMode: yolo',
      'bash:',
      '  patterns:',
      '    - match: "git push --force*"',
      '      approval: deny',
      '    - match: "*"',
      '      approval: allow',
      '',
    ].join('\n');

    const directParse = denyMatchesIn(placeholderFree);
    expect(directParse).toEqual(['git push --force*']);
    templateFixture.text = placeholderFree;

    const complete = await guardStateFor(directParse);
    expect(complete.guard.passed).toBe(true);
    expect(complete.yamlWarnings).toEqual([]);

    const empty = await guardStateFor([]);
    expect(empty.guard.detail).toBe('guard state: partial (1 deny pattern(s) missing)');
  });
});

// ---------------------------------------------------------------------------
// C85 TASK-014 (BL-014) case 4 — a verification recipe that names a harness
// absent from package.json degrades to a capability-negotiated FALLBACK
// RECEIPT (the receipt spec is printed verbatim) and a doctor warning row —
// never a fabricated command, never a blocking failure.
// ---------------------------------------------------------------------------

import { inspectVerificationRecipe, runDoctor as runDoctorForRecipe } from '../../src/cli/commands/doctor.js';

async function seedVerificationMap(rootDir, map) {
  const target = path.join(rootDir, '.ukit', 'playbooks', 'verification-map.json');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, typeof map === 'string' ? map : JSON.stringify(map));
}

const RECIPE_MAP_FIXTURE = {
  version: 1,
  playbooks: {
    'small-feature': {
      launch: 'l', doctor: 'd', drive: 'dr', expected: 'e',
      evidence: ['render-observation or IO-case receipt'], cleanup: 'c',
    },
  },
  artifactClasses: {
    ui: {
      check: 'render via test:ui',
      harness: { packageScript: 'test:ui' },
      fallback: 'receipt class `render-observation` — attest via UKIT_EVIDENCE',
      evidenceRequired: ['render-observation|io-case'],
    },
    cli: {
      check: 'run via test:cli',
      harness: { packageScript: 'test:cli' },
      fallback: 'receipt class `io-case`',
      evidenceRequired: ['io-case'],
    },
  },
};

describe('verification-map recipe check (case 4 — absent harness)', () => {
  it('warns on missing harness scripts and returns the fallback receipt spec', async () => {
    await seedVerificationMap(tmpDir, RECIPE_MAP_FIXTURE);
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({
      name: 'fixture', scripts: { test: 'vitest', 'test:cli': 'vitest tests/cli' },
    }));

    const report = await inspectVerificationRecipe({ projectRoot: tmpDir, homeDir: tmpDir });

    expect(report.status).toBe('warn');
    expect(report.missing).toHaveLength(1);
    expect(report.missing[0].script).toBe('test:ui');
    expect(report.missing[0].fallback).toContain('render-observation');
    // Capability-negotiated: the fallback is a receipt spec, not a runnable command.
    expect(report.missing[0].fallback).toMatch(/^receipt class/);
  });

  it('all harnesses present → ok row', async () => {
    await seedVerificationMap(tmpDir, RECIPE_MAP_FIXTURE);
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({
      name: 'fixture', scripts: { 'test:ui': 'x', 'test:cli': 'y' },
    }));

    const report = await inspectVerificationRecipe({ projectRoot: tmpDir, homeDir: tmpDir });
    expect(report.status).toBe('ok');
    expect(report.missing).toEqual([]);
  });

  it('malformed map at every tier → warn row, zero missing entries (fail closed)', async () => {
    await seedVerificationMap(tmpDir, '{not json');
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'x', scripts: {} }));

    const report = await inspectVerificationRecipe({
      projectRoot: tmpDir,
      homeDir: tmpDir,
      builtinPath: path.join(tmpDir, 'absent-builtin.json'),
    });
    expect(report.status).toBe('warn');
    expect(report.missing).toEqual([]);
    expect(report.reason).toBeTruthy();
  });

  it('runDoctor prints the advisory row with the fallback spec and never a fabricated command', async () => {
    await seedVerificationMap(tmpDir, RECIPE_MAP_FIXTURE);
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'x', scripts: {} }));

    const lines = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((line) => { lines.push(String(line)); });
    try {
      await runDoctorForRecipe({
        packageRoot: PACKAGE_ROOT,
        projectRoot: tmpDir,
        argv: [],
        ompPath: MISSING_OMP,
      });
    } finally {
      logSpy.mockRestore();
      process.exitCode = undefined;
    }

    const recipeRows = lines.filter((line) => /verification[- ]map|test:ui|render-observation/.test(line));
    expect(recipeRows.join('\n')).toContain('test:ui');
    expect(recipeRows.join('\n')).toContain('render-observation');
    // a project without these scripts is healthy: no fault mark, no warning
    expect(recipeRows.join('\n')).not.toMatch(/✗|\(warning\)/);
  });
});

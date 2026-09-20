import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { inspectUnattendedMode } from '../../src/core/unattendedDoctor.js';
import { inspectPermissions } from '../../src/core/permissionDoctor.js';

// Hermetic: force the YAML-fallback path regardless of a host `omp` binary.
const MISSING_OMP = '/nonexistent/omp-binary-for-tests';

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
  it('case 1: healthy post-009 fixture passes all 7 checks', async () => {
    await seedHealthyFixture();
    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });

    expect(report.checks).toHaveLength(7);
    for (const check of report.checks) {
      if (check.applicable === false) continue;
      expect(check.passed, `${check.label}: ${check.detail ?? ''}`).toBe(true);
    }
    expect(report.summary.permissionMode).toBe('unattended');
    expect(report.summary.effectiveApprovalMode).toBe('yolo');
    expect(report.summary.promptPolicyCount).toBe(0);
    expect(report.summary.guardState).toBe('enabled');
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

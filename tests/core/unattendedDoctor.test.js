import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { inspectUnattendedMode } from '../../src/core/unattendedDoctor.js';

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
    eval: allow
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
      CANONICAL_OMP_CONFIG.replace('    eval: allow', '    eval: prompt'),
    );

    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: MISSING_OMP });

    const evalCheck = checkByLabel(report, "eval/bash policy 'allow'");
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

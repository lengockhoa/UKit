import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { inspectPermissions } from '../../src/core/permissionDoctor.js';
import { CANONICAL_DENY } from '../../src/core/permissionPolicy.js';

// TASK-003 / cycle-41 — `omp-approval-mode-not-pinned` FAIL check under
// orchestration.permissionMode: unattended when .omp/config.yml lacks a yolo
// pin (missing key or any non-yolo value), plus the preserved/coerced
// bash.patterns advisory detail.

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-permission-doctor-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeRuntimeConfig(permissionMode) {
  const dir = path.join(tmpDir, '.ukit', 'storage');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'config.json'),
    JSON.stringify({ orchestration: { permissionMode } }),
  );
}

async function writeOmpConfig(yamlText) {
  const dir = path.join(tmpDir, '.omp');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'config.yml'), yamlText);
}

// Minimal canonical omp surface: yolo pin + every canonical omp deny entry.
function canonicalOmpYaml({ approvalMode = 'yolo', extraPatterns = '' } = {}) {
  const denyLines = CANONICAL_DENY
    .map((c) => `    - match: "${c.omp}"\n      approval: deny`)
    .join('\n');
  return `tools:
  approvalMode: ${approvalMode}
  approval:
    eval: deny
bash:
  patterns:
${denyLines}
${extraPatterns}`;
}

const findCheck = (report, label) =>
  report.checks.find((c) => c.label === label);

describe('omp-approval-mode-not-pinned', () => {
  it('passes when approvalMode is yolo under unattended', async () => {
    await writeRuntimeConfig('unattended');
    await writeOmpConfig(canonicalOmpYaml());
    const report = await inspectPermissions({ projectRoot: tmpDir });
    expect(report.failures).not.toContain('omp-approval-mode-not-pinned');
    const check = findCheck(report, 'omp approvalMode pinned under unattended');
    expect(check).toBeDefined();
    expect(check.failed).toBe(false);
  });

  it('FAILs when approvalMode is write under unattended', async () => {
    await writeRuntimeConfig('unattended');
    await writeOmpConfig(canonicalOmpYaml({ approvalMode: 'write' }));
    const report = await inspectPermissions({ projectRoot: tmpDir });
    expect(report.failures).toContain('omp-approval-mode-not-pinned');
    const check = findCheck(report, 'omp approvalMode pinned under unattended');
    expect(check.failed).toBe(true);
    expect(check.remediationClass).toBe('install-repairable');
    expect(check.remedy).toBe('Run ukit install to re-pin approvalMode to yolo.');
  });

  it('FAILs when tools.approvalMode is missing entirely under unattended', async () => {
    await writeRuntimeConfig('unattended');
    const denyLines = CANONICAL_DENY
      .map((c) => `    - match: "${c.omp}"\n      approval: deny`)
      .join('\n');
    await writeOmpConfig(`tools:
  approval:
    eval: deny
bash:
  patterns:
${denyLines}
`);
    const report = await inspectPermissions({ projectRoot: tmpDir });
    expect(report.failures).toContain('omp-approval-mode-not-pinned');
    const check = findCheck(report, 'omp approvalMode pinned under unattended');
    expect(check.failed).toBe(true);
  });

  it('is not applicable when .omp/config.yml is absent', async () => {
    await writeRuntimeConfig('unattended');
    const report = await inspectPermissions({ projectRoot: tmpDir });
    expect(report.failures).not.toContain('omp-approval-mode-not-pinned');
    const check = findCheck(report, 'omp approvalMode pinned under unattended');
    expect(check.applicable).toBe(false);
    expect(check.failed).toBe(false);
  });

  it('does not fire under interactive mode (prompts legal)', async () => {
    await writeRuntimeConfig('interactive');
    await writeOmpConfig(canonicalOmpYaml({ approvalMode: 'write' }));
    const report = await inspectPermissions({ projectRoot: tmpDir });
    expect(report.failures).not.toContain('omp-approval-mode-not-pinned');
    const check = findCheck(report, 'omp approvalMode pinned under unattended');
    expect(check.failed).toBe(false);
  });
});

describe('preserved bash.patterns audit', () => {
  it('warns with the match name when surface carries a non-canonical deny', async () => {
    await writeRuntimeConfig('unattended');
    await writeOmpConfig(
      canonicalOmpYaml({
        extraPatterns: `    - match: "docker *"
      approval: deny
`,
      }),
    );
    const report = await inspectPermissions({ projectRoot: tmpDir });
    const check = findCheck(report, 'preserved omp bash.patterns audit');
    expect(check).toBeDefined();
    expect(check.failed).toBe(false);
    expect(check.severity).toBe('warning');
    expect(check.detail).toContain('docker *');
    expect(report.failures).toHaveLength(0);
  });

  it('stays silent when surface only carries canonical entries', async () => {
    await writeRuntimeConfig('unattended');
    await writeOmpConfig(canonicalOmpYaml());
    const report = await inspectPermissions({ projectRoot: tmpDir });
    const check = findCheck(report, 'preserved omp bash.patterns audit');
    expect(check).toBeDefined();
    expect(check.severity).toBeUndefined();
  });
});

// FR-025 / W2-C3 — the doctor exists to diagnose corrupt configs; a corrupt
// read is a finding, never a thrown SyntaxError that kills `ukit doctor`.
describe('corrupt-config findings (FR-025)', () => {
  it('corrupt .claude/settings.json is reported as a finding, not a crash', async () => {
    await writeRuntimeConfig('unattended');
    await writeOmpConfig(canonicalOmpYaml());
    await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'settings.json'), '{claude settings,,,');

    const report = await inspectPermissions({ projectRoot: tmpDir });

    const check = findCheck(report, 'claude settings.json parses');
    expect(check).toBeDefined();
    expect(check.failed).toBe(true);
    expect(check.remediationClass).toBe('owner-action');
    expect(report.failures).toContain('corrupt-claude-settings');
  });

  it('corrupt .ukit/storage/config.json is reported as a finding, not a crash', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      '{orchestration,,,',
    );
    await writeOmpConfig(canonicalOmpYaml());

    const report = await inspectPermissions({ projectRoot: tmpDir });

    const check = findCheck(report, 'runtime config.json parses');
    expect(check).toBeDefined();
    expect(check.failed).toBe(true);
    expect(check.remediationClass).toBe('owner-action');
    expect(report.failures).toContain('corrupt-runtime-config');
  });

  it('healthy config.json + settings.json keep the findings green', async () => {
    await writeRuntimeConfig('unattended');
    await writeOmpConfig(canonicalOmpYaml());
    await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'settings.json'),
      JSON.stringify({ permissions: { deny: ['Bash(rm -rf /*)'], allow: [], ask: [] } }),
    );

    const report = await inspectPermissions({ projectRoot: tmpDir });
    expect(findCheck(report, 'runtime config.json parses').failed).toBe(false);
    expect(findCheck(report, 'claude settings.json parses').failed).toBe(false);
  });
});

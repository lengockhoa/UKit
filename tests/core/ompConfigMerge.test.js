import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import YAML from 'yaml';
import { mergeOmpConfig } from '../../src/core/ompConfigMerge.js';
import { diffInstallPlan } from '../../src/core/diffPlan.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-ompmerge-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const CANONICAL_APPROVAL = {
  bash: 'allow',
  eval: 'allow',
  task: 'allow',
  read: 'allow',
  grep: 'allow',
  write: 'allow',
  edit: 'allow',
  lsp: 'allow',
  browser: 'allow',
  computer: 'allow',
};

// Rendered fixture mirrors the TASK-009 template output shape (placeholder
// already substituted). Comments present so splice-vs-stringify stays honest.
const RENDERED = `# Rendered template header comment.
# modelRoles header note — must survive regeneration.
modelRoles:
  smol: unic-lite
  default: unic-code
  slow: unic-smart
  vision: unic-vision
  lite: unic-lite
  code: unic-code
  smart: unic-smart

tools:
  # approval surface comment — load-bearing docs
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
  # patterns comment
  patterns:
    - match: "rm -rf *"
      approval: deny
    - match: "*"
      approval: allow

memory:
  backend: off

compaction:
  thresholdTokens: 350000
`;

const LEGACY = `modelRoles:
  lite: unic-lite
  code: unic-code
  smart: unic-smart
  vision: unic-vision

tools:
  approvalMode: write
  approval:
    bash: allow
    eval: prompt
    write: allow

bash:
  patterns:
    - match: "rm -rf *"
      approval: deny
    - match: "*"
      approval: allow

memory:
  backend: off
`;

const PRESERVE_FIXTURE = `modelRoles:
  lite: unic-lite
  code: unic-code
  smart: my-model
  vision: unic-vision

tools:
  approvalMode: write
  approval:
    bash: allow

bash:
  patterns:
    - match: "sudo *"
      approval: deny
    - match: "*"
      approval: allow

memory:
  backend: off

customKey: keep-me
`;

const OVERRIDE_FIXTURE = `modelRoles:
  lite: unic-lite
  code: unic-code
  smart: unic-smart
  vision: unic-vision
  default: my-model
  advisor: x

tools:
  approval:
    bash: allow
`;

const COMMENT_FIXTURE = `modelRoles:
  # in-block user comment — dropped on regeneration (documented limitation)
  lite: unic-lite
  code: unic-code
  smart: unic-smart
  vision: unic-vision
`;

const PROMPT_FIXTURE = `modelRoles:
  lite: unic-lite

tools:
  approvalMode: always-ask
  approval:
    bash: allow
    myCustomTool: prompt

bash:
  patterns:
    - match: "docker *"
      approval: prompt
    - match: "*"
      approval: allow
`;

describe('mergeOmpConfig', () => {
  it('case 1: legacy file migrates to FR-003 map, reports legacyApprovalMode + stripped prompts', () => {
    const { text, report } = mergeOmpConfig(LEGACY, RENDERED);
    const parsed = YAML.parse(text);
    expect(parsed.tools.approvalMode).toBe('yolo');
    expect(parsed.tools.approval).toEqual(CANONICAL_APPROVAL);
    expect(report.legacyApprovalMode).toBe('write');
    expect(report.strippedPromptApprovals).toContain('eval');
    // per-key union: C35-shape existing gains smol/default/slow
    expect(parsed.modelRoles.smol).toBe('unic-lite');
    expect(parsed.modelRoles.default).toBe('unic-code');
    expect(parsed.modelRoles.slow).toBe('unic-smart');
    expect(Object.keys(parsed.modelRoles)).toHaveLength(7);
    expect(report.addedModelRoleKeys).toEqual(['smol', 'default', 'slow']);
    expect(report.migrated).toBe(true);
    expect(report.parseError).toBeNull();
    // template comments survive the splice-based merge
    expect(text).toContain('# approval surface comment');
    // zero prompt policies anywhere in output
    expect(text).not.toMatch(/: prompt\b/);
  });

  it('case 2: idempotent — merge(merge(x)) === merge(x), diffPlan second pass unchanged', async () => {
    const first = mergeOmpConfig(LEGACY, RENDERED);
    const second = mergeOmpConfig(first.text, RENDERED);
    expect(second.text).toBe(first.text);

    const targetPath = path.join(tmpDir, '.omp', 'config.yml');
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, first.text);
    const results = await diffInstallPlan({
      entries: [{
        id: 'omp-config',
        targetPath,
        renderedContent: RENDERED,
        mergeStrategy: 'overwrite_with_backup',
      }],
    });
    expect(results[0].action).toBe('unchanged');
  });

  it('case 3: preserves user modelRoles, extra top-level keys, extra bash.patterns', () => {
    const { text, report } = mergeOmpConfig(PRESERVE_FIXTURE, RENDERED);
    const parsed = YAML.parse(text);
    expect(parsed.modelRoles.smart).toBe('my-model');
    expect(parsed.modelRoles.smol).toBe('unic-lite');
    expect(parsed.modelRoles.default).toBe('unic-code');
    expect(parsed.modelRoles.slow).toBe('unic-smart');
    expect(report.addedModelRoleKeys).toEqual(['smol', 'default', 'slow']);
    expect(parsed.customKey).toBe('keep-me');
    const matches = parsed.bash.patterns.map((p) => p.match);
    expect(matches).toContain('sudo *');
    expect(matches).toContain('rm -rf *');
    expect(matches[matches.length - 1]).toBe('*');
    expect(report.preservedModelRoles).toBe(true);
    expect(report.preservedTopLevelKeys).toContain('customKey');
    expect(report.preservedPatterns).toContain('sudo *');
    expect(text).toContain('# Preserved by UKit unattended migration (C35):');
  });

  it('case 4: prompt coercion — pattern prompt→deny, custom approval prompt dropped', () => {
    const { text, report } = mergeOmpConfig(PROMPT_FIXTURE, RENDERED);
    const parsed = YAML.parse(text);
    const docker = parsed.bash.patterns.find((p) => p.match === 'docker *');
    expect(docker).toBeDefined();
    expect(docker.approval).toBe('deny');
    expect(parsed.tools.approval.myCustomTool).toBeUndefined();
    expect(report.coercedPromptPatterns).toContain('docker *');
    expect(report.strippedPromptApprovals).toContain('myCustomTool');
    expect(report.legacyApprovalMode).toBe('always-ask');
    expect(text).not.toMatch(/: prompt\b/);
  });

  it('case 5: unparseable existing → rendered text + parseError, no throw', () => {
    const bad = 'tools:\n  approval: [unclosed\n  ::bad';
    const { text, report } = mergeOmpConfig(bad, RENDERED);
    expect(text).toBe(RENDERED);
    expect(report.parseError).not.toBeNull();
  });

  it('case 7: user override `default: my-model` preserved; smol/slow still added; advisor kept verbatim', () => {
    const { text, report } = mergeOmpConfig(OVERRIDE_FIXTURE, RENDERED);
    const parsed = YAML.parse(text);
    expect(parsed.modelRoles.default).toBe('my-model');
    expect(parsed.modelRoles.smol).toBe('unic-lite');
    expect(parsed.modelRoles.slow).toBe('unic-smart');
    expect(parsed.modelRoles.advisor).toBe('x');
    expect(report.addedModelRoleKeys).toEqual(['smol', 'slow']);
    expect(report.preservedModelRoles).toBe(true);
  });

  it('case 8: modelRoles union is idempotent — second pass adds zero keys', () => {
    const first = mergeOmpConfig(LEGACY, RENDERED);
    const second = mergeOmpConfig(first.text, RENDERED);
    expect(second.text).toBe(first.text);
    expect(second.report.addedModelRoleKeys).toEqual([]);
  });

  it('case 9: header comments above modelRoles survive regeneration', () => {
    const { text } = mergeOmpConfig(COMMENT_FIXTURE, RENDERED);
    // rendered header comments above `modelRoles:` survive regeneration;
    // in-block user comments are dropped (documented limitation, not asserted)
    expect(text).toContain('# modelRoles header note');
    const parsed = YAML.parse(text);
    expect(parsed.modelRoles.smol).toBe('unic-lite');
    expect(parsed.modelRoles.lite).toBe('unic-lite');
  });

  it('case 10: existing without modelRoles map → rendered block untouched', () => {
    const noRoles = 'tools:\n  approval:\n    bash: allow\n';
    const { text, report } = mergeOmpConfig(noRoles, RENDERED);
    const parsed = YAML.parse(text);
    expect(parsed.modelRoles.smol).toBe('unic-lite');
    expect(report.preservedModelRoles).toBe(false);
    expect(report.addedModelRoleKeys).toEqual([]);
  });

  it('case 6: already-new file vs rendered → unchanged, migrated false', async () => {
    // post-TASK-009 live config: byte-identical to rendered template output
    const targetPath = path.join(tmpDir, '.omp', 'config.yml');
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, RENDERED);
    const results = await diffInstallPlan({
      entries: [{
        id: 'omp-config',
        targetPath,
        renderedContent: RENDERED,
        mergeStrategy: 'overwrite_with_backup',
      }],
    });
    expect(results[0].action).toBe('unchanged');
    expect(results[0].migrationReport?.migrated).toBeFalsy();
  });
});

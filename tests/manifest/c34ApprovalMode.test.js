import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';

// TASK-009 — omp approvalMode: BOTH files pin `yolo` (SPEC FR-003).
// Supersedes the TASK-006 asymmetric invariant (template omitted the key so the
// end user's global/runtime approvalMode won). `orchestration.permissionMode:
// unattended` is now the product source of truth — a shipped template must
// render to prompt-free state, not inherit an interactive user global.
// Cases: 1 (template yolo + comment token), 2 (live yolo), 4 (zero-prompt
// sweep), 6 (deny set + trailing allow byte-identical).

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const OMP_LIVE = resolve(repoRoot, '.omp/config.yml');
const OMP_TEMPLATE = resolve(repoRoot, 'template_project/.omp/config.yml');

function loadYaml(path) {
  return yaml.parse(readFileSync(path, 'utf8'));
}

// Deny boundary — same regression set as c33ApprovalSurface.test.js; this task
// must not shrink it.
const OMP_DENY_PATTERNS = [
  'rm -rf /*', 'rm -rf ~*', 'rm -rf .', 'rm -rf ..',
  'git push --force*', 'git push -f *', 'git reset --hard*', 'git clean -fd*',
  'git checkout .*', 'git restore .*', '*> /dev/sda*', 'mkfs.*',
  ':(){ :|:& };:*', 'dd if=/dev/*',
];

describe('template approvalMode pin (case 1)', () => {
  it('template_project/.omp/config.yml sets tools.approvalMode: yolo', () => {
    const cfg = loadYaml(OMP_TEMPLATE);
    expect(cfg.tools?.approvalMode).toBe('yolo');
  });

  it('template raw text retains `approvalMode` in the supersession comment', () => {
    const raw = readFileSync(OMP_TEMPLATE, 'utf8');
    expect(raw).toContain('approvalMode');
    expect(raw).toContain('SUPERSEDES');
  });
});

describe('live approvalMode pin (case 2)', () => {
  it('.omp/config.yml sets tools.approvalMode: yolo', () => {
    expect(existsSync(OMP_LIVE), '.omp/config.yml missing (gitignored — orchestrator copy-back applies the same map to the live file)').toBe(true);
    const cfg = loadYaml(OMP_LIVE);
    expect(cfg.tools?.approvalMode).toBe('yolo');
  });
});

describe('boundary sweep — no prompt value anywhere (case 4)', () => {
  it.each([
    ['template_project/.omp/config.yml', OMP_TEMPLATE],
    ...(existsSync(OMP_LIVE) ? [['.omp/config.yml', OMP_LIVE]] : []),
  ])('%s contains no approval value outside {allow, deny} or absent', (_label, path) => {
    const cfg = loadYaml(path);
    const mode = cfg.tools?.approvalMode;
    if (mode !== undefined) {
      expect(mode).not.toBe('prompt');
      expect(['allow', 'deny', 'yolo']).toContain(mode);
    }
    for (const [tool, value] of Object.entries(cfg.tools?.approval ?? {})) {
      // TASK-003 — the template's eval row carries the {{omp.evalApproval}}
      // render token; rendered files resolve it to allow|deny.
      if (tool === 'eval') {
        expect(['allow', 'deny', '{{omp.evalApproval}}']).toContain(value);
        continue;
      }
      expect(['allow', 'deny']).toContain(value);
    }
    for (const pattern of cfg.bash?.patterns ?? []) {
      if (pattern.approval !== undefined) {
        expect(['allow', 'deny']).toContain(pattern.approval);
      }
    }
  });
});

describe('deny-set + trailing allow preservation (case 6)', () => {
  it.each([
    ['template_project/.omp/config.yml', OMP_TEMPLATE],
    ...(existsSync(OMP_LIVE) ? [['.omp/config.yml', OMP_LIVE]] : []),
  ])('%s keeps all 15 deny patterns + trailing `*` allow', (_label, path) => {
    const cfg = loadYaml(path);
    const patterns = cfg.bash?.patterns ?? [];
    for (const deny of OMP_DENY_PATTERNS) {
      const entry = patterns.find((p) => p.match === deny);
      expect(entry, `missing deny pattern: ${deny}`).toBeDefined();
      expect(entry.approval).toBe('deny');
    }
    const star = patterns.find((p) => p.match === '*');
    expect(star).toBeDefined();
    expect(star.approval).toBe('allow');
  });
});

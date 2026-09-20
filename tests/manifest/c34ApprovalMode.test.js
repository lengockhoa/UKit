import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';

// TASK-006 — omp approvalMode: repo pins yolo, template omits the key.
// Asymmetric invariant (PLAN §3 D1-D4):
//   .omp/config.yml            -> tools.approvalMode === 'yolo' (repo pin;
//                               project key overrides user global/runtime).
//   templates/.omp/config.yml  -> NO tools.approvalMode key (end user's
//                               global/runtime approvalMode wins; when unset,
//                               omp's schema default `yolo` applies).

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const OMP_LIVE = resolve(repoRoot, '.omp/config.yml');
const OMP_TEMPLATE = resolve(repoRoot, 'templates/.omp/config.yml');

function loadYaml(path) {
  return yaml.parse(readFileSync(path, 'utf8'));
}

// Deny boundary — same regression set as c33ApprovalSurface.test.js; this task
// must not shrink it.
const OMP_DENY_PATTERNS = [
  'rm -rf /*', 'rm -rf ~*', 'rm -rf .', 'rm -rf ..',
  'git push --force*', 'git push -f *', 'git reset --hard*', 'git clean -fd*',
  'git checkout .*', 'git restore .*', '*> /dev/sda*', 'mkfs.*',
  ':(){ :|:& };:*', 'dd if=/dev/*', 'rm -rf *',
];

describe('repo approvalMode pin (case 1)', () => {
  it('.omp/config.yml sets tools.approvalMode: yolo', () => {
    const cfg = loadYaml(OMP_LIVE);
    expect(cfg.tools?.approvalMode).toBe('yolo');
  });
});

describe('template approvalMode omission (case 2)', () => {
  it('templates/.omp/config.yml parsed tools has NO approvalMode own property', () => {
    const cfg = loadYaml(OMP_TEMPLATE);
    expect(cfg.tools).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(cfg.tools, 'approvalMode')).toBe(false);
  });
});

describe('comment-vs-key (case 3)', () => {
  it('approvalMode survives in the template ONLY as comment prose', () => {
    const raw = readFileSync(OMP_TEMPLATE, 'utf8');
    const cfg = yaml.parse(raw);
    expect(Object.prototype.hasOwnProperty.call(cfg.tools, 'approvalMode')).toBe(false);
    expect(raw).toContain('approvalMode');
  });
});

describe('boundary sweep — no prompt value anywhere (case 4)', () => {
  it.each([
    ['.omp/config.yml', OMP_LIVE],
    ['templates/.omp/config.yml', OMP_TEMPLATE],
  ])('%s contains no approval value outside {allow, deny} or absent', (_label, path) => {
    const cfg = loadYaml(path);
    const mode = cfg.tools?.approvalMode;
    if (mode !== undefined) {
      expect(mode).not.toBe('prompt');
    }
    for (const value of Object.values(cfg.tools?.approval ?? {})) {
      expect(['allow', 'deny']).toContain(value);
    }
    for (const pattern of cfg.bash?.patterns ?? []) {
      if (pattern.approval !== undefined) {
        expect(['allow', 'deny']).toContain(pattern.approval);
      }
    }
  });
});

describe('deny-set + trailing allow preservation (case 5)', () => {
  it.each([
    ['.omp/config.yml', OMP_LIVE],
    ['templates/.omp/config.yml', OMP_TEMPLATE],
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

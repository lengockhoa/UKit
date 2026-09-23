import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';

// TASK-001 — approval-prompt surface under YOLO/auto-bypass.
// omp: tools.approval.eval must not be `prompt` (bash.patterns never covers the
// eval tool, so `prompt` fires under every approvalMode).

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const OMP_TEMPLATE = resolve(repoRoot, 'template_project/.omp/config.yml');
const OMP_LIVE = resolve(repoRoot, '.omp/config.yml');

function loadYamlPreferLive(livePath, templatePath) {
  return yaml.parse(readFileSync(existsSync(livePath) ? livePath : templatePath, 'utf8'));
}

// Deny boundary — the regression set this task must not shrink.
const OMP_DENY_PATTERNS = [
  'rm -rf /*', 'rm -rf ~*', 'rm -rf .', 'rm -rf ..',
  'git push --force*', 'git push -f *', 'git reset --hard*', 'git clean -fd*',
  'git checkout .*', 'git restore .*', '*> /dev/sda*', 'mkfs.*',
  ':(){ :|:& };:*', 'dd if=/dev/*',
];
describe('omp approval.eval (TASK-001 case 1)', () => {
  it.each([
    ['template_project/.omp/config.yml', OMP_TEMPLATE],
    ...(existsSync(OMP_LIVE) ? [['.omp/config.yml (live)', OMP_LIVE]] : []),
  ])('%s does not set eval: prompt and value parses', (_label, path) => {
    const cfg = yaml.parse(readFileSync(path, 'utf8'));
    expect(cfg.tools?.approval?.eval).toBeDefined();
    expect(cfg.tools.approval.eval).not.toBe('prompt');
    // TASK-003 — the template now carries the `{{omp.evalApproval}}` render
    // token (resolves to allow|deny via orchestration.allowUnsafeEval, asserted
    // in c38EvalGate.test.js); rendered/live values must be allow|deny.
    expect(['allow', 'deny', '{{omp.evalApproval}}']).toContain(cfg.tools.approval.eval);
  });
});

describe('deny-set preservation (TASK-001 case 2)', () => {
  it('keeps every pre-change deny pattern in .omp/config.yml bash.patterns', () => {
    const cfg = loadYamlPreferLive(OMP_LIVE, OMP_TEMPLATE);
    const denies = new Set(
      (cfg.bash?.patterns ?? []).filter((p) => p.approval === 'deny').map((p) => p.match),
    );
    for (const pattern of OMP_DENY_PATTERNS) {
      expect(denies.has(pattern), `missing deny: ${pattern}`).toBe(true);
    }
  });
});

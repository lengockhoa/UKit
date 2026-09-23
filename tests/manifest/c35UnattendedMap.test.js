import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import yaml from 'yaml';

// TASK-009 — full unattended approval map + permissionMode invariant.
// Cases: 3 (all ten tools.approval.* === allow in both omp configs),
// 5 (adapter-presets permission surface: zero `prompt`, `ask` counted as info),
// 7 (orchestration.permissionMode === 'unattended' — key owned by TASK-008;
//    tolerated absent pre-merge, asserted once present).

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const OMP_LIVE = resolve(repoRoot, '.omp/config.yml');
const OMP_TEMPLATE = resolve(repoRoot, 'template_project/.omp/config.yml');
const UKIT_TEMPLATE_CFG = resolve(repoRoot, 'template_project/ukit/storage/config.json');
const UKIT_LIVE_CFG = resolve(repoRoot, '.ukit/storage/config.json');
const PRESETS_DIR = resolve(repoRoot, 'template_project/adapter-presets');

const APPROVAL_TOOLS = ['bash', 'eval', 'task', 'read', 'grep', 'write', 'edit', 'lsp', 'browser', 'computer'];

function loadYaml(path) {
  return yaml.parse(readFileSync(path, 'utf8'));
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

function collectLeafStrings(node, out = []) {
  if (node && typeof node === 'object') {
    for (const value of Object.values(node)) collectLeafStrings(value, out);
  } else if (typeof node === 'string') {
    out.push(node);
  }
  return out;
}

describe('full tools.approval map (case 3)', () => {
  it.each([
    ['template_project/.omp/config.yml', OMP_TEMPLATE],
    ...(existsSync(OMP_LIVE) ? [['.omp/config.yml', OMP_LIVE]] : []),
  ])('%s sets approval: allow for all ten tools', (_label, path) => {
    const cfg = loadYaml(path);
    const approval = cfg.tools?.approval ?? {};
    for (const tool of APPROVAL_TOOLS) {
      if (tool === 'eval') {
        // TASK-003 — eval renders from orchestration.allowUnsafeEval via the
        // {{omp.evalApproval}} token (deny by default; c38EvalGate asserts the
        // render contract). Template may carry the token; rendered/live files
        // must be allow|deny.
        expect(
          ['allow', 'deny', '{{omp.evalApproval}}'],
          'missing/!= allow|deny|token: tools.approval.eval',
        ).toContain(approval[tool]);
        continue;
      }
      expect(approval[tool], `missing/!= allow: tools.approval.${tool}`).toBe('allow');
    }
  });
});

describe('adapter-presets zero-prompt scan (case 5)', () => {
  it('no *.template.json/*.local.json permission value is `prompt`; `ask` counted as info', () => {
    let files = 0;
    let askCount = 0;
    for (const file of walk(PRESETS_DIR)) {
      if (!file.endsWith('.template.json') && !file.endsWith('.local.json')) continue;
      files += 1;
      const values = collectLeafStrings(JSON.parse(readFileSync(file, 'utf8')));
      for (const value of values) {
        expect(value, `${file} contains a literal 'prompt' approval value`).not.toBe('prompt');
        if (value === 'ask') askCount += 1;
      }
    }
    expect(files, 'no adapter-preset templates found').toBeGreaterThan(0);
    // `ask` occurrences are informational, not a failure.
    console.info(`[c35] adapter-presets scanned: ${files} files, ${askCount} 'ask' values`);
  });
});

describe('orchestration.permissionMode (case 7)', () => {
  it.each([
    ['template_project/ukit/storage/config.json', UKIT_TEMPLATE_CFG],
    ...(existsSync(UKIT_LIVE_CFG) ? [['.ukit/storage/config.json', UKIT_LIVE_CFG]] : []),
  ])('%s has orchestration.permissionMode === unattended once the key exists', (label, path) => {
    const cfg = JSON.parse(readFileSync(path, 'utf8'));
    const mode = cfg.orchestration?.permissionMode;
    if (mode === undefined) {
      // TASK-008 owns the key; tolerated absent until it lands (W1 race).
      console.info(`[c35] ${label}: orchestration.permissionMode not written yet (TASK-008 pending)`);
      return;
    }
    expect(mode).toBe('unattended');
  });
});

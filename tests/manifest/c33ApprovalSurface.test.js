import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';

// TASK-001 — approval-prompt surface under YOLO/auto-bypass.
// omp: tools.approval.eval must not be `prompt` (bash.patterns never covers the
// eval tool, so `prompt` fires under every approvalMode).
// opencode: the `"*":"ask"` catch-all is the widest prompt surface — routine dev
// commands (git add/commit/push/checkout/switch/restore/mv, mv, node, npm test,
// yarn build, npx) must resolve `allow` without touching any `deny` rule.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const OMP_TEMPLATE = resolve(repoRoot, 'templates/.omp/config.yml');
const OMP_LIVE = resolve(repoRoot, '.omp/config.yml');
const OC_TEMPLATE = resolve(repoRoot, 'templates/adapter-presets/opencode/opencode.template.json');
const OC_LIVE = resolve(repoRoot, 'opencode.json');

function loadYamlPreferLive(livePath, templatePath) {
  return yaml.parse(readFileSync(existsSync(livePath) ? livePath : templatePath, 'utf8'));
}

function loadJsonPreferLive(livePath, templatePath) {
  return JSON.parse(readFileSync(existsSync(livePath) ? livePath : templatePath, 'utf8'));
}

// opencode permission resolution: longest matching pattern wins; `"*"` is the
// catch-all. A pattern ending in " *" matches a command starting with its prefix.
function resolveBashPermission(bashMap, command) {
  let best = null;
  for (const [pattern, action] of Object.entries(bashMap)) {
    if (pattern === command) {
      if (!best || pattern.length >= best.length) best = pattern;
      continue;
    }
    if (pattern.endsWith(' *') && (command === pattern.slice(0, -2) || command.startsWith(pattern.slice(0, -1)))) {
      if (!best || pattern.length > best.length) best = pattern;
      continue;
    }
    if (pattern === '*' && !best) best = pattern;
  }
  return best ? bashMap[best] : 'ask';
}

// Deny boundary — the regression set this task must not shrink.
const OMP_DENY_PATTERNS = [
  'rm -rf /*', 'rm -rf ~*', 'rm -rf .', 'rm -rf ..',
  'git push --force*', 'git push -f *', 'git reset --hard*', 'git clean -fd*',
  'git checkout .*', 'git restore .*', '*> /dev/sda*', 'mkfs.*',
  ':(){ :|:& };:*', 'dd if=/dev/*', 'rm -rf *',
];
const OPENCODE_DENY_KEYS = ['git clean', 'git clean *', 'git reset', 'git reset *', 'rm *'];

const ROUTINE_COMMANDS = [
  'git add .', 'git add src/x.js',
  'git commit -m "wip"',
  'git push', 'git push origin main',
  'git checkout -b feature', 'git switch main', 'git restore src/x.js', 'git mv a b',
  'mv dist/a dist/b',
  'node scripts/build.mjs',
  'npm test -- --watch', 'yarn build', 'yarn build --mode prod',
  'npx vitest run',
];

describe('omp approval.eval (TASK-001 case 1)', () => {
  it.each([
    ['templates/.omp/config.yml', OMP_TEMPLATE],
    ...(existsSync(OMP_LIVE) ? [['.omp/config.yml (live)', OMP_LIVE]] : []),
  ])('%s does not set eval: prompt and value parses', (_label, path) => {
    const cfg = yaml.parse(readFileSync(path, 'utf8'));
    expect(cfg.tools?.approval?.eval).toBeDefined();
    expect(cfg.tools.approval.eval).not.toBe('prompt');
    expect(['allow', 'deny']).toContain(cfg.tools.approval.eval);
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

  it('keeps every pre-change deny in opencode.json + doom_loop', () => {
    for (const [label, path] of [
      ['opencode.template.json', OC_TEMPLATE],
      ...(existsSync(OC_LIVE) ? [['opencode.json (live)', OC_LIVE]] : []),
    ]) {
      const cfg = JSON.parse(readFileSync(path, 'utf8'));
      const bash = cfg.agent?.build?.permission?.bash ?? {};
      for (const key of OPENCODE_DENY_KEYS) {
        expect(bash[key], `${label} missing deny: ${key}`).toBe('deny');
      }
      expect(cfg.permission?.doom_loop, `${label} missing doom_loop deny`).toBe('deny');
    }
  });
});

describe('routine commands resolve allow (TASK-001 case 3)', () => {
  it.each(ROUTINE_COMMANDS)('%s resolves allow in opencode template', (command) => {
    const cfg = loadJsonPreferLive(OC_LIVE, OC_TEMPLATE);
    // Render {{runtime.packageManager}} as yarn so the template keyspace is resolvable.
    const bash = Object.fromEntries(
      Object.entries(cfg.agent?.build?.permission?.bash ?? {}).map(([k, v]) => [
        k.replaceAll('{{runtime.packageManager}}', 'yarn'),
        v,
      ]),
    );
    expect(resolveBashPermission(bash, command)).toBe('allow');
  });

  it.each(ROUTINE_COMMANDS)('%s resolves allow in the raw template keyspace', (command) => {
    const cfg = JSON.parse(readFileSync(OC_TEMPLATE, 'utf8'));
    // Render {{runtime.packageManager}} as yarn so the template keyspace is resolvable.
    const bash = Object.fromEntries(
      Object.entries(cfg.agent?.build?.permission?.bash ?? {}).map(([k, v]) => [
        k.replaceAll('{{runtime.packageManager}}', 'yarn'),
        v,
      ]),
    );
    expect(resolveBashPermission(bash, command)).toBe('allow');
  });
});

describe('template placeholders intact (TASK-001 case 4)', () => {
  it('keeps {{runtime.packageManager}} entries in opencode.template.json', () => {
    const raw = readFileSync(OC_TEMPLATE, 'utf8');
    expect(raw).toContain('{{runtime.packageManager}} test');
    expect(raw).toContain('{{runtime.packageManager}} build');
    expect(raw).toContain('{{runtime.packageManager}} lint');
    expect(raw).toContain('{{runtime.packageManager}} typecheck');
  });
});

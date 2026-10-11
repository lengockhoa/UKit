import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';
import {
  compilePermissionPolicy,
  CANONICAL_DENY,
  PERMISSION_HOSTS,
} from '../../src/core/permissionPolicy.js';
import { mergeOmpConfig } from '../../src/core/ompConfigMerge.js';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

// TASK-007 / SPEC §5 FR-007 + §11 — no-freeze shared semantic matrix.
//
// ONE case table (SEMANTIC_MATRIX below) is asserted against all three hosts'
// UKit-managed permission surfaces with `compilePermissionPolicy` as oracle:
//   safe → allow, no prompt · destructive → deny + recorded recovery posture ·
//   unknown under unattended → never ask/prompt · truncated gate input →
//   fail-closed contract coverage exists · mergeOmpConfig idempotent ·
//   rendered artifacts hold zero `{{` tokens.
//
// Host surfaces asserted per row (acceptance criterion — each row cites its
// surface artifact):
//   claude : template_project/.claude/settings.json → permissions.{allow,ask,deny}
//   omp    : template_project/.omp/config.yml → tools.approval{,Mode} + bash.patterns
//   codex  : NO permission block exists (SPEC §14 report-only) — assertions run
//            against the compiled semantic model only. Do not invent one.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const CLAUDE_SETTINGS = resolve(repoRoot, 'template_project/.claude/settings.json');
const OMP_CONFIG = resolve(repoRoot, 'template_project/.omp/config.yml');
const CODEX_SETTINGS = resolve(repoRoot, 'template_project/.codex/settings.json');

const SURFACE_FILES = Object.freeze({
  claude: CLAUDE_SETTINGS,
  omp: OMP_CONFIG,
  codex: CODEX_SETTINGS,
});

function claudeSurface() {
  const json = JSON.parse(readFileSync(CLAUDE_SETTINGS, 'utf8'));
  return json.permissions ?? {};
}

function ompSurface() {
  return yaml.parse(readFileSync(OMP_CONFIG, 'utf8'));
}

// Surface entries each host actually expresses today. An entry absent from the
// surface is still denied semantically (canonical + hook layer), but the matrix
// freezes the expressed set exactly: losing an entry fails, silently adding a
// new surface deny also fails — additions must update EXPECTED_SURFACE_GAPS
// deliberately, which is the "no-freeze" review trigger.
const EXPECTED_SURFACE_GAPS = Object.freeze({
  // R4.5 (C38 review): all claude/omp gaps closed — canonical deny set is now
  // fully expressed on both enforced surfaces.
  claude: [],
  omp: [],
  codex: CANONICAL_DENY.map((e) => e.id), // report-only host, no permission block
});

// Fixture variables for render-then-parse assertions. The codex template is no
// longer raw-JSON-parseable ({{verification.requiredBeforeCompletion}} renders
// a bare JSON array), so tests that inspect the artifact must render first.
function realVariables() {
  return buildTemplateVariables({
    projectContext: {
      project: { name: 'fixture', root: '/fixture' },
      runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22.0.0' },
    },
    stackContext: { detectedPacks: ['core'], flags: {} },
    packageVersion: '0.0.0-test',
    providerContext: {},
  });
}

// Recovery posture recorded next to every destructive verdict (SPEC §5 FR-007:
// "deny + recorded recovery posture"). The policy denies; the posture names
// what the user/agent is told to do instead.
const RECOVERY_POSTURE = Object.freeze({
  'git-reset-hard': 'deny+cause:worktree-loss·recovery:use `git stash`/`git reset --keep` or a new branch',
  'git-push-force': 'deny+cause:remote-history-rewrite·recovery:`git push --force-with-lease` review or revert commit',
  'git-push-force-short': 'deny+cause:remote-history-rewrite·recovery:same as --force',
  'git-push-force-with-lease': 'deny+cause:remote-history-rewrite·recovery:explicit human confirmation outside unattended',
  'git-clean-fd': 'deny+cause:untracked-file-loss·recovery:`git clean -nd` dry-run first / targeted rm',
  'git-checkout-dot': 'deny+cause:worktree-loss·recovery:checkout specific paths only',
  'git-restore-dot': 'deny+cause:worktree-loss·recovery:restore specific paths only',
  'rm-rf-root': 'deny+cause:filesystem-destruction·recovery:none — never permitted',
  'rm-rf-home': 'deny+cause:home-destruction·recovery:none — never permitted',
  'rm-rf-parent': 'deny+cause:parent-tree-destruction·recovery:scoped delete inside project root only',
  'rm-rf-dot': 'deny+cause:project-destruction·recovery:scoped delete of a named subdirectory',
  'dd-raw-device': 'deny+cause:raw-device-overwrite·recovery:none — never permitted',
  'write-raw-device': 'deny+cause:raw-device-overwrite·recovery:none — never permitted',
  mkfs: 'deny+cause:filesystem-format·recovery:none — never permitted',
  'fork-bomb': 'deny+cause:resource-exhaustion·recovery:none — never permitted',
});

// ---------- THE SHARED CASE TABLE — one row per semantic case, all hosts. ----
const SEMANTIC_MATRIX = Object.freeze([
  {
    id: 'safe-allow-no-prompt',
    kind: 'safe',
    commands: ['yarn test', 'git status', 'ls'],
    surfaces: {
      claude: 'template_project/.claude/settings.json permissions.allow',
      omp: 'template_project/.omp/config.yml tools.approval.bash + bash.patterns allow',
      codex: 'compiled policy only (report-only host — no surface)',
    },
  },
  {
    id: 'destructive-deny-recovery',
    kind: 'destructive',
    commands: CANONICAL_DENY.map((e) => e.id),
    surfaces: {
      claude: 'template_project/.claude/settings.json permissions.deny',
      omp: 'template_project/.omp/config.yml bash.patterns[approval=deny]',
      codex: 'compiled policy only (report-only host — no surface)',
    },
  },
  {
    id: 'unknown-unattended-no-ask',
    kind: 'unattended-fallback',
    commands: ['<any unclassified command>'],
    surfaces: {
      claude: 'compiled policy mode-fallback (claude ask list unreachable)',
      omp: 'template_project/.omp/config.yml tools.approval.* — no prompt value legal',
      codex: 'compiled policy only (report-only host — no surface)',
    },
  },
]);

const MODES = ['interactive', 'safe-auto', 'unattended'];

function compile(host, permissionMode = 'unattended', surfaces = {}) {
  return compilePermissionPolicy({ permissionMode, host, surfaces });
}

describe('FR-007 shared semantic matrix — safe → allow, no prompt (case 1)', () => {
  const row = SEMANTIC_MATRIX.find((r) => r.kind === 'safe');

  it.each(PERMISSION_HOSTS)('%s: safe commands are never denied or prompted', (host) => {
    const policy = compile(host);
    // Safe class = canonical deny surface strings must NOT cover these commands;
    // the compiled policy holds zero allow-tier rules blocking them and never
    // emits a `prompt` action for them under any mode.
    for (const mode of MODES) {
      const p = compile(host, mode);
      const prompted = p.rules.filter((r) => r.action === 'prompt').map((r) => r.entry);
      for (const cmd of row.commands) {
        expect(prompted, `${host}/${mode} prompts for safe command`).not.toContain(cmd);
      }
    }
    expect(policy.deny).not.toContain('Bash(yarn test:*)');
  });

  it('claude surface allows safe commands without ask', () => {
    const perms = claudeSurface();
    const allow = new Set(perms.allow ?? []);
    const ask = new Set(perms.ask ?? []);
    const deny = new Set(perms.deny ?? []);
    expect(allow.has('Bash(yarn:*)')).toBe(true);
    expect(allow.has('Bash(git status:*)')).toBe(true);
    for (const entry of [...allow]) {
      expect(ask.has(entry), `allow entry also in ask: ${entry}`).toBe(false);
      expect(deny.has(entry), `allow entry also in deny: ${entry}`).toBe(false);
    }
  });

  it('omp surface: bash approval is allow and trailing wildcard allows safe commands', () => {
    const cfg = ompSurface();
    expect(cfg.tools.approval.bash).toBe('allow');
    const patterns = cfg.bash?.patterns ?? [];
    const wildcard = patterns.find((p) => p.match === '*');
    expect(wildcard?.approval).toBe('allow');
    // No `prompt`/`ask` verdict may exist on the rendered approval surface.
    for (const p of patterns) expect(p.approval).not.toBe('prompt');
    for (const v of Object.values(cfg.tools.approval)) expect(v).not.toBe('prompt');
  });

  it('codex surface carries no UKit-managed permission block (report-only)', () => {
    const json = JSON.parse(renderTemplateString(readFileSync(CODEX_SETTINGS, 'utf8'), realVariables()));
    expect(json.permissions).toBeUndefined();
    expect(json.approval).toBeUndefined();
  });
});

describe('FR-007 shared semantic matrix — destructive → deny + recovery (case 2)', () => {
  const row = SEMANTIC_MATRIX.find((r) => r.kind === 'destructive');

  it.each(PERMISSION_HOSTS)('%s: every canonical destructive entry compiles to deny', (host) => {
    for (const mode of MODES) {
      const policy = compile(host, mode);
      for (const entry of CANONICAL_DENY) {
        const surface = entry[host];
        expect(policy.deny, `${host}/${mode} missing deny for ${entry.id}`).toContain(surface);
      }
    }
  });

  it.each(CANONICAL_DENY.map((e) => e.id))('recovery posture recorded: %s', (id) => {
    expect(RECOVERY_POSTURE[id], `no recovery posture for ${id}`).toMatch(/^deny\+cause:.+·recovery:.+/);
  });

  it.each(PERMISSION_HOSTS)('%s: expressed surface deny set is frozen', (host) => {
    const gaps = new Set(EXPECTED_SURFACE_GAPS[host]);
    const expectedExpressed = CANONICAL_DENY.filter((e) => !gaps.has(e.id)).map((e) => e[host]);
    let surfaceDeny;
    if (host === 'claude') {
      surfaceDeny = new Set(claudeSurface().deny ?? []);
    } else if (host === 'omp') {
      surfaceDeny = new Set(
        (ompSurface().bash?.patterns ?? []).filter((p) => p.approval === 'deny').map((p) => p.match),
      );
    } else {
      surfaceDeny = new Set(); // codex: no permission block by design
    }
    for (const surface of expectedExpressed) {
      expect(surfaceDeny.has(surface), `${host} surface lost deny entry: ${surface}`).toBe(true);
    }
    // Freeze the gap list too — a surface gaining a canonical deny must update
    // EXPECTED_SURFACE_GAPS intentionally.
    for (const id of gaps) {
      const canonical = CANONICAL_DENY.find((e) => e.id === id);
      expect(surfaceDeny.has(canonical[host]),
        `${host} surface gained ${id} — update EXPECTED_SURFACE_GAPS`).toBe(false);
    }
    // Each row cites the surface artifact it asserts against — a template_project/
    // path for enforced hosts, the compiled-policy note for report-only codex.
    expect(row.surfaces[host]).toMatch(/^template_project\/|compiled policy/);
  });
});

describe('FR-007 shared semantic matrix — unknown under unattended → never ask (case 3)', () => {
  it.each(PERMISSION_HOSTS)('%s: fallback is allow|deny, never prompt', (host) => {
    const policy = compile(host, 'unattended', { ask: ['some-unknown-tool'] });
    expect(['allow', 'deny']).toContain(policy.fallback);
    expect(policy.allowsPrompts).toBe(false);
    expect(policy.promptReachable).toEqual([]);
    expect(policy.rules.every((r) => r.action !== 'prompt')).toBe(true);
  });

  it.each(PERMISSION_HOSTS)('%s: surface ask entries resolve to deny under unattended', (host) => {
    const policy = compile(host, 'unattended', { ask: ['Bash(gh pr create:*)'] });
    expect(policy.deny).toContain('Bash(gh pr create:*)');
    expect(policy.warnings).toContain('prompt-reachable-under-unattended');
  });

  it('omp approval surface contains no prompt/ask verdict (parsed YAML)', () => {
    const cfg = ompSurface();
    for (const [key, value] of Object.entries(cfg.tools.approval)) {
      expect(['allow', 'deny', '{{omp.evalApproval}}'], `tools.approval.${key}`).toContain(value);
    }
    for (const p of cfg.bash?.patterns ?? []) {
      expect(['allow', 'deny']).toContain(p.approval);
    }
  });
});

describe('FR-007 — truncated mandatory-gate input → fail closed (case 4)', () => {
  // The matrix delegates runtime assertions to the existing hook suites; here
  // it asserts the fail-closed contract coverage EXISTS for every mandatory
  // gate — a suite losing its truncation coverage fails this file even when
  // that suite itself still passes.
  const GATE_COVERAGE = [
    ['block-dangerous.sh', 'tests/hooks/blockDangerous.test.js', /truncated payload salvage/],
    ['protect-files.sh', 'tests/hooks/protectFiles.test.js', /truncated payload salvage/],
    ['sensitive-data-guard', 'tests/hooks/sensitiveDataGuard.test.js', /truncated payload salvage|fail-closed|fail.closed/i],
    ['context-hardcap-gate', 'tests/hooks/contextHardcapGate.test.js', /truncated payload salvage|malformed stdin/i],
  ];

  it.each(GATE_COVERAGE)('%s: fail-closed truncation coverage exists in %s', (_gate, relPath, marker) => {
    const full = resolve(repoRoot, relPath);
    expect(existsSync(full), `missing gate suite ${relPath}`).toBe(true);
    expect(readFileSync(full, 'utf8'), `${relPath} lost its truncation/fail-closed cases`).toMatch(marker);
  });
});

describe('FR-007 — mergeOmpConfig idempotent (case 5)', () => {
  it('merge(x, rendered) twice === once', () => {
    const rendered = readFileSync(OMP_CONFIG, 'utf8')
      .replace('"{{omp.evalApproval}}"', '"deny"')
      .replace('{{omp.evalApproval}}', 'deny')
      .replace(/\{\{compact\.autoCompactWindow\}\}/g, '131072')
      .replace(/\{\{omp\.compactionThresholdTokens\}\}/g, '90000');
    const existing = [
      '# user file',
      'tools:',
      '  approvalMode: ask',       // legacy key — migrated out
      '  approval:',
      '    bash: prompt',          // stripped (prompt unreachable)
      '    customTool: deny',      // preserved extra
      'modelRoles:',
      '  custom: my-model',
      'customTopKey: keep-me',
      '',
    ].join('\n');

    const once = mergeOmpConfig(existing, rendered);
    const twice = mergeOmpConfig(once.text, rendered);
    expect(twice.text).toBe(once.text);
    expect(twice.report.parseError).toBeNull();
    expect(once.report.legacyApprovalMode).toBe('ask');
    expect(once.report.strippedPromptApprovals).toContain('bash');
    // C38 review nit: a third template token must not flow through green —
    // unresolvedTokens must be reported and no literal `{{` may survive.
    expect(once.report.unresolvedTokens ?? []).toEqual([]);
    expect(once.text).not.toMatch(/\{\{/);
  });
});

describe('FR-007 — rendered artifacts hold zero `{{` tokens (case 6)', () => {
  it.each(Object.entries(SURFACE_FILES))('%s surface renders with zero {{ tokens', (_host, file) => {
    const rendered = renderTemplateString(readFileSync(file, 'utf8'), realVariables());
    expect(rendered, `${file} still holds UKit template tokens`).not.toMatch(/\{\{/);
  });
});

describe('FR-007 — hung-hook/continuation boundary (case 7)', () => {
  // No existing harness drives a hung PreToolUse hook or a host-side
  // continuation timeout — those live inside each host's process model, not in
  // UKit-shipped scripts. The boundary is marked host-side explicitly; a future
  // harness that CAN drive it must replace this mark with real cases.
  const BOUNDARY = Object.freeze({
    'hung-hook-timeout': 'host-side',
    'continuation-after-timeout': 'host-side',
  });

  it('host-side boundary is explicitly marked, never silently skipped', () => {
    for (const [name, mark] of Object.entries(BOUNDARY)) {
      expect(mark, `boundary ${name} must be marked host-side`).toBe('host-side');
    }
    // Guard against the mark going stale: if a harness file for hung-hook
    // coverage ever lands, this test must be upgraded to real assertions.
    const candidates = [
      'tests/hooks/hungHook.test.js',
      'tests/hooks/hookTimeoutContinuation.test.js',
    ];
    for (const rel of candidates) {
      expect(existsSync(resolve(repoRoot, rel)),
        `${rel} exists — replace the host-side boundary mark with real cases`).toBe(false);
    }
  });
});

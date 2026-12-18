import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'yaml';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { mergeOmpConfig } from '../../src/core/ompConfigMerge.js';
import {
  CANONICAL_DENY,
  CANONICAL_PROTECTED,
  compilePermissionPolicy,
} from '../../src/core/permissionPolicy.js';
import { HOOK_EVENT_MAP, FAIL_CLOSED_SCRIPTS } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// TASK-004 (cycle-41) / SPEC §FR-001..008, §10, §14 — the omp unattended
// posture as a single audited surface: routine commands are NEVER prompted
// or denied (prompt dead-ends under yolo; deny is a silent hard block), the
// destructive set is still denied, the TASK-001 boundary holds (generic
// `rm -rf <dir>` is owned solely by the block-dangerous hook, not the static
// surface), the TASK-002 merge coercion keeps a legacy `prompt` install
// prompt-free, and the gate inventory covers every prompt-producing surface.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OMP_TEMPLATE = path.join(repoRoot, 'template_project', '.omp', 'config.yml');
const CLAUDE_SETTINGS = path.join(repoRoot, 'template_project', '.claude', 'settings.json');
const OMP_BRIDGE = path.join(repoRoot, 'template_project', '.omp', 'hooks', 'pre', 'ukit-bridge.js');
const BLOCK_DANGEROUS_MJS = path.join(repoRoot, 'template_project', '.claude', 'hooks', 'block-dangerous.mjs');

function renderOmpText(runtimeConfig) {
  return renderTemplateString(
    fs.readFileSync(OMP_TEMPLATE, 'utf8'),
    buildTemplateVariables({
      projectContext: {
        project: { name: 'fixture', root: '/fixture' },
        runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22.0.0' },
      },
      stackContext: { detectedPacks: ['core'], flags: {} },
      packageVersion: '0.0.0-test',
      providerContext: {},
      runtimeConfig,
    }),
  );
}

function renderOmpConfig() {
  return yaml.parse(renderOmpText(undefined));
}

// Same segment-level glob semantics as c41RmDenyScope: `*` → any run,
// `?` → one char, anchored to the whole segment.
function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`);
}

function segments(command) {
  return command.split(/&&|;|\|/).map((s) => s.trim()).filter(Boolean);
}

// Resolve the omp posture verdict for a bash command the way omp does:
// a `deny`/`prompt` entry fires on ANY compound segment; `allow` only ever
// matches an ENTIRE non-compound command. Anything unmatched falls back to
// tools.approvalMode. Returns one of: 'deny' | 'prompt' | 'allow' |
// 'mode-fallback'. Under `yolo` the fallback never prompts, so a routine
// command is only prompt-free when it resolves 'deny'-free AND 'prompt'-free.
function resolveBashPosture(parsed, command) {
  const patterns = parsed.bash?.patterns ?? [];
  // Segments + the whole command: compound operators inside a payload (the
  // fork bomb's `|`/`;`) are matched whole — the canonical deny glob itself
  // contains `|`, so a deny entry can legitimately span operators.
  const segs = [...segments(command), command];
  for (const seg of segs) {
    for (const p of patterns) {
      if ((p.approval === 'deny' || p.approval === 'prompt') && globToRegExp(p.match).test(seg)) {
        return p.approval;
      }
    }
  }
  for (const p of patterns) {
    if (p.approval === 'allow' && globToRegExp(p.match).test(command)) return 'allow';
  }
  return 'mode-fallback';
}

async function runBlockDangerous(command, { env = {}, projectRoot = repoRoot } = {}) {
  const mod = await import(pathToFileURL(BLOCK_DANGEROUS_MJS).href);
  const payload = { tool_name: 'Bash', tool_input: { command } };
  return mod.runHook({
    payload,
    payloadText: JSON.stringify(payload),
    projectRoot,
    env,
    deadlineMs: 3000,
    signal: new AbortController().signal,
  });
}

// (a) Routine commands — a user asked for a prompt-free/deny-free posture.
// File edits map to tools.approval.edit/write; the rest are bash commands.
const ROUTINE_BASH = [
  'npm install',
  'npm test',
  'npm run build',
  'yarn install',
  'yarn build',
  'yarn test',
  'git add src/foo.js',
  'git add -A',
  'git commit -m "wip"',
  'git checkout -b feature/x',
  'git status',
  'git diff HEAD~1',
];

// (b) Destructive commands — every entry must still hit a surface `deny`.
const FORK_BOMB = ':(){ ' + ':|:&' + ' };:';
const DESTRUCTIVE_BASH = [
  'rm -rf /',
  'rm -rf ~',
  'rm -rf .',
  'rm -rf ..',
  'rm -rf /*',
  'rm -rf ~/docs',
  'git push --force origin main',
  'git push -f origin main',
  'git push --force-with-lease',
  'git reset --hard HEAD~1',
  'git clean -fd',
  'git checkout .',
  'git restore .',
  'mkfs.ext4 /dev/sda1',
  'dd if=/dev/zero of=/dev/sda',
  'cat x > /dev/sda',
  FORK_BOMB,
];

describe('A — routine commands are never prompted or denied on the omp posture', () => {
  it.each(ROUTINE_BASH)('%s resolves allow (no deny/prompt match)', (command) => {
    const parsed = renderOmpConfig();
    expect(parsed.tools?.approvalMode, 'approvalMode must be pinned yolo').toBe('yolo');
    expect(resolveBashPosture(parsed, command), `${command} must not hit deny/prompt/mode-fallback`).toBe('allow');
  });

  it('file-edit tools (edit/write) are approval:allow — edits never prompt', () => {
    const parsed = renderOmpConfig();
    expect(parsed.tools?.approval?.edit).toBe('allow');
    expect(parsed.tools?.approval?.write).toBe('allow');
    for (const [tool, value] of Object.entries(parsed.tools?.approval ?? {})) {
      expect(['allow', 'deny'], `tools.approval.${tool}=${value} — no prompt/ask on the omp posture`).toContain(value);
    }
  });

  it('routine commands also pass the block-dangerous hook clean (no verdict emitted)', async () => {
    for (const command of ['npm install', 'yarn build', 'git status', 'git add src/foo.js', 'git commit -m "wip"']) {
      const verdict = await runBlockDangerous(command);
      expect(verdict.stdout ?? '', `${command} must not produce a deny/ask verdict`).not.toContain('permissionDecision');
      expect(verdict.code, `${command} hook exit must be 0`).toBe(0);
    }
  });
});

describe('B — destructive commands still denied on the omp posture', () => {
  it.each(DESTRUCTIVE_BASH)('%s matches a surface deny', (command) => {
    const parsed = renderOmpConfig();
    expect(resolveBashPosture(parsed, command), `${command} must hit a deny entry`).toBe('deny');
  });

  it.each(DESTRUCTIVE_BASH)('hook blocks: %s', async (command) => {
    const verdict = await runBlockDangerous(command);
    expect(verdict.code).toBe(0);
    expect(verdict.stdout).toContain('"permissionDecision":"deny"');
  });
});

describe('C — TASK-001 boundary: generic rm -rf <dir> is hook-owned, not surface-denied', () => {
  it.each(['rm -rf dist', 'rm -rf node_modules', 'rm -rf ./build'])(
    '%s has NO surface deny (block-dangerous hook is the authority)',
    (command) => {
      const parsed = renderOmpConfig();
      expect(resolveBashPosture(parsed, command)).not.toBe('deny');
    },
  );

  it('generic `rm -rf random-dir` is still gated by the hook (ask under chain, deny direct)', async () => {
    const chained = await runBlockDangerous('rm -rf random-dir', { env: { UKIT_HOOK_CHAIN_RUNNER: '1' } });
    expect(chained.stdout).toContain('"permissionDecision":"ask"');
    const direct = await runBlockDangerous('rm -rf random-dir');
    expect(direct.stdout).toContain('"permissionDecision":"deny"');
  });

  it('allowlisted cleanup `rm -rf node_modules` passes the hook in a realpath-able root', async () => {
    // Own temp root with a real node_modules dir: a worktree may symlink node_modules outside the repo, which the hook rightly refuses.
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c41-')));
    fs.mkdirSync(path.join(root, 'node_modules'));
    const verdict = await runBlockDangerous('rm -rf node_modules', { projectRoot: root });
    expect(verdict.stdout ?? '').not.toContain('permissionDecision');
    expect(verdict.code).toBe(0);
  });
});

describe('D — TASK-002 merge posture: legacy prompt surface coerces prompt-free', () => {
  const LEGACY_CONFIG = [
    'tools:',
    '  approvalMode: yolo',
    '  approval:',
    '    bash: prompt',
    '    write: prompt',
    '    custom: prompt',
    'bash:',
    '  patterns:',
    '    - match: "docker *"',
    '      approval: prompt',
    '    - match: "make deploy"',
    '      approval: prompt',
  ].join('\n');

  it('merged config keeps routine commands prompt-free; preserved prompt patterns → allow', () => {
    const { text, report } = mergeOmpConfig(LEGACY_CONFIG, renderOmpText(undefined));
    const merged = yaml.parse(text);
    expect(merged.tools?.approvalMode).toBe('yolo');
    for (const [tool, value] of Object.entries(merged.tools?.approval ?? {})) {
      expect(['allow', 'deny'], `merged tools.approval.${tool}=${value}`).toContain(value);
    }
    for (const p of merged.bash?.patterns ?? []) {
      expect(p.approval, `merged pattern "${p.match}" still prompts`).not.toBe('prompt');
    }
    for (const command of ROUTINE_BASH) {
      expect(resolveBashPosture(merged, command), `${command} bricked by merge`).toBe('allow');
    }
    for (const command of DESTRUCTIVE_BASH) {
      expect(resolveBashPosture(merged, command), `${command} lost its deny after merge`).toBe('deny');
    }
    expect(report.coercedPromptPatterns).toContain('docker *');
    expect(report.coercedPromptPatterns).toContain('make deploy');
  });
});

describe('E — gate inventory: every prompt-producing surface is covered', () => {
  const settings = JSON.parse(fs.readFileSync(CLAUDE_SETTINGS, 'utf8'));

  function hookCommands(matcher, event = 'PreToolUse') {
    const group = (settings.hooks?.[event] ?? []).find((g) => g.matcher === matcher || (matcher === null && g.matcher === undefined));
    return (group?.hooks ?? []).map((h) => h.command ?? '');
  }

  it('stale-spec-guard is wired on the Edit|Write gate (claude surface + omp bridge)', () => {
    expect(hookCommands('Edit|Write').join(' ')).toContain('stale-spec-guard.mjs');
    expect(HOOK_EVENT_MAP.tool_call['Edit|Write']).toContain('stale-spec-guard.mjs');
    // v4 M6: in-proc .mjs step is the wired gate; the .sh stays registered for direct-spawn hosts.
    expect(FAIL_CLOSED_SCRIPTS.has('stale-spec-guard.mjs')).toBe(true);
    expect(FAIL_CLOSED_SCRIPTS.has('stale-spec-guard.mjs')).toBe(true);
  });

  it('sensitive-data-guard is wired on every prompt-ingesting gate (Read|Grep|Glob, Bash, UserPromptSubmit) + omp bridge', () => {
    expect(hookCommands('Read|Grep|Glob').join(' ')).toContain('sensitive-data-guard.mjs');
    expect(hookCommands('Bash').join(' ')).toContain('sensitive-data-guard.mjs');
    const promptSubmit = (settings.hooks?.UserPromptSubmit ?? []).flatMap((g) => (g.hooks ?? []).map((h) => h.command ?? ''));
    expect(promptSubmit.join(' ')).toContain('sensitive-data-guard.mjs');
    expect(HOOK_EVENT_MAP.tool_call['Read|Grep|Glob']).toContain('sensitive-data-guard.mjs');
    expect(HOOK_EVENT_MAP.tool_call.Bash).toContain('sensitive-data-guard.mjs');
    expect(HOOK_EVENT_MAP.before_agent_start).toContain('sensitive-data-guard.mjs');
    expect(FAIL_CLOSED_SCRIPTS.has('sensitive-data-guard.mjs')).toBe(true);
    expect(FAIL_CLOSED_SCRIPTS.has('sensitive-data-guard.sh')).toBe(true);
  });

  it('semantic protected set covers every Edit|Write/Bash prompt-gate incl. sensitive-data-guard', () => {
    for (const guard of ['stale-spec-guard', 'sensitive-data-guard', 'protected-files', 'release-credentials']) {
      expect(CANONICAL_PROTECTED, `CANONICAL_PROTECTED missing ${guard}`).toContain(guard);
    }
    const policy = compilePermissionPolicy({ permissionMode: 'unattended', host: 'omp' });
    for (const guard of ['stale-spec-guard', 'sensitive-data-guard']) {
      expect(policy.protections).toContain(guard);
    }
    expect(policy.allowsPrompts).toBe(false);
    expect(policy.promptReachable).toEqual([]);
  });

  it('omp bridge ask→block conversion is intact and emits no prompt verdict', () => {
    const src = fs.readFileSync(OMP_BRIDGE, 'utf8');
    expect(src).toContain('ask→block');
    expect(src).toContain('ask: true');
    expect(src).not.toMatch(/return\s*\{[^}]*\bprompt\s*:/);
  });

  it('canonical deny set still covers every destructive command on the omp surface strings', () => {
    const ompDenies = CANONICAL_DENY.map((d) => d.omp);
    for (const command of DESTRUCTIVE_BASH) {
      const matched = ompDenies.some((glob) =>
        [...segments(command), command].some((seg) => globToRegExp(glob).test(seg)),
      );
      expect(matched, `no CANONICAL_DENY omp glob covers: ${command}`).toBe(true);
    }
  });
});

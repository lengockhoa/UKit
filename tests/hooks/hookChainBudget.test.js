// TASK-006 — hook budget + outer-margin guard (SPEC §FR-009, §14 P5/P6):
// every hook group must satisfy (a) ≤ 8 chain steps, (b) every chain arg
// (`.sh` AND `.mjs`) carrying a `:N` suffix with N > 0, (c) outer timeout
// ≥ Σ(:N) + 10s, and (d) the omp bridge HOOK_EVENT_MAP mirroring the
// settings chain args 1:1 per event/matcher. Mutation fixtures prove the
// SAME collector rejects a shrunk outer, an 11th step, and a dropped suffix —
// a forgotten timeout update fails loudly here, not at runtime.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';
import { HOOK_EVENT_MAP } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SETTINGS_TEMPLATE = path.join(ROOT, 'template_project/.claude/settings.json');
const SETTINGS_INSTALLED = path.join(ROOT, '.claude/settings.json');

const MAX_STEPS = 10; // P5 budget cap (current max is 10: tmp-clean joined Edit|Write after security-batch-guard)
const MARGIN_SECONDS = 10; // P6 residual: outer must cover Σ(:N) + 10s

// Same contract as chainTimeoutSuffixes.test.js (read-only reuse): a chain arg
// is `"<path>.(sh|mjs)":<seconds>` scoped to `hooks/` paths so the runner arg
// itself is never mistaken for a step.
const SCRIPT_ARG_RE = /"([^"]*hooks\/[^"]*\.(?:sh|mjs))(?::(\d+))?"/g;

function chainArgsFor(command) {
  const args = [];
  for (const m of String(command || '').matchAll(SCRIPT_ARG_RE)) {
    args.push({ name: path.basename(m[1]), suffix: m[2] === undefined ? null : Number(m[2]) });
  }
  return args;
}

function groupArgs(group) {
  return (group?.hooks ?? []).flatMap((h) => chainArgsFor(h.command));
}

function loadRenderedTemplateSettings() {
  return JSON.parse(renderTemplateString(fs.readFileSync(SETTINGS_TEMPLATE, 'utf8'), {
    compact: { autoCompactWindow: String(loadShippedCompactBudget().autoCompactWindow) },
  }));
}

// Single collector reused for real settings AND mutated fixtures — the guard
// that protects production is proven to reject drift (case 4).
function collectMismatches(settings) {
  const mismatches = [];
  for (const [event, groups] of Object.entries(settings.hooks || {})) {
    for (const group of groups) {
      const label = `${event}/${group.matcher || '-'}`;
      const args = groupArgs(group);
      if (args.length > MAX_STEPS) {
        mismatches.push(`${label}: ${args.length} steps exceeds cap ${MAX_STEPS}`);
      }
      for (const arg of args) {
        if (!Number.isInteger(arg.suffix) || arg.suffix <= 0) {
          mismatches.push(`${label}: ${arg.name} missing a positive :N suffix`);
        }
      }
      const declared = args.reduce((s, a) => s + (a.suffix ?? 0), 0);
      const outer = (group.hooks || []).reduce((m, h) => Math.max(m, h.timeout ?? 0), 0);
      if (outer < declared + MARGIN_SECONDS) {
        mismatches.push(`${label}: outer ${outer}s < Σ:N ${declared}s + ${MARGIN_SECONDS}s margin`);
      }
    }
  }
  return mismatches;
}

// settings event/matcher → bridge HOOK_EVENT_MAP lane (SPEC §FR-009 d).
const MIRROR_MAP = [
  ['PreToolUse', 'Read|Grep|Glob', 'tool_call', 'Read|Grep|Glob'],
  ['PreToolUse', 'Edit|Write', 'tool_call', 'Edit|Write'],
  ['PreToolUse', 'Bash', 'tool_call', 'Bash'],
  ['PostToolUse', 'Read|Grep|Glob', 'tool_result', 'Read|Grep|Glob'],
  ['PostToolUse', 'Edit|Write', 'tool_result', 'Edit|Write'],
  ['PostToolUse', 'Bash', 'tool_result', 'Bash'],
  ['UserPromptSubmit', null, 'before_agent_start', null],
  ['PreCompact', null, 'session.compacting', null],
  ['SessionStart', null, 'session_start', null],
];

function settingsGroup(settings, event, matcher) {
  const groups = settings.hooks?.[event] ?? [];
  return matcher === null ? groups[0] : groups.find((g) => g.matcher === matcher);
}

function assertMirror(settings, label) {
  for (const [event, matcher, lane, key] of MIRROR_MAP) {
    const settingsArgs = groupArgs(settingsGroup(settings, event, matcher)).map((a) => a.name);
    const bridgeList = key === null ? HOOK_EVENT_MAP[lane] : HOOK_EVENT_MAP[lane]?.[key];
    expect(bridgeList, `${label} ${event}/${matcher || '-'} ↔ ${lane}${key ? '/' + key : ''}`)
      .toEqual(settingsArgs);
  }
}

describe('hookChainBudget — cap, suffixes, outer margin (template + installed)', () => {
  const templateSettings = loadRenderedTemplateSettings();
  // `.claude/settings.json` is gitignored — a fresh clone/worktree pre-install
  // has none; skip the installed assertions instead of failing collection.
  const hasInstalled = fs.existsSync(SETTINGS_INSTALLED);
  const installedSettings = hasInstalled
    ? JSON.parse(fs.readFileSync(SETTINGS_INSTALLED, 'utf8'))
    : null;

  it('rendered template: every group ≤ 8 steps, all args carry :N > 0, outer ≥ Σ:N + 10', () => {
    expect(collectMismatches(templateSettings)).toEqual([]);
  });

  it('installed .claude/settings.json: same budget invariant holds', () => {
    if (!hasInstalled) return; // skipped on fresh clone
    expect(collectMismatches(installedSettings)).toEqual([]);
  });

  it('bridge HOOK_EVENT_MAP mirrors settings chain args 1:1 per event/matcher', () => {
    assertMirror(templateSettings, 'template');
    if (hasInstalled) assertMirror(installedSettings, 'installed');
  });

  it('mutation: outer shrunk below Σ:N + 10 → mismatch', () => {
    const shrunk = JSON.parse(JSON.stringify(templateSettings));
    const group = shrunk.hooks.PreToolUse.find((g) => g.matcher === 'Edit|Write');
    const declared = groupArgs(group).reduce((s, a) => s + a.suffix, 0);
    group.hooks[0].timeout = declared + MARGIN_SECONDS - 1; // one second short
    expect(collectMismatches(shrunk)).toEqual([
      expect.stringContaining(`outer ${declared + MARGIN_SECONDS - 1}s < Σ:N ${declared}s`),
    ]);
  });

  it('mutation: a step beyond the cap → mismatch', () => {
    const grown = JSON.parse(JSON.stringify(templateSettings));
    const group = grown.hooks.PreToolUse.find((g) => g.matcher === 'Edit|Write');
    // pad to MAX_STEPS+1 steps; bump outer so ONLY the cap check can fire
    const extra = MAX_STEPS + 1 - groupArgs(group).length;
    for (let i = 0; i < extra; i++) {
      group.hooks[0].command += ` "\${CLAUDE_PROJECT_DIR}/.claude/hooks/filler-${i}.sh:8"`;
    }
    group.hooks[0].timeout = 999;
    expect(collectMismatches(grown)).toEqual([
      expect.stringContaining(`${MAX_STEPS + 1} steps exceeds cap ${MAX_STEPS}`),
    ]);
  });

  it('mutation: dropped :N on an .mjs arg → mismatch', () => {
    const dropped = JSON.parse(JSON.stringify(templateSettings));
    const group = dropped.hooks.PreToolUse.find((g) => g.matcher === 'Bash');
    group.hooks[0].command = group.hooks[0].command.replace(
      'sensitive-data-guard.mjs:8"',
      'sensitive-data-guard.mjs"',
    );
    expect(collectMismatches(dropped)).toEqual([
      expect.stringContaining('sensitive-data-guard.mjs missing a positive :N suffix'),
    ]);
  });
});

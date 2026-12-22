// TASK-003 — regression guard: every chained script arg's `:N` suffix must
// equal that script's ORIGINAL pre-consolidation timeout (SPEC §FR-004), and
// each group's outer `timeout` must cover the sum of its declared suffixes.
// Drift (e.g. skill-router losing its 20s headroom, or a bare script arg
// silently taking the fallback budget) must fail loudly here.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SETTINGS_TEMPLATE = path.join(ROOT, 'template_project/.claude/settings.json');
const SETTINGS_INSTALLED = path.join(ROOT, '.claude/settings.json');

// Authoritative script → original-timeout map (SPEC §FR-004).
// Deliberately keyed on ORIGINAL timeouts: a legit future change must update
// this map on purpose — silent drift is exactly what this guard exists for.
const SCRIPT_TIMEOUTS = {
  'tmp-clean.mjs': 5,
  'skill-router.sh': 20,
  'auto-allow-bash.mjs': 15,
  'stale-spec-guard.sh': 11,
  'verification-guard.mjs': 8,
  'handoff-model-guard.mjs': 8,
  'context-hardcap-gate.mjs': 8,
  'stale-spec-guard.mjs': 11,
  'protect-files.mjs': 8,
  'pre-edit-backup.mjs': 8,
  'compress-output.sh': 12,
  'compress-output.mjs': 12, // in-proc PostToolUse Bash step (v4 M6 consolidated JS path)
  'auto-prune-bash.sh': 12,
  'reset-compact-pressure.sh': 12,
  'vision-router.sh': 12,
  'context-window-guard.sh': 10,
  'delegation-gate.mjs': 10, // in-proc Claude Code-only delegation gate (3 PreToolUse chains)
  'owner-stop-gate.mjs': 5, // in-proc owner-STOP catch-all PreToolUse step
  // Stop wrapper: coordinator deadline 10000ms + 1500ms killer = 11500ms, plus bash start-up and staging on a
  // loaded machine. At :8 the runner could time the wrapper out, which is a silent release for this script.
  'completion-gate.sh': 16,
  // /ukit:sol-review preflight (codex CLI + login + gateway probe) runs only on its own UserPromptExpansion chain.
  'UserPromptExpansion:sol-review-gate.mjs': 30,
  // Plain-words Sol review activation / automatic retry runs the same preflight on UserPromptSubmit (fast no-op otherwise).
  'UserPromptSubmit:sol-review-gate.mjs': 30,
};
const DEFAULT_TIMEOUT = 8; // all other scripts keep their original 8s

// TASK-005 (SPEC §FR-008): chain args may name `.sh` children or `.mjs` in-proc
// module steps — both must carry a `:N` suffix. The same-commit arg swap relies
// on this regex so suffix-less args of EITHER kind still trip the guard.
// Scoped to `hooks/` paths so the runner arg itself (`hook-chain-runner.mjs`,
// which legitimately carries no :N) is never mistaken for a chain step.
const SCRIPT_ARG_RE = /"([^"]*hooks\/[^"]*\.(?:sh|mjs))"(?::(\d+))?/g;

function loadRenderedTemplateSettings() {
  return JSON.parse(renderTemplateString(fs.readFileSync(SETTINGS_TEMPLATE, 'utf8'), {
    compact: { autoCompactWindow: String(loadShippedCompactBudget().autoCompactWindow) },
  }));
}

// Extract [{ name, suffix|null }] for every ".sh" arg in a group's commands.
function extractScriptArgs(group) {
  const args = [];
  for (const hook of group.hooks || []) {
    for (const m of (hook.command || '').matchAll(SCRIPT_ARG_RE)) {
      args.push({ name: path.basename(m[1]), suffix: m[2] === undefined ? null : Number(m[2]) });
    }
  }
  return args;
}

// Collect drift against the authoritative map — reused for mutated fixtures
// (case 4) so the SAME check that guards real settings is proven to reject it.
function collectMismatches(settings) {
  const mismatches = [];
  for (const [event, groups] of Object.entries(settings.hooks || {})) {
    for (const group of groups) {
      for (const arg of extractScriptArgs(group)) {
        const expected = SCRIPT_TIMEOUTS[`${event}:${arg.name}`] ?? SCRIPT_TIMEOUTS[arg.name] ?? DEFAULT_TIMEOUT;
        if (arg.suffix !== expected) {
          mismatches.push(`${event}/${group.matcher || '-'}: ${arg.name} has :${arg.suffix} expected :${expected}`);
        }
      }
    }
  }
  return mismatches;
}

function assertSuffixesMatchMap(settings) {
  expect(collectMismatches(settings)).toEqual([]);
}

describe('chainTimeoutSuffixes — every :N suffix honors its original timeout', () => {
  const settings = loadRenderedTemplateSettings();

  it('every ".sh":N arg in every group matches the authoritative timeout map', () => {
    assertSuffixesMatchMap(settings);
  });

  it('every script arg carries a numeric :N suffix > 0 (no bare script paths)', () => {
    const bare = [];
    for (const [event, groups] of Object.entries(settings.hooks)) {
      for (const group of groups) {
        for (const arg of extractScriptArgs(group)) {
          if (!Number.isInteger(arg.suffix) || arg.suffix <= 0) {
            bare.push(`${event}/${group.matcher || '-'}: ${arg.name}`);
          }
        }
      }
    }
    expect(bare).toEqual([]);
  });

  it("each group's outer timeout >= sum of its scripts' declared suffixes", () => {
    for (const [event, groups] of Object.entries(settings.hooks)) {
      for (const group of groups) {
        const declared = extractScriptArgs(group).reduce((s, a) => s + (a.suffix ?? 0), 0);
        const outer = (group.hooks || []).reduce((m, h) => Math.max(m, h.timeout ?? 0), 0);
        expect(outer, `${event}/${group.matcher || '-'} outer=${outer} declared=${declared}`).toBeGreaterThanOrEqual(declared);
      }
    }
  });

  it('guard rejects mutated fixtures (skill-router :12, and a dropped suffix)', () => {
    // skill-router.sh :20 → :12 — the exact regression the report warns about.
    const shrunk = JSON.parse(JSON.stringify(settings));
    shrunk.hooks.PreToolUse.find((g) => g.matcher === 'Edit|Write').hooks[0].command =
      shrunk.hooks.PreToolUse.find((g) => g.matcher === 'Edit|Write').hooks[0].command
        .replace('skill-router.sh":20', 'skill-router.sh":12');
    expect(collectMismatches(shrunk)).toEqual([
      expect.stringContaining('skill-router.sh has :12 expected :20'),
    ]);

    // A bare script arg (suffix dropped) must also trip the guard.
    const dropped = JSON.parse(JSON.stringify(settings));
    const skillGroup = dropped.hooks.PreToolUse.find((g) => g.matcher === 'Skill');
    skillGroup.hooks[0].command = skillGroup.hooks[0].command.replace('skill-router.sh":20', 'skill-router.sh"');
    expect(collectMismatches(dropped)).toEqual([
      expect.stringContaining('skill-router.sh has :null expected :20'),
    ]);
  });

  it('SCRIPT_ARG_RE accepts .mjs:N args and still rejects suffix-less .mjs args', () => {
    // TASK-005: `.mjs` module-step args must carry the same :N contract as `.sh`.
    const fixture = JSON.parse(JSON.stringify(settings));
    fixture.hooks.PreToolUse.find((g) => g.matcher === 'Read|Grep|Glob').hooks[0].command =
      'node runner - "/x/hooks/sensitive-data-guard.mjs":8';
    expect(collectMismatches(fixture)).toEqual([]);

    const bareMjs = JSON.parse(JSON.stringify(settings));
    bareMjs.hooks.PreToolUse.find((g) => g.matcher === 'Read|Grep|Glob').hooks[0].command =
      'node runner - "/x/hooks/sensitive-data-guard.mjs"';
    expect(collectMismatches(bareMjs)).toEqual([
      expect.stringContaining('sensitive-data-guard.mjs has :null expected :8'),
    ]);

    const wrongMjs = JSON.parse(JSON.stringify(settings));
    wrongMjs.hooks.PreToolUse.find((g) => g.matcher === 'Read|Grep|Glob').hooks[0].command =
      'node runner - "/x/hooks/sensitive-data-guard.mjs":5';
    expect(collectMismatches(wrongMjs)).toEqual([
      expect.stringContaining('sensitive-data-guard.mjs has :5 expected :8'),
    ]);
  });

  it('installed .claude/settings.json passes the same suffix check', () => {
    const installed = JSON.parse(fs.readFileSync(SETTINGS_INSTALLED, 'utf8'));
    assertSuffixesMatchMap(installed);
  });
});

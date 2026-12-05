// TASK-005 — wiring parity: sensitive-data-guard / block-dangerous /
// record-execution run as in-proc `.mjs` module steps in every settings.json
// chain arg AND the omp ukit-bridge lists (SPEC §FR-008, §10). Same positions,
// same `:N`, same order as the pre-swap `.sh` args — the diff must be
// basename-only. Fail-closed/advisory registries must cover the `.mjs` names.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';
import {
  HOOK_EVENT_MAP,
  FAIL_CLOSED_SCRIPTS,
  ADVISORY_SCRIPTS,
} from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SETTINGS_TEMPLATE = path.join(ROOT, 'template_project/.claude/settings.json');
const SETTINGS_INSTALLED = path.join(ROOT, '.claude/settings.json');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const BRIDGE_TEMPLATE = path.join(ROOT, 'template_project/.omp/hooks/pre/ukit-bridge.js');
const BRIDGE_INSTALLED = path.join(ROOT, '.omp/hooks/pre/ukit-bridge.js');

// A chain arg is `"<path>.(sh|mjs)":<seconds>` — `.mjs` marks an in-proc module
// step (FR-001). Suffix-less args are still captured so the guard can flag them.
// Scoped to `hooks/` paths so the runner arg itself (`hook-chain-runner.mjs`,
// which legitimately carries no :N) is never mistaken for a chain step.
const SCRIPT_ARG_RE = /"([^"]*hooks\/[^"]*\.(?:sh|mjs))"(?::(\d+))?/g;

function chainArgsFor(command) {
  const args = [];
  for (const m of String(command || '').matchAll(SCRIPT_ARG_RE)) {
    args.push({ name: path.basename(m[1]), suffix: m[2] === undefined ? null : Number(m[2]) });
  }
  return args;
}

function groupArgs(settings, event, matcher) {
  const group = (settings.hooks?.[event] ?? []).find((g) => g.matcher === matcher)
    ?? (matcher === null ? (settings.hooks?.[event] ?? [])[0] : null);
  if (!group) return [];
  return (group.hooks ?? []).flatMap((h) => chainArgsFor(h.command));
}

function loadRenderedTemplateSettings() {
  return JSON.parse(renderTemplateString(fs.readFileSync(SETTINGS_TEMPLATE, 'utf8'), {
    compact: { autoCompactWindow: String(loadShippedCompactBudget().autoCompactWindow) },
  }));
}

// Expected post-swap arg lists — identical order + :N to the pre-swap `.sh`
// chain; only the three basenames changed extension (SPEC §FR-008).
const EXPECTED = {
  'PreToolUse/Read|Grep|Glob': [['sensitive-data-guard.mjs', 8]],
  'PreToolUse/Edit|Write': [
    ['sol-review-gate.mjs', 8],
    ['security-batch-guard.mjs', 8],
    ['protect-files.mjs', 8],
    ['stale-spec-guard.mjs', 11],
    ['pre-edit-backup.mjs', 8],
    ['skill-router.sh', 20],
    ['delegation-gate.mjs', 10],
    ['handoff-model-guard.mjs', 8],
    ['context-hardcap-gate.mjs', 8],
  ],
  'PreToolUse/Bash': [
    ['auto-allow-bash.mjs', 15],
    ['block-dangerous.mjs', 8],
    ['protect-files.mjs', 8],
    ['sensitive-data-guard.mjs', 8],
    ['delegation-gate.mjs', 10],
    ['handoff-model-guard.mjs', 8],
    ['context-hardcap-gate.mjs', 8],
    ['verification-guard.mjs', 8],
  ],
  'PostToolUse/Read|Grep|Glob': [['record-execution.mjs', 8]],
  'PostToolUse/Edit|Write': [
    ['post-edit-verify.sh', 8],
    ['record-execution.mjs', 8],
    ['task-watchdog.sh', 8],
    ['edit-hint.mjs', 8],
  ],
  'PostToolUse/Bash': [
    ['compress-output.mjs', 12],
    ['record-execution.mjs', 8],
  ],
  'UserPromptSubmit/-': [
    ['sensitive-data-guard.mjs', 8],
    ['record-execution.mjs', 8],
    ['sol-review-gate.mjs', 30],
    ['skill-router.sh', 20],
    ['vision-router.sh', 12],
    ['context-window-guard.sh', 10],
    ['mission-capture.mjs', 8],
    ['shell-watch.mjs', 8],
  ],
  'PostToolUse/TodoWrite|TaskCreate|TaskUpdate': [['mission-capture.mjs', 8]],
};

function assertGroupArgs(settings, label) {
  for (const [key, expected] of Object.entries(EXPECTED)) {
    const [event, matcher] = key.split('/');
    const actual = groupArgs(settings, event, matcher === '-' ? null : matcher)
      .map((a) => [a.name, a.suffix]);
    expect(actual, `${label} ${key}`).toEqual(expected);
  }
}

describe('settings.json .mjs arg swaps (template + installed)', () => {
  it('rendered template keeps every swapped arg at the same position with the same :N', () => {
    assertGroupArgs(loadRenderedTemplateSettings(), 'template');
  });

  it('installed .claude/settings.json carries the identical swaps', () => {
    assertGroupArgs(JSON.parse(fs.readFileSync(SETTINGS_INSTALLED, 'utf8')), 'installed');
  });
});

describe('registries cover the .mjs names', () => {
  it('bridge FAIL_CLOSED_SCRIPTS gains .mjs gates (keeps .sh fallback); ADVISORY gains record-execution.mjs', () => {
    for (const name of ['sensitive-data-guard.mjs', 'block-dangerous.mjs']) {
      expect(FAIL_CLOSED_SCRIPTS.has(name), `FAIL_CLOSED missing ${name}`).toBe(true);
    }
    for (const name of ['sensitive-data-guard.sh', 'block-dangerous.sh']) {
      expect(FAIL_CLOSED_SCRIPTS.has(name), `FAIL_CLOSED lost .sh fallback ${name}`).toBe(true);
    }
    expect(ADVISORY_SCRIPTS.has('record-execution.mjs')).toBe(true);
    expect(ADVISORY_SCRIPTS.has('record-execution.sh')).toBe(true);
  });

  it('runner FAIL_CLOSED_SCRIPTS (TASK-001) already covers the .mjs gates', () => {
    const runnerSrc = fs.readFileSync(RUNNER, 'utf8');
    for (const name of ['sensitive-data-guard.mjs', 'block-dangerous.mjs']) {
      expect(runnerSrc, `runner missing fail-closed ${name}`).toContain(`'${name}'`);
    }
  });
});

describe('bridge HOOK_EVENT_MAP mirrors settings 1:1', () => {
  const settings = loadRenderedTemplateSettings();

  it('tool_call / tool_result / before_agent_start lists equal the settings chain basenames', () => {
    expect(HOOK_EVENT_MAP.tool_call['Read|Grep|Glob'])
      .toEqual(groupArgs(settings, 'PreToolUse', 'Read|Grep|Glob').map((a) => a.name));
    expect(HOOK_EVENT_MAP.tool_call['Edit|Write'])
      .toEqual(groupArgs(settings, 'PreToolUse', 'Edit|Write').map((a) => a.name));
    expect(HOOK_EVENT_MAP.tool_call.Bash)
      .toEqual(groupArgs(settings, 'PreToolUse', 'Bash').map((a) => a.name));
    expect(HOOK_EVENT_MAP.tool_result['Read|Grep|Glob'])
      .toEqual(groupArgs(settings, 'PostToolUse', 'Read|Grep|Glob').map((a) => a.name));
    expect(HOOK_EVENT_MAP.tool_result['Edit|Write'])
      .toEqual(groupArgs(settings, 'PostToolUse', 'Edit|Write').map((a) => a.name));
    expect(HOOK_EVENT_MAP.tool_result.Bash)
      .toEqual(groupArgs(settings, 'PostToolUse', 'Bash').map((a) => a.name));
    expect(HOOK_EVENT_MAP.before_agent_start)
      .toEqual(groupArgs(settings, 'UserPromptSubmit', null).map((a) => a.name));
  });

  it('installed .omp bridge is byte-identical to the template', () => {
    expect(fs.readFileSync(BRIDGE_INSTALLED, 'utf8'))
      .toBe(fs.readFileSync(BRIDGE_TEMPLATE, 'utf8'));
  });
});

describe('end-to-end verdict parity (--emit-verdict)', () => {
  const secretPayload = JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'export OPENAI_API_KEY="sk-AbCdEf0123456789GhIjKlMn"' },
    session_id: 'sess-task005-parity',
    cwd: ROOT,
  });

  function runChain(scriptNames) {
    const scriptPaths = scriptNames.map((n) => path.join(ROOT, '.claude/hooks', n));
    return spawnSync('node', [RUNNER, '--emit-verdict', '-', ...scriptPaths], {
      input: secretPayload,
      encoding: 'utf8',
      timeout: 90000,
      env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
    });
  }

  it('a secret payload through the real PreToolUse Bash guard chain denies identically pre/post swap', () => {
    const preSwap = runChain(['block-dangerous.sh', 'sensitive-data-guard.sh']);
    const postSwap = runChain(['block-dangerous.mjs', 'sensitive-data-guard.mjs']);
    expect(postSwap.status).toBe(2);
    expect(postSwap.status).toBe(preSwap.status);
    expect(postSwap.stdout).toBe(preSwap.stdout);
    expect(postSwap.stderr).toBe(preSwap.stderr);
  });

  it('an .mjs step killed mid-chain before a fail-closed .mjs gate denies: exit 2 + stderr names the gate', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiring-mjs-'));
    const hooksDir = path.join(root, '.claude', 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    const hang = path.join(hooksDir, 'hang-advisory.sh');
    fs.writeFileSync(hang, '#!/usr/bin/env bash\nsleep 30\n', { mode: 0o755 });
    const gate = path.join(hooksDir, 'block-dangerous.mjs');
    fs.writeFileSync(gate, 'export async function runHook() { return { code: 0, stdout: "", stderr: "" }; }\n');
    const res = spawnSync('node', [RUNNER, '--emit-verdict', '{}', `${hang}:1`, gate], {
      encoding: 'utf8',
      timeout: 90000,
      env: process.env,
    });
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('block-dangerous.mjs');
  });
});

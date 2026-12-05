import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import yaml from 'yaml';

// Regression guard for a bug class that no unit test caught: a hook can be wired into
// template_project/.claude/settings.json without a matching entry in manifests/platform.full.yaml.
// The repo's own .claude/ tree is a hand-maintained dev mirror, so the hook works locally
// and every test stays green -- but `ukit install` never copies the file, so real users get
// settings.json pointing at a script that does not exist and the feature silently does
// nothing. That is exactly how the 220k context hard cap was about to ship dead in v2.0.2 —
// caught by a scratch-project install, not by the suite.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function readHookRefs(settingsPath) {
  const raw = readFileSync(settingsPath, 'utf8');
  const hooks = JSON.parse(raw).hooks ?? {};
  const refs = new Set();
  for (const match of JSON.stringify(hooks).matchAll(/hooks\/([A-Za-z0-9._-]+\.sh)/g)) {
    refs.add(match[1]);
  }
  return refs;
}

const manifest = yaml.parse(readFileSync(resolve(repoRoot, 'manifests/platform.full.yaml'), 'utf8'));
const templateSettings = resolve(repoRoot, 'template_project/.claude/settings.json');
const liveSettings = resolve(repoRoot, '.claude/settings.json');

function readLiveHookRefs() {
  if (!existsSync(liveSettings)) return readHookRefs(templateSettings);
  return readHookRefs(liveSettings);
}

describe('settings.json hook coverage', () => {
  it('gives every hook wired in template_project/.claude/settings.json a manifest entry', () => {
    const targets = new Set((manifest.items ?? []).map((item) => item.targetPath));
    const missing = [...readHookRefs(templateSettings)]
      .filter((hook) => !targets.has(`.claude/hooks/${hook}`))
      .sort();

    expect(missing).toEqual([]);
  });

  it('resolves every manifest hook sourceTemplate to a file that exists', () => {
    const missing = (manifest.items ?? [])
      .filter((item) => item.type === 'hook')
      .map((item) => item.sourceTemplate)
      .filter((sourceTemplate) => !existsSync(resolve(repoRoot, 'template_project', sourceTemplate)))
      .sort();

    expect(missing).toEqual([]);
  });

  it('keeps the live dev mirror and the template settings.json in agreement on hooks', () => {
    // If these drift, the dev mirror stops representing what users actually install, which is
    // what let the gap above go unnoticed.
    expect([...readLiveHookRefs()].sort()).toEqual([...readHookRefs(templateSettings)].sort());
  });

  it('project-important seed item resolves its sourceTemplate (TASK-040)', () => {
    const item = (manifest.items ?? []).find((entry) => entry.id === 'project-important');
    expect(item).toBeDefined();
    expect(item.mergeStrategy).toBe('skip');
    expect(item.targetPath).toBe('PROJECT_IMPORTANT.md');
    expect(item.packs).toEqual(['core']);
    expect(existsSync(resolve(repoRoot, 'template_project', item.sourceTemplate))).toBe(true);
  });

  it('hook-sensitive-data-guard requires ukit-runtime-scripts (fail-closed ordering, TASK-040)', () => {
    const item = (manifest.items ?? []).find((entry) => entry.id === 'hook-sensitive-data-guard');
    expect(item).toBeDefined();
    expect(item.requires).toContain('ukit-runtime-scripts');
  });

  it('manifest ships the worktree provisioner script (TASK-002 case 9)', () => {
    const hit = (manifest.items ?? []).find(
      (item) => item.targetPath === '.claude/ukit/index/provision-worktree.mjs',
    );
    expect(hit).toBeDefined();
    expect(existsSync(resolve(repoRoot, 'template_project', hit.sourceTemplate))).toBe(true);
  });
});

// BUG-C21-05: a registered hook timeout below the hook's own worst-case internal budget
// (stdin staging bound + node self-deadline) means the host SIGKILLs the bash wrapper
// while the node child still legally runs — an orphaned grandchild, and for the Stop
// gate a silently abandoned decision. Every registered timeout must cover
// stage-bound + deadline + margin.
describe('hook timeout budget vs internal deadline (BUG-C21-05)', () => {
  const templateHooksDir = resolve(repoRoot, 'template_project/.claude/hooks');
  const settings = JSON.parse(readFileSync(templateSettings, 'utf8'));

  function declaredBudgetMs(hookName) {
    const src = readFileSync(resolve(templateHooksDir, hookName), 'utf8');
    const stageMs = Number(src.match(/UKIT_HOOK_STAGE_MS:-(\d+)/)?.[1] ?? 2000);
    const deadlineMs = Math.max(
      0,
      ...src
        .split('\n')
        .filter((line) => line.includes('UKIT_HOOK_DEADLINE_MS'))
        .flatMap((line) => [...line.matchAll(/(\d+)/g)].map((m) => Number(m[1])))
        .filter((n) => n >= 500),
    );
    return { stageMs, deadlineMs };
  }

  function registeredTimeoutSec(hookName) {
    const timeouts = [];
    for (const event of Object.values(settings.hooks ?? {})) {
      for (const entry of event) {
        for (const hook of entry.hooks ?? []) {
          if (String(hook.command ?? '').includes(`hooks/${hookName}`)) timeouts.push(Number(hook.timeout));
        }
      }
    }
    return timeouts;
  }

  // The spec is every registered hook, not a hand-picked list — C21-05 shipped precisely
  // because a fixed BUDGETED_HOOKS list let four same-class hooks (auto-allow-bash,
  // vision-router, auto-prune-bash, reset-compact-pressure) drift out of coverage.
  const REGISTERED_HOOKS = [
    ...new Set(
      Object.values(settings.hooks ?? {})
        .flatMap((event) => event.flatMap((entry) => entry.hooks ?? []))
        .map((hook) => String(hook.command ?? '').match(/hooks\/([A-Za-z0-9._-]+\.sh)/)?.[1])
        .filter(Boolean),
    ),
  ].sort();
  const MARGIN_MS = 1000;

  for (const hookName of REGISTERED_HOOKS) {
    it(`registered timeout for ${hookName} covers stage + deadline + margin`, () => {
      const { stageMs, deadlineMs } = declaredBudgetMs(hookName);
      const timeouts = registeredTimeoutSec(hookName);
      expect(timeouts.length).toBeGreaterThan(0);
      const requiredMs = stageMs + deadlineMs + MARGIN_MS;
      for (const t of timeouts) {
        expect(t * 1000, `${hookName} timeout ${t}s < internal budget ${requiredMs}ms`).toBeGreaterThanOrEqual(requiredMs);
      }
    });
  }
});

// BUG-C21-14: autoDiscoverTemplates:false silently skips any template file without a
// manifest item — task-budget-validator.mjs shipped in template_project/ but never installed,
// so the agent-documented command 404'd on fresh installs. Every file under
// template_project/.claude/ukit/index/ must be covered by a manifest item.
describe('ukit index manifest coverage (BUG-C21-14)', () => {
  it('every template file under .claude/ukit/index/ is covered by a manifest item', async () => {
    const { readdirSync, statSync } = await import('node:fs');
    const indexDir = resolve(repoRoot, 'template_project/.claude/ukit/index');
    const files = [];
    (function walk(dir) {
      for (const name of readdirSync(dir)) {
        const p = resolve(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(p);
      }
    })(indexDir);

    const covered = new Set();
    for (const item of manifest.items ?? []) {
      // Link items' sourceTemplate is relative to projectRoot, not templatesRoot.
      if (item.type === 'link' || typeof item.sourceTemplate !== 'string') continue;
      const src = resolve(repoRoot, 'template_project', item.sourceTemplate);
      if (!existsSync(src)) continue;
      if (statSync(src).isDirectory()) {
        (function walk(dir) {
          for (const name of readdirSync(dir)) {
            const p = resolve(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else covered.add(p);
          }
        })(src);
      } else {
        covered.add(src);
      }
    }

    const uncovered = files.filter((f) => !covered.has(f)).map((f) => f.replace(`${repoRoot}/`, ''));
    expect(uncovered).toEqual([]);
  });
});

// BUG-C21-16: verification-guard.sh was shipped + manifest-listed but registered on zero
// events — the policy it enforces could never execute. It is a PreToolUse Bash gate.
describe('verification-guard wiring (BUG-C21-16)', () => {
  it('template_project/.claude/settings.json registers verification-guard.sh on PreToolUse Bash', () => {
    const settings = JSON.parse(readFileSync(templateSettings, 'utf8'));
    const bashCommands = (settings.hooks?.PreToolUse ?? [])
      .filter((entry) => entry.matcher === 'Bash')
      .flatMap((entry) => entry.hooks ?? [])
      .map((hook) => String(hook.command ?? ''));
    expect(bashCommands.some((command) => command.includes('verification-guard.mjs'))).toBe(true);
  });

  it('omp bridge maps tool_call.Bash to verification-guard.sh as an advisory script', async () => {
    const bridge = await import(resolve(repoRoot, 'template_project/.omp/hooks/pre/ukit-bridge.js'));
    expect(bridge.HOOK_EVENT_MAP.tool_call.Bash).toContain('verification-guard.mjs');
    expect(bridge.ADVISORY_SCRIPTS.has('verification-guard.mjs')).toBe(true);
    expect(bridge.FAIL_CLOSED_SCRIPTS.has('verification-guard.mjs')).toBe(false);
  });
});

// @test-size small
// b29 lane C3 — V5-06:211 + V5-13:059 execution-authority half of the custom-settings rows: the
// real router (skill-router-core.mjs runSkillRouter, driven offline through routeInProcess like
// C3's attribution test) reads the owner's autonomy.level straight from the real
// .ukit/storage/config.json. With a broad risky prompt (inferTaskType classifies non-trivial from
// the prompt text, no index and no targeted lane), conservative autonomy keeps the confirm-first
// ask — policyMode 'confirm-then-broad' and nextActionType 'ask-user-confirmation' persisted in
// the real route state — while the default autonomy runs the same broad verification without the
// ask, so the setting is load-bearing for the execution-authority outcome. Cases: 1
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { routeInProcess } from '../../helpers/routerInProcess.js';

let base;
afterEach(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); base = null; });

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');

const openRoot = ({ conservative }) => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-c3-auth-')));
  const root = path.join(base, 'proj');
  const home = path.join(base, 'home');
  fs.mkdirSync(root); fs.mkdirSync(home);
  execFileSync('git', ['init', '-q'], { cwd: root });
  // a real package with a test script: the only verification lane the resolver can offer for a
  // broad risky prompt is the broad test run (no index, no related tests, no target file)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    name: 'b29-authority-fixture',
    private: true,
    packageManager: 'yarn@1.22.22',
    scripts: { test: 'vitest run' },
  }, null, 2));
  // the REAL route catalog asset (as installs ship it) plus an owner-authored skill whose
  // declared triggers route the risky prompt — the product's own opt-in routing surface, so
  // the router takes its indexed-context lane and reaches the execution-authority policy
  fs.mkdirSync(path.join(root, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs'),
    path.join(root, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  const skillDir = path.join(root, '.claude', 'skills', 'owner-risk-review');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'),
    '---\ntriggers:\n  - authentication\n  - permission\n---\n# owner risk review\n');
  if (conservative) {
    // the owner's legitimate custom setting in the real runtime config the router reads
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ autonomy: { level: 'conservative' } }));
  }
  return { root, home };
};

const payload = (root, prompt) => ({ session_id: 's-auth', hook_event_name: 'UserPromptSubmit', cwd: root, prompt });
const RISKY_BROAD_PROMPT = 'implement authentication and permission handling for the admin console';
const readState = (root) => JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));

describe('b29 C3: custom autonomy setting steers the real execution-authority branch offline', () => {
  it('[C3-authority-conservative-211] a broad risky prompt under conservative autonomy persists confirm-then-broad / ask-user-confirmation in the real route state, while the default autonomy auto-runs the same broad verification', async () => {
    // conservative: the owner's confirm-first opt-in keeps the ask on the broad risky lane
    const conservativeRoot = openRoot({ conservative: true });
    const conservative = await routeInProcess(payload(conservativeRoot.root, RISKY_BROAD_PROMPT), { root: conservativeRoot.root, home: conservativeRoot.home });
    expect(conservative.exitCode, String(conservative.stderr).slice(0, 300)).toBe(0);
    const conservativeState = readState(conservativeRoot.root);
    expect(conservativeState.routeSummary.line).toContain('task=non-trivial'); // inferTaskType classified the risky prompt non-trivial
    expect(conservativeState.routeSummary.line).toContain('policy=confirm-then-broad');
    expect(conservativeState.routeSummary.policyMode).toBe('confirm-then-broad'); // skill-router-core.mjs:2025 — the confirm-first authority outcome
    expect(conservativeState.routeSummary.nextActionType).toBe('ask-user-confirmation'); // :2194 — the ask, persisted (:3337) in real route state
    expect(conservativeState.routeSummary.nextActionCommand).toBeNull(); // nothing broad was auto-run
    expect(conservativeState.routeSummary.primaryCommands).toEqual(['yarn test']); // the broad-only primary lane that required the ask

    // default (no custom setting): the same prompt and project auto-runs the same broad
    // verification without the ask — proving the conservative setting is load-bearing
    const defaultRoot = openRoot({ conservative: false });
    const defaulted = await routeInProcess(payload(defaultRoot.root, RISKY_BROAD_PROMPT), { root: defaultRoot.root, home: defaultRoot.home });
    expect(defaulted.exitCode, String(defaulted.stderr).slice(0, 300)).toBe(0);
    const defaultState = readState(defaultRoot.root);
    expect(defaultState.routeSummary.line).toContain('task=non-trivial');
    expect(defaultState.routeSummary.policyMode).not.toBe('confirm-then-broad');
    expect(defaultState.routeSummary.nextActionType).toBe('run-primary-verification');
  });
});

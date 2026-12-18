// @test-size medium
// b29 lane A3 — V5-10:150: legitimate custom settings and ownership protections stay effective along
// task type, Playbook and policy: the task type selects the playbook, the owner's project playbook
// (a custom setting) wins over the builtin policy, and the techIntel.autoRoute policy toggle in
// .ukit/storage/config.json removes/reinstates the requiresConfig route in the real hook guidance.
// Real registry + real router hook body in a temp project. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolvePlaybookId, loadRegistry } from '../../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { routeInProcess } from '../../helpers/routerInProcess.js';

const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
const ROUTE_TASK = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const runRouteTask = (prompt) => {
  const r = spawnSync(process.execPath, [ROUTE_TASK, prompt, '--root', root, '--adapter', 'codex', '--session-id', `s-rt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`], {
    cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  expect(r.status).toBe(0);
  return { out: `${r.stdout}\n${r.stderr}` };
};

const BUILTIN = path.join(REPO, 'template_user', 'playbooks');
const CATALOG = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const LANE_SIGNALS = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'lane-signals.mjs');
const TECH_INTEL_PROMPT = 'reverse engineer the compiled binary in dist/app.min.js';

let root;
let home;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-policy-')));
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-policy-home-')));
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(LANE_SIGNALS, path.join(root, '.claude/ukit/index/lane-signals.mjs'));
  fs.mkdirSync(path.join(root, '.claude/skills/technical-intelligence'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/technical-intelligence/SKILL.md'), '# technical-intelligence\n');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

const configPath = () => path.join(root, '.ukit', 'storage', 'config.json');
const writeConfig = (obj) => {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(obj));
};
const removeConfig = () => { try { fs.rmSync(configPath()); } catch { /* none */ } };
let hookSeq = 0;
const hookState = async (prompt) => {
  hookSeq += 1;
  const r = await routeInProcess(
    { session_id: `s-policy-${hookSeq}`, hook_event_name: 'UserPromptSubmit', cwd: root, prompt },
    { root, home },
  );
  expect(r.exitCode).toBe(0);
  const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
  return { ...state, stdout: r.stdout };
};

describe('V5-10:150 custom settings along task type, Playbook and policy', () => {
  it('[A3-V510150-tasktype] the task type selects the playbook lane: defect goes to bug-fix, delivery to release', async () => {
    const defect = await resolvePlaybookId({ promptText: 'Fix the login crash when the password is empty', executionMode: 'local-fix', homeDir: null, builtinDir: BUILTIN });
    expect(defect.playbookId).toBe('bug-fix');
    expect(defect.lane).toBe('find-cause');
    const delivery = await resolvePlaybookId({ promptText: 'Publish the release to npm', homeDir: null, builtinDir: BUILTIN });
    expect(delivery.playbookId).toBe('release');
    expect(delivery.lane).toBe('review-release');
    // an ordinary build task type takes the feature playbook, not the defect one
    const feature = await resolvePlaybookId({ promptText: 'Add a CSV export button to the reports page', executionMode: 'local-build', homeDir: null, builtinDir: BUILTIN });
    expect(feature.playbookId).toBe('small-feature');
  });

  it('[A3-V510150-playbook] the owner project playbook wins the registry over the builtin policy and is the delivered rule', async () => {
    fs.mkdirSync(path.join(root, '.ukit/playbooks'), { recursive: true });
    const ownerFile = path.join(root, '.ukit/playbooks/bug-fix.md');
    fs.writeFileSync(ownerFile, '---\nid: bug-fix\nlanes: [find-cause]\n---\n1. B29-OWNER-STEP reproduce on the staging cluster first\n');
    const recs = await loadRegistry({ projectRoot: root, homeDir: home, builtinDir: BUILTIN });
    const rec = recs.find((r) => r.playbookId === 'bug-fix');
    expect(rec).toMatchObject({ source: 'project', file: ownerFile, frontmatterValid: true, lanes: ['find-cause'] });
    // the route resolved for this defect task type lands on the owner's playbook record
    const resolved = await resolvePlaybookId({ promptText: 'Fix the login crash when the password is empty', executionMode: 'local-fix', homeDir: home, projectRoot: root, builtinDir: BUILTIN });
    expect(resolved).toMatchObject({ playbookId: 'bug-fix', source: 'project', file: ownerFile });
    // and the real route-task delivery path injects the owner's body, not the builtin policy text
    const delivered = await runRouteTask('Fix the login crash when the password is empty');
    const ownerBody = /<ukit-playbook id="bug-fix">\n([\s\S]*?)\n<\/ukit-playbook>/.exec(delivered.out)?.[1];
    expect(ownerBody).toContain('B29-OWNER-STEP');
    expect(ownerBody).not.toContain('Binary-search');
    // owner file removed: the builtin policy serves the same id and its builtin body again
    fs.rmSync(ownerFile);
    const builtin = await resolvePlaybookId({ promptText: 'Fix the login crash when the password is empty', executionMode: 'local-fix', homeDir: home, projectRoot: root, builtinDir: BUILTIN });
    expect(builtin.playbookId).toBe('bug-fix');
    expect(builtin.source).toBe('builtin');
    const builtinDelivered = await runRouteTask('Fix the login crash when the password is empty');
    const builtinBody = /<ukit-playbook id="bug-fix">\n([\s\S]*?)\n<\/ukit-playbook>/.exec(builtinDelivered.out)?.[1];
    expect(builtinBody).toContain('Binary-search');
    expect(builtinBody).not.toContain('B29-OWNER-STEP');
  });

  it('[A3-V510150-policy] the techIntel.autoRoute policy toggle removes and reinstates the requiresConfig route in real hook guidance', async () => {
    // policy off: the config-gated technical-intelligence route is dropped even though the prompt matches
    writeConfig({ techIntel: { autoRoute: false } });
    const off = await hookState(TECH_INTEL_PROMPT);
    expect((off.activeSkills ?? []).map((x) => x.id)).not.toContain('technical-intelligence');

    // policy restored (default on): the same prompt routes the technical-intelligence guidance
    removeConfig();
    const on = await hookState(TECH_INTEL_PROMPT);
    expect((on.activeSkills ?? []).map((x) => x.id)).toContain('technical-intelligence');

    // the toggle flips back: the route disappears again (restore + effect, both directions)
    writeConfig({ techIntel: { autoRoute: false } });
    const offAgain = await hookState(TECH_INTEL_PROMPT);
    expect((offAgain.activeSkills ?? []).map((x) => x.id)).not.toContain('technical-intelligence');
  });
});

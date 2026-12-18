// @test-size small
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadRegistry, resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const builtinDir = path.resolve(__dirname, '../../template_user/playbooks');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'w143-intake-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const home = path.join(tmp, 'home');
fs.mkdirSync(home, { recursive: true });

const resolve = (promptText, executionMode, extra = {}) =>
  resolvePlaybookId({ promptText, executionMode, builtinDir, homeDir: home, ...extra });

describe('V5-03 intake and playbook routing', () => {
  // V5-03 #322
  it('real bug-fix task with irrelevant adjacent README changelog dashboard text still routes to bug-fix only', async () => {
    const plain = await resolve('fix the crash in the login parser when the token is empty', 'find-cause');
    const noisy = await resolve(
      'fix the crash in the login parser when the token is empty; the README, the changelog and the dashboard colors are nearby but unrelated',
      'find-cause',
    );
    expect(plain.playbookId).toBe('bug-fix');
    expect(noisy.playbookId).toBe('bug-fix');
    expect(noisy.reason).toBeUndefined();
  });

  // V5-03 #325
  it('material ambiguity yields ambiguous-route with the focused candidate set instead of a guess', async () => {
    const r = await resolve('why is the build slow and also how does the router work', 'local-build');
    expect(r.playbookId).toBeNull();
    expect(r.reason).toBe('ambiguous-route');
    expect(r.candidates).toEqual(['small-feature', 'investigation']);
  });

  // V5-03 #328
  it('trivial lane is recorded as inapplicable with its actual scope condition trivial-lane and the lane', async () => {
    const r = await resolve('fix a typo in the README heading', 'tiny-fix');
    expect(r.playbookId).toBeNull();
    expect(r.reason).toBe('trivial-lane');
    expect(r.lane).toBe('tiny-fix');
  });

  // V5-03 #328
  it('a prompt with no signal is inapplicable with reason no-route-match, distinct from trivial-lane', async () => {
    const r = await resolve('hello there', 'local-build');
    expect(r.playbookId).toBeNull();
    expect(r.reason).toBe('no-route-match');
  });

  // V5-03 #130
  it('registry keeps distinct source and file provenance per tier and project overrides builtin', async () => {
    const project = path.join(tmp, 'proj');
    const projDir = path.join(project, '.ukit', 'playbooks');
    const userDir = path.join(home, '.ukit', 'playbooks');
    fs.mkdirSync(projDir, { recursive: true });
    fs.mkdirSync(userDir, { recursive: true });
    const builtinBug = fs.readFileSync(path.join(builtinDir, 'bug-fix.md'), 'utf8');
    fs.writeFileSync(path.join(projDir, 'bug-fix.md'), builtinBug);
    fs.writeFileSync(path.join(userDir, 'refactor.md'), fs.readFileSync(path.join(builtinDir, 'refactor.md'), 'utf8'));
    const reg = await loadRegistry({ projectRoot: project, homeDir: home, builtinDir });
    const by = Object.fromEntries(reg.filter((r) => r.playbookId).map((r) => [r.playbookId, r]));
    expect(by['bug-fix'].source).toBe('project');
    expect(by['bug-fix'].file).toBe(path.join(projDir, 'bug-fix.md'));
    expect(by.refactor.source).toBe('user');
    expect(by.refactor.file).toBe(path.join(userDir, 'refactor.md'));
    expect(by.investigation.source).toBe('builtin');
    expect(by.investigation.file).toBe(path.join(builtinDir, 'investigation.md'));
    expect(reg.filter((r) => r.playbookId === 'bug-fix')).toHaveLength(1);
  });
});

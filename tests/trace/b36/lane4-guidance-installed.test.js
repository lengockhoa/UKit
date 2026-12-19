// @test-size large — honest resource profile: the real installed-consumer harness (npm pack of
// this worktree, `npm i -g` into an isolated prefix + isolated HOME), TWO real `ukit install`
// runs into a disposable git project (the second one over seeded owner customization), and real
// installed-CLI + installed-router drives. The gap for V5-06:002 names an "installed-consumer
// test of the stated behaviour" as the honest cure, so the row is closed on a real installed
// copy, not on the worktree sources. Well above the integration nominal — npm pack + the double
// install alone exceed it.
//
// b36 lane 4, V5-06:002 (pool-plan §Lane 4): activate relevant managed and project guidance
// through normal callers with traceable decisions, verification, and preserved user
// customization — driven through the INSTALLED consumer: the normal caller surface (the
// installed route-task CLI) activates managed guidance (debugging-toolkit) and the project
// playbook (bug-fix); decisions are traceable in the installed router state + audit; the rerun
// is the verification; and a second install preserves the seeded owner customization.
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  disposeInstalled, driveRecord, ensureInstalled, envOf, expectGapTie, expectRowIdentity, makeProject, runInstalled,
} from './lane4-helpers.mjs';

describe('b36 lane 4 — V5-06:002 installed guidance activation (installed consumer)', () => {
  let ctx = null;
  beforeAll(async () => { ctx = await ensureInstalled(); }, 600_000);
  afterAll(() => disposeInstalled());

  it('V5-06:002 — "Your task is to activate relevant managed and project guidance through normal callers with traceable decisions, verification, and preserved user customization." (installed consumer)', { timeout: 420_000 }, async () => {
    expectRowIdentity('V5-06', '002');
    expectGapTie('V5-06', '002', 'V5-06:002');
    const project = makeProject(ctx.base, 'proj-guidance');
    fs.mkdirSync(path.join(project.root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(project.root, 'src', 'index.js'), 'export const main = () => 1;\n');

    // First real install into the disposable project: the runtime storage is created.
    const install1 = runInstalled(ctx, project.root, ['install'], { timeout: 300_000 });
    expect(install1.status, `ukit install failed: ${String(install1.stderr).slice(-400)}`).toBe(0);
    const configPath = path.join(project.root, '.ukit', 'storage', 'config.json');
    expect(fs.existsSync(configPath), 'install creates the project runtime config').toBe(true);

    // Seed owner customization: an autonomy policy edit + a custom project skill.
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    cfg.autonomy = { ...(cfg.autonomy ?? {}), level: 'conservative' };
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
    const ownSkillDir = path.join(project.root, '.claude', 'skills', 'my-own-skill');
    fs.mkdirSync(ownSkillDir, { recursive: true });
    fs.writeFileSync(path.join(ownSkillDir, 'SKILL.md'), '---\nname: my-own-skill\ndescription: owner-authored project skill\ntriggers:\n  - my own skill\n---\nOwner body.\n');

    // Second real install over the customization: ordinary ukit update must preserve it.
    const install2 = runInstalled(ctx, project.root, ['install'], { timeout: 300_000 });
    expect(install2.status, `second ukit install failed: ${String(install2.stderr).slice(-400)}`).toBe(0);
    const cfg2 = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(cfg2.autonomy?.level, 'owner autonomy policy survives the second install').toBe('conservative');
    expect(fs.existsSync(path.join(ownSkillDir, 'SKILL.md')), 'custom project skill survives the second install').toBe(true);

    // Normal caller: the installed router CLI (the same surface Claude Code drives) activates
    // managed + project guidance for a real prompt.
    const installedCli = path.join(project.root, '.claude', 'ukit', 'index', 'route-task.mjs');
    const prompt = 'fix the flaky test bug';
    const drive = (p) => spawnSync(process.execPath, [installedCli, p, '--target', 'src/index.js', '--root', project.root], {
      cwd: project.root, encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, HOME: ctx.home },
    });
    const r1 = drive(prompt);
    expect(r1.status, `installed router drive failed: ${String(r1.stderr).slice(-400)}`).toBe(0);
    const skills = /^skills: (.+)$/m.exec(r1.stdout)?.[1]?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    expect(skills, 'the managed debugging rule is activated through the normal caller').toContain('debugging-toolkit');
    expect(/^playbook: ([a-z0-9-]+)/m.exec(r1.stdout)?.[1], 'the project playbook guidance is activated').toBe('bug-fix');
    expect(/^modelTier: (.+)$/m.exec(r1.stdout)?.[1]?.trim().length ?? 0, 'the drive carries a model tier').toBeGreaterThan(0);

    // Traceable decisions: the installed router state + audit record the real decision.
    const statePath = path.join(project.root, '.claude', 'ukit', 'skill-router-state.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(state.source, 'the decision carries its origin').toBe('task-route');
    expect(String(state.requestKey ?? '').length, 'the decision carries a request key').toBeGreaterThan(0);
    expect(String(state.taskInstanceId ?? '').length, 'the decision carries a task instance id').toBeGreaterThan(0);
    expect(state.activeSkills.map((s) => s.id), 'the activated rule set is recorded traceably').toContain('debugging-toolkit');
    expect(state.semanticIdentity?.promptFingerprint, 'the prompt identity is fingerprinted').toMatch(/^[0-9a-f]{64}$/);
    const auditPath = path.join(project.root, '.ukit', 'storage', 'cache', 'route-audit.json');
    expect(fs.existsSync(auditPath), 'the decision is audited').toBe(true);

    // Verification: the rerun drive reproduces the same guidance activation and decision.
    const r2 = drive(prompt);
    expect(r2.status).toBe(0);
    const skills2 = /^skills: (.+)$/m.exec(r2.stdout)?.[1]?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    expect(skills2).toEqual(skills);
    const state2 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(state2.requestKey).toBe(state.requestKey);
    expect(JSON.stringify(state2.activeSkills)).toBe(JSON.stringify(state.activeSkills));

    // Project guidance is real guidance: the installed catalog module sees the owner skill.
    const installedCatalog = await import(pathToFileURL(path.join(project.root, '.claude', 'ukit', 'index', 'route-catalog.mjs')).href);
    const managedIds = installedCatalog.ROUTE_CATALOG.map((e) => e.id);
    const custom = await installedCatalog.listCustomSkillIds(project.root, managedIds);
    expect(custom, 'the owner-authored skill is recognized as project guidance').toContain('my-own-skill');

    // The recorded drive contract (446): real environment, invocation, expected, observed, terminal.
    const rec = driveRecord({
      drive: 'installed-guidance-activation',
      environment: envOf(project.root),
      invocation: ['ukit', 'install', '(x2)', '&&', 'node', '.claude/ukit/index/route-task.mjs', prompt, '--target src/index.js'],
      expected: 'Managed and project guidance activates through normal callers with traceable decisions, verification, and preserved user customization',
      observed: { skills, playbook: 'bug-fix', requestKey: Boolean(state.requestKey), autonomyPreserved: cfg2.autonomy?.level, customSkillPreserved: true },
      terminal: { exitCode: r2.status },
    });
    expect(rec.environment.platform).toBe(process.platform);
    expect(rec.terminal.exitCode).toBe(0);
  });
});

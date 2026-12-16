// @test-size medium
// Wave 9 (N=7) V5-06: one playbook rule followed through every supported caller of an installed project - the Claude Code /
// omp router hook (skill-router-core loading the project-installed registry), the Codex entry (the installed route-task.mjs),
// the package route (deriveTaskRoute) and `ukit playbook show`. Temp project + HOME only.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import { loadRegistry as srcLoadRegistry, resolvePlaybookRoute as srcResolve } from '../../src/index/playbookRegistry.js';
import { readActive, readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { BUG, body, pb, useInstalledProject, write } from './w97PlaybookCallersHarness.js';

const p = useInstalledProject();

describe('every supported caller reaches the same canonical rule', () => {
  // V5-06 #146
  // V5-06 #343
  it('a project rule reaches the hook, the installed Codex entry, the package route and playbook show through one file', async () => {
    write(p.root, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. PROJECT-STEP reproduce in staging\nReply: p.root cause, how verified.'));
    const c = p.codex();
    expect(c.status).toBe(0);
    expect(body(c.out)).toBe('1. PROJECT-STEP reproduce in staging\nReply: p.root cause, how verified.');
    expect(p.routeState(c.sid).playbookFile).toBe(p.projectFile());
    const h = await p.hook();
    expect(h.exitCode).toBe(0);
    expect(body(h.stdout)).toBe('1. PROJECT-STEP reproduce in staging\nReply: p.root cause, how verified.');
    expect(p.routeState(h.sid).playbookFile).toBe(p.projectFile());
    const pkg = await deriveTaskRoute({ rootDir: p.root, promptText: BUG, homeDir: p.home });
    expect([pkg.routeSummary.playbookId, pkg.routeSummary.playbookFile]).toEqual(['bug-fix', p.projectFile()]);
    const s = await p.show('bug-fix');
    expect(s).toContain('source: project');
    expect(s).toContain(`routing: project (${p.projectFile()})`);
  });

  // V5-06 #445
  it('the edited package source and the managed copy installed in the project resolve every prompt to the same rule', async () => {
    write(p.root, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. PROJECT-STEP'));
    write(p.home, '.ukit/playbooks/release.md', pb('release', '1. USER-RELEASE', '[review-release]'));
    const mirror = await p.installedRegistry();
    const builtinDir = path.resolve('template_user/playbooks');
    const prompts = [BUG, 'release version 1.2.0 and publish to npm', 'fix the typo in the README', 'how does the cache invalidation work', 'fix the crash in src/app.js, then publish to npm'];
    for (const promptText of prompts) {
      const args = { promptText, projectRoot: p.root, homeDir: p.home, builtinDir };
      expect(await mirror.resolvePlaybookRoute(args)).toEqual(await srcResolve(args));
    }
    const strip = (rs) => rs.map((r) => [r.playbookId, r.source, r.file, r.frontmatterValid]);
    expect(strip(await mirror.loadRegistry({ projectRoot: p.root, homeDir: p.home, builtinDir }))).toEqual(strip(await srcLoadRegistry({ projectRoot: p.root, homeDir: p.home, builtinDir })));
  });
});

describe('user customization through the real schema and its evidence producer', () => {
  // V5-06 #171
  it('a user playbook with id and lanes frontmatter is the delivered rule for both host entries and survives a project without one', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP bisect first'));
    expect(body((await p.hook()).stdout)).toBe('1. USER-STEP bisect first');
    expect(body(p.codex().out)).toBe('1. USER-STEP bisect first');
    const s = await p.show('bug-fix');
    expect(s).toContain('source: user');
    expect(s).toContain(`routing: user (${p.userFile()})`);
  });

  // V5-06 #175
  // V5-06 #114
  it('the registry record is the evidence producer: route state, the mission playbook record and the injection event all name it', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP\nReply: p.root cause.'));
    const rec = (await (await p.installedRegistry()).loadRegistry({ projectRoot: p.root, homeDir: p.home })).find((r) => r.playbookId === 'bug-fix');
    expect(rec).toMatchObject({ source: 'user', file: p.userFile(), frontmatterValid: true, lanes: ['find-cause'] });
    const h = await p.hook();
    expect(p.routeState(h.sid).playbookFile).toBe(rec.file);
    const mid = readActive(p.root).sessions[h.sid].missionId;
    expect(JSON.parse(fs.readFileSync(path.join(missionDir(p.root, mid), 'playbook-active.json'), 'utf8'))).toMatchObject({ id: 'bug-fix', file: rec.file, checked: false });
    // the injection record names the playbook, its status and the owning session (one record, no replacement)
    const inj = readEvents(p.root, mid).filter((e) => e.kind === 'playbook.injected');
    expect(inj.map((e) => e.data)).toEqual([{ playbookId: 'bug-fix', status: 'injected' }]);
    expect(inj[0].sessionKey).toBe(h.sid);
    expect(inj[0].engine).toBe('claude');
  });
});

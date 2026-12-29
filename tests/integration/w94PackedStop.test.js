// @test-size medium
// Wave 9 (N=4) V5-09 / V5-01: the exact packed candidate (npm pack tarball of this checkout), installed by its own
// `bin/ukit install`, enforces owner STOP through the hook commands the installed settings.json declares and through
// the packaged Codex guard; the installed managed files and the packaged CLI are the edited source, byte for byte.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { packArtifact, installedProject, removeTmp, REPO } from './w94PackedHarness.js';

let art; let p;
beforeAll(() => { art = packArtifact(); p = installedProject(art); p.install(); }, 90000);
afterAll(removeTmp);

const VERSION = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;

describe('V5-09 packed candidate STOP path', { timeout: 60000 }, () => {
  // V5-09 #222 #477
  it('the exact packed tarball installs and its ordinary hook path fences every tool after an owner STOP', () => {
    expect(art.shasum).toBe(art.meta.shasum);
    expect(art.meta.version).toBe(VERSION);
    expect(p.ukit('--version').out.trim()).toBe(`ukit ${VERSION}`);
    expect(p.tool('Bash', { command: 'ls' }).deny).toBe(null);
    p.say('Add a CSV export to src/report.js');
    const s = p.say('stop');
    expect(s.out.additionalContext).toMatch(/^\[owner STOP\] state saved \(checkpoint #1\); no new work starts until the owner explicitly resumes/);
    const d = p.tool('Bash', { command: 'ls' });
    expect(d.command).toContain('"${CLAUDE_PROJECT_DIR}/.claude/hooks/owner-stop-gate.mjs:5"');
    expect(d.deny).toMatch(/^Owner STOP is in effect for this task/);
    expect(p.tool('Agent', { description: 'x', prompt: 'edit src/a.js' }, { tool_use_id: 'a1' }).deny).toMatch(/Owner STOP/);
    const cp = JSON.parse(fs.readFileSync(path.join(p.missionDir(), 'checkpoints/1.json'), 'utf8'));
    expect(cp).toMatchObject({ trigger: 'owner-stop', stop: { ownerStop: true }, objective: { text: 'Add a CSV export to src/report.js' } });
    expect(p.events().some((e) => e.kind === 'dispatch' && e.data.toolUseId === 'a1')).toBe(false);
  });

  // V5-09 #222
  it('the packaged Codex guard refuses commit, push, tag and publish in the stopped mission from every session and allows a session with an order of its own', () => {
    for (const cmd of [['git', 'commit', '-m', 'x'], ['git', 'push'], ['git', 'tag', 'v9'], ['npm', 'publish']]) {
      const r = p.ukit('mission', 'guard', '--session', 's1', ...cmd);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/REFUSED - owner STOP is in effect/);
    }
    // the STOP is the mission's: a session that never spoke does not get around it
    expect(p.ukit('mission', 'guard', '--session', 's2', 'git', 'push')).toMatchObject({ code: 1, out: expect.stringMatching(/REFUSED - owner STOP is in effect/) });
    p.say('Add a JSON export to src/report.js', 's2');
    const other = p.ukit('mission', 'guard', '--session', 's2', 'git', 'push');
    expect(other.code).toBe(0);
    expect(other.out).toMatch(/allowed \(git command; no STOP, gates met\)/);
  });
});

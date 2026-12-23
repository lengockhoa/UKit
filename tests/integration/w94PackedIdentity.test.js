// @test-size medium
// Wave 9 (N=4) V5-09 / V5-01: the managed files installed from the exact packed candidate (npm pack tarball of this
// checkout) are the edited source byte for byte, and the normal package invocation runs the packaged CLI source.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { packArtifact, installedProject, removeTmp, REPO, sha256 } from './w94PackedHarness.js';

let art; let p;
beforeAll(() => { art = packArtifact(); p = installedProject(art); p.install(); p.say('stop'); }, 90000);
afterAll(removeTmp);

describe('packed managed artifacts versus edited source', { timeout: 60000 }, () => {
  // V5-09 #445 V5-01 #445
  it('installed hooks and runtime are byte-identical to the edited template source and to the tarball contents', () => {
    const rel = ['.claude/hooks/owner-stop-gate.mjs', '.claude/hooks/mission-capture.mjs', '.claude/hooks/sol-review-gate.mjs', '.claude/ukit/runtime/hook-chain-runner.mjs'];
    const mission = fs.readdirSync(path.join(REPO, 'template_project/.claude/ukit/runtime/mission')).filter((n) => n.endsWith('.mjs')).map((n) => `.claude/ukit/runtime/mission/${n}`);
    expect(mission.length).toBeGreaterThan(3);
    for (const r of [...rel, ...mission]) {
      const src = sha256(path.join(REPO, 'template_project', r));
      expect(sha256(path.join(art.pkg, 'template_project', r)), r).toBe(src);
      expect(sha256(path.join(p.root, r)), r).toBe(src);
    }
    expect(sha256(path.join(art.pkg, 'src/cli/commands/mission.js'))).toBe(sha256(path.join(REPO, 'src/cli/commands/mission.js')));
  });

  // V5-01 #426
  it('the normal package invocation runs the packaged source, not the checkout: a sentinel in the packaged CLI shows up', () => {
    const f = path.join(art.pkg, 'src/cli/commands/mission.js');
    const orig = fs.readFileSync(f, 'utf8');
    expect(orig).toContain('REFUSED - owner STOP is in effect');
    fs.writeFileSync(f, orig.replace('REFUSED - owner STOP is in effect', 'REFUSED - W94-SENTINEL owner STOP is in effect'));
    try {
      expect(p.ukit('mission', 'guard', '--session', 's1', 'git', 'push').out).toMatch(/W94-SENTINEL/);
      // the checkout CLI does not carry the sentinel, so the packaged path is what ran
      const repoRun = spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'mission', 'guard', '--session', 's1', 'git', 'push'], { cwd: p.root, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: art.home } });
      expect(`${repoRun.stdout}${repoRun.stderr}`).toMatch(/REFUSED - owner STOP/);
      expect(`${repoRun.stdout}${repoRun.stderr}`).not.toMatch(/W94-SENTINEL/);
    } finally { fs.writeFileSync(f, orig); }
  });

  // V5-09 #446 V5-01 #446
  it('records environment, invocation, expected and observed result and terminal status for the STOP guard run', () => {
    const invocation = ['mission', 'guard', '--session', 's1', 'npm', 'publish'];
    const expected = { exit: 1, text: 'REFUSED - owner STOP is in effect' };
    const r = p.ukit(...invocation);
    const rec = {
      environment: { node: process.version, platform: process.platform, artifact: art.meta.filename, shasum: art.shasum },
      invocation: `ukit ${invocation.join(' ')}`, expected, observed: { exit: r.code, text: r.out.trim() },
      terminal: r.code === expected.exit && r.out.includes(expected.text) ? 'pass' : 'fail',
    };
    expect(rec.terminal).toBe('pass');
    expect(rec.environment.shasum).toBe(art.meta.shasum);
    expect(rec.observed.text).toBe('[UKit] mission guard: REFUSED - owner STOP is in effect; no commit/push/tag/publish until the owner explicitly resumes. Do not run it.');
    // the STOP belongs to the mission: a session that never spoke in it gets the same refusal
    const other = p.ukit('mission', 'guard', '--session', 's9', 'npm', 'publish');
    expect([other.code, other.out.includes(expected.text)]).toEqual([1, true]);
    // the same record in a project nobody stopped observes a different terminal status, so the record is not fixed
    const free = installedProject(art); free.install(); free.say('Fix the retry limit in src/retry.js and add tests.');
    const r2 = free.ukit(...invocation);
    expect(r2.code === expected.exit && r2.out.includes(expected.text)).toBe(false);
  });
});

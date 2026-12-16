// @test-size medium
// b27 lane E: drives the real `ukit mission worktree claim|status|cleanup` and `verify --worktree` CLI plus the real capture hook
// on a real git repo with real linked worktrees. Proves the checkout is authorized only by a session claim, descends from the base
// recorded at the session's first prompt, belongs to one session, and is never removed by cleanup (V5-15:248/249). 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { makeGitRepo } from '../../fixtures/gitRepo.js';

let repo; let root; const extra = [];
const prompt = (sid) => runHook({ projectRoot: root, payload: { hook_event_name: 'UserPromptSubmit', prompt: 'please implement the feature in app.js', session_id: sid, cwd: root } });
const addWt = (name) => { const d = `${root}-${name}`; repo.git(['worktree', 'add', '-q', '-b', name, d]); extra.push(d); return fs.realpathSync(d); };
const cli = async (sid, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: root, argv: ['--session', sid, ...args], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };
beforeEach(() => { repo = makeGitRepo('ukit-b27e-'); root = repo.root; repo.commitFile('app.js', 'export const a = 1;\n', 'init'); });
afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); process.exitCode = 0; });

describe('b27 E: authorized checkout and ownership of a linked worktree', () => {
  it('[e-15-248] a worktree is bound only after the session claims it, reports the recorded base it descends from, and `verify --worktree` journals that checkout as the evidence origin; cleanup removes nothing', async () => {
    await prompt('s1');
    const base = repo.git(['rev-parse', 'HEAD']);
    const A = addWt('a');
    expect((await cli('s1', 'worktree', 'status')).out).not.toContain('bound (claimed');
    const claim = await cli('s1', 'worktree', 'claim', A);
    expect([claim.code, claim.out]).toEqual([0, `[UKit] mission: worktree claimed (${path.basename(A)}).`]);
    expect((await cli('s1', 'worktree', 'status')).out).toContain(`worktree ${path.basename(A)}: bound (claimed-by-session)`);
    // work done inside the worktree still descends from the base recorded at the first prompt
    fs.writeFileSync(path.join(A, 'b.js'), 'export const b = 2;\n');
    repo.git(['-C', A, 'add', 'b.js']);
    execGit(A, ['commit', '-q', '-m', 'work']);
    const snap = JSON.parse((await cli('s1', 'worktree', 'status', '--json')).out);
    const row = (Array.isArray(snap) ? snap : snap.worktrees || []).find((r) => r.path === A);
    expect(row).toMatchObject({ bound: true, reason: 'claimed-by-session', base });
    expect(row.head).not.toBe(base);
    // evidence recorded from that checkout carries it as origin
    const v = await cli('s1', 'verify', 'all', 'receipt', 'checked in the claimed worktree', '--worktree', A);
    expect(v.code).toBe(0);
    const mid = readActive(root).activeMissionId;
    const { state } = await loadGraph({ projectRoot: root, missionId: mid });
    const recorded = Object.values(state.acs).flatMap((a) => a.evidence || []);
    expect(recorded.length).toBeGreaterThan(0);
    expect(recorded.every((e) => e.kind === 'receipt' && e.worktree === A)).toBe(true);
    // claiming never authorizes removal: cleanup keeps the worktree on disk with its reason
    const clean = await cli('s1', 'worktree', 'cleanup');
    expect(clean.out).toContain(`worktree ${path.basename(A)} kept (ownership-unproven`);
    expect(fs.existsSync(A)).toBe(true);
  });

  it('[e-15-249] failure injection: a path git does not list, a worktree claimed by another session and a session without a base are refused with their reasons and stay unbound; the owner session is unaffected', async () => {
    await prompt('s1'); await prompt('s2');
    const A = addWt('a');
    expect((await cli('s1', 'worktree', 'claim', A)).code).toBe(0);
    // another session cannot take over a claimed checkout
    const steal = await cli('s2', 'worktree', 'claim', A);
    expect(steal.code).toBe(1);
    expect(steal.out).toContain('foreign-session: s1');
    expect((await cli('s2', 'worktree', 'status')).out).not.toContain('bound (claimed-by-session)');
    // a directory git never created as a worktree is never claimable
    const fake = `${root}-fake`; fs.mkdirSync(fake); extra.push(fake);
    const nf = await cli('s1', 'worktree', 'claim', fake);
    expect(nf.code).toBe(1);
    expect(nf.out).toContain('not-listed-by-git');
    // a session that never recorded a base (no prompt) cannot claim a real worktree either
    const B = addWt('b');
    const nb = await cli('s9', 'worktree', 'claim', B);
    expect(nb.code).toBe(1);
    expect(nb.out).toContain('no-session-base');
    // the failed attempts left the legitimate claim intact
    expect((await cli('s1', 'worktree', 'status')).out).toContain(`worktree ${path.basename(A)}: bound (claimed-by-session)`);
    // the claim is recovered after the checkout disappears: git no longer lists it, so it is not bound
    repo.git(['worktree', 'remove', '--force', A]);
    expect((await cli('s1', 'worktree', 'status')).out).not.toContain('bound (claimed-by-session)');
  });
});

function execGit(cwd, args) {
  return repo.git(['-C', cwd, '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args]);
}

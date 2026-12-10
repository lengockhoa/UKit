// @test-size medium
// Wave 9 (N=7) V5-06: failure semantics of playbook guidance through the installed callers, and the hookless reply check that
// verifies a reply against the same rule. Product fix: `ukit playbook show` names the file routing uses and any file it skips.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUG, body, pb, useInstalledProject, write } from './w97PlaybookCallersHarness.js';

const p = useInstalledProject();

describe('failure semantics and exact fallback (product fix: playbook show names the routing file)', () => {
  // V5-06 #209
  // V5-06 #210
  it('a project file without lanes is skipped by routing; playbook show names the skipped file, its reason and the rule routing uses', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    write(p.root, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. NO-LANES-STEP', ''));
    expect(body((await p.hook()).stdout)).toBe('1. USER-STEP');
    const s = await p.show('bug-fix');
    expect(s).toContain('source: project');
    expect(s).toContain(`routing: user (${p.userFile()})`);
    expect(s).toContain(`skipped by routing: ${p.projectFile()} (malformed-frontmatter: id and lanes are required)`);
  });

  // V5-06 #156
  it('a playbook only playbook show can see is reported as not routed instead of looking active', async () => {
    write(p.root, '.ukit/playbooks/notes.md', '1. FREEFORM-NOTES without frontmatter\n');
    const s = await p.show('notes');
    expect(s).toContain('source: project');
    expect(s).toContain('routing: none (no notes.md with id and lanes frontmatter; prompts are not routed to it)');
  });

  // V5-06 #209
  it('a project install without the registry module still routes, with no playbook and no injected body', async () => {
    fs.rmSync(path.join(p.root, '.claude/ukit/index/playbook-registry.mjs'));
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    const h = await p.hook();
    expect(h.exitCode).toBe(0);
    expect(h.stdout).not.toContain('<ukit-playbook');
    const rs = p.routeState(h.sid);
    expect([rs.playbookId, rs.playbookFile ?? null]).toEqual([null, null]);
  });
});

describe('installed consumer verification follows the rule to the reply check', () => {
  // V5-06 #231
  // V5-06 #230
  it('mission reply-check on the Codex path checks the reply against the project rule and names the exact missing section', async () => {
    write(p.root, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. PROJECT-STEP\nReply: p.root cause, how verified.'));
    await p.mission('cx', 'capture', BUG);
    const bad = await p.mission('cx', 'reply-check', '--playbook', 'bug-fix', 'Fixed it.');
    expect(bad.exit).toBe(1);
    expect(bad.out).toMatch(/bug-fix reply lacks .*p.root cause/);
    const ok = await p.mission('cx', 'reply-check', '--playbook', 'bug-fix', 'Root cause: null avatar. Verified: repro passes.');
    expect(ok).toEqual({ out: '[UKit] mission reply-check: bug-fix Reply contract covered.', exit: 0 });
  });

  // V5-06 #233
  it('a rule edited between routing and the reply check is checked in its current form, not the routed one', async () => {
    write(p.root, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. PROJECT-STEP\nReply: p.root cause.'));
    const h = await p.hook();
    write(p.root, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. PROJECT-STEP\nReply: p.root cause, rollback plan.'));
    const r = await p.mission(h.sid, 'reply-check', 'Root cause: null avatar.');
    expect(r.exit).toBe(1);
    expect(r.out).toMatch(/reply lacks .*rollback plan/);
  });
});

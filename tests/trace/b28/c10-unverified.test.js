// @test-size medium
// b28 lane C: explicit status for what an installed adapter CAN and CANNOT observe. Managed Skills and
// Playbooks: registry statuses are explicit (malformed frontmatter is reported, never silently adopted) and
// the manifest↔disk inventory is observable — host-level skill invocation is NOT observable here and stays
// unverified (map keep-partial). Canonical transition and cleanup: claims, verdicts and cleanup statuses are
// explicit; cleanup removes nothing and says why. Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanTmp, mkTmp, REPO } from './_c-helpers.js';

let registry; let wb;
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=b28@test', '-c', 'user.name=b28', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

beforeAll(async () => {
  registry = await import(pathToFileURL(path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'playbook-registry.mjs')).href);
  wb = await import(pathToFileURL(path.join(REPO, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'worktree-binding.mjs')).href);
});
afterAll(() => { cleanTmp(); });

describe('b28 lane C: explicit observable status for managed Skills/Playbooks and canonical transition/cleanup', () => {
  it('[V5-16:095] managed Skills and Playbooks keep explicit status: malformed playbooks are reported, never adopted; the skill inventory matches the manifest', async () => {
    const root = mkTmp('ukit-b28-c10-pb-');
    const pbDir = path.join(root, '.ukit', 'playbooks');
    fs.mkdirSync(pbDir, { recursive: true });
    fs.writeFileSync(path.join(pbDir, 'valid-custom.md'), '---\nid: c10-valid\nlanes: [local-fix]\n---\n1. C10-VALID-STEP owner step\n');
    fs.writeFileSync(path.join(pbDir, 'broken-custom.md'), '# just markdown, no frontmatter\n\nno id, no lanes\n');
    const records = await registry.loadRegistry({ projectRoot: root, homeDir: null, builtinDir: path.join(REPO, 'template_user', 'playbooks') });
    const broken = records.find((r) => r.file.endsWith('broken-custom.md'));
    expect(broken).toMatchObject({ playbookId: null, frontmatterValid: false, reason: 'malformed-frontmatter', source: 'project' }); // explicit status, not silence
    const valid = records.find((r) => r.file.endsWith('valid-custom.md'));
    expect(valid).toMatchObject({ playbookId: 'c10-valid', frontmatterValid: true, source: 'project' });
    expect(valid.lanes).toContain('local-fix');
    const builtin = records.find((r) => r.playbookId === 'small-feature');
    expect(builtin).toMatchObject({ frontmatterValid: true, source: 'builtin' });
    // the malformed record carries no usable id: it can never be routed, only reported
    expect(records.filter((r) => r.playbookId === null).every((r) => r.frontmatterValid === false && r.reason)).toBe(true);
    // managed Skills: every skill the manifest declares exists as delivered template bytes (the observable inventory)
    const manifest = fs.readFileSync(path.join(REPO, 'manifests', 'platform.full.yaml'), 'utf8');
    const skillTemplates = [...manifest.matchAll(/sourceTemplate: (\S*skills\/\S+)/g)].map((m) => m[1]);
    expect(skillTemplates.length).toBeGreaterThan(5);
    const missing = skillTemplates.filter((rel) => !fs.existsSync(path.join(REPO, 'template_project', rel)));
    expect(missing).toEqual([]);
    // NOT observable by an installed-adapter test: a host actually loading a skill/playbook into an agent
    // session. That part keeps explicit unverified status in the trace map (keep-partial), never a claim.
  }, 60000);

  it('[V5-16:156] canonical transition and cleanup keep explicit status: claims refuse with reasons and cleanup removes nothing unproven', () => {
    const root = mkTmp('ukit-b28-c10-wt-');
    fs.writeFileSync(path.join(root, 'f.txt'), 'one\n');
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'base');
    const wtA = path.join(root, '..', 'c10-wt-a');
    const wtB = path.join(root, '..', 'c10-wt-b');
    git(root, 'worktree', 'add', '-q', wtA, '-b', 'c10-a');
    git(root, 'worktree', 'add', '-q', wtB, '-b', 'c10-b');
    const session = 's-c10';
    expect(wb.recordSessionBase(root, session)).toBeTruthy();
    // a path git does not list: refused with the explicit reason
    fs.mkdirSync(path.join(root, 'plain-dir'), { recursive: true });
    expect(wb.claimWorktree({ projectRoot: root, sessionKey: session, worktree: path.join(root, 'plain-dir') })).toMatchObject({ claimed: false, reason: 'not-listed-by-git' });
    // a path that does not exist at all: worktree-missing
    expect(wb.claimWorktree({ projectRoot: root, sessionKey: session, worktree: path.join(root, 'not-a-worktree') })).toMatchObject({ claimed: false, reason: 'worktree-missing' });
    // the real transition: claim is written with the session base
    const claim = wb.claimWorktree({ projectRoot: root, sessionKey: session, worktree: wtA });
    expect(claim).toMatchObject({ claimed: true, worktree: fs.realpathSync(wtA) });
    // another session cannot adopt the claimed worktree: refused with the owner named
    expect(wb.claimWorktree({ projectRoot: root, sessionKey: 'someone-else', worktree: wtA })).toMatchObject({ claimed: false, reason: 'foreign-session', owner: session });
    // the binding verdict for the owning session is provable
    expect(wb.verifyWorktreeBinding({ projectRoot: root, sessionKey: session, worktree: wtA })).toMatchObject({ worktree: fs.realpathSync(wtA), reason: 'claimed-by-session' });
    // canonical cleanup: removes nothing, every claimed worktree is kept with the explicit ownership reason
    for (const dryRun of [false, true]) {
      const r = wb.cleanupWorktrees({ projectRoot: root, sessionKey: session, dryRun });
      expect(r.removed).toEqual([]);
      expect(r.kept).toEqual([{ path: fs.realpathSync(wtA), reason: 'ownership-unproven' }]);
      expect(fs.existsSync(wtA)).toBe(true); // the directory really survives cleanup
    }
    // transition after removal: a stale claim is reported as worktree-removed, never adopted
    git(root, 'worktree', 'remove', '--force', wtA);
    expect(wb.verifyWorktreeBinding({ projectRoot: root, sessionKey: session, worktree: wtA })).toMatchObject({ worktree: null, reason: 'worktree-removed' });
    const keptB = wb.cleanupWorktrees({ projectRoot: root, sessionKey: session });
    expect(keptB.removed).toEqual([]); // and the unclaimed wtB was never this session's to touch
    expect(fs.existsSync(wtB)).toBe(true);
    void wtB;
    spawnSync('git', ['worktree', 'remove', '--force', wtB], { cwd: root });
  }, 60000);
});

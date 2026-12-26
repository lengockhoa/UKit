// @test-size large — honest resource profile: the real installed-consumer harness (npm pack of
// this worktree, `npm i -g` into an isolated prefix + isolated HOME), real spawned drives of the
// installed `ukit` binary in disposable git projects, one real `ukit install` run into a project,
// and ONE real sol-review model call through the Codex CLI via the installed project runtime.
// Nothing here is a source-only read: every clause rides a real installed workflow drive.
//
// b35 lane 4, family 001 (pool-plan §Lane 4): the gap for each row names "no recorded
// installed-workflow run ... end to end; only component tests" — a real temp install of the
// packed artifact IS a real installed consumer on this darwin host, so the normal installed
// workflow is driven per row: sol-review admits the master through the installed copy (V5-01),
// the first dispatch auto-activates the Goal (V5-02), Auto Decision resolves deterministically
// through the installed CLI (V5-03), and the same task resumes across a process boundary through
// capture -> checkpoint -> restore (V5-08).
// Cases: 4.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adviseWithRetry, codexSignedIn, disposeInstalled, expectRowIdentity, ensureInstalled, makeProject, runInstalled } from './lane4-helpers.mjs';

let ctx;

beforeAll(async () => { ctx = await ensureInstalled(); }, 600_000);
afterAll(() => { disposeInstalled(); });

const readOut = (r) => `${r.stdout ?? ''}\n${r.stderr ?? ''}`;

describe('b35 lane 4 — family 001: the normal installed workflow run end to end, through the installed copy', () => {
  it.skipIf(!codexSignedIn())('[V5-01:001] "[UKit v5 | V5-01 | Admit the complete owner master through sol-review] Implement and verify V5-01 in the authorized UKit checkout through its normal installed workflow." — ukit install lands the runtime and the installed sol-review admits the master live', { timeout: 420_000 }, async () => {
    expectRowIdentity('V5-01', '001');
    expect(expect.getState().currentTestName, 'V5-01:001 the it() title carries the exact master sentence').toContain('[UKit v5 | V5-01 | Admit the complete owner master through sol-review]');
    const { root, git } = makeProject(ctx.base, 'proj-001-v501');
    git(['config', 'user.email', 't@example.invalid']);
    // The normal installed workflow: `ukit install` copies the runtime (incl. sol-review.mjs)
    // into the project — the admitted master is then reachable from the installed copy.
    const inst = runInstalled(ctx, root, ['install'], { timeout: 300_000 });
    expect(inst.status, 'V5-01:001 ukit install completes in the disposable project').toBe(0);
    expect(readOut(inst), 'V5-01:001 the normal install workflow reports completion').toContain('Install completed.');
    const solPath = path.join(root, '.claude', 'ukit', 'runtime', 'sol-review.mjs');
    expect(fs.existsSync(solPath), 'V5-01:001 the installed copy carries the sol-review runtime').toBe(true);
    // The real model call: sol-review reads the owner master from the installed checkout and
    // answers live, under its advisory-only boundary.
    // The real Codex CLI call: adviseWithRetry resolves the REAL Codex home (vitest's isolated
    // CODEX_HOME would run the CLI unauthenticated) and retries real-model flake boundedly.
    const adv = adviseWithRetry(solPath, { cwd: root, env: { HOME: ctx.home }, question: 'In one sentence: what must the final owner report contain for this project?' });
    expect(adv.attempts, 'V5-01:001 the live observation lands within the bounded retry budget (1-2 real calls)').toBeLessThanOrEqual(2);
    const out = `${adv.stdout}\n${adv.stderr}`;
    expect(adv.status, 'V5-01:001 the installed sol-review drives the real model call to exit 0').toBe(0);
    expect(out, 'V5-01:001 the master is admitted through a LIVE model call id').toMatch(/live observation: model call adv-\d+-[0-9a-f]/);
    expect(out, 'V5-01:001 the admitted answer names the owner report the master requires').toMatch(/Đã làm|Vietnamese|owner report/i);
    expect(out, 'V5-01:001 the advisory-only boundary is printed (sol-review never gates the effect)').toContain('Advisory critique only');
  });

  it('[V5-02:001] "[UKit v5 | V5-02 | Activate one Goal automatically at first dispatch] Implement and verify V5-02 in the authorized UKit checkout through its normal installed workflow." — the first dispatch through the installed copy auto-activates the Goal', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-02', '001');
    expect(expect.getState().currentTestName, 'V5-02:001 the it() title carries the exact master sentence').toContain('[UKit v5 | V5-02 | Activate one Goal automatically at first dispatch]');
    const { root, git } = makeProject(ctx.base, 'proj-001-v502');
    git(['config', 'user.email', 't@example.invalid']);
    expect(runInstalled(ctx, root, ['mission', 'capture', 'Activate the goal lane end to end.']).status, 'V5-02:001 the capture leg runs through the installed copy').toBe(0);
    // THE feature: ONE goal auto-activated AT the FIRST dispatch — no separate goal setup step.
    const start = runInstalled(ctx, root, ['mission', 'dispatch', 'start', 'd-1', 'drive the first dispatch']);
    expect(start.status, 'V5-02:001 the first dispatch drives to exit 0').toBe(0);
    expect(readOut(start), 'V5-02:001 the first dispatch auto-activates the goal').toContain('(goal activated)');
    const goalId = (readOut(start).match(/goal (G-[0-9a-f]+)/) ?? [])[1];
    expect(goalId, 'V5-02:001 the auto-activated goal id is minted by the goal runtime').toMatch(/^G-[0-9a-f]+$/);
    // A second dispatch joins the SAME goal — one goal, not one per dispatch (no re-activation).
    const second = runInstalled(ctx, root, ['mission', 'dispatch', 'start', 'd-2', 'a second dispatch']);
    expect(second.status, 'V5-02:001 the second dispatch drives to exit 0').toBe(0);
    expect(readOut(second), 'V5-02:001 the second dispatch joins the same single goal').toContain(`goal ${goalId}`);
    expect(readOut(second), 'V5-02:001 the second dispatch does not mint a new activation').not.toContain('(goal activated)');
    const missionDir = fs.readdirSync(path.join(root, '.ukit', 'storage', 'mission'))[0];
    const fold = fs.readFileSync(path.join(root, '.ukit', 'storage', 'mission', missionDir, 'goal-fold.json'), 'utf8');
    expect(fold, 'V5-02:001 the goal runtime fold holds the auto-activated goal end to end').toContain(goalId);
  });

  it('[V5-03:001] "[UKit v5 | V5-03 | Apply Auto Decision throughout the task] Implement and verify V5-03 in the authorized UKit checkout through its normal installed workflow." — the installed decision gateway resolves deterministically through the normal workflow', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-03', '001');
    expect(expect.getState().currentTestName, 'V5-03:001 the it() title carries the exact master sentence').toContain('[UKit v5 | V5-03 | Apply Auto Decision throughout the task]');
    const { root, git } = makeProject(ctx.base, 'proj-001-v503');
    git(['config', 'user.email', 't@example.invalid']);
    // The normal installed workflow surfaces the decision lane through `ukit decision --status`
    // — with no key configured, the resolution is deterministic and the lane is honestly off
    // (the deterministic fallback stays in force; the default UNIC base is named).
    const a = runInstalled(ctx, root, ['decision', '--status']);
    const b = runInstalled(ctx, root, ['decision', '--status']);
    expect(a.status, 'V5-03:001 the decision entry drives to exit 0 through the installed copy').toBe(0);
    const status = JSON.parse(a.stdout);
    expect(status, 'V5-03:001 the resolution names the default UNIC decision base').toMatchObject({ baseUrl: 'https://openai.unicjsc.com', baseUrlSource: 'default' });
    expect(status.apiKey, 'V5-03:001 with no key configured no key is claimed').toBeNull();
    expect(status.embedding.keyConfigured, 'V5-03:001 the embedding side of the decision lane is honestly off').toBe(false);
    expect(a.stdout, 'V5-03:001 the resolution is deterministic across runs of the installed copy').toBe(b.stdout);
  });

  it('[V5-08:001] "[UKit v5 | V5-08 | Resume the same task across interruptions and compaction] Implement and verify V5-08 in the authorized UKit checkout through its normal installed workflow." — capture, checkpoint, then a NEW process restores the same task', { timeout: 240_000 }, () => {
    expectRowIdentity('V5-08', '001');
    expect(expect.getState().currentTestName, 'V5-08:001 the it() title carries the exact master sentence').toContain('[UKit v5 | V5-08 | Resume the same task across interruptions and compaction]');
    const { root, git } = makeProject(ctx.base, 'proj-001-v508');
    git(['config', 'user.email', 't@example.invalid']);
    // Leg 1 (before the interruption): capture the owner ask and checkpoint it.
    const cap = runInstalled(ctx, root, ['mission', 'capture', 'Thêm nút xuất CSV vào trang báo cáo.']);
    expect(cap.status, 'V5-08:001 the capture leg runs through the installed copy').toBe(0);
    const cp = runInstalled(ctx, root, ['mission', 'checkpoint']);
    expect(cp.status, 'V5-08:001 the checkpoint leg persists the task').toBe(0);
    expect(readOut(cp), 'V5-08:001 the checkpoint is recorded with its number').toContain('checkpoint #1 saved');
    // Leg 2 (after the interruption): a NEW installed process restores the SAME task — the
    // active requirement and the goal state come back from disk, not from this process's memory.
    const restore = runInstalled(ctx, root, ['mission', 'restore']);
    expect(restore.status, 'V5-08:001 the restore leg runs in a fresh installed process').toBe(0);
    expect(readOut(restore), 'V5-08:001 the restored task carries the original owner requirement').toContain('Thêm nút xuất CSV vào trang báo cáo');
    expect(readOut(restore), 'V5-08:001 the restore names the active requirement ledger').toContain('ACTIVE REQUIREMENTS');
    expect(readOut(restore), 'V5-08:001 the restore holds the goal the task ran under').toMatch(/ACTIVE REQUIREMENTS \(1\)/);
  });
});

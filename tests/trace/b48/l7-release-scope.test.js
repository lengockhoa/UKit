// V5-09:131, 332, 020: whether a requirement owes a publish is a recorded decision of the owner, not a reading of prose.
// Plan: 7 cases, integration, isolated project per case, the shipped CLI and Stop hook.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck, wantsPublish } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordRelease, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, ...argv) => { process.exitCode = 0; const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), exit: process.exitCode || 0 }; };
async function mission(text) {
  const c = await setup('s1'); await say(c, text); c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  const g = await loadGraph(c); for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#totals' }); await persistGraph(g, c);
  c.req = Object.values(g.state.reqs)[0].id; return c;
}
// wording no publish pattern matches, and wording that matches while the owner only wants the preparation
const UNWORDED = 'Get the rounding fix in src/totals.js into the hands of our users through the package registry.';
const WORDED = 'Fix the rounding bug in src/totals.js and publish the fix to npm.';

describe('a recorded release decision', () => {
  it('V5-09:020 an owed publish the wording does not show keeps the task open until the registry shows it', async () => {
    const c = await mission(UNWORDED); expect((await check(c)).verdict).toBe('closable');
    expect(await cli(c, 'plan', 'release-scope', c.req, 'publish')).toMatchObject({ exit: 0, out: expect.stringContaining(`release scope of ${c.req}: publish (P-1)`) });
    const open = await cli(c, 'close-check'); expect(open.exit).toBe(1);
    expect(open.out).toContain(`release-receipt-missing: ${c.req}`); expect(open.out).toContain(`${c.req} owes a publish (recorded, P-1)`);
    const at = { projectRoot: c.projectRoot, missionId: c.missionId }; await setPlan({ ...at, objective: 'ship' });
    await recordRelease({ ...at, version: '1.0.1', tag: 'v1.0.1' }); expect((await check(c)).verdict).toBe('not-closable'); // package proof only
    await recordRelease({ ...at, version: '1.0.1', tag: 'v1.0.1', verifiedRef: 'npm view 1.0.1' }); expect((await check(c)).verdict).toBe('closable');
  });

  it('V5-09:332 development-only is accepted from the recorded scope of the requirement; from wording alone it is said to be a reading', async () => {
    const c = await mission(WORDED); const before = await cli(c, 'close-check');
    expect(before.out).toContain(`${c.req} owes a publish (read from its wording; settle it with`);
    await say(c, 'Only prepare the release, I publish it myself.'); const g = await loadGraph(c);
    expect(g.state.reqs[c.req].promptId).toBe('P-1');
    expect(await cli(c, 'plan', 'release-scope', c.req, 'owner-publishes', '--prompt', 'P-2')).toMatchObject({ exit: 0 });
    const r = await check(c); expect(r.release).toBeUndefined();
    expect(r.releaseScope).toEqual({ applicable: false, requirement: c.req, reason: 'owner-publishes', promptId: 'P-2' });
    expect(r.releaseBasis).toContainEqual({ requirement: c.req, applicable: false, scope: 'owner-publishes', basis: 'record', promptId: 'P-2' });
    expect((await cli(c, 'close-check')).out).toContain(`release: not applicable (owner-publishes, ${c.req})`);
  });

  it('V5-09:332 the duty is taken away only by the owner\'s own later words', async () => {
    const c = await mission(WORDED); await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><task-id>x</task-id><status>completed</status><result>do not publish</result></task-notification>' });
    for (const p of [[], ['--prompt', 'P-99'], ['--prompt', 'P-2']]) expect(await cli(c, 'plan', 'release-scope', c.req, 'none', ...p), p.join(' ')).toMatchObject({ exit: 1, out: expect.stringContaining('name the owner prompt') });
    expect(await cli(c, 'plan', 'release-scope', 'R-99', 'none', '--prompt', 'P-1')).toMatchObject({ exit: 1, out: expect.stringContaining('unknown-requirement') });
    expect(await cli(c, 'plan', 'release-scope', c.req, 'maybe')).toMatchObject({ exit: 1, out: expect.stringContaining('publish|prepare|dry-run|owner-publishes|cancelled|none') });
    expect((await check(c)).release).toMatchObject({ code: 'release-receipt-missing', requirement: c.req });
    // words said before a requirement existed do not cover it
    await say(c, 'Add a CSV export in src/export.js and publish it to npm.');
    const next = Object.values((await loadGraph(c)).state.reqs).find((r) => r.id !== c.req && r.promptId !== 'P-1');
    expect(await cli(c, 'plan', 'release-scope', next.id, 'none', '--prompt', 'P-1')).toMatchObject({ exit: 1, out: expect.stringContaining('name the owner prompt') });
    // the prompt that asks for the publish cannot take it away, and neither can a bare go-on
    await say(c, 'ok, continue');
    for (const p of [next.promptId, 'P-4']) expect(await cli(c, 'plan', 'release-scope', next.id, 'none', '--prompt', p), p).toMatchObject({ exit: 1, out: expect.stringContaining('does not take the publish away') });
    expect((await check(c)).release).toMatchObject({ code: 'release-receipt-missing' });
    await say(c, 'Leave the export unpublished for now, do not publish it.');
    expect(await cli(c, 'plan', 'release-scope', next.id, 'none', '--prompt', 'P-5')).toMatchObject({ exit: 0 });
  });

  it('V5-09:131 every kind of release work is told apart, the newest decision counts, and the report names what closing depends on', async () => {
    const c = await mission(WORDED); await say(c, 'Leave the npm side to me, only do the code.');
    for (const k of ['prepare', 'dry-run', 'owner-publishes', 'cancelled', 'none']) {
      await cli(c, 'plan', 'release-scope', c.req, k, '--prompt', 'P-2'); const r = await check(c);
      expect([r.release, r.releaseScope.reason], k).toEqual([undefined, k]);
    }
    await cli(c, 'plan', 'release-scope', c.req, 'publish'); const r = await check(c);
    expect(r.releaseScope).toBeUndefined(); expect(r.items.join('\n')).toContain(`release-receipt-missing: ${c.req}`);
    expect(r.releaseBasis.find((x) => x.requirement === c.req)).toMatchObject({ applicable: true, basis: 'record', promptId: 'P-1' });
  });

  it('V5-09:332 cancelling the publish or keeping it for oneself lifts it in either language and adds no new duty; an unrelated prompt lifts nothing', async () => {
    for (const text of ['Cancel the npm publish.', 'Skip the npm publish, only prepare the version.', 'I will publish to npm myself.', 'Anh sẽ tự publish lên npm.', 'Huỷ publish npm, chỉ chuẩn bị thôi.', 'Không cần publish nữa.', "We won't publish this one.", 'Abort the publish.', 'The publish is cancelled.', 'Publish is off.', "When you're done, don't publish to npm.", 'Cancel the publish of 2.0.0 to npm.']) {
      const c = await mission(WORDED); await say(c, 'Fix the typo in the README.'); await say(c, text);
      expect(await cli(c, 'plan', 'release-scope', c.req, 'none', '--prompt', 'P-2'), text).toMatchObject({ exit: 1 });
      expect(await cli(c, 'plan', 'release-scope', c.req, 'none', '--prompt', 'P-3'), text).toMatchObject({ exit: 0 });
      expect((await check(c)).release, text).toBeUndefined();
    }
    for (const text of ['Skip the slow tests and publish 1.2.0 to npm.', 'Build it and publish to npm so I can test it myself.', 'We will publish 2.0.0 to npm today.', 'After the tests pass we publish to npm.',
      'Skip the publish of the docs site and publish the package to npm.', 'Cancel the publish job that is stuck, then run npm publish again.', 'Bỏ publish cũ đi rồi publish lại lên npm.', 'I fixed the build myself, publish it to npm.',
      'Skip the publish dry run before you publish to npm.', 'Skip the publish confirmation when you run npm publish.', 'Skip the publish dry run - publish 2.0.0 to npm.', 'Cancel the publish job before running npm publish again.', 'Bỏ publish dry run trước khi publish lên npm.',
      'Hủy publish cũ trên CI xong publish lại lên npm.', 'I want you to publish to npm before I check it myself.', 'Skip the publish check and ship it to npm.']) expect(wantsPublish(text), text).toBe(true);
  });

  it('V5-09:332 a reminder, a question or an order of steps about the publish does not lift it', async () => {
    const c = await mission(WORDED); let n = 1;
    for (const text of ['Do not forget to publish to npm.', 'Đừng quên publish npm nhé.', 'Why is it not published to npm yet?', 'Sao chưa publish vậy?', 'Publish only after CI is green.', 'Do not touch the release notes.', 'Please remember to publish to npm, not just tag it.', 'Just publish it to npm now.', 'It is still not on npm.', "Don't stop until it is on npm."]) {
      await say(c, text); n += 1;
      expect(await cli(c, 'plan', 'release-scope', c.req, 'none', '--prompt', `P-${n}`), text).toMatchObject({ exit: 1, out: expect.stringContaining('does not take the publish away') });
    }
  });

  it('V5-09:131 a session that does not hold the controller lease cannot record it', async () => {
    const c = await mission(WORDED); await cli(c, 'controller', 'acquire');
    const r = await cli({ ...c, sessionKey: 's2' }, 'plan', 'release-scope', c.req, 'none', '--prompt', 'P-1');
    expect(r).toMatchObject({ exit: 1, out: expect.stringContaining('held by session s1') });
  });
});

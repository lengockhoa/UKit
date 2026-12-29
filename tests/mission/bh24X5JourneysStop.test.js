// bh24 x5: a STOP message as the user lives it: the restriction said with it survives, and the restore does not say "start".
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

afterEach(cleanRoots);
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
const restore = async (c) => (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey })).text;
const reqTexts = async (c) => Object.values((await loadGraph(c)).state.reqs).map((r) => r.text);
const work = '1. Add function mul(a,b) to src/a.js with a test.\n2. Write docs/usage.md describing it.';

describe('owner STOP message', () => {
  it('records the restriction said with the stop and restores it after the resume', async () => {
    const c = await setup();
    await say(c, work);
    await say(c, 'stop. do not do the docs/usage.md part');
    await say(c, 'continue');
    expect(await restore(c)).toContain('do not do the docs/usage.md part');
  });

  it.each(['stop', "stop. don't do anything else", "stop, don't continue", 'Stop, do nothing else', 'STOP. Do not edit anything until I say so.'])('records no requirement for a pure stop: %s', async (stop) => {
    const c = await setup();
    await say(c, work);
    const before = await reqTexts(c);
    await say(c, stop);
    expect(await reqTexts(c)).toEqual(before);
  });

  it.each(['dung lai ngay', 'Stop. Do not continue with this task.', 'Stop. Do not start anything new.', 'Stop. Do not resume before I say so',
    "Stop. Don't do anything without my OK", 'Dừng lại. Đừng sửa gì khi anh chưa bảo', 'stop\n> do not touch the docs',
    'stop.\n```\nnever push\n```'])('records nothing for the STOP\'s own words or pasted text: %j', async (stop) => {
    const c = await setup();
    await say(c, work);
    const before = await reqTexts(c);
    await say(c, stop);
    expect(await reqTexts(c)).toEqual(before);
  });

  it('saves a repeated restriction once, keeps a file named until.js, and drops the stop words before a colon', async () => {
    const c = await setup();
    await say(c, work);
    for (let i = 0; i < 3; i += 1) await say(c, 'stop: do not edit until.js');
    expect((await reqTexts(c)).filter((t) => t === 'do not edit until.js')).toHaveLength(1);
  });

  it('NEXT says to wait for the owner while the STOP stands', async () => {
    const c = await setup();
    await say(c, work);
    await say(c, 'stop');
    expect(await restore(c)).toMatch(/^NEXT: .*\(owner STOP in P-\d+; wait for the owner\)$/m);
  });
});

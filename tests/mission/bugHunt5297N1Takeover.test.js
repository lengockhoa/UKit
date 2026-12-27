// A new session gets the open work of an ended one when its owner says so, in whatever words; it never takes it by itself,
// because no host-independent proof exists that the other session is dead. An owner STOP in the other session stays.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, loadGraph, setup } from './_wp3-helpers.js';
import { continuesEarlierWork, otherSessionReqs, takesOverEarlierWork } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);

async function oldWorkIsForeign(text, { stopped = false } = {}) {
  const old = await setup('old'); const { prompt } = await feed(old, 'Fix add() in src/a.js so it returns the sum.');
  if (stopped) await feed(old, 'dừng lại', { ownerStop: true });
  await feed({ ...old, sessionKey: 'new' }, text);
  const { reqs } = (await loadGraph(old)).state;
  const { foreign } = otherSessionReqs({ prompts: listPrompts(old.projectRoot, old.missionId, { origin: 'user' }), reqs, sid: 'new' });
  return Object.values(reqs).filter((r) => r.promptId === prompt.promptId).some((r) => foreign.has(r.id));
}
const TAKES = ['continue', 'continue the previous session. CI is still running', 'tiếp tục phiên trước, server vẫn đang chạy', 'Continue parser work from the previous session.', 'Resume token migration from the previous session.', 'tiếp tục', "let's continue", 'em tiếp tục đi', 'finish the open tasks', 'hoàn thành nốt các việc còn dở',
  'phiên trước bị tắt rồi, làm tiếp đi', 'tiếp quản việc của phiên cũ', 'take over the work of the previous session', 'finish what the previous session started'];
const LEAVES = ['Add a CSV export to the reports page.', 'phiên cũ vẫn đang chạy, em làm tiếp file a.js', 'đừng làm tiếp việc của phiên cũ',
  'phiên trước vẫn đang làm. tiếp tục đi', 'the old session is still active, continue the open tasks', 'another agent owns the old session, continue',
  'đừng đụng việc phiên cũ, em làm tiếp đi', 'the old session is still running, do not touch its work', 'what did the previous session do?',
  'close the previous session on logout', 'Fix the total in src/tax.js, then keep going', 'continue button is broken, fix it', 'resume token is invalid, fix it'];

describe('open work of an earlier session', () => {
  it.each(TAKES)('goes to the session told %j', async (text) => { expect(await oldWorkIsForeign(text)).toBe(false); });
  it.each(LEAVES)('stays where it is after %j', async (text) => { expect(await oldWorkIsForeign(text)).toBe(true); });
  it('stays with a session the owner stopped', async () => {
    expect(await oldWorkIsForeign('take over the work of the previous session', { stopped: true })).toBe(true);
    expect(continuesEarlierWork('take over the work of the previous session')).toBe(false); // so it lifts no STOP either
  });
  it('is not pulled in by a bare "go on" in the middle of a session', () => {
    for (const text of ['em tiếp tục đi', "let's continue", 'finish the remaining tasks']) {
      expect(takesOverEarlierWork(text, { first: true })).toBe(true); expect(takesOverEarlierWork(text)).toBe(false);
    }
  });
});

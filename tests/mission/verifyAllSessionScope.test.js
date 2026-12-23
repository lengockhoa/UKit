// @test-size light
// `ukit mission verify all` credits the calling session's own requirements only (observed live: one session's
// `verify all` closed the other session's open work). Cases: 8
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, feed, loadGraph, setup } from './_wp3-helpers.js';
import { runMission } from '../../src/cli/commands/mission.js';

const A = 'Fix add() in src/a.js so it returns the sum.';
const B = 'Add a CSV export to the reports page.';
afterEach(() => { cleanRoots(); vi.unstubAllEnvs(); process.exitCode = 0; });
const verified = async (c) => {
  const { reqs, acs } = (await loadGraph(c)).state;
  const of = (promptId) => Object.values(acs).filter((a) => reqs[a.reqId].promptId === promptId).map((a) => a.status === 'verified');
  return of;
};
const two = async () => {
  const c = await setup('sess-a'); const a = await feed(c, A); const b = await feed({ ...c, sessionKey: 'sess-b' }, B);
  return { c, a: a.prompt.promptId, b: b.prompt.promptId };
};
const cli = async (c, argv, env = {}) => {
  vi.stubEnv('CLAUDE_CODE_SESSION_ID', env.claude ?? ''); const out = [];
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => out.push(l) }); return out.join('\n');
};
const ALL = ['verify', 'all', 'test', 'node -e 0', '--run'];
const allTrue = (l) => l.length > 0 && l.every(Boolean); const noneTrue = (l) => l.length > 0 && !l.some(Boolean);

describe('verify all stays inside the calling session', () => {
  it('the named session is credited, the other session\'s work stays open and is reported', async () => {
    const { c, a, b } = await two(); const out = await cli(c, ['--session', 'sess-a', ...ALL]); const v = await verified(c);
    expect(allTrue(v(a))).toBe(true); expect(noneTrue(v(b))).toBe(true); expect(out).toMatch(/belong to another session's request/);
  });
  it('without --session the host session id Claude Code exports identifies the caller', async () => {
    const { c, a, b } = await two(); await cli(c, ALL, { claude: 'sess-b' }); const v = await verified(c);
    expect(allTrue(v(b))).toBe(true); expect(noneTrue(v(a))).toBe(true);
  });
  it('the Codex default session is told apart from a Claude session too', async () => {
    const { c, a } = await two(); const x = await feed({ ...c, sessionKey: 'codex' }, 'Rename the config loader file.');
    await cli(c, ALL); const v = await verified(c);
    expect(allTrue(v(x.prompt.promptId))).toBe(true); expect(noneTrue(v(a))).toBe(true);
  });
  it('another session\'s criterion can still be verified by name', async () => {
    const { c, b } = await two(); const st = (await loadGraph(c)).state;
    const id = Object.values(st.acs).find((x) => st.reqs[x.reqId].promptId === b).id;
    await cli(c, ['--session', 'sess-a', 'verify', id, 'test', 'node -e 0', '--run']);
    expect((await loadGraph(c)).state.acs[id].status).toBe('verified');
  });
  it('a session told to continue the earlier work may verify all of it', async () => {
    const { c, a, b } = await two(); await feed({ ...c, sessionKey: 'sess-c' }, 'continue');
    await cli(c, ['--session', 'sess-c', ...ALL]); const v = await verified(c);
    expect(allTrue(v(a)) && allTrue(v(b))).toBe(true);
  });
  it('the same request asked again in this session is this session\'s work as well', async () => {
    const { c, a, b } = await two(); await feed({ ...c, sessionKey: 'sess-d' }, A);
    await cli(c, ['--session', 'sess-d', ...ALL]); const v = await verified(c);
    expect(allTrue(v(a))).toBe(true); expect(noneTrue(v(b))).toBe(true);
  });
  it('a caller with no prompt of its own keeps the previous behaviour', async () => {
    const { c, a, b } = await two(); await cli(c, ALL); const v = await verified(c);
    expect(allTrue(v(a)) && allTrue(v(b))).toBe(true);
  });
  it('a failing run credits nobody', async () => {
    const { c, a, b } = await two(); await cli(c, ['--session', 'sess-a', 'verify', 'all', 'test', 'node -e "process.exit(3)"', '--run']); const v = await verified(c);
    expect(noneTrue(v(a)) && noneTrue(v(b))).toBe(true);
  });
});

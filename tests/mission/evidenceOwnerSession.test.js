// @test-size light
// `ukit mission verify` typed inside a Claude Code session: the evidence owner is that session, not the CLI's default key. Cases: 2.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, graph, withEnv } from '../trace/b28/_p-helpers.js';
import { producerOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const digest = (sessionKey) => producerOf({ sessionKey }).session;
async function owners(env, ...args) {
  const root = mkRoot(); gitRepo(root);
  const cli = (...argv) => runMission({ projectRoot: root, argv, log: () => {} });
  await cli('--session', 'owner-1', 'capture', 'Fix the failing add test.');
  await withEnv(env, () => cli(...args, 'verify', 'AC-1', 'test', 'node -e 0', '--run'));
  return (await graph(root)).state.acs['AC-1'].evidence.map((e) => [e.producer.session, e.evidenceOwner]);
}

describe('evidence owner of a mission verify', () => {
  it('two Claude Code sessions own their own evidence', async () => {
    const [a] = await owners({ UKIT_HARNESS: 'claude-code', CLAUDE_CODE_SESSION_ID: 'host-1' }); const [b] = await owners({ UKIT_HARNESS: 'claude-code', CLAUDE_CODE_SESSION_ID: 'host-2' });
    expect(a).toEqual([digest('host-1'), digest('host-1')]); expect(b).toEqual([digest('host-2'), digest('host-2')]);
  });
  it('a named session wins, and Codex and omp keep the default key', async () => {
    const id = { CLAUDE_CODE_SESSION_ID: 'host-1' };
    expect((await owners({ UKIT_HARNESS: 'claude-code', ...id }, '--session', 'named'))[0][0]).toBe(digest('named'));
    for (const h of ['codex', 'omp']) expect((await owners({ UKIT_HARNESS: h, ...id }))[0][0]).toBe(digest('codex'));
  });
});

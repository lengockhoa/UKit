// Bug hunt 5.2.93, lane 4: `ukit mission` CLI, guard and plan gate.
import { afterEach, describe, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { runMission } from '../../src/cli/commands/mission.js';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { publishDecision, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { cleanRoots, mkRoot } from './_wp3-helpers.js';

afterEach(cleanRoots);

async function start(prompt = 'implement the feature') {
  const root = mkRoot();
  const { missionId } = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: prompt });
  const cli = async (...argv) => {
    const out = [];
    const before = process.exitCode;
    process.exitCode = 0;
    await runMission({ argv, projectRoot: root, sessionKey: 's1', log: (l) => out.push(String(l)) });
    const code = process.exitCode || 0;
    process.exitCode = before;
    return { out: out.join('\n'), code };
  };
  const setPlan = async (body) => {
    fs.writeFileSync(path.join(root, 'plan.json'), JSON.stringify(body));
    await cli('plan', 'set', 'plan.json');
  };
  return { root, missionId, cli, setPlan, read: () => readPlan(root, missionId) };
}

describe('mission CLI', () => {
  test('a boolean switch does not take the next argument as its value', async () => {
    const c = await start();
    await c.setPlan({ objective: 'ship', milestones: [{ id: 'M1', title: 'do it' }] });
    await c.cli('plan', 'candidate', 'c1', '1.0.1');
    await c.cli('plan', 'evidence', 'review', 'r1.md', '--fail', 'changes', 'requested');
    await c.cli('plan', 'decision', 'D1', '--rejected', 'use', 'sqlite');
    expect(c.read().evidence[0]).toMatchObject({ kind: 'review', ok: false, summary: 'changes requested' });
    expect(c.read().decisions[0]).toMatchObject({ decision: 'use sqlite', rejected: true });
  });

  test('a pass followed by a failure of the same command is not proof', async () => {
    const c = await start('fix the adder');
    const run = (ok) => recordExecutionReceipt({ projectRoot: c.root, harness: 'claude-code', payload: {
      hook_event_name: ok ? 'PostToolUse' : 'PostToolUseFailure', session_id: 's1', tool_name: 'Bash', tool_use_id: `t-${ok}`,
      tool_input: { command: 'node --test adder.test.js' },
      ...(ok ? { tool_response: { stdout: '# pass 3', stderr: '', interrupted: false } } : { error: 'Exit code 1\n# fail 1' }),
    } });
    await run(true);
    await new Promise((r) => setTimeout(r, 20));
    await run(false);
    const res = await c.cli('verify', 'all', 'test', 'node --test adder.test.js');
    expect(res.code).toBe(1);
    expect(res.out).toContain('refused');
  });

  test('verify --run refuses a command whose exit status is hidden', async () => {
    const c = await start('fix the adder');
    fs.writeFileSync(path.join(c.root, 't.js'), 'process.exit(1)\n');
    for (const command of ['node t.js | cat', 'node t.js || true', 'node t.js; echo done']) {
      const res = await c.cli('verify', 'all', 'test', command, '--run');
      expect(res.code).toBe(1);
      expect(res.out).toContain('can be hidden by');
    }
  });

  test('a later failed gate result withdraws the earlier pass until it passes again', async () => {
    const c = await start('publish 1.0.1');
    await c.setPlan({ objective: 'ship', releaseGates: ['test', 'review'], milestones: [{ id: 'M1' }] });
    await c.cli('plan', 'candidate', 'c1', '1.0.1');
    await c.cli('plan', 'evidence', 'test', 'run-1');
    await c.cli('plan', 'evidence', 'review', 'r1.md');
    await c.cli('plan', 'evidence', 'test', 'run-2', '--fail');
    expect(publishDecision(c.read(), { version: '1.0.1' })).toEqual({ decision: 'not-eligible', missing: ['test'] });
    await c.cli('plan', 'evidence', 'test', 'run-3');
    expect(publishDecision(c.read(), { version: '1.0.1' }).decision).toBe('eligible');
  });

  test('owner STOP refuses git effects behind quoted paths and option values', async () => {
    const c = await start('stop everything');
    await recordPrompt({ projectRoot: c.root, sessionKey: 's1', text: 'STOP', ownerStop: true });
    for (const command of ['git -C "/tmp/my repo" push origin main', 'git --git-dir /tmp/r/.git push', 'git -c user.name="A B" commit -m x', 'gh release create v1.0.0']) {
      const res = await c.cli('guard', command);
      expect(res.code).toBe(1);
      expect(res.out).toContain('REFUSED');
    }
  });

  test('unknown job and blocker ids are refused, and a dependency wait is named', async () => {
    const c = await start();
    await c.setPlan({ objective: 'ship', milestones: [{ id: 'M1', after: ['M2'] }, { id: 'M2', after: ['M1'] }] });
    expect((await c.cli('plan', 'show')).out).toContain('M1 waits on M2');
    await c.cli('plan', 'blocker', 'set', 'cred', 'no token', 'owner logs in', '--milestone', 'M1');
    await c.cli('plan', 'job', 'start', 'build-1', 'build');
    expect((await c.cli('plan', 'job', 'end', 'build1', 'success')).code).toBe(1);
    expect((await c.cli('plan', 'blocker', 'clear', 'creds')).code).toBe(1);
    expect(c.read().jobs[0].status).toBe('running');
    expect(c.read().blockers).toHaveLength(1);
  });

  test('plan reconcile rejects an option without its value', async () => {
    const c = await start();
    await c.setPlan({ objective: 'ship', milestones: [{ id: 'M1' }] });
    const res = await c.cli('plan', 'reconcile', '--candidate');
    expect(res.code).toBe(1);
    expect(res.out).toContain('--candidate needs a value');
  });
});

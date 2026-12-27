// Bug hunt 5.2.93, lane 4: follow-up to the first two rounds (false refusals, false redemptions, lost task keys).
import { afterEach, describe, expect, test } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runMission } from '../../src/cli/commands/mission.js';
import { maskedRunStage, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { loadGraph, mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { todoMirrorStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { candidateOf, envOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { appendEvent, ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { assessWorkers, reviewVerdictOf } from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';
import { cleanRoots, mkRoot } from './_wp3-helpers.js';

afterEach(cleanRoots);

describe('verify --run judges only a hidden exit status', () => {
  test('commands whose status is their own are accepted', () => {
    for (const command of ['test -f x', 'test ! -e x', '[ -f x ] && node t.js', '! grep -q zzz t.js', 'X=$(pwd) node t.js',
      'node .claude/ukit/index/route-task.mjs "fix it; then yarn test" | grep \'^skills:\'', 'cat a.json | jq -e .ok',
      'mkdir -p out; npm test', 'npm ci; npm test', 'for f in a b; do node $f || exit 1; done', 'if [ -f a ]; then npm test; fi']) expect(maskedRunStage(command), command).toBeNull();
  });
  test('commands that lose it are refused with what loses it', () => {
    for (const [command, stage, by] of [['npm ci; true', 'npm ci', '; true'], ['for f in a b; do node $f; done', 'do node $f', '; done'], ['if [ -f a ]; then npm test; fi; true', 'then npm test', '; true'],
      ['node t.js | cat', 'node t.js', '| cat'], ['node t.js || true', 'node t.js', '|| true'],
      ['node t.js; true', 'node t.js', '; true'], ['yarn test | grep ok', 'yarn test', '| grep ok'], ['cat a | grep x || true', 'cat a | grep x', '|| true'],
      ["bash -c 'node t.js | tee log'", 'node t.js', '| tee log']]) expect(maskedRunStage(command), command).toEqual({ stage, by });
  });
});

test('a receipt does not rest on a journaled pass once the same command failed later', async () => {
  const command = 'node --test t.js'; const cite = async (failsLater) => {
    const root = mkRoot(); const out = []; const text = 'Fix the adder in t.js so the adder test passes.';
    const cli = (...argv) => runMission({ argv, projectRoot: root, sessionKey: 's1', log: (l) => out.push(String(l)) });
    const { missionId } = await recordPrompt({ projectRoot: root, sessionKey: 's1', text }); await cli('capture', text);
    fs.writeFileSync(path.join(root, 't.js'), '');
    appendEvent(root, missionId, { kind: 'verify.run', dedupeKey: 'x1', sessionKey: 's1', data: { target: 'AC-1', invocation: command, command,
      env: envOf(), candidate: candidateOf(root), observed: { exitCode: 0, sha256: 'abcdef0123456789', output: '# pass 1' }, status: 'passed' } });
    await new Promise((r) => { setTimeout(r, 20); });
    if (failsLater) await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { cwd: root, hook_event_name: 'PostToolUseFailure',
      session_id: 's1', tool_name: 'Bash', tool_use_id: 'f1', tool_input: { command }, error: 'Exit code 1\n# fail 1' } });
    out.length = 0; await cli('verify', 'all', 'receipt', command); process.exitCode = 0;
    expect(out.join('\n')).toContain('receipt');
    return out.join('\n').includes('no run provenance') ? 'unbound' : 'bound';
  };
  expect(await cite(false)).toBe('bound');
  expect(await cite(true)).toBe('unbound');
});

test('a store that cannot be written is not waited for', () => {
  const root = path.join(mkRoot(), 'blocked'); fs.mkdirSync(root); fs.writeFileSync(path.join(root, '.ukit'), '');
  const at = Date.now(); ensureMission({ projectRoot: root, sessionKey: 's1' });
  expect(Date.now() - at).toBeLessThan(1000);
});

describe('a task bound before keys named the session', () => {
  const old = `task:${crypto.createHash('sha1').update('1').digest('hex').slice(0, 16)}`;
  const prompt = (root, sessionKey, text) => recordPrompt({ projectRoot: root, sessionKey, text });
  const bindOld = async (root, missionId) => {
    let id;
    await mutateGraph({ projectRoot: root, missionId }, (g) => {
      const r = g.addRequirement({ text: 'add the login page' }); id = g.addTask({ reqIds: [r.id], title: 'Build form' }).id; g.bindTaskInstance(old, id);
    });
    return id;
  };
  const update = (root, session_id) => todoMirrorStep({ projectRoot: root, payload: { session_id, tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'completed' } } });
  const status = async (root, missionId, id) => (await loadGraph({ projectRoot: root, missionId })).state.tasks[id].status;

  test('stays reachable for the session that owned it, never for a later one', async () => {
    const root = mkRoot(); const { missionId } = await prompt(root, 's1', 'add the login page'); const id = await bindOld(root, missionId);
    await new Promise((r) => { setTimeout(r, 10); }); await prompt(root, 's2', 'write the docs');
    await update(root, 's2'); expect(await status(root, missionId, id)).toBe('pending');
    await update(root, 's1'); expect(await status(root, missionId, id)).toBe('done_unverified');
  });
  test('is left alone when two sessions could own it', async () => {
    const root = mkRoot(); const { missionId } = await prompt(root, 's1', 'add the login page'); await prompt(root, 's2', 'write the docs');
    const id = await bindOld(root, missionId);
    await update(root, 's1'); await update(root, 's2'); expect(await status(root, missionId, id)).toBe('pending');
  });
});

describe('playbook evidence', () => {
  const back = (o) => ({ role: 'executor', agentId: null, agentType: 'w', assignedSteps: [], scope: [], attribution: 'native', outcome: 'completed', subtaskId: null, digest: 'd1', ...o });
  const failed = (o) => back({ outcome: 'failed', ...o });
  const evidenced = (...handbacks) => assessWorkers({ handbacks, workers: Object.fromEntries(handbacks.filter((h) => h.agentId).map((h) => [h.agentId, { files: { 'a.js': 1 } }])) }).evidenced;
  test('without a subtask id only the same dispatch redoes a failure, one for one', () => {
    expect(evidenced(failed(), back({ agentId: 'aaaa' }))).toBe(true);
    expect(evidenced(failed(), back({ agentId: 'aaaa', digest: 'other' }))).toBe(false);
    expect(evidenced(failed(), failed(), back({ agentId: 'aaaa' }))).toBe(false);
    expect(evidenced(failed(), failed(), back({ agentId: 'aaaa' }), back({ agentId: 'bbbb' }))).toBe(true);
    expect(evidenced(failed({ digest: null }), back({ agentId: 'aaaa', digest: null }))).toBe(false);
  });
  test('a negation stays in its clause', () => {
    for (const [text, want] of [['I could not find problems\nAPPROVED', 'APPROVED'], ['no CRITICAL issues. APPROVED', 'APPROVED'],
      ['The fix does not work yet\nCHANGES-REQUESTED\nIt can be APPROVED once fixed.', 'CHANGES-REQUESTED'], ['Tests cannot fail here\nCRITICAL\nAPPROVED later', 'CRITICAL'],
      ['not APPROVED: CHANGES-REQUESTED', 'CHANGES-REQUESTED']]) expect(reviewVerdictOf(text), text).toBe(want);
  });
  test('an approval that is denied or only promised is none', () => {
    for (const text of ['APPROVED? no', 'chưa APPROVED', 'không APPROVED', 'không thể APPROVED', 'NOT-APPROVED', 'not **APPROVED**', "I don't think this can be APPROVED",
      'APPROVED once the leak is fixed']) for (const t of [text, text.normalize('NFD')]) expect(reviewVerdictOf(t), t).toBeNull();
  });
});

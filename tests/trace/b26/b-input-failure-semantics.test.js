// @test-size small
// Lane B family 7: the supported inputs of `ukit mission capture` (project/master binding) and of the candidate / owner
// steering commands keep working, and each unsupported input fails with its stable message, exit 1 and no state change; owner STOP/resume go through the real capture hook. 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, cli, mkRoot, setup } from './_laneB-helpers.js';
import { listPrompts, readPromptText } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { setPlan, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

describe('lane B input and failure semantics', () => {
  it('[V5-15:058] mission capture keeps pasted and --master file input bound to the project mission and fails stably on bad input', async () => {
    const root = mkRoot();
    const s = (...a) => cli(root, 's1', ...a);
    const prompts = () => {
      const mid = readActive(root)?.sessions?.s1?.missionId;
      return mid ? listPrompts(root, mid, { origin: 'user' }) : [];
    };
    // unsupported inputs: each fails with its message and exit 1, and nothing is journaled
    let r = await s('capture');
    expect(r).toMatchObject({ exitCode: 1 });
    expect(r.out).toMatch(/capture needs a prompt: ukit mission capture "<prompt>" \| --master <file>/);
    r = await s('capture', '--master');
    expect(r.exitCode).toBe(1);
    expect(r.out).toMatch(/--master needs a file: ukit mission capture --master <file>/);
    const outside = path.join(mkRoot(), 'spec.md');
    fs.writeFileSync(outside, 'outside spec');
    r = await s('capture', '--master', outside);
    expect(r.exitCode).toBe(1);
    expect(r.out).toMatch(/cannot read master file: outside-project-root/);
    fs.writeFileSync(path.join(root, 'empty.md'), '  \n');
    r = await s('capture', '--master', 'empty.md');
    expect(r.exitCode).toBe(1);
    expect(r.out).toMatch(/capture needs a prompt/);
    expect(prompts()).toEqual([]);
    // supported input 1: a pasted prompt is journaled for this session in this project's mission
    r = await s('capture', 'Add', 'CSV', 'export');
    expect(r).toMatchObject({ exitCode: 0 });
    expect(r.out).toMatch(/mission: prompt captured\./);
    const active = readActive(root);
    expect(fs.realpathSync(active.repoRoot)).toBe(root);
    const mid = active.sessions.s1.missionId;
    expect(mid).toMatch(/^M-/);
    // supported input 2: a master file inside the project is journaled with its exact bytes (CRLF kept)
    const masterText = 'Master spec\r\n- export CSV\r\n- keep filters\r\n';
    fs.writeFileSync(path.join(root, 'master.md'), masterText);
    r = await s('capture', '--master', 'master.md');
    expect(r.exitCode).toBe(0);
    const list = prompts();
    expect(list.map((p) => [p.sessionKey, p.origin])).toEqual([['s1', 'user'], ['s1', 'user']]);
    expect(list[0].text).toBe('Add CSV export');
    expect(readActive(root).sessions.s1.missionId).toBe(mid);
    expect(readPromptText(root, mid, list[1])).toEqual({ text: masterText, complete: true });
  });

  it('[V5-08:149] candidate and owner-steering commands keep their supported inputs and stable failures', async () => {
    const c = setup('s1');
    const s = (...a) => cli(c.projectRoot, 's1', ...a);
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'ship', milestones: [{ id: 'A', title: 'release' }] });
    // candidate input: id + version supported; a missing id fails with exit 1 and leaves the candidate unchanged
    expect(await s('plan', 'candidate', 'cand-1', '1.0.0')).toEqual({ exitCode: 0, out: '[UKit] mission plan: candidate cand-1.' });
    let r = await s('plan', 'candidate');
    expect(r).toEqual({ exitCode: 1, out: '[UKit] mission: plan candidate  failed (invalid).' });
    expect(readPlan(c.projectRoot, c.missionId).candidate).toMatchObject({ id: 'cand-1', version: '1.0.0' });
    // candidate drift input: a new id supersedes the old one and marks its evidence stale
    await s('plan', 'evidence', 'review', 'rev-1');
    expect((await s('plan', 'candidate', 'cand-2', '1.0.1')).exitCode).toBe(0);
    expect(readPlan(c.projectRoot, c.missionId).evidence[0]).toMatchObject({ kind: 'review', candidate: 'cand-1', stale: true });
    // guard input: a command is required
    r = await s('guard');
    expect(r).toEqual({ exitCode: 1, out: '[UKit] mission: guard needs the command: ukit mission guard <command>' });
    // owner steering input: STOP and resume arrive as host UserPromptSubmit payloads through the real capture hook
    const prompt = (text, extra = {}) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt: text, session_id: 's1', ...extra } });
    const ownerStops = () => listPrompts(c.projectRoot, c.missionId, { origin: 'user' }).map((p) => [p.text, p.ownerStop]);
    const refusal = /^\[UKit\] mission: refused: owner STOP is in effect for this task — no new job or side effect \(commit\/tag\/publish\) may start until the owner explicitly resumes\./;
    expect((await prompt('Add CSV export to the report page')).code).toBe(0);
    expect((await prompt('stop')).stdout).toMatch(/\[owner STOP\] state saved/);
    r = await s('plan', 'job', 'start', 'j-1', 'verify');
    expect(r.exitCode).toBe(1);
    expect(r.out).toMatch(refusal);
    expect(await s('guard', 'git', 'log')).toEqual({ exitCode: 0, out: '[UKit] mission guard: allowed.' });
    // a bare acknowledgement is not an explicit resume: the STOP still stands
    await prompt('ok');
    expect((await s('plan', 'job', 'start', 'j-1', 'verify')).out).toMatch(refusal);
    // an explicit resume prompt lifts it; the supported job input then works
    await prompt('continue with the release');
    expect(ownerStops()).toEqual([['Add CSV export to the report page', false], ['stop', true], ['ok', false], ['continue with the release', false]]);
    expect(await s('plan', 'job', 'start', 'j-1', 'verify')).toEqual({ exitCode: 0, out: expect.stringMatching(/^\[UKit\] mission plan: job j-1/) });
    // structured host STOP signal (no STOP words in the text) is honoured by the same hook
    await prompt('please look at the logs', { ukit_owner_input: 'contains-stop' });
    expect((await s('plan', 'job', 'start', 'j-2', 'review')).out).toMatch(refusal);
  });
});

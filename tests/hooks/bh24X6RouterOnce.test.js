// @test-size medium
// bh24 x6-text C4: the worker brief of the Tier lane is given once per context epoch of a hook session; later prompts of
// the epoch keep the lane instruction and name the file that holds the brief (Claude Code /rewind has no hook, so the
// earlier text may be gone). Short lines (skill list, handback, delegation note) are written on every prompt.
// Another session, a new epoch, and a tool-call route (its output never reaches the model) do not use the short form.
// Category: integration (4 cases; one prepared project per file, copied to a temp project + temp HOME per case, all removed).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { routeInProcess } from '../helpers/routerInProcess.js';
import { resetEpoch } from '../../template_project/.claude/ukit/runtime/epoch-once.mjs';

const PROMPT = fs.readFileSync(path.resolve('tests/fixtures/p1/pilot-ellipsize-feature-prompt.txt'), 'utf8');
const BRIEF = /Give the worker scope/;
const SHORT = 'Worker brief and verification: as given earlier in this context; no longer in view? Read .ukit/storage/cache/given/s1/tier-lane-brief.md';
let snap; let dir; let home; let k = 0;

// One prepared project for the file; each case gets its own copy of it.
beforeAll(() => {
  snap = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x6-onces-')));
  fs.cpSync(path.resolve('template_project/.claude'), path.join(snap, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(snap, '.claude/settings.json'), JSON.stringify({ model: 'opus' }));
  fs.cpSync(path.resolve('template_user/playbooks'), path.join(snap, '.ukit/playbooks'), { recursive: true });
  const stage = { stage: 'default' };
  fs.mkdirSync(path.join(snap, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(snap, '.ukit/storage/config.json'), JSON.stringify({ routing: { routeSchema: stage, rigor: stage, fastPath: stage, escalation: stage } }));
  fs.mkdirSync(path.join(snap, 'src'));
  fs.writeFileSync(path.join(snap, 'src/text.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(snap, 'package.json'), JSON.stringify({ name: 'p', type: 'module', scripts: { test: 'node --test' } }));
});
afterAll(() => { fs.rmSync(snap, { recursive: true, force: true, maxRetries: 5 }); });
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x6-once-')));
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x6-onceh-')));
  fs.cpSync(snap, dir, { recursive: true });
});
afterEach(() => { for (const d of [dir, home]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

const route = async (payload) => (await routeInProcess({ cwd: dir, ...payload }, { root: dir, home, env: { ANTHROPIC_MODEL: '' } })).stdout;
// Each prompt differs: the same prompt twice in a session is a repeat the router answers with nothing.
const say = (sid = 's1') => route({ session_id: sid, hook_event_name: 'UserPromptSubmit', prompt: `${PROMPT}\nAsk ${(k += 1)}.` });
const lane = (out) => out.split('\n').find((l) => l.includes('Tier lane:')) ?? '';

describe('router text given once per context epoch', () => {
  it('the second prompt of a session gets the short lane naming the kept brief, with the skill list, delegation note and its own handback id', async () => {
    const first = await say();
    expect(lane(first)).toMatch(BRIEF);
    expect(first).toContain('Read skills:');
    expect(first).toContain('Delegation preferred:');
    const second = await say();
    expect(lane(second)).toMatch(/Tier lane: Feature-implementation playbook: hand the implementation to a code-tier worker/);
    expect(lane(second)).toContain(SHORT);
    expect(lane(second)).not.toMatch(BRIEF);
    expect(second).toContain('Read skills:');
    expect(second).toContain('Delegation preferred:');
    expect(fs.readFileSync(path.join(dir, '.ukit/storage/cache/given/s1/tier-lane-brief.md'), 'utf8')).toMatch(BRIEF);
    const id = (out) => /\[ukit-task (task-[0-9a-f]+)\]/.exec(out)?.[1];
    expect(id(second)).toBeTruthy();
    expect(id(second)).not.toBe(id(first));
  }, 60_000);

  it('another session gets the full text', async () => {
    await say('s1');
    const other = await say('s2');
    expect(lane(other)).toMatch(BRIEF);
    expect(other).toContain('Read skills:');
  }, 60_000);

  it('a new context epoch gets the full text again', async () => {
    await say();
    expect(lane(await say())).toContain(SHORT);
    resetEpoch(dir, 's1');
    const again = await say();
    expect(lane(again)).toMatch(BRIEF);
    expect(again).toContain('Read skills:');
  }, 60_000);

  it('a tool-call route records nothing, so the next prompt gets the full text', async () => {
    await route({ session_id: 's3', hook_event_name: 'PreToolUse', tool_name: 'Edit',
      tool_input: { file_path: path.join(dir, 'src/text.js'), old_string: 'a', new_string: 'b' } });
    const next = await say('s3');
    expect(lane(next)).toMatch(BRIEF);
    expect(next).toContain('Read skills:');
  }, 60_000);
});

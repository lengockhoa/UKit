// @test-size medium
// DRIVE: the six worker briefs that the main agent really sent in the live run runR3 (docs/release/evidence/v5-b48-l3-briefs-r3.json), sent again through the shipped dispatch hook. Cases: 4
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { declaredFiles } from '../../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const live = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-briefs-r3.json', import.meta.url), 'utf8'));
const brief = (type, n = 0) => live.briefs.filter((x) => x.type === type)[n].prompt;

describe('the worker briefs of a live run, after the correction', { timeout: 60000 }, () => {
  let root; let seen;
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-r3-'));
    const say = (o) => runHook({ projectRoot: root, deadlineMs: 6000, env: {}, payload: { session_id: 'S', cwd: root, permission_mode: 'bypassPermissions', ...o } });
    await say({ hook_event_name: 'UserPromptSubmit', prompt: live.request });
    for (const [i, x] of live.briefs.entries()) if (x.type !== 'feature-implementer' || i < 4) await say({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: `t${i}`, tool_input: { subagent_type: x.type, description: x.description, prompt: x.prompt } });
    const id = fs.readdirSync(path.join(root, '.ukit/storage/mission')).find((x) => /^M-/.test(x));
    seen = readEvents(root, id).filter((e) => /^dispatch(\.end)?$/.test(e.kind));
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
  const start = (i) => seen.find((e) => e.kind === 'dispatch' && e.data.toolUseId === `t${i}`).data;

  it('the run itself recorded the two defects', () => {
    expect(live.briefs[0].recorded).toMatchObject({ lane: 'find-cause', tier: 'code' });
    expect(live.briefs[3].refused).toBe('file-conflict');
  });
  it('a listing that says "do not diagnose bugs" maps usage and owns no file, and the real diagnosis stays one', () => {
    expect(live.briefs[0].prompt).toMatch(/do not diagnose bugs/);
    expect(start(0)).toMatchObject({ lane: 'map-impact' }); expect(start(0).files ?? []).toEqual([]); expect(start(1)).toMatchObject({ lane: 'find-cause', tier: 'smart' }); // 5.3.4: a root-cause diagnosis binds Opus (deep cue)
    expect(start(5)).toMatchObject({ lane: 'review-release', tier: 'smart' });
  });
  it('two implementers with separate "only" scopes run together although both briefs mention src/window.js', () => {
    expect(declaredFiles({}, brief('feature-implementer', 0))).toEqual(['src/pages.js']); expect(declaredFiles({}, brief('feature-implementer', 1))).toEqual(['src/m2.js']);
    expect(start(2).files).toEqual(['src/pages.js']); expect(start(3).files).toEqual(['src/m2.js']); expect(seen.filter((e) => e.data.reason === 'file-conflict')).toEqual([]);
  });
  it('an "only" scope does not hide a second write order, and a conditional "only" bounds nothing', () => {
    expect(declaredFiles({}, 'Edit only src/a.js. Then update src/b.js to match.')).toEqual(['src/a.js', 'src/b.js']);
    expect(declaredFiles({}, 'Edit only src/a.js and src/b.js. Read test/a.js first.')).toEqual(['src/a.js', 'src/b.js']);
    expect(declaredFiles({}, 'Fix src/a.js only if the test fails. The caller in src/b.js needs the same repair.')).toEqual(['src/a.js', 'src/b.js']);
    expect(declaredFiles({}, 'Do not edit only src/a.js: src/b.js has the same bug, fix both.')).toContain('src/b.js');
    expect(declaredFiles({}, 'Read-only. List who calls src/a.js.')).toEqual([]);
    expect(declaredFiles({}, 'Read-only: the flag is ignored. Fix src/a.js.')).toEqual(['src/a.js']);
  });
});

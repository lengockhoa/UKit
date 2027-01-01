// @test-size medium
// Routing of the workers of one owner request, as Claude Code 2.1.332 really ran it on the installed candidate
// (docs/release/evidence/v5-b48-l3-routing-r4.json), and the same briefs plus every brief that older candidates sent to the wrong lane
// (v5-b48-l3-routing.json, v5-b48-l3-briefs-r3.json) through the dispatch hook of this checkout. Cases: 7
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

const load = (n) => JSON.parse(fs.readFileSync(new URL(`../../../docs/release/evidence/v5-b48-l3-${n}.json`, import.meta.url), 'utf8'));
const L = load('routing-r4'); const R3 = load('briefs-r3'); const HOSTS = load('a12');
const [look, cause, fix, make, review] = L.assignments;
const EXPECTED = [['Explore', 'informational', 'lite'], ['bug-debugger', 'find-cause', 'code'], ['feature-implementer', 'local-fix', 'code'], ['feature-implementer', 'local-build', 'code'], ['code-reviewer', 'review-release', 'smart']];
// 5.3.4: the same briefs through today's hook: a "find the root cause" brief binds Opus (deep cue); a fix that only cites a confirmed root cause stays on code.
const EXPECTED_NOW = EXPECTED.map((e, i) => (i === 1 ? [e[0], e[1], 'smart'] : e));
const lanes = (rows) => rows.map((r) => [r.subagentType, r.lane, r.tier]);

/** Send `briefs` one after another, each ended before the next, and give back what UKit recorded at each start. */
async function replay(request, briefs) {
  const root = mkRoot();
  const say = (o) => runHook({ projectRoot: root, deadlineMs: 20000, env: {}, payload: { session_id: 'S', cwd: root, permission_mode: 'bypassPermissions', ...o } });
  await say({ hook_event_name: 'UserPromptSubmit', prompt: request });
  for (const [i, x] of briefs.entries()) {
    const call = { tool_name: 'Agent', tool_use_id: `t${i}`, tool_input: { subagent_type: x.type, description: x.description, prompt: (x.brief ?? x.prompt).replaceAll('<run>/project', root).replace(/^\[ukit-task [^\]]*\]\n/, '') } };
    await say({ hook_event_name: 'PreToolUse', ...call }); await say({ hook_event_name: 'PostToolUse', ...call, tool_response: { status: 'completed', content: [{ type: 'text', text: 'done' }] } });
  }
  const id = fs.readdirSync(`${root}/.ukit/storage/mission`).find((x) => /^M-/.test(x));
  const starts = new Map(readEvents(root, id).filter((e) => e.kind === 'dispatch').map((e) => [e.data.toolUseId, e.data]));
  return briefs.map((_, i) => starts.get(`t${i}`));
}

describe('five assignments of one owner request, live', () => {
  it('V5-04:301 V5-04:490 each role ran in its own lane on the installed candidate, and the model that ran is the one the record names', () => {
    expect([L.observation, L.hostVersion]).toEqual(['live', '2.1.332']); expect(L.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(L.command).toMatch(/^claude -p /);
    expect(lanes(L.assignments.map((a) => a.recorded))).toEqual(EXPECTED);
    const model = { code: /sonnet/, smart: /opus/ };
    for (const a of L.assignments) { expect(a.effective.agentType).toBe(a.type); expect(a.effective.models).toHaveLength(1); expect(a.ended.status).toBe('completed'); }
    for (const a of [cause, fix, make, review]) { expect(a.recorded.modelFrom).toBe(`agent-file:${a.recorded.tier}`); expect(a.effective.models[0]).toMatch(model[a.recorded.tier]); }
    // the built-in Explore has no UKit agent file: its tier is a recommendation and the record says that the host chose the model
    expect(look.recorded.modelFrom).toBe('host-default');
  });
  it('V5-04:301 V5-04:490 every assignment carries its owner requirement and its acceptance, and its own bounded scope', () => {
    const first = L.requirements[0];
    for (const a of L.assignments) {
      expect(a.recorded).toMatchObject({ taskId: 'T-1', taskRevision: 1, packet: { anchors: [`R-1 (P-1 0-${first.title.length})`], proof: `evidence for AC-1 ${first.title}` } });
      expect(a.brief).toMatch(/^\[ukit-task task-[0-9a-f]{32}\]\n/);
    }
    expect(L.request.startsWith(first.title)).toBe(true);
    for (const a of [cause, make, review]) expect(a.brief).toContain('docs/spec.md');
    for (const [a, check] of [[cause, 'node test/window.js'], [fix, 'node test/window.js'], [make, 'node test/m2.js'], [review, 'test/window.js']]) expect(a.brief).toContain(check);
    expect([look, cause, review].map((a) => a.recorded.files ?? [])).toEqual([[], [], []]); expect([fix.recorded.files, make.recorded.files]).toEqual([['src/pages.js'], ['src/m2.js']]);
  });
  it('V5-04:308 V5-04:490 every record is tied by its tool-use id to the call on the host stream, and the owner sees the accepted result', () => {
    expect(new Set(L.assignments.map((a) => a.id)).size).toBe(5);
    for (const a of L.assignments) { expect(a.id).toMatch(/^toolu_/); expect(Math.abs(a.seenOnHostStreamAt - a.at)).toBeLessThan(5000); expect(a.ended.at).toBeGreaterThan(a.at); expect(a.workerOutput.length).toBeGreaterThan(200); }
    expect(L.verifications.map((v) => [v.target, v.status, v.exitCode])).toEqual(['AC-1', 'AC-4', 'AC-5', 'AC-6', 'AC-7'].map((t) => [t, 'passed', 0]));
    expect(Math.min(...L.verifications.map((v) => v.at))).toBeGreaterThan(review.ended.at);
    expect(L.after['close-check'].out).toContain('closable (8/8'); for (const k of ['check window', 'check m2', 'check contract']) expect(L.after[k].exit, k).toBe(0);
    expect(L.git.status.split('\n').filter(Boolean).sort()).toEqual([' M README.md', ' M src/pages.js', '?? NOTES.local', '?? src/m2.js']); expect(L.git.ownerFiles).toEqual({ 'README.md': true, 'NOTES.local': true });
  });
  it('V5-04:101 the bounded result of one role is what the next role works from', () => {
    expect(cause.workerOutput).toContain('src/pages.js:5'); expect(cause.ended.at).toBeLessThan(fix.at);
    expect(fix.brief).toMatch(/Confirmed root cause .*src\/pages\.js:5/); expect(L.after.diff.out).toMatch(/-\s+const from = page \* size;\n\+\s+const from = \(page - 1\) \* size;/);
    expect(make.at).toBeLessThan(fix.ended.at); // the two writers had separate files and overlapped
    expect(review.at).toBeGreaterThan(Math.max(fix.ended.at, make.ended.at)); expect(review.brief).toContain('git diff src/pages.js'); expect(review.workerOutput).toMatch(/VERDICT: APPROVED/);
  });
  it('V5-04:301 V5-04:490 the support level is stated per host: applied on Claude Code, advice on Codex and omp', () => {
    const on = (h) => HOSTS.dispatches.filter((d) => d.phase === `${h}: saved and default` && d.journalEngine === h);
    for (const h of ['claude', 'codex', 'omp']) expect(on(h).filter((d) => d.end?.status === 'completed').length, h).toBeGreaterThanOrEqual(3);
    const how = (h) => [...new Set(on(h).map((d) => d.effortApplied?.applied).filter(Boolean))];
    expect(how('claude')).toContain('applied-host-input'); expect(how('codex')).toEqual(['advisory']); expect(how('omp')).toEqual(['advisory']);
  });
});

describe('the recorded briefs through the hook of this checkout', { timeout: 120000 }, () => {
  let now; let old; let r3;
  beforeAll(async () => { now = await replay(L.request, L.assignments); old = await replay('Build the modules of docs/spec.md.', load('routing').earlier); r3 = await replay(R3.request, R3.briefs.slice(0, 1)); }, 120000);
  afterAll(cleanRoots);

  it('V5-04:312 after the last correction of the lane rules the live briefs still get the lanes that were accepted', () => {
    expect(lanes(now)).toEqual(EXPECTED_NOW); expect(now.map((d) => d.files ?? [])).toEqual(L.assignments.map((a) => a.recorded.files ?? []));
  });
  it('V5-04:101 V5-04:312 the wrong lanes of the earlier candidates are the baseline, and none of those briefs gets its wrong lane now', () => {
    const earlier = load('routing').earlier; expect(earlier.length).toBe(32); const right = (x) => (x.type === 'code-reviewer' ? 'review-release' : x.type === 'Explore' ? 'map-impact' : /^Fix\b/.test(x.description) || /^Fix\b/m.test(x.prompt) ? 'local-fix' : 'local-build');
    for (const [i, x] of earlier.entries()) { expect(old[i].lane, x.description).toBe(right(x)); expect(old[i].lane, x.description).not.toBe(x.recordedLane); if (x.type === 'code-reviewer') expect(old[i].tier).toBe('smart'); }
    expect(R3.briefs[0].recorded.lane).toBe('find-cause'); expect([r3[0].lane, r3[0].tier]).toEqual([look.recorded.lane, look.recorded.tier]); // the same read-only question, in the lane accepted live
  });
});

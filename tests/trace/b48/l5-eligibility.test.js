// @test-size large
// b48 lane 5: is an assignment still required, may it start, and who may start it. Driven through a packed and installed
// UKit: the installed Agent/Task hook (Claude Code, Codex and omp stamps) and the packed CLI (the Codex path).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostless, mkBase, packPrefix, project, readJson, ukit } from './l5-installed.js';

const FILES = { 'package.json': '{"name":"shop","type":"module"}\n', 'src/a.js': 'export const a = 1;\n', 'src/b.js': 'export const b = 1;\n', 'tests/a.test.js': "import { test } from 'node:test'; import assert from 'node:assert';\nimport { a } from '../src/a.js';\ntest('a', () => assert.equal(a, 1));\n" };
const ASK = 'Add a CSV export in src/a.js.\nAdd an audit log viewer in src/b.js.';
let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('elig'); prefix = packPrefix(base); seed = project(base, 'seed', FILES, prefix); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

const cli = (root, session, ...args) => { const r = ukit(prefix, root, ['mission', '--session', session, ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
/** One host event through the installed hook chain; `text` is everything the host is told. */
function hook(root, payload) {
  const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(root, '.claude/hooks/mission-capture.mjs')}:20`], {
    cwd: root, input: JSON.stringify({ session_id: 's1', cwd: root, ...payload }), encoding: 'utf8', timeout: 60_000, env: { ...hostless(), HOME: prefix.env.HOME, CODEX_HOME: prefix.env.CODEX_HOME, CLAUDE_PROJECT_DIR: root },
  });
  const out = r.stdout.split('\n').flatMap((l) => { try { const o = JSON.parse(l).hookSpecificOutput; return o ? [o] : []; } catch { return []; } });
  return { denied: out.find((o) => o.permissionDecision === 'deny')?.permissionDecisionReason ?? null, text: r.stdout.replaceAll('\\n', '\n').replaceAll('\\"', '"') };
}
const HOSTS = [['claude', {}], ['codex', { ukit_harness: 'codex' }], ['omp', { ukit_harness: 'omp' }]];
const start = (root, id, input = {}, more = {}) => hook(root, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, prompt: `Write the code for ${id}`, ...input }, ...more });
const end = (root, id, more = {}) => hook(root, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id }, tool_response: { content: 'done' }, ...more });
const missionDir = (root) => { const d = path.join(root, '.ukit/storage/mission'); return path.join(d, fs.readdirSync(d).find((x) => x.startsWith('M-'))); };
const events = (root) => fs.readFileSync(path.join(missionDir(root), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const ended = (root, id) => events(root).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data;
const launched = (root, id) => events(root).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
const policy = (root, orchestration) => { const f = path.join(root, '.ukit/storage/config.json'); const c = readJson(f); fs.writeFileSync(f, JSON.stringify({ ...c, orchestration: { ...c.orchestration, ...orchestration } }, null, 2)); };
/** A project with two open tasks: T-1 (CSV export) and T-2 (audit log viewer). */
function fresh(ask = ASK) {
  const root = path.join(base, `p${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true });
  hook(root, { hook_event_name: 'UserPromptSubmit', prompt: ask }); return root;
}
const plan = (root) => { const f = path.join(root, '.ukit/plan-l5.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'shop', milestones: [{ id: 'M1', title: 'export' }] })); expect(cli(root, 's1', 'plan', 'set', f).code).toBe(0); };
const NO_ROUTE = { routeFallback: { unavailable: { code: 'quota' }, prohibited: ['smart', 'lite'] } };

describe('b48 l5: eligibility before speed (installed)', () => {
  it('V5-15:061 V5-15:271 a worker that may not run is refused for that reason even when every slot is taken; only an eligible one is told to wait for a slot, on all three hosts', () => {
    for (const [name, stamp] of HOSTS) {
      const root = fresh(); policy(root, { maxConcurrentSubagents: 1 });
      expect(start(root, 'busy', {}, stamp).denied, name).toBeNull();
      expect(start(root, 'fits', {}, stamp).denied, name).toMatch(/^1 subagents already running for this task/);
      policy(root, { maxConcurrentSubagents: 1, ...NO_ROUTE }); // compatibility: no tier may take it
      expect(start(root, 'noroute', {}, stamp).denied, name).toMatch(/^No eligible worker route: code tier is quota/);
      policy(root, { maxConcurrentSubagents: 1, routeFallback: {} });
      hook(root, { hook_event_name: 'UserPromptSubmit', prompt: 'Stop. Do not start anything else.', ...stamp }); // authority: the owner's STOP
      expect(start(root, 'stopped', {}, stamp).denied, name).toMatch(/^Owner STOP is in effect/);
      expect(['fits', 'noroute', 'stopped'].map((id) => ended(root, id)?.reason), name).toEqual(['over-cap', 'route-blocked', 'owner-stop']);
      expect(launched(root, 'busy').engine).toBe(name);
    }
  }, 240_000);

  it('V5-15:070 V5-15:271 an assignment names what must be settled first: a task it depends on, a missing authority, and nothing once they are settled', () => {
    for (const [name, stamp] of HOSTS) {
      const root = fresh('Rework the shop export in src/a.js.'); plan(root);
      const todo = (tool_name, tool_input, tool_response = {}) => hook(root, { hook_event_name: 'PostToolUse', tool_name, tool_input, tool_response, ...stamp });
      todo('TaskCreate', { subject: 'Agree the column order' }, { task: { id: '1' } });
      todo('TaskCreate', { subject: 'Write the export' }, { task: { id: '2' } });
      const graph = () => { const o = cli(root, 's1', 'status').out; const id = (t) => o.match(new RegExp(`(T-\\d+) ${t}`))[1]; return [id('Agree the column order'), id('Write the export')]; };
      const [first, second] = graph();
      expect(start(root, 'free', { task_id: second }, stamp).text, name).not.toContain('ASSIGNMENT');
      todo('TaskUpdate', { taskId: '2', addBlockedBy: ['1'] });
      expect(cli(root, 's1', 'plan', 'blocker', 'set', second, 'the owner has not approved the new column', 'owner approval').code).toBe(0);
      const told = start(root, 'early', { task_id: second }, stamp);
      expect(told.denied, name).toBeNull(); // the controller decides; UKit names the open points
      expect(told.text, name).toContain(`[mission] ASSIGNMENT ${second} has prerequisites that are not settled: ${first} (`);
      expect(told.text, name).toContain('the owner has not approved the new column (needs: owner approval)');
      expect(start(root, 'first', { task_id: first }, stamp).text, name).not.toContain('ASSIGNMENT'); // the prerequisite itself is free
      cli(root, 's1', 'plan', 'blocker', 'clear', second);
      const half = start(root, 'half', { task_id: second }, stamp).text;
      expect(half, name).toContain(`not settled: ${first} (`); expect(half).not.toContain('owner approval');
      expect(cli(root, 's1', 'verify', first, 'test', 'node --test tests/a.test.js', '--run').code).toBe(0); // proven, still in the task list
      expect(cli(root, 's1', 'status').out).not.toContain(`${first} Agree`);
      expect(start(root, 'ready', { task_id: second }, stamp).text, name).not.toContain('ASSIGNMENT');
    }
  }, 240_000);

  it('V5-15:073 the session that holds the controller lease owns the effect: another session starts no worker and writes neither plan nor evidence, and the record names the owner', () => {
    const root = fresh();
    plan(root);
    expect(cli(root, 's1', 'controller', 'acquire').code).toBe(0);
    expect(cli(root, 's2', 'dispatch', 'start', 'theirs', 'Write the export').code).not.toBe(0);
    const before = events(root).length;
    for (const args of [['plan', 'milestone', 'M1', 'done'], ['plan', 'candidate', 'c9'], ['verify', 'all', 'test', 'true', '--run']]) {
      const r = cli(root, 's2', ...args); expect(r.code, args.join(' ')).not.toBe(0);
      expect(r.out, args.join(' ')).toMatch(/another session holds the controller lease/);
    }
    expect(events(root).slice(before).filter((e) => /^(plan|verify|dispatch)/.test(e.kind))).toEqual([]);
    expect(launched(root, 'theirs')).toBeUndefined();
    expect(cli(root, 's1', 'plan', 'milestone', 'M1', 'done').code).toBe(0);
    expect(cli(root, 's1', 'dispatch', 'start', 'ours', 'Write the export').code).toBe(0);
    expect(launched(root, 'ours')).toMatchObject({ sessionKey: 's1', data: { controllerGeneration: 1 } });
  }, 180_000);

  it('V5-15:077 V5-15:271 a worker that finishes after the request or the candidate moved is flagged for comparison before its result is used, on all three hosts', () => {
    for (const [name, stamp] of HOSTS) {
      const root = fresh(); plan(root); cli(root, 's1', 'plan', 'candidate', 'aaa111');
      start(root, 'same', { task_id: 'T-2' }, stamp); expect(end(root, 'same', stamp).text, name).not.toContain('RECONCILE');
      start(root, 'cand', { task_id: 'T-2' }, stamp); start(root, 'failed', { task_id: 'T-2' }, stamp); start(root, 'req', { task_id: 'T-1' }, stamp);
      cli(root, 's1', 'plan', 'candidate', 'bbb222');
      expect(end(root, 'cand', stamp).text, name).toContain('[mission] RECONCILE before using the result of dispatch cand: candidate was aaa111, now bbb222.');
      hook(root, { hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: 'failed', tool_input: {}, error: 'broke', ...stamp });
      expect(ended(root, 'failed').reconcile, name).toBeUndefined(); // a failed worker has no result to compare
      cli(root, 's1', 'plan', 'candidate', 'aaa111');
      hook(root, { hook_event_name: 'UserPromptSubmit', prompt: 'Actually, the CSV export must use semicolons instead of commas.', ...stamp });
      expect(end(root, 'req', stamp).text, name).toContain('dispatch req: T-1 was r1, now cancelled.');
      expect(end(root, 'req', stamp).text, name).not.toContain('RECONCILE'); // said once
      expect(ended(root, 'req').reconcile).toEqual([{ what: 'T-1', launched: 'r1', current: 'cancelled' }]);
      const later = cli(root, 's1', 'restore').out; // a session that resumes later still sees it
      expect(later, name).toMatch(/- req \[completed\] T-1 r1 RECONCILE \(T-1 was r1, now cancelled\)/);
      expect(later).toMatch(/- same \[completed\] T-2 r1: /);
      expect(start(root, 'again', { task_id: 'T-1' }, stamp).text, name).toContain('[mission] ASSIGNMENT T-1 is no longer required (task cancelled)');
    }
  }, 240_000);

  it('V5-15:270 the refusals and notes reach the ordinary paths and following them works: background results, the packed CLI, a wrong task id, and the named next condition', () => {
    const root = fresh();
    // background worker: its result arrives as a notification
    start(root, 'bg', { task_id: 'T-1', run_in_background: true });
    hook(root, { hook_event_name: 'UserPromptSubmit', prompt: 'Actually, the CSV export must use semicolons instead of commas.' });
    const note = hook(root, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>\n<task-id>x1</task-id>\n<tool-use-id>bg</tool-use-id>\n<status>completed</status>\n</task-notification>' });
    expect(note.text).toContain('RECONCILE before using the result of dispatch bg: T-1 was r1, now cancelled.');
    // the CLI says the same things in the same words
    plan(root); cli(root, 's1', 'plan', 'candidate', 'aaa111'); cli(root, 's1', 'dispatch', 'start', 'c1', 'Write the viewer', '--task', 'T-2'); cli(root, 's1', 'plan', 'candidate', 'bbb222');
    expect(cli(root, 's1', 'dispatch', 'end', 'c1', 'completed').out).toContain('RECONCILE before using the result of dispatch c1: candidate was aaa111, now bbb222.');
    // a wrong id is said, and the work is not booked under another task
    const wrong = cli(root, 's1', 'dispatch', 'start', 'c2', 'Write it', '--task', 'T-99');
    expect(wrong.out).toContain('ASSIGNMENT T-99 is not a task of this mission'); expect(launched(root, 'c2').data.taskId ?? null).toBeNull();
    expect(cli(root, 's1', 'status').out).toContain('T-2 '); // the command it names lists the right one
    // the next condition it names is the one that works
    policy(root, NO_ROUTE);
    expect(start(root, 'no').denied).toContain('Next safe condition: the owner clears orchestration.routeFallback.unavailable for code.');
    policy(root, { routeFallback: { unavailable: {}, prohibited: ['smart', 'lite'] } });
    expect(start(root, 'yes').denied).toBeNull();
  }, 180_000);

  it('V5-15:272 failures are injected only into the disposable project, and each one recovers: a damaged task graph, a worker quota failure and an expired lease', () => {
    const root = fresh(); const other = fresh(); plan(root);
    const tree = (r) => fs.readdirSync(path.join(r, '.ukit/storage'), { recursive: true }).sort().map((f) => { const s = fs.statSync(path.join(r, '.ukit/storage', f)); return `${f}:${s.isFile() ? s.size : 'd'}`; });
    const untouched = tree(other);
    // damaged graph: the task is still recognised, from the journal
    const graph = path.join(missionDir(root), 'graph.json'); expect(fs.existsSync(graph)).toBe(true); fs.writeFileSync(graph, '{"broken');
    const r = start(root, 'g1', { task_id: 'T-2' });
    expect(r.denied).toBeNull(); expect(r.text).toContain('[mission] RECOVERY'); expect(r.text).not.toContain('ASSIGNMENT');
    expect(launched(root, 'g1').data).toMatchObject({ taskId: 'T-2', taskRevision: 1 });
    // a quota failure closes the route for its cooldown, then it opens by itself
    policy(root, { routeCooldownMs: 6000, routeFallback: { prohibited: ['smart', 'lite'] } });
    hook(root, { hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: 'g1', tool_input: {}, error: 'usage limit reached: quota' });
    const until = events(root).find((e) => e.kind === 'route.unavailable').data.until;
    if (Date.now() < until - 2000) expect(start(root, 'g2').denied).toContain(`recovers at ${new Date(until).toISOString()}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, until - Date.now()) + 50);
    expect(start(root, 'g3').denied).toBeNull();
    // a lease nobody renews stops protecting the mission once it expires
    expect(cli(root, 's1', 'controller', 'acquire').code).toBe(0);
    expect(cli(root, 's2', 'dispatch', 'start', 'late', 'Write it').code).not.toBe(0);
    const lease = path.join(missionDir(root), 'controller.json'); const l = readJson(lease); fs.writeFileSync(lease, JSON.stringify({ ...l, heartbeat: Date.now() - l.ttlMs - 1 }));
    expect(cli(root, 's2', 'controller', 'acquire').code).toBe(0);
    expect(cli(root, 's2', 'dispatch', 'start', 'late2', 'Write it').code).toBe(0);
    expect(cli(root, 's1', 'plan', 'candidate', 'zzz').code).not.toBe(0); // and the old holder is fenced
    expect(tree(other)).toEqual(untouched);
  }, 180_000);
});

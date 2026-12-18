// @test-size medium
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mapToolName, HOOK_EVENT_MAP } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// handoff-create authority at the execution boundary: delegated agents, multi-file edit tools,
// subagent/oversized-transcript marker fallback, bounded audit. Deterministic, no LLM calls.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');
const tag = (cmd) => ({ type: 'user', message: { role: 'user', content: `<command-name>/ukit:${cmd}</command-name>` } });

let tmp;
const run = (input) => {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: tmp };
  delete env.UKIT_TIER_OVERRIDE;
  // The hook's 3 s fail-open deadline can fire before the audit write on a loaded release host;
  // these cases assert decisions/audit rows, not the deadline path, so lift it under the spawn timeout.
  env.UKIT_HOOK_DEADLINE_MS = '14000';
  const r = spawnSync('bash', [HOOK], { cwd: tmp, env, input: JSON.stringify(input), encoding: 'utf8', timeout: 15000, killSignal: 'SIGKILL' });
  return { status: r.status ?? 1, stderr: r.stderr ?? '' };
};
const transcript = (entries, name = 't.jsonl') => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return f;
};
const agent = (t, input, extra = {}) => ({ session_id: 's1', transcript_path: t, tool_name: 'Agent', tool_input: input, ...extra });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-deleg-')));
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'docs'), { recursive: true });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('create: delegated agents (Claude shape)', () => {
  it('denies write-capable agents, allows planner/reviewer', () => {
    const t = transcript([tag('handoff-create')]);
    for (const a of ['feature-implementer', 'bug-debugger', 'general-purpose', 'claude']) {
      expect({ a, s: run(agent(t, { subagent_type: a, prompt: 'x' })).status }).toEqual({ a, s: 2 });
    }
    expect(run(agent(t, { prompt: 'x' })).status).toBe(2); // missing type = default write-capable agent
    for (const a of ['handoff-planner', 'code-reviewer', 'Explore']) {
      expect({ a, s: run(agent(t, { subagent_type: a, prompt: 'x' })).status }).toEqual({ a, s: 0 });
    }
  });
  it('implement / fullstack / review sessions are not restricted', () => {
    for (const c of ['handoff-implement', 'handoff-fullstack', 'handoff-review']) {
      const t = transcript([tag('handoff-create'), tag(c)]);
      expect(run(agent(t, { subagent_type: 'feature-implementer' })).status).toBe(0);
      expect(run({ session_id: 's1', transcript_path: t, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/a.js') } }).status).toBe(0);
    }
  });
  it('no auto-transition: create stays create after a planner run', () => {
    const t = transcript([tag('handoff-create'), { type: 'assistant', message: { role: 'assistant', content: 'plan ready, implementing now' } }]);
    expect(run({ session_id: 's1', transcript_path: t, tool_name: 'Write', tool_input: { file_path: path.join(tmp, 'src/a.js') } }).status).toBe(2);
  });
});

describe('create: omp shapes and edit aliases', () => {
  it('omp task tasks[].agent is inspected for every entry', () => {
    const t = transcript([tag('handoff-create')]);
    const mk = (agents) => agent(t, { tasks: agents.map((a) => ({ agent: a, name: 'n', task: 'x' })) }, { tool_name: 'Task' });
    expect(run(mk(['handoff-planner', 'reviewer'])).status).toBe(0);
    expect(run(mk(['handoff-planner', 'task'])).status).toBe(2);
  });
  it('MultiEdit / NotebookEdit to source are denied, docs allowed', () => {
    const t = transcript([tag('handoff-create')]);
    for (const tool of ['MultiEdit', 'NotebookEdit']) {
      const p = (f) => ({ session_id: 's1', transcript_path: t, tool_name: tool, tool_input: { file_path: path.join(tmp, f), notebook_path: path.join(tmp, f) } });
      expect(run(p('src/a.js')).status).toBe(2);
      expect(run(p('docs/a.md')).status).toBe(0);
    }
  });
  it('shell writes to source are denied', () => {
    const t = transcript([tag('handoff-create')]);
    expect(run({ session_id: 's1', transcript_path: t, tool_name: 'Bash', tool_input: { command: 'echo x > src/a.js' } }).status).toBe(2);
  });
});

describe('create: marker fallback (subagent / unreadable transcript)', () => {
  it('after a conclusive create scan, a subagent payload without the tag still denies', () => {
    const main = transcript([tag('handoff-create')]);
    expect(run({ session_id: 's1', transcript_path: main, tool_name: 'Write', tool_input: { file_path: path.join(tmp, 'docs/a.md') } }).status).toBe(0);
    const side = transcript([{ type: 'user', message: { role: 'user', content: 'do the thing' } }], 'side.jsonl');
    const sub = { session_id: 's1', transcript_path: side, agent_id: 'a1', agent_type: 'general-purpose', tool_name: 'Write', tool_input: { file_path: path.join(tmp, 'src/a.js') } };
    expect(run(sub).status).toBe(2);
    expect(run({ ...sub, transcript_path: path.join(tmp, 'missing.jsonl'), agent_id: undefined, agent_type: undefined }).status).toBe(2);
  });
  it('no marker and no create evidence → no restriction', () => {
    const side = transcript([{ type: 'user', message: { role: 'user', content: 'hi' } }], 'side.jsonl');
    expect(run({ session_id: 'x', transcript_path: side, agent_id: 'a', tool_name: 'Write', tool_input: { file_path: path.join(tmp, 'src/a.js') } }).status).toBe(0);
  });
  it('audit log is bounded JSONL', () => {
    const t = transcript([tag('handoff-create')]);
    for (let i = 0; i < 3; i++) run(agent(t, { subagent_type: 'feature-implementer' }));
    const dir = path.join(tmp, '.ukit/storage');
    const files = [];
    const walk = (d) => fs.existsSync(d) && fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /audit/i.test(e.name) && files.push(path.join(d, e.name))));
    walk(dir);
    expect(files.length).toBeGreaterThan(0);
    const rows = fs.readFileSync(files[0], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.length).toBeLessThanOrEqual(200);
  });
});

describe('create: omp nested session inherits the parent command authority', () => {
  // Real omp shape (captured live): a delegated `task` agent runs in its OWN session file whose
  // header is {type:"session", id, parentSession:<parent transcript>} and which has no command tag.
  const ompParent = () => transcript([{ type: 'message', message: { role: 'user', content: [{ type: 'text', text: '# /ukit:handoff-create \u2014 body' }] } }], 'parent.jsonl');
  const ompChild = (parent, name = 'child.jsonl') => transcript([{ type: 'session', version: 3, id: 'child-1', parentSession: parent }, { type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'read the context' }] } }], name);
  const write = (t, rel, tool = 'Write') => run({ session_id: 'child-1', transcript_path: t, tool_name: tool, tool_input: { file_path: path.join(tmp, rel), content: 'x', old_string: 'a', new_string: 'b' } }).status;

  it('child session of a create parent: source write/edit denied, planning docs allowed', () => {
    const child = ompChild(ompParent());
    expect(write(child, 'src/a.js')).toBe(2);
    expect(write(child, 'src/a.js', 'Edit')).toBe(2);
    expect(write(child, 'docs/a.md')).toBe(0);
  });
  it('grandchild (two hops) is still bound', () => {
    const mid = ompChild(ompParent(), 'mid.jsonl');
    expect(write(ompChild(mid, 'leaf.jsonl'), 'src/a.js')).toBe(2);
  });
  it('child of an implement/fullstack parent is not restricted', () => {
    const parent = transcript([tag('handoff-create'), { type: 'message', message: { role: 'user', content: [{ type: 'text', text: '# /ukit:handoff-implement \u2014 body' }] } }], 'p2.jsonl');
    expect(write(ompChild(parent, 'c2.jsonl'), 'src/a.js')).toBe(0);
  });
  it('child whose parent link is missing does not invent a restriction', () => {
    expect(write(ompChild(path.join(tmp, 'gone.jsonl'), 'c3.jsonl'), 'src/a.js')).toBe(0);
  });
  it('child whose parent transcript is gone but whose PARENT has a create marker stays bound', () => {
    const dir = path.join(tmp, '.ukit/storage/cache/handoff-phase');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'parent-sess.json'), JSON.stringify({ phase: 'create', ts: Date.now() }));
    const child = ompChild(path.join(tmp, 'parent-sess.jsonl'), 'c4.jsonl');
    expect(write(child, 'src/a.js')).toBe(2);
    expect(write(child, 'docs/a.md')).toBe(0);
  });
  it('a create marker of an unrelated concurrent session is not inherited', () => {
    const dir = path.join(tmp, '.ukit/storage/cache/handoff-phase');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'other-sess.json'), JSON.stringify({ phase: 'create', ts: Date.now() }));
    expect(write(ompChild(path.join(tmp, 'parent-x.jsonl'), 'c5.jsonl'), 'src/a.js')).toBe(0);
  });
});

describe('omp bridge tool mapping', () => {
  it('maps delegation and multi-edit tools to the guarded group', () => {
    expect(mapToolName('task')).toBe('Task');
    expect(mapToolName('vibe_spawn')).toBe('Task');
    expect(mapToolName('hub', { op: 'start' })).toBe('Task');
    expect(mapToolName('hub', { op: 'restart' })).toBe('Task');
    expect(mapToolName('hub', { op: 'wait' })).toBeNull();
    expect(mapToolName('multi_edit')).toBe('MultiEdit');
    expect(mapToolName('notebook_edit')).toBe('NotebookEdit');
  });
  it('guard script is registered on the delegation matcher', () => {
    expect(HOOK_EVENT_MAP.tool_call['MultiEdit|NotebookEdit|Agent|Task']).toContain('handoff-model-guard.mjs');
  });
});

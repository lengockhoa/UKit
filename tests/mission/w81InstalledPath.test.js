// V5-04 / V5-12 / V5-13 wave 8: the ordinary installed path. A temp project gets the shipped `.claude/hooks` and
// `.claude/ukit` (copied once from template_project), the Claude/omp hook payloads go through the installed
// hook-chain-runner exactly as settings.json runs it, and the Codex path goes through the real `bin/ukit mission` CLI.
// Covers the real journal schema and entry points, scoped failure injection and recovery, discriminating conditions and
// config/host variations that change admission.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = path.join(REPO, 'bin', 'ukit');
const tmp = [];
let base;

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-inst-base-')); tmp.push(base);
  fs.mkdirSync(path.join(base, '.claude'));
  for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(REPO, 'template_project', '.claude', d), path.join(base, '.claude', d), { recursive: true });
});
afterAll(() => { while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); });

const cleanEnv = (extra = {}) => {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(UKIT_|CLAUDE_|CODEX_|OMP_)/.test(k)) env[k] = v;
  return { ...env, ...extra };
};

function project(config = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-inst-')); tmp.push(root);
  fs.mkdirSync(path.join(root, '.claude'));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  for (const d of ['hooks', 'ukit']) fs.symlinkSync(path.join(base, '.claude', d), path.join(root, '.claude', d));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  const hook = (payload) => {
    const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(root, '.claude/hooks/mission-capture.mjs')}:8`], {
      cwd: root, input: JSON.stringify({ session_id: 's1', ...payload }), encoding: 'utf8', env: cleanEnv({ CLAUDE_PROJECT_DIR: root }), timeout: 20000,
    });
    let verdict = null;
    const line = r.stdout.split('\n').find((l) => l.includes('permissionDecision'));
    if (line) verdict = JSON.parse(line).hookSpecificOutput;
    return { code: r.status, stdout: r.stdout, stderr: r.stderr, verdict };
  };
  const cli = (...argv) => {
    const r = spawnSync(process.execPath, [BIN, 'mission', ...argv], { cwd: root, encoding: 'utf8', env: cleanEnv(), timeout: 20000 });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const missionDir = () => {
    const d = path.join(root, '.ukit', 'storage', 'mission');
    return path.join(d, fs.readdirSync(d).find((n) => n.startsWith('M-')));
  };
  const events = () => fs.readFileSync(path.join(missionDir(), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const dispatches = () => events().filter((e) => e.kind === 'dispatch').map((e) => e.data);
  const endOf = (id) => events().find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data;
  const prompt = (text) => hook({ hook_event_name: 'UserPromptSubmit', prompt: text });
  const agent = (id, text, more = {}) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, prompt: text, ...more.input }, ...more.payload });
  const done = (id, ev = 'PostToolUse') => hook({ hook_event_name: ev, tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { status: 'completed' } });
  return { root, hook, cli, missionDir, events, dispatches, endOf, prompt, agent, done };
}

describe('the ordinary installed path (hook-chain-runner + installed runtime)', { timeout: 60000 }, () => {
  // V5-04 #290
  it('work decomposition and readiness: the installed prompt hook builds requirement, task and AC and binds the dispatch to the ready task', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    const kinds = p.events().map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(['prompt', 'req.add', 'task.add', 'ac.add']));
    expect(p.events().find((e) => e.kind === 'task.add').data.task).toMatchObject({ id: 'T-1', reqIds: ['R-1'], paths: ['src/report.js'], acIds: ['AC-1'] });
    expect(p.cli('status').out).toMatch(/mission ready: T-1 Add a CSV export/);
    p.agent('d1', 'Edit src/report.js');
    expect(p.dispatches()[0]).toMatchObject({ toolUseId: 'd1', taskId: 'T-1', taskRevision: 1 });
  });
  // V5-04 #313
  it('roles, lanes and assignment packets: an omp task batch becomes one dispatch per assignment with host omp and its own lane', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    const r = p.hook({ hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'o1', ukit_harness: 'omp', tool_input: { tasks: [{ agent: 'task', task: 'Edit src/x.js' }, { agent: 'reviewer', task: 'run release:verify' }] } });
    expect(r.verdict).toBeNull();
    const ds = p.dispatches();
    expect(ds.map((d) => [d.toolUseId, d.host, d.subagentType])).toEqual([['o1:0', 'omp', 'task'], ['o1:1', 'omp', 'reviewer']]);
    expect(ds[0]).toMatchObject({ lane: 'shared-edit', files: ['src/x.js'] });
    expect(ds[1]).toMatchObject({ lane: 'review-release', tier: 'smart', heavy: 'release-verify' });
    expect(p.events().filter((e) => e.kind === 'dispatch').map((e) => e.engine)).toEqual(['omp', 'omp']);
  });
  // V5-04 #336
  it('worktree isolation: the launch cwd of the payload is recorded as the dispatch worktree (realpath), the project otherwise', () => {
    const p = project();
    const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-inst-wt-')); tmp.push(wt);
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js', { payload: { cwd: wt } });
    p.agent('d2', 'Edit src/b.js');
    const [d1, d2] = p.dispatches();
    expect(d1.worktree).toBe(fs.realpathSync(wt));
    expect(d2.worktree).toBe(fs.realpathSync(p.root));
  });
  // V5-04 #359
  it('shared contracts and integration order: a same-file writer is denied through the installed hook and admitted after the owner ends', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    expect(p.agent('d1', 'Edit src/shared.js').verdict).toBeNull();
    const r = p.agent('d2', 'Fix src/shared.js');
    expect(r.verdict).toEqual({ hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: expect.stringContaining('File src/shared.js is being written by running dispatch d1') });
    expect(r.stderr).toContain('BLOCKED: File src/shared.js');
    expect(p.endOf('d2')).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'd1', file: 'src/shared.js' });
    p.done('d1');
    expect(p.endOf('d1').status).toBe('completed');
    expect(p.agent('d3', 'Update src/shared.js').verdict).toBeNull();
  });
});

describe('the real journal schema and entry points', { timeout: 60000 }, () => {
  // V5-12 #49
  it('baseline identity: hook and CLI writers append to one events.jsonl with v1 records and a contiguous seq', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js');
    expect(p.cli('dispatch', 'start', 'c1', 'edit src/b.js', '--files', 'src/b.js').code).toBe(0);
    const ev = p.events();
    const mid = path.basename(p.missionDir());
    expect(ev.map((e) => e.seq)).toEqual(ev.map((_, i) => i + 1));
    for (const e of ev) {
      expect(e).toMatchObject({ v: 1, missionId: mid });
      expect(e.id).toMatch(/^[0-9a-f]{40}$/);
    }
    expect(ev.filter((e) => e.kind === 'dispatch').map((e) => [e.data.toolUseId, e.engine])).toEqual([['d1', 'claude'], ['c1', 'codex']]);
  });
  // V5-12 #80
  it('representative workflow and critical path: hook capture, CLI dispatch, verify and close-check gate closure by exit code', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    expect(p.cli('dispatch', 'start', 'c1', 'edit src/report.js').code).toBe(0);
    expect(p.cli('dispatch', 'end', 'c1').out).toContain('dispatch c1 completed');
    const before = p.cli('close-check');
    expect(before.code).toBe(1);
    expect(before.out).toContain('not-closable (0/1');
    expect(p.cli('verify', 'all', 'test', 'tests/report.test.js').out).toContain('verified AC-1 by test tests/report.test.js');
    const after = p.cli('close-check');
    expect(after.code).toBe(0);
    expect(after.out).toContain('closable (1/1 requirement(s) satisfied)');
  });
  // V5-12 #110
  it('test-suite and memory feedback: a full-suite assignment is classified heavy and its host failure is aggregated by schedule-report', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'run the full test suite');
    expect(p.dispatches()[0].heavy).toBe('test-suite');
    p.done('d1', 'PostToolUseFailure');
    expect(p.endOf('d1').status).toBe('failed');
    expect(p.cli('schedule-report').out).toContain('heavy: 1 admitted, 0 denied');
    expect(p.cli('schedule-report', '--evidence').out).toMatch(/d1 lane=\S+ tier=\S+ heavy=test-suite .* outcome=failed/);
  });
  // V5-13 #80
  it('characterize behavior and parity: the Claude hook and the Codex CLI record the same file-conflict denial', () => {
    const a = project();
    a.prompt('Add a CSV export to src/report.js.');
    a.agent('d1', 'Edit src/a.js');
    a.agent('d2', 'Fix src/a.js');
    const b = project();
    b.cli('capture', 'Add a CSV export to src/report.js.');
    b.cli('dispatch', 'start', 'd1', 'Edit src/a.js');
    const r = b.cli('dispatch', 'start', 'd2', 'Fix src/a.js');
    expect(r.code).toBe(1);
    expect(r.out).toContain('dispatch d2 REFUSED - File src/a.js is being written by running dispatch d1');
    const pick = (d) => ({ status: d.status, reason: d.reason, owner: d.owner, file: d.file });
    expect(pick(b.endOf('d2'))).toEqual(pick(a.endOf('d2')));
    expect(pick(a.endOf('d2'))).toEqual({ status: 'killed', reason: 'file-conflict', owner: 'd1', file: 'src/a.js' });
  });
  // V5-13 #110
  it('managed retirement and migration: mission.enabled false makes the installed hook record nothing; re-enabling records again', () => {
    const p = project({ mission: { enabled: false } });
    p.prompt('Add a CSV export to src/report.js.');
    expect(p.agent('d1', 'Edit src/a.js').verdict).toBeNull();
    expect(fs.existsSync(path.join(p.root, '.ukit', 'storage', 'mission'))).toBe(false);
    fs.writeFileSync(path.join(p.root, '.ukit', 'storage', 'config.json'), JSON.stringify({ mission: { enabled: true } }));
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js');
    expect(p.dispatches().map((d) => d.toolUseId)).toEqual(['d1']);
  });
  // V5-13 #232
  it('final Lean acceptance: close-check --json reports per-requirement audit and only closes when every requirement is verified', () => {
    const p = project();
    p.cli('capture', 'Add a CSV export to src/report.js.');
    p.cli('capture', 'Also add a PDF export to src/pdf.js.');
    p.cli('verify', 'AC-1', 'test', 'tests/report.test.js');
    const r = p.cli('close-check', '--json');
    expect(r.code).toBe(1);
    const rep = JSON.parse(r.out.slice(r.out.indexOf('{')));
    expect(rep).toMatchObject({ verdict: 'not-closable', requirements: { total: 2, satisfied: 1 }, unverified: [{ id: 'R-2', reason: 'unverified-ac' }] });
    expect(rep.audit.map((a) => [a.id, a.outcome])).toEqual([['R-1', 'satisfied'], ['R-2', 'unverified']]);
    expect(rep.audit[0].results[0]).toMatchObject({ acId: 'AC-1', kind: 'test', ref: 'tests/report.test.js' });
  });
  // V5-04 #49
  it('effective concurrency: orchestration.maxConcurrentSubagents in the installed config bounds admission through the hook', () => {
    const p = project({ orchestration: { maxConcurrentSubagents: 1 } });
    p.prompt('Add a CSV export to src/report.js.');
    expect(p.agent('d1', 'Edit src/a.js').verdict).toBeNull();
    const r = p.agent('d2', 'Edit src/b.js');
    expect(r.verdict.permissionDecisionReason).toBe('1 subagents already running for this task; wait for one to finish or run it inline.');
    expect(p.dispatches()[0]).toMatchObject({ cap: 1, capBound: 'config' });
    expect(p.endOf('d2')).toMatchObject({ status: 'killed' });
  });
  // V5-04 #80
  it('replay-safe slot accounting: a replayed PreToolUse with the same tool_use_id is recorded once and takes one slot', () => {
    const p = project({ orchestration: { maxConcurrentSubagents: 2 } });
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js');
    expect(p.agent('d1', 'Edit src/a.js').verdict).toBeNull();
    expect(p.dispatches().filter((d) => d.toolUseId === 'd1')).toHaveLength(1);
    expect(p.agent('d2', 'Edit src/b.js').verdict).toBeNull();
    expect(p.agent('d3', 'Edit src/c.js').verdict.permissionDecisionReason).toContain('2 subagents already running');
  });
  // V5-04 #110
  it('roles, lanes and assignment packets: the Claude payload records subagent type, model, lane, tier and the task binding', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Review the diff and give a verdict on release readiness: run release:verify', { input: { subagent_type: 'code-reviewer', model: 'opus' } });
    expect(p.dispatches()[0]).toMatchObject({ subagentType: 'code-reviewer', model: 'opus', lane: 'review-release', tier: 'smart', taskId: 'T-1', host: 'claude' });
  });
});

describe('scoped fixtures for mutation, failure injection and recovery', { timeout: 60000 }, () => {
  // V5-12 #249
  it('released comparator and workloads: a truncated journal tail does not stop the next installed-hook dispatch', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    fs.appendFileSync(path.join(p.missionDir(), 'events.jsonl'), '{"kind":"dispatch","da');
    expect(p.agent('d1', 'Edit src/a.js').verdict).toBeNull();
    expect(p.dispatches().map((d) => d.toolUseId)).toEqual(['d1']);
    expect(p.cli('status').out).toContain('mission ready: T-1');
  });
  // V5-12 #272
  it('dependency graph and lifecycle spans: corrupt graph and goal caches are rebuilt from the journal and conflicts still hold', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js');
    fs.writeFileSync(path.join(p.missionDir(), 'graph.json'), 'garbage');
    fs.writeFileSync(path.join(p.missionDir(), 'goal-fold.json'), 'garbage');
    expect(p.agent('d2', 'Fix src/a.js').verdict.permissionDecisionReason).toContain('running dispatch d1');
    expect(p.dispatches().find((d) => d.toolUseId === 'd2').taskId).toBe('T-1');
  });
  // V5-04 #295
  it('dependency graph and ready queue: after a corrupt graph.json the CLI still derives the ready queue from events', () => {
    const p = project();
    p.cli('capture', 'Add a CSV export to src/report.js.');
    p.cli('capture', 'Also add a PDF export to src/pdf.js.');
    fs.writeFileSync(path.join(p.missionDir(), 'graph.json'), '{"not":"a graph"');
    const out = p.cli('status').out;
    expect(out).toContain('2 requirement(s), 2 task(s), 2 AC(s)');
    expect(out).toMatch(/mission ready: T-1 .*; T-2 /);
  });
  // V5-04 #318
  it('Director routing and bounded handoff: an owner STOP prompt denies new dispatches (hook) and the guard (CLI); a new request resumes each', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js');
    const stop = p.prompt('STOP');
    expect(stop.stdout).toContain('[owner STOP] state saved');
    expect(stop.stdout).toContain('d1 (d1)');
    expect(p.agent('d2', 'Edit src/b.js').verdict.permissionDecisionReason).toContain('Owner STOP is in effect');
    p.prompt('ok, resume the export work');
    expect(p.agent('d3', 'Edit src/c.js').verdict).toBeNull();
    // The Codex session (no hooks) captures its own STOP through the CLI; the guard refuses until a new request.
    expect(p.cli('guard', 'git', 'push', 'origin', 'main').code).toBe(0);
    p.cli('capture', 'STOP');
    const g = p.cli('guard', 'git', 'push', 'origin', 'main');
    expect(g.code).toBe(1);
    expect(g.out).toContain('REFUSED - owner STOP');
    p.cli('capture', 'ok, resume the export work');
    expect(p.cli('guard', 'git', 'push', 'origin', 'main').code).toBe(0);
  });
});

describe('discriminating conditions', { timeout: 60000 }, () => {
  // V5-12 #256
  it('baseline identity: verifying one of two requirements stays not-closable; only the second verification closes', () => {
    const p = project();
    p.cli('capture', 'Add a CSV export to src/report.js.');
    p.cli('capture', 'Also add a PDF export to src/pdf.js.');
    p.cli('verify', 'AC-1', 'test', 'tests/report.test.js');
    const half = p.cli('close-check');
    expect([half.code, half.out.includes('not-closable (1/2'), half.out.includes('R-2: no verified AC evidence')]).toEqual([1, true, true]);
    p.cli('verify', 'AC-2', 'test', 'tests/pdf.test.js');
    expect(p.cli('close-check').code).toBe(0);
  });
  // V5-12 #279
  it('representative workflow: disjoint files overlap, the same file is serialized, and it is free again after the owner ends', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    const res = [p.agent('d1', 'Edit src/a.js'), p.agent('d2', 'Edit src/b.js'), p.agent('d3', 'Edit src/a.js')].map((r) => r.verdict?.permissionDecision ?? 'allow');
    expect(res).toEqual(['allow', 'allow', 'deny']);
    p.done('d1');
    expect(p.agent('d4', 'Edit src/a.js').verdict).toBeNull();
    expect(p.cli('schedule-report', '--evidence').out).toContain('peak concurrency 2');
  });
  // V5-12 #408
  it('proof parity and final delivery time: publish is refused through the CLI until every gate has passing evidence', () => {
    const p = project();
    p.cli('capture', 'Ship the export.');
    const pf = path.join(p.root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: ['test', 'parity'] }));
    p.cli('plan', 'set', pf);
    p.cli('plan', 'candidate', 'cand-1', '1.0.0');
    p.cli('plan', 'evidence', 'test', 'test.json');
    p.cli('plan', 'evidence', 'parity', 'parity.json', '--fail');
    const g = p.cli('guard', 'npm', 'publish');
    expect([g.code, g.out.includes('missing: parity')]).toEqual([1, true]);
    p.cli('plan', 'evidence', 'parity', 'parity2.json');
    expect(p.cli('guard', 'npm', 'publish').code).toBe(0);
  });
});

describe('material input or capability variation covered by the contract', { timeout: 60000 }, () => {
  // V5-12 #419
  it('integrated candidate, release gate and consumer steps: adding a consumer gate changes the publish decision for the same evidence', () => {
    const run = (gates) => {
      const p = project();
      p.cli('capture', 'Ship the export.');
      const pf = path.join(p.root, 'plan.json');
      fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: gates }));
      p.cli('plan', 'set', pf);
      p.cli('plan', 'candidate', 'cand-1', '1.0.0');
      p.cli('plan', 'evidence', 'test', 'test.json');
      return p.cli('guard', 'npm', 'publish');
    };
    expect(run(['test']).code).toBe(0);
    const g = run(['test', 'consumer-install']);
    expect(g.code).toBe(1);
    expect(g.out).toContain('missing: consumer-install');
  });
  // V5-04 #373
  it('actual subprocess pressure: heavyJobCap 1 denies a second heavy job that heavyJobCap 2 admits', () => {
    const run = (heavyJobCap) => {
      const p = project({ orchestration: { heavyJobCap } });
      p.prompt('Add a CSV export to src/report.js.');
      p.agent('h1', 'run the full test suite');
      return p.agent('h2', 'run yarn build').verdict;
    };
    expect(run(1).permissionDecisionReason).toContain('1 heavy job(s) already running (heavyJobCap 1, owner dispatch h1)');
    expect(run(2)).toBeNull();
  });
  // V5-04 #396
  it('supported runner and aggregation: a codex host limit bounds the Codex CLI while the Claude hook keeps the task cap', () => {
    const cfg = { orchestration: { hostSubagentLimits: { codex: 1 } } };
    const c = project(cfg);
    c.cli('capture', 'Add a CSV export to src/report.js.');
    c.cli('dispatch', 'start', 'x1', 'edit src/a.js');
    const r = c.cli('dispatch', 'start', 'x2', 'edit src/b.js');
    expect(r.code).toBe(1);
    expect(r.out).toContain('1 subagents already running for this task (codex host limit)');
    expect(c.dispatches()[0]).toMatchObject({ cap: 1, capBound: 'host:codex', host: 'codex' });
    const h = project(cfg);
    h.prompt('Add a CSV export to src/report.js.');
    h.agent('y1', 'Edit src/a.js');
    expect(h.agent('y2', 'Edit src/b.js').verdict).toBeNull();
    expect(h.dispatches()[1]).toMatchObject({ cap: 8, capBound: 'max', host: 'claude' });
  });
});

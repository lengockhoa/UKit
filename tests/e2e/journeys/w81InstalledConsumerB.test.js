// V5-04 / V5-12 / V5-13 wave 8: installed-consumer evidence (part B); harness and rationale in w81ConsumerHarness.js.
/* eslint-disable no-unused-vars */
import { describe, it, expect } from 'vitest';
import { useInstalledConsumer, consumer, PKG_VERSION, MISSION_REL, sha, treeHashes, ROOT, ukit, readSettings, TIMEOUT, fs, path, crypto, spawnSync, pathToFileURL } from './w81ConsumerHarness.js';

useInstalledConsumer();

describe('following the operation from the installed entry point to its owner', { timeout: TIMEOUT }, () => {
  // V5-04 #48
  it('canonical worker launcher and host limits: omp host limit from the installed config is applied by the installed omp bridge', async () => {
    const c = consumer({ hostSubagentLimits: { omp: 2 } });
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    expect((await b.task('o1', ['Edit src/x.js', 'Edit src/y.js'])).block).toBe(false);
    const r = await b.task('o2', ['Edit src/z.js']);
    expect(r).toMatchObject({ block: true, reason: expect.stringContaining('2 subagents already running for this task (cap 2)') });
    expect(c.dispatches().slice(0, 2).map((d) => [d.toolUseId, d.engine, d.cap, d.capBound])).toEqual([['o1:0', 'omp', 2, 'host:omp'], ['o1:1', 'omp', 2, 'host:omp']]);
  });
  // V5-04 #109
  it('Director routing and bounded handoff: an omp task batch is routed per assignment through the installed hook chain', async () => {
    const c = consumer();
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    const r = await b.task('o1', ['Edit src/x.js', 'run release:verify']);
    expect(r.block).toBe(false);
    expect(r.invoked).toContain('mission-capture.mjs');
    expect(c.dispatches().map((d) => [d.toolUseId, d.lane, d.tier])).toEqual([['o1:0', 'shared-edit', 'code'], ['o1:1', 'review-release', 'smart']]);
  });
  // V5-04 #170
  it('actual subprocess pressure: a background yarn test shell from the installed Bash hook blocks a heavy dispatch', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('w0', 'Edit src/z.js');
    c.hook('PostToolUse', 'Bash', { tool_use_id: 'b1', tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { backgroundTaskId: 'bg1' } });
    expect(c.agent('h1', 'run the full test suite').deny).toContain('owner dispatch job:bg1');
    expect(c.agent('w1', 'Edit src/a.js').deny).toBeNull();
  });
  // V5-12 #48
  it('released comparator and exact workloads: the Codex CLI dispatch is owned by the same goal module as the hook (one goal, both engines)', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    expect(c.cli('dispatch', 'start', 'c1', 'edit src/b.js').code).toBe(0);
    const ds = c.dispatches();
    expect(ds.map((d) => [d.toolUseId, d.engine, d.sessionKey])).toEqual([['d1', 'claude', 's1'], ['c1', 'codex', 'codex']]);
    expect(ds.every((d) => /^G-[0-9a-f]{10}$/.test(d.goalId))).toBe(true);
  });
  // V5-12 #79
  it('real dependency graph and lifecycle spans: the installed prompt hook builds the graph the CLI status reads', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    const kinds = c.events().map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(['prompt', 'req.add', 'task.add', 'ac.add']));
    const st = c.cli('status').out;
    expect(st).toContain('1 requirement(s), 1 task(s), 1 AC(s)');
    expect(st).toMatch(/mission ready: T-1 Add a CSV export/);
  });
  // V5-12 #140
  it('normal source edit and scoped verification: CLI verify binds file hashes and a later edit makes close-check stale', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    fs.mkdirSync(path.join(c.root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(c.root, 'src/report.js'), 'export const csv = 1;\n');
    expect(c.cli('verify', 'all', 'test', 'true # tests/report.test.js', '--run', '--files', 'src/report.js').code).toBe(0);
    expect(c.cli('close-check').code).toBe(0);
    fs.writeFileSync(path.join(c.root, 'src/report.js'), 'export const csv = 2;\n');
    const r = c.cli('close-check');
    expect(r.code).toBe(1);
    expect(r.out).toContain('stale evidence (src/report.js)');
  });
  // V5-12 #231
  it('observed bottleneck and scoped decision: schedule-report names the denial reason recorded by the installed hook', () => {
    const c = consumer({ maxConcurrentSubagents: 1 });
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    c.agent('d2', 'Edit src/b.js');
    const ev = JSON.parse(c.cli('schedule-report', '--json').out);
    expect(ev.denied).toEqual({ total: 1, byReason: { 'over-cap': 1 } });
  });
  // V5-13 #79
  it('canonical operation inputs, results and effects: the CLI dispatch record carries host, worktree, files and task revision', () => {
    const c = consumer();
    c.cli('capture', 'Add a CSV export to src/report.js.');
    const r = c.cli('dispatch', 'start', 'c1', 'edit src/report.js', '--task', 'T-1', '--files', 'src/report.js');
    expect(r.out).toContain('[mission] T-1 r1 applicable requirement excerpts (exact source text)');
    expect(c.dispatches()[0]).toMatchObject({ toolUseId: 'c1', host: 'codex', worktree: fs.realpathSync(c.root), files: ['src/report.js'], taskId: 'T-1', taskRevision: 1 });
  });
  // V5-13 #140
  it('existing regression suites: the installed Codex AGENTS.md names the mission commands the CLI actually accepts', () => {
    const c = consumer();
    const agents = fs.readFileSync(path.join(c.root, 'AGENTS.md'), 'utf8');
    for (const cmd of ['capture', 'restore', 'verify', 'close-check', 'dispatch start', 'guard']) expect(agents).toContain(`ukit mission ${cmd}`);
    expect(c.cli('capture', 'Add a CSV export to src/report.js.').code).toBe(0);
    expect(c.cli('restore').code).toBe(0);
    expect(c.cli('close-check').code).toBe(1);
    expect(c.cli('guard', 'git', 'push', 'origin', 'main').code).toBe(0);
  });
  // V5-13 #231
  it('repository changes and proof: CLI verify records the git candidate head of the consumer repository', () => {
    const c = consumer();
    const git = (...a) => spawnSync('git', a, { cwd: c.root, encoding: 'utf8' });
    git('init', '-q'); git('add', '-A'); git('-c', 'user.email=a@example.invalid', '-c', 'user.name=a', 'commit', '-qm', 'seed');
    const head = git('rev-parse', 'HEAD').stdout.trim();
    c.cli('capture', 'Add a CSV export to src/report.js.');
    c.cli('verify', 'all', 'test', 'true # tests/report.test.js', '--run');
    const up = c.events().find((e) => e.kind === 'ac.update' && e.data.evidence);
    expect(up.data.evidence.candidate.head).toBe(head);
  });
});

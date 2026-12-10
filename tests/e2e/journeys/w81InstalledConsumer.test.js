// V5-04 / V5-12 / V5-13 wave 8: installed-consumer evidence. One real `ukit install --tools=claude,codex,omp` into a
// throwaway project with an isolated HOME (golden, cloned per case). Every case drives the operation through the entry
// point a consumer actually uses: the hook commands taken verbatim from the installed .claude/settings.json (Claude Code),
// the installed omp bridge .omp/hooks/pre/ukit-bridge.js with a real pi.exec (omp), and `bin/ukit mission` (Codex).
// Artifact identity: the installed mission runtime is byte-identical to template_project and the CLI reports the package
// version, so a result here is evidence about the shipped code, not about a source-only fixture.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { ROOT, cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, readSettings, TIMEOUT } from './_harness.js';

let golden;
beforeAll(() => { golden = installGolden('claude,codex,omp'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(() => cleanupAll());

const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const MISSION_REL = '.claude/ukit/runtime/mission';

function consumer(orchestration = null) {
  const s = cloneSandbox(golden);
  const cfgFile = path.join(s.project, '.ukit/storage/config.json');
  const setConfig = (fn) => { const c = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); fn(c); fs.writeFileSync(cfgFile, JSON.stringify(c, null, 2)); };
  if (orchestration) setConfig((c) => { c.orchestration = { ...c.orchestration, ...orchestration }; });
  const settings = readSettings(s);
  // Every installed hook group whose matcher selects this tool, in settings order (as Claude Code runs them).
  const commands = (ev, tool) => (settings.hooks[ev] || [])
    .filter((m) => !m.matcher || (tool && new RegExp(`^(?:${m.matcher})$`).test(tool)))
    .flatMap((m) => m.hooks.map((h) => h.command));
  const hook = (ev, tool, payload) => {
    let out = '';
    for (const c of commands(ev, tool)) {
      const r = spawnSync('sh', ['-c', c], { cwd: s.project, env: { ...s.env, CLAUDE_PROJECT_DIR: s.project }, input: JSON.stringify({ session_id: 's1', hook_event_name: ev, tool_name: tool, ...payload }), encoding: 'utf8', timeout: TIMEOUT });
      out += r.stdout || '';
    }
    const line = out.split('\n').find((l) => l.includes('"permissionDecision":"deny"'));
    return { out, deny: line ? JSON.parse(line).hookSpecificOutput.permissionDecisionReason : null };
  };
  const prompt = (text) => hook('UserPromptSubmit', undefined, { prompt: text });
  const agent = (id, text) => hook('PreToolUse', 'Agent', { tool_use_id: id, tool_input: { description: id, prompt: text } });
  const done = (id, ev = 'PostToolUse') => hook(ev, 'Agent', { tool_use_id: id, tool_input: {}, tool_response: { status: 'completed' } });
  const cli = (...argv) => { const r = ukit(s, ['mission', ...argv]); return { code: r.status, out: r.out }; };
  const missionDir = () => { const d = path.join(s.project, '.ukit/storage/mission'); return path.join(d, fs.readdirSync(d).find((n) => n.startsWith('M-'))); };
  const events = () => fs.readFileSync(path.join(missionDir(), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const dispatches = () => events().filter((e) => e.kind === 'dispatch').map((e) => ({ ...e.data, engine: e.engine, sessionKey: e.sessionKey }));
  const endOf = (id) => events().find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data;
  let bridge = null;
  const omp = async () => {
    if (!bridge) {
      const mod = await import(`${pathToFileURL(path.join(s.project, '.omp/hooks/pre/ukit-bridge.js')).href}?v=${crypto.randomUUID()}`);
      const exec = promisify(execFile);
      const pi = {
        exec: async (cmd, args, options) => {
          try { const r = await exec(cmd, args, { ...options, env: { ...s.env, CLAUDE_PROJECT_DIR: s.project }, maxBuffer: 8 << 20 }); return { code: 0, ...r }; } catch (e) { return { code: e.code || 1, stdout: e.stdout || '', stderr: e.stderr || String(e) }; }
        },
        sendMessage: () => {},
        logger: { warn: () => {} },
      };
      const o = { projectRoot: s.project, context: { cwd: s.project, sessionManager: { getSessionId: () => 'omp-s1' } } };
      bridge = {
        prompt: (text) => mod.runBeforeAgentStart(pi, { prompt: text }, o),
        task: (id, tasks) => mod.runToolCall(pi, { toolName: 'task', toolCallId: id, input: { tasks: tasks.map((t) => ({ agent: 'task', task: t })) } }, o),
        result: (id, tasks, isError = false) => mod.runToolResult(pi, { toolName: 'task', toolCallId: id, input: { tasks: tasks.map((t) => ({ agent: 'task', task: t })) }, isError, content: [{ type: 'text', text: 'done' }] }, o),
      };
    }
    return bridge;
  };
  return { s, root: s.project, setConfig, settings, hook, prompt, agent, done, cli, missionDir, events, dispatches, endOf, omp };
}

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function treeHashes(dir) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[path.relative(dir, p)] = sha(p); } };
  walk(dir);
  return out;
}

describe('caller resolution and artifact version of the installed consumer', { timeout: TIMEOUT }, () => {
  // V5-04 #445
  it('edited source and packaged managed artifacts reach the same implementation: installed mission runtime equals template_project file by file', () => {
    const c = consumer();
    const src = treeHashes(path.join(ROOT, 'template_project', MISSION_REL));
    const inst = treeHashes(path.join(c.root, MISSION_REL));
    expect(Object.keys(src).length).toBeGreaterThan(20);
    expect(inst).toEqual(src);
    expect(sha(path.join(c.root, '.omp/hooks/pre/ukit-bridge.js'))).toBe(sha(path.join(ROOT, 'template_project/.omp/hooks/pre/ukit-bridge.js')));
    expect(sha(path.join(c.root, '.claude/hooks/mission-capture.mjs'))).toBe(sha(path.join(ROOT, 'template_project/.claude/hooks/mission-capture.mjs')));
  });
  // V5-04 #371
  it('free capacity does not launch ineligible heavy jobs: the installed PreToolUse Agent chain ends in mission-capture and enforces heavyJobCap', () => {
    const c = consumer();
    const agentGroup = c.settings.hooks.PreToolUse.find((m) => m.matcher && m.matcher !== '.*' && new RegExp(`^(?:${m.matcher})$`).test('Agent'));
    expect(agentGroup.hooks[0].command).toMatch(/hook-chain-runner\.mjs" --emit-verdict - .*mission-capture\.mjs":8$/);
    expect(JSON.parse(fs.readFileSync(path.join(c.root, '.ukit/storage/config.json'), 'utf8')).version).toBe(PKG_VERSION);
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('h1', 'run the full test suite').deny).toBeNull();
    expect(c.agent('h2', 'run yarn build').deny).toContain('1 heavy job(s) already running (heavyJobCap 1, owner dispatch h1)');
    expect(c.agent('w1', 'Edit src/a.js').deny).toBeNull();
    expect(c.dispatches().map((d) => [d.toolUseId, d.heavy || null, d.heavyCap])).toEqual([['h1', 'test-suite', 1], ['h2', 'build', 1], ['w1', null, 1]]);
  });
  // V5-04 #348
  it('one canonical shared update then dependent work: the installed Claude chain serializes a shared file and frees it on completion', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('d1', 'Edit src/shared.js').deny).toBeNull();
    expect(c.agent('d2', 'Fix src/shared.js').deny).toContain('File src/shared.js is being written by running dispatch d1');
    c.done('d1');
    expect(c.agent('d3', 'Update src/shared.js to use the new export').deny).toBeNull();
    expect(c.endOf('d2')).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'd1' });
    expect(c.endOf('d1').status).toBe('completed');
  });
  // V5-04 #394
  it('equivalent required cases and reliable failure: a host failure ends through PostToolUseFailure of the installed settings', () => {
    const c = consumer();
    expect(c.settings.hooks.PostToolUseFailure.flatMap((m) => m.hooks.map((h) => h.command)).join(' ')).toContain('mission-capture.mjs');
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'run the full test suite');
    c.done('d1', 'PostToolUseFailure');
    expect(c.endOf('d1').status).toBe('failed');
    expect(c.agent('d2', 'run yarn build').deny).toBeNull();
    expect(c.cli('schedule-report').out).toContain('heavy: 2 admitted, 0 denied');
  });
  // V5-04 #417
  it('stale scheduling cannot overcount: a replayed installed PreToolUse is one dispatch and one slot', () => {
    const c = consumer({ maxConcurrentSubagents: 2 });
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    expect(c.agent('d2', 'Edit src/b.js').deny).toBeNull();
    expect(c.agent('d3', 'Edit src/c.js').deny).toBe('2 subagents already running for this task; wait for one to finish or run it inline.');
    expect(c.dispatches().filter((d) => d.toolUseId === 'd1')).toHaveLength(1);
  });
  // V5-04 #440
  it('actual overlap and total verified time: schedule evidence from the installed path reports the real peak and the measured duration', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    c.agent('d2', 'Edit src/b.js');
    c.done('d1');
    const ev = JSON.parse(c.cli('schedule-report', '--evidence', '--json').out);
    expect(ev).toMatchObject({ schema: 'ukit.schedule-evidence.v1', dispatches: 2, peak: { concurrency: 2 } });
    const rows = Object.fromEntries(ev.dispatchRows.map((r) => [r.toolUseId, r]));
    expect(rows.d1.outcome).toBe('completed');
    expect(Number.isFinite(rows.d1.durationMs)).toBe(true);
    expect(rows.d2).toMatchObject({ endedAt: 'UNKNOWN', durationMs: 'UNKNOWN' });
  });
  // V5-12 #394
  it('repeatable comparisons: the CLI that reads the installed journal reports the package version it ships', () => {
    const c = consumer();
    expect(ukit(c.s, ['--version']).out.trim()).toBe(`ukit ${PKG_VERSION}`);
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    const m = JSON.parse(c.cli('metrics', '--json').out);
    expect(m).toMatchObject({ missionId: path.basename(c.missionDir()), turns: 1, latency: { samples: 0, medianMs: null } });
  });
  // V5-12 #417
  it('quality and delivery scope: the installed CLI guard and the installed hook read the same mission (one events.jsonl)', () => {
    const c = consumer();
    c.prompt('Ship the export.');
    const pf = path.join(c.root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: ['test'] }));
    expect(c.cli('plan', 'set', pf).code).toBe(0);
    c.cli('plan', 'candidate', 'cand-1', '1.0.0');
    expect(c.cli('guard', 'npm', 'publish').code).toBe(1);
    c.cli('plan', 'evidence', 'test', 'test.json');
    expect(c.cli('guard', 'npm', 'publish').code).toBe(0);
    expect(fs.readdirSync(path.join(c.root, '.ukit/storage/mission')).filter((n) => n.startsWith('M-'))).toHaveLength(1);
    const kinds = c.events().map((e) => e.kind);
    expect(kinds).toContain('prompt');
    expect(kinds).toEqual(expect.arrayContaining(['plan.set', 'candidate.set', 'evidence.add']));
  });
});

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
    expect(c.cli('verify', 'all', 'test', 'tests/report.test.js', '--files', 'src/report.js').code).toBe(0);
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
    c.cli('verify', 'all', 'test', 'tests/report.test.js');
    const up = c.events().find((e) => e.kind === 'ac.update' && e.data.evidence);
    expect(up.data.evidence.candidate.head).toBe(head);
  });
});

describe('comparison with behaviour existing callers depend on', { timeout: TIMEOUT }, () => {
  // V5-04 #74
  it('replay-safe slot accounting: an admitted omp sibling of a blocked batch is rolled back and holds no slot', async () => {
    const c = consumer();
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    expect((await b.task('o1', ['run the full test suite', 'run yarn build'])).block).toBe(true);
    expect(c.endOf('o1:0')).toMatchObject({ status: 'killed' });
    expect(c.endOf('o1:1')).toMatchObject({ status: 'killed', reason: 'heavy-cap', owner: 'o1:0' });
    expect((await b.task('o2', ['run yarn build'])).block).toBe(false);
  });
  // V5-04 #135
  it('worktree isolation: the Claude payload cwd and the CLI cwd are recorded as the worktree of each dispatch', () => {
    const c = consumer();
    const wt = path.join(c.s.base, 'wt-a'); fs.mkdirSync(wt);
    c.prompt('Add a CSV export to src/report.js.');
    c.hook('PreToolUse', 'Agent', { tool_use_id: 'd1', cwd: wt, tool_input: { prompt: 'Edit src/a.js' } });
    c.cli('dispatch', 'start', 'c1', 'edit src/b.js');
    const [d1, c1] = c.dispatches();
    expect(d1.worktree).toBe(fs.realpathSync(wt));
    expect(c1.worktree).toBe(fs.realpathSync(c.root));
  });
  // V5-04 #196
  it('sequential batching and aggregate proof: an omp tool failure ends every assignment as failed and frees the host cap', async () => {
    const c = consumer({ hostSubagentLimits: { omp: 1 } });
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.task('o1', ['Edit src/a.js']);
    expect((await b.task('o2', ['Edit src/b.js'])).block).toBe(true);
    await b.result('o1', ['Edit src/a.js'], true);
    expect(c.endOf('o1:0').status).toBe('failed');
    expect((await b.task('o3', ['Edit src/b.js'])).block).toBe(false);
  });
  // V5-12 #74
  it('representative workflow: the Claude hook and the omp bridge give the same file-conflict denial text', async () => {
    const a = consumer();
    a.prompt('Add a CSV export to src/report.js.');
    a.agent('d1', 'Edit src/a.js');
    const claude = a.agent('d2', 'Fix src/a.js').deny;
    const c = consumer();
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.task('d1', ['Edit src/a.js']);
    const omp = (await b.task('d2', ['Fix src/a.js'])).reason;
    expect(claude.replace('d1', 'X')).toBe(omp.replace('d1:0', 'X'));
  });
  // V5-12 #135
  it('developer feedback loops: an owner STOP blocks the omp bridge and a new request releases it', async () => {
    const c = consumer();
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.prompt('STOP');
    expect((await b.task('o1', ['Edit src/z.js'])).reason).toContain('Owner STOP is in effect');
    await b.prompt('ok, resume the export work');
    expect((await b.task('o2', ['Edit src/z.js'])).block).toBe(false);
  });
  // V5-13 #74
  it('characterize behavior and parity: mission.enabled false makes both the hook and the CLI record nothing, and the CLI says so', () => {
    const c = consumer();
    c.setConfig((cfg) => { cfg.mission = { ...cfg.mission, enabled: false }; });
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    const r = c.cli('capture', 'Add a CSV export to src/report.js.');
    expect(r.out).toContain('recording disabled (mission.enabled false');
    expect(r.out).not.toContain('prompt captured');
    expect(fs.existsSync(path.join(c.root, '.ukit/storage/mission'))).toBe(false);
  });
  // V5-13 #135
  it('test portfolio audit: config cap changes take effect on the next installed dispatch without reinstall', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    c.agent('d2', 'Edit src/b.js');
    expect(c.agent('d3', 'Edit src/c.js').deny).toBeNull();
    c.setConfig((cfg) => { cfg.orchestration.maxConcurrentSubagents = 3; });
    expect(c.agent('d4', 'Edit src/d.js').deny).toContain('3 subagents already running');
  });
  // V5-13 #196
  it('generated and packaged fidelity: the Codex skills mirror of the install points at the canonical Claude skills', () => {
    const c = consumer();
    const link = path.join(c.root, '.codex/skills');
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(link)).toBe(fs.realpathSync(path.join(c.root, '.claude/skills')));
  });
});

describe('valid prior state, installed contents and coverage', { timeout: TIMEOUT }, () => {
  // V5-04 #444
  it('valid prior state: re-running ukit install keeps the existing mission journal and the user orchestration caps', () => {
    const c = consumer({ maxConcurrentSubagents: 3, heavyJobCap: 2 });
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    const before = sha(path.join(c.missionDir(), 'events.jsonl'));
    const r = ukit(c.s, ['install', '--tools=claude,codex,omp']);
    expect(r.status).toBe(0);
    expect(sha(path.join(c.missionDir(), 'events.jsonl'))).toBe(before);
    const cfg = JSON.parse(fs.readFileSync(path.join(c.root, '.ukit/storage/config.json'), 'utf8'));
    expect([cfg.orchestration.maxConcurrentSubagents, cfg.orchestration.heavyJobCap]).toEqual([3, 2]);
    expect(c.agent('d2', 'Edit src/b.js').deny).toBeNull();
    expect(c.dispatches().map((d) => d.toolUseId)).toEqual(['d1', 'd2']);
  });
  // V5-12 #444
  it('valid prior state: a mission recorded before reinstall is restored by the reinstalled CLI', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    expect(ukit(c.s, ['install', '--tools=claude,codex,omp']).status).toBe(0);
    expect(c.cli('status').out).toMatch(/mission ready: T-1 Add a CSV export/);
  });
  // V5-13 #444
  it('valid prior state: a locally modified runtime file is restored to the package copy on reinstall', () => {
    const c = consumer();
    const f = path.join(c.root, MISSION_REL, 'schedule.mjs');
    fs.appendFileSync(f, '\n// local edit\n');
    expect(ukit(c.s, ['install', '--tools=claude,codex,omp']).status).toBe(0);
    expect(sha(f)).toBe(sha(path.join(ROOT, 'template_project', MISSION_REL, 'schedule.mjs')));
  });
  // V5-13 #185
  it('installed contents: claude, codex and omp entry points exist and settings wire mission-capture for every event it handles', () => {
    const c = consumer();
    for (const f of ['.claude/settings.json', '.claude/hooks/mission-capture.mjs', '.claude/ukit/runtime/hook-chain-runner.mjs', '.omp/hooks/pre/ukit-bridge.js', 'AGENTS.md']) expect(fs.existsSync(path.join(c.root, f))).toBe(true);
    const wired = Object.entries(c.settings.hooks).filter(([, groups]) => groups.some((m) => m.hooks.some((h) => h.command.includes('mission-capture.mjs')))).map(([ev]) => ev);
    expect(wired).toEqual(expect.arrayContaining(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'UserPromptSubmit', 'Notification', 'SessionEnd']));
  });
  // V5-13 #365
  it('correct binding in installed packages: settings invoke the project-local runner through CLAUDE_PROJECT_DIR, not the package path', () => {
    const c = consumer();
    const cmds = Object.values(c.settings.hooks).flat().flatMap((m) => m.hooks.map((h) => h.command)).filter((x) => x.includes('mission-capture'));
    expect(cmds.length).toBeGreaterThan(3);
    for (const cmd of cmds) {
      expect(cmd).toContain('"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs"');
      expect(cmd).not.toContain(ROOT);
    }
  });
  // V5-04 #455
  it('installed versus fixture: the result comes from the installed copy; removing it disables the hook path', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    fs.rmSync(path.join(c.root, MISSION_REL), { recursive: true, force: true });
    c.agent('d2', 'Edit src/b.js');
    expect(c.dispatches().map((d) => d.toolUseId)).toEqual(['d1']);
  });
  // V5-12 #455
  it('installed versus source-only: without an installed runtime the CLI falls back to the package runtime and still records', () => {
    const c = consumer();
    fs.rmSync(path.join(c.root, MISSION_REL), { recursive: true, force: true });
    expect(c.cli('capture', 'Add a CSV export to src/report.js.').out).toContain('prompt captured');
    expect(c.cli('dispatch', 'start', 'c1', 'edit src/a.js').code).toBe(0);
    expect(c.dispatches().map((d) => [d.toolUseId, d.host])).toEqual([['c1', 'codex']]);
  });
  // V5-13 #455
  it('installed versus fixture: the hook records the consumer project, never the package checkout', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    expect(c.dispatches()[0].worktree).toBe(fs.realpathSync(c.root));
    expect(c.dispatches()[0].worktree.startsWith(fs.realpathSync(ROOT))).toBe(false);
  });
  // V5-04 #446
  it('environment, invocation, expected and observed result: schedule evidence rows hold invocation lane, files, outcome and denial', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    c.agent('d2', 'Fix src/a.js');
    const rows = JSON.parse(c.cli('schedule-report', '--evidence', '--json').out).dispatchRows;
    expect(rows.find((r) => r.toolUseId === 'd2')).toMatchObject({ lane: 'find-cause', declaredFiles: ['src/a.js'], outcome: 'denied', denial: { reason: 'file-conflict', owner: 'd1', file: 'src/a.js' } });
    expect(rows.find((r) => r.toolUseId === 'd1')).toMatchObject({ outcome: 'running-or-unrecorded-end', endedAt: 'UNKNOWN' });
  });
  // V5-12 #446
  it('terminal status: a captured delay with no end is reported UNKNOWN, an ended one is measured', () => {
    const c = consumer();
    c.cli('capture', 'Add a CSV export to src/report.js.');
    c.cli('delay', 'start', 'q1', 'quota');
    let rep = JSON.parse(c.cli('delay', 'report').out);
    expect(rep.openIntervals).toBe(1);
    c.cli('delay', 'end', 'q1');
    rep = JSON.parse(c.cli('delay', 'report').out);
    expect(rep.openIntervals).toBe(0);
    expect(Number.isFinite(rep.delayMs.byReason.quota)).toBe(true);
  });
  // V5-04 #458
  it('failure, compatibility and migration coverage: a corrupt config keeps the installed hook recording with defaults', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    fs.writeFileSync(path.join(c.root, '.ukit/storage/config.json'), 'not json');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    expect(c.agent('d2', 'Fix src/a.js').deny).toContain('running dispatch d1');
    expect(c.dispatches()[0]).toMatchObject({ cap: 8, heavyCap: 1 });
  });
  // V5-12 #458
  it('platform coverage: a codex host limit applies to the CLI only, a claude limit to the installed hook only', () => {
    const c = consumer({ hostSubagentLimits: { claude: 1 } });
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    expect(c.agent('d2', 'Edit src/b.js').deny).toBe('1 subagents already running for this task (claude host limit); wait for one to finish or run it inline.');
    expect(c.cli('dispatch', 'start', 'c1', 'edit src/c.js').code).toBe(0);
  });
  // V5-13 #458
  it('consumer coverage: the omp bridge in the installed project denies over its host limit and records the deny as over-cap', async () => {
    const c = consumer({ hostSubagentLimits: { omp: 1 } });
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.task('o1', ['Edit src/a.js']);
    expect((await b.task('o2', ['Edit src/b.js'])).block).toBe(true);
    expect(c.endOf('o2:0')).toMatchObject({ status: 'killed', reason: 'over-cap' });
  });
});

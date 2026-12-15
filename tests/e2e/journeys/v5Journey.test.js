// W1: V5 end-to-end journey over the real bin/ukit + the INSTALLED hook commands in a throwaway project.
// Claude path = installed hooks (long EN + VI masters, Goal, jobs, STOP, restore, closure); Codex path = `ukit mission` only.
// The Claude-path test verifies ACs through the installed graph runtime; the Codex path uses `ukit mission verify`.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, runInstalledHook, runNode, denied, TIMEOUT } from './_harness.js';

// One real `ukit install` per file; every case runs the real installed hooks in a clone of it.
let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

const SID = 'v5-session';
const filler = (s) => `${s} `.repeat(600);
const EN = `Please add a CSV export button to the report page.\n${filler('Background notes about the legacy reporting system and its history.')}\nAlso add pagination to the audit table.`;
const VI = `Hãy thêm nút xuất CSV vào trang báo cáo.\n${filler('Ghi chú nền về hệ thống báo cáo cũ và lịch sử của nó.')}\nNgoài ra hãy thêm phân trang cho bảng kiểm toán.`;

const hook = (s, event, matcher, payload) => runInstalledHook(s, event, matcher, { session_id: SID, ...payload });
const prompt = (s, text) => hook(s, 'UserPromptSubmit', null, { prompt: text });
const agent = (s, id) => hook(s, 'PreToolUse', 'MultiEdit|NotebookEdit|Agent|Task', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'worker', subagent_type: 'general-purpose' } });
const bashAck = (s, id, taskId) => hook(s, 'PostToolUse', 'Bash', { tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
const notify = (s, taskId) => prompt(s, `<task-notification> <task-id>${taskId}</task-id> <status>completed</status> <summary>x</summary> </task-notification>`);
const write = (s) => hook(s, 'PreToolUse', '.*', { tool_name: 'Write', tool_input: { file_path: path.join(s.project, 'x.txt'), content: 'x' } });
const mission = (s, ...a) => ukit(s, ['mission', ...a]);
// The CLI addresses the hook session's goal via --session (default session is 'codex').
const cc = (s, ...a) => ukit(s, ['mission', ...a, '--session', SID]);
const events = (s) => {
  const root = path.join(s.project, '.ukit/storage/mission');
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/events.*\.jsonl$/.test(e.name)) out.push(...fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))); } };
  if (fs.existsSync(root)) walk(root);
  return out;
};
const ofKind = (s, k) => events(s).filter((e) => e.kind === k);
// Verify every AC through the installed graph runtime (recordEvidence is the only road to 'verified').
const verifyAll = (s, mid) => runNode(s, ['--input-type=module', '-e', `
  const g = await import(${JSON.stringify(path.join(s.project, '.claude/ukit/runtime/mission/graph.mjs'))});
  const graph = await g.loadGraph({ projectRoot: ${JSON.stringify(s.project)}, missionId: ${JSON.stringify(mid)} });
  for (const ac of Object.values(graph.state.acs)) graph.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#e2e' });
  await g.persistGraph(graph, { projectRoot: ${JSON.stringify(s.project)}, missionId: ${JSON.stringify(mid)} });
  console.log('verified');`]);

describe('V5 journey: Claude Code path (installed hooks)', () => {
  it('long EN and VI masters keep their tail requirements (both requirements, same mission)', () => {
    const s = cloneSandbox(golden);
    expect(prompt(s, EN).status).toBe(0);
    expect(prompt(s, VI).status).toBe(0);
    const r = JSON.parse(cc(s, 'close-check', '--json').stdout);
    expect(r.requirements.total).toBeGreaterThanOrEqual(4);
    const status = mission(s, 'status').out;
    expect(status).toMatch(/\d+ requirement/);
    const detail = mission(s, 'recall', 'pagination').out + mission(s, 'recall', 'phân trang').out;
    expect(detail).toMatch(/pagination|phân trang/i);
  }, TIMEOUT * 3);

  it('first Agent dispatch creates exactly one Goal; the second attaches to it', () => {
    const s = cloneSandbox(golden);
    prompt(s, EN);
    agent(s, 'toolu_1');
    expect(ofKind(s, 'goal.activate')).toHaveLength(1);
    agent(s, 'toolu_2');
    expect(ofKind(s, 'goal.activate')).toHaveLength(1);
    expect(ofKind(s, 'dispatch').length).toBeGreaterThanOrEqual(2);
  }, TIMEOUT * 3);

  it('a background Bash launch ack + task-notification start and end a goal job', () => {
    const s = cloneSandbox(golden);
    prompt(s, EN);
    agent(s, 'toolu_1');
    bashAck(s, 'tb1', 'bq1');
    expect(ofKind(s, 'goal.job').some((e) => e.data?.taskId === 'bq1')).toBe(true);
    expect(cc(s, 'close-check', '--json').stdout).toMatch(/"openJobs"/);
    notify(s, 'bq1');
    const ends = ofKind(s, 'goal.job.end');
    expect(ends.some((e) => e.data?.status === 'completed')).toBe(true);
  }, TIMEOUT * 3);

  it('owner STOP stops the goal and denies writes; only an explicit continue lifts it', () => {
    const s = cloneSandbox(golden);
    prompt(s, EN);
    agent(s, 'toolu_1');
    expect(denied(write(s))).toBe(false);
    prompt(s, 'stop everything now');
    expect(ofKind(s, 'goal.stop').length).toBeGreaterThanOrEqual(1);
    const blocked = write(s);
    expect(denied(blocked)).toBe(true);
    expect(blocked.stdout + blocked.stderr).toMatch(/STOP/i);
    prompt(s, 'ok'); // bare ack: STOP may legitimately persist; no assertion on it
    prompt(s, 'Please continue and implement the CSV export button now.');
    expect(denied(write(s))).toBe(false);
  }, TIMEOUT * 4);

  it('restore in a fresh process shows goal, job and decisions', () => {
    const s = cloneSandbox(golden);
    prompt(s, EN);
    agent(s, 'toolu_1');
    bashAck(s, 'tb1', 'bq9');
    fs.writeFileSync(path.join(s.project, 'plan.json'), JSON.stringify({ objective: 'ship export', milestones: [{ id: 'M1', title: 'build' }] }));
    expect(mission(s, 'plan', 'set', 'plan.json').status).toBe(0);
    expect(mission(s, 'plan', 'decision', 'D1', 'Use streaming CSV writer').status).toBe(0);
    const out = cc(s, 'restore').out; // new process = simulated new session
    expect(out).toMatch(/CSV export/i);
    expect(out).toMatch(/goal/i);
    expect(out).toMatch(/bq9|job/i);
    expect(out).toMatch(/streaming CSV writer/);
  }, TIMEOUT * 4);

  it('close-check is not-closable while a job runs / ACs are unverified, closable after verification, --close closes once', () => {
    const s = cloneSandbox(golden);
    prompt(s, EN);
    agent(s, 'toolu_1');
    bashAck(s, 'tb1', 'bq1');
    let r = cc(s, 'close-check', '--json');
    expect(r.status).toBe(1);
    const rep = JSON.parse(r.stdout);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.openJobs.length).toBeGreaterThan(0);
    expect(rep.unverified.length).toBeGreaterThan(0);
    notify(s, 'bq1');
    hook(s, 'PostToolUse', 'MultiEdit|NotebookEdit|Agent|Task', { tool_name: 'Agent', tool_use_id: 'toolu_1', tool_input: {}, tool_response: {} });
    expect(JSON.parse(cc(s, 'close-check', '--json').stdout).unverified.length).toBeGreaterThan(0);
    expect(verifyAll(s, rep.missionId).stdout).toMatch(/verified/);
    r = cc(s, 'close-check', '--json');
    expect(JSON.parse(r.stdout)).toMatchObject({ verdict: 'closable', status: 'ok' });
    expect(cc(s, 'close-check', '--close').out).toMatch(/goal closed/);
    cc(s, 'close-check', '--close');
    expect(ofKind(s, 'goal.close')).toHaveLength(1);
  }, TIMEOUT * 6);
});

describe('V5 journey: Codex path (no hooks)', () => {
  it('capture --master + close-check with session codex', () => {
    const s = cloneSandbox(golden);
    fs.writeFileSync(path.join(s.project, 'master-en.md'), EN);
    fs.writeFileSync(path.join(s.project, 'master-vi.md'), VI);
    expect(mission(s, 'capture', '--master', 'master-en.md').out).toMatch(/prompt captured/);
    expect(mission(s, 'capture', '--master', 'master-vi.md').out).toMatch(/prompt captured/);
    const r = mission(s, 'close-check', '--json');
    expect(r.status).toBe(1);
    const rep = JSON.parse(r.stdout);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.requirements.total).toBeGreaterThanOrEqual(4);
    // Codex path verifies through the CLI verb, not the graph API.
    expect(mission(s, 'verify', 'all', 'test', 'true # vitest#e2e', '--run').out).toMatch(/verified AC-/);
    expect(JSON.parse(mission(s, 'close-check', '--json').stdout)).toMatchObject({ verdict: 'closable' });
  }, TIMEOUT * 4);
});

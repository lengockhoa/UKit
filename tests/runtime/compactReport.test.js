// The owner's compaction report: what is counted, in which unit, when it speaks and what it says.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze, findSession, formatReport, ownerNotice, readSession } from '../../template_project/.claude/ukit/runtime/compact-report.mjs';
import { MIN, boundary, iso, reply, result, session, writeSession } from '../helpers/compactSession.js';

const END = Date.parse('2026-01-02T12:00:00Z');
let dir;
let file;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-compact-report-')); file = path.join(dir, 's.jsonl'); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const report = async (lines, { end = END, ...read } = {}) => analyze(await readSession(writeSession(file, lines), read), { end });
const config = (delivery) => { fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true }); fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ language: { delivery } })); };
const notice = (over = {}) => ownerNotice({ projectRoot: dir, sessionId: 's', transcriptPath: file, now: END, ...over });

describe('what is measured', () => {
  it('counts automatic compactions of the last hour, their gap, their time and the size around them', async () => {
    const r = await report(session({ end: END, every: 10, cycles: 6 }));
    expect(r).toMatchObject({ host: 'claude', count: 6, autoKnown: true, atLeast: false, gapMs: 10 * MIN, compactingMs: 12 * MIN, compactingShare: 0.2, trigger: 160_000, baseline: 60_000, baselineShare: 0.375, often: true, highBaseline: false });
  });
  it('the Vietnamese report names a window set in the shell environment in Vietnamese', async () => {
    const r = { ...(await report(session({ end: END, every: 10, cycles: 6 }))), overrides: [{ key: 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', where: 'the shell environment' }] };
    expect(r.proposed).not.toBeNull();
    const vi = formatReport(r, { lang: 'vi' }).join('\n');
    expect(vi).toContain('đặt trong biến môi trường của shell');
    expect(vi).not.toContain('the shell environment');
    expect(formatReport(r, { lang: 'en' }).join('\n')).toContain('is set in the shell environment');
  });
  it('leaves out manual compactions and those older than an hour', async () => {
    expect((await report(session({ end: END, mark: { trigger: 'manual' } }))).count).toBe(0);
    expect((await report(session({ end: END, every: 25, cycles: 6 }))).count).toBe(2);
  });
  it('the same output with another context size changes the tokens and not the characters', async () => {
    const small = await report(session({ end: END, base: 40_000 }));
    const large = await report(session({ end: END, base: 90_000 }));
    expect([small.baseline, large.baseline]).toEqual([40_000, 90_000]);
    expect(large.chars).toBe(small.chars);
    expect(large.inflow).toEqual(small.inflow);
  });
  it('without usage the token numbers are not measured, never 0 and never taken from the characters', async () => {
    const lines = session({ end: END, usage: false }).map((l) => (l.type === 'system' ? { ...l, compactMetadata: { trigger: 'auto' } } : l));
    const r = await report(lines);
    expect(r).toMatchObject({ count: 6, trigger: null, baseline: null, baselineShare: null, compactingMs: null, compactingShare: null });
    const text = formatReport(r, { lang: 'en' }).join('\n');
    expect(text).toContain('Tokens per compaction: not measured');
    expect(text).toContain('Time spent compacting: not measured');
    expect(text).not.toMatch(/\b0 tokens|NaN|null|undefined/);
  });
  it('error replies with zero usage are not a baseline', async () => {
    const zero = { ...reply(END - 2 * MIN, 10), message: { id: 'z', usage: { input_tokens: 0 }, content: [] } };
    const r = await report([reply(END - 9 * MIN, 50_000), boundary(END - 3 * MIN), zero, reply(END - MIN, 61_000)]);
    expect(r.baseline).toBe(61_000);
  });
  it('a file that ends at a compaction has no baseline for it yet', async () => {
    const lines = [reply(END - 9 * MIN, 50_000), result(END - 8 * MIN, 4_000), boundary(END)];
    const r = await report(lines);
    expect(r).toMatchObject({ count: 1, trigger: 160_000, baseline: null, baselineShare: null });
    expect(formatReport(r, { lang: 'en' }).join('\n')).toContain('continues from a size not measured yet');
  });
  it('a tail that does not reach back an hour says "at least" and the period it saw', async () => {
    const lines = session({ end: END, every: 5, cycles: 12, chars: 20_000 });
    const whole = await report(lines);
    const cut = await report(lines, { maxBytes: 100_000 });
    expect([whole.count, whole.atLeast]).toEqual([12, false]);
    expect(cut.atLeast).toBe(true);
    expect(cut.count).toBeGreaterThan(2);
    expect(cut.count).toBeLessThan(12);
    expect(cut.seenMs).toBeLessThan(30 * MIN);
    const minutes = Math.round(cut.seenMs / MIN);
    expect(formatReport(cut, { lang: 'en' })[1]).toContain(`at least ${cut.count} automatic compactions in the last ${minutes} minutes that could be read`);
    expect(formatReport(cut, { lang: 'vi' })[1]).toContain(`ít nhất ${cut.count} lần tự nén trong ${minutes} phút cuối đọc được`);
  });
  it('a young session is measured over its own age', async () => {
    const r = await report(session({ end: END, every: 5, cycles: 4 }));
    expect(r.atLeast).toBe(false);
    expect(r.seenMs).toBe(21 * MIN);
  });
  it('broken lines, helper-agent entries and a line still being written change nothing', async () => {
    const lines = session({ end: END });
    const clean = await report(lines);
    const helper = session({ end: END, every: 1, cycles: 40 }).map((l) => ({ ...l, isSidechain: true }));
    const noisy = [lines[0], '{"type":"assistant","mess', 'garbage', 'null', '[]', '7', '{"type":"system","subtype":"compact_boundary"}', '', ...lines.slice(1), ...helper, '{"type":"user","timest'];
    expect(await report(noisy)).toEqual(clean);
  });
  it('lines longer than one read chunk are put together again', async () => {
    const r = await report(session({ end: END, cycles: 3, chars: 1_500_000 }));
    expect(r.count).toBe(3);
    expect(r.inflow[0]).toMatchObject({ name: 'commands', chars: 4_500_000 });
  });
  it.each([
    ['Bash', 'commands'], ['Read', 'reads'], ['Grep', 'searches'], ['Agent', 'agents'], ['mcp__x__y', 'other'],
  ])('%s results are counted as %s', async (tool, name) => {
    expect((await report(session({ end: END, tool }))).inflow[0].name).toBe(name);
  });
  it('a tool name is printed without control characters', async () => {
    const r = await report(session({ end: END, tool: `B\u001b[31m\n\u202eX${'y'.repeat(300)}` }));
    const line = formatReport(r, { lang: 'en', full: true }).find((l) => l.startsWith('- Tools that returned'));
    expect(line).toMatch(/: B Xy+ 99%\.$/); // the rest is the text of the calls themselves
    expect(line.length).toBeLessThan(120);
  });
  it('notifications of helper agents are not the owner\'s words', async () => {
    const user = (at, content) => ({ type: 'user', timestamp: iso(at), message: { content } });
    const r = await report([reply(END - 5 * MIN, 50_000), user(END - 4 * MIN, `<task-notification>${'x'.repeat(500)}`), user(END - 3 * MIN, 'y'.repeat(100))]);
    expect(Object.fromEntries(r.inflow.map((x) => [x.name, x.chars]))).toMatchObject({ agents: 519, owner: 100 });
  });
});

describe('the other hosts', () => {
  it('omp: compactions and usage of its own session format', async () => {
    const lines = [{ type: 'session', cwd: '/p' }];
    for (let i = 4; i > 0; i -= 1) {
      const at = END - i * 10 * MIN;
      lines.push({ type: 'compaction', timestamp: iso(at), tokensBefore: 170_000 },
        { type: 'message', timestamp: iso(at + 1_000), message: { role: 'assistant', usage: { input: 1_000, cacheRead: 59_000, cacheWrite: 0 }, content: [{ type: 'toolCall', id: `o${i}`, name: 'read', arguments: {} }] } },
        { type: 'message', timestamp: iso(at + 2_000), message: { role: 'toolResult', toolCallId: `o${i}`, toolName: 'read', content: [{ type: 'text', text: 'z'.repeat(3_000) }] } });
    }
    const r = await report(lines);
    expect(r).toMatchObject({ host: 'omp', count: 4, autoKnown: false, trigger: 170_000, baseline: 60_000, compactingMs: null });
    expect(r.inflow[0]).toMatchObject({ name: 'reads', chars: 12_000 });
    expect(formatReport(r, { lang: 'vi' }).join('\n')).toContain('tokenPipeline.maxResultCharacters');
  });
  it('Codex: the size before a compaction comes from the last measured request', async () => {
    const lines = [];
    const usage = (at, tokens) => ({ type: 'event_msg', timestamp: iso(at), payload: { type: 'token_count', info: { last_token_usage: { input_tokens: tokens, cached_input_tokens: tokens - 5 } } } });
    for (let i = 4; i > 0; i -= 1) {
      const at = END - i * 10 * MIN;
      lines.push({ type: 'compacted', timestamp: iso(at), payload: {} }, usage(at + 1, 0), usage(at + 1_000, 70_000),
        { type: 'response_item', timestamp: iso(at + 2_000), payload: { type: 'function_call', name: 'exec_command', call_id: `c${i}`, arguments: '{}' } },
        { type: 'response_item', timestamp: iso(at + 3_000), payload: { type: 'function_call_output', call_id: `c${i}`, output: 'z'.repeat(2_000) } }, usage(at + 4_000, 200_000));
    }
    const r = await report(lines);
    expect(r).toMatchObject({ host: 'codex', count: 4, trigger: 200_000, baseline: 70_000 });
    expect(r.inflow[0].name).toBe('commands');
    expect(formatReport(r, { lang: 'en' }).join('\n')).toContain('tool_output_token_limit');
  });
});

describe('the recommendation follows the measured cause', () => {
  it.each([
    ['long command output', { chars: 30_000, rounds: 1 }, 'output', 'Recommended: option 1'],
    ['short command results', { chars: 3_000, rounds: 1 }, 'delegate', 'because command output takes the most room'],
    ['long runs of commands in one round', { chars: 30_000 }, 'delegate', 'runs of 8 or more reads and commands in a row'],
    ['file reads', { tool: 'Read', chars: 30_000, rounds: 1 }, 'delegate', 'because file reads take the most room'],
    ['a high size right after compaction', { base: 100_000, chars: 30_000 }, 'split', 'already 63% full'],
  ])('%s', async (_name, how, advice, words) => {
    const r = await report(session({ end: END, ...how }));
    expect(r.advice).toBe(advice);
    expect(formatReport(r, { lang: 'en' }).join('\n')).toContain(words);
  });
});

describe('when the owner is told', () => {
  it('a healthy session, a missing file, a folder and an empty file stay silent', async () => {
    writeSession(file, session({ end: END, every: 50, cycles: 3 }));
    expect(await notice()).toBeNull();
    expect(await notice({ transcriptPath: path.join(dir, 'none.jsonl') })).toBeNull();
    expect(await notice({ transcriptPath: dir })).toBeNull();
    writeSession(file, []);
    expect(await notice()).toBeNull();
    expect(await notice({ sessionId: undefined })).toBeNull();
  });
  it('a session half full after each compaction is told even when compactions are rare', async () => {
    writeSession(file, session({ end: END, every: 40, cycles: 4, base: 100_000 }));
    expect(await notice()).toContain('đã đầy quá nửa');
  });
  it('few rounds are told even when compactions are rare', async () => {
    writeSession(file, session({ end: END, every: 50, cycles: 4, rounds: 2 }));
    expect(await notice()).toContain('chưa làm được 5 vòng');
    writeSession(file, session({ end: END, every: 50, cycles: 4, rounds: 6 }));
    expect(await notice({ sessionId: 'other' })).toBeNull();
  });
  it('speaks the language the project chose for the owner, Vietnamese by default', async () => {
    writeSession(file, session({ end: END }));
    expect(await notice()).toContain('UKit: phiên này bị nén ngữ cảnh liên tục.');
    config('en');
    expect(await notice({ sessionId: 'other' })).toContain('UKit: this session keeps compacting its context.');
  });
  it('once an hour for a session; another session has its own turn', async () => {
    writeSession(file, session({ end: END }));
    expect(await notice()).not.toBeNull();
    expect(await notice()).toBeNull();
    expect(await notice({ sessionId: 'other' })).not.toBeNull();
    writeSession(file, session({ end: END + 61 * MIN }));
    expect(await notice({ now: END + 61 * MIN })).not.toBeNull();
  });
  it('sooner only when it became clearly worse, and not within 15 minutes', async () => {
    writeSession(file, session({ end: END, every: 15, cycles: 4 }));
    expect(await notice()).not.toBeNull();
    const at = (m, every) => { writeSession(file, session({ end: END + m * MIN, every, cycles: 12 })); return notice({ now: END + m * MIN }); };
    expect(await at(10, 5)).toBeNull();
    expect(await at(20, 14)).toBeNull();
    expect(await at(20, 5)).not.toBeNull();
  });
  it('stays silent when it cannot remember that it spoke', async () => {
    writeSession(file, session({ end: END }));
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'cache'), 'a file where the folder should be');
    expect(await notice()).toBeNull();
  });
  it('gives up in silence when the time is used up', async () => {
    writeSession(file, session({ end: END }));
    expect(await notice({ budgetMs: -1 })).toBeNull();
  });
  it('carries no text of the session, only sizes and tool names', async () => {
    writeSession(file, session({ end: END, chars: 30_000, rounds: 1 }));
    const text = await notice();
    expect(text).not.toMatch(/SECRET-(COMMAND|PROMPT)/);
    expect(text).not.toContain('SSSS');
    expect(text.length).toBeLessThan(3_000);
    expect(fs.readFileSync(path.join(dir, '.ukit', 'storage', 'cache', 'compact-report.json'), 'utf8')).not.toMatch(/SECRET|SSSS/);
  });
});

describe('which session is reported on demand', () => {
  it('the newest of the project on any host, or the one named by id or path', () => {
    const env = { CLAUDE_CONFIG_DIR: path.join(dir, 'c'), PI_CODING_AGENT_DIR: path.join(dir, 'o'), CODEX_HOME: path.join(dir, 'x'), HOME: dir };
    const project = path.join(dir, 'my_project');
    fs.mkdirSync(project);
    expect(findSession(project, { env })).toBeNull();
    const put = (parts, lines, age) => {
      const f = path.join(dir, ...parts);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      writeSession(f, lines);
      fs.utimesSync(f, new Date(END - age), new Date(END - age));
      return f;
    };
    const claude = put(['c', 'projects', path.resolve(project).replace(/[^a-zA-Z0-9]/g, '-'), 'aaa.jsonl'], [reply(END, 1_000)], 3 * MIN);
    expect(findSession(project, { env })).toBe(claude);
    const codex = put(['x', 'sessions', '2026', '01', '02', 'rollout-2026-01-02-bbb.jsonl'], [{ type: 'session_meta', payload: { cwd: project } }], MIN);
    put(['x', 'sessions', '2026', '01', '02', 'rollout-2026-01-02-ccc.jsonl'], [{ type: 'session_meta', payload: { cwd: dir } }], 0);
    expect(findSession(project, { env })).toBe(codex);
    expect(findSession(project, { env, session: 'aaa' })).toBe(claude);
    expect(findSession(project, { env, session: claude })).toBe(claude);
    expect(findSession(project, { env, session: 'zzz' })).toBeNull();
  });
});

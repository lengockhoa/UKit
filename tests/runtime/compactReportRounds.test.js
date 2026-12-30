// The compaction report in rounds: what is counted, and what each option is expected to give.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze, formatReport, readSession, sessionReport } from '../../template_project/.claude/ukit/runtime/compact-report.mjs';
import { MIN, boundary, prompt, reply, session, writeSession } from '../helpers/compactSession.js';

const END = Date.parse('2026-01-02T12:00:00Z');
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-compact-rounds-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
// These rounds figures model a session on a 200,000 window (trigger 160,000); the shipped default moved to 240,000, so the
// window is passed explicitly and the numbers stay those of the algorithm.
const report = async (lines, { windowTokens = 200_000, overrides, ...read } = {}) => analyze(await readSession(writeSession(path.join(dir, 's.jsonl'), lines), read), { end: END, windowTokens, overrides });

describe('rounds between compactions', () => {
  const text = (r, lang = 'en') => formatReport(r, { lang }).join('\n');
  // Baseline 60,000, trigger 160,000: 100,000 tokens of room in a cycle.
  it('counts finished owner messages before the first compaction and between later ones', async () => {
    const early = [reply(END - 200 * MIN, 50_000), ...[1, 2, 3, 4].flatMap((k) => [prompt(END - (200 - k) * MIN), reply(END - (200 - k) * MIN + 1_000, 50_000 + k * 1_000)])];
    const r = await report([...early, ...session({ end: END, every: 25, cycles: 5, rounds: 2 }).slice(1)]);
    expect(r).toMatchObject({ firstRounds: 3, laterRounds: 2, fewRounds: true, often: false });
    expect(text(r)).toContain('compacts again in under 5 rounds');
    expect(text(r)).toContain('3 before the first compaction, typically 2 between later ones. The goal is 10, at least 5.');
  });
  it('growth per round leaves out the drop at a compaction', async () => {
    const r = await report(session({ end: END, rounds: 2 }));
    expect(r).toMatchObject({ perRound: 25_000, perRoundMedian: 25_000 });
    expect(r.expected.now).toBeCloseTo(4);
  });
  it('says that an option alone is not enough, and which window would be', async () => {
    // 50,000 a round: 5 rounds need 250,000 + 60,000 of room, 10 need 560,000.
    const r = await report(session({ end: END, rounds: 1 }));
    expect(r).toMatchObject({ proposed: 400_000, windowFor: { least: 400_000, goal: 650_000 } });
    expect(r.expected.now).toBeCloseTo(2);
    expect(r.expected.window).toBeCloseTo(5.9);
    expect(text(r)).toMatch(/^1\. .*this alone does not reach 5\.$/m);
    expect(text(r)).toMatch(/^4\. Enlarge the window to 400,000 tokens: .*Expected: about 5\.9 rounds per compaction\.$/m);
    expect(text(r)).toContain('5 rounds need about 400,000 tokens, 10 need about 650,000');
    expect(text(r, 'vi')).toContain('muốn 5 vòng cần khoảng 400.000 token, 10 vòng cần khoảng 650.000');
  });
  it('long runs of commands given to a helper agent leave only its reply', async () => {
    const lines = [reply(END - 40 * MIN, 60_000), prompt(END - 39 * MIN)];
    for (let k = 1; k <= 10; k += 1) lines.push(reply(END - (39 - k) * MIN, 60_000 + k * 10_000));
    lines.push(boundary(END - 5 * MIN), reply(END - 4 * MIN, 60_000));
    expect((await report(lines)).delegatedShare).toBe(0.95);
    const edited = lines.flatMap((l, i) => (i === 6 ? [l, reply(END - 34 * MIN, 100_000, 'Edit')] : [l]));
    expect((await report(edited)).delegatedShare).toBe(0);
  });
  it('what a helper agent can save is given as an upper bound', async () => {
    // Four compactions, one owner message with ten commands in a row before each.
    const cycle = (m) => [reply(END - m * MIN, 60_000), prompt(END - m * MIN + 1), ...Array.from({ length: 10 }, (_, k) => reply(END - (m - 1) * MIN + k * 1_000, 70_000 + k * 10_000)), boundary(END - (m - 5) * MIN)];
    const r = await report([...[40, 30, 20, 10].flatMap(cycle), reply(END - 4 * MIN, 60_000)]);
    expect(text(r)).toMatch(/^2\. .*Expected: at most about .* rounds per compaction, if it is done every time/m);
    expect(text(r)).toContain('Together with option 2, done every time: ');
    expect(text(r, 'vi')).toMatch(/^2\. .*Dự kiến nhiều nhất khoảng .*nếu lần nào cũng giao/m);
  });
  it('no expected rounds for an option whose effect was not measured', async () => {
    const lines = text(await report(session({ end: END, rounds: 1, chars: 3_000 })));
    expect(lines).toMatch(/^1\. .*cut\.$/m);
    expect(lines).toMatch(/^2\. .*own tokens\.$/m);
  });
  it('several calls of one request count once', async () => {
    const lines = [reply(END - 40 * MIN, 60_000), prompt(END - 39 * MIN)];
    for (let k = 1; k <= 12; k += 1) lines.push(reply(END - 30 * MIN + k, 60_000 + Math.ceil(k / 4) * 10_000));
    expect((await report(lines)).delegatedShare).toBe(0);
  });
  it('a slash command and a message that starts with "<" start a round; an interruption, a notification and a host note do not', async () => {
    const say = (m, content) => [prompt(END - m * MIN, content), reply(END - m * MIN + 1_000, 60_000 + (60 - m) * 100)];
    const r = await report([reply(END - 60 * MIN, 60_000), ...say(50, '<command-message>go</command-message>'), ...say(40, '[Request interrupted by user]'),
      ...say(35, '<task-notification>x'), ...say(30, 'next'), ...say(20, '<div> is broken'), ...say(15, '<system-reminder>\nx'), ...say(12, 'last'), boundary(END - 10 * MIN), reply(END - 9 * MIN, 60_000)]);
    expect(r.firstRounds).toBe(3);
  });
  it('a tail that starts later knows nothing about the first compaction', async () => {
    const r = await report(session({ end: END, rounds: 1, chars: 20_000, cycles: 8 }), { maxBytes: 100_000 });
    expect(r).toMatchObject({ firstRounds: null, laterRounds: 1 });
    expect(text(r)).toContain('- Rounds done (a round is one message of yours and everything done for it): typically 1 between later ones.');
  });
  it('without a message of the owner the rounds are not measured', async () => {
    const r = await report(session({ end: END }));
    expect(r).toMatchObject({ firstRounds: null, laterRounds: null, fewRounds: false });
    expect(text(r)).toContain('Rounds between compactions: not measured');
  });
  it('no window over 1,000,000 is proposed', async () => {
    const full = await report(session({ end: END, rounds: 1, mark: { pre: 960_000 } }), { windowTokens: 1_000_000 });
    expect(full.proposed).toBeNull();
    expect(text(full)).not.toMatch(/^4\. /m);
    const far = await report(session({ end: END, rounds: 1, mark: { pre: 70_000 } }).map((l) => (l.message?.usage?.cache_read_input_tokens > 100_000 ? { ...l, message: { ...l.message, usage: { ...l.message.usage, cache_read_input_tokens: 460_000 } } } : l)));
    expect(far.proposed).toBe(1_000_000);
    expect(text(far)).toContain('no window up to 1,000,000 tokens reaches 5 rounds');
  });
  it('a window over 1,000,000 in config.json counts as 1,000,000, as the install does it', async () => {
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    const lines = async (tokens) => {
      fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ compact: { contextWindowTokens: tokens } }));
      return sessionReport({ projectRoot: dir, session: writeSession(path.join(dir, 's.jsonl'), session({ end: END, rounds: 1 })), lang: 'en' });
    };
    expect(await lines(5e9)).toEqual(await lines(1_000_000));
  });
  it('a config.json saved with a BOM still sets the report language and window', async () => {
    const file = path.join(dir, '.ukit', 'storage', 'config.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const config = { language: { delivery: 'en' }, compact: { contextWindowTokens: 1_000_000 } };
    const lines = async (bom) => {
      fs.writeFileSync(file, `${bom ? '\uFEFF' : ''}${JSON.stringify(config)}`);
      return sessionReport({ projectRoot: dir, session: writeSession(path.join(dir, 's.jsonl'), session({ end: END, rounds: 1 })) });
    };
    const plain = await lines(false);
    expect(plain.join('\n')).toContain('Rounds done');
    expect(await lines(true)).toEqual(plain);
  });
  it('names a setting that defeats the window, only where a window is offered', async () => {
    const overrides = [{ key: 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', where: '.claude/settings.local.json' }];
    const note = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW is set in .claude/settings.local.json';
    expect(text(await report(session({ end: END }), { overrides }))).toContain(note);
    expect(text(await report(session({ end: END }), { overrides, windowTokens: 1_000_000 }))).not.toContain(note);
  });
});

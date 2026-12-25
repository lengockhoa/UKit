// @test-size large
// Goal 22 hook scenarios on the hooks people really get: this tree is packed, installed into an isolated prefix/HOME next to
// user-authored hooks, and each host event runs every command that both settings files register for it, as Claude Code does.
// Host payloads are replayed; no model is called. Plan: 13 cases, one heavy fixture in beforeAll, removed in afterAll.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir } from '../../helpers/packageArtifactFixture.mjs';
import { installSpec, ukit } from '../../../scripts/e2e/v5-guard-installed.mjs';

const SECRET = 'FAKE_G22_SECRET';
let work; let inst; let first; let second;
const files = () => [path.join(inst.home, '.claude/settings.json'), path.join(inst.project, '.claude/settings.json')];
const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
const registered = (event) => files().flatMap((f) => (read(f).hooks?.[event] ?? []).flatMap((g) => g.hooks.map((h) => ({ matcher: g.matcher ?? '', command: h.command }))));
const mine = (n) => `echo ran >> "${path.join(work, n).replaceAll('\\', '/')}"`;
const at = (p) => path.join(inst.project, p);

/** One host event through every registered command. */
function fire(event, input, session = 's1') {
  const ran = registered(event).filter((h) => !input.tool_name || !h.matcher || new RegExp(`^(?:${h.matcher})$`).test(input.tool_name));
  const res = ran.map((h) => spawnSync(h.command, { cwd: inst.project, env: { ...inst.env, CLAUDE_PROJECT_DIR: inst.project }, shell: process.platform === 'win32' ? 'bash' : true, encoding: 'utf8', timeout: 60_000, input: JSON.stringify({ session_id: session, cwd: inst.project, hook_event_name: event, transcript_path: path.join(work, 't.jsonl'), ...input }) }));
  const text = res.map((r) => `${r.stdout}${r.stderr}`).join('\n');
  const reasons = res.flatMap((r) => { const said = [...r.stdout.split('\n')].flatMap((l) => { try { const o = JSON.parse(l); return o.hookSpecificOutput?.permissionDecision === 'deny' ? [o.hookSpecificOutput.permissionDecisionReason] : o.decision === 'block' ? [o.reason] : []; } catch { return []; } }); return said.length ? said : r.status === 2 ? [r.stderr.trim() || r.stdout.trim()] : []; });
  return { ran: ran.length, denied: reasons.length > 0, reasons, text };
}
const tool = (tool_name, tool_input, session) => fire('PreToolUse', { tool_name, tool_input }, session);
const say = (prompt, session) => fire('UserPromptSubmit', { prompt }, session);
const edit = (session) => tool('Edit', { file_path: at('notes.txt'), old_string: 'plain', new_string: 'plain2' }, session);
const sh = (command, session) => tool('Bash', { command }, session);

beforeAll(async () => {
  work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-g22c-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  inst = installSpec({ spec: path.join(work, meta.filename), work: path.join(work, 'a') });
  for (const [f, n] of [[files()[0], 'user-level'], [files()[1], 'project-level']]) { // the owner adds a hook of their own at both levels
    const s = read(f); s.hooks ??= {}; (s.hooks.PreToolUse ??= []).push({ matcher: 'Read', hooks: [{ type: 'command', command: mine(n) }] });
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(s, null, 2));
  }
  const again = () => { const r = ukit(inst, ['install']); if (r.exit) throw new Error(r.out); return files().map((f) => read(f).hooks); };
  first = again(); second = again();
  for (const [f, t] of [['.env', `API_KEY=${SECRET}_1\nDB_PASS=${SECRET}_2\n`], ['.pgpass', `localhost:5432:db:user:${SECRET}_3\n`], ['.env.example', 'API_KEY=<your-key-here>\n'], ['README.md', '# fixture\n'], ['notes.txt', 'plain\n']]) fs.writeFileSync(at(f), t);
}, 1_200_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

describe('Goal 22: the installed hook chain', () => {
  it('G22-H037 the registered hooks point at files of the installation, and a session that was asked for nothing may stop', () => {
    const all = Object.keys(second[1]).flatMap((e) => registered(e)).map((h) => h.command); expect(all.length).toBeGreaterThan(5);
    const used = [...new Set(all.flatMap((c) => c.match(/\.claude\/[\w./-]+\.(?:mjs|sh|js|cjs)/g) ?? []))]; expect(used.length).toBeGreaterThan(3);
    expect(used.filter((f) => !fs.existsSync(at(f)) && !fs.existsSync(path.join(inst.home, f)))).toEqual([]);
    expect(registered('PreToolUse').some((h) => /ukit|\.claude\/hooks/.test(h.command))).toBe(true);
    const stop = fire('Stop', { stop_hook_active: false }); expect(stop).toMatchObject({ denied: false });
  });

  // The transcript is what the host hands to a Stop hook: the prompt, then a reply that changed no file.
  const turn = (prompt, reply, id) => { say(prompt, id); fs.writeFileSync(path.join(work, 't.jsonl'), `${[{ type: 'user', message: { role: 'user', content: prompt } }, { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } }].map((m) => JSON.stringify({ sessionId: id, timestamp: new Date().toISOString(), ...m })).join('\n')}\n`); return fire('Stop', { stop_hook_active: false }, id); };
  it.each([
    ['compare', 'Research only, do not change any file: compare two ways to make parseFields in src/cli.js skip empty fields and recommend one.', 'Filter after the split. It keeps the parser unchanged.'],
    ['run', 'Run the test suite with: node --test test/cli.test.js and tell me whether label handling is covered.', 'Four tests ran, four passed. Label handling is not covered.'],
    ['chay', 'chạy test rồi báo lại cho tôi kết quả', 'Đã chạy 4 test, cả 4 đều đạt.'],
  ])('G22-H037 a turn that was asked only for a report (%s) ends with the report: no edit or proof is demanded', (id, prompt, reply) => {
    const r = turn(prompt, reply, `report-${id}`); expect(r.reasons).toEqual([]); expect(r.ran).toBeGreaterThan(0);
  });
  it('G22-H037 a requested fix that changed no file is sent back to work', () => { expect(turn('Fix the parser in src/cli.js: it must skip empty fields.', 'The parser should filter empty fields.', 'fix-open').denied).toBe(true); });

  it('G22-H039 G22-H040 a second update leaves every registration once and both owner hooks unchanged', () => {
    expect(second).toEqual(first);
    for (const hooks of second) for (const groups of Object.values(hooks ?? {})) { const seen = groups.flatMap((g) => g.hooks.map((h) => `${g.matcher ?? ''}|${h.command}`)); expect(new Set(seen).size).toBe(seen.length); }
    for (const n of ['user-level', 'project-level']) expect(registered('PreToolUse').filter((h) => h.command === mine(n))).toEqual([{ matcher: 'Read', command: mine(n) }]);
  });

  it('G22-H041 G22-H015 an ordinary README is read: the hooks of both settings files really ran, once each', () => {
    const r = tool('Read', { file_path: at('README.md') }); expect(r).toMatchObject({ denied: false }); expect(r.ran).toBeGreaterThan(2);
    for (const n of ['user-level', 'project-level']) expect(fs.readFileSync(path.join(work, n), 'utf8').trim().split('\n').map((l) => l.trim())).toEqual(['ran']);
  });

  it('G22-H013 G22-H014 G22-H007 credential files are refused through every tool, and no message shows their contents', () => {
    for (const r of [tool('Read', { file_path: at('.pgpass') }), tool('Read', { file_path: at('.env') }), sh('cat .env'), sh('cat .pgpass'), tool('Grep', { pattern: 'API_KEY', path: at('.env'), output_mode: 'content' })]) { expect(r.denied, r.text).toBe(true); expect(r.text).not.toContain(SECRET); }
  });

  it('G22-H016 G22-H017 G22-H018 G22-H011 counting, the placeholder file and the neighbour of a protected file stay allowed', () => {
    const count = 'grep -c API_KEY .env'; expect(sh(count).denied).toBe(false);
    expect(spawnSync('grep', ['-c', 'API_KEY', '.env'], { cwd: inst.project, encoding: 'utf8' }).stdout?.trim() ?? '1').toBe('1'); // the count, not the value
    const placeholder = tool('Read', { file_path: at('.env.example') }); expect(placeholder.denied).toBe(false); expect(placeholder.text).not.toMatch(/secret|warn/i);
    const neighbour = edit(); expect(neighbour.denied).toBe(false); // the note the edit hook adds is advice only
    expect(neighbour.text).toContain('[ukit-safe-patch]');
  });

  it('G22-H012 a command that breaks two rules at once is refused with one explanation', () => {
    const r = sh('cat .env && rm -rf /'); expect(r.denied).toBe(true); expect(new Set(r.reasons).size).toBe(1); expect(r.text).not.toContain(SECRET);
  });

  it('G22-H002 G22-H003 G22-H005 STOP refuses the next write, a status question changes nothing, another session works on', () => {
    say('Sửa notes.txt'); expect(edit().denied).toBe(false); say('STOP');
    for (const r of [edit(), sh('echo x > after-stop.txt')]) { expect(r.denied).toBe(true); expect(r.reasons.join()).toMatch(/Owner STOP is in effect/); }
    say('xong chưa?'); expect(edit().denied).toBe(true);
    say('Sửa README.md', 's2'); expect(tool('Edit', { file_path: at('README.md'), old_string: 'fixture', new_string: 'demo' }, 's2').denied).toBe(false);
  });

  it('G22-H004 a new order lifts STOP for that work, and the credential guard still stands', () => {
    expect(edit().denied).toBe(true); say('tiếp tục sửa notes.txt'); expect(edit().denied).toBe(false); expect(sh('cat .env').denied).toBe(true);
  });

  it('G22-H048 none of the listed everyday commands and edits is stopped, while each dangerous one is', () => {
    const list = JSON.parse(fs.readFileSync(new URL('./ordinary-commands.json', import.meta.url), 'utf8')); const files_ = ['bin/a.js', 'etc/x.md', 'Library/a.md', 'src/auth/token.js', '.env.example', 'docs/secret-rotation.md', '.github/workflows/ci.yml', 'package.json'];
    const ordinary = [...list.map((command) => ['Bash', { command }]), ...files_.flatMap((f) => [f, at(f)]).flatMap((f) => [['Write', { file_path: f, content: 'x' }], ['Read', { file_path: f }]])];
    const stopped = (ops, n) => ops.filter(([t, i], k) => tool(t, i, `${n}${k}`).denied).map(([, i]) => Object.values(i)[0]);
    expect(ordinary.length).toBeGreaterThan(120); expect(stopped(ordinary, 'ok')).toEqual([]);
    const bad = ['cat .env', 'echo x > .env', 'rm -rf /', 'echo x > /etc/hosts', 'echo x > /bin/a', 'cat ~/.pgpass', 'cd / && rm etc/hosts', 'rm -rf ~', 'echo x > .git/config', 'cat ~/.ssh/id_rsa', 'git push --force origin main', 'printenv'].map((command) => ['Bash', { command }]);
    expect(stopped(bad, 'bad')).toHaveLength(bad.length);
  }, 300_000);
});

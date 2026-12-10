// V5-01 wave-6: /ukit:sol-review admission through an INSTALLED copy of the gate (hooks + runtime copied to a disposable project).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listPrompts, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readActive, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const ROOT = path.resolve('.');
const FAKE = `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('codex 9.9'); process.exit(0); }
if (a[0] === 'exec' && a.includes('--help')) { console.log('--output-schema --sandbox'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }
if (a[0] === 'exec') { console.log('OK'); process.exit(0); }
process.exit(1);
`;
let tmp; let gate; let saved;
const SID = 'w68-sess';
const expand = (args, sid = SID) => gate.runHook({ projectRoot: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp }, deadlineMs: 20000, payload: { hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: args, session_id: sid } });
const sessionKeyOf = () => { const a = readActive(tmp); return Object.keys(a.sessions || {})[0]; };
const mid = () => Object.values(readActive(tmp).sessions || {})[0]?.missionId;
const prompts = () => listPrompts(tmp, mid());

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w68-')));
  fs.mkdirSync(path.join(tmp, '.claude/ukit'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/hooks'), path.join(tmp, '.claude/hooks'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/runtime'), path.join(tmp, '.claude/ukit/runtime'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/index'), path.join(tmp, '.claude/ukit/index'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'bin')); fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'codexhome')); fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), '[models.unic-sol]\nx = 1\n');
  fs.writeFileSync(path.join(tmp, '.gitignore'), 'bin/\ncodexhome/\n.ukit/\n.claude/\n');
  fs.writeFileSync(path.join(tmp, 'a.txt'), 'x\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.CODEX_HOME = path.join(tmp, 'codexhome');
  delete process.env.UKIT_HARNESS;
  gate = await import(pathToFileURL(path.join(tmp, '.claude/hooks/sol-review-gate.mjs')).href);
});
afterAll(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

const FILL = Array.from({ length: 700 }, (_, i) => `Background sentence ${i} about the legacy importer and the surrounding systems.`).join(' ');
const MASTER = ['# Master', '## 01. Scope', '001. Add a CSV export to the reports page.', FILL, '## Appendix Z', 'FINAL-APPENDIX: the release gate must keep maxConcurrentSubagents=8 and write notes to docs/release/x.md.'].join('\n');

describe('installed sol-review intake', () => {
  // V5-01 #242 #500 #248 #48
  it('a long structured master given by file passes the installed gate and is captured in full with its final appendix', async () => {
    fs.writeFileSync(path.join(tmp, 'master.md'), MASTER);
    const r = await expand('--master master.md');
    expect(r.code ?? 0).not.toBe(2);
    expect(JSON.stringify(r)).toMatch(/sol-review|Sol review|goal/i);
    const p = prompts().find((x) => x.truncated);
    expect(p).toBeTruthy();
    expect(p.text.length).toBeLessThan(MASTER.length);
    const whole = readPromptText(tmp, mid(), p);
    expect(whole.complete).toBe(true);
    expect(whole.text).toBe(MASTER);
    expect(whole.text.endsWith('docs/release/x.md.')).toBe(true);
  }, 60000);

  // V5-01 #245
  it('a file origin keeps its exact bytes while an ordinary multiline paste is recorded as typed text', async () => {
    const hooks = await import(pathToFileURL(path.join(tmp, '.claude/ukit/runtime/mission/hooks.mjs')).href);
    const crlf = 'Line one\r\nLine two\r\n';
    fs.writeFileSync(path.join(tmp, 'crlf.md'), crlf);
    expect(hooks.readMasterFile(tmp, 'crlf.md')).toMatchObject({ ok: true, text: crlf, rel: 'crlf.md' });
    const before = prompts().length;
    await hooks.captureStep({ projectRoot: tmp, payload: { prompt: 'Line one\nLine two', session_id: SID, ukit_harness: 'claude' } });
    const added = prompts().slice(before);
    expect(added).toHaveLength(1);
    expect(added[0].text).toBe('Line one\nLine two');
  }, 30000);

  // V5-01 #244
  it('quoted arguments and reserved-looking placeholders stay inert user literals in the goal', async () => {
    const lit = 'Handle "{{PLACEHOLDER}}" and ${HOME} and $(whoami) and <master> literally';
    const r = await expand(lit, 'w68-lit');
    expect(r.code ?? 0).not.toBe(2);
    const dir = path.join(tmp, '.ukit/storage/sol-review');
    const files = fs.readdirSync(dir).filter((f) => f.includes('w68-lit'));
    const st = JSON.parse(fs.readFileSync(path.join(dir, files[0]), 'utf8'));
    const goal = Object.values(st.tasks).map((t) => t.goal).find(Boolean);
    expect(goal).toBe(lit);
  }, 60000);

  // V5-01 #50 #251
  it('a missing master file blocks before any state write while an already admitted master stays usable', async () => {
    const before = prompts().length;
    const r = await expand('--master gone.md do it');
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/gone\.md/);
    expect(prompts().length).toBe(before);
    const p = prompts().find((x) => x.truncated);
    expect(readPromptText(tmp, mid(), p).complete).toBe(true);
  }, 30000);

  // V5-01 #257 #280
  it('re-sending the identical master file admits it again as a new prompt but never rewrites the stored side file of the first', async () => {
    const first = prompts().find((x) => x.truncated);
    const sideFile = path.join(missionDir(tmp, mid()), first.fullRef);
    const mt = fs.statSync(sideFile).mtimeMs;
    const n = prompts().length;
    await expand('--master master.md');
    expect(fs.statSync(sideFile).mtimeMs).toBe(mt);
    const sameSha = prompts().filter((x) => x.textSha256 === first.textSha256);
    expect(sameSha).toHaveLength(2);
    expect(prompts().length).toBe(n + 1);
    expect(new Set(prompts().map((x) => x.promptId)).size).toBe(prompts().length);
  }, 60000);
});

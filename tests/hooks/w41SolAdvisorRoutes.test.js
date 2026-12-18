// V5-07 wave-4 proofs: the distinct ukit:advisor route (Codex skill reader / `ukit advisor`) and the installed
// sol-review advise route work side by side on one project. Isolated CLAUDE_CONFIG_DIR + fake codex (no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';
import { readClaudeSessionContext, runReaderCli, sanitizeProjectPath, READER_SCHEMA } from '../../template_user/codex/skills/ukit-advisor/scripts/claude-session-reader.mjs';
import { runAdvisor } from '../../src/cli/commands/advisor.js';

const ROOT = path.resolve('.');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const journal = await import(pathToFileURL(path.join(RT, 'mission/journal.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] !== 'exec') process.exit(1);
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a, input }) + '\\n');
  fs.writeFileSync(val('-o'), JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;

let base; let repo; let other; let config; let saved; let log; let env;
const SID = 'sess-w41a';
const T0 = Date.parse('2026-11-01T10:00:00Z');
const ts = (min) => new Date(T0 + min * 60_000).toISOString();
const owner = (min, text, cwd) => ({ type: 'user', timestamp: ts(min), cwd, isSidechain: false, origin: { kind: 'human' }, promptSource: 'typed', turnOrigin: 'human', message: { role: 'user', content: text } });
const answer = (min, q, a, cwd) => ({ type: 'user', timestamp: ts(min), cwd, isSidechain: false, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'answered' }] }, toolUseResult: { questions: [{ question: q }], answers: { [q]: a } } });

function writeSession(projectCwd, sessionId, entries) {
  const dir = path.join(config, 'projects', sanitizeProjectPath(projectCwd));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}.jsonl`);
  fs.writeFileSync(file, `${entries.map((e) => JSON.stringify({ sessionId, ...e })).join('\n')}\n`);
  return file;
}
function snapshot(dir) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const abs = path.join(d, e.name); if (e.isDirectory()) walk(abs); else out[abs] = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex'); } };
  walk(dir); return out;
}

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w41rt-')));
  repo = path.join(base, 'app'); other = path.join(base, 'other');
  for (const d of [repo, other]) { fs.mkdirSync(path.join(d, 'src'), { recursive: true }); fs.writeFileSync(path.join(d, 'src/a.js'), `export const a = '${path.basename(d)}';\n`); seedGitRepo(d); }
  config = path.join(base, 'claude-config');
  fs.mkdirSync(path.join(config, 'projects'), { recursive: true });
  fs.mkdirSync(path.join(base, 'bin'));
  fs.writeFileSync(path.join(base, 'bin/codex'), FAKE, { mode: 0o755 });
  saved = { ...process.env };
  process.env.PATH = `${path.join(base, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.CLAUDE_CONFIG_DIR = config;
  log = path.join(base, 'codex-log.jsonl');
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.UKIT_SOL_ADVISOR;
  env = { CLAUDE_CONFIG_DIR: config };
});
afterEach(() => { process.env = saved; fs.rmSync(base, { recursive: true, force: true }); });

const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const say = (text) => journal.recordPrompt({ projectRoot: repo, sessionKey: SID, sessionId: SID, text, origin: 'user' });
const ask = (over = {}) => adv.runAdvise({ projectRoot: repo, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over });
const read = (opts) => readClaudeSessionContext({ env, homeDir: base, now: T0 + 60 * 60_000, ...opts });
const cli = async (argv) => { let out = ''; const code = await runReaderCli(argv, { env, homeDir: base, write: (s) => { out += s; } }); return { code, out }; };
const capture = async (fn) => {
  const lines = []; const orig = console.log; const ow = process.stdout.write.bind(process.stdout);
  console.log = (...a) => lines.push(a.join(' ')); process.stdout.write = (s) => { lines.push(String(s)); return true; };
  try { await fn(); } finally { console.log = orig; process.stdout.write = ow; }
  return lines.join('\n');
};

function seedTranscripts() {
  writeSession(repo, SID, [owner(0, 'APP-OBJECTIVE build the exporter', repo), answer(2, 'Which format?', 'CSV with BOM', repo)]);
  writeSession(repo, 'older-app', [owner(-200, 'OLD-APP-OBJECTIVE', repo)]);
  writeSession(other, 'other-sess', [owner(30, 'OTHER-PROJECT-OBJECTIVE leak', other), answer(31, 'Deploy?', 'FOREIGN-ANSWER yes', other)]);
}

describe('the distinct ukit:advisor route stays supported', () => {
  // V5-07 #202 #403
  it('ukit advisor status and context run and return their exact output shapes', async () => {
    seedTranscripts();
    const status = await capture(() => runAdvisor({ argv: ['status'], homeDir: base, env }));
    expect(status).toMatch(/\[UKit\] Advisor skill: missing — .*ukit-advisor/);
    expect(status).toMatch(/\[UKit\] Advisor alias: not installed — Codex home .* not found/);
    const { code, out } = await cli(['--json', '--cwd', repo]);
    expect(code).toBe(0);
    const j = JSON.parse(out);
    expect(j.schema).toBe(READER_SCHEMA);
    expect(j.status).toBe('ok');
    expect(Object.keys(j.session).sort()).toEqual(['file', 'lastActivity', 'match', 'selectedBy', 'sessionId']);
    expect(j.session.sessionId).toBe(SID);
    const text = await capture(() => runAdvisor({ argv: ['context', '--cwd', repo], homeDir: base, env }));
    expect(text).toContain(`session: ${SID} (match=exact, chọn theo latest meaningful activity)`);
    expect(text).toContain('APP-OBJECTIVE build the exporter');
  });

  // V5-07 #204
  it('automatic transcript selection is scoped to the current project and read-only', async () => {
    seedTranscripts();
    const before = { ...snapshot(config), ...snapshot(repo) };
    const r = await read({ cwd: path.join(repo, 'src') });
    expect(r.status).toBe('ok');
    expect(r.project).toBe(repo);
    expect(r.session.sessionId).toBe(SID);
    expect(JSON.stringify(r.context)).not.toContain('OTHER-PROJECT-OBJECTIVE');
    expect({ ...snapshot(config), ...snapshot(repo) }).toEqual(before);
  });

  // V5-07 #205
  it('manual input still selects by session id or explicit project, and rejects both together', async () => {
    seedTranscripts();
    const bySid = await read({ cwd: repo, sessionId: 'older-app' });
    expect(bySid.session).toMatchObject({ sessionId: 'older-app', selectedBy: 'session-id' });
    expect(JSON.stringify(bySid.context)).toContain('OLD-APP-OBJECTIVE');
    const byProject = await read({ cwd: repo, projectPath: other });
    expect(byProject).toMatchObject({ status: 'ok', project: other });
    expect(byProject.session.sessionId).toBe('other-sess');
    const both = await cli(['--session', SID, '--project', other]);
    expect(both.code).toBe(2);
    expect(both.out).toContain('use either --session or --project, not both');
  });

  // V5-07 #406
  it('an unavailable advisor surface is reported at its boundary without invented state, and Sol still runs', async () => {
    fs.rmSync(path.join(config, 'projects'), { recursive: true, force: true });
    const { code, out } = await cli(['--cwd', repo]);
    expect(code).toBe(0);
    expect(out).toContain('status: no-session');
    expect(out).toContain(`reason: no Claude Code projects folder under ${config}`);
    expect(out).toMatch(/không đủ bằng chứng để chọn đúng một phiên — không đoán/);
    expect(out).not.toMatch(/^session: /m);
    await say('Goal.');
    expect((await ask()).status).toBe('done');
  });
});

describe('both routes side by side', () => {
  // V5-07 #404
  it('no unrelated transcript or project context enters either route', async () => {
    seedTranscripts();
    await journal.recordPrompt({ projectRoot: repo, sessionKey: 'older-app', sessionId: 'older-app', text: 'JOURNAL-OTHER-SESSION goal', origin: 'user' });
    await say('Ship the exporter.');
    await ask();
    const packet = calls()[0].input;
    expect(packet).toContain('Q: Which format? → A: CSV with BOM');
    for (const leak of ['FOREIGN-ANSWER', 'OTHER-PROJECT-OBJECTIVE', 'JOURNAL-OTHER-SESSION', "'other'"]) expect(packet).not.toContain(leak);
    const r = await read({ cwd: repo });
    const ctx = JSON.stringify(r.context);
    for (const leak of ['FOREIGN-ANSWER', 'OTHER-PROJECT-OBJECTIVE', 'OLD-APP-OBJECTIVE']) expect(ctx).not.toContain(leak);
  });

  // V5-07 #214
  it('distinct entry-point contracts: each route keeps its own schema and neither changes the other state', async () => {
    seedTranscripts();
    await say('Goal.');
    const readerBefore = JSON.stringify((await read({ cwd: repo })).context);
    const sol = await ask();
    expect(sol).toMatchObject({ status: 'done', taskKey: 'session', assessment: 'on-track' });
    expect(sol.schema).toBeUndefined();
    const ledgerBefore = fs.readFileSync(adv.advisorStateFile(repo, SID), 'utf8');
    const r = await read({ cwd: repo });
    expect(r.schema).toBe(READER_SCHEMA);
    expect(JSON.stringify(r.context)).toBe(readerBefore);
    await cli(['--json', '--cwd', repo]);
    expect(fs.readFileSync(adv.advisorStateFile(repo, SID), 'utf8')).toBe(ledgerBefore);
    expect(fs.existsSync(path.join(base, '.agents'))).toBe(false);
  });

  // V5-07 #219
  it('a verified Sol answer is reused unchanged after the ukit:advisor route reads the same project', async () => {
    seedTranscripts();
    await say('Goal.');
    const first = await ask();
    await cli(['--cwd', repo]);
    await runAdvisor({ argv: ['status'], homeDir: base, env }).catch(() => {});
    const again = await ask();
    expect(again).toMatchObject({ cached: true, callId: first.callId });
    expect(calls()).toHaveLength(1);
  });
});

// @test-size medium
// bh24 x6-text review fixes: text given once per context epoch is only recorded as given when it reached the model
// whole, and every later short form can find the full text again.
// - The 4,000-character UserPromptSubmit cap (hook-chain-runner.mjs) cuts the latest lines: a run whose output was cut
//   takes back the marks its steps wrote; an uncut run keeps them.
// - The full text is kept on disk (givenFile); without that file the text counts as not given.
// - Records no session touched for 7 days are pruned when an epoch resets.
// - An omp branch or tree move (session_branch / session_tree) starts a new epoch.
// - The short report-duty line names the kept file.
// - A long session id (omp transcript path) is hashed, not cut, so two sessions never share a record.
// Category: integration (7 cases, one temp project per case, removed after each).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  givenFile, markGiven, pruneGiven, resetEpoch, wasGiven,
} from '../../template_project/.claude/ukit/runtime/epoch-once.mjs';
import { runSessionBranch } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { languageInstruction } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

const RUNNER = path.resolve('template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const EPOCH = pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/epoch-once.mjs')).href;
const DAY = 24 * 60 * 60 * 1000;
let dir;

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x6-fallback-')));
  fs.mkdirSync(path.join(dir, '.claude/hooks'), { recursive: true });
  // A step that writes LINES lines of about 95 characters and marks them given, as the router does.
  fs.writeFileSync(path.join(dir, '.claude/hooks/mark.mjs'), [
    `import { markGiven } from ${JSON.stringify(EPOCH)};`,
    'export async function runHook({ payload, projectRoot, env }) {',
    '  const text = Array.from({ length: Number(env.LINES) }, (_, i) => `line ${i} ${"x".repeat(88)}`).join("\\n");',
    '  markGiven(projectRoot, payload.session_id, "big", text);',
    '  return { code: 0, stdout: `${text}\\n`, stderr: "" };',
    '}',
    '',
  ].join('\n'));
});
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });

const runPrompt = (sid, lines) => spawnSync(process.execPath, [RUNNER, '--emit-verdict', '-', `${path.join(dir, '.claude/hooks/mark.mjs')}:8`], {
  cwd: dir,
  input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: dir, prompt: 'x' }),
  env: { ...process.env, LINES: String(lines) },
  encoding: 'utf8',
  timeout: 30000,
});
const record = (sid) => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, `.ukit/storage/cache/given/${sid}.json`), 'utf8')); } catch { return null; }
};

describe('once per context epoch: fallbacks', () => {
  it('a prompt context under the cap keeps the mark of its step', () => {
    const r = runPrompt('s10', 10);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('line 9 ');
    expect(Object.keys(record('s10') ?? {})).toEqual(['big']);
  });

  it('a prompt context the cap cuts takes the marks of the run back', () => {
    const r = runPrompt('s60', 60);
    expect(r.status).toBe(0);
    expect(r.stdout.length).toBeLessThan(60 * 95);
    expect(record('s60')).toBeNull();
  });

  it('keeps the full text in the named file and treats the text as not given once that file is gone', () => {
    markGiven(dir, 's1', 'brief', 'short', 'the full brief');
    const file = givenFile('s1', 'brief');
    expect(file).toBe('.ukit/storage/cache/given/s1/brief.md');
    expect(fs.readFileSync(path.join(dir, file), 'utf8')).toBe('the full brief');
    expect(wasGiven(dir, 's1', 'brief', 'short')).toBe(true);
    fs.renameSync(path.join(dir, file), path.join(dir, `${file}.moved`));
    expect(wasGiven(dir, 's1', 'brief', 'short')).toBe(false);
  });

  it('prunes records older than 7 days and keeps fresh ones', () => {
    markGiven(dir, 'old', 'a', 'A');
    markGiven(dir, 'new', 'a', 'A');
    const given = path.join(dir, '.ukit/storage/cache/given');
    const then = new Date(Date.now() - 8 * DAY);
    for (const name of ['old.json', 'old']) fs.utimesSync(path.join(given, name), then, then);
    pruneGiven(dir);
    expect(fs.readdirSync(given).sort()).toEqual(['new', 'new.json']);
    resetEpoch(dir, 'new');
    expect(wasGiven(dir, 'new', 'a', 'A')).toBe(false);
  });

  it('an omp branch or tree move resets the epoch of its session', async () => {
    markGiven(dir, 'om1', 'x', 'TEXT');
    await runSessionBranch({}, { projectRoot: dir, context: { sessionManager: { getSessionId: () => 'om1' } } });
    expect(wasGiven(dir, 'om1', 'x', 'TEXT')).toBe(false);
    markGiven(dir, 'om1', 'x', 'TEXT');
    await runSessionBranch({ sessionId: 'om1' }, { projectRoot: dir });
    expect(wasGiven(dir, 'om1', 'x', 'TEXT')).toBe(false);
  });

  it('two long session ids with the same first 80 characters keep separate records', () => {
    const a = `/home/u/.omp/agent/sessions/${'p'.repeat(60)}/2026-12-30_aaaa.jsonl`;
    const b = a.replace('aaaa', 'bbbb');
    expect(givenFile(a, 'x')).not.toBe(givenFile(b, 'x'));
    markGiven(dir, a, 'x', 'TEXT');
    expect(wasGiven(dir, a, 'x', 'TEXT')).toBe(true);
    expect(wasGiven(dir, b, 'x', 'TEXT')).toBe(false);
  });

  it('the short report duty line names the file with the full duties', () => {
    const file = '.ukit/storage/cache/given/s1/final-report.md';
    const again = languageInstruction({ lang: 'vi', cached: false, promptId: 'p', delivery: 'vi', again: true, againFile: file });
    expect(again).toContain(`No longer in view? Read ${file}.`);
    const first = languageInstruction({ lang: 'vi', cached: false, promptId: 'p', delivery: 'vi' });
    expect(first).not.toContain('No longer in view?');
  });
});

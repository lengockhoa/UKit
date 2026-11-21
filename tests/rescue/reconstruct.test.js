import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  RESCUE, tmpProject, rm, userLine, assistantText, toolUse, toolResult, writeTranscript, writeLedger,
} from './wpR3Helpers.js';
import { FAKE_KEY } from './helpers.js';

const rc = await import(pathToFileURL(path.join(RESCUE, 'reconstruct.mjs')).href);
const roots = [];
const mk = (o) => { const r = tmpProject(o); roots.push(r); return r; };
afterEach(() => { while (roots.length) rm(roots.pop()); });
const find = (recon, kind) => recon.items.filter((i) => i.kind === kind);

describe('reconstructMission (WP-R3)', () => {
  it('case 7: full transcript yields verbatim, redacted prompts and skips hook/meta entries', async () => {
    const root = mk();
    const t = writeTranscript(root, [
      userLine('Please add the login page. Acceptance: tests must pass.'),
      userLine('<system-reminder>hook noise</system-reminder>'),
      userLine('meta thing', { isMeta: true }),
      userLine('[ukit] injected advisory'),
      assistantText('Done, everything works.'),
      userLine(`use key ${FAKE_KEY} now`),
    ]);
    const r = await rc.reconstructMission({ projectRoot: root, transcriptPath: t, sessionId: 's1' });
    const prompts = find(r, 'prompt');
    expect(prompts.map((p) => p.class)).toEqual(['RECOVERED_FROM_SOURCE', 'RECOVERED_FROM_SOURCE']);
    expect(prompts).toHaveLength(2);
    expect(prompts[0].text).toContain('login page');
    expect(JSON.stringify(r)).not.toContain(FAKE_KEY);
    expect(prompts[1].text).toContain('[REDACTED');
  });

  it('assistant claims and todos marked completed stay INFERRED_UNVERIFIED, never VERIFIED', async () => {
    const root = mk();
    const t = writeTranscript(root, [
      userLine('Build X'),
      toolUse('tu1', 'TodoWrite', { todos: [{ content: 'write code', status: 'completed' }, { content: 'ship', status: 'pending' }] }),
      toolResult('tu1'),
      assistantText('All tests pass and the migration is applied.'),
    ]);
    const r = await rc.reconstructMission({ projectRoot: root, transcriptPath: t, sessionId: 's2' });
    expect(find(r, 'todo').map((i) => i.class)).toEqual(['INFERRED_UNVERIFIED', 'INFERRED_UNVERIFIED']);
    expect(find(r, 'assistant-claim')[0].class).toBe('INFERRED_UNVERIFIED');
    expect(r.items.filter((i) => i.class === 'VERIFIED')).toHaveLength(0);
  });

  it('case 12: a passing ledger receipt is VERIFIED and a migration receipt is flagged as applied', async () => {
    const root = mk();
    writeLedger(root, 's3', [
      { ts: 1, kind: 'verification', success: true, exitCode: 0, command: 'yarn db:migrate' },
      { ts: 2, kind: 'verification', success: false, exitCode: 1, command: 'yarn test' },
    ]);
    const r = await rc.reconstructMission({ projectRoot: root, sessionId: 's3' });
    const rec = find(r, 'receipt');
    expect(rec).toHaveLength(1);
    expect(rec[0].class).toBe('VERIFIED');
    expect(rec[0].migration).toBe(true);
    expect(find(r, 'failure')[0].class).toBe('RECOVERED_FROM_SOURCE');
  });

  it('case 13: dirty git is recovered from source with HEAD and branch', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'b.txt'), 'new');
    const r = await rc.reconstructMission({ projectRoot: root });
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    expect(r.git).toMatchObject({ ok: true, head, branch: 'main', dirty: 1 });
    expect(find(r, 'git-dirty')[0].class).toBe('RECOVERED_FROM_SOURCE');
  });

  it('cases 10/11: tool calls and subagents without a result are UNKNOWN', async () => {
    const root = mk();
    const t = writeTranscript(root, [
      userLine('go'),
      toolUse('a1', 'Bash', { command: 'rm x' }),
      toolResult('a1'),
      toolUse('b2', 'Bash', { command: 'yarn migrate' }),
      toolUse('c3', 'Task', { prompt: 'long job' }),
    ]);
    const r = await rc.reconstructMission({ projectRoot: root, transcriptPath: t });
    expect(find(r, 'tool-unresolved').map((i) => i.class)).toEqual(['UNKNOWN']);
    expect(find(r, 'subagent-active').map((i) => i.class)).toEqual(['UNKNOWN']);
  });

  it('case 8: a corrupted transcript line is skipped and the rest is recovered', async () => {
    const root = mk();
    const t = writeTranscript(root, [userLine('first goal'), '{"type":"user","message":{"content":"trunc\n', userLine('second goal')]);
    const r = await rc.reconstructMission({ projectRoot: root, transcriptPath: t });
    expect(find(r, 'prompt').map((p) => p.text)).toEqual(['first goal', 'second goal']);
    expect(r.notes.join(' ')).toContain('skipped');
  });

  it('case 9: a journaled prompt never seen in the transcript is flagged pending execution', async () => {
    const root = mk();
    const t = writeTranscript(root, [userLine('old request', { timestamp: '2026-01-01T00:00:00Z' })]);
    const mdir = path.join(root, '.ukit', 'storage', 'mission');
    fs.mkdirSync(path.join(mdir, 'M-1'), { recursive: true });
    fs.writeFileSync(path.join(mdir, 'active.json'), JSON.stringify({ v: 1, activeMissionId: 'M-1', sessions: {} }));
    const { recordPrompt } = await import(pathToFileURL(path.join(RESCUE, '..', 'mission', 'journal.mjs')).href);
    await recordPrompt({ projectRoot: root, missionId: 'M-1', text: 'never executed request', ts: Date.parse('2026-06-01T00:00:00Z') });
    const r = await rc.reconstructMission({ projectRoot: root, transcriptPath: t });
    const pending = find(r, 'prompt').filter((p) => p.pendingExecution);
    expect(pending).toHaveLength(1);
    expect(pending[0].text).toContain('never executed');
  });

  it('case 27: no recoverable prompt yields UNKNOWN, not an invented goal', async () => {
    const root = mk();
    const r = await rc.reconstructMission({ projectRoot: root, transcriptPath: path.join(root, 'missing.jsonl') });
    expect(find(r, 'prompt')).toHaveLength(0);
    expect(find(r, 'prompt-missing')[0].class).toBe('UNKNOWN');
  });

  it('never modifies the transcript', async () => {
    const root = mk();
    const t = writeTranscript(root, [userLine('keep me')]);
    const before = fs.readFileSync(t);
    const mtime = fs.statSync(t).mtimeMs;
    await rc.reconstructMission({ projectRoot: root, transcriptPath: t });
    expect(fs.readFileSync(t).equals(before)).toBe(true);
    expect(fs.statSync(t).mtimeMs).toBe(mtime);
  });

  it('case 5: a 50 MB transcript streams with heap growth < 64 MB', async () => {
    const root = mk({ git: false });
    const t = path.join(root, 'big.jsonl');
    const fd = fs.openSync(t, 'w');
    const filler = assistantText('x'.repeat(2000));
    const chunk = Array.from({ length: 500 }, (_, i) => (i % 50 === 0 ? userLine(`prompt ${i} ${'y'.repeat(300)}`) : filler)).join('');
    for (let written = 0; written < 50 * 1024 * 1024; written += chunk.length) fs.writeSync(fd, chunk);
    fs.closeSync(fd);
    expect(fs.statSync(t).size).toBeGreaterThan(50 * 1024 * 1024);
    globalThis.gc?.();
    const base = process.memoryUsage().heapUsed;
    let peak = base;
    const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().heapUsed); }, 10);
    const r = await rc.scanTranscript(t);
    clearInterval(timer);
    peak = Math.max(peak, process.memoryUsage().heapUsed);
    expect(r.ok).toBe(true);
    expect(r.promptCount).toBeGreaterThan(100);
    expect(r.prompts.length).toBeLessThanOrEqual(rc.PROMPT_KEEP_TAIL + 1);
    expect((peak - base) / 1024 / 1024).toBeLessThan(64);
  }, 120000);
});

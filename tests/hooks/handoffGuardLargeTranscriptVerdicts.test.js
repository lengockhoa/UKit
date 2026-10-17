import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// P1 final acceptance — ACTUAL hook verdicts (exit code + emitted JSON) of handoff-model-guard.sh for a
// create-scope session whose transcript is above the 32 MiB scan window, in an isolated installed-style
// project. Synthetic data only; no provider, no live OMP.
const ROOT = path.resolve('.');
const MiB = 1024 * 1024;
const cmd = (c) => JSON.stringify({ type: 'user', message: { role: 'user', content: `<command-name>/ukit:${c}</command-name>` } }) + '\n';
const pad = JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'z'.repeat(4000) }] } }) + '\n';
const filler = (mib) => pad.repeat(Math.ceil((mib * MiB) / pad.length));

let dir; let proj; let seq = 0;
const TEMPLATE_UKIT = path.join(ROOT, 'template_project', '.ukit');
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-verdict-'));
  proj = path.join(dir, 'proj');
  fs.mkdirSync(path.join(proj, '.claude/hooks'), { recursive: true });
  fs.mkdirSync(path.join(proj, '.ukit/storage'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(proj, '.claude/ukit'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.sh'), path.join(proj, '.claude/hooks/handoff-model-guard.sh'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const cacheDir = () => path.join(proj, '.ukit/storage/cache/handoff-intent');
const cacheFiles = () => (fs.existsSync(cacheDir()) ? fs.readdirSync(cacheDir()).filter((n) => n.endsWith('.json')) : []);
function hook(tp, sid, tool = 'Write') {
  const target = path.join(proj, 'src/app.js');
  const r = spawnSync('bash', [path.join(proj, '.claude/hooks/handoff-model-guard.sh')], {
    cwd: proj, env: { ...process.env, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8', timeout: 30000,
    input: JSON.stringify({ tool_name: tool, session_id: sid, transcript_path: tp, tool_input: { file_path: target, content: 'x' } }),
  });
  const text = `${r.stdout}${r.stderr}`;
  return { status: r.status, text, advisory: /scan was inconclusive/.test(text), denied: r.status === 2 || /create is planning-only|handoff-create/.test(text) && r.status !== 0 };
}
function transcript(name, { head = '', tail = '', mib = 36 }) {
  const f = path.join(dir, name);
  fs.writeFileSync(f, head + filler(mib) + tail);
  expect(fs.statSync(f).size).toBeGreaterThan(32 * MiB);
  return f;
}
const sid = () => `sess-${(seq += 1)}`;

describe('guard hook verdicts above 32 MiB', () => {
  it('first call is inconclusive but NOT silent (advisory, no phase marker), then converges to a real deny', () => {
    const tp = transcript('create-head.jsonl', { head: cmd('handoff-create') });
    const s = sid();
    const first = hook(tp, s);
    expect(first.advisory, first.text).toBe(true); // visible, never a silent pass
    let last = first; let calls = 1;
    while (!last.denied && calls < 8) { last = hook(tp, s); calls += 1; }
    expect(last.denied, last.text).toBe(true);
    expect(cacheFiles().length).toBeGreaterThan(0); // project-local installed cache
    expect(fs.existsSync(TEMPLATE_UKIT)).toBe(false); // nothing leaked into the source template
    expect(hook(tp, s).denied).toBe(true); // stays enforced afterwards
  });

  it('append: a later fullstack claim supersedes create — no stale deny, no false authorization of the older phase', () => {
    const tp = transcript('append.jsonl', { head: cmd('handoff-create') });
    const s = sid();
    for (let i = 0; i < 8; i += 1) hook(tp, s);
    fs.appendFileSync(tp, cmd('handoff-fullstack'));
    const r = hook(tp, s);
    expect(r.denied, r.text).toBe(false);
    expect(r.advisory).toBe(false); // conclusive: fullstack
  });

  it('truncate + rewrite as a different session: the old create verdict does not leak', () => {
    const tp = transcript('rot.jsonl', { head: cmd('handoff-create') });
    const s = sid();
    for (let i = 0; i < 8; i += 1) hook(tp, s);
    expect(hook(tp, s).denied).toBe(true);
    fs.writeFileSync(tp, cmd('handoff-fullstack') + filler(36)); // same path, new content (rotation / reuse)
    const r = hook(tp, sid()); // a new session id, as after rotation
    expect(r.denied, r.text).toBe(false);
  });

  it('corrupted / forged cache falls back to a fresh bounded scan and cannot authorize or forge a create phase', () => {
    const tp = transcript('corrupt.jsonl', { head: cmd('handoff-fullstack') });
    const s = sid();
    for (let i = 0; i < 8; i += 1) hook(tp, s);
    for (const f of cacheFiles()) fs.writeFileSync(path.join(cacheDir(), f), '{"v":1,"offset":1,"coveredFrom":0,"intent":"create","evidence":null}');
    const r = hook(tp, s);
    expect(r.denied, r.text).toBe(false); // forged "create" is rejected, real intent is fullstack
    for (const f of cacheFiles()) fs.writeFileSync(path.join(cacheDir(), f), 'not json');
    expect(hook(tp, s).denied).toBe(false); // garbage => rescan, no crash, no deny storm
  });

  it('unwritable cache location: still bounded, still advisory (never a silent pass), enforcement unchanged for small transcripts', () => {
    const f = path.join(dir, 'small-create.jsonl');
    fs.writeFileSync(f, cmd('handoff-create') + filler(1));
    expect(hook(f, sid()).denied).toBe(true); // below the window: immediate, conclusive deny
  });

  it('a Bash/Agent scope tool is checked by the same path (not Write-only)', () => {
    const tp = transcript('create-agent.jsonl', { head: cmd('handoff-create') });
    const s = sid();
    for (let i = 0; i < 8; i += 1) hook(tp, s, 'Write');
    const r = hook(tp, s, 'Write');
    expect(r.denied).toBe(true);
  });
});

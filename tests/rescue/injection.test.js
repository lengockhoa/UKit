import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { RESCUE, tmpProject, rm, userLine, writeTranscript } from './wpR3Helpers.js';
import { loadFixtures } from './helpers.js';
import { runHook as stopFailure } from '../../template_project/.claude/hooks/stop-failure-rescue.mjs';
import { readRescueInjection, capSummaryInstructions } from '../../template_project/.claude/ukit/runtime/reinject-context.mjs';
import { capPromptInjection } from '../../template_project/.claude/ukit/runtime/prompt-injection-cap.mjs';

const roots = [];
const mk = (o) => { const r = tmpProject(o); roots.push(r); return r; };
afterEach(() => { while (roots.length) rm(roots.pop()); });
const bd = await import(pathToFileURL(path.join(RESCUE, 'bundle.mjs')).href);

describe('aggregate UserPromptSubmit cap (WP-R3)', () => {
  it('case 21: keeps ACTION/STOP/BLOCKED/WAITING ON YOU lines, trims advisory lines, appends notice', () => {
    const adv = Array.from({ length: 80 }, (_, i) => `advisory line ${i} ${'a'.repeat(60)}`);
    const text = [
      '[ukit-shell-watch] ACTION kill pid 42', ...adv.slice(0, 40), 'STOP: owner stop', ...adv.slice(40),
      'BLOCKED: gate', 'WAITING ON YOU: run x',
      '--- BEGIN PROJECT_IMPORTANT.md ---', 'rule one '.repeat(30), '--- END PROJECT_IMPORTANT.md ---',
    ].join('\n');
    const out = capPromptInjection(text, 4000);
    for (const must of ['[ukit-shell-watch] ACTION kill pid 42', 'STOP: owner stop', 'BLOCKED: gate', 'WAITING ON YOU: run x', 'rule one', 'END PROJECT_IMPORTANT']) {
      expect(out).toContain(must);
    }
    expect(out).toMatch(/\[ukit\] \d+ chars of advisory context trimmed/);
    expect(out.includes('advisory line 79')).toBe(false);
    expect(out.includes('advisory line 0 ')).toBe(true);
  });
  it('leaves short text untouched', () => {
    expect(capPromptInjection('hello', 4000)).toBe('hello');
  });
  it('a JSON answer longer than the cap stays one readable JSON document', () => {
    const answer = `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'line\n'.repeat(1500) } })}\n`;
    expect(capPromptInjection(answer, 4000)).toBe(answer);
  });
  it('end to end: the runner caps a UserPromptSubmit chain per config', () => {
    const root = mk({ git: false });
    const hooks = path.join(root, '.claude', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    fs.mkdirSync(path.join(root, '.claude/ukit/runtime'), { recursive: true });
    fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ compact: { maxPromptInjectionChars: 600 } }));
    const script = path.join(hooks, 'noisy.sh');
    fs.writeFileSync(script, "#!/bin/bash\necho '[ukit-shell-watch] ACTION kill'\nfor i in $(seq 1 60); do echo \"noise $i nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn\"; done\n", { mode: 0o755 });
    const runner = path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
    const r = spawnSync('node', [runner, '--emit-verdict', JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: root }), `${script}:5`], { encoding: 'utf8' });
    expect(r.stdout).toContain('[ukit-shell-watch] ACTION kill');
    expect(r.stdout).toMatch(/chars of advisory context trimmed/);
    expect(r.stdout.length).toBeLessThan(900);
  });
});

describe('rescue bundle injection (WP-R3)', () => {
  const seed = async (root, createdAt) => {
    const b = bd.buildBundle({ projectRoot: root, sessionId: 'old', git: { ok: true, head: 'b'.repeat(40), branch: 'main', dirty: 0 }, items: [{ kind: 'prompt', id: 'T1', text: 'ship it', class: 'RECOVERED_FROM_SOURCE' }] });
    const w = await bd.writeBundle(root, b);
    if (createdAt) {
      const l = JSON.parse(fs.readFileSync(w.latestPath, 'utf8'));
      fs.writeFileSync(w.latestPath, JSON.stringify({ ...l, createdAt }));
    }
    return b;
  };
  it('injects once per session (hash dedupe) and again for a new session', async () => {
    const root = mk({ git: false });
    const b = await seed(root);
    expect(await readRescueInjection(root, 'sess-A')).toBe(b.text);
    expect(await readRescueInjection(root, 'sess-A')).toBe('');
    expect(await readRescueInjection(root, 'sess-B')).toBe(b.text);
  });
  it('ignores a bundle older than 24h and a missing bundle', async () => {
    const root = mk({ git: false });
    expect(await readRescueInjection(root, 's')).toBe('');
    await seed(root, new Date(Date.now() - 25 * 3600 * 1000).toISOString());
    expect(await readRescueInjection(root, 's')).toBe('');
  });
  it('PreCompact summary instructions are capped at 4000 chars', () => {
    expect(capSummaryInstructions('x'.repeat(9000)).length).toBeLessThanOrEqual(4000);
    expect(capSummaryInstructions('short')).toBe('short');
  });
  it('SessionStart hook emits the bundle inside the 10k host cap', async () => {
    const root = mk({ git: false });
    const b = await seed(root);
    const script = path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/runtime/reinject-context.mjs');
    const input = JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: 'sx' });
    const r = spawnSync('node', [script], { cwd: root, input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
    expect(r.stdout).toContain(bd.HEADER);
    expect(r.stdout.length).toBeLessThanOrEqual(10000);
    expect(b.text.length).toBeLessThanOrEqual(6000);
  });
});

describe('stop-failure-rescue bundle hookup (WP-R3)', () => {
  it('case 6/7: an overflow failure writes a bundle + latest.json from the transcript, fail-open', async () => {
    const root = mk();
    const t = writeTranscript(root, [userLine('Implement feature Q. Acceptance: tests pass.')]);
    const F = loadFixtures();
    const r = await stopFailure({ projectRoot: root, payload: { ...F.incident, session_id: 'sf1', transcript_path: t }, deadlineMs: 5000 });
    expect(r.code).toBe(0);
    const latest = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/rescue/latest.json'), 'utf8'));
    expect(fs.readFileSync(latest.bundlePath, 'utf8')).toContain('feature Q');
    const ev = fs.readFileSync(path.join(root, '.ukit/storage/rescue/events.jsonl'), 'utf8');
    expect(ev).toContain('OFFLINE_CONTEXT_REBUILT');
  });
});

// Wiring: the [ukit-update] line reaches Claude (JSON), omp (text) and Codex (`mission restore`), once per session.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/shell-watch.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { cacheFileFor, MARKER } from '../../template_project/.claude/ukit/runtime/update-notice.mjs';

let root; let home; let saved;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'updw-proj-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'updw-home-'));
  fs.mkdirSync(path.join(root, '.claude', 'ukit', '.ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', '.ukit', 'install.json'), JSON.stringify({ version: '5.2.20' }));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ shellWatch: { enabled: false } }));
  const f = cacheFileFor(home); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ checkedAt: Date.now(), latest: '5.2.32' }));
  saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true });
});

describe('update reminder wiring', () => {
  it('Claude: additionalContext carries the line once per session', async () => {
    const a = await runHook({ projectRoot: root, payload: { session_id: 'c1' }, env: {} });
    const ctx = JSON.parse(a.stdout).hookSpecificOutput.additionalContext;
    expect(ctx).toContain(MARKER);
    expect(ctx).toContain('5.2.20');
    expect(ctx).toContain('npm đã có 5.2.32');
    expect((await runHook({ projectRoot: root, payload: { session_id: 'c1' }, env: {} })).stdout).toBe('');
  });

  it('omp: plain text line', async () => {
    const a = await runHook({ projectRoot: root, payload: { session_id: 'o1', ukit_harness: 'omp' }, env: {} });
    expect(a.stdout.startsWith(MARKER)).toBe(true);
  });

  it('Codex: mission restore prints the line even with no active mission', async () => {
    const lines = [];
    await runMission({ projectRoot: root, argv: ['restore'], log: (l) => lines.push(String(l)) });
    expect(lines.some((l) => l.startsWith(MARKER) && l.includes('5.2.32'))).toBe(true);
  });
});

describe('update reminder deadlines', () => {
  it('a never-resolving notice cannot drop the shell-watch ACTION line or outlive the slot', async () => {
    const t0 = Date.now();
    const out = await runHook({
      projectRoot: root, payload: { session_id: 'd1' }, env: {}, deadlineMs: 600,
      runShellWatch: async () => '[ukit-shell-watch] ACTION before the new prompt: x',
      updateNoticeModule: { getUpdateNotice: () => new Promise(() => {}) },
    });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(JSON.parse(out.stdout).hookSpecificOutput.additionalContext).toBe('[ukit-shell-watch] ACTION before the new prompt: x');
  });

  it('a stalled "shown" marker write is bounded by the slot and the line is still delivered', async () => {
    const t0 = Date.now();
    const out = await runHook({
      projectRoot: root, payload: { session_id: 'd2' }, env: {}, deadlineMs: 600,
      runShellWatch: async () => '',
      updateNoticeModule: { getUpdateNotice: async () => `${MARKER} x`, markNoticeShown: () => new Promise(() => {}) },
    });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(out.stdout).toContain(MARKER);
  });
});

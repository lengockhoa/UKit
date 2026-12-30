import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const HOOK = path.resolve('template_project/.claude/ukit/runtime/reinject-context.mjs');

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value), 'utf8');
}

function route(sessionId, line, extra = {}) {
  return { sessionId, ts: Date.now(), source: 'skill-router', routeSummary: { line }, ...extra };
}

function precompact(root, sessionId) {
  return spawnSync(process.execPath, [HOOK], {
    cwd: root,
    input: JSON.stringify({ hook_event_name: 'PreCompact', trigger: 'auto', custom_instructions: '', session_id: sessionId, cwd: root }),
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: root, USERPROFILE: root },
  });
}

describe('PreCompact with a parallel session in the same project', () => {
  let root;
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  async function setup(sidecarA) {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh5322-precompact-'));
    // Session B routed last, so it owns the single-slot shared file.
    await writeJson(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), route('session-B', 'task=simple | targets=README.md'));
    if (sidecarA) await writeJson(path.join(root, '.ukit', 'storage', 'cache', 'route-state', 'session-A.json'), sidecarA);
  }

  it('keeps session A routed lane from its own per-session record', async () => {
    await setup(route('session-A', 'task=simple | targets=src/a.js'));
    const out = precompact(root, 'session-A').stdout;
    expect(out).toContain('Recent routed lane: targets=src/a.js');
    expect(out).not.toContain('targets=README.md');
  });

  it('ignores an interrupted per-session record', async () => {
    await setup(route('session-A', 'task=simple | targets=src/a.js', { routePublicationIncomplete: true }));
    const out = precompact(root, 'session-A').stdout;
    expect(out).not.toContain('targets=src/a.js');
    expect(out).not.toContain('targets=README.md');
  });

  it('ignores a per-session record that names another session', async () => {
    await setup(route('session-C', 'task=simple | targets=src/c.js'));
    const out = precompact(root, 'session-A').stdout;
    expect(out).not.toContain('targets=src/c.js');
    expect(out).not.toContain('targets=README.md');
  });

  it('still shows the owner session its own shared route', async () => {
    await setup(null);
    expect(precompact(root, 'session-B').stdout).toContain('Recent routed lane: targets=README.md');
  });
});

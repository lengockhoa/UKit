// v4 acceptance (migration): mixed v3/v4 project states converge to v4 on update; the retired
// Stop blocker is never reactivated and user hooks / files are preserved.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const STOP_FAMILY = ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle'];
const V3 = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v3-settings/settings-v3.10.4.json'), 'utf8'));
const USER_STOP = { hooks: [{ type: 'command', command: 'afplay /System/Library/Sounds/Glass.aiff' }] };
const USER_PRE = { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "$HOME/.vendor/guard.js"' }] };
const sha = (b) => createHash('sha256').update(b).digest('hex');
const OLD = '.claude/hooks/completion-gate.sh';

let project; let home;
beforeEach(() => {
  project = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mixed-'))), 'proj');
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mixed-home-')));
  fs.mkdirSync(project);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(path.dirname(project), { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

const put = (rel, c) => { const a = path.join(project, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); };
const cfg = () => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
  backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const run = () => runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig: cfg(), dryRun: false, homeDir: home });
const settings = () => JSON.parse(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8'));
const cmds = (hooks, ev) => (hooks?.[ev] || []).flatMap((g) => (g.hooks || []).map((h) => h.command));
const allCmds = (hooks) => Object.entries(hooks || {})
  .flatMap(([ev, gs]) => gs.flatMap((g) => (g.hooks || []).map((h) => `${ev}:${g.matcher ?? ''}:${h.command}`)));

function v3Settings() {
  const s = structuredClone(V3);
  s.hooks.Stop.push(USER_STOP);
  s.hooks.PreToolUse = [...(s.hooks.PreToolUse || []), USER_PRE];
  return s;
}
function expectConverged() {
  const s = settings();
  for (const ev of STOP_FAMILY) expect(cmds(s.hooks, ev).join('\n')).not.toMatch(/task-watchdog/);
  // v3.9 gate restored: exactly one completion-gate Stop registration plus the user's own hook
  expect(cmds(s.hooks, 'Stop').filter((c) => /completion-gate/.test(c))).toHaveLength(1);
  expect(cmds(s.hooks, 'Stop')).toContain(USER_STOP.hooks[0].command);
  expect(cmds(s.hooks, 'Stop')).toHaveLength(2);
  expect(s.hooks.PreToolUse).toContainEqual(USER_PRE);
  const all = allCmds(s.hooks);
  expect(new Set(all).size).toBe(all.length);
}

describe('mixed v3/v4 project converges to v4 on update', { timeout: 300_000 }, () => {
  it('v4 install.json + leftover v3 Stop registration + leftover v3 hook file', async () => {
    await run(); // genuine v4 state
    const v4Meta = JSON.parse(fs.readFileSync(path.join(project, '.claude/ukit/.ukit/install.json'), 'utf8'));
    expect(v4Meta.schemaVersion).toBe(2);
    // Regress to a mixed state: v3 settings (with Stop blocker) and an old v3 managed hook on disk,
    // while install.json still says v4.
    put('.claude/settings.json', JSON.stringify(v3Settings(), null, 2));
    put(OLD, '#!/bin/sh\n# v3 completion gate\nexit 2\n');
    put('.claude/skills/my-custom/SKILL.md', 'mine\n');
    put('docs/notes.md', '# docs\n');

    await run();

    expectConverged();
    expect(fs.readFileSync(path.join(project, '.claude/skills/my-custom/SKILL.md'), 'utf8')).toBe('mine\n');
    expect(fs.readFileSync(path.join(project, 'docs/notes.md'), 'utf8')).toBe('# docs\n');
    // v3.9 gate restored: registered exactly once (as the Stop hook), never duplicated by the leftover.
    expect(allCmds(settings().hooks).filter((c) => /completion-gate/.test(c))).toHaveLength(1);
  });

  it('v3 install.json (tracks the old gate) with some v4 files already present', async () => {
    // Fully v4 tree first, then rewrite install.json as v3 (schema 1, old gate tracked) and
    // restore the v3 settings, so v4 files coexist with a v3 manifest.
    await run();
    const gateBody = '#!/bin/sh\nexit 2\n';
    put(OLD, gateBody);
    put('.claude/settings.json', JSON.stringify(v3Settings(), null, 2));
    const metaPath = path.join(project, '.claude/ukit/.ukit/install.json');
    const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    delete m.schemaVersion;
    delete m.tombstones;
    m.version = '3.10.4';
    m.files = [...m.files.slice(0, 20), { p: OLD, t: 'hook', h: sha(gateBody) }];
    fs.writeFileSync(metaPath, JSON.stringify(m));
    put('docs/notes.md', '# docs\n');

    await run();

    expectConverged();
    // v3.9 gate restored: the installed completion-gate.sh is the template's (coordinator-delegating) body.
    const gate = fs.readFileSync(path.join(project, OLD), 'utf8');
    expect(gate).toContain('stop-coordinator.mjs');
    expect(gate).not.toContain('compatibility shim');
    const after = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    expect(after.schemaVersion).toBe(2);
    expect(fs.readFileSync(path.join(project, 'docs/notes.md'), 'utf8')).toBe('# docs\n');
    expect(fs.existsSync(path.join(project, '.claude/ukit/.ukit/install.journal.json'))).toBe(false);
  });

  it('a second update on the converged project is a no-op for settings', async () => {
    put('.claude/settings.json', JSON.stringify(v3Settings(), null, 2));
    await run();
    const once = fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8');
    await run();
    expect(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8')).toBe(once);
    expectConverged();
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// TASK-231 — SessionEnd hook for `ukit memory episode` (SPEC §7b).
// Contract: always exit 0, never emits decision JSON, runs `ukit memory episode`
// ONLY when `learning.episodes.autoWrite === true` in .ukit/storage/config.json
// AND `ukit` resolves on PATH. Exports UKIT_SESSION_ID from stdin session_id.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'session-episode.sh');
const LIVE_HOOK = path.join(ROOT, '.claude', 'hooks', 'session-episode.sh');
const TEMPLATE_SETTINGS = path.join(ROOT, 'template_project', '.claude', 'settings.json');
const LIVE_SETTINGS = path.join(ROOT, '.claude', 'settings.json');

const SPAWN_TIMEOUT_MS = 15_000;

let tmpDir;
let binDir;
let markerFile;

function writeConfig(config) {
  const dir = path.join(tmpDir, '.ukit', 'storage');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 2));
}

function installFakeUkit() {
  binDir = path.join(tmpDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  markerFile = path.join(tmpDir, 'ukit-called.txt');
  const script = [
    '#!/bin/bash',
    `echo "args:$*" >> "${markerFile}"`,
    `echo "sid:\${UKIT_SESSION_ID:-unset}" >> "${markerFile}"`,
    'exit 0',
  ].join('\n');
  fs.writeFileSync(path.join(binDir, 'ukit'), script, { mode: 0o755 });
}

function runHook({ input = {}, env = {} } = {}) {
  return spawnSync('bash', [HOOK], {
    cwd: tmpDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, PATH: `${binDir}:${process.env.PATH}`, ...env },
    input: typeof input === 'string' ? input : JSON.stringify(input),
    timeout: SPAWN_TIMEOUT_MS,
    encoding: 'utf8',
  });
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-session-episode-'));
  installFakeUkit();
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('session-episode hook gate', () => {
  it('exits 0 without invoking ukit when learning.episodes.autoWrite is absent', () => {
    writeConfig({ version: '1.4.0' });
    const res = runHook({ input: { session_id: 's1' } });
    expect(res.status).toBe(0);
    expect(fs.existsSync(markerFile)).toBe(false);
  });

  it('exits 0 without invoking ukit when autoWrite is false', () => {
    writeConfig({ learning: { episodes: { autoWrite: false } } });
    const res = runHook({ input: { session_id: 's1' } });
    expect(res.status).toBe(0);
    expect(fs.existsSync(markerFile)).toBe(false);
  });

  it('exits 0 without invoking ukit when config.json is missing entirely', () => {
    const res = runHook({ input: { session_id: 's1' } });
    expect(res.status).toBe(0);
    expect(fs.existsSync(markerFile)).toBe(false);
  });

  it('exits 0 on malformed stdin and config without throwing', () => {
    const res = runHook({ input: 'not-json{{{' });
    expect(res.status).toBe(0);
  });

  it('invokes `ukit memory episode` and exports UKIT_SESSION_ID when autoWrite is true', () => {
    writeConfig({ learning: { episodes: { autoWrite: true } } });
    const res = runHook({ input: { session_id: 'sess-42' } });
    expect(res.status).toBe(0);
    expect(fs.existsSync(markerFile)).toBe(true);
    const calls = fs.readFileSync(markerFile, 'utf8');
    expect(calls).toContain('args:memory episode');
    expect(calls).toContain('sid:sess-42');
  });

  it('still exits 0 when ukit is not on PATH', () => {
    writeConfig({ learning: { episodes: { autoWrite: true } } });
    fs.rmSync(path.join(binDir, 'ukit'));
    const res = runHook({ input: { session_id: 's1' } });
    expect(res.status).toBe(0);
    expect(fs.existsSync(markerFile)).toBe(false);
  });

  it('never emits decision JSON', () => {
    writeConfig({ learning: { episodes: { autoWrite: true } } });
    const res = runHook({ input: { session_id: 's1' } });
    expect(res.status).toBe(0);
    expect(res.stdout ?? '').not.toMatch(/"decision"\s*:/);
  });
});

describe('session-episode wiring', () => {
  it('settings.json registers session-episode.sh on SessionEnd in template and live mirror identically', () => {
    for (const settingsPath of [TEMPLATE_SETTINGS, LIVE_SETTINGS]) {
      const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      const commands = (settings.hooks?.SessionEnd ?? [])
        .flatMap((entry) => entry.hooks ?? [])
        .map((hook) => String(hook.command ?? ''));
      expect(commands.some((c) => c.includes('session-episode.sh'))).toBe(true);
    }
    const templateBlock = JSON.stringify(
      JSON.parse(fs.readFileSync(TEMPLATE_SETTINGS, 'utf8')).hooks.SessionEnd,
    );
    const liveBlock = JSON.stringify(
      JSON.parse(fs.readFileSync(LIVE_SETTINGS, 'utf8')).hooks.SessionEnd,
    );
    expect(liveBlock).toBe(templateBlock);
  });

  it('template and live hook files are byte-identical and executable', () => {
    expect(fs.readFileSync(HOOK).equals(fs.readFileSync(LIVE_HOOK))).toBe(true);
    for (const hookPath of [HOOK, LIVE_HOOK]) {
      const mode = fs.statSync(hookPath).mode;
      expect(mode & 0o111, `${hookPath} must be executable`).toBeGreaterThan(0);
    }
  });
});

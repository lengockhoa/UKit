// V5-04 / V5-12 / V5-13 wave 8: the ordinary installed path. A temp project gets the shipped `.claude/hooks` and
// `.claude/ukit` (copied once from template_project), the Claude/omp hook payloads go through the installed
// hook-chain-runner exactly as settings.json runs it, and the Codex path goes through the real `bin/ukit mission` CLI.
// Covers the real journal schema and entry points, scoped failure injection and recovery, discriminating conditions and
// config/host variations that change admission.
// Shared helpers for the w81InstalledPath*.test.js parts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

export { fs, os, path, spawnSync, fileURLToPath };

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BIN = path.join(REPO, 'bin', 'ukit');
export const tmp = [];
export let base;
export function installBase() {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-inst-base-')); tmp.push(base);
  fs.mkdirSync(path.join(base, '.claude'));
  for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(REPO, 'template_project', '.claude', d), path.join(base, '.claude', d), { recursive: true });
}
export function removeTmp() { while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); }

export const cleanEnv = (extra = {}) => {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(UKIT_|CLAUDE_|CODEX_|OMP_)/.test(k)) env[k] = v;
  return { ...env, ...extra };
};

export function project(config = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-inst-')); tmp.push(root);
  fs.mkdirSync(path.join(root, '.claude'));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  for (const d of ['hooks', 'ukit']) fs.symlinkSync(path.join(base, '.claude', d), path.join(root, '.claude', d));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  const hook = (payload) => {
    const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(root, '.claude/hooks/mission-capture.mjs')}:8`], {
      cwd: root, input: JSON.stringify({ session_id: 's1', ...payload }), encoding: 'utf8', env: cleanEnv({ CLAUDE_PROJECT_DIR: root }), timeout: 20000,
    });
    let verdict = null;
    const line = r.stdout.split('\n').find((l) => l.includes('permissionDecision'));
    if (line) verdict = JSON.parse(line).hookSpecificOutput;
    return { code: r.status, stdout: r.stdout, stderr: r.stderr, verdict };
  };
  const cli = (...argv) => {
    const r = spawnSync(process.execPath, [BIN, 'mission', ...argv], { cwd: root, encoding: 'utf8', env: cleanEnv(), timeout: 20000 });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const missionDir = () => {
    const d = path.join(root, '.ukit', 'storage', 'mission');
    return path.join(d, fs.readdirSync(d).find((n) => n.startsWith('M-')));
  };
  const events = () => fs.readFileSync(path.join(missionDir(), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const dispatches = () => events().filter((e) => e.kind === 'dispatch').map((e) => e.data);
  const endOf = (id) => events().find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data;
  const prompt = (text) => hook({ hook_event_name: 'UserPromptSubmit', prompt: text });
  const agent = (id, text, more = {}) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, prompt: text, ...more.input }, ...more.payload });
  const done = (id, ev = 'PostToolUse') => hook({ hook_event_name: ev, tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { status: 'completed' } });
  return { root, hook, cli, missionDir, events, dispatches, endOf, prompt, agent, done };
}


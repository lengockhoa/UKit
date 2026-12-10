// Shared harness for the w81InstalledConsumer*.test.js split (V5-04 / V5-12 / V5-13 wave 8): installed-consumer evidence. One real `ukit install --tools=claude,codex,omp` into a
// throwaway project with an isolated HOME (golden, cloned per case). Every case drives the operation through the entry
// point a consumer actually uses: the hook commands taken verbatim from the installed .claude/settings.json (Claude Code),
// the installed omp bridge .omp/hooks/pre/ukit-bridge.js with a real pi.exec (omp), and `bin/ukit mission` (Codex).
// Artifact identity: the installed mission runtime is byte-identical to template_project and the CLI reports the package
// version, so a result here is evidence about the shipped code, not about a source-only fixture.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { beforeAll, afterAll, afterEach } from 'vitest';
import { ROOT, cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, readSettings, TIMEOUT } from './_harness.js';

let golden;
// Call once at the top level of each split test file: one real install per file, cloned per case.
export function useInstalledConsumer() {
  beforeAll(() => { golden = installGolden('claude,codex,omp'); }, TIMEOUT);
  afterAll(() => disposeGolden(golden));
  afterEach(() => cleanupAll());
}

export const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
export const MISSION_REL = '.claude/ukit/runtime/mission';

export function consumer(orchestration = null) {
  const s = cloneSandbox(golden);
  const cfgFile = path.join(s.project, '.ukit/storage/config.json');
  const setConfig = (fn) => { const c = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); fn(c); fs.writeFileSync(cfgFile, JSON.stringify(c, null, 2)); };
  if (orchestration) setConfig((c) => { c.orchestration = { ...c.orchestration, ...orchestration }; });
  const settings = readSettings(s);
  // Every installed hook group whose matcher selects this tool, in settings order (as Claude Code runs them).
  const commands = (ev, tool) => (settings.hooks[ev] || [])
    .filter((m) => !m.matcher || (tool && new RegExp(`^(?:${m.matcher})$`).test(tool)))
    .flatMap((m) => m.hooks.map((h) => h.command));
  const hook = (ev, tool, payload) => {
    let out = '';
    for (const c of commands(ev, tool)) {
      const r = spawnSync('sh', ['-c', c], { cwd: s.project, env: { ...s.env, CLAUDE_PROJECT_DIR: s.project }, input: JSON.stringify({ session_id: 's1', hook_event_name: ev, tool_name: tool, ...payload }), encoding: 'utf8', timeout: TIMEOUT });
      out += r.stdout || '';
    }
    const line = out.split('\n').find((l) => l.includes('"permissionDecision":"deny"'));
    return { out, deny: line ? JSON.parse(line).hookSpecificOutput.permissionDecisionReason : null };
  };
  const prompt = (text) => hook('UserPromptSubmit', undefined, { prompt: text });
  const agent = (id, text) => hook('PreToolUse', 'Agent', { tool_use_id: id, tool_input: { description: id, prompt: text } });
  const done = (id, ev = 'PostToolUse') => hook(ev, 'Agent', { tool_use_id: id, tool_input: {}, tool_response: { status: 'completed' } });
  const cli = (...argv) => { const r = ukit(s, ['mission', ...argv]); return { code: r.status, out: r.out }; };
  const missionDir = () => { const d = path.join(s.project, '.ukit/storage/mission'); return path.join(d, fs.readdirSync(d).find((n) => n.startsWith('M-'))); };
  const events = () => fs.readFileSync(path.join(missionDir(), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const dispatches = () => events().filter((e) => e.kind === 'dispatch').map((e) => ({ ...e.data, engine: e.engine, sessionKey: e.sessionKey }));
  const endOf = (id) => events().find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data;
  let bridge = null;
  const omp = async () => {
    if (!bridge) {
      const mod = await import(`${pathToFileURL(path.join(s.project, '.omp/hooks/pre/ukit-bridge.js')).href}?v=${crypto.randomUUID()}`);
      const exec = promisify(execFile);
      const pi = {
        exec: async (cmd, args, options) => {
          try { const r = await exec(cmd, args, { ...options, env: { ...s.env, CLAUDE_PROJECT_DIR: s.project }, maxBuffer: 8 << 20 }); return { code: 0, ...r }; } catch (e) { return { code: e.code || 1, stdout: e.stdout || '', stderr: e.stderr || String(e) }; }
        },
        sendMessage: () => {},
        logger: { warn: () => {} },
      };
      const o = { projectRoot: s.project, context: { cwd: s.project, sessionManager: { getSessionId: () => 'omp-s1' } } };
      bridge = {
        prompt: (text) => mod.runBeforeAgentStart(pi, { prompt: text }, o),
        task: (id, tasks) => mod.runToolCall(pi, { toolName: 'task', toolCallId: id, input: { tasks: tasks.map((t) => ({ agent: 'task', task: t })) } }, o),
        result: (id, tasks, isError = false) => mod.runToolResult(pi, { toolName: 'task', toolCallId: id, input: { tasks: tasks.map((t) => ({ agent: 'task', task: t })) }, isError, content: [{ type: 'text', text: 'done' }] }, o),
      };
    }
    return bridge;
  };
  return { s, root: s.project, setConfig, settings, hook, prompt, agent, done, cli, missionDir, events, dispatches, endOf, omp };
}

export const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export function treeHashes(dir) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[path.relative(dir, p)] = sha(p); } };
  walk(dir);
  return out;
}

export { ROOT, ukit, readSettings, TIMEOUT, fs, path, crypto, spawnSync, pathToFileURL };

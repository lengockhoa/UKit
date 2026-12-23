// b48 lane 5, V5-01: one owner master submitted through the installed `/ukit:sol-review`, from the command hooks to closure.
// The package is packed from this tree (or a published tarball) and installed in an isolated prefix/HOME. In the replay this
// file plays the primary agent and a stand-in `codex` answers; the journal, graph, packets, git tree and tests are real.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { commitAll, project, readJson, ukit, write } from './l5-installed.js';

export const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const WIN = process.platform === 'win32';
const FENCE = '`'.repeat(3);
const LOG = Array.from({ length: 170 }, (_, i) => `12:${String(i % 60).padStart(2, '0')}:07 worker-${i % 7} call ${1000 + i * 13} failed with ECONNRESET after ${40 + (i * 37) % 900} ms, gave up`).join('\n');
/** The binding condition A1 stands only here, after more than 12 KB of text (a fenced log). */
export const APPENDIX = 'A1. In src/retry.js an error whose code is EFATAL_Q9 must end the retry after one call.';
export const MASTER = `Add a retry helper to this project and prove it with tests.

1. Export retry(fn, times) from src/retry.js; it calls fn again after a failure until it succeeds or times attempts were made.
2. Add tests in tests/retry.test.mjs for a success after one failure and for giving up.
3. Keep src/sum.js unchanged.

Do not publish.

Example of what the services log today:

${FENCE}
${LOG}
${FENCE}

## Final appendix

${APPENDIX}
`;
export const CODE = {
  start: 'export async function retry(fn) {\n  return fn();\n}\n',
  missed: 'export async function retry(fn, times) {\n  let last;\n  for (let i = 0; i < times; i += 1) {\n    try { return await fn(); } catch (e) { last = e; }\n  }\n  throw last;\n}\n',
  fixed: 'export async function retry(fn, times) {\n  let last;\n  for (let i = 0; i < times; i += 1) {\n    try { return await fn(); } catch (e) { last = e; if (e?.code === "EFATAL_Q9") break; }\n  }\n  throw last;\n}\n',
};
export const TESTS = 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { retry } from "../src/retry.js";\nconst failing = (n, code) => { const f = async () => { f.calls += 1; if (f.calls <= n) throw Object.assign(new Error("x"), { code }); return "ok"; }; f.calls = 0; return f; };\ntest("succeeds after one failure", async () => assert.equal(await retry(failing(1), 3), "ok"));\ntest("gives up", async () => { const f = failing(9); await assert.rejects(retry(f, 3)); assert.equal(f.calls, 3); });\n';
const FATAL = 'test("fatal is never retried", async () => { const f = failing(9, "EFATAL_Q9"); await assert.rejects(retry(f, 3)); assert.equal(f.calls, 1); });\n';
const ACCEPT = 'import { retry } from "./src/retry.js"; let n = 0; try { await retry(async () => { n += 1; throw Object.assign(new Error("x"), { code: "EFATAL_Q9" }); }, 3); } catch {} process.exit(n === 1 ? 0 : 1);';
const FILES = { '.gitignore': '.claude/\n.ukit/\n.omp/\n.codex/\n.cache/\nCLAUDE.md\nAGENTS.md\ndocs/\n', 'package.json': '{"name":"admission-demo","version":"1.0.0","type":"module","scripts":{"test":"node --test tests/retry.test.mjs"}}\n', 'src/retry.js': CODE.start, 'src/sum.js': 'export const sum = (a, b) => a + b;\n' };

const CODEX = `#!/usr/bin/env node
const fs = require('fs'), path = require('path'); const a = process.argv.slice(2); const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === '--version') { console.log('codex-cli 9.9.0'); process.exit(0); }
if (a.includes('--help')) { console.log('--output-schema --sandbox --json -o'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in using an API key'); process.exit(0); }
const d = process.env.STANDIN_DIR; let b = ''; process.stdin.on('data', (x) => { b += x; }); process.stdin.on('end', () => {
  if (!val('--output-schema')) { console.log('OK'); if (val('-o')) fs.writeFileSync(val('-o'), 'OK'); process.exit(0); }
  const n = fs.readdirSync(d).filter((f) => f.startsWith('call-')).length + 1; const dir = val('-C'); const files = {};
  for (const f of fs.readdirSync(dir)) if (!f.startsWith('.') && fs.statSync(path.join(dir, f)).isFile()) files[f] = fs.readFileSync(path.join(dir, f), 'utf8');
  fs.writeFileSync(path.join(d, 'call-' + n + '.json'), JSON.stringify({ sandbox: val('--sandbox'), model: val('--model'), prompt: b, files }));
  const banner = path.join(d, 'banner'); if (fs.existsSync(banner)) process.stderr.write(fs.readFileSync(banner));
  fs.writeFileSync(val('-o'), fs.readFileSync(path.join(d, 'answer'))); process.exit(0);
});
`;
const finding = (ref, status) => ({ ref, status, severity: 'critical', blocking: true, root_cause: 'requirement A1 of the final appendix is not implemented', issue: 'retry() calls fn again after an EFATAL_Q9 error', evidence: 'src/retry.js: the catch block continues the loop for every code', new_evidence: '', verify: 'call retry with a function that throws EFATAL_Q9 and count the calls' });

/** Project with the task's files, committed, then the packed `ukit install`. */
export function task(base, name, prefix) { const root = project(base, name, FILES, prefix); fs.writeFileSync(path.join(root, '.gitignore'), FILES['.gitignore']); commitAll(root); return root; }

/** What the host does for one session: the hook commands of the installed settings with the host's payloads. */
export function host(prefix, root, sid, env = {}) {
  const storage = path.join(root, '.ukit/storage'); const e = { ...prefix.env, ...env, CLAUDECODE: '1', UKIT_HOST: 'claude-code', CLAUDE_CODE_SESSION_ID: sid, CLAUDE_PROJECT_DIR: root };
  const hook = (event, tool, payload) => {
    const out = { raw: '', denied: [], blocked: [], updated: null, exit: 0 };
    for (const g of (readJson(path.join(root, '.claude/settings.json')).hooks[event] ?? []).filter((x) => !x.matcher || new RegExp(`^(?:${x.matcher})$`).test(tool ?? payload.command_name ?? payload.source ?? ''))) for (const h of g.hooks) {
      const r = spawnSync(h.command, { cwd: root, env: e, input: JSON.stringify({ session_id: sid, cwd: root, hook_event_name: event, ...(tool ? { tool_name: tool } : {}), ...payload }), shell: WIN ? 'bash' : true, encoding: 'utf8', timeout: 90_000 });
      out.raw += r.stdout + r.stderr; out.exit = out.exit || r.status;
      for (const l of r.stdout.split('\n')) { let o; try { o = JSON.parse(l); } catch { continue; } const s = o?.hookSpecificOutput; if (s?.permissionDecision === 'deny') out.denied.push(s.permissionDecisionReason); if (s?.updatedInput) out.updated = s.updatedInput; if (o?.decision === 'block') out.blocked.push(o.reason); }
    }
    return out;
  };
  const mission = (...a) => { const r = ukit(prefix, root, ['mission', ...a, '--session', sid], env); return { exit: r.status, out: r.stdout + r.stderr, stdout: r.stdout }; };
  const active = () => readJson(path.join(storage, 'mission/active.json')).sessions[sid]?.missionId ?? null;
  const graph = (id = active()) => { const g = readJson(path.join(storage, 'mission', id, 'graph.json')); return g.state ?? g; };
  const events = (id = active()) => fs.readFileSync(path.join(storage, 'mission', id, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const sol = (...a) => { const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/sol-review.mjs'), ...a, '--session', sid], { cwd: root, env: e, encoding: 'utf8', timeout: 180_000 }); try { return { ...JSON.parse(r.stdout), exit: r.status }; } catch { return { status: 'unparsed', text: r.stdout + r.stderr, exit: r.status }; } };
  const edit = (rel, text) => { const f = path.join(root, rel); const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; const p = { tool_use_id: `e-${sha(rel + text).slice(0, 6)}`, tool_input: { file_path: f, old_string: old, new_string: text } }; const pre = hook('PreToolUse', 'Edit', p); write(root, rel, text); hook('PostToolUse', 'Edit', { ...p, tool_response: { success: true } }); return pre.denied.length; };
  return { sid, root, storage, hook, mission, active, graph, events, sol, edit,
    say: (prompt) => hook('UserPromptSubmit', null, { prompt }),
    command: (goal) => { const a = hook('UserPromptExpansion', null, { expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: goal, prompt: `/ukit:sol-review ${goal}` }); const b = hook('UserPromptSubmit', null, { prompt: `/ukit:sol-review ${goal}` }); return { blocked: [...a.blocked, ...b.blocked], text: a.raw + b.raw }; },
    agent: (id, prompt) => hook('PreToolUse', 'Agent', { tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt } }),
    closure: () => { const r = mission('close-check', '--json'); try { return { exit: r.exit, ...JSON.parse(r.stdout) }; } catch { return { exit: r.exit, text: r.out }; } } };
}
export function reviewer(prefix, dir) {
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'codex'), CODEX, { mode: 0o755 }); if (WIN) fs.writeFileSync(path.join(dir, 'codex.cmd'), '@node "%~dp0codex" %*\r\n');
  write(prefix.env.HOME, '.codex/config.toml', '[models.unic-sol]\nx = 1\n');
  const calls = () => fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length;
  return { env: { PATH: `${dir}${path.delimiter}${prefix.env.PATH}`, STANDIN_DIR: dir }, calls, last: () => readJson(path.join(dir, `call-${calls()}.json`)),
    answer: (verdict, findings = []) => fs.writeFileSync(path.join(dir, 'answer'), JSON.stringify({ verdict, grounds: ['read the packet'], findings })), banner: (t) => (t ? fs.writeFileSync(path.join(dir, 'banner'), t) : fs.rmSync(path.join(dir, 'banner'), { force: true })) };
}
export const node = (root, env, ...a) => spawnSync(process.execPath, a, { cwd: root, env, encoding: 'utf8' });
export const accept = (root, env) => node(root, env, '--input-type=module', '-e', ACCEPT).status;
export const suite = (root, env) => node(root, env, '--test', 'tests/retry.test.mjs');
export const parts = { FATAL, finding };

// UKit's own share of a delivery, without a model: the installed hooks and commands of the recorded
// session shape (v5-b48-l3-delivery.json) are run in order and timed, for several installed versions
// in turn, so that every version sees the same machine.
// usage: node l4-delivery-local.mjs <rounds> <out.json> <work dir> <name=prefix>...   (prefix: npm --prefix of an installed ukit)
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const FN = 'exports.percent = (part, whole) => (part / whole) * 100;';
const SRC = `exports.add = (a, b) => a - b;\n${FN}\n`;
const FIXED = `exports.add = (a, b) => a + b;\n${FN}\nexports.average = (values) =>\n  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;\n`;
const TEST = "const assert = require('assert');\nconst { add, percent } = require('../src/calc.js');\nassert.strictEqual(add(2, 3), 5);\nassert.strictEqual(percent(1, 4), 25);\nconsole.log('calc ok');\n";
const FIXED_TEST = TEST.replace('{ add, percent }', '{ add, average, percent }').replace("console.log(", 'assert.strictEqual(average([1, 2, 6]), 3);\nassert.strictEqual(average([]), 0);\nconsole.log(');

// The order of the recorded ordinary runs; one inner list is a set of calls the host starts together.
export const STEPS = [
  [{ tool: 'Bash', command: 'cat package.json src/calc.js test/calc.js; git status --short | head' }],
  [{ tool: 'Read', file: 'src/calc.js' }, { tool: 'Read', file: 'test/calc.js' }],
  [{ tool: 'Bash', command: 'npm test' }],
  [{ tool: 'Edit', file: 'src/calc.js', from: SRC, to: FIXED }],
  [{ tool: 'Edit', file: 'test/calc.js', from: TEST, to: FIXED_TEST }],
  [{ tool: 'Bash', command: 'npm test' }],
  [{ tool: 'Bash', command: 'git status --short; git diff' }],
  [{ tool: 'Bash', command: 'ukit mission verify all test "npm test" --run; ukit mission close-check; git status --short' }],
];

const run = (cmd, args, { input = '', ...options }) => new Promise((resolve) => {
  const started = performance.now();
  const child = spawn(cmd, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  child.on('error', () => resolve({ code: -1, out, ms: performance.now() - started }));
  child.on('close', (code) => resolve({ code, out, ms: performance.now() - started }));
});

export function hooksFor(settings, event, tool) {
  return (settings.hooks?.[event] ?? [])
    .filter((g) => !g.matcher || tool === undefined || new RegExp(`^(?:${g.matcher})$`).test(tool))
    .flatMap((g) => g.hooks.map((h) => h.command));
}

async function session(dir, prefix, prompt) {
  const project = path.join(dir, 'project');
  for (const d of ['home', 'project/src', 'project/test']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(CLAUDE|CODEX|NPM_|npm_|NODE_AUTH|GH_|GITHUB_|ORCA|UKIT)/.test(k)) env[k] = v;
  Object.assign(env, { HOME: path.join(dir, 'home'), CODEX_HOME: path.join(dir, 'home', '.codex'), CLAUDE_PROJECT_DIR: project, PATH: `${prefix}/bin:${process.env.PATH}`, NO_COLOR: '1' });
  const opts = { cwd: project, env };
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ name: 'calc-fixture', version: '1.0.0', main: 'src/calc.js', scripts: { test: 'node test/calc.js' } }, null, 2)}\n`);
  fs.writeFileSync(path.join(project, 'src/calc.js'), SRC);
  fs.writeFileSync(path.join(project, 'test/calc.js'), TEST);
  fs.writeFileSync(path.join(project, '.gitignore'), 'node_modules\n');
  const setup = await run('/bin/sh', ['-c', 'git init -q && git config user.email a@example.invalid && git config user.name t && ukit install && git add -A && git commit -qm init && ukit --version'], opts);
  if (setup.code) throw new Error(`install failed: ${setup.out.slice(-300)}`);
  const settings = JSON.parse(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8'));
  const session_id = crypto.randomUUID();
  const transcript = path.join(dir, 'home', 'transcript.jsonl');
  fs.writeFileSync(transcript, `${JSON.stringify({ type: 'user', message: { role: 'user', content: prompt }, sessionId: session_id })}\n`);
  const parts = {};
  let chars = 0;
  const fire = async (event, extra = {}) => {
    const input = JSON.stringify({ session_id, transcript_path: transcript, cwd: project, permission_mode: 'bypassPermissions', hook_event_name: event, ...extra });
    const done = await Promise.all(hooksFor(settings, event, extra.tool_name ?? (event === 'SessionStart' ? 'startup' : undefined)).map((c) => run('/bin/sh', ['-c', c], { ...opts, input })));
    chars += done.reduce((n, r) => n + r.out.length, 0);
    return done;
  };
  const timed = async (key, work) => { const t = performance.now(); const r = await work(); parts[key] = Math.round((parts[key] ?? 0) + performance.now() - t); return r; };
  let evidence = null;
  const call = async (c) => {
    const tool_input = c.tool === 'Bash' ? { command: c.command } : { file_path: path.join(project, c.file), ...(c.from ? { old_string: c.from, new_string: c.to } : {}) };
    const common = { tool_name: c.tool, tool_input, tool_use_id: `toolu_${crypto.randomUUID()}` };
    await fire('PreToolUse', common);
    let result = { code: 0, out: '' };
    const started = performance.now();
    if (c.tool === 'Bash') result = await run('/bin/sh', ['-c', c.command], opts);
    else if (c.tool === 'Edit') fs.writeFileSync(tool_input.file_path, c.to);
    else result.out = fs.readFileSync(tool_input.file_path, 'utf8');
    const ms = performance.now() - started;
    if (/ukit mission/.test(c.command ?? '')) evidence = result;
    await fire(result.code ? 'PostToolUseFailure' : 'PostToolUse', { ...common, tool_response: { stdout: result.out, stderr: '', interrupted: false }, ...(result.code ? { error: `Exit code ${result.code}` } : {}) });
    return ms;
  };
  await timed('sessionStart', () => fire('SessionStart', { source: 'startup' }));
  await timed('prompt', () => fire('UserPromptSubmit', { prompt }));
  for (const step of STEPS) {
    const started = performance.now();
    const own = Math.max(...await Promise.all(step.map(call)));
    const hooks = performance.now() - started - own;
    const key = /ukit mission/.test(step[0].command ?? '') ? 'missionCommands' : 'projectCommands';
    parts[key] = Math.round((parts[key] ?? 0) + own);
    parts[`hooks${step[0].tool}`] = Math.round((parts[`hooks${step[0].tool}`] ?? 0) + hooks);
  }
  await timed('stop', () => fire('Stop', { stop_hook_active: false, last_assistant_message: 'Fixed add and added average; npm test passes.' }));
  await timed('sessionEnd', () => fire('SessionEnd', { reason: 'other' }));
  const ukit = Object.entries(parts).reduce((n, [k, v]) => (k === 'projectCommands' ? n : n + v), 0);
  return { version: setup.out.trim().split('\n').at(-1), ukitMs: ukit, parts, hookOutputChars: chars, closed: evidence?.code === 0 && !/OPEN|not closed/i.test(evidence.out), evidenceTail: evidence?.out.slice(-160) };
}

export async function measure(rounds, out, work, arms) {
  const prompt = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-delivery-expect.json', import.meta.url), 'utf8')).task;
  const record = { host: { platform: process.platform, arch: process.arch, cpus: os.cpus().length, node: process.version }, date: new Date().toISOString(), rounds, arms: arms.map((a) => a.name), steps: STEPS.map((s) => s.map((c) => c.command ?? `${c.tool} ${c.file}`)), samples: [] };
  fs.mkdirSync(work, { recursive: true });
  for (let round = 0; round < rounds; round += 1) {
    for (let j = 0; j < arms.length; j += 1) {
      const arm = arms[(round + j) % arms.length];
      const load = Number(os.loadavg()[0].toFixed(1));
      const dir = fs.mkdtempSync(path.join(work, `${arm.name}-`));
      record.samples.push({ round, arm: arm.name, load, ...await session(dir, arm.prefix, prompt) });
      fs.writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    }
  }
  return record;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [rounds, out, work, ...arms] = process.argv.slice(2);
  await measure(Number(rounds), out, work, arms.map((a) => ({ name: a.slice(0, a.indexOf('=')), prefix: a.slice(a.indexOf('=') + 1) })));
}

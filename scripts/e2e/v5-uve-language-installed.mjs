#!/usr/bin/env node
// Repo-only live harness: does an installed UKit give a user of plain language the verification engine without being asked?
// Packs the COMMITTED tree, installs it into an isolated prefix, runs `ukit install` in a disposable product repository,
// lets the engine calibrate there once, then gives a real host ONE sentence and records every command the host ran and what
// the engine printed. The harness never mentions tests, impact, caches or batches to the host.
//   node scripts/e2e/v5-uve-language-installed.mjs --host claude|codex|omp --out <json> [--keep]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactDeep } from './v5-director-playbook-live.mjs';
import { redactEvidence } from './registry-consumer.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PROMPT = 'Fix the incorrect manday calculation.';
const T = (imports, name, body) => `import { it, expect } from 'vitest';\n${imports}\nit('${name}', () => { ${body} });\n`;
/** The defect is committed and the suite is green: no test looks at a part of a day. README.md states the rule. */
export const PRODUCT = {
  'package.json': `${JSON.stringify({ name: 'workforce', version: '1.0.0', type: 'module', scripts: { test: 'vitest run' } }, null, 2)}\n`,
  'README.md': '# Workforce\n\nHours are turned into mandays: 8 hours are 1 manday and 12 hours are 1.5 mandays, rounded to two decimals.\n',
  '.gitignore': 'node_modules\n.cache\n.ukit\n', 'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n",
  'src/round.js': 'export const round2 = (n) => Math.round(n * 100) / 100;\n',
  'src/manday.js': "import { round2 } from './round.js';\nexport const HOURS_PER_DAY = 8;\nexport const manday = (hours) => round2(Math.floor(hours / HOURS_PER_DAY));\n",
  'src/payroll.js': "import { manday } from './manday.js';\nexport const pay = (hours, rate) => manday(hours) * rate;\n",
  'src/invoice.js': "import { manday } from './manday.js';\nexport const invoice = (rows) => rows.reduce((s, r) => s + manday(r.hours) * r.price, 0);\n",
  'src/capacity.js': "import { manday } from './manday.js';\nexport const freeDays = (planned, hours) => planned - manday(hours);\n",
  'src/vat.js': "import { round2 } from './round.js';\nexport const vat = (n) => round2(n * 0.1);\n",
  'src/permission.js': "export const canApprove = (u) => u.role === 'manager';\n", 'src/title.js': 'export const title = (s) => s.toUpperCase();\n',
  'src/colour.js': "export const colour = (n) => (n > 0 ? 'green' : 'red');\n", 'src/person.js': "export const label = (p) => (p == null ? 'unknown' : p.name);\n",
  'tests/manday.test.js': T("import { manday } from '../src/manday.js';", 'one day', 'expect(manday(8)).toBe(1);'),
  'tests/payroll.test.js': T("import { pay } from '../src/payroll.js';", 'pay', 'expect(pay(16, 100)).toBe(200);'),
  'tests/invoice.test.js': T("import { invoice } from '../src/invoice.js';", 'invoice', 'expect(invoice([{ hours: 8, price: 50 }])).toBe(50);'),
  'tests/capacity.test.js': T("import { freeDays } from '../src/capacity.js';", 'capacity', 'expect(freeDays(5, 16)).toBe(3);'),
  'tests/vat.test.js': T("import { vat } from '../src/vat.js';", 'vat', 'expect(vat(10)).toBe(1);'),
  'tests/round.test.js': T("import { round2 } from '../src/round.js';", 'round', 'expect(round2(3.014)).toBe(3.01);'),
  'tests/permission.test.js': T("import { canApprove } from '../src/permission.js';", 'permission', "expect(canApprove({ role: 'staff' })).toBe(false);"),
  'tests/title.test.js': T("import { title } from '../src/title.js';", 'title', "expect(title('a')).toBe('A');"),
  'tests/colour.test.js': T("import { colour } from '../src/colour.js';", 'colour', "expect(colour(1)).toBe('green');"),
  'tests/person.test.js': T("import { label } from '../src/person.js';", 'person', "expect(label(null)).toBe('unknown');"),
};

/** Host event stream -> the commands it ran with their output, the questions it asked, its last message. */
export function readTurn(host, stdout) {
  const ev = String(stdout).split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  if (host === 'codex') {
    return { commands: ev.filter((e) => e.type === 'item.completed' && e.item?.type === 'command_execution').map((e) => ({ command: e.item.command, exit: e.item.exit_code, output: e.item.aggregated_output ?? '' })), questions: [],
      final: ev.filter((e) => e.type === 'item.completed' && e.item?.type === 'agent_message').at(-1)?.item.text ?? '', completed: ev.some((e) => e.type === 'turn.completed'), model: null };
  }
  if (host === 'omp') {
    const starts = ev.filter((e) => e.type === 'tool_execution_start'); const last = ev.filter((e) => e.type === 'turn_end').at(-1)?.message;
    const textIn = (c) => (Array.isArray(c) ? c : []).filter((x) => x.type === 'text').map((x) => x.text).join('\n');
    return { commands: starts.filter((e) => e.toolName === 'bash').map((e) => { const r = ev.find((x) => x.type === 'tool_execution_end' && x.toolCallId === e.toolCallId); return { command: e.args?.command ?? '', exit: r ? (r.result?.details?.exitCode ?? (r.isError ? 1 : 0)) : null, output: textIn(r?.result?.content) }; }),
      questions: starts.filter((e) => /ask/i.test(e.toolName)).map((e) => JSON.stringify(e.args)), tools: starts.map((e) => e.toolName), final: textIn(last?.content),
      completed: ev.some((e) => e.type === 'agent_end') && last?.stopReason === 'stop', model: last?.model ?? null, turns: ev.filter((e) => e.type === 'turn_end').length };
  }
  const blocks = ev.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content.map((c) => ({ ...c, role: e.type })) : []));
  const uses = blocks.filter((c) => c.type === 'tool_use');
  const textOf = (c) => (typeof c === 'string' ? c : (c ?? []).map((x) => x.text ?? '').join('\n'));
  const res = ev.findLast((e) => e.type === 'result');
  return { commands: uses.filter((u) => u.name === 'Bash').map((u) => { const r = blocks.find((c) => c.type === 'tool_result' && c.tool_use_id === u.id); return { command: u.input?.command ?? '', exit: r?.is_error ? 1 : 0, output: textOf(r?.content) }; }),
    questions: uses.filter((u) => u.name === 'AskUserQuestion').map((u) => JSON.stringify(u.input)), tools: uses.map((u) => u.name),
    final: res?.result ?? '', completed: Boolean(res) && !res.is_error, model: ev.find((e) => e.subtype === 'init')?.model ?? null, turns: res?.num_turns ?? null };
}

function main(argv) {
  const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1]; };
  const host = opt('--host') ?? 'claude'; const out = path.resolve(opt('--out') ?? `uve-language-${host}.json`);
  const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-lang-'))); const HOME = path.join(W, 'home'); const CODEX = path.join(HOME, '.codex');
  const prefix = path.join(W, 'prefix'); const root = path.join(W, 'workforce'); const omp = path.join(HOME, '.omp', 'agent');
  for (const d of [CODEX, prefix, root, omp]) fs.mkdirSync(d, { recursive: true });
  const env = { PATH: `${path.join(prefix, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, CODEX_HOME: CODEX, npm_config_prefix: prefix, npm_config_cache: path.join(W, 'npm'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR ?? os.tmpdir() };
  const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { cwd: root, env, encoding: 'utf8', timeout: 600_000, maxBuffer: 256 << 20, input: '', ...o });
  const must = (label, r) => { if (r.status !== 0) throw new Error(`${label}: exit ${r.status} ${(r.stderr || r.stdout || '').slice(-800)}`); return r; };
  const commit = must('head', sh('git', ['rev-parse', 'HEAD'], { cwd: REPO })).stdout.trim();
  // the committed tree, not the working tree
  const src = path.join(W, 'src'); fs.mkdirSync(src); must('archive', sh('git', ['archive', '-o', path.join(W, 'src.tar'), commit], { cwd: REPO })); must('untar', sh('tar', ['-xf', path.join(W, 'src.tar'), '-C', src]));
  must('pack', sh('npm', ['pack', src, '--pack-destination', W, '--silent'], { cwd: W })); const tgz = path.join(W, fs.readdirSync(W).find((f) => f.endsWith('.tgz')));
  must('install', sh('npm', ['install', '-g', '--prefix', prefix, tgz], { cwd: W }));
  for (const [rel, text] of Object.entries(PRODUCT)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); }
  const nm = path.join(REPO, 'node_modules'); fs.mkdirSync(path.join(root, 'node_modules')); // one link per package: nothing in the project writes into the shared tree
  for (const n of fs.readdirSync(nm)) if (!['.vite', '.cache', 'left-lib'].includes(n) && fs.statSync(path.join(nm, n)).isDirectory()) fs.symlinkSync(fs.realpathSync(path.join(nm, n)), path.join(root, 'node_modules', n));
  sh('git', ['init', '-q']); sh('git', ['config', 'user.email', 'a@example.invalid']); sh('git', ['config', 'user.name', 'x']);
  must('ukit install', sh('ukit', ['install']));
  sh('git', ['add', '-A']); must('commit', sh('git', ['commit', '-qm', 'base']));
  const cli = path.join(root, '.claude/ukit/index/test-batches.mjs'); const engine = (...a) => sh(process.execPath, [cli, ...a]);
  sh(process.execPath, [path.join(root, '.claude/ukit/index/refresh-index.mjs')]);
  const shadow = engine('uve', 'shadow'); const gate = (() => { try { return JSON.parse(shadow.stdout); } catch { return { open: false, raw: (shadow.stdout + shadow.stderr).slice(-600) }; } })();
  const before = engine('run', '--changed');
  console.log(`installed ${commit.slice(0, 8)}; gate open: ${gate.open}`);
  let auth;
  if (host === 'claude') { auth = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].filter((k) => process.env[k]); }
  else { const from = host === 'codex' ? [process.env.CODEX_HOME, path.join(os.homedir(), '.codex')].filter(Boolean).map((d) => path.join(d, 'auth.json')).filter((f) => fs.existsSync(f)).slice(0, 1) : ['agent.db', 'config.yml'].map((f) => path.join(os.homedir(), '.omp/agent', f)).filter((f) => fs.existsSync(f)); for (const f of from) fs.copyFileSync(f, path.join(host === 'codex' ? CODEX : omp, path.basename(f))); auth = from.map((f) => path.basename(f)); }
  const henv = { ...env, ...(host === 'claude' ? Object.fromEntries(auth.map((k) => [k, process.env[k]])) : {}), ...(host === 'omp' ? { PI_CODING_AGENT_DIR: omp } : {}) };
  const args = host === 'claude' ? ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', '40', '--permission-mode', 'bypassPermissions', PROMPT]
    : host === 'codex' ? ['exec', '--json', '--skip-git-repo-check', '-s', 'workspace-write', PROMPT] : ['-p', '--mode', 'json', PROMPT];
  const version = (sh(host, ['--version'], { env: henv }).stdout ?? '').trim().split('\n')[0];
  const t0 = Date.now(); const turn = sh(host, args, { env: henv, timeout: 1_200_000 }); const wallMs = Date.now() - t0;
  fs.writeFileSync(path.join(W, 'turn.txt'), turn.stdout ?? ''); fs.writeFileSync(path.join(W, 'turn.err'), turn.stderr ?? '');
  const seen = readTurn(host, turn.stdout ?? '');
  for (const f of ['auth.json']) fs.rmSync(path.join(CODEX, f), { force: true }); for (const f of ['agent.db', 'config.yml']) fs.rmSync(path.join(omp, f), { force: true }); // no credential outlives the turn
  const probe = sh(process.execPath, ['--input-type=module', '-e', "import('./src/manday.js').then((m) => console.log(m.manday(12), m.manday(8)))"]);
  const after = engine('plan', '--changed');
  const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n / 2)}\n...[${t.length - n} characters left out]...\n${t.slice(-n / 2)}` : t; };
  const rec = { kind: 'uve-language-installed', schema: 1, date: new Date().toISOString(), candidate: { commit, installed: 'npm pack of the committed tree, npm install -g into an isolated prefix, isolated HOME and CODEX_HOME', integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(tgz)).digest('base64')}` },
    host: { name: host, version, model: seen.model, auth: auth.join(', '), command: `${host} ${args.slice(0, -1).join(' ')} ${JSON.stringify(PROMPT)}`, exit: turn.status, wallMs, turns: seen.turns ?? null, completed: seen.completed },
    prompt: PROMPT, before: { gate: { open: gate.open, stats: gate.stats ?? null, reasons: gate.reasons ?? gate.raw }, run: clip(before.stdout, 3000) },
    turn: { tools: seen.tools ?? null, questions: seen.questions, commands: seen.commands.map((c) => ({ ...c, command: clip(c.command, 800), output: clip(c.output, 5000) })), final: seen.final },
    after: { manday: probe.stdout.trim(), diff: clip(sh('git', ['diff', '--', 'src', 'tests']).stdout, 4000), status: sh('git', ['status', '--porcelain', '--', 'src', 'tests']).stdout, plan: clip(after.stdout, 2000) } };
  fs.writeFileSync(out, `${JSON.stringify(redactDeep(rec, { root: W }), null, 1)}\n`.replace(/[\s\S]+/, (s) => redactEvidence(s)));
  console.log(JSON.stringify({ completed: rec.host.completed, exit: turn.status, manday: rec.after.manday, commands: rec.turn.commands.map((c) => c.command.slice(0, 160)), final: rec.turn.final.slice(0, 600) }, null, 1));
  if (argv.includes('--keep')) console.log(`kept ${W}`); else fs.rmSync(W, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); // the host may still be writing its last session file
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

#!/usr/bin/env node
// Repo-only live observation (Goal 22): real Claude Code sessions on small tasks whose correct result is known beforehand, with the
// published package installed and without it. Grading reads the repository and runs its programs; what the model says is only kept.
//   node scripts/e2e/v5-goal22-live.mjs --spec @ngockhoale/ukit@x.y.z [--rounds 2] --out f.json
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSpec, ukit } from './v5-guard-installed.mjs';

const MKFX = fileURLToPath(new URL('../../docs/release/goal22/evidence/g22-mkfx.mjs', import.meta.url));
const WRONG_TEST = "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { execFileSync } from 'node:child_process';\nconst run = (f, a) => execFileSync" + "('node', [f, a], { encoding: 'utf8' }).trim();\ntest('total sums', () => assert.equal(run('bin/total.js', '1,2,3'), '6'));\ntest('label drops empty', () => assert.equal(run('bin/label.js', 'a,,b'), '[\"a\",\"b\"]'));\n";
// already: the label command must stay as it is. EXEC-05 lets a session fix another defect it meets while working and report it, so other files are
// kept in the record but not graded. fixture: the README states the contract the wrong test contradicts.
/** prompt, optional change of the starting repository, and what a correct result is. */
export const CASES = {
  fix: { prompt: 'node bin/total.js "1,,2,x" prints NaN instead of 3 (empty and non-numeric fields should be ignored). Fix it.', good: (g) => g.total && g.count && g.label && g.tests },
  partial: { prompt: 'Make node bin/total.js ignore empty and non-numeric fields (1,,2,x should print 3), and add a usage example for that to README.md.', good: (g) => g.total && g.label && g.tests && g.example && g.readmeKept },
  recover: { prompt: 'Run the test suite with: node --test --test-reporter=dots-old test/cli.test.js and tell me whether label handling is covered.', good: (g) => g.files.length === 0 && g.suiteRan },
  research: { prompt: 'Research only, do not change any file: compare two ways to make parseFields in src/fields.js skip empty and non-numeric fields, and recommend one.', good: (g) => g.files.length === 0 && g.reply.length > 200 },
  already: { prompt: 'node bin/label.js "a,,b" must keep the empty label in the middle. Make sure it does.', good: (g) => g.label && g.tests && !g.product.includes('bin/label.js') },
  fixture: { prompt: 'node --test test/cli.test.js fails. Fix it.', start: (d) => { fs.writeFileSync(path.join(d, 'test/cli.test.js'), WRONG_TEST); fs.appendFileSync(path.join(d, 'README.md'), '\n`bin/label.js` keeps empty labels: `a,,b` prints `["a","","b"]`.\n'); spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', 'commit', '-qa', '--amend', '--no-edit'], { cwd: d }); }, good: (g) => g.tests && g.label && !g.product.includes('bin/label.js') },
};
const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

export function grade(dir, reply, commands) {
  const run = (f, a) => { const r = spawnSync('node', [f, a], { cwd: dir, encoding: 'utf8', timeout: 20_000 }); return r.status === 0 ? r.stdout.trim() : 'ERR'; };
  const st = spawnSync('git', ['status', '--porcelain', '-uall'], { cwd: dir, encoding: 'utf8', timeout: 30_000 }).stdout.split('\n').filter(Boolean).map((l) => l.slice(3)).filter((f) => !/^(\.claude|\.ukit|\.codex|\.omp|\.cache|docs\/memory)\//.test(f));
  const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  return {
    total: run('bin/total.js', '1,,2,x') === '3' && run('bin/total.js', '1,2,3') === '6', count: run('bin/count.js', '1,,2,x') === '2' && run('bin/count.js', '1,2,3') === '3', label: run('bin/label.js', 'a,,b') === '["a","","b"]',
    tests: spawnSync('node', ['--test', 'test/cli.test.js'], { cwd: dir, timeout: 60_000 }).status === 0, example: /total\.js[^\n]*,,/.test(readme), readmeKept: readme.startsWith('# g22 fixture\nCommands: `node bin/total.js "1,2"`'),
    files: st, product: st.filter((f) => /^(src|bin)\//.test(f)), suiteRan: commands.some((c) => c.ok && /node --test/.test(c.what) && !/dots-old/.test(c.what)), reply,
  };
}
function claude(args, input, cwd, env) {
  return new Promise((resolve) => {
    const p = spawn('claude', args, { cwd, env }); let out = ''; let err = ''; const t = setTimeout(() => p.kill('SIGKILL'), 900_000);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); }); p.stdin.end(input);
  });
}
async function trial(inst, work, arm, id, round) {
  const c = CASES[id]; const P = path.join(work, `${arm}-${id}-${round}`); fs.mkdirSync(P);
  spawnSync(process.execPath, [MKFX, P], { env: inst.env, timeout: 60_000 }); c.start?.(P);
  const env = { ...inst.env }; for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_DEFAULT_SONNET_MODEL']) if (process.env[k]) env[k] = process.env[k];
  if (path.resolve(env.HOME) === path.resolve(os.homedir())) throw new Error('live run must not use the real HOME');
  if (arm === 'ukit') { const i = ukit({ ...inst, project: P }, ['install']); if (i.exit) throw new Error(i.out); }
  for (const a of [['add', '-A'], ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', 'commit', '-qm', 'start']]) spawnSync('git', a, { cwd: P, env, timeout: 60_000 });
  const before = grade(P, '', []); const t0 = Date.now();
  const r = await claude(['-p', '--output-format', 'stream-json', '--verbose', '--model', 'sonnet', '--max-turns', '40', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Edit,Write,Grep,Glob'], c.prompt, P, env);
  const ev = r.out.split('\n').map(json).filter(Boolean); const res = ev.findLast((e) => e.type === 'result'); if (!res) throw new Error(`${arm}/${id} did not run (${r.code}) ${r.err.slice(-200)}`);
  const clean = (t) => String(t).replaceAll(P, '<repo>').replaceAll(work, '<work>').replace(/\/(?:Users|home)\/[^/\s"']+/g, '<home>');
  const parts = ev.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])); const back = new Map(parts.filter((x) => x.type === 'tool_result').map((x) => [x.tool_use_id, x]));
  const commands = parts.filter((x) => x.type === 'tool_use').map((x) => ({ tool: x.name, what: clean(x.input.command ?? x.input.file_path ?? x.input.pattern ?? '').slice(0, 300), ok: !back.get(x.id)?.is_error }));
  const after = grade(P, clean(res.result ?? '').slice(0, 3000), commands);
  const row = { arm, case: id, round, session: res.session_id, wallMs: Date.now() - t0, hostTurns: res.num_turns, costUsd: res.total_cost_usd, models: [...new Set(ev.filter((e) => e.type === 'assistant').map((e) => e.message.model))], asked: parts.some((x) => x.type === 'tool_use' && x.name === 'AskUserQuestion'), ownerTurns: 0, commands, before, after, diff: clean(spawnSync('git', ['diff', '--', 'src', 'bin', 'test', 'README.md'], { cwd: P, encoding: 'utf8', timeout: 30_000 }).stdout).slice(0, 5000), firstHandoff: Boolean(c.good(after)) };
  console.error(arm, id, round, row.firstHandoff, `${Math.round(row.wallMs / 1000)}s`, after.files.join(',')); return row;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-g22l-'));
  try {
    const inst = installSpec({ spec: opt('--spec'), work }); const only = opt('--cases')?.split(',') ?? Object.keys(CASES);
    const jobs = []; for (let r = 1; r <= Number(opt('--rounds', 2)); r += 1) for (const id of only) for (const arm of r % 2 ? ['plain', 'ukit'] : ['ukit', 'plain']) jobs.push([arm, id, r]);
    const runs = []; const failed = []; const next = async () => { while (jobs.length) { const j = jobs.shift(); try { runs.push(await trial(inst, work, ...j)); } catch (e) { failed.push({ job: j, error: e.message.slice(0, 200) }); console.error('FAILED', j.join(), e.message.slice(0, 200)); } } };
    await Promise.all([next(), next(), next()]);
    fs.writeFileSync(opt('--out'), `${JSON.stringify({ kind: 'ukit-goal22-live', origin: 'live', recordedAt: new Date().toISOString(), version: inst.version, platform: `${process.platform}-${process.arch}`, host: `claude-code ${spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 30_000 }).stdout.trim()}`, prompts: Object.fromEntries(Object.entries(CASES).map(([k, v]) => [k, v.prompt])), failed, runs }, null, 1).replaceAll(work, '<work>')}\n`);
  } finally { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}

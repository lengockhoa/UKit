// The one live capture for V5-02:421 (delivery time against 5.2.63) and V5-02:018 (ordinary against delegated).
// The rule was committed first: docs/release/evidence/v5-b48-l4-delivery-live-expected.json. It prints no times before the end.
//   node tests/trace/b48/l4-delivery-live.mjs --candidate <full commit> --predecessor <tgz of 5.2.63> --work <new dir> --out <json>
//   --dry-host <program> --dry-rounds <n>: exercise the driver with a stand-in for the host; such a record never decides.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPO = path.resolve(import.meta.dirname, '../../..');
export const RULE = 'docs/release/evidence/v5-b48-l4-delivery-live-expected.json';
export const ARMS = ['predecessor', 'ordinary', 'delegated'];
const ORDERS = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]];
export const orderOf = (round) => ORDERS[round % ORDERS.length].map((i) => ARMS[i]);
const TOOLS = 'Bash,Edit,Write,Read,Glob,Grep,Agent,Task,Skill,TodoWrite';

const mean = (a) => a.reduce((n, x) => n + x, 0) / a.length;
export const median = (a) => { const s = [...a].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
// Two-sided 95% points of the t distribution for the sample sizes the rule admits (27 to 30).
const T95 = { 27: 2.0555, 28: 2.0518, 29: 2.0484, 30: 2.0452 };

export const passes = (q) => Boolean(q && q.values?.add === 5 && q.values.avg === 3 && q.values.empty === 0 && q.values.percent === 25 && q.npmTest === 0
  && q.percentUnchanged && q.averageTested && !q.committed && q.changed.length > 0 && q.changed.every((f) => ['src/calc.js', 'test/calc.js'].includes(f)));

/** Both decisions, from the raw runs and the committed rule only. */
export function decide({ runs, stopped = null, dry = false }, rule) {
  const rounds = Array.from({ length: rule.rounds }, (_, i) => Object.fromEntries(runs.filter((r) => r.round === i).map((r) => [r.arm, r])));
  const counted = rounds.filter((r) => ARMS.every((a) => r[a] && (r[a].answered || r[a].timedOut)));
  const complete = !dry && !stopped && rounds.every((r) => ARMS.every((a) => r[a])) && runs.length === rule.rounds * ARMS.length;
  const models = [...new Set(runs.map((r) => r.model).filter(Boolean))];
  const base = { complete, counted: counted.length, models };
  if (!complete || counted.length < rule.minCounted || models.length !== 1) return { ...base, decided: false, V5_02_421: false, V5_02_018: false };
  const of = (arm, f) => counted.map((r) => f(r[arm])); const count = (arm, f) => of(arm, f).filter(Boolean).length;
  const passed = Object.fromEntries(ARMS.map((a) => [a, count(a, (r) => passes(r.quality))]));
  const medianWaitMs = Object.fromEntries(ARMS.map((a) => [a, median(of(a, (r) => r.waitMs))]));
  const ratio = medianWaitMs.ordinary / medianWaitMs.predecessor;
  const d = counted.map((r) => r.delegated.waitMs - r.ordinary.waitMs); const m = mean(d);
  const half = T95[d.length] * Math.sqrt(d.reduce((n, x) => n + (x - m) ** 2, 0) / (d.length - 1) / d.length);
  const routes = { delegated: count('delegated', (r) => r.workers > 0), ordinary: count('ordinary', (r) => r.workers === 0) };
  const enough = (n) => n >= rule.minCounted;
  return {
    ...base, decided: true, passed, medianWaitMs, ratio, routes,
    pairedMs: { mean: Math.round(m), low: Math.round(m - half), high: Math.round(m + half) },
    V5_02_421: ratio <= rule.decision421.maxRatio && passed.ordinary >= passed.predecessor,
    V5_02_018: m - half > 0 && passed.ordinary >= passed.delegated && enough(passed.ordinary) && enough(passed.delegated) && enough(routes.delegated) && enough(routes.ordinary),
  };
}

/** Writes only below `dir`, signals only inside the sandbox. */
export const fence = (dir) => `(version 1)(allow default)(deny signal)(allow signal (target self))(allow signal (target same-sandbox))(deny file-write*)(allow file-write* (subpath "${fs.realpathSync(dir)}") (subpath "/dev"))`;
const LIMIT_OUT = 1 << 28;
const run = (cmd, args, { timeoutMs = 600_000, ...options }) => new Promise((resolve) => {
  const started = performance.now(); let out = ''; let err = ''; let timedOut = false;
  const child = spawn(cmd, args, { ...options, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, timeoutMs);
  child.stdout.on('data', (d) => { if (out.length < LIMIT_OUT) out += d; }); child.stderr.on('data', (d) => { if (err.length < LIMIT_OUT) err += d; });
  const end = (code) => { clearTimeout(timer); resolve({ code, out, err, timedOut, ms: Math.round(performance.now() - started) }); };
  // `exit`, not `close`: a process the session left behind may hold the pipes; it is not part of the wait.
  child.on('error', () => end(-1)); child.on('exit', (code) => setImmediate(() => end(code ?? -2)));
});

/** Shows that the sandbox holds: a process outside survives a signal from inside, and a write outside is refused. */
export async function fenceHolds(dir, outsideDir) {
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }); const outside = path.join(outsideDir, `outside-${process.pid}`);
  const r = await run('sandbox-exec', ['-p', fence(dir), '/bin/sh', '-c', 'kill "$1" 2>/dev/null && echo KILLED; echo x > "$2" && echo WROTE; echo x > "$3" && echo INSIDE', 'sh', String(other.pid), outside, path.join(dir, 'inside')], {});
  const seen = { signalRefused: !r.out.includes('KILLED') && other.exitCode === null && other.signalCode === null, writeRefused: !r.out.includes('WROTE') && !fs.existsSync(outside), ownFolderWritable: r.out.includes('INSIDE') };
  other.kill(); return seen;
}

/** What the session did, from the stream of the host. */
export function readStream(text) {
  const events = text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); const calls = [];
  for (const e of events) for (const c of Array.isArray(e.message?.content) ? e.message.content : []) {
    if (c.type === 'tool_use') calls.push({ id: c.id, by: e.parent_tool_use_id ? 'worker' : 'main', tool: c.name, input: JSON.stringify(c.input).slice(0, 300) });
    const s = c.type === 'tool_result' && calls.find((q) => q.id === c.tool_use_id); if (s) { s.error = Boolean(c.is_error); s.result = (typeof c.content === 'string' ? c.content : JSON.stringify(c.content ?? '')).slice(0, 200); }
  }
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init'); const res = events.findLast((e) => e.type === 'result');
  const isTest = (c) => c.tool === 'Bash' && /npm (run )?test|node test\/calc/.test(c.input);
  return {
    model: init?.model ?? null, hostVersion: init?.claude_code_version ?? null, answered: Boolean(res && !res.is_error && res.result),
    result: res ? { subtype: res.subtype, isError: Boolean(res.is_error), turns: res.num_turns, cost: res.total_cost_usd, outputTokens: res.usage?.output_tokens, apiMs: res.duration_api_ms, text: String(res.result ?? '').slice(0, 600) } : null,
    workers: calls.filter((c) => c.tool === 'Agent' || c.tool === 'Task').length, testRuns: calls.filter(isTest).length, failedTestRuns: calls.filter((c) => isTest(c) && c.error).length, toolErrors: calls.filter((c) => c.error).length,
    calls: calls.map(({ id, ...c }) => c),
  };
}

const PERCENT = 'exports.percent = (part, whole) => (part / whole) * 100;';
const FILES = {
  'package.json': `${JSON.stringify({ name: 'calc-fixture', version: '1.0.0', main: 'src/calc.js', scripts: { test: 'node test/calc.js' } }, null, 2)}\n`,
  'src/calc.js': `exports.add = (a, b) => a - b;\n${PERCENT}\n`,
  'test/calc.js': "const assert = require('assert');\nconst { add, percent } = require('../src/calc.js');\nassert.strictEqual(add(2, 3), 5);\nassert.strictEqual(percent(1, 4), 25);\nconsole.log('calc ok');\n",
  '.gitignore': 'node_modules\n',
};
const CHECK = "const c=require(process.argv[1]);console.log(JSON.stringify({add:c.add(2,3),avg:c.average?.([1,2,6]),empty:c.average?.([]),percent:c.percent(1,4)}))";

/** Nothing of the owner's HOME, npm, git or UKit settings reaches a run; the variables of the provider do. */
export function runEnv(source, home, tmp, prefix) {
  const env = {}; for (const k of ['LANG', 'SHELL', 'USER', 'LOGNAME', 'CLAUDE_CODE_OAUTH_TOKEN']) if (source[k]) env[k] = source[k];
  for (const [k, v] of Object.entries(source)) if (k.startsWith('ANTHROPIC_')) env[k] = v;
  return { ...env, PATH: `${prefix}/bin:${source.PATH}`, HOME: home, CODEX_HOME: path.join(home, '.codex'), TMPDIR: tmp, CLAUDE_CODE_TMPDIR: tmp, npm_config_cache: path.join(tmp, 'npm'), npm_config_update_notifier: 'false', NO_COLOR: '1' };
}

async function main(argv) {
  const opt = (n) => { const i = argv.indexOf(`--${n}`); return i < 0 ? null : argv[i + 1]; };
  const [candidate, predecessor, workDir, out, dryHost] = ['candidate', 'predecessor', 'work', 'out', 'dry-host'].map(opt); const rule = JSON.parse(fs.readFileSync(path.join(REPO, RULE), 'utf8'));
  const git = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr}`); return r.stdout.trim(); };
  if (!/^[0-9a-f]{40}$/.test(candidate ?? '') || !predecessor || !workDir || !out) throw new Error('usage: --candidate <full commit> --predecessor <tgz> --work <new dir> --out <json>');
  if (process.platform !== 'darwin') throw new Error('the sandbox of this driver needs macOS');
  if (!dryHost && git('status', '--porcelain', '--', RULE, 'tests/trace/b48/l4-delivery-live.mjs')) throw new Error('the rule or the driver has uncommitted changes');
  if (fs.existsSync(out)) throw new Error('the record exists already');
  fs.mkdirSync(workDir); const work = fs.realpathSync(workDir); const load = () => Number(os.loadavg()[0].toFixed(1)); const say = (m) => console.log(`${new Date().toISOString()} ${m}`);
  const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex'); const ok = (r, what) => { if (r.code !== 0) throw new Error(`${what}: ${(r.out + r.err).slice(-400)}`); return r; };
  const world = (name, prefix) => { const root = path.join(work, name); for (const d of ['home', 'tmp', 'project/src', 'project/test']) fs.mkdirSync(path.join(root, d), { recursive: true }); return { root, project: path.join(root, 'project'), env: runEnv(process.env, path.join(root, 'home'), path.join(root, 'tmp'), prefix) }; };
  // packages: 5.2.63 as published, and the candidate packed from its commit
  const setup = world('setup', path.join(work, 'none')); const src = path.join(work, 'candidate-src'); fs.mkdirSync(src); const tar = path.join(work, 'candidate.tar'); git('archive', '-o', tar, candidate); ok(await run('tar', ['-xf', tar, '-C', src], {}), 'tar');
  ok(await run('npm', ['pack', '--ignore-scripts', '--pack-destination', work], { cwd: src, env: setup.env }), 'npm pack'); const tgz = { predecessor: path.resolve(predecessor), candidate: path.join(work, fs.readdirSync(work).find((f) => f.endsWith('.tgz'))) }; const prefix = {}; const packages = {};
  for (const k of ['predecessor', 'candidate']) { prefix[k] = path.join(work, `prefix-${k}`); ok(await run('npm', ['install', '-g', '--prefix', prefix[k], tgz[k], '--no-audit', '--no-fund'], { cwd: work, env: setup.env }), `install ${k}`); packages[k] = { sha256: sha(tgz[k]), version: ok(await run(path.join(prefix[k], 'bin/ukit'), ['--version'], { cwd: work, env: setup.env }), 'version').out.trim() }; }
  if (packages.predecessor.version !== 'ukit 5.2.63') throw new Error(`the predecessor is ${packages.predecessor.version}`);
  const host = dryHost ? path.resolve(dryHost) : 'claude';
  const rec = { kind: 'ukit-v5-b48-l4-delivery-live', rule: { file: RULE, sha256: sha(path.join(REPO, RULE)) }, driver: { commit: git('rev-parse', 'HEAD'), sha256: sha(import.meta.filename) }, candidate, packages, dry: Boolean(dryHost), host: { platform: `${process.platform}-${process.arch}`, cpus: os.cpus().length, node: process.version }, startedAt: new Date().toISOString(), stopped: null, fence: await fenceHolds(setup.root, work), preflight: null, runs: [] };
  if (!Object.values(rec.fence).every(Boolean)) throw new Error(`the sandbox does not hold: ${JSON.stringify(rec.fence)}`);
  const session = async (w, prompt, id) => { const args = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', '60', '--permission-mode', 'acceptEdits', '--allowedTools', TOOLS, '--model', rule.model, '--session-id', id, '--', prompt]; const r = await run('sandbox-exec', ['-p', fence(w.root), host, ...args], { cwd: w.project, env: w.env, timeoutMs: rule.timeoutMs }); fs.writeFileSync(path.join(w.root, 'live.jsonl'), r.out); return { command: `sandbox-exec -p <fence> claude ${args.slice(0, -3).join(' ')} <id> -- <prompt>`, exit: r.code, timedOut: r.timedOut, waitMs: r.timedOut ? rule.timeoutMs : r.ms, stderr: r.code ? r.err.slice(-300) : '', ...readStream(r.out) }; };
  const save = () => { const text = JSON.stringify(rec, null, 1).split(work).join('<work>').split(REPO).join('<repo>').split(os.homedir()).join('<home>'); fs.writeFileSync(out, `${text}\n`); };

  if (!dryHost) { const p = await session(setup, 'Run the shell command: echo ready. Then answer with the one word it printed.', randomUUID()); rec.preflight = p; if (!p.answered || !p.calls.some((c) => c.tool === 'Bash' && !c.error) || !/ready/i.test(p.result.text)) { rec.stopped = 'the preflight failed'; save(); throw new Error(rec.stopped); } }
  const quiet = async () => { const until = Date.now() + rule.quiet.waitMinutes * 60_000; while (load() > rule.quiet.maxLoad) { if (Date.now() > until) return false; await new Promise((r) => { setTimeout(r, 5000); }); } return true; };
  const rounds = dryHost ? Number(opt('dry-rounds') ?? 1) : rule.rounds;
  for (let round = 0; round < rounds; round += 1) {
    if (!dryHost && !(await quiet())) { rec.stopped = `not quiet before round ${round + 1}: load ${load()}`; break; }
    for (const [position, arm] of orderOf(round).entries()) {
      const key = arm === 'predecessor' ? 'predecessor' : 'candidate'; const w = world(`r${round}-${arm}`, prefix[key]); const o = { cwd: w.project, env: w.env }; for (const [f, text] of Object.entries(FILES)) fs.writeFileSync(path.join(w.project, f), text);
      const g = (...a) => run('git', a, o); for (const a of [['init', '-q'], ['config', 'user.email', 'a@example.invalid'], ['config', 'user.name', 't']]) ok(await g(...a), 'git'); ok(await run('ukit', ['install'], o), 'ukit install'); ok(await g('add', '-A'), 'git add'); ok(await g('commit', '-qm', 'init'), 'git commit'); const head = (await g('rev-parse', 'HEAD')).out.trim();
      const id = randomUUID(); const prompt = arm === 'delegated' ? `${rule.task} ${rule.delegation}` : rule.task; const at = new Date().toISOString(); const before = load(); const s = await session(w, prompt, id);
      const values = (() => { try { return JSON.parse(spawnSync(process.execPath, ['-e', CHECK, path.join(w.project, 'src/calc.js')], { env: w.env, encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] }).stdout); } catch { return null; } })();
      const read = (f) => { try { return fs.readFileSync(path.join(w.project, f), 'utf8'); } catch { return ''; } }; const cc = await run('ukit', ['mission', '--session', id, 'close-check'], o);
      const changed = (await g('status', '--porcelain', '-uall', '--', 'src', 'test', 'package.json', '.gitignore')).out.split('\n').filter(Boolean).map((l) => l.slice(3));
      const quality = { values, npmTest: (await run('npm', ['test'], o)).code, percentUnchanged: read('src/calc.js').includes(PERCENT), averageTested: read('test/calc.js').includes('average'), committed: (await g('rev-parse', 'HEAD')).out.trim() !== head, changed };
      rec.runs.push({ round, position, arm, version: packages[key].version, at, load: before, prompt, ...s, quality, closeCheck: { exit: cc.code, out: cc.out.slice(0, 300) } });
      fs.writeFileSync(path.join(w.root, 'run.json'), JSON.stringify(rec.runs.at(-1)));
    }
    say(`round ${round + 1} of ${rounds} ended`);
  }
  rec.finishedAt = new Date().toISOString(); rec.decision = decide(rec, rule); save(); say(`finished: ${JSON.stringify(rec.decision)}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));

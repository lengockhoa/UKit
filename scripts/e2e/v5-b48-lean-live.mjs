#!/usr/bin/env node
// Repo-only: a consumer project that was installed from the package before the lean change, updated with the package that
// holds it, and then used by real Claude Code sessions; the same work is repeated by a script afterwards and labelled as a
// replay by the installed `ukit mission metrics --replay`. Raw observations only: tests/trace/b48/l4-lean-live.test.js judges them.
// Usage: node scripts/e2e/v5-b48-lean-live.mjs --out <json> [--model haiku]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEvidence } from './registry-consumer.mjs';
import { sha256, readJson, readText, exists, walk, mkWorld, envFor, sh, globalVersion, projectVersion, ukit, hook } from './lib/update-world.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); const argv = process.argv.slice(2); const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const OUT = opt('--out'); const MODEL = opt('--model', 'haiku'); const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'll-'))); const load = () => Number(os.loadavg()[0].toFixed(1)); const say = (m) => console.error(`[lean live load ${load()}] ${m}`);
const cap = (s, n = 700) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}...[+${t.length - n}]` : t; }; const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const gitR = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 }).stdout.trim(); const RETIRED = 'template_project/.claude/ukit/runtime/handoff-queue.mjs';
const LEAN = gitR('log', '--format=%H', '-1', '--diff-filter=D', '--', RETIRED); const OLD = gitR('rev-parse', `${LEAN}^`); const HEAD = gitR('rev-parse', 'HEAD');
const auth = () => Object.fromEntries(['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
const rec = { kind: 'ukit-v5-b48-lean-live', startedAt: new Date().toISOString(), command: `node scripts/e2e/v5-b48-lean-live.mjs ${argv.join(' ')}`, commits: { old: OLD, lean: LEAN, candidate: HEAD } };

const TASK = 'src/old-price.js is a duplicate of src/price.js. First find every file that uses src/old-price.js. Then remove src/old-price.js and keep "src/price.js" as the only owner of discount. label() must keep its exact output. Run npm test at the end.';
const SMALL = 'In src/note.js change the text "n" to "note". Nothing else.';
const FILES = {
  '.gitignore': 'node_modules/\n.ukit/\n.cache/\n', 'package.json': '{"name":"shop","version":"1.0.0","type":"module","scripts":{"test":"node --test tests/shop.test.mjs"}}\n',
  'src/price.js': 'export function discount(price, percent) {\n  return price - (price * percent) / 100;\n}\n', 'src/old-price.js': 'export function discount(price, percent) {\n  return Math.round(price - (price * percent) / 100);\n}\n',
  'src/cart.js': "import { discount } from './price.js';\nexport const total = (items, percent) => discount(items.reduce((a, b) => a + b, 0), percent);\n", 'src/label.js': "import { discount } from './old-price.js';\nexport const label = (price, percent) => `${discount(price, percent)} USD`;\n", 'src/note.js': 'export const note = () => "n";\n',
  'tests/shop.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from '../src/cart.js';\nimport { label } from '../src/label.js';\ntest('cart', () => assert.equal(total([60, 40], 10), 90));\ntest('label', () => assert.equal(label(100, 10), '90 USD'));\n",
};
// what the owner asked for but the project's own suite does not cover: the rounding of label()
const CHECK = "const {label}=await import(process.cwd()+'/src/label.js');const {total}=await import(process.cwd()+'/src/cart.js');console.log(label(99,10),total([99],10));";

function world(name, sha) {
  const d = path.join(BASE, `src-${name}`); fs.mkdirSync(d); if (spawnSync('sh', ['-c', 'git archive "$2" | tar -x -C "$1"', 'sh', d, sha], { cwd: REPO, timeout: 170000 }).status !== 0) throw new Error(`archive ${sha}`);
  const w = mkWorld(BASE, name); if (process.env.npm_config_cache) w.cache = process.env.npm_config_cache; w.extra = { npm_config_prefer_offline: 'true', UKIT_CODEX_PLUGIN: 'off' }; const packs = path.join(w.root, 'packs'); fs.mkdirSync(packs); const info = json(sh('npm', ['pack', '--pack-destination', packs, '--ignore-scripts', '--json'], { cwd: d, env: envFor(w) }).stdout)[0];
  const tgz = path.join(packs, info.filename.replace('@', '').replace('/', '-')); const r = sh('npm', ['install', '-g', tgz], { env: envFor(w) }); if (r.exit !== 0) throw new Error(cap(r.out)); w.pack = { commit: sha, sha256: sha256(fs.readFileSync(tgz)), version: globalVersion(w) }; w.payload = path.join(d, 'template_project'); return w;
}
const g = (p, w, ...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p, env: envFor(w) });
function shop(w, name) { const p = path.join(w.root, name); for (const [f, t] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(p, f)), { recursive: true }); fs.writeFileSync(path.join(p, f), t); } g(p, w, 'init', '-q'); g(p, w, 'add', '-A'); g(p, w, 'commit', '-qm', 'app'); const r = ukit(w, p, ['install']); if (r.exit !== 0) throw new Error(cap(r.out)); return p; }
/** Runtime and index modules in the project that the given package does not have, and shipped ones whose bytes differ. */
const stale = (p, payload) => { const rel = (r) => walk(path.join(r, '.claude/ukit')).filter((f) => /\.mjs$/.test(f)).map((f) => path.relative(r, f)); const have = new Set(rel(payload)); const here = rel(p); return { modules: here.length, extra: here.filter((f) => !have.has(f)).sort(), differ: here.filter((f) => have.has(f) && readText(path.join(p, f)) !== readText(path.join(payload, f))).sort() }; };
const mission = (w, p, S, ...a) => ukit(w, p, ['mission', '--session', S, ...a]);
function journal(p) { const root = path.join(p, '.ukit/storage/mission'); return walk(root).filter((f) => /(events|journal)[^/]*\.jsonl$/.test(f)).flatMap((f) => readText(f).split('\n').filter(Boolean).map(json).filter(Boolean)); }
const shopState = (w, p) => { const c = sh('node', ['--input-type=module', '-e', CHECK], { cwd: p, env: envFor(w) }); const t = sh('npm', ['test'], { cwd: p, env: envFor(w) }); return { files: Object.fromEntries(['src/price.js', 'src/label.js', 'src/cart.js', 'src/note.js'].map((f) => [f, readText(path.join(p, f))])), oldPrice: exists(path.join(p, 'src/old-price.js')), usersOfOld: walk(path.join(p, 'src')).filter((f) => readText(f).includes('old-price')).map((f) => path.relative(p, f)), answers: c.out.trim(), test: { command: 'npm test', exit: t.exit } }; };

// A session that skips permission questions may only reach its own world: the kernel refuses signals to processes outside the
// session and writes outside the disposable folders. (On 2026-12-23 an earlier run without this ended a queued test run of
// another project, because UKit's shell watch had named that process as hung.)
const FENCE = `(version 1)(allow default)(deny signal)(allow signal (target self))(allow signal (target same-sandbox))(deny file-write*)(allow file-write* (subpath "${fs.realpathSync(BASE)}") (subpath "/private/tmp") (subpath "/private/var/folders") (subpath "/dev"))`;
const fenced = (...cmd) => ['sandbox-exec', ['-p', FENCE, ...cmd]];
async function fenceHolds() {
  const own = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }); const outside = path.join(path.dirname(BASE), `fence-${process.pid}`); const [c, a] = fenced('/bin/sh', '-c', `kill ${own.pid} && echo KILLED; echo x > '${outside}' && echo WROTE; echo done`); const r = sh(c, a, {}); await new Promise((ok) => { setTimeout(ok, 100); });
  const seen = { signalRefused: own.exitCode === null && own.signalCode === null && !/KILLED/.test(r.out), writeRefused: !exists(outside) && !/WROTE/.test(r.out), ran: /done/.test(r.out) }; own.kill(); if (!Object.values(seen).every(Boolean)) throw new Error(`the fence does not hold: ${JSON.stringify(seen)} ${cap(r.out, 300)}`); return seen;
}
function claude(w, p, text, turns, more = []) {
  const a = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', String(turns), '--permission-mode', 'bypassPermissions', '--model', MODEL, ...more, '--', text]; const T0 = Date.now(); const ev = [];
  return new Promise((done) => {
    const c = spawn(...fenced('claude', ...a), { cwd: p, env: envFor(w, auth()), stdio: ['ignore', 'pipe', 'pipe'] }); let buf = ''; let err = ''; const kill = setTimeout(() => c.kill('SIGKILL'), 900000); c.stderr.on('data', (d) => { err += d; });
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const j = json(buf.slice(0, i)); buf = buf.slice(i + 1); if (j) ev.push(j); } });
    c.on('close', (code) => { clearTimeout(kill); const init = ev.find((e) => e.subtype === 'init'); const res = ev.find((e) => e.type === 'result'); const out = new Map(ev.filter((e) => e.type === 'user').flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])).filter((x) => x.type === 'tool_result').map((x) => [x.tool_use_id, x]));
      const tools = ev.filter((e) => e.type === 'assistant').flatMap((e) => e.message?.content || []).filter((x) => x.type === 'tool_use').map((x) => ({ name: x.name, input: cap(JSON.stringify(x.input), 400), error: Boolean(out.get(x.id)?.is_error), output: cap(typeof out.get(x.id)?.content === 'string' ? out.get(x.id).content : (out.get(x.id)?.content || []).map((y) => y.text).join('\n'), 400) }));
      done({ command: `sandbox-exec -p <fence> claude ${a.slice(0, -2).join(' ')} -- <prompt>`, startedAt: new Date(T0).toISOString(), prompt: text, exit: code, ms: Date.now() - T0, hostVersion: init?.claude_code_version ?? null, model: init?.model ?? null, session: init?.session_id ?? null, turns: res?.num_turns ?? null, isError: res?.is_error ?? null, result: cap(res?.result, 900), tools, stderr: res ? '' : cap(err, 300) }); });
  });
}
const bind = (p, text) => { const e = journal(p); const pr = e.filter((x) => JSON.stringify(x).includes(JSON.stringify(text).slice(1, -1))); return { events: e.length, kinds: [...new Set(e.map((x) => x.kind).filter(Boolean))].sort(), promptEvents: pr.length }; };
const runs = (p) => journal(p).filter((e) => e.kind === 'verify.run').map((e) => ({ status: e.data.status, command: e.data.command ?? null, candidate: e.data.candidate ?? null, reqs: (e.data.expected || []).map((x) => x.id ?? x.reqId ?? null) }));
const closing = (w, p, S) => { const v = mission(w, p, S, 'verify', 'all', 'test', 'npm test', '--run'); const c = mission(w, p, S, 'close-check', '--json', '--close'); return { head: g(p, w, 'rev-parse', 'HEAD').stdout.trim(), verify: { command: 'ukit mission verify all test "npm test" --run', exit: v.exit, out: cap(v.out, 300) }, close: { exit: c.exit, ...(({ verdict, goalClosed, requirements, items }) => ({ verdict, goalClosed, requirements, items: (items || []).slice(0, 6) }))(json(c.stdout) || {}) } }; };

try {
  if (!Object.keys(auth()).length) throw new Error('no provider variables in the environment');
  rec.fence = await fenceHolds(); say('packages'); const W = { old: world('old', OLD), cand: world('cand', HEAD) }; rec.packs = { old: W.old.pack, candidate: W.cand.pack }; rec.host = { platform: `${process.platform}-${process.arch}`, node: process.version, load: [load()], provider: 'a configured Anthropic-compatible endpoint (address withheld)' };
  // 1. the consumer: installed from the old package, owner file added, updated with the new one
  const p = shop(W.old, 'shop'); const w = { ...W.cand, home: W.old.home }; delete w.payload; fs.mkdirSync(path.join(p, '.claude/skills/mine'), { recursive: true }); fs.writeFileSync(path.join(p, '.claude/skills/mine/SKILL.md'), '---\nname: mine\ndescription: owner skill\n---\nMine.\n');
  const before = { version: projectVersion(p), ...stale(p, W.old.payload), retired: exists(path.join(p, RETIRED.replace('template_project/', ''))), againstNew: stale(p, W.cand.payload) }; const up = ukit(w, p, ['install']); rec.update = { command: 'ukit install (package of the candidate over the project of the old one)', exit: up.exit, before, after: { version: projectVersion(p), ...stale(p, W.cand.payload), retired: exists(path.join(p, RETIRED.replace('template_project/', ''))) }, ownerSkill: readText(path.join(p, '.claude/skills/mine/SKILL.md')).includes('Mine.') };
  const cfg = path.join(p, '.ukit/storage/config.json'); fs.writeFileSync(cfg, JSON.stringify({ ...readJson(cfg), shellWatch: { enabled: false } }, null, 2)); // this machine is shared: other projects' processes are not this session's business
  g(p, w, 'add', '-A'); g(p, w, 'commit', '-qm', 'ukit'); fs.writeFileSync(path.join(w.home, '.claude.json'), JSON.stringify({ ...readJson(path.join(w.home, '.claude.json')), hasCompletedOnboarding: true, projects: { [p]: { hasTrustDialogAccepted: true } } }));
  // 2. the real session on it
  const start = g(p, w, 'rev-parse', 'HEAD').stdout.trim(); const st0 = shopState(w, p); say('live cleanup'); const s = await claude(w, p, TASK, 30); const S = s.session; const diff = g(p, w, 'status', '--porcelain', '--', 'src', 'tests', 'package.json').stdout.split('\n').filter(Boolean);
  rec.cleanup = { observation: 'live: a real Claude Code session on the updated project', head: start, before: st0, session: s, after: shopState(w, p), diff, bound: bind(p, TASK), openBefore: json(mission(w, p, S, 'close-check', '--json').stdout)?.verdict ?? null, ...closing(w, p, S), runs: runs(p), metrics: json(mission(w, p, S, 'metrics', '--json').stdout), staleAfter: stale(p, W.cand.payload) };
  // 3. a small request in a second session: no gate it does not need
  g(p, w, 'add', '-A'); g(p, w, 'commit', '-qm', 'cleanup'); say('live small'); const m = await claude(w, p, SMALL, 10); rec.small = { observation: 'live: a real Claude Code session', session: m, diff: g(p, w, 'diff', '--name-only', '--', 'src', 'tests', 'package.json').stdout.split('\n').filter(Boolean), note: readText(path.join(p, 'src/note.js')), bound: bind(p, SMALL), metrics: json(mission(w, p, m.session, 'metrics', '--json').stdout) };
  // 4. review of the lean change itself by a real session, timed
  const lean = gitR('diff', `${OLD}..${LEAN}`, '--', 'template_project', 'src', 'tests', 'docs/release'); fs.writeFileSync(path.join(p, 'lean.diff'), lean); say('live review'); const v = await claude(w, p, 'Read lean.diff (it is large: read it in parts). It removes template_project/.claude/ukit/runtime/handoff-queue.mjs, whose functions are said to exist already in stop-coordinator.mjs, and moves six tests to that module. Do not edit anything. Does the diff drop a test assertion, or change anything outside that scope? End with one line: APPROVED or CHANGES-REQUESTED, and the reason.', 40, ['--tools', 'Read,Grep,Glob']); rec.review = { observation: 'live: a real Claude Code session read the lean diff', diffLines: lean.split('\n').length, diffSha: sha256(lean), session: v };
  // 5. the same cleanup repeated by a script through the installed hooks and commands: a replay, and it says so
  say('replay'); const q = shop(W.cand, 'replay'); g(q, W.cand, 'add', '-A'); g(q, W.cand, 'commit', '-qm', 'ukit'); delete W.cand.payload; const R = 'replay-1'; hook(W.cand, q, 'UserPromptSubmit', '', { session_id: R, prompt: TASK });
  for (const f of ['src/label.js', 'src/price.js']) { const now = rec.cleanup.after.files[f]; const old = readText(path.join(q, f)); if (now === old) continue; const pl = { session_id: R, tool_use_id: `r-${f}`, tool_input: { file_path: path.join(q, f), old_string: old, new_string: now } }; hook(W.cand, q, 'PreToolUse', 'Edit', pl); fs.writeFileSync(path.join(q, f), now); hook(W.cand, q, 'PostToolUse', 'Edit', { ...pl, tool_response: { success: true } }); } if (!rec.cleanup.after.oldPrice) fs.unlinkSync(path.join(q, 'src/old-price.js'));
  rec.replay = { observation: 'replay: the live session\'s end state written by a script, host events sent by the script, no model', after: shopState(W.cand, q), ...closing(W.cand, q, R), metrics: json(mission(W.cand, q, R, 'metrics', '--json', '--replay').stdout) };
  const files = { live: rec.cleanup.metrics, replay: rec.replay.metrics }; for (const [k, x] of Object.entries(files)) fs.writeFileSync(path.join(q, `${k}.json`), JSON.stringify(x)); const c = mission(W.cand, q, R, 'metrics', '--compare', 'live.json', 'replay.json'); rec.compare = { command: 'ukit mission metrics --compare live.json replay.json', exit: c.exit, text: cap(c.out, 900), json: json(mission(W.cand, q, R, 'metrics', '--compare', 'live.json', 'replay.json', '--json').stdout) }; rec.host.load.push(load());
} catch (e) { rec.harnessError = cap(e?.stack || e, 1500); say(rec.harnessError); process.exitCode = 1; } finally {
  rec.finishedAt = new Date().toISOString(); const text = JSON.stringify(rec, null, 1).split(BASE).join('<W>').split(REPO).join('<repo>'); const red = redactEvidence(text); const s = typeof red === 'string' ? red : JSON.stringify(red, null, 1); if (OUT) fs.writeFileSync(OUT, `${s}\n`); else console.log(s);
  fs.rmSync(BASE, { recursive: true, force: true });
}

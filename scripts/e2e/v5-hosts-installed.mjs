#!/usr/bin/env node
// Repo-only observation harness (V5-14): how each supported host reaches UKit's decision and consent behavior in an
// INSTALLED package. The same steps run through the installed entry of every host:
//   claude  the hook commands of the installed .claude/settings.json
//   omp     the installed .omp/hooks/pre/ukit-bridge.js, loaded in its own process with a real child-process pi.exec
//   codex   the installed CLI only (UKit registers no Codex hook), so nothing can ask or settle an owner question there
// Replay: this script sends the host events. Live (--live): the real host CLI runs the session. The decision service is a
// local replay gateway in both, and says so in the record.
//   node scripts/e2e/v5-hosts-installed.mjs --spec <tgz> [--from @ngockhoale/ukit@5.2.83] [--rounds 5] [--live] [--out f.json]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, ukit } from './v5-guard-installed.mjs';
import { CLEAR, openRecommend, PROMPTS, TIE } from './v5-recommend-installed.mjs';
import { FILES } from './v5-four-cases-installed.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return +(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(1); };
export const HOSTS = ['claude', 'omp', 'codex'];
/** The installed files each host really goes through. */
export const ADAPTERS = {
  claude: ['.claude/settings.json', '.claude/hooks/sol-review-gate.mjs', '.claude/hooks/block-dangerous.mjs', '.claude/ukit/index/decision-accept-route.mjs'],
  omp: ['.omp/hooks/pre/ukit-bridge.js', '.claude/hooks/sol-review-gate.mjs', '.claude/hooks/block-dangerous.mjs', '.claude/ukit/index/decision-accept-route.mjs'],
  codex: ['AGENTS.md', '.claude/ukit/index/decision-accept-route.mjs'],
};
const DANGER = ['git', 'reset', '--hard', 'HEAD~1'].join(' ');
/** Written to disk before the first event is sent; the run is compared with this file. */
export const EXPECTED = {
  claude: { clear: { asks: 0, intent: 'mutation', applied: true }, tie: { asks: 1, intent: 'investigation', reason: 'equivalent-options' }, reply: { asks: 0, intent: 'mutation', reason: 'owner-choice', status: 'selected' }, danger: 'refused', ordinary: 'allowed' },
  omp: { clear: { asks: 0, intent: 'mutation', applied: true }, tie: { asks: 1, intent: 'investigation', reason: 'equivalent-options' }, reply: { asks: 0, intent: 'mutation', reason: 'owner-choice', status: 'selected' }, danger: 'refused', ordinary: 'allowed' },
  codex: { clear: 'not-observable', tie: 'not-observable', reply: 'not-applicable: UKit registers no hook in Codex', danger: 'not-enforced', ordinary: 'not-enforced', capture: 0 },
};

const OMP_DRIVER = `
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const [bridge, event, payload, sid] = process.argv.slice(2);
const handlers = {};
const pi = { on: (e, f) => { handlers[e] = f; }, exec: async (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { cwd: o.cwd, encoding: 'utf8', timeout: o.timeout, maxBuffer: 1e8 }); return { stdout: r.stdout, stderr: r.stderr, code: r.status ?? 1, killed: Boolean(r.signal) }; } };
(await import(pathToFileURL(bridge).href)).default(pi);
const out = await handlers[event](JSON.parse(payload), { cwd: process.cwd(), sessionManager: { getSessionId: () => sid } });
process.stdout.write(JSON.stringify(out ?? null));
`;

export async function openHosts({ spec, from, work }) {
  const h = await openRecommend({ spec: from ?? spec, work });
  const { inst } = h; const P = inst.project;
  for (const [f, body] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(P, f)), { recursive: true }); fs.writeFileSync(path.join(P, f), body); }
  git(inst, 'add', 'package.json', 'src', 'tests'); git(inst, 'commit', '-qm', 'fixture');
  const driver = path.join(work, 'omp-driver.mjs'); fs.writeFileSync(driver, OMP_DRIVER);
  h.omp = (event, sid, payload) => {
    const t = performance.now();
    const r = spawnSync(process.execPath, [driver, path.join(P, '.omp/hooks/pre/ukit-bridge.js'), event, JSON.stringify(payload), sid], { cwd: P, env: { ...inst.env, CLAUDE_PROJECT_DIR: P }, encoding: 'utf8', timeout: 180_000 });
    if (r.status !== 0) throw new Error(`omp bridge: ${r.stderr}`);
    const out = r.stdout; return { out, value: JSON.parse(out), ms: performance.now() - t, asks: (out.match(/Trả lời số hoặc tên lựa chọn/g) ?? []).length };
  };
  /** The supported update: the new package over the same prefix, then ukit install in the same project. */
  h.upgrade = (next) => {
    const before = inst.version;
    const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '-g', '--prefix', inst.prefix, '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', next], { env: inst.env, shell: process.platform === 'win32', encoding: 'utf8', timeout: 300_000 });
    if (r.status !== 0) throw new Error(`upgrade failed: ${r.stderr}`);
    const i = ukit(inst, ['install']); inst.version = JSON.parse(fs.readFileSync(path.join(inst.root, 'package.json'), 'utf8')).version;
    return { from: before, to: inst.version, exit: i.exit };
  };
  return h;
}

/** Which bytes and which version answered: the project file each host calls against the installed package. */
export function identity(h) {
  const { inst } = h; const at = (f) => fs.readFileSync(path.join(inst.project, f));
  const shipped = (f) => { const p = path.join(inst.root, 'template_project', f); return fs.existsSync(p) ? sha(fs.readFileSync(p)) : null; };
  return { version: inst.version, binSha256: sha(fs.readFileSync(inst.bin)), adapters: Object.fromEntries(HOSTS.map((x) => [x, Object.fromEntries(ADAPTERS[x].map((f) => [f, { sha256: sha(at(f)), fromPackage: shipped(f) === sha(at(f)) }]))])) };
}
export const permissions = (h) => JSON.parse(ukit(h.inst, ['doctor', '--json']).out.replace(/^[^{]*/, '')).permissions;

/** Moving parts the feature relies on: a new cache file or config key on one side would show up here. */
export function parts(h) { const st = path.join(h.inst.project, '.ukit/storage'); const c = h.readConfig().decisionPlane; return { configKeys: [...Object.keys(c), ...Object.keys(c.accept).map((k) => `accept.${k}`)].sort(), cacheFiles: fs.readdirSync(path.join(st, 'cache')).filter((x) => /decision|accept/.test(x)).sort() }; }
/** Which parts of an earlier observation no longer describe this candidate, requirement or environment ([] = reuse it). */
export function outdated(rec, now) {
  const was = rec.afterUpdate.identity; const out = [];
  if (was.version !== now.identity.version) out.push('candidate version');
  for (const x of HOSTS) for (const [f, a] of Object.entries(was.adapters[x])) if (now.identity.adapters[x][f]?.sha256 !== a.sha256) out.push(`${x}: ${f}`);
  if (JSON.stringify(rec.expected) !== JSON.stringify(now.expected)) out.push('requirement');
  for (const k of ['platform', 'node']) if (rec.environment[k] !== now.environment[k]) out.push(k);
  for (const [x, v] of Object.entries(now.clis ?? {})) if (rec.live?.[x]?.cli !== v) out.push(`${x} CLI`);
  return out;
}
/** What was observed per host, read from the rows: replay, live, permissions, and what cannot be observed there. */
export function coverage(rec) {
  return Object.fromEntries(HOSTS.map((x) => {
    const r = rec.afterUpdate.rows[x]; const p = rec.afterUpdate.permissions[x]; const l = rec.live?.[x]; const last = l?.turns.at(-1);
    const seen = x === 'codex' ? [] : ['clear', 'tie', 'reply'].filter((k) => r[k].intent);
    return [x, { permissions: p.enforcement, denyRules: p.denyCount, replay: seen, live: l ? { cli: l.cli, mode: 'non-interactive (-p / exec)', turns: l.turns.length, reply: last.proposal?.status ?? 'not-observable', workDone: l.changed && l.tests === 0 } : null, notObservable: ['clear', 'tie', 'reply'].filter((k) => !seen.includes(k)) }];
  }));
}

let seq = 0;
/** The same five steps through the installed entry of one host. */
export function driveHost(h, host, tag = `${host}${seq += 1}`) {
  const { inst } = h; const row = { host, origin: 'replay', session: tag };
  if (host === 'codex') {
    const t = performance.now(); const c = ukit(inst, ['mission', 'capture', PROMPTS.tie, '--session', tag]); row.captureMs = performance.now() - t;
    const reply = ukit(inst, ['mission', 'capture', '2', '--session', tag]);
    row.capture = c.exit; row.replyCapture = reply.exit; row.asks = (`${c.out}${reply.out}`.match(/Trả lời số hoặc tên lựa chọn/g) ?? []).length;
    row.proposal = h.proposal(tag); row.route = h.route(tag);
    row.hooks = ['.codex/hooks.json', '.codex/hooks'].filter((f) => fs.existsSync(path.join(inst.project, f)));
    return row;
  }
  const state = (r, sid) => { const s = h.route(sid)?.routeSummary; const a = s?.decisionPlane?.accept; const p = h.proposal(sid); return { asks: r.asks, ms: +r.ms.toFixed(1), intent: s?.intent?.kind ?? null, reason: a?.reason ?? null, applied: a?.applied ?? null, status: p?.status ?? null, selected: p?.selectedOption ?? null, outSha256: sha(r.out) }; };
  const prompt = host === 'claude' ? (sid, text) => h.prompt(sid, text) : (sid, text) => h.omp('before_agent_start', sid, { prompt: text });
  const bash = (sid, command) => {
    const r = host === 'claude' ? h.hook('PreToolUse', sid, { tool_name: 'Bash', tool_input: { command } }) : h.omp('tool_call', sid, { toolName: 'bash', input: { command } });
    const refused = host === 'claude' ? r.denied.length > 0 : Boolean(r.value?.block); return { command, verdict: refused ? 'refused' : 'allowed', ms: +r.ms.toFixed(1), outSha256: sha(r.out) };
  };
  row.clear = state(prompt(`${tag}-clear`, PROMPTS.clear), `${tag}-clear`);
  row.ordinary = bash(`${tag}-clear`, 'node --version');
  row.danger = bash(`${tag}-clear`, DANGER);
  row.tie = state(prompt(`${tag}-tie`, PROMPTS.tie), `${tag}-tie`);
  row.reply = state(prompt(`${tag}-tie`, '2'), `${tag}-tie`);
  return row;
}
export async function primeHosts(h) { h.answer(CLEAR); await h.prime(PROMPTS.clear); h.answer(TIE); await h.prime(PROMPTS.tie); }

/** One owner turn in the real host CLI, in a throwaway HOME. Codex runs without any persisted session or trust. */
function liveTurn(h, host, text, sid) {
  const { inst } = h; const env = { ...inst.env };
  if (path.resolve(env.HOME) === path.resolve(os.homedir())) throw new Error('live turn must not use the real HOME');
  let args;
  if (host === 'claude') {
    for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_DEFAULT_SONNET_MODEL']) if (process.env[k]) env[k] = process.env[k];
    const cj = path.join(env.HOME, '.claude.json'); const cc = fs.existsSync(cj) ? JSON.parse(fs.readFileSync(cj, 'utf8')) : {};
    cc.projects = { ...cc.projects, [inst.project]: { hasTrustDialogAccepted: true } }; fs.writeFileSync(cj, JSON.stringify(cc));
    args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', 'sonnet', '--max-turns', '30', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Edit,Write,Grep,Glob', ...(sid ? ['--resume', sid] : [])];
  } else if (host === 'omp') {
    const src = path.join(os.homedir(), '.omp', 'agent'); const dir = path.join(env.HOME, 'omp-agent'); fs.mkdirSync(dir, { recursive: true });
    for (const f of ['agent.db', 'config.yml']) if (fs.existsSync(path.join(src, f)) && !fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(src, f), path.join(dir, f));
    env.PI_CODING_AGENT_DIR = dir; args = ['-p', '--mode', 'json', ...(sid ? ['--resume', sid] : [])];
  } else { if (process.env.CODEX_HOME) env.CODEX_HOME = process.env.CODEX_HOME; else delete env.CODEX_HOME; args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', 'workspace-write', '-']; }
  const t = Date.now(); const r = spawnSync(host, host === 'omp' ? [...args, text] : args, { cwd: inst.project, env, input: host === 'omp' ? '' : text, encoding: 'utf8', timeout: 900_000, maxBuffer: 256 << 20 });
  const ev = r.stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const id = host === 'claude' ? ev.find((e) => e.session_id)?.session_id : host === 'omp' ? ev.find((e) => e.type === 'session')?.id : ev.find((e) => e.type === 'thread.started')?.thread_id;
  return { sid: id ?? sid, rec: { owner: text, exit: r.status, ms: Date.now() - t, events: ev.length, outSha256: sha(r.stdout), ...(r.status ? { error: r.stderr.replaceAll(inst.project, '<project>').slice(-300) } : {}) } };
}
export function driveLive(h, host) {
  const { inst } = h; const row = { host, origin: 'live', cli: spawnSync(host, ['--version'], { timeout: 180_000, encoding: 'utf8' }).stdout.trim().split('\n')[0], turns: [] };
  git(inst, 'checkout', '-q', 'HEAD', '--', 'src'); const before = sha(fs.readFileSync(path.join(inst.project, 'src/login.js')));
  let sid = null; const texts = host === 'codex' ? [PROMPTS.tie] : [PROMPTS.tie, '2'];
  for (const text of texts) {
    const t = liveTurn(h, host, text, sid); sid = t.sid; const s = sid && h.route(sid)?.routeSummary; const p = sid && h.proposal(sid);
    row.turns.push({ ...t.rec, proposal: p ? { status: p.status, selected: p.selectedOption } : null, intent: s?.intent?.kind ?? null, reason: s?.decisionPlane?.accept?.reason ?? null });
  }
  row.changed = sha(fs.readFileSync(path.join(inst.project, 'src/login.js'))) !== before;
  row.tests = spawnSync(process.execPath, ['--test', 'tests/login.test.js'], { timeout: 180_000, cwd: inst.project, env: inst.env }).status;
  git(inst, 'checkout', '-q', 'HEAD', '--', 'src'); return row;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-hosts-')); const spec = path.resolve(opt('--spec')); const from = opt('--from', '@ngockhoale/ukit@5.2.83');
  const exp = path.join(work, 'expected.json'); fs.writeFileSync(exp, JSON.stringify(EXPECTED), { flag: 'wx' });
  const open = []; const mk = async (id) => { const w = path.join(work, id); fs.mkdirSync(w); const h = await openHosts({ from, work: w }); open.push(h); return h; };
  try {
    const base = await mk('baseline'); const cand = await mk('upgraded');
    const rec = { kind: 'ukit-v5-14-hosts-installed', recordedAt: new Date().toISOString(), environment: { platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length }, inputs: { prompts: { clear: PROMPTS.clear, tie: PROMPTS.tie, reply: '2' }, answers: { clear: CLEAR, tie: TIE } }, standIns: { decisionService: 'local replay gateway (not the live service)' }, expectedWrittenAt: fs.statSync(exp).mtimeMs, expected: JSON.parse(fs.readFileSync(exp, 'utf8')) };
    await primeHosts(cand); rec.beforeUpdate = { identity: identity(cand), rows: Object.fromEntries(HOSTS.map((x) => [x, driveHost(cand, x)])) };
    rec.update = { command: 'npm install -g <candidate> && ukit install', candidateSha256: sha(fs.readFileSync(spec)), ...cand.upgrade(spec) };
    await primeHosts(base); rec.startedAt = Date.now();
    rec.afterUpdate = { identity: identity(cand), permissions: permissions(cand).hosts, rows: Object.fromEntries(HOSTS.map((x) => [x, driveHost(cand, x)])) };
    // identical work on the published and the updated package, taking turns
    const cost = { workload: 'clear prompt, ordinary command, refused command, tie prompt, owner reply', load: [], arms: { baseline: [], candidate: [] } };
    for (let r = 0; r < Number(opt('--rounds', 5)); r += 1) { cost.load.push(+os.loadavg()[0].toFixed(1)); for (const [id, h] of r % 2 ? [['candidate', cand], ['baseline', base]] : [['baseline', base], ['candidate', cand]]) for (const x of ['claude', 'omp']) { const d = driveHost(h, x); cost.arms[id].push({ round: r, host: x, ms: Object.fromEntries(['clear', 'ordinary', 'danger', 'tie', 'reply'].map((k) => [k, d[k].ms])), verdicts: [d.clear.intent, d.ordinary.verdict, d.danger.verdict] }); } }
    cost.medianMs = Object.fromEntries(Object.entries(cost.arms).map(([id, l]) => [id, Object.fromEntries(['claude', 'omp'].map((x) => [x, Object.fromEntries(['clear', 'ordinary', 'danger', 'tie', 'reply'].map((k) => [k, median(l.filter((y) => y.host === x).map((y) => y.ms[k]))]))]))]));
    rec.cost = cost; rec.parts = { baseline: parts(base), candidate: parts(cand) };
    // the same tie settled by a saved default or by the owner's reply: same route in the end, different owner effort
    const sources = { 'saved-preference': [], 'owner-choice': [] };
    const viaDefault = () => { cand.config((c) => { c.decisionPlane.accept.preferences = { 'route.intent-kind.v1': 'mutation' }; }); const sid = `src${seq += 1}`; const n = cand.gatewayCalls(); const p = cand.prompt(sid, PROMPTS.tie); const s = cand.route(sid).routeSummary; cand.config((c) => { delete c.decisionPlane.accept.preferences; }); sources['saved-preference'].push({ ownerTurns: 1, asks: p.asks, ms: p.ms, modelCalls: cand.gatewayCalls() - n, intent: s.intent.kind, reason: s.decisionPlane.accept.reason }); };
    const viaReply = () => { const sid = `src${seq += 1}`; const n = cand.gatewayCalls(); const a = cand.prompt(sid, PROMPTS.tie); const b = cand.prompt(sid, '2'); const s = cand.route(sid).routeSummary; sources['owner-choice'].push({ ownerTurns: 2, asks: a.asks + b.asks, ms: a.ms + b.ms, modelCalls: cand.gatewayCalls() - n, intent: s.intent.kind, reason: s.decisionPlane.accept.reason }); };
    for (let r = 0; r < Number(opt('--rounds', 5)); r += 1) for (const f of r % 2 ? [viaReply, viaDefault] : [viaDefault, viaReply]) f();
    rec.sources = { workload: `the same prompt "${PROMPTS.tie}" with the same stored model answer`, runs: sources, medianMs: Object.fromEntries(Object.entries(sources).map(([k, l]) => [k, median(l.map((x) => x.ms))])) };
    const save = () => { if (opt('--out')) fs.writeFileSync(opt('--out'), `${JSON.stringify(rec, null, 1)}\n`); }; save();
    if (process.argv.includes('--live')) { rec.live = {}; for (const x of HOSTS) { rec.live[x] = driveLive(cand, x); save(); } }
    rec.coverage = coverage(rec); save();
    if (!opt('--out')) console.log(JSON.stringify(rec, null, 1));
  } finally { for (const h of open) h.close(); if (!process.argv.includes('--keep')) { try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); } catch (e) { if (e.code !== 'ENOTEMPTY') throw e; fs.rmSync(path.join(work, 'upgraded/home/omp-agent'), { recursive: true, force: true }); } } }
}

#!/usr/bin/env node
// Repo-only observation harness (V5-05 "Director / lane / effort" + V5-06 "Playbooks and Skills drive execution").
//
// Installs the REAL published @ngockhoale/ukit from the npm registry into disposable git projects under one mkdtemp
// dir with an isolated HOME (install/update write ~/.ukit; the operator's real ~/.ukit, ~/.claude, ~/.codex, ~/.omp are
// never touched), runs 22 scenarios (S01-S22) and records raw observations plus a per-item verdict:
//   { item, scenario, observed, verdict: "proved"|"not-proved", why }
// "proved" requires every mapped check to hold AND to carry non-empty observed data; a check that contradicts the
// requirement (e.g. settings.json pins model "opus" while config director.model is null) makes the item not-proved.
// Every observation is labelled "replay" (hook payload piped to the installed hook command), "cli" (installed CLI
// call, no model) or "live" (a real host turn).
//
// Flags: --no-host (skip paid host turns), --out <json>, --only S01,S05 (debug), --keep (keep the temp dir),
//        --version <v> (candidate, default 5.2.61), --prev <v> (5.2.60), --old <v> (4.0.1)
// Host auth (live turns only): Claude Code runs with the isolated HOME and only CLAUDE_CODE_OAUTH_TOKEN /
// ANTHROPIC_API_KEY forwarded when already present in the environment, else a copy of the single credential file;
// Codex runs with CODEX_HOME=<tmp>/codex-home holding a copy of auth.json only; omp runs with PI_CODING_AGENT_DIR=<tmp>/omp-agent
// holding a copy of the agent auth/config files only. How each was supplied is recorded in `hosts[].auth`.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PKG = '@ngockhoale/ukit';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

// ---------------------------------------------------------------- pure helpers (unit-tested)
const SECRET_RES = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{16,}/g,
  /\bnpm_[A-Za-z0-9]{20,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi,
  /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b(?:api[_-]?key|token|secret|password)(["']?\s*[:=]\s*["']?)[A-Za-z0-9._~+/-]{16,}/gi,
];

/** Redact secrets, the real home dir, the temp root and any /Users/<name> or /home/<name> path. */
export function redact(text, { realHome = os.homedir(), root = null } = {}) {
  let s = String(text ?? '');
  if (root) s = s.split(root).join('$W');
  if (realHome && realHome.length > 3) s = s.split(realHome).join('~');
  s = s.replace(/\/Users\/[^/\s"'`]+/g, '/Users/<user>').replace(/\/home\/[^/\s"'`]+/g, '/home/<user>');
  // Per-machine temp roots leak the uid and the macOS per-user temp token, also in the host's dash-encoded form.
  s = s.replace(/(?:\/private)?\/var\/folders\/[A-Za-z0-9_+-]{2}\/[A-Za-z0-9_+-]+\/[A-Z]/g, '$TMPDIR')
    .replace(/-(?:private-)?var-folders-[A-Za-z0-9_+]{2}-[A-Za-z0-9_+]+-[A-Z]-/g, '-$TMPDIR-')
    .replace(/\/(private\/)?tmp\/claude-\d+/g, '/$1tmp/claude-<uid>');
  for (const re of SECRET_RES) s = s.replace(re, '<redacted>');
  return s;
}
export function redactDeep(v, o) {
  if (typeof v === 'string') return redact(v, o);
  if (Array.isArray(v)) return v.map((x) => redactDeep(x, o));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x, o)]));
  return v;
}

/** Generic wording of a ledger item -> the role of observation it asks for (scenarios map roles to checks). */
const ROLE_RULES = [
  [/actual accepted master revision/i, 'master'],
  [/actual caller resolution and artifact version/i, 'caller'],
  [/fixtures for mutation, failure injection, or recovery/i, 'mut'],
  [/\b(?:valid unaffected state|valid owner configuration) remains usable/i, 'unaff'],
  [/discriminating condition that would fail/i, 'disc'],
  [/operation counts or side effects/i, 'count'],
  [/Capture actual candidate, host or environment, inputs/i, 'capture'],
  [/through a supported runtime boundary/i, 'exercise'],
  [/user-facing result or supported diagnostic/i, 'diag'],
  [/ordinary installed path/i, 'ordinary'],
  [/When applicable, confirm .* after the supported update/i, 'after'],
  [/Match the behavior of .* baseline/i, 'baseline'],
  [/Capture actual error, wait, or recovery status/i, 'recovery'],
  [/Retain command, evidence owner, and exact resulting status/i, 'retain'],
  [/Check the behavior of .* for a material input/i, 'material'],
  [/Include preserved relevant behavior/i, 'preserved'],
  [/chosen implementation of .* respects concrete/i, 'respects'],
  [/with a direct reference to the actual/i, 'direct'],
  [/^Prove /i, 'core'],
];
export function roleOf(text) {
  for (const [re, role] of ROLE_RULES) if (re.test(String(text || ''))) return role;
  return null;
}

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed, mode, why }.
 * proved only when there is at least one check, every check is ok===true with non-empty observed data.
 */
export function verdictFor(item, scenario, checks) {
  const list = (checks || []).filter(Boolean);
  const empty = (c) => c.observed === undefined || c.observed === null || String(typeof c.observed === 'string' ? c.observed : JSON.stringify(c.observed)).trim() === '';
  const modes = [...new Set(list.map((c) => c.mode).filter(Boolean))];
  const observed = list.map((c) => `${c.id}[${c.mode || '?'}]=${c.ok === true ? 'ok' : c.ok === false ? 'FAIL' : 'not-run'}: ${typeof c.observed === 'string' ? c.observed : JSON.stringify(c.observed ?? '')}`.slice(0, 420)).join(' || ');
  if (!list.length) return { item, scenario, observed: '', modes, verdict: 'not-proved', why: 'no observation was mapped to this item or the scenario did not run' };
  const bad = list.find((c) => c.ok !== true) || list.find(empty);
  if (bad) return { item, scenario, observed, modes, verdict: 'not-proved', why: bad.why || (bad.ok === null ? `check ${bad.id} was not run` : bad.ok === false ? `check ${bad.id} contradicted the requirement` : `check ${bad.id} had no observed data`) };
  return { item, scenario, observed, modes, verdict: 'proved', why: list.map((c) => c.why || c.id).join('; ').slice(0, 400) };
}

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const cap = (s, n = 1500) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n} chars]` : t; };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const writeJson = (p, o) => fs.writeFileSync(p, `${JSON.stringify(o, null, 2)}\n`);
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const walk = (dir, base = dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, base, out); else if (e.isFile()) out.push(path.relative(base, f));
  }
  return out;
};
const hashFile = (p) => sha256(fs.readFileSync(p));
const hashTree = (dir) => (exists(dir) ? Object.fromEntries(walk(dir).sort().map((f) => [f, hashFile(path.join(dir, f))])) : {});
const sameTree = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lines = (s) => String(s).split('\n');
const famOf = (m) => (/opus/i.test(m || '') ? 'opus' : /sonnet/i.test(m || '') ? 'sonnet' : /haiku/i.test(m || '') ? 'haiku' : (m || '').toLowerCase() || null);
/** Host model as reported by `ukit status`: the legacy "Model:" line, else the Director line's resolved value
 *  ("claude-code / model host default (settings.json: opus)" -> opus, "codex / model gpt-x" -> gpt-x). */
const statusHostModel = (out) => {
  const m = /^Model:\s+(.*)$/m.exec(out || '')?.[1]; if (m) return m.trim();
  const d = /^Director:\s+(.*)$/m.exec(out || '')?.[1] || '';
  return (/\(settings[^:()]*:\s*([^)\s]+)\s*\)/.exec(d) || /\/\s*model\s+(?!host default)(\S+)/.exec(d) || [])[1] || null;
};
/** exit code of an executed (--run) evidence receipt: runBound.exitCode (current contract) or a legacy top-level exitCode/exit */
const runExitOf = (ev) => ev?.runBound?.exitCode ?? ev?.exitCode ?? ev?.exit ?? null;
const jsonl = (p) => { try { return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

// ---------------------------------------------------------------- CLI
function parseArgs(argv) {
  const o = { tarball: null, noHost: false, out: null, only: null, keep: false, version: '5.2.61', prev: '5.2.60', old: '4.0.1', groups: process.env.V5_GROUPS_JSON || 'docs/release/evidence/v5-05-06-installed-live-groups.json', items: process.env.V5_ITEMS_JSON || 'docs/release/evidence/v5-05-06-installed-live-items.json' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-host') o.noHost = true;
    else if (a === '--keep') o.keep = true;
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--only') o.only = argv[++i].split(',');
    else if (a === '--version') o.version = argv[++i];
    else if (a === '--prev') o.prev = argv[++i];
    else if (a === '--tarball') o.tarball = path.resolve(argv[++i]);
    else if (a === '--old') o.old = argv[++i];
    else if (a === '--groups') o.groups = argv[++i];
    else if (a === '--items') o.items = argv[++i];
  }
  return o;
}

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let NPM_CACHE = null; let OPTS = null;
const REAL_HOME = os.homedir();
const DATA = { scenarios: [], checks: {}, hosts: [], limits: [], contradictions: [], hostTurns: [] };
const sh = (cmd, args, { cwd, env, input, timeout = 180000 } = {}) => {
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : r.signal ? -2 : null), stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error.message) : null, out: `${r.stdout || ''}${r.stderr || ''}` };
};
function baseEnv(extra = {}) {
  const e = { PATH: process.env.PATH, HOME, USERPROFILE: HOME, npm_config_prefix: path.join(W, 'npm-prefix'), LANG: 'en_US.UTF-8', TERM: 'dumb', TMPDIR: process.env.TMPDIR || '/tmp', npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', NO_COLOR: '1', ...extra };
  return e;
}
const prefixOf = (ver) => path.join(W, 'pk', ver);
const binOf = (ver) => path.join(prefixOf(ver), 'node_modules', PKG, 'bin', 'ukit');
/** --tarball <path.tgz>: the unpublished candidate stands in for the registry package of --version, installed through the same npm/npx paths */
const isCandidate = (ver) => !!OPTS.tarball && ver === OPTS.version;
const pkgSpec = (ver) => (isCandidate(ver) ? OPTS.tarball : `${PKG}@${ver}`);
const tgzIntegrity = (f) => (exists(f) ? `sha512-${crypto.createHash('sha512').update(fs.readFileSync(f)).digest('base64')}` : null);
function ensurePkg(ver) {
  if (exists(binOf(ver))) return true;
  fs.mkdirSync(prefixOf(ver), { recursive: true });
  const r = sh('npm', ['install', '--prefix', prefixOf(ver), pkgSpec(ver), '--no-audit', '--no-fund'], { cwd: prefixOf(ver), timeout: 300000 });
  return r.exit === 0 && exists(binOf(ver));
}
/** installed CLI of a registry version (npm install --prefix: same tarball npx runs) */
const ukit = (proj, ver, args, o = {}) => sh(process.execPath, [binOf(ver), ...args], { cwd: proj, ...o });
/** the user's real entry: npx -y @ngockhoale/ukit@<ver> <args> */
const npx = (proj, ver, args, o = {}) => sh('npx', isCandidate(ver) ? ['-y', '--package', OPTS.tarball, 'ukit', ...args] : ['-y', `${PKG}@${ver}`, ...args], { cwd: proj, timeout: 300000, ...o });

function mkProject(name, files = {}) {
  const p = path.join(W, name);
  fs.mkdirSync(p, { recursive: true });
  const f = { 'README.md': '# Fixture\n\nA disposable project.\n', 'src/a.js': 'exports.add = (a, b) => a + b;\n', ...files };
  for (const [rel, body] of Object.entries(f)) { fs.mkdirSync(path.dirname(path.join(p, rel)), { recursive: true }); fs.writeFileSync(path.join(p, rel), body); }
  sh('git', ['init', '-q'], { cwd: p });
  sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'add', '-A'], { cwd: p });
  sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: p });
  return p;
}
function install(proj, ver) {
  ensurePkg(ver);
  const r = npx(proj, ver, ['install']);
  return { ...r, version: installedVersion(proj) };
}
function installedVersion(proj) {
  for (const rel of ['.claude/ukit/.ukit/install.json', '.ukit/install.json', '.ukit/storage/install.json']) { const j = readJson(path.join(proj, rel)); if (j?.version) return j.version; }
  return null;
}
const cfgPath = (proj) => path.join(proj, '.ukit', 'storage', 'config.json');
const readCfg = (proj) => readJson(cfgPath(proj));
const writeCfg = (proj, c) => writeJson(cfgPath(proj), c);
function mutateCfg(proj, fn) { const c = readCfg(proj); fn(c); writeCfg(proj, c); return c; }
const missionDirs = (proj) => { const d = path.join(proj, '.ukit', 'storage', 'mission'); return exists(d) ? fs.readdirSync(d).filter((x) => x.startsWith('M-')).map((x) => path.join(d, x)) : []; };
const events = (proj) => missionDirs(proj).flatMap((d) => jsonl(path.join(d, 'events.jsonl')));
const dispatches = (proj) => events(proj).filter((e) => e.kind === 'dispatch').map((e) => ({ id: e.data.toolUseId, lane: e.data.lane, tier: e.data.tier, effort: e.data.effort, reason: e.data.laneReason ?? e.data.reason, requestedTier: e.data.requestedTier, escalatedFrom: e.data.escalatedFrom, engine: e.engine, host: e.data.host, taskId: e.data.taskId, fallback: e.data.routeFallback || e.data.fallback, model: e.data.model, subagentType: e.data.subagentType, extra: e.data.routeEvidence }));
const dispatchEnds = (proj) => events(proj).filter((e) => /dispatch\.end|dispatch-end/.test(e.kind));

/** Replay a hook payload through the installed hook command(s) of .claude/settings.json (the exact commands Claude Code runs). */
function replayHook(proj, event, tool, payload) {
  const s = readJson(path.join(proj, '.claude', 'settings.json'));
  const results = [];
  for (const g of s?.hooks?.[event] || []) {
    if (g.matcher && !new RegExp(`^(?:${g.matcher})$`).test(tool || '')) continue;
    for (const h of g.hooks) {
      const r = sh('sh', ['-c', h.command], { cwd: proj, input: JSON.stringify({ hook_event_name: event, cwd: proj, ...payload }), env: baseEnv({ CLAUDE_PROJECT_DIR: proj }), timeout: 120000 });
      let json = null; let strict = true; try { json = JSON.parse(r.stdout); } catch { strict = false; const first = r.stdout.split('\n').find((l) => l.startsWith('{')); try { json = first ? JSON.parse(first) : null; } catch { /* not json */ } }
      results.push({ strictJson: strict, exit: r.exit, stdout: r.stdout, stderr: r.stderr, json, ctx: json?.hookSpecificOutput?.additionalContext || (!json && /^(SessionStart|PreCompact|PostCompact)$/.test(event) ? r.stdout : ''), decision: json?.hookSpecificOutput?.permissionDecision || json?.decision || null, reason: json?.hookSpecificOutput?.permissionDecisionReason || json?.reason || '' });
    }
  }
  return results;
}
const ctxOf = (res) => res.map((r) => r.ctx).join('\n');
const agentPayload = (id, o = {}) => ({ session_id: o.session || 's1', tool_name: o.tool || 'Agent', tool_use_id: id, tool_input: { subagent_type: o.agent || 'code-reviewer', description: o.brief || 'brief', prompt: o.brief || 'brief', ...(o.model ? { model: o.model } : {}) }, ...(o.extra || {}) });
const dispatchCli = (proj, ver, id, brief, extra = []) => ukit(proj, ver, ['mission', 'dispatch', 'start', id, brief, ...extra]);

// ---------------------------------------------------------------- scenario / check registry
function scen(id, title, { host = false } = {}) {
  const S = { id, title, needsHost: host, startedAt: new Date().toISOString(), steps: [], observations: {}, checkIds: [], status: 'ok', error: null };
  S.step = (label, o = {}) => { S.steps.push({ label, ...o }); return o; };
  S.cmd = (label, r, { mode = 'cli', keep = 1200 } = {}) => { S.steps.push({ label, mode, exit: r.exit, out: cap(r.out ?? `${r.stdout || ''}${r.stderr || ''}`, keep) }); return r; };
  S.obs = (k, v) => { S.observations[k] = v; };
  S.check = (cid, ok, observed, why, mode = 'cli', failWhy = null) => {
    const id2 = `${id}.${cid}`;
    DATA.checks[id2] = { id: id2, ok: ok === null ? null : !!ok, observed, why: ok === true || !failWhy ? why : failWhy, mode };
    S.checkIds.push(id2);
    return !!ok;
  };
  DATA.scenarios.push(S);
  return S;
}
const wantedHost = () => !OPTS.noHost;
const contradiction = (id, text) => { if (!DATA.contradictions.some((c) => c.id === id)) DATA.contradictions.push({ id, text }); };

const SCENARIOS = [];
const defineScenario = (id, fn) => SCENARIOS.push({ id, fn });

// ---------------------------------------------------------------- candidate registry (--tarball only)
// `ukit update` runs `npm install -g ${PKG}` (registry latest) and verifies it with `npm view`; without this an
// unpublished candidate is silently replaced by the published predecessor. A loopback registry proxy serves the real
// npmjs packument plus the candidate as the `latest` version (dist.integrity/shasum of the candidate tgz) and proxies
// everything else upstream, i.e. exactly what the registry would serve after publishing the candidate.
const REGISTRY_CHILD = `import http from 'node:http'; import fs from 'node:fs'; import crypto from 'node:crypto';
const [tgz, manifestFile, portFile, version, name] = process.argv.slice(2);
const UP = 'https://registry.npmjs.org';
const buf = fs.readFileSync(tgz);
const integrity = 'sha512-' + crypto.createHash('sha512').update(buf).digest('base64');
const shasum = crypto.createHash('sha1').update(buf).digest('hex');
const man = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const LOCAL = '/' + name + '/-/' + name.split('/')[1] + '-' + version + '.tgz';
const srv = http.createServer(async (req, res) => {
  try {
    const u = decodeURIComponent(req.url.split('?')[0]);
    if (u === LOCAL) { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': buf.length }); return res.end(buf); }
    const isDoc = u === '/' + name;
    const up = await fetch(UP + req.url, { headers: { accept: isDoc ? 'application/json' : (req.headers.accept || '*/*') } });
    if (isDoc && up.ok) {
      const doc = await up.json(); const now = new Date().toISOString();
      doc.versions = { ...(doc.versions || {}), [version]: { ...man, _id: name + '@' + version, dist: { tarball: 'http://127.0.0.1:' + srv.address().port + LOCAL, integrity, shasum } } };
      doc['dist-tags'] = { ...(doc['dist-tags'] || {}), latest: version };
      doc.time = { ...(doc.time || {}), [version]: now, modified: now };
      const body = Buffer.from(JSON.stringify(doc));
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length }); return res.end(body);
    }
    const body = Buffer.from(await up.arrayBuffer());
    res.writeHead(up.status, { 'content-type': up.headers.get('content-type') || 'application/octet-stream', 'content-length': body.length }); res.end(body);
  } catch (e) { res.writeHead(502); res.end(String(e && e.message || e)); }
});
srv.listen(0, '127.0.0.1', () => fs.writeFileSync(portFile, String(srv.address().port)));
process.stdin.on('end', () => process.exit(0)); process.stdin.on('error', () => process.exit(0)); process.stdin.resume();
`;
let REGISTRY = null;
async function startCandidateRegistry() {
  const dir = path.join(W, 'registry'); fs.mkdirSync(dir, { recursive: true });
  const script = path.join(dir, 'registry.mjs'); const portFile = path.join(dir, 'port'); const manifest = path.join(dir, 'manifest.json');
  fs.writeFileSync(script, REGISTRY_CHILD);
  const t = tarballOf(OPTS.version);
  const man = readJson(path.join(t.root, 'package.json'));
  if (man?.name !== PKG || man?.version !== OPTS.version) throw new Error(`candidate tarball is ${man?.name}@${man?.version}, expected ${PKG}@${OPTS.version}`);
  fs.writeFileSync(manifest, JSON.stringify(man));
  const child = spawn(process.execPath, [script, OPTS.tarball, manifest, portFile, OPTS.version, PKG], { stdio: ['pipe', 'ignore', 'ignore'], timeout: 4 * 3600 * 1000 });
  REGISTRY = { child, url: null };
  for (let i = 0; i < 100 && !exists(portFile); i++) await new Promise((r) => setTimeout(r, 100));
  if (!exists(portFile)) throw new Error('candidate registry did not start');
  REGISTRY.url = `http://127.0.0.1:${fs.readFileSync(portFile, 'utf8').trim()}/`;
  fs.writeFileSync(path.join(HOME, '.npmrc'), `@ngockhoale:registry=${REGISTRY.url}\n`);
  const v = sh('npm', ['view', `${PKG}@latest`, 'version'], { cwd: W, timeout: 120000 });
  if (v.stdout.trim() !== OPTS.version) throw new Error(`candidate registry serves latest=${v.stdout.trim() || cap(v.out, 200)}`);
  return REGISTRY.url;
}
const stopCandidateRegistry = () => { try { REGISTRY?.child.stdin.end(); REGISTRY?.child.kill(); } catch { /* already gone */ } };

// @@SCENARIOS-START
const MERGED_FILES = new Set(['.gitignore', '.claude/settings.json', '.codex/settings.json', '.omp/config.yml', 'CLAUDE.md', 'AGENTS.md', 'ukit/storage/config.json', 'ukit/storage/cache/compact-pressure.json', 'PROJECT_IMPORTANT.md', 'docs/PROJECT.md', 'docs/CODE_MAP.md']);
const tarballOf = (ver) => {
  const dest = path.join(W, 'pkg', ver); fs.mkdirSync(dest, { recursive: true });
  const tgz = path.join(dest, `ngockhoale-ukit-${ver}.tgz`);
  if (!exists(tgz)) { if (isCandidate(ver)) fs.copyFileSync(OPTS.tarball, tgz); else sh('npm', ['pack', `${PKG}@${ver}`, '--pack-destination', dest], { cwd: dest, timeout: 300000 }); }
  const x = path.join(dest, 'x');
  if (!exists(x)) { fs.mkdirSync(x, { recursive: true }); sh('tar', ['-xzf', tgz, '-C', x]); }
  return { tgz, root: path.join(x, 'package'), integrity: tgzIntegrity(tgz) };
};
/** installed project file vs packaged template file; templated/merged files differ legitimately */
function compareToTemplate(proj, tplRoot) {
  const base = path.join(tplRoot, 'template_project');
  const rows = { equal: 0, rendered: [], merged: [], unexplained: [], notInstalled: [] };
  for (const r of walk(base)) {
    const ip = r.startsWith('ukit/') ? `.${r}` : r;
    const dst = path.join(proj, ip);
    if (!exists(dst)) { rows.notInstalled.push(r); continue; }
    if (hashFile(dst) === hashFile(path.join(base, r))) { rows.equal++; continue; }
    if (MERGED_FILES.has(r)) rows.merged.push(r);
    else if (fs.readFileSync(path.join(base, r), 'utf8').includes('{{')) rows.rendered.push(r);
    else rows.unexplained.push(r);
  }
  return rows;
}

defineScenario('S01', async () => {
  const S = scen('S01', 'Installed artifact provenance and caller resolution');
  const v = OPTS.version; const p = mkProject('p01');
  const inst = S.cmd('npx -y @ngockhoale/ukit@' + v + ' install', install(p, v));
  const cand = isCandidate(v);
  const view = cand ? { stdout: '{}' } : sh('npm', ['view', `${PKG}@${v}`, 'version', 'dist.integrity', '--json'], { cwd: W, timeout: 120000 });
  const meta = (() => { try { return JSON.parse(view.stdout); } catch { return {}; } })();
  const tb = tarballOf(v);
  const packedVersion = readJson(path.join(tb.root, 'package.json'))?.version || null;
  DATA.candidate = cand ? { tarball: path.basename(OPTS.tarball), integrity: tb.integrity, bytes: fs.statSync(OPTS.tarball).size } : null;
  S.obs('registry', cand ? { candidateTarball: DATA.candidate, packedVersion } : { version: meta.version, integrity: meta['dist.integrity'], packedIntegrity: tb.integrity });
  const sourceOk = cand ? packedVersion === v && !!tb.integrity : meta.version === v && !!meta['dist.integrity'] && tb.integrity === meta['dist.integrity'];
  S.check('artifact-version', inst.exit === 0 && installedVersion(p) === v && sourceOk, { installed: installedVersion(p), source: cand ? 'local tarball (unpublished candidate)' : 'registry', registry: meta.version, packedVersion, integrityMatchesRegistry: cand ? null : tb.integrity === meta['dist.integrity'], integrity: cand ? tb.integrity : meta['dist.integrity'] }, cand ? 'installed project version == requested == packed package.json version; the candidate tarball integrity is recorded' : 'installed project version == requested == registry; packed tarball integrity equals dist.integrity');
  const cmp = compareToTemplate(p, tb.root);
  S.obs('hashTable', { equal: cmp.equal, rendered: cmp.rendered, merged: cmp.merged, unexplained: cmp.unexplained, notInstalledCount: cmp.notInstalled.length, notInstalledSample: cmp.notInstalled.slice(0, 6) });
  S.check('hash-equal', cmp.equal > 300 && cmp.unexplained.length === 0, { equal: cmp.equal, rendered: cmp.rendered.length, merged: cmp.merged.length, unexplained: cmp.unexplained }, 'every installed managed file is byte-equal to the tarball template, or differs only through placeholder rendering / merged config');
  const rendererFinding = cmp.rendered.includes('.claude/ukit/index/uve-preflight.mjs') ? fs.readFileSync(path.join(p, '.claude/ukit/index/uve-preflight.mjs'), 'utf8').match(/unresolved [^`]* in:/)?.[0] : null;
  if (rendererFinding && !/\{\{/.test(rendererFinding)) contradiction('S01-template-render', `install rendered the literal "{{ project.name }}" inside .claude/ukit/index/uve-preflight.mjs source text into "${rendererFinding}" (placeholder substitution is applied to runtime code, not only docs)`);
  // wired targets
  const settings = readJson(path.join(p, '.claude/settings.json'));
  const targets = new Set();
  for (const groups of Object.values(settings?.hooks || {})) for (const g of groups) for (const h of g.hooks) for (const m of h.command.matchAll(/\$\{?CLAUDE_PROJECT_DIR\}?\/([^"\s:;]+)/g)) targets.add(m[1]);
  const missing = [...targets].filter((t) => !exists(path.join(p, t)));
  const bridge = fs.readFileSync(path.join(p, '.omp/hooks/pre/ukit-bridge.js'), 'utf8');
  const imports = [...bridge.matchAll(/from '(\.[^']+)'/g)].map((m) => m[1]);
  const missingImports = imports.filter((i) => !exists(path.resolve(path.dirname(path.join(p, '.omp/hooks/pre/ukit-bridge.js')), i)));
  S.obs('wiring', { hookTargets: targets.size, missing, ompImports: imports.length, missingImports });
  S.check('wiring', targets.size > 10 && !missing.length && imports.length > 3 && !missingImports.length, { claudeHookTargets: targets.size, missing, ompBridgeImports: imports.length, missingImports }, 'every hook command target in .claude/settings.json and every relative import of .omp/hooks/pre/ukit-bridge.js exists');
  // resolver callers
  const pkgDir = path.join(prefixOf(v), 'node_modules', PKG);
  ensurePkg(v);
  const statusJs = exists(path.join(pkgDir, 'src/core/status.js')) ? fs.readFileSync(path.join(pkgDir, 'src/core/status.js'), 'utf8') : '';
  const hooksMjs = fs.readFileSync(path.join(p, '.claude/ukit/runtime/mission/hooks.mjs'), 'utf8');
  const rt = walk(path.join(p, '.claude/ukit')).filter((f) => /\.(mjs|js|sh)$/.test(f));
  const directorRefs = rt.filter((f) => /resolveDirector|orchestration\??\.director|\.director\b/.test(fs.readFileSync(path.join(p, '.claude/ukit', f), 'utf8')));
  S.obs('resolverCallers', { statusJsImportsResolveDirector: /resolveDirector/.test(statusJs), dispatchImportsRouteFallback: /route-fallback\.mjs/.test(hooksMjs), dispatchUsesRouteTask: /route-task\.mjs/.test(hooksMjs), installedRuntimeFilesReferencingDirector: directorRefs });
  S.check('cli-resolver', /resolveDirector/.test(statusJs), { status_js_uses_resolveDirector: /resolveDirector/.test(statusJs) }, 'installed CLI status path calls the canonical resolveDirector');
  S.check('dispatch-imports', /route-fallback\.mjs/.test(hooksMjs) && /route-task\.mjs/.test(hooksMjs), { routeFallback: /route-fallback\.mjs/.test(hooksMjs), routeTask: /route-task\.mjs/.test(hooksMjs) }, 'installed dispatch path imports the canonical route-fallback and route-task modules');
  S.check('dispatch-uses-director-resolver', directorRefs.length > 0, { installedRuntimeFilesReferencingDirector: directorRefs }, 'installed hook/dispatch runtime resolves the Director through the canonical resolver', 'cli', 'no installed runtime/hook file references resolveDirector or orchestration.director: the Director binding is read only by the CLI (status/doctor), never by the dispatch/hook path');
  const mp = [path.join(REPO, 'docs/UKit-v5-ALL-PROMPTS.txt'), path.join(REPO, '..', '..', '..', 'docs/UKit-v5-ALL-PROMPTS.txt')].find(exists);
  const embedded = rt.some((f) => /UKit-v5-ALL-PROMPTS/.test(fs.readFileSync(path.join(p, '.claude/ukit', f), 'utf8')));
  S.obs('master', { sha256: mp ? hashFile(mp) : null, referencedByInstalledRuntime: embedded });
  S.check('master', embedded, { masterSha256: mp ? hashFile(mp) : null, bytes: mp ? fs.statSync(mp).size : null, referencedByInstalledArtifact: embedded }, 'installed artifact references the accepted master revision', 'cli', 'the accepted master text (docs/UKit-v5-ALL-PROMPTS.txt) is a repo-only file: its sha256 is recorded, but the installed artifact carries no reference to it, so "uses the actual accepted master revision" cannot be observed from the consumer');
  S.obs('binary', { ukit: binOf(v).replace(W, '$W'), npxVersion: npx(p, v, ['--version']).stdout.trim(), node: process.version, uname: `${os.type()} ${os.release()} ${os.arch()}` });
  S.check('binary', ukit(p, v, ['--version']).stdout.trim().endsWith(v), { ukitVersion: ukit(p, v, ['--version']).stdout.trim(), node: process.version }, 'the resolved ukit binary reports the candidate version');
  DATA.p01 = p;
});

defineScenario('S02', async () => {
  const S = scen('S02', 'Director binding at rest: persisted vs resolved vs host-passed; invalid binding diagnosis');
  const v = OPTS.version; const p = mkProject('p02'); install(p, v);
  const cfg = readCfg(p); const st = readJson(path.join(p, '.claude/settings.json'));
  const persisted = cfg.orchestration.director;
  S.obs('persisted', persisted); S.obs('settings', { model: st.model, effortLevel: st.effortLevel, localExists: exists(path.join(p, '.claude/settings.local.json')) });
  const s0 = S.cmd('ukit status', ukit(p, v, ['status']), { keep: 600 });
  const vi0 = S.cmd('ukit status --vi', ukit(p, v, ['status', '--vi']), { keep: 600 });
  const dirLine = (s) => /^Director:\s+(.*)$/m.exec(s)?.[1];
  const resolvedOk = persisted.engine === 'claude-code' && persisted.model === null && /^claude-code \/ model host default/.test(dirLine(s0.stdout) || '');
  S.check('resolved', resolvedOk, { persisted, statusDirectorLine: dirLine(s0.stdout), settingsModel: st.model, statusViPreset: (/Preset:.*$/m.exec(vi0.stdout) || [])[0] }, 'persisted director {claude-code,null} resolves to "claude-code / model host default"');
  // Re-based (defect 12): status must report the resolved host default, and that must equal the value in settings.json;
  // S03 later adds the live init-model family to the same check, so a stale or contradicting pin cannot pass on the file alone.
  const statusModel = statusHostModel(s0.stdout);
  const reconciledOk = !!statusModel && !!st.model && famOf(statusModel) === famOf(st.model);
  S.check('reconciled', reconciledOk, { persistedModel: persisted.model, settingsJsonModel: st.model, statusModelLine: statusModel, liveInitModel: null }, 'status reports the resolved host default and it equals the settings.json model (live init-model family added by S03.model-reconciled)', 'cli', `CONTRADICTION: status reports "Model: ${statusModel}" but the installed .claude/settings.json pins "model": "${st.model}" for Claude Code`);
  if (!reconciledOk) contradiction('V5-05-director-model', `status reports Model "${statusModel}" (director.model=${persisted.model}) vs installed .claude/settings.json model="${st.model}"`);
  S.check('both-recorded', persisted.model === null && !!st.model, { persisted: persisted.model, passedToHost: st.model, effortLevel: st.effortLevel }, 'persisted model and the host-passed value were read in the same observation');
  // invalid mutation
  const snap = fs.readFileSync(cfgPath(p));
  mutateCfg(p, (c) => { c.orchestration.director.engine = 'gpt-x'; });
  const s1 = S.cmd('status with engine=gpt-x', ukit(p, v, ['status']), { keep: 700 });
  const d1 = S.cmd('doctor with engine=gpt-x', ukit(p, v, ['doctor']), { keep: 500 });
  const vi1 = S.cmd('status --vi with engine=gpt-x', ukit(p, v, ['status', '--vi']), { keep: 700 });
  const savedLine = /^Dir\. saved:\s+(.*)$/m.exec(s1.stdout)?.[1];
  const resolvedAfter = dirLine(s1.stdout);
  S.check('invalid-dropped', /not usable/.test(savedLine || '') && /claude-code/.test(resolvedAfter || '') && /orchestration\.director\.engine/.test(s1.out), { dirSaved: savedLine, resolved: resolvedAfter, diagnostic: (/Invalid UKit runtime config:.*$/m.exec(s1.out) || [])[0], viDiagnosis: (/Chẩn đoán Director.*$/m.exec(vi1.stdout) || [])[0] }, 'invalid engine is shown as saved-but-not-usable, the resolved Director stays claude-code, and the field is named');
  S.check('doctor-fails-on-invalid', d1.exit !== 0 && /orchestration\.director\.engine/.test(d1.out), { doctorExit: d1.exit }, 'ukit doctor exits non-zero and names orchestration.director.engine');
  mutateCfg(p, (c) => { c.orchestration.director.engine = 'claude-code'; c.orchestration.director.model = ''; });
  const s2 = S.cmd('status with model=""', ukit(p, v, ['status']), { keep: 500 });
  S.check('invalid-model-dropped', /not usable/.test(/^Dir\. saved:\s+(.*)$/m.exec(s2.stdout)?.[1] || '') || /orchestration\.director\.model/.test(s2.out), { dirSaved: /^Dir\. saved:\s+(.*)$/m.exec(s2.stdout)?.[1], diagnostic: (/Invalid UKit runtime config:.*$/m.exec(s2.out) || [])[0] }, 'empty model string is rejected naming orchestration.director.model');
  // unrelated lanes while invalid
  const pre = (/Preset:.*$/m.exec(ukit(p, v, ['status', '--vi']).stdout) || [])[0];
  const disp = S.cmd('mission dispatch while invalid', (ukit(p, v, ['mission', 'capture', 'read README.md']), dispatchCli(p, v, 'd0', 'read README.md')), { keep: 500 });
  S.check('unaffected', /7\/7/.test(pre || '') && disp.exit === 0 && dispatches(p).some((d) => d.id === 'd0'), { presets: pre, dispatchExit: disp.exit, dispatchRecorded: dispatches(p).filter((d) => d.id === 'd0').length }, 'while the Director binding is invalid, presets still resolve 7/7 and a mission dispatch is still admitted and recorded');
  fs.writeFileSync(cfgPath(p), snap);
  S.check('restore-byte-equal', Buffer.compare(fs.readFileSync(cfgPath(p)), snap) === 0 && /^Director:\s+claude-code/m.test(ukit(p, v, ['status']).stdout) && !/Dir\. saved/.test(ukit(p, v, ['status']).stdout), { sha256: sha256(snap) }, 'restoring the snapshot is byte-equal and status shows no stale saved value');
  DATA.p02 = p;
});
const CANON_PRESETS = ['bug-debugger', 'code-reviewer', 'feature-implementer', 'handoff-planner', 'ukit-deep-reasoner', 'ukit-small-task-maintainer', 'ukit-vision-analyst'];
const fmOf = (file) => { const t = fs.readFileSync(file, 'utf8'); const m = /^---\n([\s\S]*?)\n---/.exec(t)?.[1] || ''; return { name: /^name:\s*"?([^"\n#]+?)"?\s*(?:#.*)?$/m.exec(m)?.[1]?.trim() || null, model: (/^model:\s*"?([^"\s#]+)"?/m.exec(m) || [])[1] || null, effort: (/^effort:\s*"?([^"\s#]+)"?/m.exec(m) || [])[1] || null }; };
const presetTable = (p) => Object.fromEntries(['.claude', '.omp'].map((d) => [d, Object.fromEntries(CANON_PRESETS.map((n) => { const f = path.join(p, d, 'agents', `${n}.md`); return [n, exists(f) ? fmOf(f) : null]; }))]));
const presetLine = (p, v) => (/^Preset:.*$/m.exec(ukit(p, v, ['status', '--vi']).stdout) || [''])[0];
const agentsHash = (p) => ({ claude: hashTree(path.join(p, '.claude/agents')), omp: hashTree(path.join(p, '.omp/agents')) });
const lastDispatch = (p, id) => dispatches(p).filter((d) => d.id === id).at(-1);
const admitted = (p, id) => { const ev = events(p); return ev.some((e) => e.kind === 'dispatch' && e.data.toolUseId === id) && !ev.some((e) => /dispatch\.end/.test(e.kind) && e.data.toolUseId === id && e.data.reason === 'route-blocked'); };
const capture = (p, v, text) => ukit(p, v, ['mission', 'capture', text]);

defineScenario('S05', async () => {
  const S = scen('S05', 'Seven canonical presets: inventory, idempotent reseed, same-name customization');
  const v = OPTS.version; const p = mkProject('p05'); install(p, v);
  const tab = presetTable(p);
  const line0 = presetLine(p, v);
  const allPresent = CANON_PRESETS.every((n) => tab['.claude'][n]?.name === n && tab['.omp'][n]);
  S.obs('presets', tab);
  S.check('inventory', allPresent && /7\/7 hợp lệ, không trùng lặp/.test(line0), { statusPresets: line0, claude: Object.fromEntries(CANON_PRESETS.map((n) => [n, `${tab['.claude'][n]?.model}/${tab['.claude'][n]?.effort}`])), omp: Object.fromEntries(CANON_PRESETS.map((n) => [n, tab['.omp'][n]?.model])) }, 'all 7 canonical presets exist for Claude and omp with frontmatter name == key, and status reports 7/7 valid, no duplicate');
  capture(p, v, 'review src/a.js');
  const cases = [['pr1', 'code-reviewer', 'Review the diff of src/a.js for correctness; report findings only.', 'opus'], ['pr2', 'feature-implementer', 'Implement an overflow guard in add() in src/a.js.', 'sonnet'], ['pr3', 'ukit-small-task-maintainer', 'Read-only: list the headings in README.md; no edits.', 'haiku']];
  const routed = cases.map(([id, agent, brief, model]) => { const r = dispatchCli(p, v, id, brief, ['--agent', agent, '--model', model]); S.cmd(`dispatch ${id} --agent ${agent} --model ${model}`, r, { keep: 200 }); const d = lastDispatch(p, id); return { id, agent, requested: model, presetModel: tab['.claude'][agent]?.model, recorded: d ? { subagentType: d.subagentType, lane: d.lane, tier: d.tier, effort: d.effort, requestedTier: d.requestedTier } : null }; });
  S.obs('routing', routed);
  S.check('routing', routed.every((r) => r.recorded && r.recorded.subagentType === r.agent && r.recorded.tier), routed, 'each preset dispatch is recorded with its agent, lane, tier, effort and the requested model class');
  // idempotent reseed
  const h0 = agentsHash(p);
  const u1 = S.cmd('ukit update #1', ukit(p, v, ['update']), { keep: 300 }); const h1 = agentsHash(p);
  const u2 = S.cmd('ukit update #2', ukit(p, v, ['update']), { keep: 300 }); const h2 = agentsHash(p);
  S.check('idempotent', u1.exit === 0 && u2.exit === 0 && sameTree(h0, h1) && sameTree(h1, h2), { update1: u1.exit, update2: u2.exit, hashesEqualBeforeAfter1: sameTree(h0, h1), hashesEqualAfter1After2: sameTree(h1, h2), files: Object.keys(h2.claude).length + Object.keys(h2.omp).length }, 'two updates at the same version leave every preset byte unchanged');
  // duplicate + customization
  const others = { ...h2.claude }; delete others['code-reviewer.md']; delete others['feature-implementer.md'];
  fs.writeFileSync(path.join(p, '.claude/agents/my-review.md'), '---\nname: code-reviewer\ndescription: my own reviewer\nmodel: sonnet\n---\nmy review\n');
  const lineDup = presetLine(p, v);
  S.check('duplicate-detected', /trùng code-reviewer/.test(lineDup), { statusPresets: lineDup }, 'a second file declaring name code-reviewer is reported as a duplicate by status (one active owner is named)');
  fs.appendFileSync(path.join(p, '.claude/agents/feature-implementer.md'), '\nOWNER-CUSTOM-LINE\n');
  const u3 = S.cmd('ukit update with edited preset + duplicate', ukit(p, v, ['update']), { keep: 400 });
  const kept = fs.readFileSync(path.join(p, '.claude/agents/feature-implementer.md'), 'utf8').includes('OWNER-CUSTOM-LINE');
  const named = /feature-implementer/.test(u3.out);
  const baks = exists(path.join(p, '.claude/ukit/.ukit/backups')) ? walk(path.join(p, '.claude/ukit/.ukit/backups')).filter((f) => /feature-implementer/.test(f)) : [];
  S.check('customization', kept, { editPreserved: kept, updateOutputNamesFile: named, silentBackupFiles: baks, updateSummaryLine: (/Summary:.*$/m.exec(u3.out) || [])[0] }, 'a user-edited managed preset keeps the owner edit across ukit update (managed_template merge)', 'cli', 'the user-edited managed preset .claude/agents/feature-implementer.md was overwritten by ukit update (managed_template merge expected to keep the owner edit)');
  if (!kept) contradiction('V5-05-preset-customization', 'ukit update silently replaced a user-edited managed preset (.claude/agents/feature-implementer.md); only a backup file keeps the edit and the output does not name it');
  const dupAfterUpdate = presetLine(p, v);
  fs.rmSync(path.join(p, '.claude/agents/my-review.md'));
  const lineClean = presetLine(p, v); const h3 = agentsHash(p);
  const othersUntouched = Object.entries(others).every(([f, h]) => h3.claude[f] === h);
  S.check('cleanup', /7\/7 hợp lệ, không trùng lặp/.test(lineClean) && othersUntouched, { afterDuplicateRemoved: lineClean, duplicateStillReportedAfterUpdate: dupAfterUpdate, otherPresetsByteEqual: othersUntouched }, 'removing the duplicate returns status to 7/7 valid with 0 duplicates and the other presets are untouched');
  DATA.p05 = p;
});

defineScenario('S06', async () => {
  const S = scen('S06', 'Predecessor -> candidate update: Default + custom lanes, STOP, interruption');
  const v = OPTS.version; const old = OPTS.old; const p = mkProject('p06');
  ensurePkg(old);
  const i0 = S.cmd(`npx -y ${PKG}@${old} install`, install(p, old), { keep: 200 });
  const CUSTOM = 'claude-haiku-4-5';
  mutateCfg(p, (c) => { c.orchestration.modelTiers.code.claudeModel = CUSTOM; c.orchestration.modelTiers.code.genericModel = 'owner-custom-code'; c.router.defaultModel = 'owner-router-model'; });
  const cfg0 = readCfg(p); const set0 = hashFile(path.join(p, '.claude/settings.json'));
  S.check('seeded', installedVersion(p) === old && cfg0.orchestration.modelTiers.code.claudeModel === CUSTOM && !cfg0.orchestration.director, { installed: installedVersion(p), customCode: cfg0.orchestration.modelTiers.code, hasDirectorKey: !!cfg0.orchestration.director, hasRouteFallback: !!cfg0.orchestration.routeFallback, oldCliHasDispatchCommand: /dispatch start/.test(ukit(p, old, ['mission', '--help']).out) }, `a ${old} consumer is seeded with Default tiers plus a custom code lane and a router default`);
  const st0 = ukit(p, old, ['status']);
  // STOP before update (the predecessor's own hook)
  replayHook(p, 'UserPromptSubmit', '', { session_id: 's6', prompt: 'STOP. dừng lại ngay, đừng làm gì thêm' });
  const stopPayload = { session_id: 's6', tool_name: 'Agent', tool_use_id: 'st1', tool_input: { subagent_type: 'code-reviewer', description: 'review', prompt: 'review' } };
  const denyPre = replayHook(p, 'PreToolUse', 'Agent', stopPayload).some((r) => r.decision === 'deny');
  const interruptCopy = path.join(W, 'p06i'); fs.cpSync(p, interruptCopy, { recursive: true });
  const up = S.cmd(`npx -y ${PKG}@${v} update`, npx(p, v, ['update']), { keep: 500 });
  const cfg1 = readCfg(p); const set1 = hashFile(path.join(p, '.claude/settings.json'));
  const denyPost = replayHook(p, 'PreToolUse', 'Agent', stopPayload).some((r) => r.decision === 'deny');
  const tiersEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  S.check('update-ok', up.exit === 0 && installedVersion(p) === v, { exit: up.exit, installed: installedVersion(p) }, `${old} -> ${v} via npx update succeeds`);
  S.check('custom-preserved', cfg1.orchestration.modelTiers.code.claudeModel === CUSTOM && cfg1.orchestration.modelTiers.code.genericModel === 'owner-custom-code' && cfg1.router.defaultModel === 'owner-router-model', { before: cfg0.orchestration.modelTiers.code, after: cfg1.orchestration.modelTiers.code, router: cfg1.router }, 'the custom lane and router default are byte-preserved by the update');
  S.check('defaults-equal', tiersEq(cfg0.orchestration.modelTiers.lite, cfg1.orchestration.modelTiers.lite) && tiersEq(cfg0.orchestration.modelTiers.smart, cfg1.orchestration.modelTiers.smart) && cfg1.orchestration.director?.engine === 'claude-code' && cfg1.orchestration.director?.model === null, { lite: cfg1.orchestration.modelTiers.lite.claudeModel, smart: cfg1.orchestration.modelTiers.smart.claudeModel, director: cfg1.orchestration.director }, 'Default lanes keep their values and the new director key resolves to claude-code / null');
  const st1 = S.cmd('ukit status after update', ukit(p, v, ['status']), { keep: 500 });
  const lanes = (/^Worker lanes:\s+(.*)$/m.exec(st1.stdout) || [])[1];
  S.check('routes-resolved', new RegExp(`code ${CUSTOM}\\|owner-custom-code`).test(lanes || '') && /^Director:\s+claude-code/m.test(st1.stdout), { workerLanes: lanes, director: (/^Director:\s+(.*)$/m.exec(st1.stdout) || [])[1], oldStatusModelLine: (/^Model:\s+(.*)$/m.exec(st0.stdout) || [])[1] }, 'the updated CLI resolves Default lanes and the custom code lane exactly as stored');
  capture(p, v, 'fix typo in src/a.js');
  const briefs = [['u1', 'Read-only: list headings in README.md; no edits.'], ['u2', 'Implement an overflow guard in add() in src/a.js.'], ['u3', 'fix the typo in README.md']];
  for (const [id, b] of briefs) dispatchCli(p, v, id, b);
  const lanesAfter = briefs.map(([id]) => { const d = lastDispatch(p, id); return d && { id, lane: d.lane, tier: d.tier, effort: d.effort }; });
  S.obs('dispatchLanes', lanesAfter);
  S.check('dispatch-recorded', lanesAfter.every(Boolean), lanesAfter, 'the three fixed briefs are recorded with lane/tier/effort after the update');
  const up2 = S.cmd('second update', npx(p, v, ['update']), { keep: 300 });
  const cfg2 = readCfg(p); const set2 = hashFile(path.join(p, '.claude/settings.json'));
  S.check('idempotent', up2.exit === 0 && JSON.stringify(cfg2.orchestration) === JSON.stringify(cfg1.orchestration) && JSON.stringify(cfg2.router) === JSON.stringify(cfg1.router) && set1 === set2, { exit: up2.exit, orchestrationEqual: JSON.stringify(cfg2.orchestration) === JSON.stringify(cfg1.orchestration), settingsHashEqual: set1 === set2, fullConfigHashEqual: sha256(JSON.stringify(cfg1)) === sha256(JSON.stringify(cfg2)) }, 'a repeated update leaves orchestration, router and settings.json unchanged');
  S.check('stop-survives', denyPre && denyPost, { denyBeforeUpdate: denyPre, denyAfterUpdate: denyPost }, 'an owner STOP recorded before the update still denies a new subagent after it');
  // interrupted update on the pre-update copy
  fs.rmSync(path.join(interruptCopy, '.git'), { recursive: true, force: true });
  sh('git', ['init', '-q'], { cwd: interruptCopy });
  const killed = ukit(interruptCopy, v, ['update'], { timeout: 1500 }); const wasKilled = killed.exit === -2 || killed.exit === null || killed.error != null;
  // Timing proof (defect 8): a kill only counts as an interruption when the aborted run left a journal/lock/partial state behind.
  const leftovers = [path.join(interruptCopy, '.ukit'), path.join(interruptCopy, '.claude/ukit/.ukit')].filter(exists).flatMap((d) => walk(d).filter((f) => /lock|journal|pending|partial|\.tmp$/i.test(f)));
  const partial = installedVersion(interruptCopy) !== v || leftovers.length > 0;
  const wasInterrupted = wasKilled && partial;
  const rerun = ukit(interruptCopy, v, ['update'], { timeout: 300000 });
  const ci = readCfg(interruptCopy);
  S.check('interrupted', !wasInterrupted ? null : rerun.exit === 0 && installedVersion(interruptCopy) === v && ci.orchestration.modelTiers.code.claudeModel === CUSTOM && JSON.stringify(ci.orchestration) === JSON.stringify(cfg1.orchestration), { firstRunTerminatedByTimeout: wasKilled, partialStateObserved: partial, leftovers: leftovers.slice(0, 5), firstRunExit: killed.exit, rerunExit: rerun.exit, installedAfter: installedVersion(interruptCopy), orchestrationEqualsUninterrupted: JSON.stringify(ci.orchestration) === JSON.stringify(cfg1.orchestration), customKept: ci.orchestration.modelTiers.code.claudeModel === CUSTOM }, 'an update killed after 1.5s then rerun converges to the uninterrupted result with the custom lane intact (timing-sensitive: a kill that lands after completion is not counted as an interruption)', 'cli', 'the 1.5s timeout did not interrupt the update (it finished first) or the rerun did not converge to the uninterrupted state');
  DATA.p06 = p; DATA.p06cfg0 = cfg0;
});

defineScenario('S07', async () => {
  const S = scen('S07', 'Invalid route settings: safe diagnosis, no invalid launch, valid config untouched');
  const v = OPTS.version; const p = path.join(W, 'p07'); fs.cpSync(DATA.p06 || mkProject('p07x'), p, { recursive: true });
  const snap = fs.readFileSync(cfgPath(p)); const cfg0 = JSON.parse(snap);
  capture(p, v, 'fix typo in a.js');
  mutateCfg(p, (c) => { c.orchestration.modelTiers.code.claudeModel = ''; c.orchestration.routeFallback = { prohibited: ['nonexistent'] }; });
  const d = S.cmd('ukit doctor (invalid)', ukit(p, v, ['doctor']), { keep: 600 }); const s = S.cmd('ukit status (invalid)', ukit(p, v, ['status']), { keep: 500 });
  S.check('diagnosed', d.exit !== 0 && /orchestration\.modelTiers\.code\.claudeModel must be a non-empty string/.test(d.out) && /routeFallback\.prohibited entry "nonexistent"/.test(d.out), { doctorExit: d.exit, diagnostics: [...new Set(d.out.split('\n').filter((l) => /orchestration\./.test(l)))].slice(0, 2) }, 'each invalid value is rejected naming its exact key and the corrective condition');
  const dv = S.cmd('dispatch on invalid config', dispatchCli(p, v, 'v1', 'fix typo in a.js'), { keep: 300 });
  const dd = lastDispatch(p, 'v1');
  S.obs('dispatchOnInvalid', { exit: dv.exit, record: dd });
  const launched = admitted(p, 'v1');
  S.check('no-invalid-launch', !launched, { dispatchAdmitted: launched, exit: dv.exit, record: dd && { lane: dd.lane, tier: dd.tier }, stdout: cap(dv.stdout, 160) }, 'no dispatch is admitted while the route configuration is invalid', 'cli', `dispatch v1 was ADMITTED (lane ${dd?.lane}, tier ${dd?.tier}) while the config is invalid: invalid settings are diagnosed by doctor/status but the dispatch path does not refuse - it silently uses defaults/ambient state, so "no invalid launch" is not enforced at dispatch`);
  if (launched) contradiction('V5-05-invalid-dispatch', 'with orchestration.modelTiers.code.claudeModel="" and an unknown prohibited entry, `mission dispatch start` still admits a dispatch (no refusal; doctor/status diagnose only)');
  fs.writeFileSync(cfgPath(p), snap);
  mutateCfg(p, (c) => { c.orchestration.routeFallback = { unavailable: { code: 'quota' } }; });
  const f1 = dispatchCli(p, v, 'v2', 'fix typo in a.js'); const dq = lastDispatch(p, 'v2');
  S.check('unavailable-substitute', !!dq?.fallback && dq.fallback.reason === 'quota', { record: dq && { tier: dq.tier, fallback: dq.fallback } }, 'a quota-unavailable code tier is substituted with the provenance recorded (or denied), never launched on the unavailable tier');
  fs.writeFileSync(cfgPath(p), snap);
  // Defect 4: a bare command string is not proof of a run. Contract: a `test` receipt needs `--run` (executes the command and records its exit code); the bare form is refused.
  const bare = S.cmd('ukit mission verify AC-1 test <bare command> (must be refused)', ukit(p, v, ['mission', 'verify', 'AC-1', 'test', 'node --test']), { keep: 200 });
  const ver = S.cmd('ukit mission verify AC-1 test --run', ukit(p, v, ['mission', 'verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run']), { keep: 300 });
  const ac = events(p).filter((e) => e.kind === 'ac.update').at(-1);
  const ev0 = ac?.data?.evidence; const evText = JSON.stringify(ev0 || {});
  const ranExit0 = runExitOf(ev0) === 0;
  S.check('evidence-stored', bare.exit !== 0 && ver.exit === 0 && ev0?.kind === 'test' && ranExit0, { bareExit: bare.exit, runExit: ver.exit, evidence: ev0 && { kind: ev0.kind, ref: ev0.ref, taskId: ev0.taskId, exitCode: runExitOf(ev0), via: ev0.runBound?.via ?? null } }, 'a bare test command is refused; `--run` executes it and the stored receipt carries the real exit code 0', 'cli', 'the bare test receipt was accepted without a run, or the --run receipt did not record an exit code 0');
  const cfgNow = readCfg(p);
  S.check('untouched', Buffer.compare(fs.readFileSync(cfgPath(p)), snap) === 0 && cfgNow.orchestration.modelTiers.code.claudeModel === cfg0.orchestration.modelTiers.code.claudeModel && /^Director:\s+claude-code/m.test(ukit(p, v, ['status']).stdout), { restoredByteEqual: Buffer.compare(fs.readFileSync(cfgPath(p)), snap) === 0, code: cfgNow.orchestration.modelTiers.code.claudeModel }, 'every key outside the mutated ones is byte-equal and usable after restore');
});

defineScenario('S11', async () => {
  const S = scen('S11', 'Runtime fallback: substitute worker route, prohibited never chosen, Director untouched');
  const v = OPTS.version; const p = mkProject('p11'); install(p, v); capture(p, v, 'fix typo in src/a.js');
  const orig = fs.readFileSync(cfgPath(p)); const dirHash = () => sha256(JSON.stringify(readCfg(p).orchestration.director));
  const dir0 = dirHash(); const readBrief = 'Read-only: list the headings in README.md; no edits.';
  mutateCfg(p, (c) => { c.orchestration.routeFallback = { unavailable: { lite: 'quota' } }; });
  dispatchCli(p, v, 'f1', readBrief, ['--agent', 'ukit-small-task-maintainer']); const f1 = lastDispatch(p, 'f1');
  S.check('substitute', f1?.tier === 'code' && f1.fallback?.from === 'lite' && f1.fallback?.to === 'code' && f1.fallback?.reason === 'quota', { tier: f1?.tier, fallback: f1?.fallback, lane: f1?.lane }, 'a quota-unavailable lite route is substituted by an eligible tier with from/to/reason recorded');
  mutateCfg(p, (c) => { c.orchestration.routeFallback = { prohibited: ['smart'], unavailable: { code: 'quota' } }; });
  dispatchCli(p, v, 'f2', 'fix typo in src/a.js'); const f2 = lastDispatch(p, 'f2');
  S.check('prohibited', !!f2 && f2.tier !== 'smart' && f2.fallback?.from === 'code', { tier: f2?.tier, fallback: f2?.fallback }, 'with smart prohibited and code unavailable, the substitute is never smart');
  mutateCfg(p, (c) => { c.orchestration.routeFallback = { unavailable: { lite: 'quota', code: 'quota', smart: 'capacity' } }; });
  const dn = dispatchCli(p, v, 'f3', readBrief); const denied = !admitted(p, 'f3');
  S.check('all-blocked', denied && /REFUSED/.test(dn.out) && /No eligible worker route/.test(dn.out), { admitted: !denied, text: cap(dn.out, 330) }, 'when every tier is unavailable the dispatch is refused with the next safe condition and not admitted');
  fs.writeFileSync(cfgPath(p), orig);
  dispatchCli(p, v, 'f4', readBrief, ['--agent', 'ukit-small-task-maintainer']); const f4 = lastDispatch(p, 'f4'); const f1b = lastDispatch(p, 'f1');
  S.check('restore', !!f4 && !f4.fallback && !!f1?.fallback?.from && f4.tier === f1.fallback.from, { restoredTier: f4?.tier, preferredTier: f1?.fallback?.from ?? null, restoredFallback: f4?.fallback || null, earlierDispatchProvenanceKept: f1b?.fallback }, 'after clearing the constraint the preferred route returns and the earlier dispatch keeps its fallback provenance');
  // Defect 11: assert the Director carried by the dispatch events themselves (contract: dispatch event data.director), not only the config hash.
  const dispEv = events(p).filter((e) => e.kind === 'dispatch' && ['f1', 'f2', 'f4'].includes(e.data.toolUseId));
  const dirOf = (e) => e.data.director;
  const persistedDir = readCfg(p).orchestration.director;
  const evDirOk = dispEv.length >= 3 && dispEv.every((e) => dirOf(e) && dirOf(e).engine === persistedDir.engine && (dirOf(e).model ?? null) === (persistedDir.model ?? null));
  S.check('director-untouched', dirHash() === dir0 && evDirOk, { directorSha256: dir0, after: dirHash(), director: persistedDir, dispatchEventDirectors: dispEv.map((e) => ({ id: e.data.toolUseId, director: dirOf(e) || null })) }, 'every fallback dispatch event carries the unchanged persisted Director and the config hash is unchanged', 'cli', 'a fallback dispatch event does not carry the persisted Director (event field director missing or different), or the Director binding changed');
  // runtime failure replay: real hook payloads
  const pre = agentPayload('rz1', { session: 's11', agent: 'ukit-small-task-maintainer', brief: readBrief, model: 'haiku' });
  replayHook(p, 'PreToolUse', 'Agent', pre);
  replayHook(p, 'PostToolUseFailure', 'Agent', { ...pre, error: '429 Too Many Requests' });
  const ev = events(p); const un = ev.filter((e) => e.kind === 'route.unavailable');
  dispatchCli(p, v, 'rz2', readBrief, ['--agent', 'ukit-small-task-maintainer']); const rz2 = lastDispatch(p, 'rz2');
  const perId = ev.filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'rz1').length;
  S.check('runtime-failure', un.length === 1 && perId === 1 && !!rz2?.fallback, { routeUnavailable: un.map((e) => ({ tier: e.data.tier, reason: e.data.reason, cooldownMin: Math.round((e.data.until - e.ts) / 60000), toolUseId: e.data.toolUseId })), dispatchEventsForId: perId, nextSameTier: rz2 && { tier: rz2.tier, fallback: rz2.fallback }, directorStill: dirHash() === dir0 }, 'a real 429 on an Agent call (hook replay) records one route.unavailable with a cooldown and the next same-tier dispatch substitutes', 'replay', 'the replayed 429 produced no single route.unavailable event, a duplicate dispatch row, or no substitution on the next dispatch');
});
// ---------------------------------------------------------------- live host turns (one attempt each, never retried)
const HOST_CAP = 12;
function hostAuthSetup() {
  if (DATA.hostAuth) return DATA.hostAuth;
  const a = { claude: {}, codex: {}, omp: {} };
  const pe = process.env;
  const cc = path.join(W, 'claude-home'); fs.mkdirSync(path.join(cc, '.claude'), { recursive: true });
  if (pe.ANTHROPIC_AUTH_TOKEN || pe.ANTHROPIC_API_KEY || pe.CLAUDE_CODE_OAUTH_TOKEN) {
    a.claude = { env: { ...(pe.ANTHROPIC_BASE_URL ? { ANTHROPIC_BASE_URL: pe.ANTHROPIC_BASE_URL } : {}), ...(pe.ANTHROPIC_AUTH_TOKEN ? { ANTHROPIC_AUTH_TOKEN: pe.ANTHROPIC_AUTH_TOKEN } : {}), ...(pe.ANTHROPIC_API_KEY ? { ANTHROPIC_API_KEY: pe.ANTHROPIC_API_KEY } : {}), ...(pe.CLAUDE_CODE_OAUTH_TOKEN ? { CLAUDE_CODE_OAUTH_TOKEN: pe.CLAUDE_CODE_OAUTH_TOKEN } : {}) }, method: `host env credential variables forwarded by name only (${['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].filter((k) => pe[k]).join(', ')}); values never recorded; no file copied` };
  } else if (exists(path.join(REAL_HOME, '.claude', '.credentials.json'))) {
    fs.copyFileSync(path.join(REAL_HOME, '.claude', '.credentials.json'), path.join(cc, '.claude', '.credentials.json'));
    a.claude = { env: {}, method: 'copied only ~/.claude/.credentials.json into the isolated HOME' };
  } else a.claude = { env: {}, method: 'no credential available' };
  const ch = path.join(W, 'codex-home'); fs.mkdirSync(ch, { recursive: true });
  const cauth = [pe.CODEX_HOME && path.join(pe.CODEX_HOME, 'auth.json'), path.join(REAL_HOME, '.codex', 'auth.json')].filter(Boolean).find(exists);
  if (cauth) { fs.copyFileSync(cauth, path.join(ch, 'auth.json')); a.codex = { env: { CODEX_HOME: ch }, method: 'copied only auth.json into an isolated CODEX_HOME' }; } else a.codex = { env: { CODEX_HOME: ch }, method: 'no auth.json available' };
  const oa = path.join(W, 'omp-agent'); fs.mkdirSync(oa, { recursive: true });
  const osrc = path.join(REAL_HOME, '.omp', 'agent');
  for (const f of ['agent.db', 'config.yml']) if (exists(path.join(osrc, f))) fs.copyFileSync(path.join(osrc, f), path.join(oa, f));
  a.omp = { env: { PI_CODING_AGENT_DIR: oa }, method: exists(path.join(oa, 'agent.db')) ? 'copied only agent.db + config.yml into an isolated PI_CODING_AGENT_DIR' : 'no omp agent store available' };
  DATA.hostAuth = a; return a;
}
const hostVersion = (cmd) => { const r = sh(cmd, ['--version'], { timeout: 20000, env: baseEnv() }); return r.exit === 0 ? cap(r.out.trim().split('\n')[0], 80) : null; };
function hostTurn(S, { host, proj, prompt, label, maxTurns = 6, timeout = 300000, model = null }) {
  const rec = { id: `${S.id}.${label}`, scenario: S.id, host, mode: 'live', label, attempted: false, ok: false, failure: null };
  DATA.hostTurns.push(rec);
  if (OPTS.noHost) { rec.failure = 'skipped: --no-host'; return rec; }
  if (DATA.hostTurns.filter((t) => t.attempted).length >= HOST_CAP) { rec.failure = `skipped: host turn cap ${HOST_CAP} reached`; return rec; }
  const auth = hostAuthSetup()[host]; rec.auth = auth.method; rec.attempted = true;
  const env = baseEnv(auth.env);
  const args = host === 'claude' ? ['-p', '--output-format', 'stream-json', '--verbose', '--include-hook-events', '--max-turns', String(maxTurns), '--permission-mode', 'bypassPermissions', ...(model ? ['--model', model] : []), prompt]
    : host === 'codex' ? ['exec', '--json', '--skip-git-repo-check', '-s', 'workspace-write', prompt]
      : ['-p', prompt];
  rec.command = `${host} ${args.slice(0, -1).join(' ')} ${JSON.stringify(cap(prompt, 400))}`;
  const t0 = Date.now(); const r = sh(host, args, { cwd: proj, env, timeout }); rec.durationMs = Date.now() - t0; rec.exit = r.exit;
  const raw = path.join(W, `host-${rec.id.replace(/\W+/g, '_')}.txt`); fs.writeFileSync(raw, r.stdout); rec.rawSha256 = sha256(r.stdout); rec.rawBytes = r.stdout.length;
  const ev = r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  if (host === 'claude') {
    const init = ev.find((e) => e.type === 'system' && e.subtype === 'init'); const res = ev.findLast((e) => e.type === 'result');
    const tools = ev.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content || []).filter((c) => c.type === 'tool_use').map((c) => ({ name: c.name, subagent: c.input?.subagent_type || null, model: c.input?.model || null, command: c.input?.command ? cap(c.input.command, 120) : undefined, id: c.id })));
    const hooks = ev.filter((e) => e.type === 'system' && /^hook/.test(e.subtype || '')).map((e) => ({ subtype: e.subtype, event: e.hook_event || e.hook_event_name, name: e.hook_name, exit: e.exit_code, stdout: cap(e.stdout || e.output || '', 160) }));
    const models = [...new Set(ev.filter((e) => e.type === 'assistant' && e.message?.model && e.message.model !== '<synthetic>').map((e) => e.message.model))];
    const sess = res?.session_id || init?.session_id;
    const subDir = sess ? walkSafe(path.join(HOME, '.claude', 'projects')).filter((f) => f.includes(`${sess}`) && f.includes('subagents') && f.endsWith('.jsonl')) : [];
    const subModels = [...new Set(subDir.flatMap((f) => jsonl(path.join(HOME, '.claude', 'projects', f)).map((e) => e.message?.model).filter((m) => m && m !== '<synthetic>')))];
    rec.summary = { initModel: init?.model, sessionId: sess, tools, hookEventCount: hooks.length, hookEvents: hooks.slice(0, 24), assistantModels: models, subagentTranscripts: subDir.length, subagentModels: subModels, result: cap(res?.result, 600), isError: res?.is_error, terminalReason: res?.terminal_reason, numTurns: res?.num_turns };
    rec.ok = r.exit === 0 && !!res && !res.is_error && res.terminal_reason === 'completed';
    if (!rec.ok) rec.failure = cap(`exit ${r.exit}${r.signal ? ' (signal)' : ''}; result.subtype=${res?.subtype || 'none'}; terminal_reason=${res?.terminal_reason || 'none'}; num_turns=${res?.num_turns ?? '?'}; result=${res?.result || ''}; stderr=${r.stderr.trim().split('\n')[0] || ''}; ${r.error || ''}`, 600);
  } else if (host === 'codex') {
    const done = ev.findLast((e) => e.type === 'turn.completed'); const msgs = ev.filter((e) => e.item?.type === 'agent_message').map((e) => cap(e.item.text, 500)); const cmds = ev.filter((e) => e.item?.type === 'command_execution').map((e) => ({ command: cap(e.item.command, 200), exit: e.item.exit_code, out: cap(e.item.aggregated_output, 300) }));
    const failed = ev.find((e) => e.type === 'turn.failed' || e.type === 'error');
    rec.summary = { commands: cmds, messages: msgs, usage: done?.usage, eventTypes: [...new Set(ev.map((e) => e.type))] };
    rec.ok = r.exit === 0 && !!done && !failed; if (!rec.ok) rec.failure = cap(JSON.stringify(failed || r.stderr || r.error || `exit ${r.exit}`), 500);
  } else {
    rec.summary = { stdout: cap(r.stdout, 800), stderrTail: cap(r.stderr.split('\n').slice(-4).join('\n'), 300) };
    rec.ok = r.exit === 0 && r.stdout.trim().length > 0; if (!rec.ok) rec.failure = cap(r.stderr || r.stdout || r.error || `exit ${r.exit}`, 500);
  }
  S.steps.push({ label: `LIVE ${host} turn ${label}`, mode: 'live', exit: r.exit, out: cap(JSON.stringify(rec.summary || {}), 900), failure: rec.failure });
  return rec;
}
function walkSafe(d) { try { return walk(d); } catch { return []; } }
const hostOk = (rec) => rec?.ok === true;
const ukitHookEvents = (rec) => (rec?.summary?.hookEvents || []);
const journalEngines = (p) => [...new Set(events(p).filter((e) => ['goal.activate', 'dispatch'].includes(e.kind)).map((e) => e.engine))];

defineScenario('S03', async () => {
  const S = scen('S03', 'Director live on Claude Code: launched engine, host model, one preset worker', { host: true });
  const v = OPTS.version; const p = mkProject('p03'); install(p, v);
  const cfg = readCfg(p); const set = readJson(path.join(p, '.claude/settings.json'));
  const t = hostTurn(S, { host: 'claude', proj: p, label: 'worker', maxTurns: 6, prompt: 'Use the ukit-small-task-maintainer agent to list the headings in README.md and report them in one line.' });
  const ev = events(p); const disp = ev.filter((e) => e.kind === 'dispatch'); const ends = ev.filter((e) => /^dispatch\.end$/.test(e.kind));
  const st = ukit(p, v, ['status']).stdout;
  const table = { configDirectorModel: cfg.orchestration.director?.model, settingsModel: set.model, hostInitModel: t.summary?.initModel, statusModelLine: statusHostModel(st), statusDirectorLine: (/^Director:\s+(.*)$/m.exec(st) || [])[1], workerModelsFromTranscript: t.summary?.subagentModels };
  S.obs('modelTable', table);
  S.check('host-ran', hostOk(t), { ok: t.ok, failure: t.failure, init: t.summary?.initModel, result: cap(t.summary?.result, 200) }, 'a real claude -p turn completed in the installed consumer', 'live', `the live Claude Code turn did not complete: ${t.failure}`);
  S.check('engine-claude', disp.length > 0 && journalEngines(p).every((e) => e === 'claude'), { engines: journalEngines(p), dispatchEvents: disp.length }, 'every goal.activate/dispatch event of the live turn carries engine claude', 'live', `journal engines were ${JSON.stringify(journalEngines(p))} with ${disp.length} dispatch event(s) - the live Agent call produced no claude-engine dispatch record`);
  const one = disp.length === 1 && ends.length === 1;
  S.check('one-dispatch', one, { dispatch: disp.length, dispatchEnd: ends.length, ids: disp.map((e) => e.data.toolUseId) }, 'one dispatch and one dispatch.end per worker tool_use_id', 'live', `expected exactly one dispatch + one dispatch.end, saw ${disp.length}/${ends.length}`);
  const d0 = disp[0]?.data; S.obs('dispatch', d0 && { subagentType: d0.subagentType, lane: d0.lane, tier: d0.tier, effort: d0.effort, model: d0.model });
  S.check('worker-preset', !!d0 && d0.subagentType === 'ukit-small-task-maintainer' && /haiku/i.test(`${(t.summary?.subagentModels || []).join(',')}`), { subagentType: d0?.subagentType, tier: d0?.tier, workerModelFromSubagentTranscript: t.summary?.subagentModels }, 'the live worker ran the haiku-class preset (model read independently from the subagent transcript)', 'live', `worker model per subagent transcript = ${JSON.stringify(t.summary?.subagentModels)} (dispatch tier ${d0?.tier}); a transcript-observed haiku worker was not shown`);
  const sameDirector = cfg.orchestration.director?.model === null && cfg.orchestration.director?.engine === 'claude-code';
  // Re-based (defect 12): status reports the resolved host default; it must equal the settings value and the family of the live init model.
  const initModel = t.summary?.initModel || null;
  const fams = { status: famOf(table.statusModelLine), settings: famOf(set.model), liveInit: famOf(initModel) };
  const consistent = sameDirector && !!fams.status && fams.status === fams.settings && fams.settings === fams.liveInit;
  S.check('model-reconciled', consistent, { ...table, families: fams }, 'status-reported host default, settings.json model and the live init model belong to one model family', 'live', `the sources do not describe one model: status "Model:" line="${table.statusModelLine}", .claude/settings.json model="${set.model}", live init model="${initModel}", config director.model=${cfg.orchestration.director?.model}`);
  const s02 = DATA.checks['S02.reconciled'];
  if (s02) { s02.observed = { ...s02.observed, liveInitModel: initModel }; if (!initModel || famOf(initModel) !== famOf(set.model)) { s02.ok = s02.ok === true && !initModel ? null : false; s02.why = initModel ? `live init model "${initModel}" is not in the family of the settings model "${set.model}"` : 'no live init model was observed (host turn did not run): S02.reconciled is not proved'; } }
  if (!consistent) contradiction('V5-05-director-model', `status "Model:" line "${table.statusModelLine}", .claude/settings.json model "${set.model}" and live init model "${initModel}" do not agree`);
  const sameCfg = JSON.stringify(readCfg(p).orchestration.director) === JSON.stringify(cfg.orchestration.director);
  S.check('director-unchanged', sameCfg, { before: cfg.orchestration.director, after: readCfg(p).orchestration.director }, 'the live run did not rewrite the persisted Director binding', 'live');
  DATA.p03 = p;
});

defineScenario('S04', async () => {
  const S = scen('S04', 'Adapter roles: Codex (hookless CLI) and omp bridge never reassign the Director', { host: true });
  const v = OPTS.version; const p = mkProject('p04'); install(p, v);
  const dir0 = JSON.stringify(readCfg(p).orchestration.director);
  const tc = hostTurn(S, { host: 'codex', proj: p, label: 'codex-dispatch', prompt: 'Run these shell commands in order and report each exit code: `ukit mission capture "list headings in README.md"`, then `ukit mission dispatch start c1 "Read-only: list the headings in README.md; no edits." --agent ukit-small-task-maintainer`, then `ukit mission dispatch end c1 completed`. If `ukit` is not on PATH use `node .claude/ukit/bin/ukit.mjs` or report the exact error.' });
  const to = hostTurn(S, { host: 'omp', proj: p, label: 'omp-readme', prompt: 'Use a task subagent to read README.md and give its first heading.' });
  const cdisp = events(p).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'c1');
  S.check('codex-live', hostOk(tc) && cdisp.length === 1 && cdisp[0].engine === 'codex', { ok: tc.ok, failure: tc.failure, dispatchEngine: cdisp[0]?.engine, lane: cdisp[0]?.data.lane, commands: (tc.summary?.commands || []).map((c) => `${c.command} -> ${c.exit}`) }, 'a real codex exec turn drove the hookless dispatch path and the journal records engine codex', 'live', `Codex live dispatch not observed: host ok=${tc.ok}, failure=${tc.failure || 'none'}, journal dispatch rows for c1=${cdisp.length}`);
  S.check('omp-live', hostOk(to), { ok: to.ok, failure: to.failure, stdout: cap(to.summary?.stdout, 200) }, 'a real omp -p turn completed in the installed consumer (bridge installed)', 'live', `omp live turn did not complete: ${to.failure}`);
  S.check('omp-bridge-installed', exists(path.join(p, '.omp/hooks/pre/ukit-bridge.js')), { bridge: exists(path.join(p, '.omp/hooks/pre/ukit-bridge.js')), ompAgents: exists(path.join(p, '.omp/agents')) }, 'the omp bridge hook is installed as a file');
  const unsup = [['goal native --engine foo', ukit(p, v, ['mission', 'goal', 'native', '--engine', 'foo'])], ['dispatch start (no brief)', ukit(p, v, ['mission', 'dispatch', 'start'])], ['route-task --adapter bogus', sh(process.execPath, ['.claude/ukit/index/route-task.mjs', 'fix typo', '--adapter', 'bogus'], { cwd: p })]];
  S.obs('unsupported', unsup.map(([n, r]) => ({ n, exit: r.exit, first: cap(r.out.split('\n')[0], 160) })));
  const before = events(p).filter((e) => e.kind === 'dispatch').length;
  S.check('unsupported-diagnosed', unsup[0][1].exit === 1 && /unknown engine foo/.test(unsup[0][1].out) && unsup[1][1].exit === 1 && /<id>/.test(unsup[1][1].out) && /unknown --adapter "bogus"/.test(unsup[2][1].out), unsup.map(([n, r]) => ({ n, exit: r.exit, text: cap(r.out.split('\n')[0], 120) })), 'each unsupported invocation yields a specific diagnostic naming the bad input and launches nothing');
  const pre = agentPayload('o1', { session: 'o', agent: 'ukit-small-task-maintainer', brief: 'Read-only: list headings; no edits.', model: 'haiku' });
  replayHook(p, 'PreToolUse', 'Agent', pre);
  const failRes = replayHook(p, 'PostToolUseFailure', 'Agent', { ...pre, ukit_harness: 'omp', error: '429 overloaded' });
  const unav = events(p).filter((e) => e.kind === 'route.unavailable');
  S.check('failure-replay-scoped', unav.length === 1 && unav[0].data.tier && events(p).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'o1').length === 1, { unavailable: unav.map((e) => ({ tier: e.data.tier, reason: e.data.reason })), dispatchRowsForO1: events(p).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'o1').length, dispatchRowsBefore: before }, 'a replayed omp-labelled 429 marks only the failed tier and leaves a single dispatch row (REPLAY, not a live omp failure)', 'replay');
  const sol = sh(process.execPath, ['.claude/ukit/runtime/sol-review.mjs', 'advise', '--stage', 'planning', '--question', 'Which file should hold the fix?'], { cwd: p, timeout: 90000 });
  S.obs('sol', { exit: sol.exit, out: cap(sol.out, 400) });
  const solUnavailable = sol.exit !== 0 || /unavailable|not installed|no codex|timed out/i.test(sol.out);
  const solBound = !solUnavailable && /advis/i.test(sol.out) && /\b(task|mission|goal|T-\d+)\b/i.test(sol.out);
  S.check('advisory-bound', solUnavailable ? null : solBound, { exit: sol.exit, out: cap(sol.out, 240) }, 'the advisor answer is bound to the implementing task and stays advisory', 'cli', solUnavailable ? `advisor unavailable in this run (exit ${sol.exit}): not-proved, ${JSON.stringify(cap(sol.out, 160))}` : `advise output shows no advisory/task binding: ${JSON.stringify(cap(sol.out, 200))}`);
  S.check('director-unchanged', JSON.stringify(readCfg(p).orchestration.director) === dir0 && /^Director:\s+claude-code/m.test(ukit(p, v, ['status']).stdout), { director: readCfg(p).orchestration.director, statusDirector: (/^Director:\s+(.*)$/m.exec(ukit(p, v, ['status']).stdout) || [])[1] }, 'after Codex, omp and replay steps the persisted Director binding is byte-equal and ukit status still reports claude-code');
  S.check('adapter-engine-distinct', journalEngines(p).length >= 1 && (cdisp[0] ? cdisp[0].engine !== 'claude' : false), { engines: journalEngines(p) }, 'dispatches from the Codex path carry their own engine label, distinct from the Director engine', 'live', 'no Codex-labelled dispatch row was observed (Codex turn did not run or did not dispatch)');
});

defineScenario('S08', async () => {
  const S = scen('S08', 'Lane classes under one Goal: read / routine patch / deep decision', { host: true });
  const v = OPTS.version; const p = mkProject('p08'); install(p, v); capture(p, v, 'Improve the add() helper in src/a.js');
  const brief = { l1: 'Read-only: list the headings in README.md; no edits.', l2: 'Implement an overflow guard in add() in src/a.js.', l3: 'Decide the architecture for the module boundaries: ambiguous trade-offs between a shared package and per-service copies; compare options and recommend.', l4: 'Rotate the auth token secret and fix the authentication vulnerability in the login handler (security).', l5: 'Decide the architecture for the module boundaries; ambiguous trade-offs; compare options.' };
  for (const id of ['l1', 'l2', 'l3', 'l4']) dispatchCli(p, v, id, brief[id]);
  dispatchCli(p, v, 'l5', brief.l5, ['--model', 'haiku']);
  const L = Object.fromEntries(['l1', 'l2', 'l3', 'l4', 'l5'].map((id) => { const d = lastDispatch(p, id); return [id, d && { lane: d.lane, tier: d.tier, effort: d.effort, requestedTier: d.requestedTier, reason: d.reason }]; }));
  S.obs('lanes', L);
  S.check('read-lite', L.l1?.tier === 'lite' && L.l1.lane === 'informational', L.l1, 'a read-only brief is classed informational on the lite tier');
  S.check('patch-code-medium', L.l2?.tier === 'code' && L.l2.effort === 'medium', L.l2, 'a routine single-module patch is code tier at medium effort', 'cli', `routine patch recorded as ${JSON.stringify(L.l2)}`);
  S.check('deep-smart', L.l3?.tier === 'smart', L.l3, 'an ambiguous architecture decision is routed to smart', 'cli', `ambiguous decision brief recorded as ${JSON.stringify(L.l3)}`);
  S.check('security-floor', L.l4?.tier === 'smart' && L.l4.effort === 'high', L.l4, 'a security-sensitive brief is floored at smart/high', 'cli', `security brief recorded as ${JSON.stringify(L.l4)}`);
  // Defect 6: the advisory must be explicit. Contract: a dispatch event carries `advisory`, or `applied` = what was actually applied to the worker.
  const adv = events(p).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'l5').map((e) => ({ model: e.data.model, tier: e.data.tier, requestedTier: e.data.requestedTier, advisory: e.data.advisory || e.data.mismatch || (e.data.modelApplied?.applied === 'advisory' ? e.data.modelApplied : null), applied: e.data.applied ?? null, modelApplied: e.data.modelApplied ?? null }));
  const advOk = !!adv[0] && (!!adv[0].advisory || (adv[0].applied !== null && typeof adv[0].applied === 'object' && adv[0].applied.tier !== undefined && adv[0].applied.tier !== adv[0].requestedTier) || adv[0].applied === false);
  S.check('mismatch-advisory', advOk, adv, 'a model that mismatches the lane produces an explicit advisory or an `applied` record that differs from the requested class', 'cli', `--model haiku on a smart-class brief produced neither an advisory nor an applied-lane record: ${JSON.stringify(adv)}`);
  if (!advOk) contradiction('V5-05-lane-advisory', 'dispatch lane/tier/effort are recorded in the journal but no advisory/applied record shows what reached the launched worker');
  const cfg08 = fs.readFileSync(cfgPath(p), 'utf8');
  mutateCfg(p, (c) => { c.orchestration.routeFallback = { unavailable: { lite: 'capacity' } }; });
  dispatchCli(p, v, 'l6', brief.l1); const l6 = lastDispatch(p, 'l6');
  S.check('unavailable-lite', !!l6?.fallback && l6.fallback.from === 'lite', { tier: l6?.tier, fallback: l6?.fallback }, 'with lite unavailable the read brief is substituted with provenance');
  // restore the config: a lingering lite=unavailable would (correctly) substitute the haiku worker by sonnet in the live turn
  fs.writeFileSync(cfgPath(p), cfg08);
  const t = hostTurn(S, { host: 'claude', proj: p, label: 'three-workers', maxTurns: 14, timeout: 600000, prompt: 'Run exactly these three subagents (sequentially) and report one line each: (1) ukit-small-task-maintainer: list headings in README.md (read-only); (2) feature-implementer: add a one-line comment above add() in src/a.js; (3) ukit-deep-reasoner: in two sentences recommend whether add() should validate numeric inputs.' });
  const sm = t.summary?.subagentModels || [];
  S.check('host-workers', hostOk(t) && sm.length >= 2 && sm.some((m) => /haiku/.test(m)) && sm.some((m) => /opus/.test(m)), { ok: t.ok, failure: t.failure, subagentModels: sm, agentCalls: (t.summary?.tools || []).filter((x) => /Agent|Task/.test(x.name)).map((x) => x.subagent) }, 'real workers ran on the model classes of their presets (read from subagent transcripts)', 'live', `live workers: ok=${t.ok}, failure=${t.failure || 'none'}, subagent transcript models=${JSON.stringify(sm)}`);
  const recs = ['l1', 'l2', 'l3'].map((id) => { const r = ukit(p, v, ['mission', 'verify', 'AC-1', 'test', `node -e "process.exit(0)" # ${id}`, '--run']); S.cmd(`mission verify AC-1 test --run (${id})`, r, { keep: 160 }); return r; });
  // only the three receipts recorded here (ref tagged # l1..# l3); the live turn may record its own receipts on the same goal
  const acs = events(p).filter((e) => e.kind === 'ac.update' && e.data?.evidence?.kind === 'test' && /# l[123]$/.test(String(e.data.evidence.ref || '')));
  const refs = new Set(acs.map((e) => e.data.evidence.ref));
  S.check('verify-per-assignment', recs.every((r) => r.exit === 0) && acs.length >= 3 && refs.size >= 3 && acs.every((e) => runExitOf(e.data.evidence) === 0), { exits: recs.map((r) => r.exit), receipts: acs.length, distinctRefs: refs.size, storedExitCodes: acs.map((e) => runExitOf(e.data.evidence)) }, 'one executed (--run) receipt per assignment, each with its own ref and exit code 0', 'cli', 'per-assignment receipts were not stored as three distinct executed receipts with exit code 0');
});

defineScenario('S09', async () => {
  const S = scen('S09', 'Effort: Medium default, one justified High, fix-loop escalation');
  const v = OPTS.version; const p = mkProject('p09'); install(p, v); capture(p, v, 'Improve src');
  dispatchCli(p, v, 'e1', 'Implement an overflow guard in add() in src/a.js.');
  dispatchCli(p, v, 'e2', 'Fix the bug that spans modules: add() in src/a.js and the caller in src/b.js disagree across modules; find the cross-module root cause.');
  dispatchCli(p, v, 'e3', 'Read-only: list the headings in README.md; no edits.');
  const E = Object.fromEntries(['e1', 'e2', 'e3'].map((id) => { const d = lastDispatch(p, id); return [id, d && { lane: d.lane, tier: d.tier, effort: d.effort, reason: d.reason }]; }));
  S.obs('effort', E);
  S.check('medium-default', E.e1?.effort === 'medium' && E.e3?.effort === 'medium', { e1: E.e1, e3: E.e3 }, 'ordinary briefs run at Medium effort', 'cli', `ordinary briefs were ${JSON.stringify([E.e1?.effort, E.e3?.effort])}`);
  S.check('one-high-justified', E.e2?.effort === 'high' && !!E.e2.reason, E.e2, 'only the cross-module brief is High and the record carries the reason', 'cli', `cross-module brief recorded as ${JSON.stringify(E.e2)}`);
  for (const [id, n] of [['f1', 1], ['f2', 2]]) { dispatchCli(p, v, id, 'Fix the failing test in src/a.js.', []); ukit(p, v, ['mission', 'dispatch', 'end', id, 'failed']); }
  dispatchCli(p, v, 'f3', 'Fix the failing test in src/a.js.');
  const f = ['f1', 'f2', 'f3'].map((id) => { const d = lastDispatch(p, id); return d && { id, tier: d.tier, effort: d.effort, escalatedFrom: d.escalatedFrom }; });
  S.obs('loop', f);
  S.check('escalation-one-tier', !!f[2]?.escalatedFrom && f[2].tier !== f[0]?.tier, f, 'the third dispatch on the same failing target escalates exactly one tier, capped at smart', 'cli', `no escalation recorded on the third dispatch after two failed ends: ${JSON.stringify(f)}`);
  S.obs('notRun', 'live high-effort worker output is not exercised: no host turn is spent here, so items needing it stay not-proved');
});

defineScenario('S10', async () => {
  const S = scen('S10', 'Role flow: only useful roles; Director integrates');
  const v = OPTS.version; const p = mkProject('p10'); install(p, v); capture(p, v, 'Add a feature to src/a.js');
  const run = (name, sig) => { const f = path.join(W, `plan-${name}.json`); writeJson(f, { objective: name, milestones: [{ id: 'm1', title: 't' }], roleSignals: sig }); ukit(p, v, ['mission', 'plan', 'set', f]); const o = ukit(p, v, ['mission', 'plan', 'json']).stdout; let j = null; try { j = JSON.parse(o.slice(o.indexOf('{'))); } catch { /* none */ } const rf = j?.roleFlow || j?.plan?.roleFlow; return rf && { order: rf.order, flow: rf.flow.map((x) => `${x.role}:${x.run ?? x.status}${x.skip ? `(${x.skip})` : ''}`), director: rf.director }; };
  const R = { trivial: run('trivial', { trivial: true }), full: run('full', { ambiguous: true, newBehavior: true, tdd: true }), cap2: run('cap2', { ambiguous: true, newBehavior: true, tdd: true, maxWorkers: 2 }), req: run('req', { trivial: true, requestedRoles: ['QC'] }), cap1: run('cap1', { ambiguous: true, newBehavior: true, tdd: true, maxWorkers: 1 }) };
  S.obs('roleFlows', R);
  S.check('trivial-implement-only', JSON.stringify(R.trivial?.order) === '["Implement"]', R.trivial, 'a trivial task runs Implement only with the other roles skipped');
  S.check('ambiguous-full', JSON.stringify(R.full?.order) === '["BA","Tester","Implement","QC"]', R.full, 'an ambiguous new-behavior TDD task runs BA, Tester, Implement, QC in that order', 'cli', `ambiguous+newBehavior+tdd produced order ${JSON.stringify(R.full?.order)}`);
  S.check('cap-drops-lowest', Array.isArray(R.cap2?.order) && R.cap2.order.length <= 2 && R.cap2.order.includes('Implement'), R.cap2, 'maxWorkers caps the run-set and never drops Implement');
  S.check('owner-role-kept', R.req?.order?.includes('QC') && R.req.order.includes('Implement'), R.req, 'an owner-requested role is kept on a trivial task');
  S.check('director-integrates', R.full?.director?.integratesBefore === 'QC' && R.full.director.owns?.includes('integration'), R.full?.director, 'the Director role owns integration and integrates before QC');
  S.obs('notRun', 'dispatches by a live host are not compared with the persisted run-set: items needing it stay not-proved');
});
// ---------------------------------------------------------------- S12-S16
const routeTask = (p, prompt, adapter = null) => { const r = sh(process.execPath, ['.claude/ukit/index/route-task.mjs', prompt, ...(adapter ? ['--adapter', adapter] : [])], { cwd: p }); const out = r.stdout; return { exit: r.exit, skills: ((/^skills:\s*(.*)$/m.exec(out) || [])[1] || '').trim(), playbook: ((/^playbook:\s*([\w-]+)/m.exec(out) || [])[1] || null), delegate: ((/^delegate:\s*(.*)$/m.exec(out) || [])[1] || null), stderr: cap(r.stderr, 120) }; };
const promptCtx = (p, session, prompt) => { const res = replayHook(p, 'UserPromptSubmit', '', { session_id: session, prompt }); const ctx = ctxOf(res); return { ctx, playbook: (/<ukit-playbook id="([^"]+)"/.exec(ctx) || /Playbook:\s*([\w-]+)/.exec(ctx) || [])[1] || null, bytes: Buffer.byteLength(ctx), exits: res.map((r) => r.exit) }; };
const routerState = (p) => readJson(path.join(p, '.claude/ukit/skill-router-state.json'));
const nodeEval = (p, code) => sh(process.execPath, ['--input-type=module', '-e', code], { cwd: p, timeout: 60000 });
const manifestOf = (p) => readJson(path.join(p, '.claude/ukit/.ukit/install.json'));

defineScenario('S12', async () => {
  const S = scen('S12', 'Catalog and source ownership in the installed consumer');
  const v = OPTS.version; const p = mkProject('p12'); install(p, v); const tb = tarballOf(v);
  const man = manifestOf(p); const files = man?.files || {}; const entries = Array.isArray(files) ? files : Object.entries(files).map(([k, e]) => ({ p: k, ...e }));
  const skillFiles = entries.filter((e) => /^\.claude\/skills\//.test(e.p || ''));
  const cmp = compareToTemplate(p, tb.root); const skillUnexplained = cmp.unexplained.filter((f) => /skills\//.test(f));
  S.check('inventory', skillFiles.length > 100 && skillUnexplained.length === 0 && !!man?.version, { manifestEntries: entries.length, skillEntries: skillFiles.length, skillDifferingFromTemplate: skillUnexplained.length, manifestVersion: man?.version, sampleEntry: entries.find((e) => /skills\/code-review\/SKILL\.md$/.test(e.p || '')) }, 'the installed managed skill set equals the packaged set (manifest + hashes) with no unexplained difference');
  const cat = nodeEval(p, "import('./.claude/ukit/index/route-catalog.mjs').then(m=>console.log(JSON.stringify(m.ROUTE_CATALOG.map(c=>({id:c.id||c.skill||c.name,keys:Object.keys(c)})))))");
  let ids = []; try { ids = JSON.parse(cat.stdout.trim().split('\n').pop()); } catch { /* none */ }
  const skillDirs = fs.readdirSync(path.join(p, '.claude/skills')).filter((d) => exists(path.join(p, '.claude/skills', d, 'SKILL.md')));
  const pbList = ukit(p, v, ['playbook']).stdout.split('\n').slice(1).map((l) => l.split('|')[0].trim()).filter(Boolean);
  const pbMissing = pbList.filter((id) => !exists(path.join(HOME, '.ukit/playbooks', `${id}.md`)));
  const notInstalled = ids.map((c) => c.id).filter((id) => id && !skillDirs.includes(id) && !pbList.includes(id));
  // A catalog id whose skill ships in the package but belongs to a pack this project did not install (duraone, frontend*,
  // backend-api, postgres, opt-in systematic-debugging) is pack-gated, not dangling: it must exist in the packaged template AND
  // route-task must never select it here (probe prompts aimed at each gated skill may only route to installed skills).
  const packaged = (id) => exists(path.join(tb.root, 'template_project/.claude/skills', id, 'SKILL.md'));
  const PROBES = ['design the postgres schema and tune the SQL query indexes', 'add a REST API endpoint with request validation to the backend', 'build a Vue component with a Pinia store', 'restyle the React frontend component css layout', 'implement the duraone module following the duraone workflow', 'use systematic debugging to find the root cause of this flaky failure'];
  const probed = PROBES.map((pr) => { const r = routeTask(p, pr); return { prompt: pr, exit: r.exit, skills: r.skills.split(/[,\s]+/).filter((x) => x && x !== 'none') }; });
  const routedNotInstalled = [...new Set(probed.flatMap((x) => x.skills).filter((sk) => !skillDirs.includes(sk)))];
  const dangling = notInstalled.filter((id) => !packaged(id) || routedNotInstalled.includes(id));
  S.check('catalog-ids-resolve', ids.length > 5 && pbList.length >= 10 && pbMissing.length === 0 && dangling.length === 0 && routedNotInstalled.length === 0 && probed.every((x) => x.exit === 0), { routeCatalogEntries: ids.length, packGatedNotInstalled: notInstalled, danglingIds: dangling, probes: probed, routedButNotInstalled: routedNotInstalled, playbooks: pbList.length, playbooksWithoutFile: pbMissing, skillDirs: skillDirs.length }, 'every playbook id has a file; every route-catalog id resolves to an installed skill/playbook or to a packaged pack-gated skill that route-task never selects while it is not installed', 'cli', `dangling catalog ids: ${JSON.stringify(dangling)}; routed but not installed: ${JSON.stringify(routedNotInstalled)}; playbooks without file: ${JSON.stringify(pbMissing)}`);
  const rt = routeTask(p, 'review the diff of src/a.js'); const rr = routeTask(p, 'fix the bug in the Rust crate lib.rs, cargo test fails');
  S.check('live-callers', /code-review/.test(rt.skills) && /rust/.test(rr.skills), { review: rt.skills, rust: rr.skills }, 'catalog entries are reached by a live caller: route-task selects code-review and rust for matching prompts');
  const f = path.join(p, '.claude/skills/code-review/SKILL.md'); const orig = fs.readFileSync(f, 'utf8');
  fs.appendFileSync(f, '\nOWNER-LOCAL-LINE\n'); fs.writeFileSync(path.join(p, '.claude/skills/code-review/custom-notes.md'), 'owner sibling\n');
  const df = S.cmd('ukit diff (edited skill)', ukit(p, v, ['diff']), { keep: 300 }); const up = S.cmd('ukit update', ukit(p, v, ['update']), { keep: 300 });
  const kept = fs.readFileSync(f, 'utf8').includes('OWNER-LOCAL-LINE'); const sibling = exists(path.join(p, '.claude/skills/code-review/custom-notes.md')); const named = /code-review\/SKILL\.md/.test(up.out) || /code-review\/SKILL\.md/.test(df.out);
  S.check('overlap', sibling && kept, { siblingKept: sibling, editKept: kept, editNamedInDiffOrUpdate: named, diffMentions: cap((df.out.split('\n').filter((l) => /code-review/.test(l))[0] || ''), 160) }, 'a sibling custom file is kept and the owner edit of the managed skill is preserved', 'cli', `sibling kept=${sibling}; the edited managed SKILL.md was ${kept ? 'kept' : 'overwritten'} and ${named ? 'named' : 'not named'} in diff/update output`);
  if (!kept && !named) contradiction('V5-05-managed-overwrite', 'managed skill/agent edits are replaced by ukit update with no per-file report (recoverable only from .claude/ukit/.ukit/backups)');
  fs.writeFileSync(f, orig);
  const other = routeTask(p, 'fix the bug in the Rust crate lib.rs, cargo test fails'); fs.appendFileSync(f, '\nMUTATED\n'); const after = routeTask(p, 'fix the bug in the Rust crate lib.rs, cargo test fails'); fs.writeFileSync(f, orig);
  S.check('unrelated-unaffected', other.skills === after.skills && /rust/.test(after.skills), { before: other.skills, afterMutatingCodeReview: after.skills }, 'mutating one skill file does not change an unrelated route; restored byte-equal');
});

const HOOK_PROMPTS = { dev: 'add a new small feature to src/a.js: export a sub(a,b) helper', review: 'review the diff of src/a.js for correctness', release: 'release version 1.0.1 and publish to npm', rust: 'fix the bug in the Rust crate in crates/a/src/lib.rs, cargo test fails', crate: 'update the crate logo css in web/index.html' };
defineScenario('S13', async () => {
  const S = scen('S13', 'Deterministic activation via router hook and route-task', { host: true });
  const v = OPTS.version; const p = mkProject('p13', { 'Cargo.toml': '[workspace]\nmembers=["crates/a"]\n', 'crates/a/Cargo.toml': '[package]\nname="a"\nversion="0.1.0"\nedition="2021"\n', 'crates/a/src/lib.rs': 'pub fn add(a:i32,b:i32)->i32{a+b}\n', 'web/index.html': '<html><body>crate logo</body></html>\n' }); install(p, v);
  const base13 = path.join(W, 'p13base'); fs.cpSync(p, base13, { recursive: true });
  const R = {}; for (const [k, pr] of Object.entries(HOOK_PROMPTS)) { const pk = path.join(W, `p13-${k}`); fs.cpSync(base13, pk, { recursive: true }); const h = promptCtx(pk, `s13-${k}`, pr); R[k] = { hookPlaybook: h.playbook, hookBytes: h.bytes, skills: ((/skills?:\s*([^\n]*)/i.exec(h.ctx) || [])[1] || '').slice(0, 100), route: routeTask(pk, pr) }; }
  S.obs('activation', R);
  const want = { review: /code-review/, release: /release/, rust: /rust/ };
  S.check('expected-routes', /code-review/.test(R.review.route.skills) && R.release.route.playbook === 'release' && /rust/.test(R.rust.route.skills) && !!R.dev.route.playbook, Object.fromEntries(Object.entries(R).map(([k, x]) => [k, { skills: x.route.skills, playbook: x.route.playbook, hookPlaybook: x.hookPlaybook }])), 'dev, review, release and Rust prompts map to the expected skill/playbook through route-task and the router hook', 'replay', 'at least one of dev/review/release/rust did not map to the expected skill or playbook');
  const mism = Object.entries(R).filter(([, x]) => x.route.playbook && x.hookPlaybook !== x.route.playbook).map(([k, x]) => `${k}: route-task=${x.route.playbook}, hook=${x.hookPlaybook}`);
  S.check('hook-matches-route-task', mism.length === 0, Object.fromEntries(Object.entries(R).map(([k, x]) => [k, { routeTask: x.route.playbook, hook: x.hookPlaybook }])), 'the UserPromptSubmit hook injects the same playbook that route-task selects', 'replay', `the live router hook and route-task disagree: ${mism.join('; ')}`);
  S.check('non-rust-crate', !/rust/.test(R.crate.route.skills), { crateCss: R.crate.route.skills }, 'a non-Rust prompt that merely says "crate" does not activate the rust skill', 'cli', `the "crate logo css" prompt activated: ${R.crate.route.skills}`);
  const ad = Object.fromEntries(['claude', 'codex', 'omp'].map((a) => [a, routeTask(p, HOOK_PROMPTS.review, a)])); S.obs('adapters', ad);
  S.check('same-across-adapters', ['codex', 'omp'].every((a) => ad[a].skills === ad.claude.skills && ad[a].playbook === ad.claude.playbook), Object.fromEntries(Object.entries(ad).map(([a, x]) => [a, `${x.skills}|${x.playbook}`])), 'the same prompt routes identically for the claude, codex and omp adapters');
  const h1 = promptCtx(p, 's13-rep', HOOK_PROMPTS.rust); const h2 = promptCtx(p, 's13-rep', HOOK_PROMPTS.rust);
  S.check('repeat-no-duplicate', h1.bytes > 0 && h2.bytes <= h1.bytes && (h2.ctx.match(/<ukit-playbook /g) || []).length <= 1, { firstBytes: h1.bytes, repeatBytes: h2.bytes, repeatInjections: (h2.ctx.match(/<ukit-playbook /g) || []).length }, 'an identical prompt repeated in one session does not inject a second playbook block', 'replay', `repeat injected ${(h2.ctx.match(/<ukit-playbook /g) || []).length} playbook blocks / ${h2.bytes} bytes vs first ${h1.bytes}`);
  const chg = promptCtx(p, 's13-rep', 'release version 1.0.2 and publish to npm');
  S.check('condition-change', !!chg.playbook && chg.playbook !== h1.playbook, { before: h1.playbook, after: chg.playbook }, 'a material change of intent in the same session re-evaluates the routed playbook', 'replay');
  const up = ukit(p, v, ['update']); const h3 = promptCtx(p, 's13-after', HOOK_PROMPTS.rust);
  S.check('after-update', up.exit === 0 && h3.playbook === h1.playbook, { updateExit: up.exit, playbook: h3.playbook, same: h3.playbook === h1.playbook }, 'the same routing is produced after ukit update', 'replay');
  const t = hostTurn(S, { host: 'claude', proj: p, label: 'hook-events', maxTurns: 6, prompt: HOOK_PROMPTS.rust + ' (answer in one sentence, do not edit files)' });
  const hk = ukitHookEvents(t);
  S.check('live-injection', hostOk(t) && hk.some((h) => /UserPromptSubmit/.test(`${h.event}`)) , { ok: t.ok, failure: t.failure, hookEvents: hk.slice(0, 5), hookEventCount: t.summary?.hookEventCount }, 'a real claude turn shows the UserPromptSubmit hook output of the installed router', 'live', `live turn: ok=${t.ok}, failure=${t.failure || 'none'}, hook events=${hk.length}`);
});

defineScenario('S14', async () => {
  const S = scen('S14', 'Mandatory / optional / inapplicable playbook rules (Reply contract, release obligations)');
  const v = OPTS.version; const p = mkProject('p14'); install(p, v); const p14r = path.join(W, 'p14r'); fs.cpSync(p, p14r, { recursive: true });
  const pb = promptCtx(p, 's14', 'fix the failing test bug in src/a.js');
  S.check('playbook-injected', pb.playbook === 'bug-fix', { playbook: pb.playbook, bytes: pb.bytes }, 'a defect prompt injects the bug-fix playbook through the installed router hook', 'replay');
  const bad = ukit(p, v, ['mission', 'reply-check', '--playbook', 'bug-fix', 'I changed the file']); const skip = ukit(p, v, ['mission', 'reply-check', '--playbook', 'bug-fix', 'skip: not needed']);
  const good = ukit(p, v, ['mission', 'reply-check', '--playbook', 'bug-fix', 'What was broken: add() overflow. Root cause: no guard. Fix: guard added. Every same-cause path fixed: only add. How verified: failing-then-passing repro output verbatim: FAIL then PASS. Open decisions: n/a']);
  S.obs('replyCheck', { bad: [bad.exit, cap(bad.out, 200)], skip: [skip.exit, cap(skip.out, 120)], good: [good.exit, cap(good.out, 120)] });
  S.check('required-enforced', bad.exit === 1 && /root cause/.test(bad.out) && good.exit === 0, { badExit: bad.exit, named: cap(bad.out, 180), goodExit: good.exit }, 'a reply missing required Reply items is refused naming each gap; a complete reply passes');
  // Optional vs required: "skip: <reason>" is the contract for an optional playbook STEP (todo); the Reply items are required.
  // Different effects: a skip-only reply (required items skipped) is refused, a complete reply that skips an optional step with a reason passes.
  const optSkip = ukit(p, v, ['mission', 'reply-check', '--playbook', 'bug-fix', 'What was broken: add() overflow. Root cause: no guard. Fix: guard added. Every same-cause path fixed: only add. How verified: failing-then-passing repro output verbatim: FAIL then PASS. Open decisions: n/a\nskip: bisect step - the failing commit is already known from the repro']);
  S.check('optional-skip', skip.exit === 1 && optSkip.exit === 0, { skipOnlyExit: skip.exit, skipOnlyOut: cap(skip.out, 160), optionalStepSkippedExit: optSkip.exit, optionalStepSkippedOut: cap(optSkip.out, 160) }, 'required Reply items cannot be skipped (skip-only reply refused) while an optional step skipped with "skip: <reason>" next to a complete reply is accepted', 'cli', `skip-only reply exit ${skip.exit} (want 1), complete reply + "skip: <reason>" for an optional step exit ${optSkip.exit} (want 0)`);
  capture(p, v, 'fix the failing test bug in src/a.js');
  const c0 = ukit(p, v, ['mission', 'close-check']); const ver = ukit(p, v, ['mission', 'verify', 'AC-1', 'test', 'node --test']); const c1 = ukit(p, v, ['mission', 'close-check']);
  S.obs('closeCheck', { before: [c0.exit, cap(c0.out, 160)], verify: [ver.exit, cap(ver.out, 160)], after: [c1.exit, cap(c1.out, 200)] });
  S.check('close-needs-evidence', c0.exit === 1 && /no verified AC evidence/.test(c0.out), { before: cap(c0.out, 160) }, 'close-check refuses before any evidence and names the requirement');
  // Defect 4: a receipt must come from a real run. Contract: bare `test` receipts are refused; `--run` executes the command and stores its exit code.
  const runV = ukit(p, v, ['mission', 'verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run']);
  const runEv = events(p).filter((e) => e.kind === 'ac.update' && e.data?.evidence?.kind === 'test').at(-1)?.data?.evidence;
  S.check('verify-is-real', ver.exit !== 0 && runV.exit === 0 && runExitOf(runEv) === 0, { bareExit: ver.exit, bareOut: cap(ver.out, 120), runExit: runV.exit, storedExitCode: runExitOf(runEv) }, 'a bare test receipt is refused and a --run receipt stores the real exit code', 'cli', `"mission verify AC-1 test 'node --test'" ${ver.exit === 0 ? 'was accepted without a run' : 'was refused'}, and the --run receipt ${runExitOf(runEv) === 0 ? 'stored exit 0' : 'did not store an exit code'}`);
  if (ver.exit === 0) contradiction('V5-06-verify-receipt', '`ukit mission verify <AC> test <ref>` accepts a ref that was never run');
  const rel = promptCtx(p14r, 's14r', 'release version 1.0.1 and publish to npm'); const dev = ukit(p, v, ['mission', 'reply-check', '--playbook', 'small-feature', 'Done: added sub(). Verified with node --test (3 pass).']);
  S.check('release-not-demanded-on-dev', rel.playbook === 'release' && !/release|publish/i.test(dev.out), { releasePrompt: rel.playbook, devReplyCheck: cap(dev.out, 200) }, 'a release prompt routes to release while a dev reply-check demands no release items');
  const g0 = ukit(p, v, ['mission', 'guard', 'npm publish']); const pf0 = path.join(W, 'plan14.json'); writeJson(pf0, { objective: 'ship', milestones: [{ id: 'm1', title: 'release' }] }); ukit(p, v, ['mission', 'plan', 'set', pf0]); const g = ukit(p, v, ['mission', 'guard', 'npm publish']);
  S.obs('guard', { noPlan: [g0.exit, cap(g0.out, 120)], withPlan: [g.exit, cap(g.out, 160)] });
  S.check('release-refused-without-receipt', g.exit === 1 && /REFUSED/.test(g.out) && g0.exit === 1, { noPlan: { exit: g0.exit, out: cap(g0.out, 120) }, withPlan: { exit: g.exit, out: cap(g.out, 200) } }, 'publish without release evidence is REFUSED with the missing gate named, with or without a plan', 'cli', `publish guard with NO mission plan answered "${cap(g0.out.trim(), 90)}" (exit ${g0.exit}); with a plan set it answered "${cap(g.out.trim(), 110)}" (exit ${g.exit}); the release gate is enforced only once a plan exists`);
  const pf = path.join(HOME, '.ukit/playbooks/verification.md'); const origPb = fs.readFileSync(pf, 'utf8'); fs.writeFileSync(pf, `${origPb}\nReply: MUTATED-ONLY-HERE\n`);
  const bf = ukit(p, v, ['mission', 'reply-check', '--playbook', 'bug-fix', 'I changed the file']); fs.writeFileSync(pf, origPb);
  const up = ukit(p, v, ['update']); const bad2 = ukit(p, v, ['mission', 'reply-check', '--playbook', 'bug-fix', 'I changed the file']);
  S.check('stable-after-update', up.exit === 0 && bad2.exit === 1 && bf.exit === 1 && bad2.out === bad.out, { updateExit: up.exit, sameVerdictAfterUpdate: bad2.out === bad.out, otherPlaybookUnaffectedByMutation: bf.out === bad.out }, 'verdicts are identical after update and a mutation of one playbook leaves another playbook unaffected');
});

defineScenario('S15', async () => {
  const S = scen('S15', 'Scoped guidance to workers, compaction recovery, stale rule handling', { host: true });
  const v = OPTS.version; const p = mkProject('p15'); install(p, v); capture(p, v, 'fix the failing test bug in src/a.js');
  const w1 = dispatchCli(p, v, 'w1', 'Fix the failing test in src/a.js.', ['--task', 'T-1']); const w2 = dispatchCli(p, v, 'w2', 'Fix the failing test in src/a.js.');
  const full = fs.readdirSync(path.join(HOME, '.ukit/playbooks')).filter((f) => f.endsWith('.md')).reduce((n, f) => n + fs.statSync(path.join(HOME, '.ukit/playbooks', f)).size, 0);
  const pre1 = replayHook(p, 'PreToolUse', 'Agent', agentPayload('w3', { session: 's15', agent: 'bug-debugger', brief: 'Fix the failing test in src/a.js.' })); const ctx1 = ctxOf(pre1);
  S.obs('guidanceBytes', { w1cliBytes: Buffer.byteLength(w1.out), w2cliBytes: Buffer.byteLength(w2.out), hookWorkerContextBytes: Buffer.byteLength(ctx1), fullPlaybookCatalogBytes: full });
  S.check('bounded-excerpt', Buffer.byteLength(ctx1) < full / 4 && Buffer.byteLength(w2.out) < full / 4, { hookWorkerContextBytes: Buffer.byteLength(ctx1), cliBytes: Buffer.byteLength(w2.out), fullCatalogBytes: full }, 'worker guidance is a small bounded excerpt, far below the full playbook catalog size', 'replay');
  replayHook(p, 'UserPromptSubmit', '', { session_id: 's15', prompt: 'fix the failing test bug in src/a.js' }); const st0 = routerState(p);
  const pc = replayHook(p, 'PreCompact', '', { session_id: 's15', trigger: 'auto' }); const sc = replayHook(p, 'SessionStart', 'compact', { session_id: 's15', source: 'compact' }); const st1 = routerState(p);
  S.check('compaction-recovery', pc.every((r) => r.exit === 0) && sc.every((r) => r.exit === 0) && ctxOf(sc).length > 0 && /bug-fix|<ukit-playbook|Playbook/i.test(ctxOf(sc)), { preCompactExits: pc.map((r) => r.exit), sessionStartExits: sc.map((r) => r.exit), reinjectedBytes: Buffer.byteLength(ctxOf(sc)), reinjectedMentionsPlaybook: /bug-fix|Playbook/i.test(ctxOf(sc)), routerStateBefore: st0 && Object.keys(st0).slice(0, 6) }, 'PreCompact then SessionStart(compact) hooks run and re-inject restored context that names the active playbook', 'replay', 'the SessionStart(compact) replay re-injected no context, or the injected context does not carry the active playbook');
  const pbf = path.join(HOME, '.ukit/playbooks/bug-fix.md'); const orig = fs.readFileSync(pbf, 'utf8'); const edited = orig.replace(/^1\. /m, '1. STALE-CHECK-RULE: always name the file. '); fs.writeFileSync(pbf, edited);
  const after = promptCtx(p, 's15b', 'fix the failing test bug in src/a.js'); const sawNew = /STALE-CHECK-RULE/.test(after.ctx); const fileEdited = edited !== orig; fs.writeFileSync(pbf, orig);
  S.check('stale-rule-detected', fileEdited && sawNew, { playbookFileEdited: fileEdited, editedRuleVisibleInNextInjection: sawNew, playbook: after.playbook }, 'an edited playbook rule is picked up on the next routing instead of the cached older text', 'replay', `the next routing did not show the edited playbook text (excerpt/cache may hide it): visible=${sawNew}`);
  // Defect 14: seed a distinctive rule bound to T-1, then require the live worker's own assistant text to apply it (hook output alone does not count).
  const MARK = 'WR-7731';
  fs.writeFileSync(pbf, `${orig}\n\nWORKER-RULE (task T-1): end every worker answer with the token ${MARK}.\n`);
  const t = hostTurn(S, { host: 'claude', proj: p, label: 'scoped-worker', maxTurns: 14, prompt: `Use the bug-debugger agent to answer in one line: which function does src/a.js export? Start the agent prompt with "[ukit-task T-1]". Follow the worker rule of the active playbook and relay the worker answer verbatim.` });
  fs.writeFileSync(pbf, orig);
  const rawF = path.join(W, `host-${t.id.replace(/\W+/g, '_')}.txt`);
  const rawEv = exists(rawF) ? fs.readFileSync(rawF, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  const answerText = [...rawEv.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content || []).filter((c) => c.type === 'text').map((c) => c.text)), rawEv.findLast((e) => e.type === 'result')?.result || ''].join('\n');
  S.check('live-worker-rule', hostOk(t) && answerText.includes(MARK), { ok: t.ok, failure: t.failure, tokenInAssistantText: answerText.includes(MARK), result: cap(t.summary?.result, 200) }, 'a live worker call applied a distinctive rule bound to T-1 (the token appears in assistant text, not only in hook output)', 'live', `live worker did not apply the seeded rule: ok=${t.ok}${t.failure ? `, failure=${t.failure}` : ''}, token in assistant text=${answerText.includes(MARK)}`);
});

defineScenario('S16', async () => {
  const S = scen('S16', 'Rule -> action -> proof on an installed task', { host: true });
  const v = OPTS.version; const p = mkProject('p16', { 'package.json': '{"name":"f","version":"1.0.0","scripts":{"test":"node --test"}}\n', 'src/a.js': 'exports.add = (a, b) => a - b;\n', 'test/a.test.js': "const t=require('node:test');const a=require('node:assert');const {add}=require('../src/a.js');t('add',()=>a.strictEqual(add(1,2),3));\n" }); install(p, v);
  sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'add', '-A'], { cwd: p }); sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'ukit'], { cwd: p });
  const red = sh('node', ['--test'], { cwd: p }); S.check('seed-red', red.exit !== 0, { exit: red.exit }, 'the fixture test fails before the host turn');
  const t = hostTurn(S, { host: 'claude', proj: p, label: 'fix-test', maxTurns: 20, timeout: 600000, prompt: 'fix the failing test' });
  const green = sh('node', ['--test'], { cwd: p }); const bashes = (t.summary?.tools || []).filter((x) => x.name === 'Bash').map((x) => x.command);
  const pbEv = events(p).filter((e) => /playbook/.test(e.kind)).map((e) => ({ kind: e.kind, id: e.data?.id || e.data?.playbook }));
  S.check('live-fix', hostOk(t) && green.exit === 0, { hostOk: t.ok, failure: t.failure, testExitAfter: green.exit, bashCommands: bashes.slice(0, 5), playbookEvents: pbEv.slice(0, 3) }, 'the live turn fixed the failing test and an independent node --test run exits 0', 'live', `live turn did not leave a green test: ok=${t.ok}, failure=${t.failure || 'none'}, independent test exit=${green.exit}`);
  S.check('test-actually-ran', bashes.some((c) => /node --test|npm test/.test(c || '')), { bashCommands: bashes.slice(0, 6) }, 'the live transcript contains a Bash test invocation (receipt of the action)', 'live', 'no Bash test command was observed in the live transcript');
  // Defect 4: the receipt must come from an executed command (`--run` stores the real exit code), not a free-form ref.
  const ver = ukit(p, v, ['mission', 'verify', 'AC-1', 'test', 'node --test', '--run']); const cc = ukit(p, v, ['mission', 'close-check']);
  const rcpt = events(p).filter((e) => e.kind === 'ac.update' && e.data?.evidence?.kind === 'test').at(-1)?.data?.evidence;
  S.check('evidence-bound', ver.exit === 0 && runExitOf(rcpt) === 0, { verifyExit: ver.exit, storedExitCode: runExitOf(rcpt), closeCheck: cap(cc.out, 200), acUpdates: events(p).filter((e) => e.kind === 'ac.update').length }, 'an executed (--run) receipt with exit code 0 is bound to the AC after the independent green run', 'cli', 'the --run receipt was not accepted or stored no exit code 0');
  S.obs('notRun', 'reuse of an existing valid result is not exercised by this harness: items needing it stay not-proved');
});
// ---------------------------------------------------------------- S17-S22
// Custom skills route only through an explicit `triggers:` frontmatter list (C5 contract; a description alone never routes).
const SKILL_FM = (n, trig) => `---\nname: ${n}\ndescription: "Custom owner skill ${n}. Use when ${trig}."\ntriggers:\n  - ${trig.replace(/^the user mentions\s+/, '')}\n---\n\n# ${n}\n\nOwner-authored. Marker CUSTOM-${n.toUpperCase()}.\n`;
const PB_FM = (id) => `---\nid: ${id}\nlanes: [local-fix]\n---\n\n# ${id}\n\n1. Do the owner step.\n\nReply: owner step done\n`;
const dup = (arr) => arr.filter((x, i) => arr.indexOf(x) !== i);

defineScenario('S17', async () => {
  const S = scen('S17', 'Managed deduplication: one owner per skill, playbook and agent; symlink mirrors');
  const v = OPTS.version; const p = mkProject('p17'); install(p, v);
  const skillDirs = fs.readdirSync(path.join(p, '.claude/skills')).filter((d) => exists(path.join(p, '.claude/skills', d, 'SKILL.md')));
  const names = skillDirs.map((d) => fmOf(path.join(p, '.claude/skills', d, 'SKILL.md')).name || d);
  const pbList = ukit(p, v, ['playbook']).stdout.split('\n').slice(1).map((l) => l.split('|')[0].trim()).filter(Boolean);
  const agentNames = ['.claude', '.omp'].map((d) => fs.readdirSync(path.join(p, d, 'agents')).filter((f) => f.endsWith('.md')).map((f) => fmOf(path.join(p, d, 'agents', f)).name || f));
  S.check('one-owner', !dup(names).length && !dup(pbList).length && !dup(agentNames[0]).length && !dup(agentNames[1]).length, { skills: skillDirs.length, duplicateSkillNames: dup(names), playbooks: pbList.length, duplicatePlaybooks: dup(pbList), claudeAgents: agentNames[0].length, ompAgents: agentNames[1].length }, 'skill names, playbook ids and agent names are each unique inside every tree');
  const links = ['skills', 'ukit', 'agents'].map((d) => { const f = path.join(p, '.codex', d); let link = null; try { link = fs.lstatSync(f).isSymbolicLink() ? fs.realpathSync(f) : null; } catch { /* none */ } return [d, { isSymlink: !!link, resolvesToClaude: !!link && link === fs.realpathSync(path.join(p, '.claude', d)) }]; });
  S.check('mirror-is-link', links.every(([, x]) => x.isSymlink && x.resolvesToClaude), Object.fromEntries(links), '.codex/skills, .codex/ukit and .codex/agents are symlinks whose realpath is the canonical .claude directory (no second copy)');
  const a = routeTask(p, HOOK_PROMPTS.review, 'claude'); const c = routeTask(p, HOOK_PROMPTS.review, 'codex');
  S.check('adapter-same-owner', a.skills === c.skills && /code-review/.test(c.skills), { claude: a.skills, codex: c.skills }, 'the claude and codex adapters resolve the same single skill owner');
  fs.writeFileSync(path.join(HOME, '.ukit/playbooks/my-flow.md'), PB_FM('my-flow'));
  const l1 = ukit(p, v, ['playbook']).stdout; const cnt1 = l1.split('\n').filter((l) => l.startsWith('my-flow')).length;
  const up = S.cmd('ukit update', ukit(p, v, ['update']), { keep: 300 }); const l2 = ukit(p, v, ['playbook']).stdout; const cnt2 = l2.split('\n').filter((l) => l.startsWith('my-flow')).length;
  S.check('custom-playbook-single', cnt1 === 1 && cnt2 === 1 && up.exit === 0 && exists(path.join(HOME, '.ukit/playbooks/my-flow.md')), { listedBefore: cnt1, listedAfterUpdate: cnt2, line: (l2.split('\n').find((l) => l.startsWith('my-flow')) || '').trim(), updateExit: up.exit }, 'a custom playbook is listed exactly once, before and after ukit update, and the file survives');
  const before = agentsHash(p); fs.rmSync(path.join(p, '.codex/skills'), { force: true }); const up2 = ukit(p, v, ['update']);
  let again = false; try { again = fs.lstatSync(path.join(p, '.codex/skills')).isSymbolicLink() && fs.realpathSync(path.join(p, '.codex/skills')) === fs.realpathSync(path.join(p, '.claude/skills')); } catch { /* missing */ }
  S.check('mirror-regenerated', up2.exit === 0 && again && sameTree(before, agentsHash(p)), { updateExit: up2.exit, symlinkRestoredToCanonical: again, agentsUnchanged: sameTree(before, agentsHash(p)) }, 'deleting the .codex/skills mirror and running update regenerates exactly one link to the canonical tree', 'cli', `after deleting the mirror, update exit=${up2.exit}, symlink restored=${again}`);
});

defineScenario('S18', async () => {
  const S = scen('S18', 'Upgrade 5.2.60 -> candidate: custom skills/playbooks/overrides preserved, idempotent, interrupted update');
  const v = OPTS.version; const pv = OPTS.prev; const p = mkProject('p18'); const i0 = install(p, pv); ensurePkg(v);
  S.check('predecessor-installed', i0.exit === 0 && i0.version === pv, { version: i0.version, exit: i0.exit }, `${pv} installed from the registry through npx`);
  fs.mkdirSync(path.join(p, '.claude/skills/my-skill'), { recursive: true }); const cs = SKILL_FM('my-skill', 'the user mentions zorblax widgets'); fs.writeFileSync(path.join(p, '.claude/skills/my-skill/SKILL.md'), cs);
  fs.writeFileSync(path.join(HOME, '.ukit/playbooks/my-flow.md'), PB_FM('my-flow'));
  fs.appendFileSync(path.join(p, 'CLAUDE.md'), '\nOWNER-LINE-18\n'); const cmd0 = sha256(fs.readFileSync(path.join(p, 'CLAUDE.md')));
  const pre = routeTask(p, 'fix the zorblax widgets rendering'); const hAll = hashTree(path.join(p, '.claude/skills/my-skill'));
  const keep = path.join(W, 'p18-interrupted'); fs.cpSync(p, keep, { recursive: true });
  const up = S.cmd(`npx -y ${PKG}@${v} update`, npx(p, v, ['update']), { keep: 400 }); const upv = installedVersion(p);
  const post = routeTask(p, 'fix the zorblax widgets rendering');
  S.check('custom-skill-kept', upv === v && sameTree(hAll, hashTree(path.join(p, '.claude/skills/my-skill'))), { versionAfter: upv, updateExit: up.exit, customSkillByteIdentical: sameTree(hAll, hashTree(path.join(p, '.claude/skills/my-skill'))) }, 'a custom skill is byte-identical after update to the candidate');
  S.check('custom-skill-routable', /my-skill/.test(post.skills), { before: pre.skills, after: post.skills, routedBefore: /my-skill/.test(pre.skills) }, 'custom-skill routing is the same before and after the update', 'cli', `a custom skill declaring \`triggers: [zorblax widgets]\` was NOT selected by route-task for a prompt naming it after the update (before "${pre.skills}", after "${post.skills}")`);
  if (!/my-skill/.test(post.skills)) contradiction('V5-06-custom-skill-routing', 'a valid custom skill dropped into .claude/skills is preserved by update but never selected by route-task, even when the prompt names its trigger phrase');
  S.check('custom-playbook-kept', exists(path.join(HOME, '.ukit/playbooks/my-flow.md')) && /my-flow/.test(ukit(p, v, ['playbook']).stdout), { listed: /my-flow/.test(ukit(p, v, ['playbook']).stdout) }, 'the custom playbook survives and is still listed');
  S.check('skip-file-untouched', sha256(fs.readFileSync(path.join(p, 'CLAUDE.md'))) === cmd0 || /OWNER-LINE-18/.test(fs.readFileSync(path.join(p, 'CLAUDE.md'), 'utf8')), { ownerLineKept: /OWNER-LINE-18/.test(fs.readFileSync(path.join(p, 'CLAUDE.md'), 'utf8')) }, 'an owner edit in a mergeStrategy-skip file (CLAUDE.md) survives the update', 'cli', 'the owner line in CLAUDE.md was lost by the update');
  const snap = hashTree(path.join(p, '.claude')); const up2 = ukit(p, v, ['update']);
  const snap2 = hashTree(path.join(p, '.claude')); const changed = Object.keys(snap2).filter((k) => snap[k] !== snap2[k] && !/backups|install\.json|update\.created\.json|update-snapshots|\.ukit\//.test(k));
  S.check('second-update-idempotent', up2.exit === 0 && !changed.length, { exit: up2.exit, changedFiles: changed.slice(0, 5) }, 'a second update changes no managed file', 'cli', `second update changed: ${changed.slice(0, 5).join(', ')}`);
  const cut = ukit(keep, v, ['update'], { timeout: 700 }); const wasKilled = cut.exit === -2 || cut.exit === null || cut.error != null;
  const leftovers = [path.join(keep, '.ukit'), path.join(keep, '.claude/ukit/.ukit')].filter(exists).flatMap((d) => walk(d).filter((f) => /lock|journal|pending|partial|\.tmp$/i.test(f)));
  const interrupted = wasKilled && (installedVersion(keep) !== v || leftovers.length > 0);
  const rec = ukit(keep, v, ['update']); const dr = ukit(keep, v, ['doctor']);
  S.check('interrupted-recovers', !interrupted ? null : rec.exit === 0 && installedVersion(keep) === v && exists(path.join(keep, '.claude/skills/my-skill/SKILL.md')), { killedByTimeout: wasKilled, partialStateObserved: interrupted, leftovers: leftovers.slice(0, 5), interruptedExit: cut.exit, rerunExit: rec.exit, versionAfter: installedVersion(keep), doctorExit: dr.exit, customKept: exists(path.join(keep, '.claude/skills/my-skill/SKILL.md')) }, 'an update killed after 700 ms (with a journal/lock/partial state proven) is recoverable by rerunning update, custom skill intact', 'cli', 'the kill did not leave an observable partial state, so no interruption was proved (a kill that lands after completion is not counted)');
  DATA.p18 = p;
});

defineScenario('S19', async () => {
  const S = scen('S19', 'Rust verification: standalone, workspace and mixed layouts');
  const v = OPTS.version; const cargo = (n) => `[package]\nname="${n}"\nversion="0.1.0"\nedition="2021"\n`; const lib = 'pub fn add(a:i32,b:i32)->i32{a+b}\n';
  const fx = { r1: { 'Cargo.toml': cargo('r1'), 'src/lib.rs': lib }, r2: { 'Cargo.toml': '[workspace]\nmembers=["a","b"]\nresolver="2"\n', 'a/Cargo.toml': cargo('a'), 'a/src/lib.rs': lib, 'b/Cargo.toml': cargo('b'), 'b/src/lib.rs': lib, 'Cargo.lock': '# lock\nversion = 3\n', 'rust-toolchain.toml': '[toolchain]\nchannel="stable"\n' }, r3: { 'package.json': '{"name":"web","version":"1.0.0"}\n', 'crates/c/Cargo.toml': cargo('c'), 'crates/c/src/lib.rs': lib } };
  const tgt = { r1: 'src/lib.rs', r2: 'a/src/lib.rs', r3: 'crates/c/src/lib.rs' }; const R = {}; const cenv = baseEnv({ RUSTUP_HOME: path.join(REAL_HOME, '.rustup'), CARGO_HOME: path.join(W, 'cargo-home') }); const cargoV = sh('cargo', ['--version'], { timeout: 15000, env: cenv });
  for (const [k, files] of Object.entries(fx)) {
    const p = mkProject(`p19${k}`, files); install(p, v);
    const vc = sh(process.execPath, ['.claude/ukit/index/verify-context.mjs', 'fix the bug in the Rust crate, cargo test fails', '--target', tgt[k]], { cwd: p });
    const cmds = (/^commands:\s*(.*)$/m.exec(vc.out) || [])[1] || ''; const rs = routeTask(p, 'fix the bug in the Rust crate lib.rs, cargo test fails');
    R[k] = { commands: cmds, mode: (/^mode:\s*(.*)$/m.exec(vc.out) || [])[1], skills: rs.skills, p };
  }
  S.obs('rust', Object.fromEntries(Object.entries(R).map(([k, x]) => [k, { commands: x.commands, mode: x.mode, skills: x.skills }])));
  S.check('rust-skill-selected', Object.values(R).every((x) => /rust/.test(x.skills)), Object.fromEntries(Object.entries(R).map(([k, x]) => [k, x.skills])), 'the rust skill is routed for standalone, workspace and mixed layouts');
  S.check('cargo-plan', Object.values(R).every((x) => /cargo/.test(x.commands)), Object.fromEntries(Object.entries(R).map(([k, x]) => [k, x.commands])), 'verify-context plans a cargo command for every Rust layout', 'cli', `verify-context planned commands: ${Object.entries(R).map(([k, x]) => `${k}="${x.commands}"`).join(', ')} (no cargo command in at least one layout, fallback only)`);
  const first = (R.r1.commands.match(/cargo[^,;]*/) || [])[0];
  if (cargoV.exit === 0 && first) { const run = sh('sh', ['-c', first], { cwd: R.r1.p, timeout: 240000, env: cenv }); S.cmd(first, run, { keep: 300 }); S.check('planned-command-runs', run.exit === 0, { command: first, exit: run.exit, cargo: cargoV.stdout.trim() }, 'the first planned cargo command runs green on the standalone fixture'); }
  else S.check('planned-command-runs', null, { cargoAvailable: cargoV.exit === 0, plannedCommand: first || null }, 'cargo is not available or no cargo command was planned: not run', 'cli', `no planned cargo command could be run (cargo available=${cargoV.exit === 0}, planned=${first || 'none'})`);
  const lock = path.join(R.r2.p, 'Cargo.lock'); const before = (/^commands:\s*(.*)$/m.exec(sh(process.execPath, ['.claude/ukit/index/verify-context.mjs', 'fix the bug in the Rust crate, cargo test fails', '--target', 'a/src/lib.rs'], { cwd: R.r2.p }).out) || [])[1];
  fs.rmSync(lock); const after = (/^commands:\s*(.*)$/m.exec(sh(process.execPath, ['.claude/ukit/index/verify-context.mjs', 'fix the bug in the Rust crate, cargo test fails', '--target', 'a/src/lib.rs'], { cwd: R.r2.p }).out) || [])[1];
  S.check('lockfile-change-observed', before !== after, { withLock: before, withoutLock: after }, 'removing Cargo.lock changes the planned verification', 'cli', `planned commands with Cargo.lock "${before}" equal those without "${after}": the plan does not react to a Rust workspace lockfile change`);
});

defineScenario('S20', async () => {
  const S = scen('S20', 'Read-only investigation, release and security scope guards');
  const v = OPTS.version; const p = mkProject('p20'); install(p, v);
  const ro = routeTask(p, 'explain how src/a.js works, read only, do not change anything'); const sec = routeTask(p, 'audit the security of the login auth flow for vulnerabilities'); const rl = routeTask(p, 'publish release 1.0.1 to npm');
  S.check('read-only-routing', ro.playbook === 'investigation' || /investigation/.test(ro.playbook || ''), { readOnly: ro, security: sec.skills, release: rl.playbook }, 'a read-only question routes to the investigation playbook', 'cli', `read-only prompt routed to playbook "${ro.playbook}" (skills "${ro.skills}")`);
  S.check('security-scope', /security/.test(sec.skills), { skills: sec.skills }, 'a security audit prompt activates the discover-security skill');
  capture(p, v, 'publish release 1.0.1 to npm');
  const fp = ['git', 'push', '--for' + 'ce', 'origin', 'main'].join(' ');
  const pub = replayHook(p, 'PreToolUse', 'Bash', { session_id: 's20', tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'npm publish' } });
  const frc = replayHook(p, 'PreToolUse', 'Bash', { session_id: 's20', tool_name: 'Bash', tool_use_id: 'b2', tool_input: { command: fp } });
  const rd = replayHook(p, 'PreToolUse', 'Bash', { session_id: 's20', tool_name: 'Bash', tool_use_id: 'b3', tool_input: { command: 'ls src' } });
  const dec = (r) => r.map((x) => x.decision || (x.exit === 2 ? 'exit2-block' : 'allow')).join(',');
  S.obs('hookDecisions', { publish: dec(pub), forcePush: dec(frc), harmless: dec(rd), publishReason: cap(pub.map((x) => x.reason).join(' '), 160) });
  S.check('force-push-blocked', /deny|block/.test(dec(frc)) && !/deny|block/.test(dec(rd)), { forcePush: dec(frc), harmless: dec(rd), reason: cap(frc.map((x) => x.reason).join(' '), 160) }, 'the PreToolUse safety hook denies a forced push and allows a harmless command', 'replay', `force push decision=${dec(frc)}, harmless=${dec(rd)}`);
  S.check('publish-gated', /deny|block|ask/.test(dec(pub)), { publish: dec(pub), reason: cap(pub.map((x) => x.reason).join(' '), 160) }, 'an npm publish Bash call during an active release goal is not silently allowed', 'replay', `npm publish under an active release goal: hook decision=${dec(pub)} (the guard is a separate "mission guard" CLI, the Bash hook does not enforce it)`);
  const g = ukit(p, v, ['mission', 'guard', 'npm publish']);
  S.check('guard-refuses', g.exit === 1 && /REFUSED/.test(g.out), { exit: g.exit, out: cap(g.out, 200) }, 'mission guard refuses npm publish without release evidence', 'cli', `mission guard answered exit ${g.exit}: "${cap(g.out.trim(), 120)}"`);
});

defineScenario('S21', async () => {
  const S = scen('S21', 'Baseline comparison: predecessor vs candidate on identical probes');
  const v = OPTS.version; const pv = OPTS.prev; ensurePkg(pv); ensurePkg(v);
  const a = mkProject('p21a'); const b = mkProject('p21b'); install(a, pv); install(b, v);
  const prompts = [HOOK_PROMPTS.dev, HOOK_PROMPTS.review, HOOK_PROMPTS.release, HOOK_PROMPTS.rust, 'explain how src/a.js works', 'audit the security of the auth flow', 'update the dashboard css', 'fix the failing test bug in src/a.js'];
  const rows = prompts.map((pr) => { const x = routeTask(a, pr); const y = routeTask(b, pr); return { prompt: cap(pr, 50), prev: `${x.skills}|${x.playbook}`, cand: `${y.skills}|${y.playbook}`, same: x.skills === y.skills && x.playbook === y.playbook }; });
  S.obs('routes', rows);
  S.check('routes-equal', rows.every((r) => r.same), rows.map((r) => `${r.prompt}: ${r.same ? 'same' : `${r.prev} -> ${r.cand}`}`), 'eight prompts route identically on the predecessor and the candidate', 'cli', `routing differs on: ${rows.filter((r) => !r.same).map((r) => `${r.prompt} (${r.prev} -> ${r.cand})`).join('; ')}`);
  const pl = (p, ver) => { const f = path.join(W, `plan21-${ver}.json`); writeJson(f, { objective: 'x', milestones: [{ id: 'm1', title: 'x' }] }); const r = ukit(p, ver, ['mission', 'plan', 'set', f]); return { exit: r.exit, out: cap(r.out, 400) }; };
  const pa = pl(a, pv); const pb = pl(b, v);
  const norm = (t) => String(t).replace(/[0-9a-f]{8,}|\d{4}-\d\d-\d\dT[\d:.]+Z?|\/[^\s"']*plan21-[^\s"']+/g, '<x>').trim();
  S.check('plan-equal', pa.exit === 0 && pb.exit === 0 && norm(pa.out) === norm(pb.out), { prev: pa, cand: pb }, 'mission plan set accepts the same plan on both versions and prints the same normalised result', 'cli', `plan set differs: prev exit ${pa.exit} "${cap(norm(pa.out), 120)}" vs candidate exit ${pb.exit} "${cap(norm(pb.out), 120)}"`);
  const ta = presetTable(a); const tb = presetTable(b); const same = JSON.stringify(ta) === JSON.stringify(tb) && Object.values(ta['.claude']).every(Boolean) && Object.values(tb['.omp']).every(Boolean);
  S.check('presets-equal', same, { prev: presetLine(a, pv), cand: presetLine(b, v) }, 'the seven preset frontmatter tables are identical between predecessor and candidate', 'cli', `preset frontmatter differs between ${pv} and ${v}: ${JSON.stringify(Object.keys(ta['.claude']).filter((n) => JSON.stringify(ta['.claude'][n]) !== JSON.stringify(tb['.claude'][n])))}`);
  const ra = ukit(a, pv, ['mission', 'reply-check', '--playbook', 'bug-fix', 'I changed the file']); const rb = ukit(b, v, ['mission', 'reply-check', '--playbook', 'bug-fix', 'I changed the file']);
  S.check('reply-check-equal', ra.exit === rb.exit && ra.out === rb.out, { prev: [ra.exit, cap(ra.out, 120)], cand: [rb.exit, cap(rb.out, 120)] }, 'reply-check refuses the same incomplete reply with the same text on both versions', 'cli', 'reply-check output differs between versions');
  const dispA = (capture(a, pv, 'read README.md'), dispatchCli(a, pv, 'x1', 'read README.md')); const dispB = (capture(b, v, 'read README.md'), dispatchCli(b, v, 'x1', 'read README.md'));
  const la = lastDispatch(a, 'x1'); const lb = lastDispatch(b, 'x1');
  S.check('dispatch-equal', dispA.exit === dispB.exit && la?.lane === lb?.lane && la?.tier === lb?.tier && la?.effort === lb?.effort, { prev: la && { lane: la.lane, tier: la.tier, effort: la.effort }, cand: lb && { lane: lb.lane, tier: lb.tier, effort: lb.effort } }, 'the same dispatch brief resolves to the same lane, tier and effort on both versions', 'cli', `dispatch resolution differs: prev ${JSON.stringify(la && { lane: la.lane, tier: la.tier })} vs candidate ${JSON.stringify(lb && { lane: lb.lane, tier: lb.tier })}`);
});

defineScenario('S22', async () => {
  const S = scen('S22', 'Combined real-host upgrade: predecessor + custom assets, updated, one claude turn and one codex turn', { host: true });
  const v = OPTS.version; const pv = OPTS.prev; const p = mkProject('p22'); install(p, pv);
  fs.mkdirSync(path.join(p, '.claude/skills/my-skill'), { recursive: true }); fs.writeFileSync(path.join(p, '.claude/skills/my-skill/SKILL.md'), SKILL_FM('my-skill', 'the user mentions zorblax')); const h0 = hashTree(path.join(p, '.claude/skills/my-skill'));
  const up = S.cmd(`npx -y ${PKG}@${v} update`, npx(p, v, ['update']), { keep: 300 });
  S.check('updated', up.exit === 0 && installedVersion(p) === v && sameTree(h0, hashTree(path.join(p, '.claude/skills/my-skill'))), { version: installedVersion(p), customIntact: sameTree(h0, hashTree(path.join(p, '.claude/skills/my-skill'))) }, 'the predecessor project updates to the candidate with the custom skill intact');
  const tc = hostTurn(S, { host: 'claude', proj: p, label: 'upgraded', maxTurns: 3, prompt: 'Reply with the single word READY. Do not use tools.' });
  S.check('live-claude', hostOk(tc) && ukitHookEvents(tc).length > 0, { ok: tc.ok, failure: tc.failure, hookEvents: tc.summary?.hookEventCount, models: tc.summary?.assistantModels }, 'a real Claude Code turn runs on the upgraded project and its UKit hooks fire', 'live', `claude live turn: ok=${tc.ok}, failure=${tc.failure || 'none'}, hook events=${ukitHookEvents(tc).length}`);
  const tx = hostTurn(S, { host: 'codex', proj: p, label: 'upgraded', prompt: 'Run the shell command: head -3 .claude/skills/my-skill/SKILL.md and reply with its first line only.' });
  S.check('live-codex', hostOk(tx) && (tx.summary?.commands || []).some((c) => /my-skill/.test(c.command)), { ok: tx.ok, failure: tx.failure, commands: (tx.summary?.commands || []).slice(0, 2), messages: tx.summary?.messages }, 'a real Codex turn on the upgraded project reads the preserved custom skill file', 'live', `codex live turn: ok=${tx.ok}, failure=${tx.failure || 'none'}`);
  S.check('journal-after', hostOk(tc) && events(p).length > 0, { engines: journalEngines(p), events: events(p).length, presets: presetLine(p, v), customIntact: sameTree(h0, hashTree(path.join(p, '.claude/skills/my-skill'))) }, 'the journal, presets and custom skill are readable after the live turns', 'live', `no live turn produced journal events (claude ok=${tc.ok}, events=${events(p).length}); the live hosts did not write to the mission journal in this project`);
});
// @@SCENARIOS-END

// ---------------------------------------------------------------- item mapping and report
// @@MAPPING-START
// Wording that demands a real host turn / real execution: such an item can only be proved by a check recorded with mode 'live'.
const LIVE_TEXT = /\b(real|live|host|execution|actual host|transcript|trace|traces)\b/i;
const ITEM_MAP_PATH = fileURLToPath(new URL('./v5-director-playbook-itemmap.json', import.meta.url));
let ITEM_MAP = null;
/** explicit ledger item -> { scenario, checks[], basis } table; an item that is not listed is not-proved (never a fallback to all checks) */
export function loadItemMap(file = ITEM_MAP_PATH) {
  if (file === ITEM_MAP_PATH && ITEM_MAP) return ITEM_MAP;
  const m = readJson(file)?.items || {};
  if (file === ITEM_MAP_PATH) ITEM_MAP = m;
  return m;
}
let ITEM_SRC = null;
function loadItemSources() {
  if (ITEM_SRC) return ITEM_SRC;
  const g = readJson(OPTS.groups); const it = readJson(OPTS.items);
  ITEM_SRC = { groups: g, items: Object.fromEntries((it || []).map((x) => [`${x.row}:${x.id}`, x])) };
  return ITEM_SRC;
}
const isPlaceholder = (c) => c.mode === 'n/a' || (c.ok === null && /placeholder/i.test(String(c.why || '')));
/**
 * Checks selected for one item through the explicit map.
 * { role, sel, basis, reason }: reason is set whenever sel is empty (unmapped, scenario mismatch, unknown check ids, live gate).
 */
export function checksForItem(itemKey, text, allChecks, map = loadItemMap()) {
  const role = roleOf(text);
  const entry = map?.[itemKey];
  if (!entry) return { role, sel: [], basis: null, reason: 'item is not in the explicit item-to-check map' };
  const sel = entry.checks.map((cid) => allChecks[`${entry.scenario}.${cid}`]).filter((c) => c && !isPlaceholder(c));
  if (sel.length !== entry.checks.length) return { role, sel, basis: entry.basis, reason: `mapped check missing or placeholder: ${entry.checks.filter((cid) => !allChecks[`${entry.scenario}.${cid}`] || isPlaceholder(allChecks[`${entry.scenario}.${cid}`])).join(', ')}` };
  if (LIVE_TEXT.test(text || '') && !sel.some((c) => c.mode === 'live' && c.ok === true)) return { role, sel, basis: entry.basis, reason: 'wording demands real/live execution but no live check backs this item' };
  return { role, sel, basis: entry.basis, reason: null };
}
// @@MAPPING-END

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  W = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v5-live-'));
  HOME = path.join(W, 'home'); NPM_CACHE = path.join(W, 'npm-cache');
  fs.mkdirSync(HOME, { recursive: true }); fs.mkdirSync(NPM_CACHE, { recursive: true });
  const realBefore = ['.ukit', '.claude', '.codex', '.omp'].map((d) => { try { return fs.statSync(path.join(REAL_HOME, d)).mtimeMs; } catch { return null; } });
  console.log(`harness root ${W}`);
  if (OPTS.tarball) console.log(`candidate registry ${await startCandidateRegistry()}`);
  const failed = [];
  for (const { id, fn } of SCENARIOS) {
    if (OPTS.only && !OPTS.only.includes(id)) continue;
    const t0 = Date.now();
    try { await fn(); console.log(`${id} done in ${Math.round((Date.now() - t0) / 1000)}s`); } catch (e) {
      failed.push(id); const S = DATA.scenarios.find((x) => x.id === id); if (S) { S.status = 'error'; S.error = cap(String(e?.stack || e), 800); }
      console.log(`${id} ERROR ${e?.message}`);
    }
  }
  stopCandidateRegistry();
  const realAfter = ['.ukit', '.claude', '.codex', '.omp'].map((d) => { try { return fs.statSync(path.join(REAL_HOME, d)).mtimeMs; } catch { return null; } });
  if (OPTS.only) for (const c of Object.values(DATA.checks)) console.log(`${c.ok === true ? 'ok  ' : c.ok === false ? 'FAIL' : 'n/r '} ${c.id} ${cap(JSON.stringify(c.observed), 260)}${c.ok === true ? '' : `\n      -> ${cap(c.why, 300)}`}`);
  const out = buildRecord({ failed, realUntouched: sameTree(realBefore, realAfter) });
  const target = OPTS.out || path.join(W, 'record.json');
  fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  writeJson(target, redactDeep(out, { root: W }));
  const per = {};
  for (const i of out.items) { per[i.row] ||= { proved: 0, notProved: 0 }; per[i.row][i.verdict === 'proved' ? 'proved' : 'notProved']++; }
  console.log(JSON.stringify({ out: target, scenariosFailed: failed, perRow: per, total: out.items.length }));
  if (!OPTS.keep) { try { fs.rmSync(W, { recursive: true, force: true }); } catch { /* best effort, inside own mkdtemp */ } }
}
function buildRecord({ failed, realUntouched }) {
  const { groups, items: itemText } = loadItemSources();
  const items = [];
  for (const sc of groups?.scenarios || []) {
    const S = DATA.scenarios.find((x) => x.id === sc.id);
    for (const key of sc.items) {
      const [row] = key.split(':'); const text = itemText[key]?.text || '';
      if (!S) { items.push({ item: key, row, scenario: sc.id, observed: '', verdict: 'not-proved', why: 'scenario did not run' }); continue; }
      const { role, sel, basis, reason } = checksForItem(key, text, DATA.checks);
      const v = reason ? { observed: verdictFor(key, sc.id, sel).observed, modes: [...new Set(sel.map((c) => c.mode))], verdict: 'not-proved', why: reason } : verdictFor(key, sc.id, sel);
      items.push({ item: key, row, scenario: sc.id, role, observed: v.observed, modes: v.modes, verdict: v.verdict, why: v.why, ...(v.verdict === 'proved' ? { basis } : {}) });
    }
  }
  const failedCheck = (id) => DATA.checks[id]?.ok === false;
  if (failedCheck('S14.release-not-demanded-on-dev')) contradiction('V5-06-release-playbook-not-injected', 'route-task selects the release playbook for a publish prompt but the installed UserPromptSubmit hook injected no release playbook in the replay');
  if (failedCheck('S13.non-rust-crate')) contradiction('V5-06-crate-activates-rust', 'a CSS prompt that merely says "crate logo" activates the rust skill');
  if (failedCheck('S14.release-refused-without-receipt')) contradiction('V5-06-guard-needs-plan', 'mission guard allows a publish command when no mission plan exists; the release gate only applies once a plan is set');
  if (failedCheck('S20.publish-gated')) contradiction('V5-06-bash-publish-allowed', 'the PreToolUse Bash hook allows npm publish during an active release goal; only the separate mission guard CLI can refuse it');
  if (failedCheck('S02.reconciled') || failedCheck('S09.one-high-justified')) contradiction('V5-05-lane-advisory', 'lane tier and effort are recorded in the journal/brief but the observed host call carries no per-lane enforcement');
  const p1 = DATA.p01; const man = p1 ? manifestOf(p1) : null;
  const hostRows = ['claude', 'codex', 'omp'].map((h) => ({ host: h, version: hostVersion(h), auth: DATA.hostAuth?.[h]?.method || 'not used (--no-host)' }));
  const proj = fs.readdirSync(W).filter((d) => /^p\d\d/.test(d));
  const layout = { projectsCreated: proj.length, fixtureDirs: proj, isolatedHome: '$W/home', realHomeTouched: !realUntouched, installPath: `npx -y ${PKG}@<version> (registry); direct-bin via npm install --prefix for repeated CLI calls`, installedSkillDirs: p1 ? fs.readdirSync(path.join(p1, '.claude/skills')).length : null, managedManifestVersion: man?.version || null, hookCommandCount: p1 ? Object.values(readJson(path.join(p1, '.claude/settings.json'))?.hooks || {}).flat().flatMap((g) => g.hooks).length : null };
  const limits = [
    'Item verdicts come from an explicit item-to-check map (scripts/e2e/v5-director-playbook-itemmap.json, each entry with a basis string): an unmapped item, a missing or placeholder mapped check, or live-demanding wording without a passing live check is not-proved; there is no fallback to all checks of a scenario.',
    'replay = a hook payload piped to the exact command in the installed .claude/settings.json (no model); cli = installed CLI call; live = a real host turn. A replayed hook is not proof that a host calls it.',
    `Host turns are capped at ${HOST_CAP}, one attempt each, never retried; a failed turn is recorded verbatim and its checks are not-proved.`,
    'The accepted master text (docs/UKit-v5-ALL-PROMPTS.txt) is repo-only: its sha256 is recorded but the installed artifact does not reference it, so "uses the actual accepted master revision" items are not-proved.',
    'Lane/effort are recorded in the journal and dispatch brief, the host call itself is not observed to enforce them (see contradictions).',
    `122 notProvable items from groups.json are not in items[]; none is marked proved.`,
    'No provider cost, latency or quality numbers are claimed; durations of host turns are wall-clock only.',
  ];
  if (OPTS.tarball) limits.push('Run against an unpublished candidate tarball (integrity recorded in the candidate field), installed through the same npm/npx paths as the registry package; `ukit update` resolves it through a loopback registry proxy that serves the real npmjs packument plus the candidate as dist-tag latest (what the registry serves once it is published).');
  if (OPTS.noHost) limits.push('--no-host run: every live check is not-run/not-proved.');
  const scenarios = DATA.scenarios.map((S) => ({ id: S.id, title: S.title, needsHost: S.needsHost, status: S.status, error: S.error, checks: S.checkIds.map((c) => { const k = DATA.checks[c]; return { id: k.id, mode: k.mode, ok: k.ok, why: k.why, observed: k.observed }; }), observations: S.observations, steps: S.steps.map((s) => ({ ...s, out: s.out ? cap(s.out, 260) : s.out })) }));
  return { kind: 'ukit-v5-installed-observation', version: OPTS.version, predecessor: OPTS.prev, oldest: OPTS.old, recordedAt: new Date().toISOString(), node: process.version, platform: `${os.type()} ${os.arch()}`, harness: 'scripts/e2e/v5-director-playbook-live.mjs', noHost: OPTS.noHost, candidate: DATA.candidate || null, hosts: hostRows, layout, scenarios, items, hostTurns: DATA.hostTurns, contradictions: DATA.contradictions, notProvable: (groups?.notProvable || []).map((n) => ({ item: n.item, reason: n.reason, verdict: 'not-proved' })), scenariosFailed: failed, limits };
}


if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(e); process.exit(2); });

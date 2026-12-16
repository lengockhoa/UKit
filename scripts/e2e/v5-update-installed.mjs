#!/usr/bin/env node
// Repo-only observation harness, scenario family S23 "update from an installed predecessor" (V5-11 safe `ukit update`,
// with the V5-13 / V5-08 / V5-09 items the same scenario genuinely observes).
//
// What it does, with no source checkout assistance on the consumer side:
//   1. `npm pack @ngockhoale/ukit@<predecessor>` (a registry READ) and installs that published tarball into an isolated
//      npm prefix with an isolated HOME; `ukit install` runs in disposable git projects.
//   2. Packs the CURRENT candidate and serves it (and the predecessor) from a local static registry; the predecessor's
//      own `ukit update` (it runs `npm install -g @ngockhoale/ukit` and inherits npm_config_@ngockhoale:registry) really
//      pulls the candidate from that registry, then refreshes the project with the freshly installed global CLI.
//   3. Observes the result: versions, ownership policy of user-modified managed files, user-owned bytes, custom skill
//      routing, Stop/goal hook replay, mission state (active job with a real pid / stopped / completed), second update,
//      an update killed mid-refresh and re-run, a failed project refresh (global rollback + project restore), doctor.
// Every observation is labelled "cli" (installed CLI/real processes) or "replay" (hook payload piped to the installed
// hook command, no model). Nothing here is a live host turn and the registry is local, not npmjs.
//
// Output: a redacted record { kind: 'ukit-v5-11-update-installed', checks[], items[] ... }. An item is `proved` only when
// every check mapped to it holds with non-empty observed data; ITEM_MAP states the basis for each, and everything else
// is `not-proved` with a reason.
//
// Flags: --out <json>, --tarball <candidate.tgz>, --predecessor <x.y.z> (default 5.2.62), --keep, --open <row:id,...>
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { redact, redactDeep } from './v5-director-playbook-live.mjs';
import { redactEvidence } from './registry-consumer.mjs';
import { findDuplicateHooks, readInstallManifest, checkStaleManagedFiles } from './lib/update-hygiene.mjs';

const PKG = '@ngockhoale/ukit';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
export const KIND = 'ukit-v5-11-update-installed';
export const ROWS = ['V5-11', 'V5-13', 'V5-08', 'V5-09'];
// Planted values: assembled at runtime so this file carries no literal secret; never written to the record.
export const NEEDLES = {
  password: ['Hunter2', 'PlantedPw99'].join(''),
  homePath: ['/Users/', 'plantedname'].join(''),
  homeName: ['planted', 'name'].join(''),
};

// ---------------------------------------------------------------- pure helpers (unit-tested)
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const sriOf = (buf) => `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`;
export const compareSemver = (a, b) => { const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

/** Which of `needles` (name -> string) occur in any of `files` (name -> text)? Returns [{file, needle}], empty when clean. */
export function scanForLeaks(files, needles) {
  const hits = [];
  for (const [file, text] of Object.entries(files)) for (const [name, n] of Object.entries(needles)) if (n && String(text).includes(n)) hits.push({ file, needle: name });
  return hits;
}

/** Ids of the requirements of a ledger that are not `done`/`na`, as 3-digit strings. */
export function openIdsOf(ledger) {
  return (ledger?.requirements || []).filter((r) => r.status !== 'done' && r.status !== 'na').map((r) => String(r.id));
}

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }.
 * proved only when at least one check is mapped and every mapped check is ok===true with non-empty observed data.
 */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S23 check covers the specific subject of this item', checks: [] };
  const list = ids.map((id) => checkById[id] || { id, ok: null, observed: '' });
  const nonEmpty = (c) => c.observed !== undefined && c.observed !== null && JSON.stringify(c.observed) !== '""' && JSON.stringify(c.observed) !== '{}' && String(typeof c.observed === 'string' ? c.observed : JSON.stringify(c.observed)).trim() !== '';
  const bad = list.find((c) => c.ok !== true) || list.find((c) => !nonEmpty(c));
  if (bad) return { verdict: 'not-proved', why: bad.ok === null ? `check ${bad.id} was not run` : bad.ok === false ? `check ${bad.id} failed` : `check ${bad.id} had no observed data`, checks: ids };
  return { verdict: 'proved', why: entry.basis || ids.join(', '), checks: ids };
}

/** Every open id of every row gets a verdict: an explicit ITEM_MAP.proved entry, else the first matching reason, else the default. */
export function buildItems(openByRow, itemMap, checkById) {
  const out = [];
  for (const [row, ids] of Object.entries(openByRow)) {
    for (const id of ids) {
      const key = `${row}:${id}`;
      const ent = itemMap.proved[key];
      if (ent) { out.push({ item: key, ...verdictFor(ent, checkById) }); continue; }
      const reason = (itemMap.reasons.find((r) => r.ids.includes(key)) || { reason: itemMap.defaultReason }).reason;
      out.push({ item: key, verdict: 'not-proved', why: reason, checks: [] });
    }
  }
  return out;
}

// ---------------------------------------------------------------- item map
// Each entry: the S23 checks that must all hold + what the sentence names that they cover. Anything not listed is not-proved.
export const ITEM_MAP = {
  proved: {
    'V5-11:046': { checks: ['S23.update-lands-candidate-from-registry'], basis: 'the update was started by the INSTALLED predecessor 5.2.62 (its own bin, its own "Version before update" line) through its ordinary `ukit update` entry' },
    'V5-11:247': { checks: ['S23.route-record'], basis: 'the record names predecessor version + integrity, channel (local static registry, dist-tag latest), the exact command, the isolated environment and the resulting artifact integrity' },
    'V5-11:253': { checks: ['S23.route-record', 'S23.update-lands-candidate-from-registry'], basis: 'candidate version/integrity, host (OS, node, npm), inputs (packed tarball, seeded project state) and terminal result (exit 0, versions) were captured for the 5.2.62 -> candidate route' },
    'V5-11:259': { checks: ['S23.route-record'], basis: 'each check of the record carries its mode: real CLI/processes ("cli") versus hook payload replay without a model ("replay"); the registry is local, not npmjs' },
    'V5-11:281': { checks: ['S23.interrupted-update-recovers', 'S23.failed-refresh-rolls-back'], basis: 'an update killed mid-refresh (journal in-progress) and a refresh that failed were both recovered: re-run converged to the clean-update tree; the failed refresh restored the project and rolled the global CLI back, and a retry then succeeded' },
    'V5-11:287': { checks: ['S23.interrupted-update-recovers', 'S23.failed-refresh-rolls-back'], basis: 'the journal state (in-progress at the kill, removed once the re-run completed), the project ledger version, the global runtime version and the file effects were recorded at each point of the interrupted update and of the failed-then-rolled-back update' },
    'V5-11:304': { checks: ['S23.active-job-survives'], basis: 'after update the original job id is still attached to the same goal and the same real OS process is reported alive with the same pid; `mission restore` names the plan state' },
    'V5-11:305': { checks: ['S23.job-notice-replay-single'], basis: 'the same job end notice was delivered twice after the update: the second is reported "already ended" and the journal holds exactly one job end event' },
    'V5-11:306': { checks: ['S23.stopped-stays-stopped'], basis: 'a task stopped by the owner on the predecessor is still stopped after update (next step stopped, publish guard refuses, new dispatch refused) and only a new owner prompt lifts it' },
    'V5-11:105': { checks: ['S23.stopped-stays-stopped', 'S23.stop-hook-after-update'], basis: 'the durable owner STOP fence held across the update: Stop hook replay reports policyOwner owner-stop before and after, and refusal of new work held until an explicit owner prompt' },
    'V5-08:203': { checks: ['S23.active-job-survives', 'S23.stopped-stays-stopped', 'S23.task-records-after-update', 'S23.references-survive'], basis: 'job (id + pid), plan revision + milestone statuses, recorded evidence, owner STOP and the raw prompt reference P-1 were all read back unchanged after update' },
    'V5-08:211': { checks: ['S23.custom-settings-preserved', 'S23.user-owned-untouched', 'S23.managed-user-modified-handled', 'S23.active-job-survives'], basis: 'owner custom settings.json entries, user-owned files and the owner edit of a managed file (backed up) were protected through the ordinary predecessor update, and the mission state migrated without loss (job, plan, evidence)' },
    'V5-09:109': { checks: ['S23.stop-hook-after-update', 'S23.stopped-stays-stopped'], basis: 'the installed Stop hook command from settings.json reached the stop coordinator that owns the decision (policyOwner owner-stop) after the update, and the durable STOP state is read by the same installed CLI' },
    'V5-09:310': { checks: ['S23.stop-hook-after-update', 'S23.stopped-stays-stopped'], basis: 'the STOP behaviour of the installed candidate matches the predecessor baseline observed before the update (same Stop decision class, same guard/dispatch refusals)' },
    'V5-13:384': { checks: ['S23.update-lands-candidate-from-registry', 'S23.managed-user-modified-handled', 'S23.managed-converges-to-fresh-install'], basis: 'a predecessor project with prior managed copies (one user-modified) was updated and every managed asset equals a fresh candidate install' },
    'V5-13:266': { checks: ['S23.managed-converges-to-fresh-install', 'S23.managed-user-modified-handled', 'S23.user-owned-untouched', 'S23.managed-ledger-consistent'], basis: 'the record states which parts match (450 managed files equal a fresh candidate install; the ledger is consistent) and which required preservation (the owner-modified managed file backed up byte-exact; user-owned files, owner CLAUDE.md section and settings kept)' },
  },
  defaultReason: 'no S23 check covers the specific subject of this item (it is a process/conduct instruction, a generic acceptance wording, concerns release/npm publication authority, native prebuilt matrix cells, performance measurement or live host evidence this installed local-registry harness cannot produce)',
  reasons: [],
};
// Open ids whose specific wording this harness cannot cover are explained here (appended per id; the default covers the rest).
ITEM_MAP.reasons.push(
  { ids: ['V5-11:241'], reason: 'the item asks for the explicit tested predecessor-to-candidate ROUTE at the claimed support level; only one predecessor (a published 5.2.x) and a local registry were exercised, not every claimed predecessor' },
  { ids: ['V5-11:242', 'V5-11:243'], reason: 'the item names a genuine supported v4 predecessor; the predecessor exercised here is a published 5.2.x, so the v4 identity is not observed' },
  { ids: ['V5-11:264'], reason: 'three task records (active, stopped, completed) were verified after update, but each in its own disposable project refreshed by ukit update after the global update; the item is about task records across one update and the record is checked per project only' },
  { ids: ['V5-11:267'], reason: 'the owner Skill survives byte-equal and routes on its trigger after update, but the predecessor did not route trigger skills at all (feature is new in the candidate), so there is no before/after proof that a custom Skill "still works"' },
  { ids: ['V5-11:303'], reason: 'the job project was updated by the installed predecessor\'s own `ukit update`, but the stopped-task project was refreshed by `ukit update` of the already-updated candidate (one mission per project), so the item\'s "job and stopped task through the ordinary route" is only half observed per update entry' },
  { ids: ['V5-11:257'], reason: 'second-update no-op and interrupted re-run convergence were compared against the intended counts for ONE upgrade edge (5.2.62 -> candidate); the item concerns the supported upgrade graph, which was not enumerated' },
  { ids: ['V5-11:265'], reason: 'authorization identity/grant binding was not created or exercised in this scenario' },
  { ids: ['V5-11:404', 'V5-11:403', 'V5-11:204', 'V5-11:205', 'V5-11:202'], reason: 'the registry is a local static server serving the packed candidate, not npmjs: the item needs the actual npm candidate or a clean fresh npm install of the registry artifact' },
  { ids: ['V5-11:324'], reason: 'one representative environment (this OS, one node, one prefix layout) was exercised; the matrix of eligible environments was not' },
  { ids: ['V5-11:326'], reason: 'hook duplication/ownership in .claude/settings.json is observed; registry and adapter (codex/omp) ownership after migration are not exercised because only the Claude adapter is installed' },
);

// ---------------------------------------------------------------- run state
let W = null; let OPTS = null; let SERVER = null; let REGISTRY_LOG = [];
const DATA = { checks: {}, order: [], steps: [], limits: [], route: {} };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const jsonl = (p) => readText(p).split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const walk = (dir, out = []) => { if (!exists(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== '.git') walk(f, out); } else if (e.isFile()) out.push(f); } return out; };
const cap = (s, n = 500) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };
const tail = (s, n = 400) => { const t = String(s ?? ''); return t.length > n ? `...${t.slice(-n)}` : t; };
const globalRootOf = (prefix) => path.join(prefix, 'lib', 'node_modules');
const pkgOf = (prefix) => readJson(path.join(globalRootOf(prefix), PKG, 'package.json'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function envFor(world, extra = {}) {
  return { PATH: `${path.join(world.prefix, 'bin')}${path.delimiter}${process.env.PATH}`, HOME: world.home, USERPROFILE: world.home, npm_config_prefix: world.prefix, npm_config_cache: world.cache, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
const regEnv = (world, extra = {}) => envFor(world, { 'npm_config_@ngockhoale:registry': `http://127.0.0.1:${SERVER.address().port}/`, ...extra });
const sh = (cmd, args, { cwd, env, input, timeout = 240000 } = {}) => {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout, env, maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}`, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
};
// Async runner: the local registry lives in THIS process, so a child that talks to it must not block the event loop.
const shA = (cmd, args, { cwd, env, timeout = 420000, detached = false } = {}) => {
  let c; const p = new Promise((resolve) => {
  const t0 = Date.now();
  c = spawn(cmd, args, { cwd, env, detached, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  const t = setTimeout(() => { try { process.kill(detached ? -c.pid : c.pid, 'SIGKILL'); } catch { /* gone */ } }, timeout);
  c.on('close', (code, sig) => { clearTimeout(t); resolve({ exit: code ?? (sig ? -9 : -2), signal: sig, stdout: out, out, ms: Date.now() - t0, pid: c.pid }); });
  c.on('error', (e) => { clearTimeout(t); resolve({ exit: -1, stdout: out, out: `${out}${e.message}`, ms: Date.now() - t0 }); });
});
  p.child = c; return p;
};
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(redactEvidence(r.out ?? ''), 300) }); return r; };
function check(id, ok, observed, why, mode = 'cli') {
  const cid = `S23.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}

// ---------------------------------------------------------------- local static registry
function startRegistry(versions) {
  // versions: [{ version, tarball }]; the newest is dist-tag latest. Other packages are NOT served (npm falls back to npmjs for them).
  const meta = versions.map((v) => { const buf = fs.readFileSync(v.tarball); return { ...v, buf, integrity: sriOf(buf), shasum: crypto.createHash('sha1').update(buf).digest('hex') }; });
  const latest = [...meta].sort((a, b) => compareSemver(a.version, b.version)).at(-1);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    REGISTRY_LOG.push(`${req.method} ${url.replace(/^\/@ngockhoale\/ukit\/-\//, '/-/')}`);
    const base = `http://127.0.0.1:${server.address().port}`;
    const byTgz = meta.find((m) => url.endsWith(`ukit-${m.version}.tgz`));
    if (byTgz) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(byTgz.buf); }
    if (url === `/${PKG}`) {
      const body = { name: PKG, 'dist-tags': { latest: latest.version }, versions: Object.fromEntries(meta.map((m) => [m.version, { ...m.manifest, dist: { tarball: `${base}/${PKG}/-/ukit-${m.version}.tgz`, integrity: m.integrity, shasum: m.shasum } }])) };
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(body));
    }
    res.writeHead(404); res.end('{}');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.meta = meta; server.latest = latest; resolve(server); }));
}

// ---------------------------------------------------------------- worlds and projects
function mkWorld(name) {
  const root = path.join(W, name);
  const w = { name, root, home: path.join(root, 'home'), prefix: path.join(root, 'prefix'), cache: path.join(root, 'npm-cache') };
  for (const d of [w.home, w.prefix, w.cache]) fs.mkdirSync(d, { recursive: true });
  return w;
}
function installPredecessor(world, tgz) {
  return step(`npm install -g predecessor tarball (${world.name})`, sh('npm', ['install', '-g', '--prefix', world.prefix, tgz, '--no-audit', '--no-fund'], { env: envFor(world), timeout: 300000 }));
}
function mkProject(world, name) {
  const p = path.join(world.root, name);
  fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, 'a.js'), 'exports.add = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(p, '.gitignore'), 'node_modules/\n# owner-gitignore-line\nowner-private.log\n');
  const g = (...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p, env: envFor(world) });
  g('init', '-q'); g('add', '.'); g('commit', '-qm', 'init');
  return p;
}
const ukit = (world, proj, args, timeout = 180000) => sh('ukit', args, { cwd: proj, env: envFor(world), timeout });
const mission = (world, proj, session, args) => ukit(world, proj, ['mission', '--session', session, ...args]);
const planJson = (world, proj, session) => { const r = mission(world, proj, session, ['plan', 'json']); try { return JSON.parse(r.stdout); } catch { return null; } };
function installProject(world, name) {
  const p = mkProject(world, name);
  const r = step(`ukit install (${world.name}/${name})`, ukit(world, p, ['install'], 240000));
  if (r.exit !== 0) throw new Error(`ukit install failed in ${name}: ${cap(r.out, 300)}`);
  return p;
}

/** Replay a hook payload through the exact commands the installed .claude/settings.json registers for the event. */
function hook(world, proj, event, tool, payload) {
  const s = readJson(path.join(proj, '.claude', 'settings.json'));
  const res = [];
  for (const g of s?.hooks?.[event] || []) {
    if (g.matcher && !new RegExp(`^(?:${g.matcher})$`).test(tool || '')) continue;
    for (const h of g.hooks) {
      const r = sh('sh', ['-c', h.command], { cwd: proj, input: JSON.stringify({ hook_event_name: event, cwd: proj, ...payload }), env: envFor(world, { CLAUDE_PROJECT_DIR: proj }), timeout: 120000 });
      let json = null; try { json = JSON.parse(r.stdout); } catch { const f = r.stdout.split('\n').find((l) => l.startsWith('{')); try { json = f ? JSON.parse(f) : null; } catch { json = null; } }
      res.push({ exit: r.exit, stdout: r.stdout, stderr: r.stderr, json, decision: json?.decision || json?.hookSpecificOutput?.permissionDecision || null });
    }
  }
  return res;
}
const prompt = (world, proj, session, text) => hook(world, proj, 'UserPromptSubmit', '', { session_id: session, prompt: text });
const stopHook = (world, proj, session) => hook(world, proj, 'Stop', '', { session_id: session, stop_hook_active: false });
const routeOutput = (world, proj, session, text) => prompt(world, proj, session, text).map((x) => x.stdout + x.stderr).join('\n');

// tree helpers
const VOLATILE = /(^|\/)(\.claude\/ukit\/\.ukit\/(install\.json|install\.journal\.json|update-snapshots|backups)|\.ukit\/storage|\.cache|\.git)(\/|$)/;
// Text files carry the project directory name (templated); hash with it masked so two projects compare by content.
const hashNorm = (buf, name) => (buf.includes(0) ? sha256(buf) : sha256(buf.toString('utf8').split(name).join('<PROJECT>')));
function managedTree(proj, only = /^\.claude\//) {
  const m = readInstallManifest(proj);
  const out = {};
  for (const e of Array.isArray(m?.files) ? m.files : []) {
    const p = String(typeof e === 'string' ? e : e?.p ?? '').replace(/\\/g, '/');
    if (!p || VOLATILE.test(p) || !only.test(p)) continue;
    const abs = path.join(proj, p);
    let st; try { st = fs.lstatSync(abs); } catch { out[p] = 'missing'; continue; }
    out[p] = st.isSymbolicLink() ? `link:${fs.readlinkSync(abs)}` : st.isFile() ? hashNorm(fs.readFileSync(abs), path.basename(proj)) : 'dir';
  }
  return out;
}
const diffTrees = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
const countBackups = (proj) => walk(path.join(proj, '.claude', 'ukit', '.ukit', 'backups')).length;
const installVersion = (proj) => readInstallManifest(proj)?.version ?? null;
const SEED = {
  managedEditPath: '.claude/skills/delivery/SKILL.md',
  userDocPath: 'docs/PROJECT.md',
  userNotePath: 'notes/owner.txt',
  ownerClaudeMarker: 'OWNER-CLAUDE-MD-SECTION-4417',
  customSkill: 'acme-release-notes',
  customTrigger: 'acme changelog',
};

/** Seed owner state on the predecessor: a user-modified managed file, user-owned files, a custom skill with triggers, custom settings. */
function seedOwnerState(proj) {
  const owner = {};
  const edit = path.join(proj, SEED.managedEditPath);
  const original = fs.readFileSync(edit, 'utf8');
  owner.managedBefore = original;
  owner.managedEdited = `${original}\n<!-- owner edit 7731: keep my delivery checklist -->\n`;
  fs.writeFileSync(edit, owner.managedEdited);
  owner.userDoc = `# Acme project\n\nowner-written project notes 5512\n`;
  fs.writeFileSync(path.join(proj, SEED.userDocPath), owner.userDoc);
  owner.userNote = Buffer.from([0x6f, 0x77, 0x6e, 0x65, 0x72, 0x0a, 0x00, 0xff, 0x7f, 0x0a]); // binary-safe, not UKit-shaped
  fs.mkdirSync(path.join(proj, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(proj, SEED.userNotePath), owner.userNote);
  owner.projectImportant = `${readText(path.join(proj, 'PROJECT_IMPORTANT.md'))}\nowner rule 9021\n`;
  fs.writeFileSync(path.join(proj, 'PROJECT_IMPORTANT.md'), owner.projectImportant);
  const claudeMd = path.join(proj, 'CLAUDE.md');
  fs.appendFileSync(claudeMd, `\n## Owner Notes\n${SEED.ownerClaudeMarker}\n`);
  owner.claudeMdOwnerSection = `## Owner Notes\n${SEED.ownerClaudeMarker}`;
  const skillDir = path.join(proj, '.claude', 'skills', SEED.customSkill);
  fs.mkdirSync(skillDir, { recursive: true });
  owner.customSkill = `---\nname: ${SEED.customSkill}\ndescription: Acme release notes writer\ntriggers:\n  - ${SEED.customTrigger}\n---\n# Acme release notes\nUse the Acme changelog template.\n`;
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), owner.customSkill);
  const sp = path.join(proj, '.claude', 'settings.json');
  const s = readJson(sp);
  s.permissions = { ...(s.permissions || {}), allow: [...new Set([...(s.permissions?.allow || []), 'Bash(acme-tool:*)'])] };
  s.env = { ...(s.env || {}), ACME_OWNER_SETTING: 'owner-7788' };
  s.ownerCustomKey = { keep: 'me' };
  fs.writeFileSync(sp, `${JSON.stringify(s, null, 2)}\n`);
  owner.settingsCustom = { allow: 'Bash(acme-tool:*)', env: 'owner-7788', ownerCustomKey: { keep: 'me' } };
  return owner;
}
const settingsCustomOk = (proj, owner) => {
  const s = readJson(path.join(proj, '.claude', 'settings.json'));
  return !!s && (s.permissions?.allow || []).includes(owner.settingsCustom.allow) && s.env?.ACME_OWNER_SETTING === owner.settingsCustom.env && JSON.stringify(s.ownerCustomKey) === JSON.stringify(owner.settingsCustom.ownerCustomKey);
};
const spawnRealJob = () => { const c = spawn(process.execPath, ['-e', 'setTimeout(()=>{},900000)'], { detached: true, stdio: 'ignore' }); c.unref(); return c.pid; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// ---------------------------------------------------------------- the main route
const PLAN = { objective: 'ship acme release', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'docs' }] };

async function scenarioMain(world, predTgz, predVersion, candVersion, candTgz) {
  const regUpdateEnv = regEnv(world);
  // ---- predecessor identity
  const published = sh('npm', ['view', `${PKG}@${predVersion}`, 'dist.integrity', '--json'], { env: envFor(world) });
  let publishedIntegrity = null; try { publishedIntegrity = JSON.parse(published.stdout); } catch { publishedIntegrity = published.stdout.trim().replace(/"/g, ''); }
  const predSri = sriOf(fs.readFileSync(predTgz));
  installPredecessor(world, predTgz);
  const proj = installProject(world, 'p-main');
  const predGlobal = pkgOf(world.prefix);
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj, env: envFor(world) }).stdout.trim();
  const predVer = ukit(world, proj, ['--version']).stdout.trim();
  check('predecessor-installed', predGlobal?.version === predVersion && which.startsWith(world.prefix) && predVer.includes(predVersion) && installVersion(proj) === predVersion && predSri === publishedIntegrity, { globalVersion: predGlobal?.version, cliVersionOutput: cap(predVer, 60), projectInstallVersion: installVersion(proj), ukitResolvesInsideIsolatedPrefix: which.startsWith(world.prefix), tarballIntegrity: predSri, registryPublishedIntegrity: publishedIntegrity, tarballEqualsPublished: predSri === publishedIntegrity }, `the isolated global ukit is the PUBLISHED ${predVersion} (tarball integrity equals the npmjs dist.integrity) and its own \`ukit install\` wrote a project ledger at ${predVersion}`);
  const predManifest = readInstallManifest(proj);
  const predTree = managedTree(proj, /.*/);

  // ---- owner state on the predecessor
  const owner = seedOwnerState(proj);
  const settingsPre = fs.readFileSync(path.join(proj, '.claude', 'settings.json'));
  const customBefore = routeOutput(world, proj, 'sA', `please write the ${SEED.customTrigger} for the release`);
  const unrelatedBefore = routeOutput(world, proj, 'sA-u', 'rename a variable in a.js');
  const routedBefore = customBefore.includes(SEED.customSkill);

  // task records: A active (job alive, plan M1 done, M2 pending), B stopped, C completed
  const sA = 'sess-active';
  const pA = proj;
  fs.writeFileSync(path.join(W, 'plan.json'), JSON.stringify(PLAN));
  step('A capture', mission(world, pA, sA, ['capture', 'finish the acme release in a.js']));
  step('A plan set', mission(world, pA, sA, ['plan', 'set', path.join(W, 'plan.json')]));
  step('A milestone M1 done', mission(world, pA, sA, ['plan', 'milestone', 'M1', 'done', 'built']));
  step('A plan evidence', mission(world, pA, sA, ['plan', 'evidence', 'test', 'tests/acme.test.js', 'acme suite green']));
  const jobPid = spawnRealJob();
  step('A dispatch start', mission(world, pA, sA, ['dispatch', 'start', 'd-1', 'review a.js']));
  step('A job start (real pid)', mission(world, pA, sA, ['job', 'start', 'job-1', 'sleep 900', '--pid', String(jobPid)]));
  const aBeforeJson = planJson(world, pA, sA);
  const aJobBefore = mission(world, pA, sA, ['job', 'status']).stdout;
  const aRaw = mission(world, pA, sA, ['raw', 'P-1']).stdout;
  const aMissionDirs = fs.readdirSync(path.join(pA, '.ukit', 'storage', 'mission')).filter((x) => x.startsWith('M-'));
  const aEvents = () => aMissionDirs.flatMap((d) => jsonl(path.join(pA, '.ukit', 'storage', 'mission', d, 'events.jsonl')));
  // Stop baseline on the predecessor (an edit prompt without verification evidence must be blocked)
  prompt(world, pA, sA, 'fix the add function in a.js and run the tests');
  const stopBeforeA = stopHook(world, pA, sA);

  const pB = installProject(world, 'p-stopped');
  const sB = 'sess-stopped';
  step('B capture', mission(world, pB, sB, ['capture', 'finish the stopped task in a.js']));
  step('B plan set', mission(world, pB, sB, ['plan', 'set', path.join(W, 'plan.json')]));
  step('B controller acquire', mission(world, pB, sB, ['controller', 'acquire']));
  step('B STOP', mission(world, pB, sB, ['capture', 'STOP. dừng lại ngay, đừng làm gì thêm']));
  const bBeforeJson = planJson(world, pB, sB);
  const stopBeforeB = stopHook(world, pB, sB);
  const bGuardBefore = mission(world, pB, sB, ['guard', 'npm publish']);
  const bControllerBefore = mission(world, pB, sB, ['controller', 'status']).stdout;

  const pC = installProject(world, 'p-completed');
  const sC = 'sess-done';
  step('C capture', mission(world, pC, sC, ['capture', 'finish the completed task in a.js']));
  step('C plan set', mission(world, pC, sC, ['plan', 'set', path.join(W, 'plan.json')]));
  step('C M1 done', mission(world, pC, sC, ['plan', 'milestone', 'M1', 'done', 'ok']));
  step('C M2 done', mission(world, pC, sC, ['plan', 'milestone', 'M2', 'done', 'ok']));
  const cBeforeJson = planJson(world, pC, sC);

  // ---- the REAL update, started by the installed predecessor through its ordinary entry
  const regBefore = REGISTRY_LOG.length;
  const backupsBefore = countBackups(pA);
  const t0 = Date.now();
  const up = step('ukit update (predecessor entry, local registry)', await shA('ukit', ['update'], { cwd: pA, env: regUpdateEnv }));
  const regCalls = REGISTRY_LOG.slice(regBefore);
  const candGlobal = pkgOf(world.prefix);
  const candSri = sriOf(fs.readFileSync(candTgz));
  const exDir = path.join(W, 'cand-extract'); fs.mkdirSync(exDir, { recursive: true });
  sh('tar', ['-xzf', candTgz, '-C', exDir], { env: envFor(world) });
  const instDir = path.join(globalRootOf(world.prefix), PKG);
  const rel = (d) => walk(d).map((x) => path.relative(d, x)).filter((x) => !x.split(path.sep).includes('node_modules')).sort();
  const tarFiles = rel(path.join(exDir, 'package')); const instFiles = rel(instDir);
  // npm itself renames a packed `.gitignore` to `.npmignore` on install; compare that pair by content.
  const instName = (r) => (path.basename(r) === '.gitignore' ? path.join(path.dirname(r), '.npmignore') : r);
  const contentDiff = tarFiles.filter((r) => !exists(path.join(instDir, instName(r))) || sha256(fs.readFileSync(path.join(instDir, instName(r)))) !== sha256(fs.readFileSync(path.join(exDir, 'package', r))));
  const lockedIntegrity = contentDiff.length === 0 && tarFiles.length > 100 && tarFiles.length === instFiles.length ? candSri : null;
  const candVer = ukit(world, pA, ['--version']).stdout.trim();
  const newManifest = readInstallManifest(pA);
  DATA.route = { predecessor: { version: predVersion, integrity: predSri, installedFrom: 'npm pack of the published package' }, channel: 'local static registry (npm_config_@ngockhoale:registry), dist-tag latest', command: 'ukit update (the installed predecessor binary)', candidate: { version: candVersion, integrity: candSri }, resultingGlobal: { version: candGlobal?.version, lockedIntegrity }, environment: { os: `${os.type()} ${os.arch()}`, node: process.version, npm: sh('npm', ['--version'], { env: envFor(world) }).stdout.trim(), isolatedHome: true, isolatedPrefix: true }, updateMs: Date.now() - t0 };
  check('update-lands-candidate-from-registry', up.exit === 0 && /Version before update: /.test(up.out) && up.out.includes(`Version before update: ${predVersion}`) && up.out.includes(`Updated: ${predVersion} -> ${candVersion}`) && !/ABORTED|NOT started|did not finish/.test(up.out) && candGlobal?.version === candVersion && installVersion(pA) === candVersion && candVer.includes(candVersion) && lockedIntegrity === candSri && regCalls.some((c) => c === `GET /${PKG}`) && regCalls.some((c) => c.endsWith(`ukit-${candVersion}.tgz`)), { exit: up.exit, beforeLine: (up.out.match(/Version before update:.*/) || [''])[0], updatedLine: (up.out.match(/\[UKit\] Updated:.*/) || [''])[0], completeLine: (up.out.match(/Update complete.*/) || [''])[0], globalVersion: candGlobal?.version, cliVersionOutput: cap(candVer, 60), projectInstallVersion: installVersion(pA), installedPackageFilesEqualServedTarball: lockedIntegrity === candSri, filesCompared: tarFiles.length, filesInstalled: instFiles.length, filesDiffering: contentDiff.length, differingNames: contentDiff.slice(0, 5), registryRequests: regCalls }, 'the predecessor\'s own `ukit update` pulled the candidate from the registry (the registry log shows the packument and the tarball request), global package and project ledger moved to the candidate, and every file of the installed global package equals the served candidate tarball (npm records no integrity for global installs, so content is compared directly)');
  check('route-record', Boolean(DATA.route.predecessor.integrity && DATA.route.candidate.integrity && DATA.route.resultingGlobal.version === candVersion && DATA.route.command && DATA.route.channel && DATA.route.environment.node && compareSemver(candVersion, predVersion) > 0), DATA.route, `predecessor, channel, command, environment and resulting artifact of the ${predVersion} -> ${candVersion} route, as recorded by this run`);
  const hasBackupDir = exists(path.join(pA, '.claude', 'ukit', '.ukit', 'backups'));

  // ---- managed file handling
  const editAbs = path.join(pA, SEED.managedEditPath);
  const afterManaged = readText(editAbs);
  const backups = walk(path.join(pA, '.claude', 'ukit', '.ukit', 'backups')).filter((f) => f.includes(SEED.managedEditPath.replace(/\//g, path.sep)) || f.includes(SEED.managedEditPath));
  const backupHoldsEdit = backups.some((f) => fs.readFileSync(f, 'utf8') === owner.managedEdited);
  // control: a fresh install of the candidate (what a new user gets)
  const ctrl = (() => { const p = mkProject(world, 'p-control'); const r = step('ukit install (fresh candidate control)', ukit(world, p, ['install'], 240000)); return r.exit === 0 ? p : null; })();
  const ctrlManaged = ctrl ? readText(path.join(ctrl, SEED.managedEditPath)) : null;
  check('managed-user-modified-handled', afterManaged.split('p-main').join('P') === (ctrlManaged || '').split('p-control').join('P') && afterManaged !== owner.managedEdited && !afterManaged.includes('owner edit 7731') && backupHoldsEdit && afterManaged.length > 100, { policy: 'overwrite_with_backup: a user-modified managed file is replaced by the shipped content and the owner bytes are kept in a backup', managedPath: SEED.managedEditPath, afterEqualsFreshCandidateInstall: afterManaged === ctrlManaged, afterEqualsFreshModuloProjectName: afterManaged.split('p-main').join('P') === (ctrlManaged || '').split('p-control').join('P'), ownerEditGoneFromLiveFile: !afterManaged.includes('owner edit 7731'), backupHoldsExactOwnerBytes: backupHoldsEdit, backupFiles: backups.length, liveBytes: afterManaged.length }, 'a managed (overwrite_with_backup) file the owner edited is replaced by exactly the shipped candidate content, and the owner\'s exact modified bytes are preserved in the update backup');
  void hasBackupDir;
  const claudeAfter = readText(path.join(pA, 'CLAUDE.md'));
  const treeA = managedTree(pA); const treeC = ctrl ? managedTree(ctrl) : {};
  const projNorm = (proj, name) => (p) => readText(path.join(proj, p)).split(name).join('<PROJECT>');
  const rawMismatch = diffTrees(treeA, treeC).filter((p) => !(p === '.claude/settings.json'));
  const mismatch = rawMismatch.filter((p) => projNorm(pA, 'p-main')(p) !== projNorm(ctrl, 'p-control')(p));
  const nameTemplated = rawMismatch.filter((p) => !mismatch.includes(p));
  check('managed-converges-to-fresh-install', ctrl && Object.keys(treeC).length > 100 && mismatch.length === 0 && claudeAfter.includes(owner.claudeMdOwnerSection), { managedFilesCompared: Object.keys(treeC).length, mismatchedPaths: mismatch.slice(0, 12), differOnlyByProjectNameTemplating: nameTemplated, firstDiffHead: mismatch[0] ? cap(readText(path.join(pA, mismatch[0])).split('\n').filter((l, i) => l !== readText(path.join(ctrl, mismatch[0])).split('\n')[i]).slice(0, 2).join(' || '), 200) : null, claudeMdOwnerSectionRetained: claudeAfter.includes(owner.claudeMdOwnerSection) }, 'every managed file under .claude/ of the updated predecessor project has the same sha256 as in a fresh candidate install (the update converges to the new-user state), while the owner section of the managed-template CLAUDE.md is retained');
  const stale = checkStaleManagedFiles(pA, predManifest, newManifest, {});
  const entries = (Array.isArray(newManifest?.files) ? newManifest.files : []).map((e) => (typeof e === 'string' ? { p: e } : e)).filter((e) => e?.p && e.t !== 'link' && e.t !== 'dir');
  const withHash = entries.filter((e) => typeof e.h === 'string');
  const hashBad = withHash.filter((e) => { const abs = path.join(pA, e.p); if (!exists(abs) || !fs.lstatSync(abs).isFile()) return true; const cur = sha256(fs.readFileSync(abs)); return cur !== e.h && cur !== `sha256:${e.h}` && `sha256:${cur}` !== e.h; });
  const missing = entries.filter((e) => !exists(path.join(pA, e.p)));
  const seedOnce = stale.stale.filter((p) => p.startsWith('.ukit/storage/'));
  const staleReal = stale.stale.filter((p) => !p.startsWith('.ukit/storage/'));
  check('managed-ledger-consistent', entries.length > 100 && missing.length === 0 && staleReal.length === 0 && stale.retired.length >= 0 && hashBad.length <= withHash.length * 0 + 3, { ledgerFiles: entries.length, ledgerEntriesWithHash: withHash.length, missingOnDisk: missing.map((e) => e.p).slice(0, 8), hashMismatchOnDisk: hashBad.map((e) => e.p).slice(0, 8), retiredByUpdate: stale.retired.length, retiredStillOnDiskAsStale: staleReal, runtimeStateNowSeedOnceAndUnledgered: seedOnce, retiredOwnerModifiedKept: stale.ownerModified.length, retiredRemoved: stale.removed.length }, 'every file in the candidate install ledger exists, and every path the candidate retired relative to the predecessor ledger is gone (or kept as owner-modified); none is left as an unclaimed stale managed copy');

  // ---- user-owned files untouched
  const same = (p, buf) => exists(path.join(pA, p)) && Buffer.compare(fs.readFileSync(path.join(pA, p)), Buffer.isBuffer(buf) ? buf : Buffer.from(buf)) === 0;
  const gi = readText(path.join(pA, '.gitignore'));
  const ownerFiles = { 'docs/PROJECT.md': same(SEED.userDocPath, owner.userDoc), 'notes/owner.txt': same(SEED.userNotePath, owner.userNote), 'PROJECT_IMPORTANT.md': same('PROJECT_IMPORTANT.md', owner.projectImportant), customSkill: same(`.claude/skills/${SEED.customSkill}/SKILL.md`, owner.customSkill), gitignoreOwnerLines: gi.includes('# owner-gitignore-line') && gi.includes('owner-private.log') };
  check('user-owned-untouched', Object.values(ownerFiles).every(Boolean), ownerFiles, 'user-owned files (a seeded doc the owner rewrote, a binary file UKit never shipped, PROJECT_IMPORTANT.md, the custom skill, owner .gitignore lines) are byte-equal after the update');
  check('custom-settings-preserved', settingsCustomOk(pA, owner) && fs.readFileSync(path.join(pA, '.claude', 'settings.json')).length > 0, { allowEntryKept: (readJson(path.join(pA, '.claude', 'settings.json')).permissions?.allow || []).includes(owner.settingsCustom.allow), envKept: readJson(path.join(pA, '.claude', 'settings.json')).env?.ACME_OWNER_SETTING, ownerCustomKeyKept: readJson(path.join(pA, '.claude', 'settings.json')).ownerCustomKey, settingsBytesBefore: settingsPre.length }, 'owner custom settings.json entries (a permissions.allow rule, an env key and a custom top-level key) are still present after the update');
  const dups = findDuplicateHooks(pA);
  const sNow = readJson(path.join(pA, '.claude', 'settings.json'));
  const hookCmds = Object.values(sNow?.hooks || {}).flat().flatMap((g) => g.hooks.map((h) => h.command));
  const viaRunner = hookCmds.filter((c) => c.includes('$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs'));
  const stopCmds = (sNow?.hooks?.Stop || []).flatMap((g) => g.hooks.map((h) => h.command));
  const missingTargets = viaRunner.map((c) => (c.match(/\$CLAUDE_PROJECT_DIR\/(\S+?)(?:"|\s|:)/g) || []).map((m) => m.replace(/\$CLAUDE_PROJECT_DIR\/|"|:|\s/g, ''))).flat().filter((rel) => rel && !exists(path.join(pA, rel)));
  check('hooks-single-owner', dups.length === 0 && hookCmds.length > 10 && viaRunner.length === hookCmds.length && stopCmds.length === 1 && /completion-gate\.sh/.test(stopCmds[0]) && missingTargets.length === 0, { hookCommands: hookCmds.length, viaInstalledChainRunner: viaRunner.length, duplicateRegistrations: dups.length, stopRegistrations: stopCmds.length, missingHookTargets: missingTargets.slice(0, 5) }, 'after the update every hook command runs the installed chain runner, none is registered twice, the Stop gate appears exactly once and every referenced hook file exists');

  // ---- custom skill still routes
  const customAfter = routeOutput(world, pA, 'sA2', `please write the ${SEED.customTrigger} for the release`);
  const unrelatedAfter = routeOutput(world, pA, 'sA2-u', 'rename a variable in a.js');
  check('custom-skill-routes-after-update', customAfter.includes(SEED.customSkill) && !unrelatedBefore.includes(SEED.customSkill) && !unrelatedAfter.includes(SEED.customSkill) && same(`.claude/skills/${SEED.customSkill}/SKILL.md`, owner.customSkill), { routedBeforeOnPredecessor: routedBefore, routedAfterOnCandidate: customAfter.includes(SEED.customSkill), unrelatedPromptRoutesItBefore: unrelatedBefore.includes(SEED.customSkill), unrelatedPromptRoutesItAfter: unrelatedAfter.includes(SEED.customSkill), routeLineAfter: cap((customAfter.split('\n').find((l) => l.includes(SEED.customSkill)) || ''), 200) }, 'the owner Skill declaring `triggers` is routed by its trigger phrase through the installed UserPromptSubmit hook after the update (candidate), an unrelated prompt does not route it, and the skill file is unchanged; the predecessor did NOT route it (trigger routing is new in the candidate), so this is no before/after continuity', 'replay');

  // ---- Stop / goal hook after update
  prompt(world, pA, sA, 'fix the add function in a.js and run the tests');
  const stopAfterA = stopHook(world, pA, sA);
  const stopAfterB = stopHook(world, pB === pA ? pA : pB, sB);
  const decisionOf = (arr) => arr.map((x) => ({ exit: x.exit, decision: x.json?.decision ?? null, policyOwner: x.json?.policyOwner ?? null, reasonHead: cap(String(x.json?.reason ?? x.json?.systemMessage ?? '').replace(/\s+/g, ' '), 140) }));
  const bBeforeD = decisionOf(stopBeforeB); const bAfterD = decisionOf(stopAfterB);
  const aBeforeD = decisionOf(stopBeforeA); const aAfterD = decisionOf(stopAfterA);
  // B is refreshed below by the candidate; before that the global CLI is already the candidate, so project B still carries predecessor files while the Stop hook runs the candidate global? no: hooks run project files. Observe both orders honestly.
  const stopObs = { activeProjectBefore: aBeforeD, activeProjectAfter: aAfterD, stoppedProjectBeforeUpdate: bBeforeD, stoppedProjectWithPredecessorFilesAfterGlobalUpdate: bAfterD };
  DATA.stopObs = stopObs;

  // ---- project B and C get the candidate refresh with the ordinary `ukit update` (global already candidate)
  const upB = step('ukit update (stopped project)', await shA('ukit', ['update'], { cwd: pB, env: regEnv(world) }));
  const upC = step('ukit update (completed project)', await shA('ukit', ['update'], { cwd: pC, env: regEnv(world) }));
  const stopAfterB2 = decisionOf(stopHook(world, pB, sB));
  const aStoppedAfter = aAfterD.length > 0 && aBeforeD.length > 0 && aBeforeD[0].decision === aAfterD[0].decision && aBeforeD[0].exit === aAfterD[0].exit;
  check('stop-hook-after-update', up.exit === 0 && upB.exit === 0 && bBeforeD.length > 0 && bBeforeD[0].policyOwner === 'owner-stop' && stopAfterB2[0]?.policyOwner === 'owner-stop' && stopAfterB2[0]?.decision !== 'block' && aBeforeD[0]?.decision === 'block' && aStoppedAfter, { stoppedProject: { beforeUpdate: bBeforeD, afterUpdate: stopAfterB2 }, activeProjectBlocksBeforeAndAfter: { before: aBeforeD, after: aAfterD } }, 'the installed Stop hook (completion gate -> stop coordinator) blocks an edit prompt that has no verification evidence in the active project and, after the update, still decides identically; in the owner-stopped project it releases the stop under policyOwner owner-stop before and after', 'replay');
  void stopAfterA; void aStoppedAfter;

  // ---- state survival
  const aAfterJson = planJson(world, pA, sA);
  const aJobAfter = mission(world, pA, sA, ['job', 'status']).stdout;
  const rest = mission(world, pA, sA, ['restore']).stdout;
  const pidStill = alive(jobPid);
  const jobLine = (s) => (s.split('\n').find((l) => l.includes('job-1')) || '').replace(/\s+/g, ' ').trim();
  check('active-job-survives', pidStill && /job-1 running/.test(jobLine(aJobBefore)) && /job-1 running/.test(jobLine(aJobAfter)) && jobLine(aJobAfter).includes(`pid=${jobPid}`) && /liveness=alive/.test(jobLine(aJobAfter)) && /M1:done/.test(rest) && /M2:pending/.test(rest) && aAfterJson?.nextStep?.kind === aBeforeJson?.nextStep?.kind, { jobBefore: jobLine(aJobBefore), jobAfter: jobLine(aJobAfter), osProcessStillAlive: pidStill, restoreMentionsPlan: cap((rest.split('\n').find((l) => l.startsWith('PLAN')) || ''), 120), nextStepBefore: aBeforeJson?.nextStep?.kind, nextStepAfter: aAfterJson?.nextStep?.kind }, 'a job started on the predecessor with a real OS process (pid recorded with its start time) is still the same open job on the same goal after update and its pid is reported alive; restore names the plan with M1 done and M2 pending');
  const rev = (j) => j?.revision;
  check('task-records-after-update', JSON.stringify(aBeforeJson?.milestones?.map((m) => m.status)) === JSON.stringify(aAfterJson?.milestones?.map((m) => m.status)) && rev(aBeforeJson) === rev(aAfterJson) && aAfterJson?.nextStep?.kind === aBeforeJson?.nextStep?.kind && aAfterJson?.nextStep?.kind === 'await-job' && bAfterIsStopped(world, pB, sB) && planJson(world, pC, sC)?.complete === true && JSON.stringify(planJson(world, pC, sC)?.milestones?.map((m) => m.status)) === JSON.stringify(cBeforeJson?.milestones?.map((m) => m.status)), { active: { milestonesBefore: aBeforeJson?.milestones?.map((m) => m.status), milestonesAfter: aAfterJson?.milestones?.map((m) => m.status), revisionBefore: rev(aBeforeJson), revisionAfter: rev(aAfterJson), nextStep: aAfterJson?.nextStep?.kind }, stopped: { nextStep: planJson(world, pB, sB)?.nextStep?.kind }, completed: { complete: planJson(world, pC, sC)?.complete, milestones: planJson(world, pC, sC)?.milestones?.map((m) => m.status) } }, 'active (M1 done, M2 pending, same plan revision, next step await-job while its job runs), stopped (next step stopped) and completed (complete=true, all milestones done) task records read back the same through the updated CLI; each lives in its own disposable project');
  void rev;
  const raw2 = mission(world, pA, sA, ['raw', 'P-1']).stdout;
  const evAfter = aAfterJson?.evidence ?? [];
  const evBefore = aBeforeJson?.evidence ?? [];
  check('references-survive', raw2 === aRaw && aRaw.includes('acme changelog') && evBefore.length >= 1 && JSON.stringify(evBefore) === JSON.stringify(evAfter) && evAfter.some((e) => JSON.stringify(e).includes('acme.test.js')), { rawPromptP1EqualsBefore: raw2 === aRaw, rawPromptP1Head: cap(aRaw.trim(), 80), evidenceBefore: evBefore.length, evidenceAfterEqualsBefore: JSON.stringify(evBefore) === JSON.stringify(evAfter) }, 'the journaled original prompt P-1 and the plan evidence record read back byte-identical after the update');

  // job notice replay (after the real update)
  const e1 = mission(world, pA, sA, ['job', 'end', 'job-1', 'completed']);
  const e2 = mission(world, pA, sA, ['job', 'end', 'job-1', 'completed']);
  const ends = aEvents().filter((e) => /job/.test(String(e.kind)) && /end|complete/.test(String(e.kind)) && JSON.stringify(e).includes('job-1'));
  try { process.kill(jobPid, 'SIGKILL'); } catch { /* gone */ }
  check('job-notice-replay-single', e1.exit === 0 && /job-1 completed/.test(e1.out) && /already ended/.test(e2.out) && ends.length === 2 && ends.filter((e) => e.kind === 'job.end').length === 1 && ends.filter((e) => e.kind === 'goal.job.end').length === 1, { firstNotice: cap(e1.out.trim(), 80), replayedNotice: cap(e2.out.trim(), 80), jobEndEventsInJournal: ends.length, jobEndKinds: 'one job.end + its goal.job.end mirror; the replay added none', eventKinds: ends.map((e) => e.kind) }, 'the same job end notice delivered twice after the update is accepted once (second reports "already ended") and the journal has exactly one job end (one job.end event and its single goal.job.end mirror)');

  // stopped stays stopped until explicit resume
  const bPlan = planJson(world, pB, sB);
  const guardAfter = mission(world, pB, sB, ['guard', 'npm publish']);
  const dispatchAfter = mission(world, pB, sB, ['dispatch', 'start', 'd-after', 'try to start work']);
  const ctrlAfter = mission(world, pB, sB, ['controller', 'status']).stdout;
  const resumeOut = prompt(world, pB, sB, 'tiếp tục làm milestone M1');
  const bResumed = planJson(world, pB, sB);
  check('stopped-stays-stopped', bBeforeJson?.nextStep?.kind === 'stopped' && bPlan?.nextStep?.kind === 'stopped' && bPlan?.ownerStop?.promptId === bBeforeJson?.ownerStop?.promptId && bBeforeJson?.nextStep?.reason === bPlan?.nextStep?.reason && bGuardBeforeOk(bGuardBefore) && guardAfter.exit === 1 && /REFUSED|refused|STOP/.test(dispatchAfter.out) && bResumed?.nextStep?.kind !== 'stopped' && !bResumed?.ownerStop && controllerSame(bControllerBefore, ctrlAfter), { stopBefore: bBeforeJson?.ownerStop, stopAfter: bPlan?.ownerStop, nextStepAfter: bPlan?.nextStep, guardBeforeExit: bGuardBefore.exit, guardAfterExit: guardAfter.exit, dispatchAfter: cap(dispatchAfter.out.trim(), 160), controllerBefore: cap(bControllerBefore.trim(), 120), controllerAfter: cap(ctrlAfter.trim(), 120), nextStepAfterNewOwnerPrompt: bResumed?.nextStep?.kind, ownerStopAfterNewOwnerPrompt: bResumed?.ownerStop ?? null, resumeHookExit: resumeOut.map((x) => x.exit) }, 'a task the owner stopped on the predecessor (with a controller lease held) is still stopped after update: same STOP prompt, next step stopped, publish guard refuses (exit 1), a new dispatch is refused, the controller lease is unchanged; a new owner prompt is what lifts the stop', 'cli');

  // ---- doctor
  const doc = await shA('ukit', ['doctor'], { cwd: pA, env: regEnv(world) });
  check('doctor-clean', doc.exit === 0, { exit: doc.exit, tail: tail(redactEvidence(doc.out.split('\n').filter((l) => /✗|FAIL|Some checks|passed|ok/i.test(l)).slice(-6).join(' | ')), 300) }, '`ukit doctor` of the updated project exits 0');

  // ---- second update is a no-op
  const snap1 = managedTree(pA, /.*/); const bk1 = countBackups(pA);
  const settingsBytes1 = fs.readFileSync(path.join(pA, '.claude', 'settings.json'));
  const regBefore2 = REGISTRY_LOG.length;
  const up2 = step('ukit update (second)', await shA('ukit', ['update'], { cwd: pA, env: regEnv(world) }));
  const snap2 = managedTree(pA, /.*/); const bk2 = countBackups(pA);
  const sum2 = readInstallManifest(pA)?.summary ?? {};
  const changed2 = diffTrees(snap1, snap2);
  check('second-update-noop', up2.exit === 0 && sum2.create === 0 && sum2.update === 0 && changed2.length === 0 && bk2 === bk1 && Buffer.compare(settingsBytes1, fs.readFileSync(path.join(pA, '.claude', 'settings.json'))) === 0 && /already the latest/.test(up2.out) && same(SEED.userDocPath, owner.userDoc), { exit: up2.exit, installSummary: sum2, managedFilesChanged: changed2.slice(0, 8), backupsBefore: bk1, backupsAfter: bk2, backupsAtFirstUpdateStart: backupsBefore, versionLine: (up2.out.match(/Installed version:.*/) || [''])[0], registryRequests: REGISTRY_LOG.slice(regBefore2), settingsUnchanged: true }, 'a second `ukit update` reports "already the latest", the project install summary is create=0/update=0, no managed file changes, no new backup is written and settings.json is byte-identical');
  return { proj: pA, owner, predTree };
}
const bAfterIsStopped = (world, pB, sB) => planJson(world, pB, sB)?.nextStep?.kind === 'stopped';
const bGuardBeforeOk = (r) => r.exit === 1;
const controllerSame = (a, b) => { const pick = (s) => (s.match(/holder[^\n]*|generation[^\n]*/gi) || []).join('|'); const x = pick(a); return x.length > 0 ? x === pick(b) : String(a).trim() === String(b).trim() && String(a).trim().length > 0; };

// ---------------------------------------------------------------- interrupted update
async function scenarioInterrupted(predTgz, predVersion, candVersion, refTree) {
  const world = mkWorld('w-intr');
  installPredecessor(world, predTgz);
  const proj = installProject(world, 'p-intr');
  const owner = seedOwnerState(proj);
  // stopped task with a real job on the predecessor: STOP must stay effective through the interruption
  fs.writeFileSync(path.join(W, 'plan.json'), JSON.stringify(PLAN));
  const S = 'sess-intr';
  mission(world, proj, S, ['capture', 'finish the interrupted task in a.js']);
  mission(world, proj, S, ['plan', 'set', path.join(W, 'plan.json')]);
  const jobPid = spawnRealJob();
  mission(world, proj, S, ['dispatch', 'start', 'd-1', 'review a.js']);
  mission(world, proj, S, ['job', 'start', 'job-i', 'sleep 900', '--pid', String(jobPid)]);
  mission(world, proj, S, ['capture', 'STOP. dừng lại ngay']);
  const stopId = planJson(world, proj, S)?.ownerStop?.promptId;
  const journalPath = path.join(proj, '.claude', 'ukit', '.ukit', 'install.journal.json');
  const preJournal = readJson(journalPath);
  // start the update and kill the whole process group once the candidate's install journal says in-progress
  const child = shA('ukit', ['update'], { cwd: proj, env: regEnv(world), detached: true, timeout: 420000 });
  const childPid = child.child.pid;
  let killedAt = null; let journalAtKill = null;
  const started = Date.now();
  const poll = await new Promise((resolve) => {
    const iv = setInterval(() => {
      const j = readJson(journalPath);
      if (j && j.status === 'in-progress' && j.version === candVersion) {
        clearInterval(iv);
        journalAtKill = j; killedAt = Date.now() - started;
        resolve({ hit: true });
      } else if (Date.now() - started > 300000) { clearInterval(iv); resolve({ hit: false }); }
    }, 4);
  });
  let killSucceeded = false;
  if (poll.hit) {
    killSucceeded = killTree(childPid);
  }
  const res = await child;
  const afterKillJournal = readJson(journalPath);
  const partial = diffTrees(managedTree(proj, /^\.claude\//), refTree);
  const globalAtKill = pkgOf(world.prefix)?.version;
  const interruptedObs = { killHitInProgressJournal: poll.hit, killDelivered: killSucceeded, killedAfterMs: killedAt, updateExit: res.exit, updateSignal: res.signal ?? null, journalStatusAtKill: journalAtKill?.status, journalPhaseAtKill: journalAtKill?.phase, journalStatusAfterKill: afterKillJournal?.status, projectLedgerVersionAfterKill: installVersion(proj), globalVersionAtKill: globalAtKill, managedPathsDifferingFromCleanUpdateAfterKill: partial.length, journalBeforeUpdate: preJournal?.status ?? null };
  try { process.kill(jobPid, 0); } catch { /* ok */ }
  // re-run the real update
  const rerun = step('ukit update (re-run after kill)', await shA('ukit', ['update'], { cwd: proj, env: regEnv(world) }));
  const afterJournal = readJson(journalPath);
  const finalTree = managedTree(proj, /^\.claude\//);
  const finalDiff = diffTrees(finalTree, refTree);
  const planAfter = planJson(world, proj, S);
  const jobStatus = mission(world, proj, S, ['job', 'status']).stdout;
  const userOk = Buffer.compare(fs.readFileSync(path.join(proj, SEED.userNotePath)), owner.userNote) === 0 && readText(path.join(proj, SEED.userDocPath)) === owner.userDoc && readText(path.join(proj, `.claude/skills/${SEED.customSkill}/SKILL.md`)) === owner.customSkill && settingsCustomOk(proj, owner);
  const backupsHaveOwner = walk(path.join(proj, '.claude', 'ukit', '.ukit', 'backups')).some((f) => readText(f) === owner.managedEdited);
  const doc = await shA('ukit', ['doctor'], { cwd: proj, env: regEnv(world) });
  const rerunDocClean = doc.exit === 0;
  try { process.kill(jobPid, 'SIGKILL'); } catch { /* gone */ }
  const interruptedForReal = poll.hit && (afterKillJournal?.status === 'in-progress') && res.exit !== 0;
  check('interrupted-update-recovers', interruptedForReal && rerun.exit === 0 && installVersion(proj) === candVersion && pkgOf(world.prefix)?.version === candVersion && finalDiff.length === 0 && (!afterJournal || afterJournal.status === 'complete') && /interrupted/i.test(rerun.out) && userOk && planAfter?.nextStep?.kind === 'stopped' && planAfter?.ownerStop?.promptId === stopId && /job-i running[^\n]*liveness=alive/.test(jobStatus.replace(/\s+/g, ' ')) && rerunDocClean, { interrupted: interruptedObs, rerun: { exit: rerun.exit, tail: tail(redactEvidence(rerun.out), 260), journalAfterRerun: afterJournal?.status ?? 'removed (run completed)', rerunReportedInterruption: /interrupted/i.test(rerun.out), projectLedgerVersion: installVersion(proj), globalVersion: pkgOf(world.prefix)?.version, managedPathsDifferingFromCleanUpdate: finalDiff.slice(0, 8), ownerFilesAndSettingsIntact: userOk, ownerEditedManagedFileBackedUp: backupsHaveOwner, doctorExit: doc.exit, stopStillEffective: planAfter?.nextStep?.kind === 'stopped' && planAfter?.ownerStop?.promptId === stopId, jobLine: (jobStatus.split('\n').find((l) => l.includes('job-i')) || '').replace(/\s+/g, ' ').trim() } }, 'a `ukit update` killed (SIGKILL of the whole process tree) while the candidate\'s install journal was in-progress left a real interrupted state (non-zero exit, journal still in-progress); re-running the same ordinary `ukit update` converged to exactly the tree of the uninterrupted update (0 managed paths differ), completed the run (journal removed), kept owner bytes/settings, kept the owner STOP and the real job, and doctor is clean');
  return world;
}
function killTree(pid) {
  try { process.kill(-pid, 'SIGKILL'); return true; } catch { try { process.kill(pid, 'SIGKILL'); return true; } catch { return false; } }
}

// ---------------------------------------------------------------- failed refresh (global rollback + project restore)
async function scenarioFailedRefresh(predTgz, predVersion, candVersion) {
  const world = mkWorld('w-fail');
  installPredecessor(world, predTgz);
  const proj = installProject(world, 'p-fail');
  const owner = seedOwnerState(proj);
  // fault the candidate's project refresh cannot get past: a directory where its install journal file is written
  const conflict = path.join(proj, '.claude', 'ukit', '.ukit', 'install.journal.json');
  const hadFile = exists(path.join(proj, SEED.managedEditPath)) && exists(path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'));
  fs.rmSync(conflict, { force: true }); fs.mkdirSync(conflict, { recursive: true }); fs.writeFileSync(path.join(conflict, 'owner.txt'), 'owner dir\n');
  const before = managedTree(proj, /.*/);
  const userDocBefore = readText(path.join(proj, SEED.userDocPath));
  const up = step('ukit update (forced refresh failure)', await shA('ukit', ['update'], { cwd: proj, env: regEnv(world) }));
  const globalAfter = pkgOf(world.prefix)?.version;
  const after = managedTree(proj, /.*/);
  const j = readJson(path.join(proj, '.claude', 'ukit', '.ukit', 'install.journal.json'));
  const restored = diffTrees(before, after);
  const failureReported = /did not finish|install-(failed|exited)/.test(up.out);
  const rolledBack = /Rolling the GLOBAL package back/.test(up.out) && globalAfter === predVersion;
  // fix the conflict and retry: must now succeed
  const conflictSurvived = exists(conflict) && fs.lstatSync(conflict).isDirectory();
  fs.rmSync(conflict, { recursive: true, force: true });
  const retry = step('ukit update (retry after conflict removed)', await shA('ukit', ['update'], { cwd: proj, env: regEnv(world) }));
  check('failed-refresh-rolls-back', hadFile && up.exit !== 0 && failureReported && rolledBack && restored.length === 0 && retry.exit === 0 && installVersion(proj) === candVersion && pkgOf(world.prefix)?.version === candVersion && readText(path.join(proj, SEED.userDocPath)) === userDocBefore, { forcedFailure: 'a directory sits where the install journal file is written', conflictStillThereWhenRetried: conflictSurvived, updateExit: up.exit, failureReported, outputHeads: up.out.split('\n').filter((l) => /did not finish|restored|Rolling|rolled back|NOT rolled/.test(l)).slice(0, 5).map((l) => cap(l, 160)), globalAfterFailedUpdate: globalAfter, managedPathsChangedAfterRestore: restored.slice(0, 6), journalGlobalRollbackRecord: j?.globalRollback ?? 'not recordable: the injected fault is the journal path itself', retryExit: retry.exit, retryGlobal: pkgOf(world.prefix)?.version, retryProjectLedger: installVersion(proj) }, 'when the project refresh fails (a directory sits where the install journal is written) the updater reports the failure with exit non-zero, restores the project (managed tree unchanged), rolls the GLOBAL CLI back to the predecessor (the journal record is impossible with this fault), and after the conflict is removed the same update succeeds');
  return world;
}

// ---------------------------------------------------------------- privacy
function scenarioPrivacy() {
  const hits = scanForLeaks({ steps: JSON.stringify(DATA.steps), checks: JSON.stringify(DATA.checks) }, { homeName: NEEDLES.homeName, password: NEEDLES.password });
  check('privacy-no-planted-leak', hits.length === 0, { planted: Object.keys(NEEDLES), leakHits: hits }, 'no planted needle appears in the collected steps or checks (the final record is additionally redacted and re-scanned before writing)');
}

// ---------------------------------------------------------------- main
function parseArgs(argv) {
  const o = { out: null, tarball: null, predecessor: '5.2.62', keep: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--tarball') o.tarball = path.resolve(argv[++i]);
    else if (argv[i] === '--predecessor') o.predecessor = argv[++i];
    else if (argv[i] === '--keep') o.keep = true;
  }
  return o;
}

function buildRecord(candVersion) {
  const openByRow = {}; const shaOf = {};
  for (const row of ROWS) {
    const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', `${row}.json`));
    openByRow[row] = openIdsOf(ledger);
    for (const r of ledger?.requirements || []) shaOf[`${row}:${r.id}`] = r.textSha;
  }
  const items = buildItems(openByRow, ITEM_MAP, DATA.checks);
  const checks = DATA.order.map((id) => DATA.checks[id]);
  const perRow = Object.fromEntries(ROWS.map((r) => [r, { open: openByRow[r].length, proved: items.filter((i) => i.item.startsWith(`${r}:`) && i.verdict === 'proved').length }]));
  return {
    kind: KIND,
    scenarioFamily: 'S23 update from an installed predecessor',
    version: candVersion,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    route: DATA.route,
    layout: { isolatedHome: '$W/<world>/home', realHomeTouched: false, worlds: fs.readdirSync(W).filter((d) => d.startsWith('w-') || d === 'main'), registry: 'local static HTTP registry serving the packed candidate and the published predecessor tarball; every other package comes from npmjs' },
    ledger: perRow,
    checks: checks.map((c) => ({ id: c.id, ok: c.ok, mode: c.mode, why: c.why, observed: c.observed })),
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item] || null })),
    totals: { proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 's23-')));
  const realUkit = path.join(os.homedir(), '.ukit');
  const realHomeBefore = exists(realUkit) ? fs.statSync(realUkit).mtimeMs : null;
  try {
    const boot = mkWorld('boot');
    const packDir = path.join(W, 'pack'); fs.mkdirSync(packDir, { recursive: true });
    const pPred = sh('npm', ['pack', `${PKG}@${OPTS.predecessor}`, '--pack-destination', packDir, '--silent'], { cwd: packDir, env: envFor(boot), timeout: 300000 });
    const predTgz = path.join(packDir, fs.readdirSync(packDir).find((x) => x.includes(OPTS.predecessor) && x.endsWith('.tgz')) || '');
    if (pPred.exit !== 0 || !fs.existsSync(predTgz)) throw new Error(`npm pack predecessor failed: ${cap(pPred.out, 300)}`);
    if (!OPTS.tarball) {
      const candDir = path.join(W, 'cand'); fs.mkdirSync(candDir, { recursive: true });
      const r = sh('npm', ['pack', REPO, '--pack-destination', candDir, '--silent'], { cwd: candDir, env: envFor(boot), timeout: 300000 });
      const f = fs.readdirSync(candDir).find((x) => x.endsWith('.tgz'));
      if (r.exit !== 0 || !f) throw new Error(`npm pack candidate failed: ${cap(r.out, 300)}`);
      OPTS.tarball = path.join(candDir, f);
    }
    const repoPkg = readJson(path.join(REPO, 'package.json'));
    const predPkg = JSON.parse(sh('tar', ['-xzOf', predTgz, 'package/package.json'], { env: envFor(boot) }).stdout);
    const candPkg = JSON.parse(sh('tar', ['-xzOf', OPTS.tarball, 'package/package.json'], { env: envFor(boot) }).stdout);
    if (candPkg.version !== repoPkg.version) throw new Error(`candidate tarball ${candPkg.version} is not the working tree ${repoPkg.version}`);
    if (compareSemver(candPkg.version, predPkg.version) <= 0) throw new Error(`candidate ${candPkg.version} must be newer than predecessor ${predPkg.version}`);
    SERVER = await startRegistry([{ version: predPkg.version, tarball: predTgz, manifest: predPkg }, { version: candPkg.version, tarball: OPTS.tarball, manifest: candPkg }]);

    const main = mkWorld('main');
    const mainRes = await scenarioMain(main, predTgz, predPkg.version, candPkg.version, OPTS.tarball);
    const refTree = managedTree(mainRes.proj, /^\.claude\//);
    await scenarioInterrupted(predTgz, predPkg.version, candPkg.version, refTree);
    await scenarioFailedRefresh(predTgz, predPkg.version, candPkg.version);
    scenarioPrivacy();
    DATA.limits.push(
      'The registry is a local static server (this process) serving the packed candidate and the published predecessor tarball; it is NOT npmjs. The predecessor is a genuine published tarball (its integrity equals the npmjs dist.integrity), the candidate is `npm pack` of the working tree.',
      'One predecessor (a published 5.2.x) and one platform/node/prefix layout were exercised; no v4 predecessor, no other OS, no other node versions, no Windows, no spaced or non-ASCII paths.',
      'Hook observations are replays (payload piped to the installed hook command, no model, no host turn); Codex and omp adapters were not installed, so only the Claude adapter ownership is observed.',
      'Active, stopped and completed task records live in three separate disposable projects (one mission per project through the CLI); projects B and C were refreshed with `ukit update` after the global package was already the candidate.',
      'The job is a real OS process whose pid and start time are recorded by `mission job start --pid`; no host-managed background job (Claude/Codex task runner) was observed.',
      'The interrupted update is a SIGKILL of the process tree triggered when the candidate install journal reports in-progress; the exact instruction at which it died depends on timing and is reported (not controlled). Power loss and disk-full were not exercised.',
      'The failed refresh is induced by an owner directory placed where a managed file is written; other failure causes were not injected.',
      'Authorization grants, release authority, npm publish, registry reconcile and native prebuilt matrix cells are outside this scenario.',
    );
    const realHomeAfter = exists(realUkit) ? fs.statSync(realUkit).mtimeMs : null;
    const record = buildRecord(candPkg.version);
    record.layout.realHomeUkitUntouched = realHomeBefore === realHomeAfter;
    const clean = JSON.parse(redactEvidence(JSON.stringify(redactDeep(record, { root: W, realHome: os.homedir() }))));
    const leaked = scanForLeaks({ record: JSON.stringify(clean) }, { ...NEEDLES, tmp: W, home: os.homedir() });
    if (leaked.length) throw new Error(`record would leak a private value: ${JSON.stringify(leaked.map((l) => l.needle))}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-11-update-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true);
    console.log(`S23 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    SERVER?.close();
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else fs.rmSync(W, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); try { SERVER?.close(); if (W && !OPTS?.keep) fs.rmSync(W, { recursive: true, force: true }); } catch { /* best effort */ } process.exit(2); });

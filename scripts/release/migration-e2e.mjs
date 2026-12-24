#!/usr/bin/env node
// Real v3 -> v4 migration end-to-end harness (maintainer-only; NOT shipped in npm — see package.json "files").
//
// For every cohort (a real published v3 version): isolated HOME + npm prefix + git project, install the OLD
// package globally from the npm registry, run its real `ukit install`, add owner customizations, then run the
// OLD CLI's real `ukit update` against a local scoped registry that serves THIS checkout's `npm pack` tarball
// (so the old updater does exactly what it does for users: `npm install -g @ngockhoale/ukit`, then runs the
// freshly installed global bin's `install` in the project). Then assert the migration outcome.
//
// Usage: node scripts/release/migration-e2e.mjs [--versions a,b,c]      (results JSON on stdout, logs on stderr)
// Needs network access to the npm registry. Exit 0 only when every assertion in every cohort passes.

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = '@ngockhoale/ukit';
export const DEFAULT_VERSIONS = ['3.4.79', '3.9.0', '3.10.4'];
const V3_TABLE = JSON.parse(fs.readFileSync(path.join(REPO, 'src', 'core', 'data', 'v3-published-hashes.json'), 'utf8')).files;
const log = (m) => process.stderr.write(`[migration-e2e] ${m}\n`);

function run(cmd, args, { cwd, env, input, timeout: timeoutMs = 300000 } = {}) {
  const r = spawnSync(cmd, args, { cwd, env, input: input ?? '', encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status ?? (r.error ? -1 : 1), stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error?.message };
}

function walk(dir, base = dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (rel === '.git' || rel.startsWith('.git/') || rel.startsWith('.cache')) continue;
    if (e.isDirectory()) walk(full, base, out);
    else out.push(rel);
  }
  return out;
}

const VOLATILE = [/^\.ukit\/storage\//, /install\.json$/, /\.ukit-backup/, /^\.claude\/ukit\/\.ukit\/(backups|snapshots)\//, /^\.ukit\/(backups|snapshots)\//, /\.journal\.json$/];
function treeDigest(root) {
  const out = {};
  for (const rel of walk(root)) {
    if (VOLATILE.some((re) => re.test(rel))) continue;
    try { out[rel] = crypto.createHash('sha1').update(fs.readFileSync(path.join(root, rel))).digest('hex'); } catch { out[rel] = 'unreadable'; }
  }
  return out;
}
const diffDigest = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();

function installJsonPath(root) { return path.join(root, '.claude', 'ukit', '.ukit', 'install.json'); }
function readInstall(root) { try { return JSON.parse(fs.readFileSync(installJsonPath(root), 'utf8')); } catch { return null; } }
const entryPath = (e) => (typeof e === 'string' ? e : e?.p);

function packCheckout(dest) {
  const r = run('npm', ['pack', '--ignore-scripts', '--pack-destination', dest, '--json'], { cwd: REPO, timeout: 600000 });
  if (r.status !== 0) throw new Error(`npm pack failed: ${r.stderr.slice(-400)}`);
  const info = JSON.parse(r.stdout)[0];
  return { file: path.join(dest, info.filename), version: info.version ?? JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version };
}

// Scoped registry that serves only the local tarball as `latest` of @ngockhoale/ukit (other packages, e.g.
// `yaml`, still resolve from the real registry because only the @ngockhoale scope is redirected).
export function serveRegistry({ file, version }) {
  const buf = fs.readFileSync(file);
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (url.endsWith('.tgz')) { res.setHeader('content-type', 'application/octet-stream'); res.end(buf); return; }
      if (url === `/${PKG}`) {
        const port = server.address().port;
        const dist = {
          tarball: `http://127.0.0.1:${port}/${path.basename(file)}`,
          shasum: crypto.createHash('sha1').update(buf).digest('hex'),
          integrity: `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`,
        };
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ name: PKG, 'dist-tags': { latest: version }, versions: { [version]: { ...manifest, dist } } }));
        return;
      }
      res.statusCode = 404; res.end('{}');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

// The harness drives everything with synchronous child runs (they block its event loop), so the registry must live in its own process.
async function startRegistry(packed) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve', packed.file, packed.version], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.once('data', (d) => resolve(Number(String(d).trim())));
  });
  return { server: { close: () => child.kill() }, port };
}

function addCustomizations(root, preInstall) {
  const info = { applied: [], skipped: [] };
  const files = (preInstall?.files ?? []).map(entryPath).filter(Boolean);
  const skill = files.find((p) => /^\.claude\/skills\/[^/]+\/SKILL\.md$/.test(p));
  const mark = '\n<!-- OWNER CUSTOM EDIT: must survive migration -->\n';
  if (skill) {
    fs.appendFileSync(path.join(root, skill), mark);
    info.managedSkill = skill; info.applied.push('managed-skill-edit');
  } else info.skipped.push('managed-skill-edit (none found)');
  // Owner-modified copy of a known published v3 file: provenance prune must keep it (bytes no longer match).
  const legacy = files.find((p) => Object.hasOwn(V3_TABLE, p) && p !== skill && /\.(md|txt)$/.test(p));
  if (legacy) {
    fs.appendFileSync(path.join(root, legacy), '\nOWNER MODIFIED LEGACY COPY\n');
    info.modifiedLegacy = legacy; info.applied.push('modified-legacy-file');
  } else info.skipped.push('modified-legacy-file (cohort ships no provenance-known text file)');
  const userSkill = '.claude/skills/my-user-skill/SKILL.md';
  fs.mkdirSync(path.join(root, path.dirname(userSkill)), { recursive: true });
  fs.writeFileSync(path.join(root, userSkill), '---\nname: my-user-skill\ndescription: owner skill\n---\nOwner content.\n');
  info.userSkill = userSkill; info.applied.push('user-skill');
  const sp = path.join(root, '.claude', 'settings.json');
  const settings = JSON.parse(fs.readFileSync(sp, 'utf8'));
  settings.hooks ??= {};
  settings.hooks.PostToolUse ??= [];
  settings.hooks.PostToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', command: 'node /opt/third-party/audit-hook.js' }] });
  settings.hooks.Stop ??= [];
  settings.hooks.Stop.push({ hooks: [{ type: 'command', command: 'node /opt/third-party/stop-notify.js' }] });
  fs.writeFileSync(sp, `${JSON.stringify(settings, null, 2)}\n`);
  info.applied.push('third-party-hooks');
  const mem = path.join(root, 'docs', 'MEMORY.md');
  fs.mkdirSync(path.dirname(mem), { recursive: true });
  fs.appendFileSync(mem, '\n## Owner decisions\n- OWNER-MEMORY-SENTINEL-42: keep Postgres.\n');
  info.applied.push('memory-doc');
  // Owner STOP / mission state: only the v3 mission store (if this version has one) — recorded as skipped otherwise.
  info.skipped.push('owner-stop/mission (no non-interactive way to create it in v3; covered by unit suites)');
  return info;
}

async function runCohort(version, ctx) {
  const base = fs.mkdtempSync(path.join(ctx.tmp, `c-${version}-`));
  const home = path.join(base, 'home'); const prefix = path.join(base, 'prefix'); const proj = path.join(base, 'proj');
  for (const d of [home, prefix, proj]) fs.mkdirSync(d, { recursive: true });
  const npmrcOld = path.join(base, 'npmrc-default');
  const npmrcLocal = path.join(base, 'npmrc-local');
  fs.writeFileSync(npmrcOld, '');
  fs.writeFileSync(npmrcLocal, `@ngockhoale:registry=http://127.0.0.1:${ctx.port}/\n`);
  const baseEnv = {
    ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_prefix: prefix, npm_config_cache: ctx.npmCache,
    NPM_CONFIG_USERCONFIG: npmrcOld, CI: '1', PATH: `${path.join(prefix, 'bin')}${path.delimiter}${process.env.PATH}`,
  };
  delete baseEnv.CLAUDE_PROJECT_DIR;
  const res = { version, base, assertions: {}, steps: {} };
  const A = (name, ok, detail) => { res.assertions[name] = { ok: Boolean(ok), ...(detail === undefined ? {} : { detail }) }; };
  const ukit = (args, env = baseEnv, opts = {}) => run('ukit', args, { cwd: proj, env, timeout: 600000, ...opts });

  let r = run('npm', ['install', '-g', `${PKG}@${version}`], { env: baseEnv });
  res.steps.installOld = r.status;
  if (r.status !== 0) { A('old-install-global', false, r.stderr.slice(-300)); return res; }
  run('git', ['init', '-q'], { cwd: proj, env: baseEnv });
  fs.writeFileSync(path.join(proj, 'package.json'), '{"name":"migration-fixture","version":"0.0.0"}\n');
  r = ukit(['install']);
  res.steps.oldProjectInstall = r.status;
  const before = readInstall(proj);
  A('old-project-install', r.status === 0 && before?.version === version, { status: r.status, installedVersion: before?.version });
  if (!before) return res;
  const beforePaths = (before.files ?? []).map(entryPath).filter(Boolean);
  res.steps.oldManagedFiles = beforePaths.length;
  const cust = addCustomizations(proj, before);
  res.steps.customizations = cust;

  // Real old-updater path: `ukit update` (old code) -> npm install -g @ngockhoale/ukit -> <global bin> install.
  r = ukit(['update'], { ...baseEnv, NPM_CONFIG_USERCONFIG: npmrcLocal });
  res.steps.oldUpdate = { status: r.status, tail: (r.stdout + r.stderr).slice(-600), full: r.stdout + r.stderr };
  const globalPkg = path.join(prefix, 'lib', 'node_modules', PKG, 'package.json');
  const globalVersion = fs.existsSync(globalPkg) ? JSON.parse(fs.readFileSync(globalPkg, 'utf8')).version : null;
  A('old-update-exit-0', r.status === 0, r.status);
  A('global-upgraded-to-checkout', globalVersion === ctx.version, { globalVersion, expected: ctx.version });

  const after = readInstall(proj);
  A('install-json-schemaVersion-2', after?.schemaVersion === 2, after?.schemaVersion);
  A('install-json-version-current', after?.version === ctx.version, after?.version);
  if (cust.managedSkill) {
    const txt = fs.existsSync(path.join(proj, cust.managedSkill)) ? fs.readFileSync(path.join(proj, cust.managedSkill), 'utf8') : '';
    // Managed skills are overwrite_with_backup: the owner edit must survive in place OR in a recoverable backup/snapshot.
    const hits = [];
    const ukitDir = path.join(proj, '.claude', 'ukit', '.ukit');
    for (const rel of walk(ukitDir)) {
      if (!/(^|\/)(backups|update-snapshots)\//.test(rel) || !rel.includes(cust.managedSkill)) continue;
      if (fs.readFileSync(path.join(ukitDir, rel), 'utf8').includes('OWNER CUSTOM EDIT')) hits.push(rel);
    }
    A('managed-skill-customization-preserved-or-backed-up', txt.includes('OWNER CUSTOM EDIT') || hits.length > 0, { skill: cust.managedSkill, inPlace: txt.includes('OWNER CUSTOM EDIT'), backups: hits.slice(0, 3) });
  }
  A('user-skill-kept', fs.existsSync(path.join(proj, cust.userSkill)) && fs.readFileSync(path.join(proj, cust.userSkill), 'utf8').includes('Owner content.'));
  const memTxt = fs.existsSync(path.join(proj, 'docs/MEMORY.md')) ? fs.readFileSync(path.join(proj, 'docs/MEMORY.md'), 'utf8') : '';
  A('memory-doc-preserved', memTxt.includes('OWNER-MEMORY-SENTINEL-42'));
  let settings = {};
  try { settings = JSON.parse(fs.readFileSync(path.join(proj, '.claude/settings.json'), 'utf8')); } catch { /* assertion below fails */ }
  const cmds = (ev) => (settings.hooks?.[ev] ?? []).flatMap((g) => (g.hooks ?? []).map((h) => h.command ?? ''));
  A('third-party-hooks-kept', cmds('PostToolUse').some((c) => c.includes('/opt/third-party/audit-hook.js')) && cmds('Stop').some((c) => c.includes('/opt/third-party/stop-notify.js')));
  const stopCmds = ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle'].flatMap(cmds);
  // v3 called the gate scripts directly. v5 has its own Stop chain (hook-chain-runner), which must be exactly the one of the template.
  const direct = (c) => /\.claude\/hooks\/(completion-gate|task-watchdog)/.test(c) && !c.includes('hook-chain-runner.mjs');
  const shipped = (JSON.parse(fs.readFileSync(path.join(REPO, 'template_project/.claude/settings.json'), 'utf8').replace(/\{\{[^}]+\}\}/g, '0')).hooks?.Stop ?? []).flatMap((g) => g.hooks.map((h) => h.command));
  const ownStop = cmds('Stop').filter((c) => !c.includes('/opt/third-party/'));
  A('legacy-stop-gate-registration-removed', !stopCmds.concat(...['PreToolUse', 'PostToolUse', 'UserPromptSubmit'].map(cmds)).some(direct) && shipped.length > 0 && JSON.stringify(ownStop) === JSON.stringify(shipped), stopCmds);
  // Orphans: v3 managed paths absent from the new ownership record but still on disk in active discovery paths.
  const afterPaths = new Set((after?.files ?? []).map(entryPath).filter(Boolean));
  const ACTIVE = /^\.claude\/(hooks|skills|agents|commands)\//;
  // Provenance cleanup: unmodified published v3 files (e.g. canvas-design fonts, root-cause-tracing) must be gone;
  // the one owner-modified copy must still be there with its edit.
  const knownLeft = beforePaths.filter((p) => Object.hasOwn(V3_TABLE, p) && p !== cust.modifiedLegacy && p !== cust.managedSkill && fs.existsSync(path.join(proj, p)));
  A('known-published-v3-files-pruned', knownLeft.length === 0, knownLeft.slice(0, 20));
  if (cust.modifiedLegacy) {
    const mp = path.join(proj, cust.modifiedLegacy);
    A('modified-legacy-file-kept', fs.existsSync(mp) && fs.readFileSync(mp, 'utf8').includes('OWNER MODIFIED LEGACY COPY'), cust.modifiedLegacy);
  }
  const orphans = beforePaths.filter((p) => ACTIVE.test(p) && !afterPaths.has(p) && fs.existsSync(path.join(proj, p)) && p !== cust.managedSkill);
  // Owner-safety design (M5-S2): v3 recorded no content hash for these, so UKit cannot prove them unmodified and
  // keeps them and names each one it kept. Anything else left behind (hashed, or silently kept) is a bug.
  const hadHash = new Set((before.files ?? []).filter((e) => typeof e === 'object' && typeof e.h === 'string').map((e) => e.p));
  const updateOut = res.steps.oldUpdate.full;
  const told = (p) => updateOut.split('\n').some((l) => l.includes(`kept obsolete path ${p}`) || (l.includes('Note: kept: owner-modified') && l.includes(`(${p})`)));
  const unexplained = orphans.filter((p) => hadHash.has(p) || Object.hasOwn(V3_TABLE, p) && p !== cust.modifiedLegacy || !told(p));
  res.steps.keptUnhashedLegacyFiles = orphans.length - unexplained.length;
  A('no-unexplained-v3-orphans-in-active-paths', unexplained.length === 0, unexplained.slice(0, 20));
  const settingsRefs = JSON.stringify(settings.hooks ?? {}).match(/\.claude\/hooks\/[A-Za-z0-9._-]+/g) ?? [];
  const dangling = [...new Set(settingsRefs)].filter((p) => !fs.existsSync(path.join(proj, p)));
  A('no-dangling-hook-references', dangling.length === 0, dangling);

  const doctor = ukit(['doctor']);
  A('new-ukit-doctor-exit-0', doctor.status === 0, { status: doctor.status, tail: (doctor.stdout + doctor.stderr).slice(-300) });
  const status = ukit(['status']);
  A('new-ukit-status-exit-0', status.status === 0, { status: status.status, tail: (status.stdout + status.stderr).slice(-300) });

  const hookEnv = { ...baseEnv, CLAUDE_PROJECT_DIR: proj };
  const payload = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'mig-e2e', prompt: 'fix the failing unit test and review the diff', cwd: proj });
  const hook = run('bash', [path.join(proj, '.claude/hooks/skill-router.sh')], { cwd: proj, env: hookEnv, input: payload, timeout: 60000 });
  A('skill-router-hook-executes', hook.status === 0, { status: hook.status, out: hook.stdout.slice(0, 200), err: hook.stderr.slice(0, 200) });

  // Idempotence: a second install changes nothing outside volatile state.
  const d1 = treeDigest(proj);
  const again = ukit(['install']);
  const changed = diffDigest(d1, treeDigest(proj));
  A('rerun-install-idempotent', again.status === 0 && changed.length === 0, { status: again.status, changed: changed.slice(0, 20) });

  // Fault injection: leftover in-progress journal (killed mid-prune) must be reported and never delete owner files.
  const jp = path.join(path.dirname(installJsonPath(proj)), 'install.journal.json');
  fs.writeFileSync(jp, `${JSON.stringify({
    schemaVersion: 1, status: 'in-progress', phase: 'prune', startedAt: new Date().toISOString(), version: ctx.version,
    planned: [], pruned: [{ p: cust.userSkill, done: true }, { p: 'docs/MEMORY.md', done: true }],
  }, null, 2)}\n`);
  const fault = ukit(['install']);
  const faultOut = fault.stdout + fault.stderr;
  A('fault-journal-reported-interrupted', fault.status === 0 && /previous install\/update was interrupted/.test(faultOut), { status: fault.status });
  A('fault-owner-files-not-deleted', fs.existsSync(path.join(proj, cust.userSkill)) && fs.readFileSync(path.join(proj, 'docs/MEMORY.md'), 'utf8').includes('OWNER-MEMORY-SENTINEL-42'));
  A('fault-journal-cleared-after-recovery', !fs.existsSync(jp));

  delete res.steps.oldUpdate.full;
  res.pass = Object.values(res.assertions).every((a) => a.ok);
  return res;
}

export async function main(argv = process.argv.slice(2)) {
  if (argv[0] === '--serve') {
    const { port } = await serveRegistry({ file: argv[1], version: argv[2] });
    process.stdout.write(`${port}\n`);
    return new Promise(() => {});
  }
  const i = argv.indexOf('--versions');
  const versions = i >= 0 && argv[i + 1] ? argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_VERSIONS;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-migration-e2e-'));
  const npmCache = path.join(tmp, 'npm-cache');
  log(`packing checkout into ${tmp}`);
  const packed = packCheckout(tmp);
  const { server, port } = await startRegistry(packed);
  const results = { checkoutVersion: packed.version, tarball: packed.file, tmp, cohorts: [] };
  try {
    for (const v of versions) {
      log(`cohort ${v}`);
      try { results.cohorts.push(await runCohort(v, { tmp, port, npmCache, version: packed.version })); }
      catch (error) { results.cohorts.push({ version: v, pass: false, error: String(error?.stack ?? error) }); }
    }
  } finally { server.close(); }
  results.pass = results.cohorts.length > 0 && results.cohorts.every((c) => c.pass === true);
  // a failed run keeps its folder to look at; a passed one leaves nothing behind
  if (results.pass) { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); delete results.tmp; }
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  return results.pass ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 2; });
}

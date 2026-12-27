#!/usr/bin/env node
// Opt-in E2E: a real user's path through the PUBLIC npm registry (no local registry, no packed checkout).
//
// 1. `npm install -g @ngockhoale/ukit@<from>` (default: the version published just before `latest`)
// 2. `ukit install` + `ukit doctor` in a fresh git project
// 3. `ukit update` (the real updater: `npm install -g @ngockhoale/ukit` from the registry, then project reinstall)
// 4. global package == registry latest, project install.json == latest, `ukit doctor` clean, second update is a no-op
// 5. a user setting written before the update (router.defaultModel) is still read by the upgraded CLI (`ukit status`)
//
// --layout=simple (default) uses plain ASCII dirs; --layout=spaced puts HOME, the npm prefix and the project under a
// path with spaces and Vietnamese diacritics (the path shape Windows update reports involved).
//
// --registry=<url> asks another registry for this one package (packed-registry.mjs: a package that is not published yet).
// The record then names that address as `registry`; without the option it says the public registry.
//
// Isolated HOME/USERPROFILE, npm prefix and cache: nothing touches the real ~/.ukit, ~/.claude or global npm.
// Network: npm registry reads only, done by the npm CLI child processes (this script opens no socket).
// Used by .github/workflows/registry-consumer.yml (manual only) to cover Windows consumers.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmInvocation } from '../../src/core/npmCommand.js';
import { checkStaleManagedFiles, findDuplicateHooks, readInstallManifest } from './lib/update-hygiene.mjs';

const PKG = '@ngockhoale/ukit';

// Committed evidence must not carry per-machine temp roots or the operator's home path.
export function redactEvidence(text) {
  return String(text)
    .replace(/(?:\/private)?\/var\/folders\/[A-Za-z0-9_+-]{2}\/[A-Za-z0-9_+-]+\/T\b/g, '$TMPDIR')
    .replace(/-(?:private-)?var-folders-[A-Za-z0-9_+]{2}-[A-Za-z0-9_+]+-T-/g, '-$TMPDIR-')
    .replace(/\/(private\/)?tmp\/claude-\d+/g, '/$1tmp/claude-<uid>')
    .replace(/\/Users\/(?!<user>|runner\b|RUNNER)[^/\s"\\]+/g, '/Users/<user>')
    .replace(/\/home\/(?!<user>|runner\b)[^/\s"\\]+/g, '/home/<user>');
}
const TIMEOUT = 600000;
/** Whether this machine could compile the native program instead of using the shipped one. */
const rustOnPath = () => ['cargo', 'rustc'].some((c) => spawnSync(c, ['--version'], { timeout: 60000 }).status === 0);

function npm(args, opts) {
  const inv = npmInvocation(args, { env: opts.env });
  const r = spawnSync(inv.command, inv.args, { encoding: 'utf8', timeout: TIMEOUT, ...opts, ...inv.options });
  return { status: r.status, stdout: r.stdout || '', out: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}` };
}
function node(args, opts) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: TIMEOUT, ...opts });
  return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}` };
}
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const semver = (s) => s.split('.').map(Number);
const cmp = (a, b) => { const x = semver(a); const y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const globalRootOf = (prefix) => (process.platform === 'win32' ? path.join(prefix, 'node_modules') : path.join(prefix, 'lib', 'node_modules'));

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, base, out); else out.push(path.relative(base, f)); // symlinks (e.g. .codex/skills) are leaves
  }
  return out;
}
const fileDigest = (p) => {
  const st = fs.lstatSync(p);
  const data = st.isSymbolicLink() ? `symlink:${fs.readlinkSync(p)}` : st.isFile() ? fs.readFileSync(p) : `other:${st.mode}`;
  return crypto.createHash('sha1').update(data).digest('hex');
};
const hashTree = (dir) => Object.fromEntries(walk(dir).map((f) => [f, fileDigest(path.join(dir, f))]));
function projectVersion(proj) {
  for (const p of [path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'), path.join(proj, '.ukit', 'install.json'), path.join(proj, '.ukit', 'storage', 'install.json')]) {
    const j = readJson(p);
    if (j?.version || j?.ukitVersion) return j.version || j.ukitVersion;
  }
  return null;
}

const LAYOUTS = { simple: ['home', 'prefix', 'project'], spaced: ['Người dùng UKit/home dir', 'Người dùng UKit/npm prefix', 'Dự án thử/my project'] };
const USER_MODEL = 'owner-custom-model-regcons';

export function runRegistryConsumer({ from = null, log = console.log, keep = false, layout = 'simple', registry = null } = {}) {
  if (!LAYOUTS[layout]) throw new Error(`unknown layout ${layout} (simple|spaced)`);
  const checks = [];
  const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` -- ${detail}` : ''}`); };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-regcons-'));
  const [homeRel, prefixRel, projRel] = LAYOUTS[layout];
  const home = path.join(root, homeRel); const prefix = path.join(root, prefixRel); const cache = path.join(root, 'cache'); const proj = path.join(root, projRel);
  for (const d of [home, prefix, cache, proj]) fs.mkdirSync(d, { recursive: true });
  const realHome = os.homedir();
  const snapshotReal = () => ['.ukit', '.claude'].map((d) => { try { return fs.statSync(path.join(realHome, d)).mtimeMs; } catch { return null; } });
  const realBefore = snapshotReal();
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_prefix: prefix, npm_config_cache: cache, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
  for (const k of Object.keys(env)) if (/^npm_config_.*registry$/i.test(k)) delete env[k]; // public registry only
  if (registry) env['npm_config_@ngockhoale:registry'] = registry;
  const binDir = process.platform === 'win32' ? prefix : path.join(prefix, 'bin');
  const sub = { cwd: proj, env: { ...env, PATH: `${binDir}${path.delimiter}${process.env.PATH}` } };
  const ukit = path.join(globalRootOf(prefix), PKG, 'bin', 'ukit');
  const installedVersion = () => readJson(path.join(globalRootOf(prefix), PKG, 'package.json'))?.version;
  const result = { ok: false, checks, platform: `${process.platform}-${process.arch}`, os: `${os.type()} ${os.release()}`, node: process.version, layout, projectDir: proj, registry: registry ?? 'public', rustOnPath: rustOnPath(), from: null, latest: null, integrity: null };
  const statusModel = () => { const r = node([ukit, 'status'], sub); return (/^\s*(?:Router model|Model):\s+(\S+)/m.exec(r.out) || [])[1] ?? `status exit ${r.status}: ${r.out.slice(-200)}`; };
  try {
    const view = npm(['view', PKG, 'dist-tags.latest', 'versions', 'dist.integrity', '--json'], { env });
    const meta = JSON.parse(view.stdout.slice(view.stdout.indexOf('{')));
    const latest = meta['dist-tags.latest'];
    const stable = meta.versions.filter((v) => /^\d+\.\d+\.\d+$/.test(v) && cmp(v, latest) < 0).sort(cmp);
    const start = from ?? stable.at(-1);
    result.from = start; result.latest = latest; result.integrity = meta['dist.integrity'] ?? null;
    log(`registry latest ${latest}; starting from ${start}`);
    check('registry has a published version older than latest', Boolean(start) && cmp(start, latest) < 0, `${start} -> ${latest}`);

    const ig = npm(['install', '-g', `${PKG}@${start}`], { env });
    check(`npm install -g ${PKG}@${start} from the ${registry ? 'local' : 'public'} registry`, ig.status === 0 && installedVersion() === start, ig.status === 0 ? String(installedVersion()) : ig.out.slice(-400));
    check('ukit --version reports the installed version', node([ukit, '--version'], sub).out.trim().endsWith(start));

    const gi = spawnSync('git', ['init', '-q'], { ...sub, timeout: 60000 });
    check('git init succeeds (install needs a repo)', gi.status === 0, gi.error ? String(gi.error.message) : String(gi.stderr || '').slice(0, 200));
    const inst = node([ukit, 'install', '--tools=all'], sub);
    check('ukit install --tools=all succeeds', inst.status === 0, inst.status === 0 ? '' : inst.out.slice(-400));
    check('project install.json records the installed version', projectVersion(proj) === start, String(projectVersion(proj)));
    const d1 = node([ukit, 'doctor'], sub);
    check('ukit doctor clean before update', d1.status === 0, d1.status === 0 ? '' : d1.out.split('\n').filter((l) => /✗|FAIL|Some checks/.test(l)).join(' | ').slice(0, 400));

    const cfgPath = path.join(proj, '.ukit', 'storage', 'config.json');
    const cfg = readJson(cfgPath);
    check('runtime config.json exists after install', Boolean(cfg?.router), cfgPath);
    if (cfg?.router) { cfg.router.defaultModel = USER_MODEL; fs.writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`); }
    const before = statusModel();
    check(`old CLI ${start} reads the user setting`, before === USER_MODEL, before);

    const marker = 'OWNER-CUSTOM-SECTION-REGCONS';
    fs.appendFileSync(path.join(proj, 'CLAUDE.md'), `\n## Owner Notes\n${marker}\n`);

    const manifestBefore = readInstallManifest(proj);
    const up = node([ukit, 'update'], sub);
    log(up.out.split('\n').slice(-20).join('\n'));
    check('ukit update exits 0', up.status === 0);
    check('global package is registry latest after update', installedVersion() === latest, String(installedVersion()));
    check('project install.json is registry latest after update', projectVersion(proj) === latest, String(projectVersion(proj)));
    const dups = findDuplicateHooks(proj);
    check('no hook command registered twice after update', dups.length === 0, dups.slice(0, 4).map((d) => `${d.file} ${d.event}[${d.matcher}] x${d.count} ${d.command}${d.files.length > 1 ? ` (${d.files.join('+')})` : ''}`).join(' | '));
    const manifestAfter = readInstallManifest(proj);
    const sc = manifestBefore && manifestAfter ? checkStaleManagedFiles(proj, manifestBefore, manifestAfter) : null;
    const stale = sc ? sc.stale : ['install manifest missing before/after update'];
    // detail always shows what the check saw, so a pass with nothing retired is visible as such
    const seen = sc ? `retired=${sc.retired.length} removed=${sc.removed.length} ownerModified=${sc.ownerModified.length} unverifiable=${sc.unverifiable.length} stale=${sc.stale.length}` : '';
    check('no stale managed file left by update', stale.length === 0, [seen, stale.slice(0, 8).join(', ')].filter(Boolean).join(' | '));
    check('owner section in CLAUDE.md kept in place', fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8').includes(marker));
    const after = statusModel();
    check('upgraded CLI starts and reads the original user setting', after === USER_MODEL, after);
    const d2 = node([ukit, 'doctor'], sub);
    check('ukit doctor clean after update', d2.status === 0, d2.status === 0 ? '' : d2.out.split('\n').filter((l) => /✗|FAIL|Some checks/.test(l)).join(' | ').slice(0, 400));

    const volatile = /(^|[\\/])((\.claude[\\/]ukit[\\/]\.ukit[\\/](install\.json|update\.created\.json|update-snapshots|backups))|(\.ukit[\\/](storage[\\/](cli\.json|cache|journal|logs|runtime|mission|missions|events)|update-snapshots))|\.cache)([\\/]|$)/;
    const s1 = hashTree(proj);
    const up2 = node([ukit, 'update'], sub);
    check('second ukit update exits 0', up2.status === 0, up2.status === 0 ? '' : up2.out.slice(-300));
    const s2 = hashTree(proj);
    const changed = Object.keys({ ...s1, ...s2 }).filter((f) => s1[f] !== s2[f] && !volatile.test(f));
    check('second update changes no managed project file', changed.length === 0, changed.slice(0, 8).join(', '));
    check('real HOME untouched', JSON.stringify(snapshotReal()) === JSON.stringify(realBefore));
  } catch (e) {
    check('harness completed without an exception', false, String(e?.stack ?? e).slice(0, 400));
  } finally {
    if (keep) log(`kept ${root}`); else fs.rmSync(root, { recursive: true, force: true });
  }
  result.ok = checks.length > 0 && checks.every((c) => c.ok);
  return result;
}

// --fresh: a first-time user. `npm install -g @ngockhoale/ukit@<version>` (default: registry latest) into a clean
// isolated prefix, then `ukit install --tools=all` + `ukit doctor`, and the executable identity: the installed
// project's native binary is byte-identical (sha256) to the published package's prebuilds/manifest.json entry.
export function runRegistryFresh({ version = null, log = console.log, keep = false, layout = 'simple', registry = null } = {}) {
  if (!LAYOUTS[layout]) throw new Error(`unknown layout ${layout} (simple|spaced)`);
  const checks = [];
  const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` -- ${detail}` : ''}`); };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-regfresh-'));
  const [homeRel, prefixRel, projRel] = LAYOUTS[layout];
  const home = path.join(root, homeRel); const prefix = path.join(root, prefixRel); const cache = path.join(root, 'cache'); const proj = path.join(root, projRel);
  for (const d of [home, prefix, cache, proj]) fs.mkdirSync(d, { recursive: true });
  const realHome = os.homedir();
  const snapshotReal = () => ['.ukit', '.claude'].map((d) => { try { return fs.statSync(path.join(realHome, d)).mtimeMs; } catch { return null; } });
  const realBefore = snapshotReal();
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_prefix: prefix, npm_config_cache: cache, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
  for (const k of Object.keys(env)) if (/^npm_config_.*registry$/i.test(k)) delete env[k];
  if (registry) env['npm_config_@ngockhoale:registry'] = registry;
  const binDir = process.platform === 'win32' ? prefix : path.join(prefix, 'bin');
  const sub = { cwd: proj, env: { ...env, PATH: `${binDir}${path.delimiter}${process.env.PATH}` } };
  const pkgDir = path.join(globalRootOf(prefix), PKG);
  const ukit = path.join(pkgDir, 'bin', 'ukit');
  const result = { ok: false, mode: 'fresh', checks, platform: `${process.platform}-${process.arch}`, os: `${os.type()} ${os.release()}`, node: process.version, layout, projectDir: proj, registry: registry ?? 'public', rustOnPath: rustOnPath(), version: null, integrity: null };
  try {
    const view = npm(['view', version ? `${PKG}@${version}` : PKG, 'version', 'dist.integrity', '--json'], { env });
    const meta = JSON.parse(view.stdout.slice(view.stdout.indexOf('{')));
    const target = meta.version;
    result.version = target; result.integrity = meta['dist.integrity'] ?? null;
    check('registry resolves the requested version', Boolean(target) && (!version || target === version), `${version ?? 'latest'} -> ${target}`);
    const ig = npm(['install', '-g', `${PKG}@${target}`], { env });
    const installed = readJson(path.join(pkgDir, 'package.json'))?.version;
    check(`npm install -g ${PKG}@${target} into a clean prefix`, ig.status === 0 && installed === target, ig.status === 0 ? String(installed) : ig.out.slice(-400));
    check('ukit --version reports the published version', node([ukit, '--version'], sub).out.trim().endsWith(target));
    const gi = spawnSync('git', ['init', '-q'], { ...sub, timeout: 60000 });
    check('git init succeeds (install needs a repo)', gi.status === 0, gi.error ? String(gi.error.message) : String(gi.stderr || '').slice(0, 200));
    const inst = node([ukit, 'install', '--tools=all'], sub);
    check('ukit install --tools=all succeeds', inst.status === 0, inst.status === 0 ? '' : inst.out.slice(-400));
    check('project install.json records the published version', projectVersion(proj) === target, String(projectVersion(proj)));
    const d1 = node([ukit, 'doctor'], sub);
    check('ukit doctor clean on the fresh install', d1.status === 0, d1.status === 0 ? '' : d1.out.split('\n').filter((l) => /✗|FAIL|Some checks/.test(l)).join(' | ').slice(0, 400));
    for (const f of ['CLAUDE.md', 'AGENTS.md', '.claude/settings.json', '.claude/ukit/index/build-index.mjs', '.ukit/storage/config.json']) {
      check(`installed project has ${f}`, fs.existsSync(path.join(proj, f)));
    }
    const nativeManifest = readJson(path.join(proj, '.claude', 'ukit', 'native', 'manifest.json'));
    const published = readJson(path.join(pkgDir, 'prebuilds', 'manifest.json'));
    const entry = nativeManifest?.target ? published?.targets?.[nativeManifest.target] : null;
    const bin = nativeManifest?.target ? path.join(proj, '.claude', 'ukit', 'native', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native') : null;
    const binSha = bin && fs.existsSync(bin) ? crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex') : null;
    check('installed native binary is byte-identical to the published prebuild', Boolean(entry) && binSha === entry.sha256 && nativeManifest.version === published.version, `${nativeManifest?.target ?? 'no target'} ${binSha ?? 'no binary'}`);
    const b = node([path.join(proj, '.claude', 'ukit', 'index', 'build-index.mjs')], sub);
    check('installed index helper runs (build-index)', b.status === 0, b.status === 0 ? '' : b.out.slice(-300));
    check('real HOME untouched', JSON.stringify(snapshotReal()) === JSON.stringify(realBefore));
  } catch (e) {
    check('harness completed without an exception', false, String(e?.stack ?? e).slice(0, 400));
  } finally {
    if (keep) log(`kept ${root}`); else fs.rmSync(root, { recursive: true, force: true });
  }
  result.ok = checks.length > 0 && checks.every((c) => c.ok);
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fromArg = process.argv.find((a) => a.startsWith('--from='))?.slice(7) || null;
  const outArg = process.argv.find((a) => a.startsWith('--out='))?.slice(6) || null;
  const layoutArg = process.argv.find((a) => a.startsWith('--layout='))?.slice(9) || 'simple';
  const freshArg = process.argv.find((a) => a === '--fresh' || a.startsWith('--fresh='));
  const registry = process.argv.find((a) => a.startsWith('--registry='))?.slice(11) || null;
  const r = freshArg
    ? runRegistryFresh({ version: freshArg.includes('=') ? freshArg.slice(8) : null, keep: process.argv.includes('--keep'), layout: layoutArg, registry })
    : runRegistryConsumer({ from: fromArg, keep: process.argv.includes('--keep'), layout: layoutArg, registry });
  if (outArg) { fs.mkdirSync(path.dirname(path.resolve(outArg)), { recursive: true }); fs.writeFileSync(outArg, redactEvidence(`${JSON.stringify({ kind: 'ukit-registry-consumer', ranAt: new Date().toISOString(), ...r }, null, 2)}\n`)); }
  console.log(r.ok ? 'REGISTRY CONSUMER: PASS' : 'REGISTRY CONSUMER: FAIL');
  process.exit(r.ok ? 0 : 1);
}

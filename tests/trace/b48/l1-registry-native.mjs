// b48 lane 1: the published package from the npm registry, installed and used natively, beside a replay of the same steps from a local
// pack. Isolated HOME, npm prefix and cache; the only network use is npm's own reads of the public registry.
//   node l1-registry-native.mjs <version>    prints one redacted JSON record
// `kind` is never written by hand: kindOf() reads it from npm's own lock entry of the installed package.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { redactEvidence } from '../../../scripts/e2e/registry-consumer.mjs';
import { INDEX, LARGE, NAME, NATIVE, OBSERVER, bulky, content, key } from './l5-installed-native.js';
import { REPO, readJson, sha256, write } from './l5-installed.js';

export const PKG = '@ngockhoale/ukit';
/** Live only when npm fetched the package from the public registry and its integrity is the one the registry publishes. */
export function kindOf(lock, published) {
  if (/^https:\/\/registry\.npmjs\.org\//.test(lock?.resolved ?? '')) return lock.integrity && lock.integrity === published?.integrity ? 'live-registry' : 'unverified';
  return /^file:/.test(lock?.resolved ?? '') ? 'local-replay' : 'unverified';
}
function drive(base, name, spec, published) {
  const at = path.join(base, name); const home = path.join(at, 'home'); const prefix = path.join(at, 'prefix'); fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(prefix);
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_prefix: prefix, npm_config_cache: path.join(at, 'cache'), npm_config_userconfig: path.join(at, 'none'), npm_config_registry: 'https://registry.npmjs.org/', npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' };
  const sh = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 1e8, cwd: at, env, ...opts }); return { code: r.status, out: `${r.stdout}`, err: `${r.stderr}` }; };
  fs.writeFileSync(path.join(prefix, 'package.json'), '{"private":true}');
  // a folder install, because npm writes its lock entry (source and integrity) only there and not for a global prefix
  const install = sh('npm', ['install', '--prefix', prefix, '--ignore-scripts', spec]); if (install.code !== 0) throw new Error(install.err.slice(-600));
  const mods = path.join(prefix, 'node_modules'); const pkg = path.join(mods, PKG); const lock = readJson(path.join(mods, '.package-lock.json')).packages[`node_modules/${PKG}`];
  const root = path.join(at, 'project'); write(root, 'package.json', '{"name":"consumer","type":"module"}'); for (let i = 0; i < LARGE; i += 1) write(root, `src/m${i}.js`, bulky(i));
  sh('git', ['init', '-q'], { cwd: root }); const bin = path.join(mods, '.bin/ukit'); const setup = sh(bin, ['install'], { cwd: root }); const doctor = sh(bin, ['doctor'], { cwd: root });
  const hook = write(at, 'observe.mjs', OBSERVER); const obs = path.join(at, 'obs.jsonl');
  const index = (over) => { fs.rmSync(obs, { force: true }); fs.rmSync(path.join(root, '.cache/index'), { recursive: true, force: true }); const r = sh(process.execPath, ['--import', pathToFileURL(hook).href, path.join(root, '.claude/ukit/index/build-index.mjs')], { cwd: root, env: { ...env, L5_OBS: obs, ...over } }); return { code: r.code, content: content(root), log: fs.existsSync(obs) ? fs.readFileSync(obs, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [] }; };
  const nat = index({}); const js = index({ UKIT_NATIVE: '0' }); const installed = path.join(root, NATIVE, NAME); const manifest = readJson(path.join(pkg, 'prebuilds/manifest.json'));
  return {
    kind: kindOf(lock, published), spec, version: readJson(path.join(pkg, 'package.json')).version, lock: { resolved: lock.resolved, integrity: lock.integrity },
    exits: { npmInstall: install.code, ukitInstall: setup.code, doctor: doctor.code, nativeBuild: nat.code, jsBuild: js.code },
    binary: { key, sha256: sha256(installed), manifestSha256: manifest.targets[key].sha256, manifestVersion: manifest.version, startedFrom: [...new Set(nat.log.filter((l) => l.start).map((l) => path.relative(fs.realpathSync(root), fs.realpathSync(l.cmd))))] },
    native: nat.log.filter((l) => 'end' in l).map((l) => ({ op: l.end, code: l.code, ok: l.ok })), nativeWhenOff: js.log.length, sameIndex: INDEX.every((f) => nat.content[f] === js.content[f]), files: JSON.parse(nat.content['files.json']).items.length,
  };
}
if (process.argv[1]?.endsWith('l1-registry-native.mjs')) {
  const version = process.argv[2]; const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l1-registry-')));
  try {
    const quiet = { encoding: 'utf8', timeout: 120_000, env: { ...process.env, HOME: base, npm_config_userconfig: path.join(base, 'none'), npm_config_cache: path.join(base, 'cache'), npm_config_registry: 'https://registry.npmjs.org/', npm_config_update_notifier: 'false' } };
    const view = JSON.parse(spawnSync('npm', ['view', `${PKG}@${version}`, 'dist', '--json'], quiet).stdout); const published = { integrity: view.integrity, tarball: view.tarball, fileCount: view.fileCount };
    const startedAt = new Date().toISOString(); const live = drive(base, 'live', `${PKG}@${version}`, published);
    const pack = JSON.parse(spawnSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', base], { ...quiet, cwd: REPO, maxBuffer: 1e8 }).stdout)[0];
    const replay = drive(base, 'replay', path.join(base, pack.filename), published);
    const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
    console.log(redactEvidence(JSON.stringify({ startedAt, node: process.version, host: `${process.platform}-${process.arch}`, load: os.loadavg()[0], command: `node tests/trace/b48/l1-registry-native.mjs ${version}`, published, runs: [live, { ...replay, packedFrom: commit }] }, null, 1)).replaceAll(base, '$WORK'));
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); }
}

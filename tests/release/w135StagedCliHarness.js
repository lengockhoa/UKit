import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';

// A git-initialised consumer-less package root plus a fake `npm` on PATH, so the real staged-release CLI runs end to end
// with no network. The fake keeps a registry in a JSON state file and records every invocation (args, HOME, prefix).
export const PKG = '@fixture/pkg';
export const VERSION = '9.1.0';
const CLI = path.resolve(import.meta.dirname, '..', '..', 'scripts/release/staged-release.mjs');
const roots = [];
export const cleanup = () => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); };

const FAKE_NPM = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const stateFile = process.env.FAKE_NPM_STATE;
const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const save = () => fs.writeFileSync(stateFile, JSON.stringify(st));
st.calls.push({ args, home: process.env.HOME, prefix: process.env.npm_config_prefix || null });
const [cmd, a1, a2] = args;
let out = ''; let code = 0;
if (cmd === 'view') {
  if (a2 === 'version') { if (st.versions.includes(a1.split('@').pop())) out = a1.split('@').pop() + '\\n'; else code = 1; }
  else if (a2 === 'dist.integrity') out = st.integrity + '\\n';
  else if (a2 === 'dist-tags') out = JSON.stringify(st.tags);
} else if (cmd === 'publish') { st.versions.push(st.version); st.tags[args[2]] = st.version; }
else if (cmd === 'dist-tag') { st.tags[args[3]] = st.version; }
else if (cmd === 'pack') out = JSON.stringify([{ integrity: st.integrity, version: st.version }]);
else if (cmd === 'install') {
  const spec = args[2]; const name = spec.slice(0, spec.lastIndexOf('@'));
  const dir = path.join(process.env.npm_config_prefix, 'lib', 'node_modules', name);
  fs.mkdirSync(path.join(dir, 'prebuilds'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: st.installs || st.version }));
  if (!st.noManifest) fs.writeFileSync(path.join(dir, 'prebuilds', 'manifest.json'), '{}');
}
save();
process.stdout.write(out);
process.exit(code);
`;

export function staged({ commit = true, git = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w135-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: PKG, version: VERSION }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'scripts/release'), { recursive: true });
  // stand-in for verify-release --post-publish (the real one is covered by its own tests); exits per FAKE_POST_PUBLISH
  fs.writeFileSync(path.join(root, 'scripts/release/verify-release.mjs'), "process.exit(process.env.FAKE_POST_PUBLISH === 'fail' ? 1 : 0);\n");
  if (git) execFileSync('git', ['init', '-q', root]);
  if (git) execFileSync('git', ['-C', root, 'add', '.']);
  if (git && commit) execFileSync('git', ['-C', root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1']);
  // fake tooling lives OUTSIDE the candidate root so it never enters the candidate fingerprint
  const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w135-tools-'));
  roots.push(tools);
  const bin = path.join(tools, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'npm'), FAKE_NPM);
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  const stateFile = path.join(tools, 'state.json');
  const setState = (patch = {}) => fs.writeFileSync(stateFile, JSON.stringify({ versions: [], tags: {}, calls: [], version: VERSION, integrity: 'sha512-LOCAL', ...patch }));
  setState();
  const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const run = (args = [], env = {}) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, FAKE_NPM_STATE: stateFile, ...env } });
    return { status: r.status, out: `${r.stdout}${r.stderr}`, stdout: r.stdout };
  };
  return { root, run, state, setState, fingerprint: () => candidateFingerprint(root), ledger: () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/release-guard', `staged-${VERSION}.json`), 'utf8')) };
}

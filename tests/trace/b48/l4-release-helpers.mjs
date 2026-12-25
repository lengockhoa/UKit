// Drives the shipped release chain: real verify-release.mjs (phase commands stubbed on PATH), a native reviewer session,
// the real publish guard, and the real staged-release CLI against a stateful fake npm. Nothing here writes a decision,
// a verdict, a status or a ledger: those come only from the scripts under test.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { REPO_ROOT } from '../evidenceOut.mjs';

export const REPO = REPO_ROOT;
export const NAME = '@fixture/pkg';
export const VERSION = '9.1.0';
export const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
export const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const dirs = [];
export const tmp = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-l4-${tag}-`)); dirs.push(d); return d; };
export const cleanup = () => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); };
const exe = (dir, name, body) => { fs.writeFileSync(path.join(dir, name), body); fs.chmodSync(path.join(dir, name), 0o755); };
export const git = (root, ...a) => execFileSync('git', ['-C', root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...a], { encoding: 'utf8' }).trim();

export function repo({ version = VERSION } = {}) {
  const root = tmp('repo');
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: NAME, version }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
  for (const f of ['package.json', 'src/a.js']) fs.chmodSync(path.join(root, f), 0o644); // the candidate hash covers the mode, which follows the umask
  git(root, 'init', '-q'); git(root, 'add', '.'); git(root, 'commit', '-q', '-m', 'c1');
  return root;
}
export const change = (root, text = 'corrected\n') => { fs.writeFileSync(path.join(root, 'src/a.js'), text); git(root, 'commit', '-qam', 'corrective change'); };
export const decisionPath = (root) => path.join(root, '.ukit/storage/release-guard', `publish-${VERSION}.json`);

// The real verifier; `fail` makes one phase command exit with that native code.
export function verify(root, { fail = null } = {}) {
  const bin = tmp('bin');
  const bad = fail ? `case "$*" in *dead-code*) echo "orphan module src/a.js"; exit ${fail} ;; esac\n` : '';
  exe(bin, 'yarn', `#!/bin/sh\n${fakeCoreLaneShell()}\n${bad}echo "ran yarn $*"\nexit 0\n`);
  exe(bin, 'npm', '#!/bin/sh\necho "ran npm $*"\nexit 0\n');
  const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/release/verify-release.mjs')], { cwd: root, encoding: 'utf8', timeout: 90_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4' } });
  const dir = r.stdout.match(/run evidence ([^\n]+)/)[1].trim(); dirs.push(dir);
  const file = path.join(dir, 'result.json');
  return { status: r.status, out: `${r.stdout}${r.stderr}`, file, run: readJson(file) };
}

// A reviewer's own native session plus the receipt citing it. The variants change what the reviewer said or who said it.
let seq = 0;
export function review(root, { verdict = 'APPROVED', candidate = candidateFingerprint(root), version = VERSION, model = 'unic-opus-review', cwd = root, layout = 'subagent' } = {}) {
  const text = `Independent final delta review - ${NAME} ${version}\ncandidate fingerprint: ${candidate}\nfinal delta verdict: ${verdict}\n`;
  const sessionId = crypto.randomUUID(); const agentId = `agent${String(++seq).padStart(4, '0')}cafef00d`; const uuid = crypto.randomUUID();
  const base = path.join(os.homedir(), '.claude/projects/fixture-proj');
  const file = layout === 'subagent' ? path.join(base, sessionId, 'subagents', `agent-${agentId}.jsonl`) : path.join(base, `${sessionId}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', uuid, sessionId, cwd, timestamp: new Date().toISOString(), ...(layout === 'subagent' ? { agentId } : {}), message: { role: 'assistant', model, content: text } })}\n`);
  const dir = tmp('review');
  fs.writeFileSync(path.join(dir, 'transcript.md'), text);
  const receipt = path.join(dir, 'receipt.json');
  fs.writeFileSync(receipt, JSON.stringify({ schema: 'ukit-release-review-receipt/1', candidate, version, verdict, reviewedAt: new Date().toISOString(), reviewer: { model, executorModel: 'unic-sonnet-executor' }, findings: { required: [] },
    evidence: { transcript: 'transcript.md', transcriptSha256: sha(text), reviewSession: { transcript: file, messageUuid: uuid, host: 'claude-code', contentSha256: sha(text) } } }));
  return receipt;
}

export const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
export function guard(root, { result, receipt } = {}, { env = {}, core = GUARD, viaEnv = false, args = [] } = {}) {
  const bin = tmp('remote');
  exe(bin, 'git', `#!/bin/sh\ncase "$1 $2" in\n  "ls-remote --tags") printf '%s\\trefs/tags/v${VERSION}\\n' "$(PATH="\${PATH#*:}" git rev-parse HEAD)"; exit 0 ;;\nesac\nPATH="\${PATH#*:}" exec git "$@"\n`);
  exe(bin, 'gh', `#!/bin/sh\necho '{"name":"v${VERSION}","tagName":"v${VERSION}"}'\n`);
  const flags = viaEnv ? [] : [...(result ? ['--verify-result', result] : []), ...(receipt ? ['--review-receipt', receipt] : [])];
  const given = viaEnv ? { UKIT_RELEASE_VERIFY_RESULT: result, UKIT_RELEASE_REVIEW_RECEIPT: receipt } : {};
  const r = spawnSync(process.execPath, [core, ...flags, ...args], { cwd: root, encoding: 'utf8', timeout: 30_000, env: { ...process.env, npm_config_tag: '', npm_config_dry_run: '', npm_config_registry: '', ...env, ...given, PATH: `${bin}:${process.env.PATH}` } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

// Stateful fake npm: a registry in a JSON file; every invocation is appended to a log so concurrent runs are countable.
const FAKE_NPM = `#!/usr/bin/env node
const fs = require('node:fs'); const path = require('node:path');
const args = process.argv.slice(2); const file = process.env.L4_NPM;
fs.appendFileSync(file + '.log', JSON.stringify(args) + '\\n');
const st = JSON.parse(fs.readFileSync(file, 'utf8')); const save = () => fs.writeFileSync(file, JSON.stringify(st));
const [cmd, a1, a2] = args; let out = ''; let code = 0;
const has = (spec) => st.versions.includes(spec.split('@').pop());
if (cmd === 'config') out = (a2 === 'registry' ? st.registry : 'undefined') + '\\n';
else if (cmd === 'view' && a2 === 'version') { if (has(a1)) out = a1.split('@').pop() + '\\n'; else code = 1; }
else if (cmd === 'view' && a2 === 'dist.integrity') { if (has(a1)) out = st.served + '\\n'; else code = 1; }
else if (cmd === 'view' && a2 === 'gitHead') { if (has(a1)) out = JSON.stringify({ gitHead: st.gitHead, 'dist.signatures': [{ keyid: 'k' }], 'dist.attestations': st.attestation }); else code = 1; }
else if (cmd === 'view' && a2 === 'dist-tags') out = JSON.stringify(st.tags);
else if (cmd === 'publish') {
  if (st.slow) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, st.slow);
  if (st.publish !== 'refused') { st.versions.push(st.version); st.tags[args[2]] = st.version; st.served = st.served || st.local; save(); }
  if (st.publish !== 'ok') { process.stderr.write('npm error network socket hang up'); code = 1; }
} else if (cmd === 'dist-tag') { st.tags[args[3]] = st.version; save(); }
else if (cmd === 'pack') out = JSON.stringify([{ filename: 'fixture-pkg-' + st.version + '.tgz', integrity: st.local, shasum: 'ab12', size: 1234, entryCount: 5, version: st.version }]);
else if (cmd === 'install') {
  if (st.installFails) { process.stderr.write('npm error consumer install failed'); process.exit(1); }
  const dir = path.join(process.env.npm_config_prefix, 'lib', 'node_modules', '${NAME}');
  fs.mkdirSync(path.join(dir, 'prebuilds'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '${NAME}', version: st.version })); fs.writeFileSync(path.join(dir, 'prebuilds', 'manifest.json'), '{}');
}
process.stdout.write(out); process.exit(code);
`;
export function staged({ root = null, ...patch } = {}) {
  const r = root ?? repo();
  if (!root) { // stand-in for the post-publish parity run, which has its own drives
    fs.mkdirSync(path.join(r, 'scripts/release'), { recursive: true });
    fs.writeFileSync(path.join(r, 'scripts/release/verify-release.mjs'), 'process.exit(0);\n');
    git(r, 'add', '.'); git(r, 'commit', '-qm', 'c2');
  }
  const bin = tmp('npm'); exe(bin, 'npm', FAKE_NPM);
  const file = path.join(bin, 'state.json'); const head = git(r, 'rev-parse', 'HEAD');
  const set = (p) => fs.writeFileSync(file, JSON.stringify({ ...(fs.existsSync(file) ? readJson(file) : {}), ...p }));
  set({ versions: [], tags: {}, version: VERSION, local: 'sha512-LOCAL', served: null, gitHead: head, attestation: null, registry: 'http://127.0.0.1:4873/', publish: 'ok', ...patch });
  const env = (e) => ({ ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, L4_NPM: file, ...e });
  const cli = [path.join(REPO, 'scripts/release/staged-release.mjs')];
  const run = (e = {}, args = []) => { const x = spawnSync(process.execPath, [...cli, ...args], { cwd: r, encoding: 'utf8', timeout: 60_000, env: env(e) }); return { status: x.status, out: `${x.stdout}${x.stderr}` }; };
  const start = (e = {}) => new Promise((ok) => { const c = spawn(process.execPath, cli, { cwd: r, env: env(e) }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (status) => ok({ status, out })); });
  const ledgerFile = path.join(r, '.ukit/storage/release-guard', `staged-${VERSION}.json`);
  const calls = (cmd) => (fs.existsSync(`${file}.log`) ? fs.readFileSync(`${file}.log`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []).filter((a) => !cmd || a[0] === cmd);
  return { root: r, head, set, run, start, calls, ledgerFile, ledger: () => readJson(ledgerFile), state: () => readJson(file) };
}

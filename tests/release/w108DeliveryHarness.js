import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach } from 'vitest';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard-core.mjs');
const VERIFIER = path.join(PACKAGE_ROOT, 'scripts/release/verify-release.mjs');
export const VERSION = '3.4.72';
export const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); remoteBin = null; });

export const git = (root, ...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();
export function fixture({ commit = false, tag = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w67-pub-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: '@fixture/pkg', version: VERSION }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
  execFileSync('git', ['init', '-q', root]);
  git(root, 'add', 'package.json', 'src/a.js');
  if (commit) {
    git(root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1');
    if (tag) git(root, 'tag', tag);
  }
  return root;
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const json = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
let seq = 0;

export function evidence(root) {
  const dir = path.join(root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(dir, { recursive: true });
  const fp = candidateFingerprint(root);
  const text = `Independent final delta review — @fixture/pkg ${VERSION}\ncandidate fingerprint: ${fp}\nfinal delta verdict: APPROVED\n`;
  const sessionId = `w44r${String(++seq).padStart(5, '0')}-3f0c-4a1e-7b2d-4e5f9a8b1c2d`.slice(0, 36);
  const sdir = path.join(os.homedir(), '.claude', 'projects', 'fixture-proj', sessionId, 'subagents');
  fs.mkdirSync(sdir, { recursive: true });
  const agentId = `agent${String(seq).padStart(4, '0')}cafef00d`;
  const file = path.join(sdir, `agent-${agentId}.jsonl`);
  const uuid = crypto.randomUUID();
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', uuid, sessionId, cwd: root, timestamp: new Date().toISOString(), agentId, message: { role: 'assistant', model: 'unic-opus-review', content: text } })}\n`);
  const phases = releaseSteps.map((s, i) => ({ label: s.label, pid: 5000 + i, nativeExitCode: 0, signal: null, terminationReason: 'native-exit', elapsedMs: 100, candidateBefore: fp, candidateAfter: fp }));
  const resultPath = path.join(dir, 'result.json');
  json(resultPath, { pid: 1, candidate: fp, startedAt: new Date(Date.now() - 120_000).toISOString(), phases, expectedPhases: releaseSteps.length, result: 'passed', exitCode: 0, finishedAt: new Date(Date.now() - 60_000).toISOString() });
  fs.writeFileSync(path.join(dir, 'transcript.md'), text);
  const receiptPath = path.join(dir, 'receipt.json');
  json(receiptPath, {
    schema: 'ukit-release-review-receipt/1', candidate: fp, version: VERSION, verdict: 'APPROVED', reviewedAt: new Date(Date.now() - 30_000).toISOString(),
    reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor' }, findings: { required: [] },
    evidence: { transcript: 'transcript.md', transcriptSha256: sha(text), reviewSession: { transcript: file, messageUuid: uuid, host: 'claude-code', contentSha256: sha(text) } },
  });
  return { fp, dir, args: ['--verify-result', resultPath, '--review-receipt', receiptPath] };
}
// Remote-provenance fixtures: the guard enforces the §4.2 ship order (git push → GitHub Release →
// npm publish) before any decision record. Fixtures have no real origin/GitHub, so every guard run
// gets PATH-injected git/gh shims (created OUTSIDE the fixture repo — a file inside would shift the
// candidate fingerprint) that satisfy the two remote checks for the fixture version; the git shim
// delegates every other call (fingerprint ls-files, rev-parse HEAD) to the real binary by stripping
// its own dir from PATH. Refusal cases are unaffected: their checks precede the remote enforcement.
// Same pattern as the publishGuard.test.js fixtures. Covers every consumer of this harness
// (w108DeliveryClaims, w111ReleaseEvidence, w132DeliveryClosure, w143DeliveryProvenance,
// w151GuardDelivery, w163DeliveryReport).
let remoteBin = null;
function fakeRemoteBin() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w108d-remote-bin-'));
  roots.push(bin);
  const gitShim = [
    '#!/bin/sh',
    'case "$1 $2" in',
    `  "ls-remote --tags") printf '%s\\trefs/tags/v${VERSION}\\n' "$(PATH="\${PATH#*:}" git rev-parse HEAD 2>/dev/null || echo 0123456789abcdef0123456789abcdef01234567)"; exit 0 ;;`,
    'esac',
    'PATH="${PATH#*:}" exec git "$@"',
    '',
  ].join('\n');
  const ghShim = [
    '#!/bin/sh',
    'case "$1 $2 $3" in',
    `  "release view v${VERSION}") printf '{"name":"v${VERSION}","tagName":"v${VERSION}"}\\n'; exit 0 ;;`,
    'esac',
    'echo "unexpected gh call: $*" >&2',
    'exit 1',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(bin, 'git'), gitShim);
  fs.writeFileSync(path.join(bin, 'gh'), ghShim);
  fs.chmodSync(path.join(bin, 'git'), 0o755);
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  return bin;
}
export const guard = (root, args, env = {}) => {
  if (!remoteBin) remoteBin = fakeRemoteBin();
  const r = spawnSync(process.execPath, [GUARD, ...args], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, PATH: `${remoteBin}:${process.env.PATH}`, npm_config_tag: '', npm_config_dry_run: '', ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
export const decisionOf = (built) => JSON.parse(fs.readFileSync(path.join(built.dir, `publish-${VERSION}.json`), 'utf8'));

// Post-publish parity through a fake npm on PATH (no network): registry version, dist-tag and tarball integrity
// must all equal the local candidate pack.
export function fakeNpm(root, { version = VERSION, latest = VERSION, published = 'sha512-AAA', local = 'sha512-AAA' } = {}) {
  const bin = path.join(root, 'fake-bin');
  fs.mkdirSync(bin, { recursive: true });
  const view = JSON.stringify({ 'dist-tags': { latest }, 'dist.integrity': published });
  const pack = JSON.stringify([{ integrity: local, version: VERSION }]);
  const script = [
    '#!/bin/sh',
    'case "$*" in',
    `  *"view @ngockhoale/ukit version"*) echo '${version}' ;;`,
    `  *dist-tags*) echo '${view}' ;;`,
    `  *pack*) echo '${pack}' ;;`,
    'esac',
    'exit 0',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(bin, 'npm'), script);
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  return bin;
}
export const postPublish = (root, bin) => {
  const r = spawnSync(process.execPath, [VERIFIER, '--post-publish'], { cwd: root, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};



import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

// Publish permission is bound to one candidate/package/version/channel/effect and records git source
// provenance; the post-publish verifier checks the registry against the exact local artifact.
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard-core.mjs');
const VERIFIER = path.join(PACKAGE_ROOT, 'scripts/release/verify-release.mjs');
const VERSION = '3.4.72';
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); remoteBin = null; });

const git = (root, ...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();
function fixture({ commit = false, tag = null } = {}) {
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

function evidence(root) {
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
// its own dir from PATH. The refusal cases below are unaffected: drift and missing-receipt checks
// precede the remote enforcement, so their exact refusal reasons still surface. Same pattern as the
// publishGuard.test.js fixtures.
let remoteBin = null;
function fakeRemoteBin() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w67-remote-bin-'));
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
const guard = (root, args, env = {}) => {
  if (!remoteBin) remoteBin = fakeRemoteBin();
  const r = spawnSync(process.execPath, [GUARD, ...args], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, PATH: `${remoteBin}:${process.env.PATH}`, npm_config_tag: '', npm_config_dry_run: '', ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const decisionOf = (built) => JSON.parse(fs.readFileSync(path.join(built.dir, `publish-${VERSION}.json`), 'utf8'));

// Post-publish parity through a fake npm on PATH (no network): registry version, dist-tag and tarball integrity
// must all equal the local candidate pack.
function fakeNpm(root, { version = VERSION, latest = VERSION, published = 'sha512-AAA', local = 'sha512-AAA' } = {}) {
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
const postPublish = (root, bin) => {
  const r = spawnSync(process.execPath, [VERIFIER, '--post-publish'], { cwd: root, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};


describe('final delivery provenance and exact-candidate checks (V5-15)', () => {
  // V5-15 #464
  it('git commit and the tag at HEAD are the source provenance recorded for the candidate', () => {
    const root = fixture({ commit: true, tag: `v${VERSION}` });
    const built = evidence(root);
    const r = guard(root, built.args);
    expect(r.status, r.out).toBe(0);
    const d = decisionOf(built);
    expect(d.source.gitHead).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(d.source.tags).toEqual([`v${VERSION}`]);
  });

  // V5-15 #464
  it('an uncommitted checkout records no invented commit or tag', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    expect(decisionOf(built).source).toEqual({ gitHead: null, tags: [] });
  });

  // V5-15 #466
  it('the published artifact must match the local candidate on version, latest channel and integrity', () => {
    const root = fixture();
    const ok = postPublish(root, fakeNpm(root));
    expect(ok.status, ok.out).toBe(0);
    expect(ok.out).toContain('integrity      = match');
    const bad = postPublish(root, fakeNpm(root, { published: 'sha512-REGISTRY', local: 'sha512-LOCAL' }));
    expect(bad.status).toBe(1);
    expect(bad.out).toContain('registry sha512-REGISTRY != local pack sha512-LOCAL');
  });

  // V5-15 #466
  it('the source relationship is bound: the decision candidate equals the fingerprint of the checkout bytes', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    expect(decisionOf(built).candidate).toBe(candidateFingerprint(root));
  });

  // V5-15 #467
  it('review and verification apply to the exact final candidate: changed bytes are refused and no decision is written', () => {
    const root = fixture();
    const built = evidence(root);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'changed after review\n');
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/drift/);
    expect(fs.existsSync(path.join(built.dir, `publish-${VERSION}.json`))).toBe(false);
  });

  // V5-15 #467
  it('without the review receipt the guard refuses even when the verifier result passes', () => {
    const root = fixture();
    const built = evidence(root);
    const r = guard(root, built.args.slice(0, 2));
    expect(r.status).not.toBe(0);
    expect(fs.existsSync(path.join(built.dir, `publish-${VERSION}.json`))).toBe(false);
  });
});

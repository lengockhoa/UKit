// @test-size small
// Remote provenance pre-publish check (§4.2 ship order: git push → GitHub Release → npm publish):
// publish-guard-core.mjs refuses npm publish unless the tag v<version> is pushed to the origin
// remote AND a GitHub Release for it exists, checked AFTER the verification/review evidence and
// BEFORE the decision record. checkRemoteProvenance is injectable (runGit/runGh) so the decision
// matrix runs without network; the enforcement cases run the REAL dispatcher as a subprocess with
// PATH-injected git/gh shims (the repo's fake-bin pattern) — never a real remote.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { checkRemoteProvenance } from '../../scripts/release/publish-guard-core.mjs';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DISPATCHER = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard.mjs');
const VERSION = '9.9.9'; // fixture release under guard — never the real package version

const roots = [];
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-remote-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: VERSION }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json', 'src/a.js']);
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const sha256Text = (text) => crypto.createHash('sha256').update(text).digest('hex');
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const outputOf = (result) => `${result.stdout ?? ''}${result.stderr ?? ''}`;

// Native reviewer store fixture under the ISOLATED HOME (tests/setup/isolated-home.mjs), subagent
// layout (the only layout the guard accepts). Same mechanics as publishGuard.test.js, compacted.
const parentSessionId = '9e9e9999-1111-4a2b-8c3d-2b3c4d5e6f7a';
let sessionSeq = 0;
function writeReviewerMessage(root, text) {
  const dir = path.join(os.homedir(), '.claude', 'projects', 'fixture-proj', parentSessionId, 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  const agentId = `agent${String(++sessionSeq).padStart(4, '0')}deadbeef`;
  const uuid = `b${String(sessionSeq).padStart(7, '0')}-0000-4000-8000-000000000000`;
  const file = path.join(dir, `agent-${agentId}.jsonl`);
  const entry = {
    type: 'assistant', uuid, sessionId: parentSessionId, agentId, cwd: root,
    timestamp: new Date().toISOString(),
    message: { role: 'assistant', model: 'unic-opus-review', content: text },
  };
  fs.writeFileSync(file, `${JSON.stringify(entry)}\n`);
  return { file, uuid, sha: sha256Text(text) };
}

function buildEvidence(root) {
  const fingerprint = candidateFingerprint(root);
  const evidenceDir = path.join(root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const reviewText = `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${fingerprint}\nfinal delta verdict: APPROVED\n`;
  const session = writeReviewerMessage(root, reviewText);
  const resultPath = path.join(evidenceDir, 'result.json');
  writeJson(resultPath, {
    candidate: fingerprint,
    startedAt: new Date(Date.now() - 120_000).toISOString(),
    finishedAt: new Date(Date.now() - 60_000).toISOString(),
    result: 'passed', exitCode: 0,
    phases: releaseSteps.map((step, i) => ({
      label: step.label, pid: 5000 + i, nativeExitCode: 0, signal: null,
      terminationReason: 'native-exit', elapsedMs: 100,
      candidateBefore: fingerprint, candidateAfter: fingerprint,
    })),
  });
  const transcriptPath = path.join(evidenceDir, 'transcript.md');
  fs.writeFileSync(transcriptPath, reviewText);
  const receiptPath = path.join(evidenceDir, 'receipt.json');
  writeJson(receiptPath, {
    schema: 'ukit-release-review-receipt/1', candidate: fingerprint, version: VERSION, verdict: 'APPROVED',
    reviewedAt: new Date(Date.now() - 30_000).toISOString(),
    reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor' },
    findings: { required: [] },
    evidence: {
      transcript: 'transcript.md', transcriptSha256: sha256Text(reviewText),
      reviewSession: { transcript: session.file, messageUuid: session.uuid, host: 'claude-code', contentSha256: session.sha },
    },
  });
  return { fingerprint, evidenceDir, resultPath, receiptPath, decisionPath: path.join(evidenceDir, `publish-${VERSION}.json`) };
}
const guardArgs = (built) => ['--verify-result', built.resultPath, '--review-receipt', built.receiptPath];

// PATH-injected remote shims (repo fake-bin pattern): the `git` shim satisfies the ls-remote check
// for the fixture version and delegates every other git call (ls-files fingerprint, rev-parse HEAD)
// to the real binary by stripping its own dir from PATH; the `gh` shim answers the release view.
// The shim dir lives OUTSIDE the fixture root — a file inside the root would shift the candidate
// fingerprint and trip the guard's own drift check.
function fakeRemoteBin({ tag = true, release = true, foreignSha = false } = {}) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-remote-bin-'));
  roots.push(bin);
  const gitShim = [
    '#!/bin/sh',
    'case "$1 $2" in',
    `  "ls-remote --tags") ${tag ? `printf '%s\\trefs/tags/v${VERSION}\\n' "${foreignSha ? '0123456789abcdef0123456789abcdef01234567' : '$(PATH="${PATH#*:}" git rev-parse HEAD 2>/dev/null || echo 0123456789abcdef0123456789abcdef01234567)'}"` : 'exit 0'}; exit 0 ;;`,
    'esac',
    'PATH="${PATH#*:}" exec git "$@"',
    '',
  ].join('\n');
  const ghShim = [
    '#!/bin/sh',
    'case "$1 $2 $3" in',
    `  "release view v${VERSION}") ${release ? `printf '{"name":"v${VERSION}","tagName":"v${VERSION}"}\\n'` : `echo "release not found: v${VERSION}" >&2; exit 1`}; exit 0 ;;`,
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

function runGuard(root, args = [], remote = {}) {
  return spawnSync(process.execPath, [DISPATCHER, ...args], {
    cwd: root, encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, PATH: `${fakeRemoteBin(remote)}:${process.env.PATH}` },
  });
}

describe('checkRemoteProvenance (injectable, no network)', () => {
  it('refuses when the remote tag is missing, naming the git-push prerequisite', () => {
    const result = checkRemoteProvenance('1.2.3', { runGit: () => '', runGh: () => '{"name":"v1.2.3"}' });
    expect(result.ok).toBe(false);
    expect(result.prerequisite).toBe('git-tag');
    expect(result.reason).toContain('remote tag missing');
    expect(result.reason).toContain('refs/tags/v1.2.3');
  });

  it('refuses when the tag is pushed but the GitHub Release is missing, naming the release prerequisite', () => {
    const result = checkRemoteProvenance('1.2.3', {
      runGit: () => '0123456789abcdef0123456789abcdef01234567\trefs/tags/v1.2.3',
      runGh: () => { throw new Error('gh: release v1.2.3 not found'); },
    });
    expect(result.ok).toBe(false);
    expect(result.prerequisite).toBe('github-release');
    expect(result.reason).toContain('GitHub Release');
    expect(result.reason).toContain('gh release view v1.2.3 --json name,tagName');
  });

  it('passes when both prerequisites hold (an annotated tag counts via its ref line)', () => {
    const result = checkRemoteProvenance('1.2.3', {
      runGit: () => '0123456789abcdef0123456789abcdef01234567\trefs/tags/v1.2.3\ndef\trefs/tags/v1.2.3^{}',
      runGh: () => '{"name":"v1.2.3","tagName":"v1.2.3"}',
    });
    expect(result.ok).toBe(true);
    expect(result.tag).toBe('refs/tags/v1.2.3');
  });

  it('refuses a pushed tag that names another commit, and compares an annotated tag by its peeled commit', () => {
    const runGh = () => '{"name":"v1.2.3","tagName":"v1.2.3","isDraft":false}';
    const at = (runGit, expectedCommit) => checkRemoteProvenance('1.2.3', { runGit: () => runGit, runGh, expectedCommit });
    const [obj, head, other] = ['a', 'b', 'c'].map((c) => c.repeat(40));
    const annotated = `${obj}\trefs/tags/v1.2.3\n${head}\trefs/tags/v1.2.3^{}\n`;
    expect(at(annotated, head).ok).toBe(true);
    expect(at(`${head}\trefs/tags/v1.2.3\n`, head).ok).toBe(true);
    const moved = at(annotated, other);
    expect(moved).toMatchObject({ ok: false, prerequisite: 'git-tag' });
    expect(moved.reason).toContain(`points at ${head} but the commit being published is ${other}`);
  });

  it('refuses a GitHub Release that is still a draft', () => {
    const at = (isDraft) => checkRemoteProvenance('1.2.3', {
      runGit: () => `${'a'.repeat(40)}\trefs/tags/v1.2.3`,
      runGh: (args) => { expect(args.join(' ')).toContain('isDraft'); return JSON.stringify({ tagName: 'v1.2.3', isDraft }); },
    });
    expect(at(true)).toMatchObject({ ok: false, prerequisite: 'github-release' });
    expect(at(false).ok).toBe(true);
  });

  it('fails closed on a git network error, surfacing the verbatim error output', () => {
    const stderr = "fatal: unable to access 'https://github.com/x/y.git/': Failed to connect to github.com port 443: Connection refused";
    const result = checkRemoteProvenance('1.2.3', {
      runGit: () => { throw new Error(`git ls-remote --tags origin refs/tags/v1.2.3 (exit 128)\n${stderr}`); },
    });
    expect(result.ok).toBe(false);
    expect(result.prerequisite).toBe('git-tag');
    expect(result.reason).toContain('remote git tag check failed');
    expect(result.reason).toContain(stderr);
  });

  it('fails closed on a gh failure (no release resolution), surfacing its error', () => {
    const result = checkRemoteProvenance('1.2.3', {
      runGit: () => '0123456789abcdef0123456789abcdef01234567\trefs/tags/v1.2.3',
      runGh: () => { throw new Error('gh: HTTP 404: Not Found'); },
    });
    expect(result.ok).toBe(false);
    expect(result.prerequisite).toBe('github-release');
    expect(result.reason).toContain('HTTP 404');
  });
});

describe('remote provenance enforcement inside the guarded-publish path (shims, no network)', () => {
  it('refuses the guarded publish with EXIT_GATE when the remote tag is missing and never writes the decision record', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const result = runGuard(root, guardArgs(built), { tag: false, release: false });
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('remote tag missing');
    expect(outputOf(result)).toContain('§4.2 ship order');
    expect(outputOf(result)).not.toContain('[release:publish-guard] PASS');
    expect(fs.existsSync(built.decisionPath)).toBe(false);
  });

  it('publishes only when both remote prerequisites hold, writing the decision record', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const result = runGuard(root, guardArgs(built));
    expect(result.status, outputOf(result)).toBe(0);
    expect(outputOf(result)).toContain('[release:publish-guard] PASS');
    expect(JSON.parse(fs.readFileSync(built.decisionPath, 'utf8')).version).toBe(VERSION);
  });

  it('refuses when the pushed tag is not the commit being published', () => {
    const root = fixture();
    execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'candidate']);
    const built = buildEvidence(root);
    const result = runGuard(root, guardArgs(built), { foreignSha: true });
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('remote tag mismatch');
    expect(fs.existsSync(built.decisionPath)).toBe(false);
  });

  it('requires a version argument for --check-remote (EXIT_USAGE)', () => {
    const result = runGuard(fixture(), ['--check-remote']);
    expect(result.status).toBe(2);
    expect(outputOf(result)).toContain('--check-remote requires a version');
  });
});

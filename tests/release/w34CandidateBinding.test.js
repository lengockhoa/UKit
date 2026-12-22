import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

// Candidate identity binding: the fingerprint covers what ships and nothing mutable, and the publish guard
// refuses evidence for other bytes or another version until the changed candidate is re-verified.
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard-core.mjs');
const PKG = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));
const VERSION = '3.4.72';
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); remoteBin = null; });

function fixture(version = VERSION) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w34-cand-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json', 'src/a.js']);
  return root;
}
const write = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const json = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
let seq = 0;

// Evidence as written by verify-release (result.json) and the review receipt bound to a native reviewer subagent message.
function evidence(root, version = VERSION) {
  const dir = path.join(root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(dir, { recursive: true });
  const fp = candidateFingerprint(root);
  const text = `Independent final delta review — @ngockhoale/ukit ${version}\ncandidate fingerprint: ${fp}\nfinal delta verdict: APPROVED\n`;
  const sessionId = `rev${String(++seq).padStart(5, '0')}-3f0c-4a1e-7b2d-4e5f9a8b1c2d`.slice(0, 36);
  const sdir = path.join(os.homedir(), '.claude', 'projects', 'fixture-proj', sessionId, 'subagents');
  fs.mkdirSync(sdir, { recursive: true });
  const agentId = `agent${String(seq).padStart(4, '0')}deadbeef`;
  const file = path.join(sdir, `agent-${agentId}.jsonl`);
  const uuid = crypto.randomUUID();
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', uuid, sessionId, cwd: root, timestamp: new Date().toISOString(), agentId, message: { role: 'assistant', model: 'unic-opus-review', content: text } })}\n`);
  const phases = releaseSteps.map((s, i) => ({ label: s.label, pid: 5000 + i, nativeExitCode: 0, signal: null, terminationReason: 'native-exit', elapsedMs: 100, candidateBefore: fp, candidateAfter: fp }));
  const resultPath = path.join(dir, 'result.json');
  json(resultPath, {
    pid: 4242, candidate: fp, startedAt: new Date(Date.now() - 120_000).toISOString(), phase: releaseSteps.at(-1).label,
    phaseStartedAt: new Date(Date.now() - 70_000).toISOString(), phaseResult: { pid: 4243, nativeExitCode: 0, signal: null, terminationReason: 'native-exit', elapsedMs: 1200 },
    phases, expectedPhases: releaseSteps.length, result: 'passed', exitCode: 0, finishedAt: new Date(Date.now() - 60_000).toISOString(),
  });
  fs.writeFileSync(path.join(dir, 'transcript.md'), text);
  const receiptPath = path.join(dir, 'receipt.json');
  json(receiptPath, {
    schema: 'ukit-release-review-receipt/1', candidate: fp, version, verdict: 'APPROVED', reviewedAt: new Date(Date.now() - 30_000).toISOString(),
    reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor' }, findings: { required: [] },
    evidence: { transcript: 'transcript.md', transcriptSha256: sha(text), reviewSession: { transcript: file, messageUuid: uuid, host: 'claude-code', contentSha256: sha(text) } },
  });
  return { fp, args: ['--verify-result', resultPath, '--review-receipt', receiptPath], dir };
}
// Remote-provenance fixtures: the guard enforces the §4.2 ship order (git push → GitHub Release →
// npm publish) before any decision record. Fixtures have no real origin/GitHub, so every guard run
// gets PATH-injected git/gh shims (created OUTSIDE the fixture repo — a file inside would shift the
// candidate fingerprint) that satisfy the two remote checks for the fixture version; the git shim
// delegates every other call (fingerprint ls-files) to the real binary by stripping its own dir
// from PATH. The refusal cases below are unaffected: drift, identity and usage checks all precede
// the remote enforcement, so their exact refusal reasons still surface. Same pattern as the
// publishGuard.test.js fixtures.
let remoteBin = null;
function fakeRemoteBin() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w34-remote-bin-'));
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
const guard = (root, args) => {
  if (!remoteBin) remoteBin = fakeRemoteBin();
  const r = spawnSync(process.execPath, [GUARD, ...args], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, PATH: `${remoteBin}:${process.env.PATH}` } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

describe('candidate fingerprint covers exactly the shipped inputs', () => {
  it('content, mode, deletion and a new untracked source each change the identity', () => {
    const root = fixture();
    const base = candidateFingerprint(root);
    write(root, 'src/a.js', 'edited\n');
    const edited = candidateFingerprint(root);
    expect(edited).not.toBe(base);
    write(root, 'src/a.js', 'original\n');
    expect(candidateFingerprint(root)).toBe(base);
    fs.chmodSync(path.join(root, 'src/a.js'), 0o755);
    expect(candidateFingerprint(root)).not.toBe(base);
    fs.chmodSync(path.join(root, 'src/a.js'), 0o644);
    write(root, 'src/new.js', 'x\n');
    expect(candidateFingerprint(root)).not.toBe(base);
    fs.rmSync(path.join(root, 'src/new.js'));
    fs.rmSync(path.join(root, 'src/a.js'));
    expect(candidateFingerprint(root)).not.toBe(base);
  });

  it('runtime receipts, caches and hook-derived memory do not change the identity, while template runtime sources do', () => {
    const root = fixture();
    const base = candidateFingerprint(root);
    write(root, '.ukit/storage/release-guard/result.json', '{}');
    write(root, '.cache/index/files.json', '[]');
    write(root, 'docs/memory/topics/auto.md', 'note');
    write(root, '.claude/ukit/runtime/.ukit/storage/x.json', '{}');
    expect(candidateFingerprint(root)).toBe(base);
    write(root, 'template_project/.claude/ukit/runtime/x.mjs', 'export {};\n');
    expect(candidateFingerprint(root)).not.toBe(base);
  });
});

describe('the publish guard binds decisions to the exact candidate', () => {
  // V5-11 #154
  // V5-11 #344
  // V5-11 #148
  it('evidence for other bytes is refused, and re-verifying and re-reviewing the changed candidate passes', () => {
    const root = fixture();
    const first = evidence(root);
    write(root, 'src/a.js', 'changed after verification\n');
    const refused = guard(root, first.args);
    expect(refused.status).toBe(1);
    expect(refused.out).toMatch(/candidate drift: .*Re-run 'yarn release:verify'/);
    const second = evidence(root);
    expect(second.fp).not.toBe(first.fp);
    const ok = guard(root, second.args);
    expect(ok.status, ok.out).toBe(0);
    const decision = JSON.parse(fs.readFileSync(path.join(second.dir, `publish-${VERSION}.json`), 'utf8'));
    expect(decision.candidate).toBe(second.fp);
  });

  // V5-11 #149
  it('a receipt for another version of the same bytes is an identity mismatch, never a pass', () => {
    const root = fixture('3.4.73');
    const built = evidence(root, VERSION);
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/receipt targets version '3\.4\.72' but package\.json is '3\.4\.73' — candidate identity mismatch/);
  });

  // V5-11 #149
  it('missing evidence paths fail closed with the usage exit code and never a pass', () => {
    const r = guard(fixture(), []);
    expect(r.status).toBe(2);
    expect(r.out).toMatch(/npm publish stays blocked/);
  });

  // V5-11 #157
  it('validation is resolved at prepublishOnly, which npm runs before the publish effect', () => {
    expect(PKG.scripts.prepublishOnly).toBe('node ./scripts/release/publish-guard.mjs');
    expect(PKG.scripts.publish).toBeUndefined();
    expect(PKG.scripts.prepublish).toBeUndefined();
  });
});

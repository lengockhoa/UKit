// @test-size medium
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

// Release prerequisite guard (3.4.72): `npm publish` (and `--dry-run`, via prepublishOnly) is gated on
// an official verify-release PASS plus an independent final review receipt whose verdict is exactly
// APPROVED (anchored, no conflicting terminal verdicts) and whose transcript is hashed and itself
// carries fingerprint+verdict+version. There is no owner-authorization prerequisite (removed in
// 3.4.85).
// This part is the RECEIPT MATRIX: verdict anchoring, transcript sha/binding, reviewer identity and
// receipt schema. Core verification/candidate checks live in publishGuard.test.js, native reviewer
// provenance in publishGuardNativeReview.test.js, required findings in publishGuardFindings.test.js,
// the shipped wiring + real npm/verifier drives in publishGuardWired.test.js.
// Fixtures use a throwaway git root; the guard core only reads files and runs `git ls-files`.

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard-core.mjs');
const VERSION = '3.4.72'; // fixture release under guard — never the real package version

const roots = [];
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-publish-guard-'));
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
const sha256 = (file) => sha256Text(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

// Native host session-store fixtures under the ISOLATED HOME (tests/setup/isolated-home.mjs),
// mirroring the two REAL observed store layouts:
//   session:  <home>/.claude/projects/fixture-proj/<sessionId>.jsonl
//   subagent: <home>/.claude/projects/fixture-proj/<parentSessionId>/subagents/agent-<agentId>.jsonl
// Structural fixtures validate gate mechanics only; they are not, and do not claim to be, a real
// reviewer approval.
let fixtureSeq = 0;
const sessionIdFor = (name) => `${name}3f0c-4a1e-7b2d-4e5f-9a8b1c2d3e4f`.slice(0, 36);
// Native extraction parity with the guard: Claude stores text either as a string or as an array
// of {type:'text',text} blocks joined with '\n' — content hashes are computed over that text.
const nativeText = (content) => (Array.isArray(content) ? content.filter((block) => block?.type === 'text').map((block) => block.text ?? '').join('\n') : content);
function writeStoreSession({ name, cwd, role = 'user', uuid, text, model = null, sessionId = sessionIdFor(name), fileName, layout = 'session', agentId, timestamp, omit = [], preamble = [] }) {
  const project = path.join(os.homedir(), '.claude', 'projects', 'fixture-proj');
  let file;
  if (layout === 'subagent') {
    const id = agentId ?? `agent${String(++fixtureSeq).padStart(4, '0')}deadbeef`;
    const dir = path.join(project, sessionId, 'subagents');
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, `agent-${id}.jsonl`);
    agentId = id;
  } else {
    fs.mkdirSync(project, { recursive: true });
    const base = fileName ?? sessionId;
    file = path.join(project, `${base.endsWith('.jsonl') ? base : `${base}.jsonl`}`);
  }
  const entry = {
    type: role, uuid, sessionId, cwd, timestamp: timestamp ?? new Date().toISOString(),
    ...(layout === 'subagent' ? { agentId } : {}),
    message: { role, ...(model ? { model } : {}), content: text },
  };
  for (const key of omit) delete entry[key];
  fs.writeFileSync(file, [...preamble, entry].map((line) => JSON.stringify(line)).join('\n').concat('\n'));
  return { file, uuid, sha: sha256Text(nativeText(text)), sessionId, agentId };
}

const phasesFor = (fp, overrides = {}) => releaseSteps.map((step, i) => ({
  label: step.label, pid: 5000 + i, nativeExitCode: 0, signal: null, terminationReason: 'native-exit',
  elapsedMs: 100, candidateBefore: fp, candidateAfter: fp, ...overrides,
}));

function buildEvidence(root, { run = {}, receipt = {}, transcript = null, reviewedAt = null, verdict = 'APPROVED' } = {}) {
  const evidenceDir = path.join(root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const fingerprint = candidateFingerprint(root);
  // ONE text for both the receipt transcript and the native reviewer message: the guard derives
  // the final review exclusively from the native assistant message (byte-identical enforcement),
  // so every transcript override is also written into the native reviewer session.
  const reviewText = transcript ?? `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${fingerprint}\nfinal delta verdict: APPROVED\n`;
  const reviewSession = writeStoreSession({
    name: 'reviewer', cwd: root, role: 'assistant', uuid: 'a1b2c3d4-1111-4a2b-8c3d-2b3c4d5e6f7a',
    text: reviewText,
    model: 'unic-opus-review',
    layout: 'subagent',
  });
  const resultPath = path.join(evidenceDir, 'result.json');
  writeJson(resultPath, {
    pid: 4242, candidate: fingerprint, startedAt: new Date(Date.now() - 120_000).toISOString(),
    phase: releaseSteps.at(-1).label, phaseStartedAt: new Date(Date.now() - 70_000).toISOString(),
    phaseResult: { pid: 4243, nativeExitCode: 0, signal: null, terminationReason: 'native-exit', elapsedMs: 1200 },
    phases: phasesFor(fingerprint), expectedPhases: releaseSteps.length,
    result: 'passed', exitCode: 0, finishedAt: new Date(Date.now() - 60_000).toISOString(), ...run,
  });
  const transcriptPath = path.join(evidenceDir, 'transcript.md');
  fs.writeFileSync(transcriptPath, transcript ?? reviewText);
  const receiptPath = path.join(evidenceDir, 'receipt.json');
  writeJson(receiptPath, {
    schema: 'ukit-release-review-receipt/1',
    candidate: fingerprint,
    version: VERSION,
    verdict,
    reviewedAt: reviewedAt ?? new Date(Date.now() - 30_000).toISOString(),
    reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor' },
    findings: { required: [] },
    evidence: {
      transcript: 'transcript.md', transcriptSha256: sha256(transcriptPath),
      reviewSession: { transcript: reviewSession.file, messageUuid: reviewSession.uuid, host: 'claude-code', contentSha256: reviewSession.sha },
    },
    ...receipt,
  });
  return { fingerprint, root, resultPath, receiptPath, transcriptPath, evidenceDir };
}

// Remote-provenance fixtures: the guard now also enforces the §4.2 ship order (git push →
// GitHub Release → npm publish). Fixtures have no real origin/GitHub, so every guard run gets
// PATH-injected git/gh shims (created OUTSIDE the repo root — a file inside would shift the
// candidate fingerprint) that satisfy the two remote checks for the fixture version; the git shim
// delegates every other call (ls-files fingerprint, rev-parse HEAD) to the real binary by
// stripping its own dir from PATH.
function fakeRemoteBin() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-remote-bin-'));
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

function runGuard(root, args = [], env = {}) {
  return spawnSync(process.execPath, [GUARD, ...args], {
    cwd: root, encoding: 'utf8', timeout: 20_000,
    env: { ...process.env, ...env, PATH: `${fakeRemoteBin()}:${process.env.PATH}` },
  });
}
const outputOf = (result) => `${result.stdout ?? ''}${result.stderr ?? ''}`;
const guardArgs = (built) => ['--verify-result', built.resultPath, '--review-receipt', built.receiptPath];

describe('release publish review receipt — verdicts, transcript anchoring and reviewer identity', () => {
  it('refuses REVIEW_PENDING and CHANGES-REQUESTED receipt verdicts; only exactly APPROVED passes', () => {
    for (const verdict of ['REVIEW_PENDING', 'CHANGES-REQUESTED', 'APPROVED WITH NOTES']) {
      const root = fixture();
      const built = buildEvidence(root, { verdict });
      const result = runGuard(root, guardArgs(built));
      expect(result.status, verdict).toBe(1);
      expect(outputOf(result), verdict).toContain('exactly APPROVED');
      expect(outputOf(result), verdict).toContain(verdict);
    }
  });

  it('refuses a transcript whose anchored final verdict is not exactly APPROVED (NOT APPROVED is not APPROVED)', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      transcript: `candidate fingerprint: ${candidateFingerprint(root)}\nfinal delta verdict: NOT APPROVED\n`,
    });
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.evidence.transcriptSha256 = sha256(built.transcriptPath);
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('exactly APPROVED');
    expect(outputOf(result)).toContain('NOT APPROVED');
  });

  it('refuses a transcript with a conflicting terminal verdict elsewhere (required minors, changes requested)', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      transcript: [
        `candidate fingerprint: ${candidateFingerprint(root)}`,
        'final delta verdict: APPROVED',
        'required minors: bump lorem ipsum; verdict: CHANGES-REQUESTED until fixed',
        '',
      ].join('\n'),
    });
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.evidence.transcriptSha256 = sha256(built.transcriptPath);
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('conflicting terminal verdict');
  });

  it('refuses a transcript with more than one final verdict declaration', () => {
    const root = fixture();
    const fp = candidateFingerprint(root);
    const built = buildEvidence(root, {
      transcript: `candidate fingerprint: ${fp}\nfinal delta verdict: APPROVED\nfinal delta verdict: APPROVED\n`,
    });
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.evidence.transcriptSha256 = sha256(built.transcriptPath);
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('exactly one final verdict');
  });

  it('accepts a review of the same candidate that finished before the verified run (review first, verify last)', () => {
    const root = fixture();
    const built = buildEvidence(root, { reviewedAt: new Date(Date.now() - 180_000).toISOString() });
    const result = runGuard(root, guardArgs(built));
    expect(outputOf(result)).not.toMatch(/stale review|predates/);
    expect(result.status).toBe(0);
  });

  it('refuses a future-dated review', () => {
    const root = fixture();
    const built = buildEvidence(root, { reviewedAt: new Date(Date.now() + 3_600_000).toISOString() });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('future-dated');
  });

  it('refuses a self-review — reviewer model must differ from the executor model', () => {
    const root = fixture();
    const built = buildEvidence(root, { receipt: { reviewer: { model: 'unic-sonnet-executor', executorModel: 'unic-sonnet-executor' } } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('independent review');
  });

  it('refuses an undisclosed reviewer identity fallback, and discloses a justified one', () => {
    const root = fixture();
    const bare = buildEvidence(root, { receipt: { reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor', identityFallback: true } } });
    const refused = runGuard(root, guardArgs(bare));
    expect(refused.status).toBe(1);
    expect(outputOf(refused)).toContain('fallbackReason');

    const root2 = fixture();
    const justified = buildEvidence(root2, { receipt: { reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor', identityFallback: true, fallbackReason: 'reviewer host exposes no model id' } } });
    const ok = runGuard(root2, guardArgs(justified));
    expect(ok.status).toBe(0);
    expect(outputOf(ok)).toContain('DISCLOSED reviewer identity fallback: reviewer host exposes no model id');
    const decision = JSON.parse(fs.readFileSync(path.join(justified.evidenceDir, `publish-${VERSION}.json`), 'utf8'));
    expect(decision.review.fallback).toBe('reviewer host exposes no model id');
  });

  it('refuses a receipt whose transcript was altered after signing (sha mismatch)', () => {
    const root = fixture();
    const built = buildEvidence(root);
    fs.appendFileSync(built.transcriptPath, 'verdict retroactively edited\n');
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('sha256 mismatch');
  });

  it('refuses a receipt with no transcript — attestation alone is not independent review', () => {
    const root = fixture();
    const built = buildEvidence(root, { receipt: { evidence: {} } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('transcript not found');
  });

  it('refuses a transcript that never mentions the exact candidate fingerprint', () => {
    const root = fixture();
    const built = buildEvidence(root, { transcript: `reviewed @ngockhoale/ukit ${VERSION}; no verdict recorded\n` });
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.evidence.transcriptSha256 = sha256(built.transcriptPath);
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('exact candidate fingerprint');
  });

  it('refuses an unofficial receipt schema and a candidate/version identity mismatch', () => {
    const root = fixture();
    const built = buildEvidence(root, { receipt: { schema: 'my-opinion.txt' } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('schema');

    const root2 = fixture();
    const built2 = buildEvidence(root2, { receipt: { version: '0.0.0' } });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain('identity mismatch');
  });
});

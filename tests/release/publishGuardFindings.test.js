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
// an independent final review receipt that must DECLARE its required-findings ledger; an APPROVED
// verdict only publishes when every required finding is resolved AND its resolution is bound in the
// review transcript — explicit zero-work declarations are accepted, but a zero-work clause cannot hide
// a later required finding.
// This part is the REQUIRED-FINDINGS LEDGER MATRIX. Core verification/candidate checks live in
// publishGuard.test.js, receipt verdicts/transcript anchoring in publishGuardReceipt.test.js, native
// reviewer provenance in publishGuardNativeReview.test.js, the shipped wiring + real npm/verifier
// drives in publishGuardWired.test.js.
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

describe('release publish required findings ledger', () => {
  it('refuses a receipt that does not declare its required-findings ledger', () => {
    const root = fixture();
    const built = buildEvidence(root, { receipt: { findings: undefined } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('must declare findings.required');
  });

  it('refuses an unresolved required finding in the receipt', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      receipt: { findings: { required: [{ text: 'required minor: bump lorem ipsum', resolved: false }] } },
    });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('unresolved required finding blocks publish');
  });

  it('refuses a resolved required finding that is not bound to the review transcript', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      receipt: { findings: { required: [{ text: 'required minor: bump lorem ipsum', resolved: true, resolution: 'lorem bump landed in the candidate' }] } },
    });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toMatch(/required finding '.*' is not bound in the review transcript/);
  });

  it('refuses an APPROVED transcript that still declares unresolved required work', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      transcript: [
        `candidate fingerprint: ${candidateFingerprint(root)}`,
        `review of @ngockhoale/ukit ${VERSION}`,
        'final delta verdict: APPROVED',
        'unresolved required minors: bump lorem ipsum',
        '',
      ].join('\n'),
    });
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.evidence.transcriptSha256 = sha256(built.transcriptPath);
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('unresolved required');
  });

  it.each([
    'zero unresolved required findings remain.',
    'no unresolved required findings remain.',
    'unresolved required findings: none.',
    'unresolved required findings: 0.',
  ])('accepts an explicit zero-required-work declaration: %s', (declaration) => {
    const root = fixture();
    const built = buildEvidence(root, {
      transcript: `candidate fingerprint: ${candidateFingerprint(root)}\nreview of @ngockhoale/ukit ${VERSION}\n${declaration}\nfinal delta verdict: APPROVED\n`,
    });
    const result = runGuard(root, guardArgs(built));
    expect(result.status, outputOf(result)).toBe(0);
  });

  it('does not let a zero-work clause hide a later required finding', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      transcript: `candidate fingerprint: ${candidateFingerprint(root)}\nreview of ${VERSION}\nzero unresolved required findings; unresolved required minors: fix attribution\nfinal delta verdict: APPROVED\n`,
    });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('unresolved required');
  });

  it('passes when every required finding is resolved and bound to the transcript', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      transcript: [
        `candidate fingerprint: ${candidateFingerprint(root)}`,
        `review of @ngockhoale/ukit ${VERSION}`,
        'required minor: bump lorem ipsum',
        'resolution: lorem bump landed in the candidate',
        'final delta verdict: APPROVED',
        '',
      ].join('\n'),
      receipt: { findings: { required: [{ text: 'required minor: bump lorem ipsum', resolved: true, resolution: 'lorem bump landed in the candidate' }] } },
    });
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.evidence.transcriptSha256 = sha256(built.transcriptPath);
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status, outputOf(result)).toBe(0);
    expect(outputOf(result)).toContain('[release:publish-guard] PASS');
  });
});

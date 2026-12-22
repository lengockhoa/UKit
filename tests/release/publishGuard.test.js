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
// (1) an official verify-release PASS whose per-phase evidence is bound to the SHARED verifier step
// list (release-steps.mjs) — exact labels, order and count, native exit 0, candidate before/after.
// There is no owner-authorization prerequisite (removed in 3.4.85): a verified, independently
// approved candidate publishes without any approval message.
// This part is the CORE GUARD MATRIX: usage/env argument handling, verification-result parsing
// against the shared step list, and candidate binding (drift between phases and current bytes).
// Receipt verdicts / transcript anchoring live in publishGuardReceipt.test.js, native reviewer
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

describe('release publish prerequisite guard (3.4.72)', () => {
  it('passes a verified, independently APPROVED candidate with no owner authorization and records a non-circular decision', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const result = runGuard(root, guardArgs(built));
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(outputOf(result)).toContain('[release:publish-guard] PASS');
    const decision = JSON.parse(fs.readFileSync(path.join(built.evidenceDir, `publish-${VERSION}.json`), 'utf8'));
    expect(decision.candidate).toBe(built.fingerprint);
    expect(decision.review.verdict).toBe('APPROVED');
    expect(decision.verified.result).toBe('passed');
    expect(decision.verified.phases).toBe(releaseSteps.length);
    expect(decision.authorization).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(built.receiptPath, 'utf8')).authorization).toBeUndefined();
    expect(outputOf(result)).not.toMatch(/owner|authoriz/i);
    // Decision evidence lives under .ukit/storage/, which the candidate fingerprint excludes: no circularity.
    expect(candidateFingerprint(root)).toBe(built.fingerprint);
  });
});

describe('release publish prerequisite guard (3.4.72) — verification evidence and candidate binding', () => {
  it('ignores a leftover authorization block in an old receipt (no owner prerequisite)', () => {
    const root = fixture();
    const built = buildEvidence(root, { receipt: { authorization: { by: 'executor-agent', source: { transcript: '/unused.jsonl' } } } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status, outputOf(result)).toBe(0);
    expect(outputOf(result)).toContain('[release:publish-guard] PASS');
  });

  it('fails closed with usage when publish runs without evidence paths', () => {
    const result = runGuard(fixture());
    expect(result.status).toBe(2);
    expect(outputOf(result)).toContain('UKIT_RELEASE_VERIFY_RESULT');
    expect(outputOf(result)).toContain('UKIT_RELEASE_REVIEW_RECEIPT');
  });

  it('accepts evidence paths from environment variables (prepublishOnly has no argv)', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const result = runGuard(root, [], { UKIT_RELEASE_VERIFY_RESULT: built.resultPath, UKIT_RELEASE_REVIEW_RECEIPT: built.receiptPath });
    expect(result.status).toBe(0);
  });

  it('refuses a missing verification result', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const result = runGuard(root, ['--verify-result', path.join(root, 'missing', 'result.json'), '--review-receipt', built.receiptPath]);
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('verification evidence not found');
  });

  it('refuses a verification run that did not PASS end to end', () => {
    const root = fixture();
    const built = buildEvidence(root, { run: { result: 'failed', exitCode: 7 } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain("not 'passed'");
  });

  it('refuses a legacy result.json that lacks the per-phase evidence list', () => {
    const root = fixture();
    const built = buildEvidence(root, { run: { phases: undefined, expectedPhases: undefined } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('per-phase evidence missing');
  });

  it('refuses a self-declared step list (expectedPhases=0 with phases=[]) instead of trusting the run', () => {
    const root = fixture();
    const built = buildEvidence(root, { run: { phases: [], expectedPhases: 0 } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('phase evidence incomplete');
  });

  it('refuses a fabricated shorter phase list even when the run declares a matching count', () => {
    const root = fixture();
    const fp = candidateFingerprint(root);
    const built = buildEvidence(root, { run: { phases: phasesFor(fp, {}).slice(0, 1), expectedPhases: 1 } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('phase evidence incomplete');
  });

  it('refuses reordered or renamed phases against the shared verifier step definition', () => {
    const root = fixture();
    const fp = candidateFingerprint(root);
    const phases = phasesFor(fp);
    const swapped = phases[1]; phases[1] = phases[2]; phases[2] = swapped;
    const built = buildEvidence(root, { run: { phases } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('official verifier phase');
  });

  it('refuses any phase that did not end in native exit 0 (deadline or signal), even if the final phase passed', () => {
    const root = fixture();
    const phases = phasesFor(candidateFingerprint(root));
    phases[1] = { ...phases[1], nativeExitCode: null, signal: 'SIGKILL', terminationReason: 'phase-deadline' };
    const built = buildEvidence(root, { run: { phases } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('native exit 0');
  });

  it('refuses a candidate that changed during any phase (before/after mismatch)', () => {
    const root = fixture();
    const phases = phasesFor(candidateFingerprint(root));
    phases[0] = { ...phases[0], candidateAfter: 'f'.repeat(64) };
    const built = buildEvidence(root, { run: { phases } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('candidate drift');
  });

  it('refuses candidate drift between the verified run and the current bytes', () => {
    const root = fixture();
    const built = buildEvidence(root);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'changed after verification\n');
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('drift');
  });
});

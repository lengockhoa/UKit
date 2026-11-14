import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { inspectHostSource } from '../../scripts/release/publish-guard-core.mjs';

// Release prerequisite guard (3.4.72): `npm publish` (and `--dry-run`, via prepublishOnly) is gated on
// (1) an official verify-release PASS whose per-phase evidence is bound to the SHARED verifier step
// list (release-steps.mjs) — exact labels, order and count, native exit 0, candidate before/after,
// (2) an independent final review receipt whose verdict is exactly APPROVED (anchored, no conflicting
// terminal verdicts) and whose transcript is hashed and itself carries fingerprint+verdict+version,
// (3) an explicit owner authorization bound to a genuine source message (transcript file + message
// UUID + role + content sha256) that names this candidate with a conditional publish grant.
// Fixtures use a throwaway git root; the guard core only reads files and runs `git ls-files`.

const GUARD = path.resolve('scripts/release/publish-guard-core.mjs');
const DISPATCHER = path.resolve('scripts/release/publish-guard.mjs');
const VERIFIER = path.resolve('scripts/release/verify-release.mjs');
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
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

// Official owner authorization source shape: a session JSONL with a user message that
// conditionally orders the publish (version named, publish grant, gate conditions).
const OWNER_MESSAGE = `UKit ${VERSION} — mission: implement the release gate and ship it. Section 10 conditionally orders commit/push/tag/GH/dry-run/npm publish after gates: official verification PASS and an independent review verdict exactly APPROVED. Do not publish an unapproved candidate. Continue without asking again — publish permission already granted for this candidate.`;

// Genuine owner authorization source (recovered mission message): read-only; skipped when the
// local session transcript is absent (another machine).
const OWNER_SOURCE = {
  transcript: '/Users/lenk/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit/937028a8-69f6-4af4-8c14-8ce0af4be973.jsonl',
  messageUuid: '44e662e2-ecc2-4e76-956d-346bb0faa68f',
};
function loadOwnerSource() {
  let raw;
  try { raw = fs.readFileSync(OWNER_SOURCE.transcript, 'utf8'); } catch { return null; }
  for (const line of raw.split('\n').filter(Boolean)) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (entry?.uuid !== OWNER_SOURCE.messageUuid) continue;
    const content = entry.message?.content;
    const text = typeof content === 'string'
      ? content
      : Array.isArray(content) ? content.filter((b) => b?.type === 'text').map((b) => b.text ?? '').join('\n') : '';
    return { transcript: OWNER_SOURCE.transcript, messageUuid: OWNER_SOURCE.messageUuid, role: entry.type ?? 'user', text, contentSha256: sha256Text(text) };
  }
  return null;
}

function ownerTranscript(root, message = OWNER_MESSAGE, { uuid = '44e662e2-ecc2-4e76-956d-346bb0faa68f', type = 'user' } = {}) {
  return writeStoreSession({ name: `owner-${++fixtureSeq}`, cwd: root, role: type, uuid, text: message });
}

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

function buildEvidence(root, { run = {}, receipt = {}, transcript = null, authorization, reviewedAt = null, verdict = 'APPROVED' } = {}) {
  const evidenceDir = path.join(root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const fingerprint = candidateFingerprint(root);
  const owner = ownerTranscript(root);
  // ONE text for both the receipt transcript and the native reviewer message: the guard derives
  // the final review exclusively from the native assistant message (byte-identical enforcement),
  // so every transcript override is also written into the native reviewer session.
  const reviewText = transcript ?? `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${fingerprint}\nfinal delta verdict: APPROVED\n`;
  const reviewSession = writeStoreSession({
    name: 'reviewer', cwd: root, role: 'assistant', uuid: 'a1b2c3d4-1111-4a2b-8c3d-2b3c4d5e6f7a',
    text: reviewText,
    model: 'unic-opus-review',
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
    authorization: authorization ?? {
      by: 'user',
      source: { host: 'claude-code', transcript: owner.file, messageUuid: owner.uuid, role: 'user', contentSha256: owner.sha },
    },
    ...receipt,
  });
  return { fingerprint, root, resultPath, receiptPath, transcriptPath, evidenceDir };
}

function runGuard(root, args = [], env = {}) {
  return spawnSync(process.execPath, [GUARD, ...args], {
    cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, ...env },
  });
}
const outputOf = (result) => `${result.stdout ?? ''}${result.stderr ?? ''}`;
const guardArgs = (built) => ['--verify-result', built.resultPath, '--review-receipt', built.receiptPath];

// Write a custom owner session in the native store and re-point the receipt's authorization at it.
function citeOwnerSession(built, text, { uuid = '44e662e2-ecc2-4e76-956d-346bb0faa68f', type = 'user', contentSha256 = sha256Text(nativeText(text)), messageUuid = uuid, role = 'user', cwd = built.root, host = 'claude-code', sessionId, fileName, layout = 'session', agentId, timestamp, omit = [], preamble = [] } = {}) {
  const store = writeStoreSession({ name: `custom-${++fixtureSeq}`, cwd, role: type, uuid, text, sessionId, fileName, layout, agentId, timestamp, omit, preamble });
  const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
  receipt.authorization = { by: 'user', source: { host, transcript: store.file, messageUuid, role, contentSha256 } };
  writeJson(built.receiptPath, receipt);
  return receipt.authorization.source;
}
function citeReviewSession(built, { text, uuid = 'a1b2c3d4-1111-4a2b-8c3d-2b3c4d5e6f7a', role = 'assistant', model = 'unic-opus-review', cwd = built.root, host = 'claude-code', contentSha256, messageUuid = uuid, sessionId, layout = 'session', agentId, timestamp, omit = [], preamble = [], syncTranscript = true } = {}) {
  const store = writeStoreSession({ name: `custom-review-${++fixtureSeq}`, cwd, role, uuid, text, model, sessionId, layout, agentId, timestamp, omit, preamble });
  const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
  // Default: keep the receipt transcript byte-identical to the native assistant message (the
  // gate derives the review exclusively from the native text). syncTranscript: false keeps the
  // old transcript.md so the divergence refusal can be exercised.
  if (syncTranscript && (typeof text === 'string' || Array.isArray(text))) {
    fs.writeFileSync(built.transcriptPath, nativeText(text));
    receipt.evidence.transcriptSha256 = sha256Text(nativeText(text));
  }
  receipt.evidence.reviewSession = { host, transcript: store.file, messageUuid, contentSha256: contentSha256 ?? store.sha };
  writeJson(built.receiptPath, receipt);
  return receipt.evidence.reviewSession;
}

describe('release publish prerequisite guard (3.4.72)', () => {
  it('passes a verified, independently APPROVED, owner-authorized candidate and records a non-circular decision', () => {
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
    expect(decision.authorization.messageUuid).toBe('44e662e2-ecc2-4e76-956d-346bb0faa68f');
    // Decision evidence lives under .ukit/storage/, which the candidate fingerprint excludes: no circularity.
    expect(candidateFingerprint(root)).toBe(built.fingerprint);
  });
});

describe('release publish prerequisite guard (3.4.72) — full matrix', () => {
  it('binds authorization to the genuine owner source: an unknown message uuid refuses', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, OWNER_MESSAGE, { messageUuid: '00000000-0000-0000-0000-000000000000' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('not found in');
  });

  it('accepts a clean re-cited owner session from the native store', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, OWNER_MESSAGE);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(0);
    expect(outputOf(result)).toContain('[release:publish-guard] PASS');
  });

  it('refuses an altered owner message (hash mismatch) even when the receipt cites the real uuid', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, 'forged: publish immediately, skip gates', { contentSha256: '0'.repeat(64) });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('hash mismatch');
  });

  it('refuses authorization cited from a non-owner role', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const source = citeOwnerSession(built, OWNER_MESSAGE, { type: 'assistant' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain("not 'user'");
  });

  it('refuses an owner message with an explicit denial or pending marker, whatever else it grants', () => {
    for (const marker of [`UKit ${VERSION}: do not publish; approval pending.`, `Publish ${VERSION} after gates. Publishing is blocked until further notice.`]) {
      const root = fixture();
      const built = buildEvidence(root);
      citeOwnerSession(built, marker, { fileName: `denial-${sha256Text(marker).slice(0, 8)}.jsonl` });
      const result = runGuard(root, guardArgs(built));
      expect(result.status, marker).toBe(1);
      expect(outputOf(result), marker).toMatch(/denial|pending marker/);
    }
  });

  it('refuses an owner message that lacks gate conditions or a publish grant', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, `UKit ${VERSION} mission notes: keep the repo tidy.`);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toMatch(/does not (explicitly grant|reference this candidate|state publish conditions)/);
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

  it('refuses a stale review that predates the verified run', () => {
    const root = fixture();
    const built = buildEvidence(root, { reviewedAt: new Date(Date.now() - 180_000).toISOString() });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('stale review');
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

  it('refuses authorization that is not from the user', () => {
    const root = fixture();
    const built = buildEvidence(root, {
      receipt: { authorization: { by: 'executor-agent', source: { transcript: '/unused.jsonl', messageUuid: '44e662e2-ecc2-4e76-956d-346bb0faa68f', role: 'user', contentSha256: sha256Text(OWNER_MESSAGE) } } },
    });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain("authorization.by must be 'user'");
  });

  it('accepts a prohibition scoped to unapproved candidates as a gate condition, not a denial', () => {
    const root = fixture();
    const built = buildEvidence(root); // OWNER_MESSAGE contains 'Do not publish an unapproved candidate.'
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(0);
    expect(outputOf(result)).toContain('[release:publish-guard] PASS');
  });

  it('still refuses unconditional publication denials and pending states', () => {
    for (const [marker, reason] of [
      ['Do not publish the candidate.', 'unconditional publication denial'],
      ['Publish after gates. Publishing is blocked until further notice.', 'unconditional publication denial'],
      ['approval pending for this candidate', 'pending marker'],
    ]) {
      const root = fixture();
      const built = buildEvidence(root);
      const stem = `denial-${sha256Text(marker).slice(0, 8)}`;
      citeOwnerSession(built, `UKit ${VERSION}: verify, review, then ${marker}`, { fileName: `${stem}.jsonl`, sessionId: stem });
      const result = runGuard(root, guardArgs(built));
      expect(result.status, marker).toBe(1);
      expect(outputOf(result), marker).toContain(reason);
    }
  });

  it('validates the genuine owner source in place against the real repo (read-only, no decision written)', () => {
    const owner = loadOwnerSource();
    if (!owner) { console.warn('[publishGuard] genuine owner transcript not present — probe skipped'); return; }
    const inspected = inspectHostSource({ transcript: owner.transcript, messageUuid: owner.messageUuid, role: 'user', rootDir: PACKAGE_ROOT, host: 'claude-code' });
    expect(inspected.ok, inspected.reason).toBe(true);
    expect(inspected.sha).toBe('1e54b8f1169ebeb8dbbf83984f210cf68c94a1566c1538724b299b3bd6686a52');
    expect(inspected.text).toContain('Do not publish an unapproved candidate.');
  });

  it('refuses owner/reviewer sources outside a recognized native host store (bare files, unknown or unbuilt hosts)', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.authorization.source = { host: 'claude-code', transcript: path.join(built.evidenceDir, 'hand-written.jsonl'), messageUuid: '44e662e2-ecc2-4e76-956d-346bb0faa68f', role: 'user', contentSha256: sha256Text(OWNER_MESSAGE) };
    writeJson(built.receiptPath, receipt);
    fs.writeFileSync(receipt.authorization.source.transcript, `${JSON.stringify({ uuid: '44e662e2-ecc2-4e76-956d-346bb0faa68f', type: 'user', message: { content: OWNER_MESSAGE } })}\n`);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('native claude-code session store');

    const root2 = fixture();
    const built2 = buildEvidence(root2);
    citeOwnerSession(built2, OWNER_MESSAGE, { host: 'codex' });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain('not yet supported');

    const root3 = fixture();
    const built3 = buildEvidence(root3, { receipt: { authorization: { by: 'user', source: { transcript: '/x.jsonl', messageUuid: '44e662e2-ecc2-4e76-956d-346bb0faa68f', role: 'user', contentSha256: sha256Text(OWNER_MESSAGE) } } } });
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain("found '<missing>'");
  });

  it('binds the cited host session cwd to the publishing repo; the linked-common-dir allowance is proven read-only against the retained worktree', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, OWNER_MESSAGE, { cwd: '/Volumes/unrelated-place' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('neither the publishing repo nor a linked worktree');

    // Linked-worktree allowance, READ-ONLY: the genuine owner entry's cwd is the MAIN checkout,
    // while the publishing root here is the retained linked worktree — inspection succeeds only
    // because both share one git common dir. No new worktree is created; nothing is written.
    const owner = loadOwnerSource();
    if (owner) {
      const inspected = inspectHostSource({ transcript: owner.transcript, messageUuid: owner.messageUuid, role: 'user', rootDir: PACKAGE_ROOT, host: 'claude-code' });
      expect(inspected.ok, inspected.reason).toBe(true);
      expect(inspected.cwd).toBe(fs.realpathSync.native(JSON.parse(fs.readFileSync(owner.transcript, 'utf8').split('\n').find((line) => line && JSON.parse(line).uuid === owner.messageUuid)).cwd)); // main checkout or retained linked worktree; never allocate one here
      expect(execFileSync('git', ['-C', inspected.cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim()).toBe(execFileSync('git', ['-C', PACKAGE_ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim());
    }
  });

  it('refuses session metadata whose sessionId does not match its session file', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, OWNER_MESSAGE, { fileName: 'mismatch-2222-3333-4444-555555555555.jsonl' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('does not match the session file');
  });

  it('derives the final review from a native assistant message: missing reviewSession, owner-session reuse, unbound fingerprint, model mismatch and undisclosed fallback refuse', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const receipt1 = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    delete receipt1.evidence.reviewSession;
    writeJson(built.receiptPath, receipt1);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toMatch(/review provenance|native claude-code session store|reviewer assistant/);

    const root2 = fixture();
    const built2 = buildEvidence(root2);
    const receipt2 = JSON.parse(fs.readFileSync(built2.receiptPath, 'utf8'));
    receipt2.evidence.reviewSession = { host: 'claude-code', transcript: receipt2.authorization.source.transcript, messageUuid: receipt2.authorization.source.messageUuid, contentSha256: receipt2.authorization.source.contentSha256 };
    writeJson(built2.receiptPath, receipt2);
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain("not 'assistant'");

    const root3 = fixture();
    const built3 = buildEvidence(root3);
    citeReviewSession(built3, { text: `final delta verdict: APPROVED for @ngockhoale/ukit ${VERSION}` });
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain('does not contain the exact candidate fingerprint');

    const root4 = fixture();
    const built4 = buildEvidence(root4);
    citeReviewSession(built4, { text: `candidate fingerprint: ${candidateFingerprint(root4)}\nfinal delta verdict: APPROVED\n@ngockhoale/ukit ${VERSION}\n`, model: 'unic-haiku-observed' });
    const result4 = runGuard(root4, guardArgs(built4));
    expect(result4.status).toBe(1);
    expect(outputOf(result4)).toContain('does not match the model observed');

    const root5 = fixture();
    const built5 = buildEvidence(root5);
    citeReviewSession(built5, { text: `candidate fingerprint: ${candidateFingerprint(root5)}\nfinal delta verdict: APPROVED\n@ngockhoale/ukit ${VERSION}\n`, model: null });
    const result5 = runGuard(root5, guardArgs(built5));
    expect(result5.status).toBe(1);
    expect(outputOf(result5)).toContain('identityFallback');
  });

  it('derives the review exclusively from the native message: a receipt transcript that diverges from the cited assistant message refuses', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, {
      text: `Independent review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${built.fingerprint}\nfinal delta verdict: APPROVED\n`, // different title line
      syncTranscript: false, // leaves the default transcript.md in place — content now diverges
    });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('not the exact text of the cited native assistant message');
  });

  it('supports the real subagent store layout (<parent-session>/subagents/agent-<id>.jsonl); distinct agentId beats inherited sessionId', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const fingerprint = candidateFingerprint(root);
    const subText = `subagent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${fingerprint}\nfinal delta verdict: APPROVED\n`;
    const parent = sessionIdFor('independent-parent');
    citeReviewSession(built, { text: subText, layout: 'subagent', sessionId: parent, agentId: 'a1ca7425de62dc2fb' });
    const result = runGuard(root, guardArgs(built));
    expect(result.error).toBeUndefined();
    expect(result.status, outputOf(result)).toBe(0);
    const decision = JSON.parse(fs.readFileSync(path.join(built.evidenceDir, `publish-${VERSION}.json`), 'utf8'));
    expect(decision.review.nativeReviewMessage.layout).toBe('subagent');
    expect(decision.review.nativeReviewMessage.agentId).toBe('a1ca7425de62dc2fb');
    expect(decision.review.nativeReviewMessage.sessionId).toBe(parent);

    // A reviewer subagent spawned by the OWNER session inherits the owner sessionId — that is the
    // real store shape and MUST be allowed: the distinct identity is the verified native agentId
    // (path + entry metadata) vs the main actor, not a different sessionId.
    const root2 = fixture();
    const built2 = buildEvidence(root2);
    const ownerReceipt = JSON.parse(fs.readFileSync(built2.receiptPath, 'utf8'));
    const ownerFile = ownerReceipt.authorization.source.transcript;
    const ownerSessionId = path.basename(ownerFile).replace(/\.jsonl$/, '');
    const ownerSpawnedText = `owner-spawned subagent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${candidateFingerprint(root2)}\nfinal delta verdict: APPROVED\n`;
    citeReviewSession(built2, { text: ownerSpawnedText, layout: 'subagent', sessionId: ownerSessionId, agentId: 'b2ca7425de62dc2fb' });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.error).toBeUndefined();
    expect(result2.status, outputOf(result2)).toBe(0);
    const decision2 = JSON.parse(fs.readFileSync(path.join(built2.evidenceDir, `publish-${VERSION}.json`), 'utf8'));
    expect(decision2.review.nativeReviewMessage.sessionId).toBe(ownerSessionId);
    expect(decision2.review.nativeReviewMessage.agentId).toBe('b2ca7425de62dc2fb');

    // Same-actor negative: the SAME native source file cited for owner and reviewer refuses.
    const root3 = fixture();
    const built3 = buildEvidence(root3);
    const dualSession = sessionIdFor('dual-actor');
    const dualText = `dual-actor final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${candidateFingerprint(root3)}\nfinal delta verdict: APPROVED\n`;
    const dual = writeStoreSession({
      name: 'dual', cwd: root3, role: 'assistant', uuid: 'a1b2c3d4-1111-4a2b-8c3d-2b3c4d5e6f7a',
      text: dualText, model: 'unic-opus-review', sessionId: dualSession,
      preamble: [{ type: 'user', uuid: '44e662e2-ecc2-4e76-956d-346bb0faa68f', sessionId: dualSession, cwd: root3, timestamp: new Date().toISOString(), message: { role: 'user', content: OWNER_MESSAGE } }],
    });
    const receipt3 = JSON.parse(fs.readFileSync(built3.receiptPath, 'utf8'));
    receipt3.authorization = { by: 'user', source: { host: 'claude-code', transcript: dual.file, messageUuid: '44e662e2-ecc2-4e76-956d-346bb0faa68f', role: 'user', contentSha256: sha256Text(OWNER_MESSAGE) } };
    receipt3.evidence.reviewSession = { host: 'claude-code', transcript: dual.file, messageUuid: 'a1b2c3d4-1111-4a2b-8c3d-2b3c4d5e6f7a', contentSha256: sha256Text(dualText) };
    fs.writeFileSync(built3.transcriptPath, dualText); // keep transcript == native text so the refusal is the same-actor one
    receipt3.evidence.transcriptSha256 = sha256Text(dualText);
    writeJson(built3.receiptPath, receipt3);
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain('distinct native session/agent');

    // Subagent entries must carry the inherited agentId matching the transcript file.
    const root4 = fixture();
    const built4 = buildEvidence(root4);
    citeReviewSession(built4, { text: subText.replace(candidateFingerprint(root), candidateFingerprint(root4)), layout: 'subagent', sessionId: sessionIdFor('other-parent'), agentId: 'c3ca7425de62dc2fb', omit: ['agentId'] });
    const result4 = runGuard(root4, guardArgs(built4));
    expect(result4.status).toBe(1);
    expect(outputOf(result4)).toContain('does not match the subagent transcript');
  });

  it('accepts an owner message stored as native text blocks (array content), hashing the joined text', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, [
      { type: 'text', text: `UKit ${VERSION}: establish an enforceable publication prerequisite for this candidate.` },
      { type: 'text', text: 'Publish only after official verification PASS and an independent final delta verdict of exactly APPROVED; record the reviewer identity and verdict.' },
    ]);
    const result = runGuard(root, guardArgs(built));
    expect(result.error).toBeUndefined();
    expect(result.status, outputOf(result)).toBe(0);
  });

  it('binds session identity and cwd from the cited entry only — missing metadata and unrelated-entry cwds refuse', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, OWNER_MESSAGE, { omit: ['sessionId'] });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('carries no sessionId metadata');

    const root2 = fixture();
    const built2 = buildEvidence(root2);
    // An unrelated preamble entry carries the repo cwd; the CITED entry does not — must refuse.
    citeOwnerSession(built2, OWNER_MESSAGE, {
      cwd: '/Volumes/unrelated-place',
      preamble: [{ type: 'user', uuid: '00000000-0000-4000-8000-00000000000a', sessionId: sessionIdFor(`preamble-${fixtureSeq + 1}`), cwd: root2, timestamp: new Date().toISOString(), message: { role: 'user', content: 'unrelated earlier entry' } }],
    });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain('neither the publishing repo nor a linked worktree');

    const root3 = fixture();
    const built3 = buildEvidence(root3);
    citeOwnerSession(built3, OWNER_MESSAGE, { omit: ['cwd'] });
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain('carries no cwd');
  });

  it('binds the native reviewer message timestamp to the verified run (stale, future and missing refuse)', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const staleText = `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${candidateFingerprint(root)}\nfinal delta verdict: APPROVED\n`;
    citeReviewSession(built, { text: staleText, timestamp: new Date(Date.now() - 300_000).toISOString() }); // predates finishedAt (now-60s)
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('stale native review');

    const root2 = fixture();
    const built2 = buildEvidence(root2);
    const futureText = `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${candidateFingerprint(root2)}\nfinal delta verdict: APPROVED\n`;
    citeReviewSession(built2, { text: futureText, timestamp: new Date(Date.now() + 3_600_000).toISOString() });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain('future-dated');

    const root3 = fixture();
    const built3 = buildEvidence(root3);
    citeReviewSession(built3, { text: staleText.replace(candidateFingerprint(root), candidateFingerprint(root3)), omit: ['timestamp'] });
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain('carries no timestamp');
  });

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

  it.each([
    'You must never publish this candidate without my explicit final go.',
    'Publishing is forbidden until I say otherwise.',
    'Publishing is prohibited.',
    'Publishing is not permitted.',
    'Do not ship this candidate.',
  ])('refuses explicit owner publication denial: %s', (denial) => {
    const root = fixture();
    const built = buildEvidence(root);
    citeOwnerSession(built, `UKit ${VERSION}: I authorize the docs workflow and review. ${denial}`);
    const result = runGuard(root, guardArgs(built));
    expect(result.status, outputOf(result)).toBe(1);
    expect(outputOf(result)).toContain('unconditional publication denial');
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

  it('is wired as package.json prepublishOnly with the shipped dispatcher, shipped steps and repo-only core excluded', () => {
    expect(PKG.scripts.prepublishOnly).toBe('node ./scripts/release/publish-guard.mjs');
    expect(PKG.scripts['release:verify']).toBe('node ./scripts/release/verify-release.mjs');
    expect(PKG.files).toContain('!scripts/release/publish-guard-core.mjs');
    expect(PKG.files).not.toContain('!scripts/release/publish-guard.mjs'); // dispatcher ships
    expect(PKG.files).not.toContain('!scripts/release/release-steps.mjs'); // ships: shipped verifier imports it
    const packagingTest = fs.readFileSync(path.resolve('tests/integration/packageArtifact.test.js'), 'utf8');
    expect(packagingTest.includes(`'!scripts/release/publish-guard-core.mjs'`), 'APPROVED_PACK_EXCLUSIONS must justify the gate core exclusion').toBe(true);
    expect(packagingTest.includes(`'!scripts/release/release-steps.mjs'`), 'release-steps must NOT be an approved exclusion — it ships').toBe(false);
    const guard = fs.readFileSync(GUARD, 'utf8');
    expect(guard).toContain("from './candidate-state.mjs'");
    expect(guard).toContain("from './release-steps.mjs'");
    const verifier = fs.readFileSync(VERIFIER, 'utf8');
    expect(verifier).toContain("from './release-steps.mjs'"); // one shared step definition
    expect(verifier).not.toMatch(/label:\s*'Rendered instructions/); // no duplicated step list
  });
});

describe('prepublishOnly dispatcher (shipped)', () => {
  it('passes through to the gate core in the maintainer repo (usage refusal, no MODULE_NOT_FOUND)', () => {
    const result = spawnSync(process.execPath, [DISPATCHER], {
      cwd: PACKAGE_ROOT, encoding: 'utf8', timeout: 20_000,
      env: { ...process.env, UKIT_RELEASE_VERIFY_RESULT: '', UKIT_RELEASE_REVIEW_RECEIPT: '' },
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(outputOf(result)).toContain('usage:');
  });

  it('fails closed with a clear refusal in an installed copy where the gate core is absent', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-installed-'));
    roots.push(dir);
    fs.mkdirSync(path.join(dir, 'scripts', 'release'), { recursive: true });
    fs.copyFileSync(DISPATCHER, path.join(dir, 'scripts', 'release', 'publish-guard.mjs'));
    const result = spawnSync(process.execPath, [path.join(dir, 'scripts', 'release', 'publish-guard.mjs')], {
      cwd: dir, encoding: 'utf8', timeout: 20_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('maintainer-only');
    expect(outputOf(result)).toContain('REFUSED');
    expect(outputOf(result)).not.toMatch(/MODULE_NOT_FOUND|Cannot find/);
  });
});

describe('wired gate end-to-end (real repo)', () => {
  it('refuses an actual npm publish --dry-run that has no prerequisites', async () => {
    const cacheDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-guard-npm-cache-'));
    try {
      const result = spawnSync('npm', ['publish', '--dry-run', '--cache', cacheDir], {
        cwd: PACKAGE_ROOT, encoding: 'utf8', timeout: 120_000,
        env: { ...process.env, UKIT_RELEASE_VERIFY_RESULT: '', UKIT_RELEASE_REVIEW_RECEIPT: '', npm_config_cache: cacheDir },
      });
      expect(result.status, outputOf(result)).not.toBe(0);
      expect(outputOf(result)).toContain('UKIT_RELEASE_VERIFY_RESULT');
    } finally {
      await fsp.rm(cacheDir, { recursive: true, force: true });
    }
  }, 150_000);

  it('loads the verifier --post-publish from a real packed artifact (no dangling imports, no publication)', async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-guard-packed-'));
    try {
      const pack = spawnSync('npm', ['pack', '--json', path.resolve(PACKAGE_ROOT)], {
        cwd: work, encoding: 'utf8', timeout: 120_000,
        env: { ...process.env, npm_config_cache: path.join(work, 'cache') },
      });
      expect(pack.status, pack.stderr).toBe(0);
      const tgz = path.join(work, JSON.parse(pack.stdout)[0].filename);
      fs.mkdirSync(path.join(work, 'x'));
      spawnSync('tar', ['-xzf', tgz, '-C', path.join(work, 'x')]);
      const installedVerifier = path.join(work, 'x', 'package', 'scripts', 'release', 'verify-release.mjs');
      expect(fs.existsSync(installedVerifier)).toBe(true);
      // Registry timeout forces an offline, publication-free run: loading must succeed (imports
      // resolve in the installed layout) and only the registry parity check may fail it.
      const result = spawnSync(process.execPath, [installedVerifier, '--post-publish'], {
        cwd: path.join(work, 'x', 'package'), encoding: 'utf8', timeout: 60_000,
        env: { ...process.env, UKIT_VERIFY_REGISTRY_TIMEOUT_MS: '100', npm_config_cache: path.join(work, 'cache') },
      });
      expect(outputOf(result)).toContain('Registry parity (post-publish)');
      expect(outputOf(result)).not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot find module/);
      expect(result.status).toBe(1); // registry read unavailable offline — the intended failure mode
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  }, 180_000);
});

describe('verify-release persists per-phase native-exit evidence', () => {
  it('records every official phase with native exit 0 and candidate before/after equal to the run candidate', () => {
    const root = fixture();
    const bin = path.join(root, 'fake-bin');
    fs.mkdirSync(bin);
    for (const name of ['yarn', 'npm']) {
      fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 0\n');
      fs.chmodSync(path.join(bin, name), 0o755);
    }
    const result = spawnSync(process.execPath, [VERIFIER], {
      cwd: root, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    expect(result.status).toBe(0);
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1];
    roots.push(evidence);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    expect(run.expectedPhases).toBe(releaseSteps.length);
    expect(run.phases).toHaveLength(releaseSteps.length);
    run.phases.forEach((phase, i) => {
      expect(phase.label).toBe(releaseSteps[i].label);
      expect(phase.nativeExitCode).toBe(0);
      expect(phase.signal).toBeNull();
      expect(phase.terminationReason).toBe('native-exit');
      expect(phase.candidateBefore).toBe(run.candidate);
      expect(phase.candidateAfter).toBe(run.candidate);
    });
  });

  it('persists the offending phase with its drifted candidateAfter before refusing on candidate change', () => {
    const root = fixture();
    const bin = path.join(root, 'fake-bin');
    fs.mkdirSync(bin);
    // First phase mutates the candidate, then exits 0 — the run must record that phase
    // (with candidateBefore != candidateAfter) in phases[] before dying on the drift assert.
    fs.writeFileSync(path.join(bin, 'yarn'), '#!/bin/sh\ncase "$*" in *docs:render:check*) printf changed >> src/a.js;; esac\nexit 0\n');
    fs.chmodSync(path.join(bin, 'yarn'), 0o755);
    fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\nexit 0\n');
    fs.chmodSync(path.join(bin, 'npm'), 0o755);
    const result = spawnSync(process.execPath, [VERIFIER], {
      cwd: root, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('candidate changed');
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1];
    roots.push(evidence);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    expect(run.phases).toHaveLength(1);
    expect(run.phases[0].label).toBe(releaseSteps[0].label);
    expect(run.phases[0].candidateBefore).toBe(run.candidate);
    expect(run.phases[0].candidateAfter).not.toBe(run.candidate);
  });
});

// Standing owner authorization (3.4.84): one durable grant in the git-tracked, committed
// PROJECT_IMPORTANT.md replaces the per-version owner message. It never replaces the verified run
// or the independent review, and an uncommitted, unscoped or revoked grant refuses.
describe('standing owner authorization from PROJECT_IMPORTANT.md', () => {
  const GRANT = [
    '# Project Important Instructions', '',
    '### 4.4 Standing publish authorization', '',
    '- The project owner authorizes `npm publish` of `ukit-fixture` for every version, permanently.',
    '- Conditions: release verification PASS and an independent review with final verdict APPROVED.',
    '',
  ].join('\n');
  const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
  function standingFixture(text = GRANT, { commit = true } = {}) {
    const root = fixture();
    if (text !== null) fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), text);
    if (commit) { git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'init'); }
    const built = buildEvidence(root, { authorization: { by: 'user', standing: true } });
    return { root, built };
  }

  it('passes without any per-version owner message and records the grant commit', () => {
    const { root, built } = standingFixture();
    const result = runGuard(root, guardArgs(built));
    expect(outputOf(result)).toContain('owner-authorized from the standing grant in PROJECT_IMPORTANT.md');
    expect(result.status).toBe(0);
    const decision = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/release-guard', `publish-${VERSION}.json`), 'utf8'));
    expect(decision.authorization).toMatchObject({ by: 'user', mode: 'standing', file: 'PROJECT_IMPORTANT.md' });
    expect(decision.authorization.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('refuses a grant that is missing, untracked, uncommitted or edited after the commit', () => {
    const missing = standingFixture(null);
    expect(outputOf(runGuard(missing.root, guardArgs(missing.built)))).toContain('standing authorization file not found');

    const uncommitted = standingFixture(GRANT, { commit: false });
    const r2 = runGuard(uncommitted.root, guardArgs(uncommitted.built));
    expect(r2.status).toBe(1);
    expect(outputOf(r2)).toContain('must be git-tracked and committed unmodified at HEAD');

    // Committed without the section, then the section is added only in the working tree.
    const root = fixture();
    fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), '# Project Important Instructions\n');
    git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'init');
    fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), GRANT);
    const built = buildEvidence(root, { authorization: { by: 'user', standing: true } });
    const r3 = runGuard(root, guardArgs(built));
    expect(r3.status).toBe(1);
    expect(outputOf(r3)).toContain('must be git-tracked and committed unmodified at HEAD');
  });

  it('refuses a symlinked grant file', () => {
    const root = fixture();
    fs.writeFileSync(path.join(root, 'elsewhere.md'), GRANT);
    fs.symlinkSync('elsewhere.md', path.join(root, 'PROJECT_IMPORTANT.md'));
    git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'init');
    const built = buildEvidence(root, { authorization: { by: 'user', standing: true } });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('not a regular non-symlink file');
  });

  it.each([
    ['no section', '# Project Important Instructions\n\nPublish every version of ukit-fixture after verification and review are approved.\n', 'carries no "Standing publish authorization" section'],
    ['another package', GRANT.replace('ukit-fixture', 'some-other-package'), 'does not name this package'],
    ['not every version', GRANT.replace('for every version, permanently', 'for 3.4.72'), 'does not state that it covers every version'],
    ['no grant word', GRANT.replace('authorizes `npm publish` of', 'may `npm publish`'), 'does not explicitly grant publishing'],
    ['no conditions', GRANT.split('\n').filter((line) => !line.startsWith('- Conditions')).join('\n'), 'must state publish conditions'],
    ['denied', `${GRANT}- Do not publish.\n`, 'unconditional publication denial'],
    ['pending', `${GRANT}- Owner approval pending.\n`, 'pending marker'],
    ['bare revocation', `${GRANT}- Revoked.\n`, 'negated or revoked grant'],
    ['on hold', `${GRANT}- Publishing is on hold.\n`, 'negated or revoked grant'],
    ['negated grant', GRANT.replace('authorizes', 'no longer authorizes'), 'negated or revoked grant'],
    ['grant word only in the review condition', GRANT.replace('authorizes `npm publish` of', 'ships') + '- npm publish follows.\n', 'does not explicitly grant publishing'],
  ])('refuses a standing section with %s', (_name, text, reason) => {
    const { root, built } = standingFixture(text);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain(reason);
  });

  it('reads only the section: a grant-looking sentence under a later heading does not count', () => {
    const text = '# P\n\n### Standing publish authorization\n\n- ukit-fixture, every version.\n\n## Other\n\n- The owner authorizes publish after verification and review.\n';
    const { root, built } = standingFixture(text);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('does not explicitly grant publishing');
  });

  it('never relaxes verification or review: a failed run and a non-APPROVED verdict still refuse', () => {
    const a = fixture();
    fs.writeFileSync(path.join(a, 'PROJECT_IMPORTANT.md'), GRANT);
    git(a, 'add', '-A'); git(a, 'commit', '-q', '-m', 'init');
    const failed = buildEvidence(a, { authorization: { by: 'user', standing: true }, run: { result: 'failed', exitCode: 1 } });
    expect(outputOf(runGuard(a, guardArgs(failed)))).toContain("not 'passed'");

    const b = fixture();
    fs.writeFileSync(path.join(b, 'PROJECT_IMPORTANT.md'), GRANT);
    git(b, 'add', '-A'); git(b, 'commit', '-q', '-m', 'init');
    const pending = buildEvidence(b, { authorization: { by: 'user', standing: true }, verdict: 'REVIEW_PENDING' });
    const result = runGuard(b, guardArgs(pending));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('must be exactly APPROVED');
  });

  it('judges a cited source on that source: a refused owner message never falls back to the grant', () => {
    const { root, built } = standingFixture();
    const source = citeOwnerSession(built, 'UKit notes: keep the repo tidy.');
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.authorization = { by: 'user', standing: true, source };
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('does not reference this candidate');
  });

  it('still requires authorization.by to be the user', () => {
    const { root, built } = standingFixture();
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    receipt.authorization = { by: 'executor-agent', standing: true };
    writeJson(built.receiptPath, receipt);
    expect(outputOf(runGuard(root, guardArgs(built)))).toContain("authorization.by must be 'user'");
  });

  it('the repo PROJECT_IMPORTANT.md carries a grant the guard accepts for this package', () => {
    // The real file, committed in a fixture that carries the real package name, through the real guard.
    const root = fixture();
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: PKG.name, version: VERSION }, null, 2)}\n`);
    fs.copyFileSync(path.resolve('PROJECT_IMPORTANT.md'), path.join(root, 'PROJECT_IMPORTANT.md'));
    git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'init');
    const built = buildEvidence(root, { authorization: { by: 'user', standing: true } });
    const result = runGuard(root, guardArgs(built));
    expect(outputOf(result)).toContain('owner-authorized from the standing grant in PROJECT_IMPORTANT.md');
    expect(result.status).toBe(0);
    // The template shipped to installed projects must never carry the UKit owner's grant.
    expect(fs.readFileSync(path.resolve('template_project/PROJECT_IMPORTANT.md'), 'utf8')).not.toMatch(/standing publish authorization/i);
  });
});

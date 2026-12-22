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
// an independent final review whose provenance is a REAL native host session-store message: the guard
// binds the receipt's reviewSession to the cited assistant message (uuid lookup, content hash, role,
// model identity, cwd/session-file identity, subagent layout, timestamps) and derives the final review
// exclusively from that native text.
// This part is the NATIVE PROVENANCE MATRIX. Core verification/candidate checks live in
// publishGuard.test.js, receipt verdicts/transcript anchoring in publishGuardReceipt.test.js,
// required findings in publishGuardFindings.test.js, the shipped wiring + real npm/verifier drives
// in publishGuardWired.test.js.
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

const reviewTextFor = (root) => `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${candidateFingerprint(root)}\nfinal delta verdict: APPROVED\n`;
function citeReviewSession(built, { text = reviewTextFor(built.root), uuid = 'a1b2c3d4-1111-4a2b-8c3d-2b3c4d5e6f7a', role = 'assistant', model = 'unic-opus-review', cwd = built.root, host = 'claude-code', contentSha256, messageUuid = uuid, sessionId, fileName, layout = 'subagent', agentId, timestamp, omit = [], preamble = [], syncTranscript = true } = {}) {
  const store = writeStoreSession({ name: `custom-review-${++fixtureSeq}`, cwd, role, uuid, text, model, sessionId, fileName, layout, agentId, timestamp, omit, preamble });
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

describe('release publish review provenance — native host session store', () => {
  it('binds the review to the cited native message: an unknown message uuid refuses', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, { messageUuid: '00000000-0000-0000-0000-000000000000' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('not found in');
  });

  it('refuses a mis-cited reviewer message (hash mismatch)', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, { contentSha256: '0'.repeat(64) });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('reviewer assistant message hash mismatch');
  });

  it('refuses reviewer sources outside a recognized native host store (bare files, unknown or unbuilt hosts)', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const receipt = JSON.parse(fs.readFileSync(built.receiptPath, 'utf8'));
    const bare = path.join(built.evidenceDir, 'hand-written.jsonl');
    fs.writeFileSync(bare, `${JSON.stringify({ uuid: receipt.evidence.reviewSession.messageUuid, type: 'assistant', message: { content: reviewTextFor(root) } })}\n`);
    receipt.evidence.reviewSession.transcript = bare;
    writeJson(built.receiptPath, receipt);
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('native claude-code session store');

    const root2 = fixture();
    const built2 = buildEvidence(root2);
    citeReviewSession(built2, { host: 'codex' });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain('not yet supported');

    const root3 = fixture();
    const built3 = buildEvidence(root3);
    citeReviewSession(built3, { host: 'somewhere-else' });
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain("found 'somewhere-else'");
  });

  it('binds the cited host session cwd to the publishing repo', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, { cwd: '/Volumes/unrelated-place' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('neither the publishing repo nor a linked worktree');
  });

  it('refuses session metadata whose sessionId does not match its session file', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, { layout: 'session', fileName: 'mismatch-2222-3333-4444-555555555555.jsonl' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('does not match the session file');
  });

  it('derives the final review from a native assistant message: missing reviewSession, a user-role message, unbound fingerprint, model mismatch and undisclosed fallback refuse', () => {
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
    citeReviewSession(built2, { role: 'user' });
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

  it('supports the real subagent store layout (<parent-session>/subagents/agent-<id>.jsonl)', () => {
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

    // Subagent entries must carry the inherited agentId matching the transcript file.
    const root4 = fixture();
    const built4 = buildEvidence(root4);
    citeReviewSession(built4, { text: subText.replace(candidateFingerprint(root), candidateFingerprint(root4)), layout: 'subagent', sessionId: sessionIdFor('other-parent'), agentId: 'c3ca7425de62dc2fb', omit: ['agentId'] });
    const result4 = runGuard(root4, guardArgs(built4));
    expect(result4.status).toBe(1);
    expect(outputOf(result4)).toContain('does not match the subagent transcript');
  });

  it('requires a separate reviewer agent: an assistant message from a main session transcript refuses', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, { layout: 'session' });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('review is not independent');
    expect(fs.existsSync(path.join(built.evidenceDir, `publish-${VERSION}.json`))).toBe(false);
  });

  it('accepts a reviewer agent whose cwd is a linked worktree of the publishing repo', () => {
    const root = fixture();
    execFileSync('git', ['-C', root, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-m', 'fixture']);
    const holder = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-publish-guard-wt-'));
    roots.push(holder);
    const worktree = path.join(holder, 'wt');
    execFileSync('git', ['-C', root, 'worktree', 'add', '-q', '--detach', worktree]);
    const built = buildEvidence(root);
    citeReviewSession(built, { cwd: worktree });
    const result = runGuard(root, guardArgs(built));
    expect(result.error).toBeUndefined();
    expect(result.status, outputOf(result)).toBe(0);
  });

  it('accepts a reviewer message stored as native text blocks (array content), hashing the joined text', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, { text: [
      { type: 'text', text: `Independent final delta review — @ngockhoale/ukit ${VERSION}` },
      { type: 'text', text: `candidate fingerprint: ${candidateFingerprint(root)}\nfinal delta verdict: APPROVED` },
    ] });
    const result = runGuard(root, guardArgs(built));
    expect(result.error).toBeUndefined();
    expect(result.status, outputOf(result)).toBe(0);
  });

  it('binds session identity and cwd from the cited entry only — missing metadata and unrelated-entry cwds refuse', () => {
    const root = fixture();
    const built = buildEvidence(root);
    citeReviewSession(built, { omit: ['sessionId'] });
    const result = runGuard(root, guardArgs(built));
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('carries no sessionId metadata');

    const root2 = fixture();
    const built2 = buildEvidence(root2);
    // An unrelated preamble entry carries the repo cwd; the CITED entry does not — must refuse.
    citeReviewSession(built2, {
      cwd: '/Volumes/unrelated-place',
      preamble: [{ type: 'user', uuid: '00000000-0000-4000-8000-00000000000a', sessionId: sessionIdFor(`preamble-${fixtureSeq + 1}`), cwd: root2, timestamp: new Date().toISOString(), message: { role: 'user', content: 'unrelated earlier entry' } }],
    });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain('neither the publishing repo nor a linked worktree');

    const root3 = fixture();
    const built3 = buildEvidence(root3);
    citeReviewSession(built3, { omit: ['cwd'] });
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain('carries no cwd');
  });

  it('native reviewer message timestamp: before the verify run is fine on the same candidate; future and missing refuse', () => {
    const root = fixture();
    const built = buildEvidence(root);
    const earlyText = `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${candidateFingerprint(root)}\nfinal delta verdict: APPROVED\n`;
    citeReviewSession(built, { text: earlyText, timestamp: new Date(Date.now() - 300_000).toISOString() }); // predates finishedAt (now-60s)
    const result = runGuard(root, guardArgs(built));
    expect(outputOf(result)).not.toMatch(/stale native review|predates/);
    expect(result.status).toBe(0);

    const root2 = fixture();
    const built2 = buildEvidence(root2);
    const futureText = `Independent final delta review — @ngockhoale/ukit ${VERSION}\ncandidate fingerprint: ${candidateFingerprint(root2)}\nfinal delta verdict: APPROVED\n`;
    citeReviewSession(built2, { text: futureText, timestamp: new Date(Date.now() + 3_600_000).toISOString() });
    const result2 = runGuard(root2, guardArgs(built2));
    expect(result2.status).toBe(1);
    expect(outputOf(result2)).toContain('future-dated');

    const root3 = fixture();
    const built3 = buildEvidence(root3);
    citeReviewSession(built3, { text: earlyText.replace(candidateFingerprint(root), candidateFingerprint(root3)), omit: ['timestamp'] });
    const result3 = runGuard(root3, guardArgs(built3));
    expect(result3.status).toBe(1);
    expect(outputOf(result3)).toContain('carries no timestamp');
  });
});

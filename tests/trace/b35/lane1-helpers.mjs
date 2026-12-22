// @test-size n/a — shared harness module for the b35 lane-1 driving tests (lane1-release-gate-a/b/c.test.js);
// never collected by vitest (no *.test.js name). Lane 1 = published-candidate release gate: the REAL
// 5.2.78 release-cycle artifacts + REAL release entry points, driven on the EXACT published candidate.
//
// Recorded artifacts driven (all real, on this machine):
//   docs/release/evidence/release-guard-records/publish-5.2.78.json — the publish decision record
//     (ukit-release-publish-decision/1, dryRun:false, candidate b3409efe…, gitHead c38dc7a8…,
//     verified.resultSha256 a0a6edba…, tags [v5.2.78], effect 'npm publish')
//   docs/release/evidence/release-guard-records/review-5.2.78.json — the review receipt (ukit-release-review-receipt/1,
//     verdict APPROVED, native claude-code session binding)
//   decision.verified — the release:verify run-10 result as the guard recorded it (15 phases passed)
//   tag v5.2.78 = GitHub Release v5.2.78 = npm registry 5.2.78 (live read-only provenance checks)
//
// Entry points driven (subprocess or direct import of the shipped scripts — never a stub):
//   scripts/release/release-steps.mjs releaseSteps  (the official verify-release phase list)
//   scripts/release/publish-guard.mjs               (review-receipt gates, argv gate, --check-remote)
//   scripts/release/publish-guard-core.mjs checkRemoteProvenance (direct import)
//   scripts/release/candidate-state.mjs candidateFingerprint (direct import)
//   scripts/release/delivery-scope-determination.mjs (CLI subprocess, per-slice delivery carry)
//
// Cached real drives: each real subprocess/network drive runs ONCE per test-file process (memoized)
// and every per-row it() asserts against the captured results — the house pattern of b34's shared
// harness (p-finalcheck-harness.mjs). Temp dirs are torn down between tests; the captured results
// are plain values, so teardown cannot invalidate them.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { checkRemoteProvenance } from '../../../scripts/release/publish-guard-core.mjs';
import { makeGitRepo } from '../../../tests/fixtures/gitRepo.js';
import { TEST_HOME_REAL_ENV } from '../../../tests/helpers/testHomeIsolation.mjs';

export { releaseSteps as repoSteps, checkRemoteProvenance, candidateFingerprint };

export const ROOT = path.resolve(import.meta.dirname, '../../..');

// ---------------------------------------------------------------------------
// The exact published candidate and its recorded artifacts.
// ---------------------------------------------------------------------------
export const VERSION = '5.2.78';
export const TAG = `v${VERSION}`;

const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export { sha256File };
export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

export const DECISION_PATH = path.join(ROOT, 'docs/release/evidence/release-guard-records', `publish-${VERSION}.json`);
export const RECEIPT_PATH = path.join(ROOT, 'docs/release/evidence/release-guard-records', `review-${VERSION}.json`);
export const TRANSCRIPT_PATH = path.join(ROOT, 'docs/release/evidence/release-guard-records', `review-${VERSION}-transcript.txt`);
// Hashes of the untouched originals, taken when the records were copied (only machine paths were replaced).
export const RECORD_SOURCE_PATH = path.join(ROOT, 'docs/release/evidence/release-guard-records/SOURCE.json');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

export const DECISION = readJson(DECISION_PATH);
export const RECEIPT = readJson(RECEIPT_PATH);
// The verify run as the shipped guard read and recorded it when it authorized the publish. The run's own
// result.json was a temp file and no longer exists, so nothing here claims to re-read it.
export const VERIFY_RESULT = DECISION.verified;
const RECORD_SOURCE = readJson(RECORD_SOURCE_PATH);
export const GITHEAD = DECISION.source.gitHead;
export const CANDIDATE = DECISION.candidate;

export const pkgVersion = () => readJson(path.join(ROOT, 'package.json')).version;
// Bump-tolerant steering check (b34 pattern): the tree moves to the NEXT batch candidate between
// releases, so "current evidence still carries the steered version" is asserted as a version-chain
// floor (never regressed below the steered version) — the recorded decision/receipt/tag/registry
// artifacts remain the exact-version binding for the steered release itself.
export const versionAtLeast = (v, min) => {
  const p = (s) => String(s).split('-')[0].split('.').map(Number);
  const a = p(v), b = p(min);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) > (b[i] ?? 0)) return true;
    if ((a[i] ?? 0) < (b[i] ?? 0)) return false;
  }
  return true;
};

// The recomputed sha256 bindings of every material claim the gate record makes (each is asserted
// against the recorded value by the driving tests — the claim is bound to its evidence bytes).
export const BINDINGS = {
  transcriptSha256: sha256File(TRANSCRIPT_PATH),
  receiptSha256: RECORD_SOURCE.files[`review-${VERSION}.json`].originalSha256,
};

// ---------------------------------------------------------------------------
// Master sentences (exact, identity by ledger textSha — sha256(sentence) 16-hex prefix).
// Family 442 is per-slice: the sentence names the workstream outcome.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '447': 'Use existing final check, review, and acceptance entry points on the exact integrated candidate.',
  '449': 'Re-run affected evidence after integration, source change, or material owner steering.',
  '443': 'Keep the exact original requirement and latest valid owner steering reachable in current evidence.',
  '455': 'Distinguish real installed behavior from deterministic fixtures and source-only inspection.',
  '020': 'Carry the actual implementation through integration, applicable verification, and required authorized delivery.',
};
export const sentence442 = (ws) =>
  `Confirm the integrated result fulfills the exact ${ws} outcome and bind each material claim to its evidence.`;

export const FAM_SHA = {
  '447': 'aa7982d69c789cc7',
  '449': '251aef17c2e86c0c',
  '443': '498d652e37c3a78f',
  '455': '147dce165277b359',
  '020': 'f6167ed6ec5596fc',
  '442': {
    'V5-05': '38b91c853f92cfc8',
    'V5-06': 'ab643ae5f438a9d7',
    'V5-11': '68bcb4826414535c',
    'V5-13': 'ac3d29f5c321f4b6',
  },
};

const ledgerCache = new Map();
const ledger = (ws) => {
  if (!ledgerCache.has(ws)) {
    ledgerCache.set(ws, readJson(path.join(ROOT, 'docs/release/v5-trace', `${ws}.json`)));
  }
  return ledgerCache.get(ws);
};
export const ledgerRow = (ws, id) => {
  const row = ledger(ws).requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`ledger row ${ws}:${id} not found in docs/release/v5-trace/${ws}.json`);
  return row;
};

export const expectSentenceIdentity = (ws, fam, sentence) => {
  const expected = fam === '442' ? FAM_SHA['442'][ws] : FAM_SHA[fam];
  const got = sha16(sentence);
  if (got !== expected) throw new Error(`${ws}:${fam} sha256(master sentence) prefix === the family textSha (got ${got}, want ${expected})`);
  const row = ledgerRow(ws, fam);
  if (row.textSha !== expected) throw new Error(`${ws}:${fam} ledger textSha (${row.textSha}) does not match the master sentence sha (${expected})`);
  // b34 post-flip pattern: the pre-ship apply flips accepted rows to done (this test is the cited
  // evidence), so accept partial (pre-ship: gap tie asserted by the drive) or done (post-flip: the
  // tie is carried by the closure record in docs/release/evidence/v5-batch35-closures.json). Any
  // other status (na/open) is still a hard error.
  if (row.status !== 'partial' && row.status !== 'done') throw new Error(`${ws}:${fam} ledger row is '${row.status}', expected the pooled 'partial' row (pre-ship) or 'done' (post-flip)`);
};

// Every slice ledger ref (test:<file>#<title>) resolves in the current tree: the file is tracked
// on disk and the exact it() title is present in its bytes.
export const resolveSliceRefs = (ws) => {
  const refs = Object.entries(ledger(ws).refs ?? {});
  let unresolved = 0;
  for (const [, ref] of refs) {
    if (!ref.startsWith('test:')) continue;
    const [file, ...rest] = ref.slice(5).split('#');
    const title = rest.join('#');
    const p = path.join(ROOT, file);
    if (!fs.existsSync(p) || (title && !fs.readFileSync(p, 'utf8').includes(title))) unresolved += 1;
  }
  return { total: refs.length, unresolved };
};

// ---------------------------------------------------------------------------
// Temp helpers (testing-quality: every fixture releases what it builds).
// ---------------------------------------------------------------------------
const sharedDirs = [];
const sharedTmp = (prefix) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix)));
  sharedDirs.push(d);
  return d;
};
export const teardownSharedDrives = () => { while (sharedDirs.length) fs.rmSync(sharedDirs.pop(), { recursive: true, force: true }); };

const memo = (fn) => {
  let value;
  return () => (value === undefined ? (value = fn()) : value);
};
const memoBy = (fn) => {
  const cache = new Map();
  return (key) => {
    if (!cache.has(key)) cache.set(key, fn(key));
    return cache.get(key);
  };
};

// The vitest suite isolates HOME per worker; the live remote legs (git ls-remote origin,
// gh release view, npm view) need the maintainer's own auth config, so they restore the REAL host
// home via the suite's documented escape hatch (UKIT_TEST_REAL_HOME) for exactly these read-only
// network reads. Network + origin + gh auth stay fully real.
export const realHome = () => {
  const home = process.env[TEST_HOME_REAL_ENV];
  if (!home) throw new Error('the suite isolation exposes the real host home for remote-auth subprocesses (UKIT_TEST_REAL_HOME missing)');
  return home;
};
export const realHomeEnv = () => ({ ...process.env, HOME: realHome() });
const runReal = (file, args, timeout = 60_000) =>
  execFileSync(file, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'], env: realHomeEnv() }).trim();

export const GUARD = path.join(ROOT, 'scripts/release/publish-guard.mjs');
export const runGuard = (args, cwd = ROOT, timeout = 30_000) =>
  spawnSync('node', [GUARD, ...args], { cwd, encoding: 'utf8', timeout });

// A result.json the guard accepts structurally: result 'passed', exit 0, phases bound to the
// official step list (exact labels, order, count) at the given candidate fingerprint.
export const resultFixture = (fp, version) => ({
  result: 'passed',
  exitCode: 0,
  candidate: fp,
  version,
  startedAt: new Date(Date.now() - 60_000).toISOString(),
  finishedAt: new Date().toISOString(),
  phases: releaseSteps.map((s) => ({
    label: s.label,
    nativeExitCode: 0,
    terminationReason: 'native-exit',
    signal: null,
    candidateBefore: fp,
    candidateAfter: fp,
  })),
});

// ---------------------------------------------------------------------------
// Cached REAL drives (once per test-file process; per-row it()s assert the captured results).
// ---------------------------------------------------------------------------

// The publish-guard review-receipt + argv gates, driven through the REAL dispatcher subprocess with
// a result.json bound to the current repo fingerprint (so the receipt-field refusals are reached):
//   argv: no args / unknown argument / --check-remote without a value → exit-2 usage refusals
//   review: foreign receipt schema refused, non-APPROVED final verdict refused
export const guardTeeth = memo(() => {
  const dir = sharedTmp('ukit-b35-l1-teeth-');
  const fp = candidateFingerprint(ROOT);
  const version = pkgVersion();
  const resultPath = path.join(dir, 'result.json');
  fs.writeFileSync(resultPath, JSON.stringify(resultFixture(fp, version)));
  const badSchema = path.join(dir, 'receipt-bad-schema.json');
  fs.writeFileSync(badSchema, JSON.stringify({ schema: 'my-own-attestation/1', version, candidate: fp, verdict: 'APPROVED' }));
  const badVerdict = path.join(dir, 'receipt-bad-verdict.json');
  fs.writeFileSync(badVerdict, JSON.stringify({ schema: 'ukit-release-review-receipt/1', version, candidate: fp, verdict: 'CHANGES-REQUESTED' }));
  const noArgs = runGuard([]);
  const unknownArg = runGuard(['--definitely-not-a-flag']);
  const missingValue = runGuard(['--check-remote']);
  const schemaRefusal = runGuard(['--verify-result', resultPath, '--review-receipt', badSchema]);
  const verdictRefusal = runGuard(['--verify-result', resultPath, '--review-receipt', badVerdict]);
  return { noArgs, unknownArg, missingValue, schemaRefusal, verdictRefusal };
});

// The recorded gate chain ordering, from the recorded timestamps: the 15-phase evidence re-run
// (verify) → the independent review (APPROVED) → the authorized publish decision.
export const gateOrdering = memo(() => ({
  verifyFinishedAt: VERIFY_RESULT.finishedAt,
  reviewedAt: RECEIPT.reviewedAt,
  decidedAt: DECISION.decidedAt,
}));

// Re-run-after-source-change drive (the b34 p-reeval-471 mechanics, real bytes + real refusals):
// a temp git repo candidate copy carries evidence bound to its CURRENT fingerprint; a real source
// byte change moves the fingerprint; the guard REFUSES the stale evidence with candidate drift
// ("Re-run 'yarn release:verify'"); the affected evidence is then RE-RUN (re-captured for the
// changed bytes) and the gate consumes the re-run — the refusal moves to receipt fingerprint drift
// (the stale review receipt no longer matches), never candidate drift again.
export const rerunDrive = memo(() => {
  const repo = makeGitRepo('ukit-b35-l1-449-');
  sharedDirs.push(repo.root);
  const root = repo.root;
  repo.commitFile('package.json', `${JSON.stringify({ name: '@ngockhoale/ukit', version: '5.2.78-b35' }, null, 2)}\n`, 'b35 lane-1 candidate copy base');
  repo.commitFile('src/slice.js', "export const slice = 'b35-lane1-449';\n", 'b35 lane-1 candidate copy base');
  const evidenceDir = sharedTmp('ukit-b35-l1-449-evidence-');
  const fpBefore = candidateFingerprint(root);
  const resultPath = path.join(evidenceDir, 'result.json');
  const receiptPath = path.join(evidenceDir, 'receipt.json');
  const writeEvidence = (fp, version, receiptCandidate) => {
    fs.writeFileSync(resultPath, JSON.stringify(resultFixture(fp, version)));
    fs.writeFileSync(receiptPath, JSON.stringify({ schema: 'ukit-release-review-receipt/1', version, candidate: receiptCandidate, verdict: 'APPROVED' }));
  };
  writeEvidence(fpBefore, '5.2.78-b35', fpBefore);
  // a real source change: the recorded evidence no longer applies to the changed bytes
  repo.commitFile('src/slice.js', "export const slice = 'b35-lane1-449-changed';\n", 'b35 lane-1 source change event');
  const fpAfter = candidateFingerprint(root);
  const staleRefusal = runGuard(['--verify-result', resultPath, '--review-receipt', receiptPath], root);
  // the affected evidence is re-run after the change: re-captured for the changed bytes
  writeEvidence(fpAfter, '5.2.78-b35', fpBefore);
  const rerunRefusal = runGuard(['--verify-result', resultPath, '--review-receipt', receiptPath], root);
  return { fpBefore, fpAfter, staleRefusal, rerunRefusal };
});

// The real §4.2 remote provenance checks against the ACTUAL origin (read-only network reads with
// the real host home): the published 5.2.78 PASSES; a never-published version refuses fail-closed.
export const liveProvenance = memo(() =>
  spawnSync('node', [GUARD, '--check-remote', VERSION], { cwd: ROOT, encoding: 'utf8', timeout: 30_000, env: realHomeEnv() }));
export const liveProvenanceRefusal = memo(() =>
  spawnSync('node', [GUARD, '--check-remote', '0.0.0-b35-never-published'], { cwd: ROOT, encoding: 'utf8', timeout: 30_000, env: realHomeEnv() }));
export const liveNpmVersion = memo(() => runReal('npm', ['view', '@ngockhoale/ukit', 'version'], 60_000));
export const liveGhRelease = memo(() => JSON.parse(runReal('gh', ['release', 'view', TAG, '--json', 'name,tagName'])));
export const liveLsRemoteTag = memo(() => runReal('git', ['ls-remote', 'origin', `refs/tags/${TAG}`]));
export const localTagCommit = memo(() => execFileSync('git', ['-C', ROOT, 'rev-parse', `${TAG}^{commit}`], { encoding: 'utf8' }).trim());
export const localGitHeadCommit = memo(() => execFileSync('git', ['-C', ROOT, 'rev-parse', `${GITHEAD}^{commit}`], { encoding: 'utf8' }).trim());

// The deterministic-fixture world (the repo's fake-remote-bin pattern): POSIX git/gh shims in a
// temp dir OUTSIDE any fixture repo, injected via PATH prefix. The SAME real entry point produces
// controlled fixture verdicts that no real remote can produce: a never-published version is refused
// when the shim prints no tag, and PASSES when the shims answer tag + release — decided entirely by
// the fixture, independent of real origin state.
export const FIXTURE_VERSION = '9.9.9-b35-fixture';
const fakeRemoteBin = ({ tag, release }) => {
  const bin = sharedTmp('ukit-b35-l1-455-remote-bin-');
  const gitShim = [
    '#!/bin/sh',
    'case "$1 $2" in',
    `  "ls-remote --tags") ${tag ? `printf '%s\\trefs/tags/v${FIXTURE_VERSION}\\n' "$(PATH="\${PATH#*:}" git rev-parse HEAD 2>/dev/null || echo 0123456789abcdef0123456789abcdef01234567)"` : 'exit 0'}; exit 0 ;;`,
    'esac',
    'PATH="${PATH#*:}" exec git "$@"',
    '',
  ].join('\n');
  const ghShim = [
    '#!/bin/sh',
    'case "$1 $2 $3" in',
    `  "release view v${FIXTURE_VERSION}") ${release ? `printf '{"name":"v${FIXTURE_VERSION}","tagName":"v${FIXTURE_VERSION}"}\\n'` : `echo "release not found: v${FIXTURE_VERSION}" >&2; exit 1`}; exit 0 ;;`,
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
};
export const fixtureDrive = memo(() => {
  const cwd = sharedTmp('ukit-b35-l1-455-fixture-');
  const env = (bin) => ({ ...process.env, PATH: `${bin}:${process.env.PATH}` });
  const refuse = spawnSync('node', [GUARD, '--check-remote', FIXTURE_VERSION], { cwd, encoding: 'utf8', timeout: 30_000, env: env(fakeRemoteBin({ tag: false, release: false })) });
  const pass = spawnSync('node', [GUARD, '--check-remote', FIXTURE_VERSION], { cwd, encoding: 'utf8', timeout: 30_000, env: env(fakeRemoteBin({ tag: true, release: true })) });
  return { refuse, pass };
});

// The per-slice delivery carry, driven through the real generator CLI subprocess against the exact
// published candidate: the record carries one entry per V5 slice, each tied to the published
// version + candidate fingerprint, with publishGate.required = true.
export const deliveryScopeDrive = memo(() =>
  spawnSync('node', [path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs'), '--version', VERSION, '--candidate', CANDIDATE], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 }));
export const deliveryScopeSlice = (ws) => {
  const result = deliveryScopeDrive();
  if (result.status !== 0) throw new Error(`delivery-scope-determination.mjs failed (exit ${result.status}): ${result.stderr}`);
  const record = JSON.parse(result.stdout);
  const slice = (record.slices ?? []).find((s) => s.workstream === ws);
  if (!slice) throw new Error(`delivery-scope record has no ${ws} slice entry`);
  return { record, slice };
};

// The latest valid owner steering applied in current evidence: every recorded publish decision in
// docs/release/evidence/release-guard-records/, ordered by decidedAt — the newest one is the 5.2.78 decision.
export const latestPublishDecision = memo(() => {
  const dir = path.join(ROOT, 'docs/release/evidence/release-guard-records');
  const decisions = fs.readdirSync(dir)
    .filter((f) => /^publish-.*\.json$/.test(f))
    .map((f) => readJson(path.join(dir, f)))
    .sort((a, b) => (a.decidedAt < b.decidedAt ? -1 : 1));
  return decisions[decisions.length - 1];
});

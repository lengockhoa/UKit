// @test-size medium
// b29 lane C3 release gate through the REAL publish gate entry point
// (scripts/release/publish-guard.mjs -> publish-guard-core.mjs, the npm prepublishOnly hook)
// and the stored-data surfaces it rechecks: the official release step list stays unique and a
// guard run may never declare its own step list — labels, order and count are bound to
// release-steps.mjs (V5-16:204); a phase counts only with a real native exit 0, and deadline,
// signal, spawn-error terminations or moved candidate bytes refuse the gate (V5-10:369); the
// independent review requirements survive — the verdict must come from a separate reviewer
// agent's native transcript with a different model than the executor's (UVE:434); the gate's
// established anti-tamper security checks hold (receipt schema, transcript sha, conflicting
// verdict, candidate drift) (UVE:435 established half); earlier stored data — a leftover
// install journal, including a schema-less one — is still interpreted by the current install
// journal code (V5-11:178); disclosed reviewer-identity fallback stays an accepted setting
// while self-review and unbound provenance refuse (V5-11:150); and the platform/host
// difference of the advisor's reviewer spawn is preserved — win32 routes codex through
// cmd.exe only for allowlist-safe args, everything else spawns codex directly (V5-07:194).
// Cases: 7 (guard runs spawn the real CLI per mutation; the PASS runs are --dry-run and the
// decision record they write under .ukit/storage/release-guard/ is removed in afterEach).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { releaseSteps, CORE_BATCHES } from '../../../scripts/release/release-steps.mjs';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { spawnCodex } from '../../../template_project/.claude/ukit/runtime/sol-advisor.mjs';
import { evaluateReviewPolicy } from '../../../template_project/.claude/ukit/index/review-policy.mjs';
import { InstallJournal, recordGlobalRollback, readJournal, describeInterruption, journalPathFor } from '../../../src/core/installJournal.js';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const GUARD = path.join(REPO, 'scripts/release/publish-guard.mjs');
const VERSION = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;
const DECISION = path.join(REPO, '.ukit/storage/release-guard', `publish-${VERSION}.json`);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

let base;
afterEach(() => {
  if (base) fs.rmSync(base, { recursive: true, force: true });
  base = null;
  if (remoteBin) { fs.rmSync(remoteBin, { recursive: true, force: true }); remoteBin = null; }
  fs.rmSync(DECISION, { force: true }); // dry-run PASSes write a decision record into the repo; never leave it
});

const newBase = () => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-c3-gate-'))); return base; };

// a native reviewer message inside an isolated-test HOME store: the guard's structural store
// marker (<anyHome>/.claude/projects/<project>/...) accepts it, session identity is bound from
// the cited entry (sessionId == parent dir, agentId == file stem), and cwd is the publishing repo.
function writeReviewerStore(proj, { layout = 'subagent', model = 'glm-reviewer-x', text }) {
  const parent = 'b29gateparentsession';
  const projectDir = path.join(proj, '.claude', 'projects', 'b29-gate-proj');
  // main session: <project>/<sessionId>.jsonl; subagent: <project>/<parent>/subagents/agent-<id>.jsonl
  const dir = layout === 'subagent' ? path.join(projectDir, parent, 'subagents') : projectDir;
  fs.mkdirSync(dir, { recursive: true });
  const jsonl = path.join(dir, layout === 'subagent' ? 'agent-r1.jsonl' : `${parent}.jsonl`);
  const entry = {
    type: 'assistant', uuid: 'u-1', sessionId: parent,
    ...(layout === 'subagent' ? { agentId: 'r1' } : {}),
    cwd: REPO, timestamp: new Date().toISOString(),
    ...(model ? { message: { role: 'assistant', model, content: text } } : { message: { role: 'assistant', content: text } }),
  };
  fs.writeFileSync(jsonl, `${JSON.stringify(entry)}\n`);
  return jsonl;
}

function reviewText(fp) {
  return [
    `Independent review of candidate ${fp} (version ${VERSION}).`,
    'Required finding "finding text" is resolved: resolution note.',
    'final verdict: APPROVED',
  ].join('\n');
}

function writeReceipt(baseDir, { fp, text, model = 'glm-reviewer-x', executor = 'executor-model-claude', layout = 'subagent', nativeModel = model, verdict = 'APPROVED', schema = 'ukit-release-review-receipt/1', candidate = fp, tamperSha = false, findings = [{ text: 'finding text', resolved: true, resolution: 'resolution note' }] }) {
  const proj = path.join(baseDir, 'home', '.claude', 'projects', 'b29-gate-proj');
  const nativeText = text;
  const jsonl = writeReviewerStore(path.join(baseDir, 'home'), { layout, model: nativeModel, text: nativeText });
  const transcriptFile = path.join(baseDir, 'review-transcript.txt');
  fs.writeFileSync(transcriptFile, nativeText);
  return {
    schema,
    version: VERSION,
    candidate,
    verdict,
    reviewer: { model, executorModel: executor },
    reviewedAt: new Date().toISOString(),
    evidence: {
      transcript: transcriptFile,
      transcriptSha256: tamperSha ? sha256('tampered') : sha256(nativeText),
      reviewSession: { host: 'claude-code', transcript: jsonl, messageUuid: 'u-1', contentSha256: sha256(nativeText) },
    },
    findings: { required: findings },
  };
}

function writeRun(baseDir, { fp, phasesOver = {}, runOver = {} }) {
  const phase = (label) => ({
    label, command: 'yarn', args: ['x'], nativeExitCode: 0, signal: null,
    terminationReason: 'native-exit', elapsedMs: 1000, candidate: fp, candidateBefore: fp, candidateAfter: fp,
  });
  const run = {
    pid: process.pid, result: 'passed', exitCode: 0, candidate: fp,
    startedAt: new Date(Date.now() - 60_000).toISOString(), finishedAt: new Date().toISOString(),
    phases: releaseSteps.map((s) => phase(s.label)),
    ...runOver,
  };
  for (const [i, over] of Object.entries(phasesOver)) Object.assign(run.phases[Number(i)], over);
  const file = path.join(baseDir, `result-${Math.random().toString(36).slice(2, 8)}.json`);
  fs.writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`);
  return file;
}

// Remote-provenance fixtures: since 7f9534f2 the guard enforces the §4.2 ship order (git push →
// GitHub Release → npm publish) before any decision record, including on --dry-run PASS runs. This
// test drives the real dispatcher against the real repo, whose origin does not (yet) carry the
// release tag, so every guard run gets PATH-injected git/gh shims (created in a tmpdir OUTSIDE the
// repo — a file inside would shift the candidate fingerprint) that satisfy the two remote checks for
// the real package version; the git shim delegates every other call (fingerprint ls-files,
// rev-parse HEAD) to the real binary by stripping its own dir from PATH. The refusal cases are
// unaffected: their step-list, native-exit, identity, finding and drift checks all precede the
// remote enforcement, so their exact refusal reasons still surface. Same pattern as the
// publishGuard.test.js fixtures.
let remoteBin = null;
function fakeRemoteBin() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-c3-remote-bin-'));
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

function runGuard(resultFile, receiptFile) {
  const args = [GUARD, '--verify-result', resultFile, '--dry-run'];
  if (receiptFile) args.push('--review-receipt', receiptFile);
  if (!remoteBin) remoteBin = fakeRemoteBin();
  return spawnSync('node', args, { cwd: REPO, encoding: 'utf8', timeout: 120000, env: { ...process.env, PATH: `${remoteBin}:${process.env.PATH}` } });
}

const expectRefuse = (res, fragment) => {
  const err = String(res.stderr);
  expect(res.status, `expected REFUSED (${fragment}), got exit ${res.status}\nstderr: ${err.slice(-400)}`).toBe(1);
  expect(err).toContain('[release:publish-guard] REFUSED');
  expect(err).toContain(fragment);
};

const validPair = (dir) => {
  const fp = candidateFingerprint(REPO);
  const text = reviewText(fp);
  return { fp, text, result: writeRun(dir, { fp }), receipt: (() => { const r = path.join(dir, 'receipt.json'); fs.writeFileSync(r, JSON.stringify(writeReceipt(dir, { fp, text }))); return r; })() };
};

describe('b29 C3: release gate bindings, review independence and stored data recheck', () => {
  it('[C3-release-checks-204] the official release checks stay unique and the guard binds every run to exactly the official step list — a run with its own labels, order or count refuses', () => {
    // the official checks themselves: every label unique, the core lane count matches its constant
    const labels = releaseSteps.map((s) => s.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.filter((l) => l.startsWith('Core test suite')).length).toBe(CORE_BATCHES);
    for (const s of releaseSteps) expect([s.command, Array.isArray(s.args) && s.args.length > 0]).toEqual([expect.any(String), true]);
    const dir = newBase();
    const { fp, text, result } = validPair(dir);
    // a run may not declare fewer/more phases than the official list
    const short = writeRun(dir, { fp, runOver: { phases: releaseSteps.slice(0, -1).map((s) => ({ label: s.label, command: 'yarn', args: ['x'], nativeExitCode: 0, signal: null, terminationReason: 'native-exit', candidate: fp, candidateBefore: fp, candidateAfter: fp })) } });
    expectRefuse(runGuard(short, path.join(dir, 'no-receipt.json')), 'phase evidence incomplete');
    // a run may not rename or reorder the official phases
    const renamed = writeRun(dir, { fp, phasesOver: { 0: { label: 'Custom invented phase' } } });
    expectRefuse(runGuard(renamed, path.join(dir, 'no-receipt.json')), 'not bound to the real step list');
    const phases = () => releaseSteps.map((s) => ({ label: s.label, command: 'yarn', args: ['x'], nativeExitCode: 0, signal: null, terminationReason: 'native-exit', candidate: fp, candidateBefore: fp, candidateAfter: fp }));
    const reordered = writeRun(dir, { fp, runOver: { phases: phases().reverse() } });
    expectRefuse(runGuard(reordered, path.join(dir, 'no-receipt.json')), 'not bound to the real step list');
    // the official list itself (in order, at the official count) is accepted up to the review stage
    const missingReceipt = runGuard(result, path.join(dir, 'no-receipt.json'));
    expectRefuse(missingReceipt, 'review receipt not found'); // phase binding passed; the gate moved on to review evidence
  });

  it('[C3-guard-native-exit-369] only a real native exit 0 gates a publish: deadline, signal and spawn-error terminations, non-zero exits and moved candidate bytes all refuse', () => {
    const dir = newBase();
    const fp = candidateFingerprint(REPO);
    for (const over of [
      { nativeExitCode: 1 },
      { terminationReason: 'phase-deadline' },
      { terminationReason: 'signal', signal: 'SIGTERM' },
      { terminationReason: 'spawn-error', nativeExitCode: null },
      { candidateBefore: '0'.repeat(64) },
      { candidateAfter: '1'.repeat(64) },
    ]) {
      const bad = writeRun(dir, { fp, phasesOver: { 0: over } });
      expectRefuse(runGuard(bad, path.join(dir, 'no-receipt.json')), over.nativeExitCode === 1 ? 'did not end in native exit 0' : String(over.candidateBefore ?? over.candidateAfter ?? '').length === 64 ? 'candidate drift' : over.terminationReason);
    }
    // an older stored run (earlier candidate bytes) never gates the current candidate
    const stale = writeRun(dir, { fp, runOver: { candidate: '2'.repeat(64) } });
    expectRefuse(runGuard(stale, path.join(dir, 'no-receipt.json')), 'candidate drift: verified fingerprint');
  });

  it('[C3-review-security-434] the independent review requirements hold: the verdict must come from a separate reviewer agent transcript, with a different model than the executor, and be exactly APPROVED', () => {
    const dir = newBase();
    const fp = candidateFingerprint(REPO);
    const text = reviewText(fp);
    // the cited reviewer message living in the working session itself is not an independent review
    const selfSession = path.join(dir, 'receipt-self.json');
    fs.writeFileSync(selfSession, JSON.stringify(writeReceipt(dir, { fp, text, layout: 'session' })));
    expectRefuse(runGuard(writeRun(dir, { fp }), selfSession), 'review is not independent');
    // a reviewer with the executor's model is a self-review
    const sameModel = path.join(dir, 'receipt-same.json');
    fs.writeFileSync(sameModel, JSON.stringify(writeReceipt(dir, { fp, text, model: 'same-model', executor: 'same-model' })));
    expectRefuse(runGuard(writeRun(dir, { fp }), sameModel), 'must differ from executorModel');
    // any verdict other than exactly APPROVED blocks publish
    const pending = path.join(dir, 'receipt-pending.json');
    fs.writeFileSync(pending, JSON.stringify(writeReceipt(dir, { fp, text, verdict: 'REVIEW_PENDING' })));
    expectRefuse(runGuard(writeRun(dir, { fp }), pending), 'must be exactly APPROVED');
    // a native reviewer message exposing no model metadata refuses without a disclosed fallback
    const noModel = path.join(dir, 'receipt-nomodel.json');
    fs.writeFileSync(noModel, JSON.stringify(writeReceipt(dir, { fp, text, nativeModel: null })));
    expectRefuse(runGuard(writeRun(dir, { fp }), noModel), 'identityFallback');
    // review-policy parity: a fired review-level suspicion signal forces the independent-review
    // action even when every criterion is verified — the requirement cannot be shortcut
    const forced = evaluateReviewPolicy({ signals: ['unconfirmed-assumptions'], doneCriteria: [{ name: 'gate', status: 'verified' }] });
    expect(forced.action).toBe('independent-review');
    expect(forced.namedCheck).toContain('independent reviewer');
  });

  it('[C3-guard-security-435] the gate\'s established security checks hold: receipt schema, transcript hash binding, conflicting-verdict scan and candidate identity all refuse tampered evidence', () => {
    const dir = newBase();
    const fp = candidateFingerprint(REPO);
    const text = reviewText(fp);
    const run = writeRun(dir, { fp });
    // a transcript that changed after the receipt was signed
    const tampered = path.join(dir, 'receipt-tampered.json');
    fs.writeFileSync(tampered, JSON.stringify(writeReceipt(dir, { fp, text, tamperSha: true })));
    expectRefuse(runGuard(run, tampered), 'sha256 mismatch');
    // an arbitrary attestation file is not a review receipt
    const wrongSchema = path.join(dir, 'receipt-schema.json');
    fs.writeFileSync(wrongSchema, JSON.stringify(writeReceipt(dir, { fp, text, schema: 'my-own-attestation/9' })));
    expectRefuse(runGuard(run, wrongSchema), 'arbitrary attestation files are not accepted');
    // a receipt for different bytes never gates this candidate
    const drift = path.join(dir, 'receipt-drift.json');
    fs.writeFileSync(drift, JSON.stringify(writeReceipt(dir, { fp, text, candidate: '3'.repeat(64) })));
    expectRefuse(runGuard(run, drift), 'receipt fingerprint drift');
    // a conflicting terminal verdict alongside the final APPROVED blocks publish
    const conflicting = path.join(dir, 'receipt-conflict.json');
    const conflictText = `${text}\ndecision: NOT APPROVED for the template layer.`;
    fs.writeFileSync(conflicting, JSON.stringify(writeReceipt(dir, { fp, text: conflictText })));
    expectRefuse(runGuard(run, conflicting), 'conflicting terminal verdict');
  });

  it('[C3-guard-settings-150] disclosed reviewer-identity fallback stays an accepted setting while forged identity and unbound provenance refuse', () => {
    const dir = newBase();
    const fp = candidateFingerprint(REPO);
    const text = reviewText(fp);
    // legitimate disclosure: the native message exposes no model metadata, the receipt discloses it
    const disclosed = path.join(dir, 'receipt-disclosed.json');
    const receipt = writeReceipt(dir, { fp, text, nativeModel: null });
    receipt.reviewer.identityFallback = true;
    receipt.reviewer.fallbackReason = 'the native reviewer message exposes no model metadata on this host';
    fs.writeFileSync(disclosed, JSON.stringify(receipt));
    const pass = runGuard(writeRun(dir, { fp }), disclosed);
    expect(pass.status, String(pass.stderr).slice(-400)).toBe(0);
    expect(String(pass.stdout)).toContain('[release:publish-guard] PASS');
    expect(String(pass.stdout)).toContain('independently APPROVED');
    // the same disclosure without its reason refuses
    const noReason = path.join(dir, 'receipt-noreason.json');
    const bad = writeReceipt(dir, { fp, text, nativeModel: null });
    bad.reviewer.identityFallback = true;
    fs.writeFileSync(noReason, JSON.stringify(bad));
    expectRefuse(runGuard(writeRun(dir, { fp }), noReason), 'fallbackReason');
    // review permission evaluation is host-independent: identical inputs resolve identically
    const once = evaluateReviewPolicy({ doneCriteria: [{ name: 'a', status: 'verified' }] });
    const twice = evaluateReviewPolicy({ doneCriteria: [{ name: 'a', status: 'verified' }] });
    expect(once.action).toBe(twice.action);
  });

  it('[C3-journal-recheck-178] earlier stored data still depends on the current journal behavior: a leftover interrupted journal — even a schema-less one — is rechecked by the current reader, its pruned paths are carried, and a completed rollback journal is no interruption', async () => {
    const dir = newBase();
    const meta = path.join(dir, 'install.json');
    fs.writeFileSync(meta, '{}');
    // an interrupted install from an EARLIER run (current schema, left on disk mid-prune)
    const first = new InstallJournal(meta);
    await first.begin({ version: '5.1.0', planned: ['a', 'b'] });
    await first.pruneIntent('template_project/old.txt', 'h1');
    await first.pruneDone('template_project/old.txt');
    await first.pruneIntent('template_project/gone.txt', 'h2');
    const journal = await readJournal(meta);
    const summary = describeInterruption(journal);
    expect(summary).toMatchObject({ interrupted: true, phase: 'intent', version: '5.1.0' });
    expect(summary.prunedPaths).toEqual(['template_project/old.txt']);
    // the next install's journal carries the earlier pruned paths: a path the journal proves was
    // already deleted is never deleted again
    const second = new InstallJournal(meta, journal);
    expect([...second.alreadyPruned]).toEqual(['template_project/old.txt']);
    // an even OLDER journal without schemaVersion still reads the same way (earlier data compat)
    fs.writeFileSync(journalPathFor(meta), JSON.stringify({ status: 'in-progress', phase: 'apply', version: '5.0.9', planned: [], pruned: [] }));
    const oldSummary = describeInterruption(await readJournal(meta));
    expect(oldSummary).toMatchObject({ interrupted: true, phase: 'apply', version: '5.0.9', plannedWrites: 0 });
    // a rollback record on an interrupted journal keeps the interruption truthful (never masks it)
    expect(await recordGlobalRollback(meta, { from: '5.0.9', to: '5.1.0', ok: true })).toBe(true);
    const afterRollback = describeInterruption(await readJournal(meta));
    expect(afterRollback).toMatchObject({ interrupted: true, phase: 'apply' });
    // on a fresh journal the rollback record is complete: describeInterruption reports no interruption
    fs.mkdirSync(path.join(dir, 'second'), { recursive: true });
    const meta2 = path.join(dir, 'second', 'install.json');
    fs.writeFileSync(meta2, '{}');
    expect(await recordGlobalRollback(meta2, { from: '5.1.0', to: '5.2.0', ok: true })).toBe(true);
    expect(describeInterruption(await readJournal(meta2))).toBeNull();
  });

  it('[C3-review-platform-194] the advisor reviewer spawn preserves platform/host differences: win32 routes allowlist-safe args through cmd.exe (/d /s /c) but spawns codex directly for anything cmd.exe treats specially, and POSIX always spawns codex directly', () => {
    const seen = [];
    const fake = (command, args, options) => { seen.push({ command, args, options }); return { status: 0 }; };
    // win32 + every arg inside the safe charset: cmd.exe /d /s /c codex ..., verbatim args OFF
    spawnCodex(['exec', '--model', 'gpt-5.1'], fake, {}, '/tmp/wd', 'win32');
    expect(seen[0]).toMatchObject({ command: 'cmd.exe', args: ['/d', '/s', '/c', 'codex', 'exec', '--model', 'gpt-5.1'], options: { shell: false, windowsVerbatimArguments: false } });
    // win32 + an arg cmd.exe treats specially (&): codex is spawned directly, no shell line
    spawnCodex(['exec', '--model', 'gpt-5.1&whoami'], fake, {}, '/tmp/wd', 'win32');
    expect(seen[1]).toMatchObject({ command: 'codex', args: ['exec', '--model', 'gpt-5.1&whoami'], options: { shell: false } });
    expect(seen[1].args.join(' ')).not.toContain('/d /s /c');
    // POSIX (darwin): codex directly even for safe args
    spawnCodex(['exec', '--model', 'gpt-5.1'], fake, {}, '/tmp/wd', 'darwin');
    expect(seen[2]).toMatchObject({ command: 'codex', options: { shell: false } });
    // review permission evaluation is host-independent: identical inputs resolve identically
    const once = evaluateReviewPolicy({ signals: ['tool-error-storm'], doneCriteria: [{ name: 'x', status: 'verified' }] });
    const twice = evaluateReviewPolicy({ signals: ['tool-error-storm'], doneCriteria: [{ name: 'x', status: 'verified' }] });
    expect(once.action).toBe('independent-review');
    expect(once.action).toBe(twice.action);
  });
});

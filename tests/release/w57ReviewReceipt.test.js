// V5-10 wave-5: the required independent review gate at publish. The decision record binds the final candidate,
// source provenance and the accepted disposition of every required finding; mismatched identity, unresolved or
// unobserved review claims stay open with the precise outstanding prerequisite.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
const VERSION = '4.5.6';
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); remoteBin = null; });

const git = (root, ...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const json = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
const FINDING = 'required: export guards empty cells';
const RESOLUTION = 'empty-cell guard landed in src/a.js';

function fixture({ tag = 'v4.5.6' } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w57-rcpt-')));
  roots.push(base);
  const root = path.join(base, 'repo');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: '@fixture/w57', version: VERSION }, null, 2)}\n`);
  fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 1;\n');
  execFileSync('git', ['init', '-q', root]);
  git(root, 'add', 'package.json', 'src/a.js');
  git(root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1');
  if (tag) git(root, 'tag', tag);
  return { base, root };
}

// A passing verifier result for the current bytes.
function verified(root, candidate = candidateFingerprint(root)) {
  const dir = path.join(root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(dir, { recursive: true });
  const phases = releaseSteps.map((s, i) => ({ label: s.label, pid: 7000 + i, nativeExitCode: 0, signal: null, terminationReason: 'native-exit', elapsedMs: 50, candidateBefore: candidate, candidateAfter: candidate }));
  const p = path.join(dir, `result-${Math.random().toString(36).slice(2)}.json`);
  json(p, { pid: 1, candidate, startedAt: new Date(Date.now() - 90_000).toISOString(), phases, expectedPhases: releaseSteps.length, result: 'passed', exitCode: 0, finishedAt: new Date(Date.now() - 60_000).toISOString() });
  return p;
}

let seq = 0;
// A review receipt whose verdict comes from a native reviewer subagent message in a claude-code store under `base`.
function reviewed(fx, { text, findings = [], host = 'claude-code', cwd = fx.root, transcriptText, receipt = {} } = {}) {
  const fp = candidateFingerprint(fx.root);
  const body = text ?? `Independent final review of @fixture/w57 ${VERSION}\ncandidate fingerprint: ${fp}\n${findings.map((f) => `${f.text} -> ${f.resolution}`).join('\n')}\nfinal delta verdict: APPROVED\n`;
  const sessionId = `w57r${String(++seq).padStart(4, '0')}-1111-4a1e-8b2d-4e5f9a8b1c2d`;
  const agentId = `w57agent${seq}`;
  const sdir = path.join(fx.base, 'home', '.claude', 'projects', 'w57-proj', sessionId, 'subagents');
  fs.mkdirSync(sdir, { recursive: true });
  const file = path.join(sdir, `agent-${agentId}.jsonl`);
  const uuid = crypto.randomUUID();
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', uuid, sessionId, agentId, cwd, timestamp: new Date().toISOString(), message: { role: 'assistant', model: 'unic-opus-review', content: body } })}\n`);
  const dir = path.join(fx.root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(dir, { recursive: true });
  const md = transcriptText ?? body;
  fs.writeFileSync(path.join(dir, 'transcript.md'), md);
  const p = path.join(dir, 'receipt.json');
  json(p, {
    schema: 'ukit-release-review-receipt/1', candidate: fp, version: VERSION, verdict: 'APPROVED', reviewedAt: new Date(Date.now() - 30_000).toISOString(),
    reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-exec' }, findings: { required: findings },
    evidence: { transcript: 'transcript.md', transcriptSha256: sha(md), reviewSession: { transcript: file, messageUuid: uuid, host, contentSha256: sha(body) } },
    ...receipt,
  });
  return { receipt: p, file, uuid, sessionId, agentId };
}
// Remote-provenance fixtures: the guard enforces the §4.2 ship order (git push → GitHub Release →
// npm publish) before any decision record. Fixtures have no real origin/GitHub, so every guard run
// gets PATH-injected git/gh shims (created OUTSIDE the fixture repo — a file inside would shift the
// candidate fingerprint) that satisfy the two remote checks for the fixture version; the git shim
// delegates every other call (fingerprint ls-files, rev-parse HEAD) to the real binary by stripping
// its own dir from PATH. The refusal cases below are unaffected: identity, host and finding checks
// all precede the remote enforcement, so their exact refusal reasons still surface. Same pattern as
// the publishGuard.test.js fixtures.
let remoteBin = null;
function fakeRemoteBin() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w57-remote-bin-'));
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
const guard = (root, result, receipt) => {
  if (!remoteBin) remoteBin = fakeRemoteBin();
  const r = spawnSync(process.execPath, [GUARD, '--verify-result', result, '--review-receipt', receipt], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, PATH: `${remoteBin}:${process.env.PATH}`, npm_config_tag: '', npm_config_dry_run: '' } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const decisionPath = (root) => path.join(root, '.ukit', 'storage', 'release-guard', `publish-${VERSION}.json`);
const decision = (root) => JSON.parse(fs.readFileSync(decisionPath(root), 'utf8'));

describe('the decision record binds the final candidate to its accepted review disposition', () => {
  // V5-10 #327
  it('records the candidate, the APPROVED verdict and each required finding with the resolution that was accepted', () => {
    const fx = fixture();
    const findings = [{ text: FINDING, resolved: true, resolution: RESOLUTION }];
    const rv = reviewed(fx, { findings });
    const result = verified(fx.root);
    const g = guard(fx.root, result, rv.receipt);
    expect(g.status, g.out).toBe(0);
    const d = decision(fx.root);
    expect(d.candidate).toBe(candidateFingerprint(fx.root));
    expect(d.verified.candidate).toBe(d.candidate);
    expect(d.review.verdict).toBe('APPROVED');
    expect(d.review.requiredFindings).toEqual([{ text: FINDING, resolved: true, resolution: RESOLUTION }]);
  });

  // V5-10 #182 #464 #191
  it('fingerprints the approved bytes with git commit and tag source, and keeps artifact and host provenance distinct', () => {
    const fx = fixture();
    const rv = reviewed(fx);
    const result = verified(fx.root);
    expect(guard(fx.root, result, rv.receipt).status).toBe(0);
    const d = decision(fx.root);
    expect(d.candidate).toBe(candidateFingerprint(fx.root));
    expect(d.source).toEqual({ gitHead: git(fx.root, 'rev-parse', 'HEAD'), tags: ['v4.5.6'] });
    // the verifier artifact, the review receipt and the reviewing host session are each recorded on their own
    expect(d.verified.resultSha256).toBe(sha(fs.readFileSync(result)));
    expect(d.review.receiptSha256).toBe(sha(fs.readFileSync(rv.receipt)));
    expect(d.review.nativeReviewMessage).toMatchObject({ host: 'claude-code', layout: 'subagent', sessionId: rv.sessionId, agentId: rv.agentId, messageUuid: rv.uuid, observedModel: 'unic-opus-review' });
    expect(d.review.nativeReviewMessage.transcript).toBe(fs.realpathSync(rv.file));
  });
});

describe('outstanding review prerequisites stay open and are named', () => {
  // V5-10 #139 #127
  it('an unresolved required finding refuses publish, names the finding and writes no decision', () => {
    const fx = fixture();
    const rv = reviewed(fx, { findings: [{ text: FINDING, resolved: false }] });
    const g = guard(fx.root, verified(fx.root), rv.receipt);
    expect(g.status).toBe(1);
    expect(g.out).toContain(`unresolved required finding blocks publish: '${FINDING}'`);
    expect(fs.existsSync(decisionPath(fx.root))).toBe(false);
  });

  // V5-10 #127 #334
  it('a missing mandatory review is an open condition with the exact receipt prerequisite, never a pass', () => {
    const fx = fixture();
    const g = guard(fx.root, verified(fx.root), path.join(fx.root, 'absent-receipt.json'));
    expect(g.status).toBe(1);
    expect(g.out).toContain('review receipt not found');
    expect(g.out).toContain('independent review evidence is mandatory (UKIT_RELEASE_REVIEW_RECEIPT)');
    expect(g.out).not.toContain('PASS');
    expect(fs.existsSync(decisionPath(fx.root))).toBe(false);
  });

  // V5-10 #338
  it('an APPROVED claim in the receipt stays open when the observed native reviewer message does not say it', () => {
    const fx = fixture();
    const fp = candidateFingerprint(fx.root);
    const rv = reviewed(fx, { text: `Review of ${VERSION}\ncandidate fingerprint: ${fp}\nfinal delta verdict: CHANGES-REQUESTED\n`, transcriptText: `Review of ${VERSION}\ncandidate fingerprint: ${fp}\nfinal delta verdict: APPROVED\n` });
    const g = guard(fx.root, verified(fx.root), rv.receipt);
    expect(g.status).toBe(1);
    expect(g.out).toContain('receipt transcript is not the exact text of the cited native assistant message');
    expect(fs.existsSync(decisionPath(fx.root))).toBe(false);
  });
});

describe('identity and scope are reconciled before the review result is used', () => {
  // V5-10 #330
  it('a receipt and a verifier result for different bytes or another version are refused before any decision', () => {
    const fx = fixture();
    const rv = reviewed(fx);
    const otherBytes = guard(fx.root, verified(fx.root, 'f'.repeat(64)), rv.receipt);
    expect(otherBytes.status).toBe(1);
    expect(otherBytes.out).toContain('candidate drift');
    const raw = JSON.parse(fs.readFileSync(rv.receipt, 'utf8'));
    json(rv.receipt, { ...raw, version: '4.5.7' });
    const otherVersion = guard(fx.root, verified(fx.root), rv.receipt);
    expect(otherVersion.out).toContain("receipt targets version '4.5.7'");
    expect(fs.existsSync(decisionPath(fx.root))).toBe(false);
    json(rv.receipt, raw);
    expect(guard(fx.root, verified(fx.root), rv.receipt).status).toBe(0);
  });

  // V5-10 #199 #138
  it('a reviewer message whose session ran in another repository is not accepted as this candidate review', () => {
    const fx = fixture();
    const elsewhere = fs.mkdtempSync(path.join(fx.base, 'other-'));
    execFileSync('git', ['init', '-q', elsewhere]);
    const rv = reviewed(fx, { cwd: elsewhere });
    const g = guard(fx.root, verified(fx.root), rv.receipt);
    expect(g.status).toBe(1);
    expect(g.out).toContain('is neither the publishing repo nor a linked worktree of it');
  });

  // V5-10 #133
  it('host differences are kept: a codex or omp reviewer session is refused as not yet supported, claude-code is accepted', () => {
    for (const host of ['codex', 'omp']) {
      const fx = fixture();
      const g = guard(fx.root, verified(fx.root), reviewed(fx, { host }).receipt);
      expect(g.status).toBe(1);
      expect(g.out).toContain(`host '${host}' provenance is not yet supported`);
    }
    const fx = fixture();
    expect(guard(fx.root, verified(fx.root), reviewed(fx).receipt).status).toBe(0);
  });

  // V5-10 #335
  it('after a corrective change the earlier approval is rechecked and refused for the new bytes, even with a fresh verifier run', () => {
    const fx = fixture();
    const rv = reviewed(fx);
    expect(guard(fx.root, verified(fx.root), rv.receipt).status).toBe(0);
    fs.writeFileSync(path.join(fx.root, 'src/a.js'), 'export const a = 2;\n');
    const g = guard(fx.root, verified(fx.root), rv.receipt);
    expect(g.status).toBe(1);
    expect(g.out).toContain('receipt fingerprint drift');
    // a new review of the corrected bytes is accepted again
    expect(guard(fx.root, verified(fx.root), reviewed(fx).receipt).status).toBe(0);
  });
});

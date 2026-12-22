import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

export const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const GUARD = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard-core.mjs');
export const VERSION = '3.4.72';
const roots = [];
let seq = 0;
// Reviewer transcripts are written under a temp HOME (never the real ~/.claude); the guard subprocess gets the same HOME.
let tempHome = null;
const homeDir = () => { if (!tempHome) tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w101-home-')); return tempHome; };
export const cleanup = () => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
  if (tempHome) { fs.rmSync(tempHome, { recursive: true, force: true }); tempHome = null; }
  if (remoteBin) { fs.rmSync(remoteBin, { recursive: true, force: true }); remoteBin = null; }
};
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const json = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);

export function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w101-rel-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: '@fixture/pkg', version: VERSION }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json', 'src/a.js']);
  return root;
}

/** Build verify result + review receipt bound to the current candidate; `tweak` may alter them before writing. */
export function evidence(root, { verdict = 'APPROVED', receiptVersion = VERSION, reviewer = { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor' }, resultMutate = null } = {}) {
  const dir = path.join(root, '.ukit', 'storage', 'release-guard');
  fs.mkdirSync(dir, { recursive: true });
  const fp = candidateFingerprint(root);
  const text = `Independent final delta review — @fixture/pkg ${VERSION}\ncandidate fingerprint: ${fp}\nfinal delta verdict: ${verdict}\n`;
  const sessionId = `w101r${String(++seq).padStart(4, '0')}-3f0c-4a1e-7b2d-4e5f9a8b1c2d`.slice(0, 36);
  const sdir = path.join(homeDir(), '.claude', 'projects', 'fixture-proj', sessionId, 'subagents');
  fs.mkdirSync(sdir, { recursive: true });
  const agentId = `agent${String(seq).padStart(4, '0')}cafef01d`;
  const file = path.join(sdir, `agent-${agentId}.jsonl`);
  const uuid = crypto.randomUUID();
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', uuid, sessionId, cwd: root, timestamp: new Date().toISOString(), agentId, message: { role: 'assistant', model: 'unic-opus-review', content: text } })}\n`);
  const phases = releaseSteps.map((s, i) => ({ label: s.label, pid: 5000 + i, nativeExitCode: 0, signal: null, terminationReason: 'native-exit', elapsedMs: 100, candidateBefore: fp, candidateAfter: fp }));
  const result = { pid: 1, candidate: fp, startedAt: new Date(Date.now() - 120_000).toISOString(), phases, expectedPhases: releaseSteps.length, result: 'passed', exitCode: 0, finishedAt: new Date(Date.now() - 60_000).toISOString() };
  if (resultMutate) resultMutate(result);
  const resultPath = path.join(dir, 'result.json');
  json(resultPath, result);
  fs.writeFileSync(path.join(dir, 'transcript.md'), text);
  const receiptPath = path.join(dir, 'receipt.json');
  json(receiptPath, {
    schema: 'ukit-release-review-receipt/1', candidate: fp, version: receiptVersion, verdict, reviewedAt: new Date(Date.now() - 30_000).toISOString(),
    reviewer, findings: { required: [] },
    evidence: { transcript: 'transcript.md', transcriptSha256: sha(text), reviewSession: { transcript: file, messageUuid: uuid, host: 'claude-code', contentSha256: sha(text) } },
  });
  return { fp, dir, args: ['--verify-result', resultPath, '--review-receipt', receiptPath] };
}

// Remote-provenance fixtures: the guard enforces the §4.2 ship order (git push → GitHub Release →
// npm publish) before any decision record. Fixtures have no real origin/GitHub, so every guard run
// gets PATH-injected git/gh shims (created OUTSIDE the fixture repo — a file inside would shift the
// candidate fingerprint) that satisfy the two remote checks for the fixture version; the git shim
// delegates every other call (fingerprint ls-files) to the real binary by stripping its own dir
// from PATH. Refusal cases are unaffected: their checks precede the remote enforcement. Same
// pattern as the publishGuard.test.js fixtures. Covers every consumer of this harness
// (w101CandidateIdentity).
let remoteBin = null;
function fakeRemoteBin() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w101h-remote-bin-'));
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
export const guard = (root, args) => {
  if (!remoteBin) remoteBin = fakeRemoteBin();
  const r = spawnSync(process.execPath, [GUARD, ...args], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: homeDir(), USERPROFILE: homeDir(), PATH: `${remoteBin}:${process.env.PATH}`, npm_config_tag: '', npm_config_dry_run: '' } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
export const decisionOf = (built) => JSON.parse(fs.readFileSync(path.join(built.dir, `publish-${VERSION}.json`), 'utf8'));

// Part 2 section 10: several agents work while one candidate is verified. Real git repository and worktrees (created by the
// shipped prepare-release-worktree code), the real verify-release and publish-guard processes. Only the phase commands
// (yarn, npm) and the reviewer's `codex` binary are stand-ins, and one of them holds the verification open until this test has made every other move.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { ensureWorktree } from '../../../scripts/release/prepare-release-worktree.mjs';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import * as sol from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
const FILES = { 'package.json': '{"name":"ukit-fixture","version":"3.4.72"}\n', '.gitignore': '.ukit\n', 'src/a.js': 'export const a = 1;\n', 'src/b.js': 'export const b = 1;\n', 'tests/a.test.js': '// a\n' };

describe.skipIf(process.platform === 'win32')('UVE part 2: agents working while a candidate is verified', () => {
  const s = {}; let base; let main; let bin; const live = [];
  const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...a], { encoding: 'utf8' }).trim();
  const bytes = (root) => Object.fromEntries(git(root, 'ls-files').split('\n').map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
  const until = async (f) => { for (let i = 0; i < 1200 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); return f(); };
  const verify = (root, gate = '') => {
    const { VITEST, UKIT_RELEASE_VERIFY_ACTIVE, ...outer } = process.env; // the verifier skips its lock and signal handling inside a test runner
    const c = spawn(process.execPath, [VERIFIER], { cwd: root, env: { ...outer, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', L2_GATE: gate, UKIT_VERIFY_NO_TMP_PREFLIGHT: '1' } });
    const v = { child: c, out: '' }; live.push(c);
    c.stdout.on('data', (d) => { v.out += d; }); c.stderr.on('data', (d) => { v.out += d; });
    v.file = () => { const m = /run evidence (\S+)/.exec(v.out); return m && path.join(m[1], 'result.json'); };
    v.record = () => JSON.parse(fs.readFileSync(v.file(), 'utf8'));
    v.done = new Promise((r) => c.on('close', (code) => r(code)));
    return v;
  };
  const guard = (root, file) => { const r = spawnSync(process.execPath, [GUARD, '--verify-result', file, '--review-receipt', path.join(base, 'none.json')], { cwd: root, encoding: 'utf8', timeout: 60_000 }); return `${r.status} ${r.stdout}${r.stderr}`; };

  beforeAll(async () => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l2-agents-')));
    main = path.join(base, 'main'); bin = path.join(base, 'bin'); fs.mkdirSync(bin);
    for (const [f, t] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(main, f)), { recursive: true }); fs.writeFileSync(path.join(main, f), t); }
    git(main, 'init', '-q'); git(main, 'add', '-A'); git(main, 'commit', '-qm', 'c1');
    const hold = 'if [ -n "$L2_GATE" ]; then : > "$L2_GATE.started"; while [ ! -e "$L2_GATE" ]; do sleep 0.1; done; fi';
    for (const [n, body] of [['yarn', `${hold}\n${fakeCoreLaneShell()}\nexit 0`], ['npm', 'exit 0']]) { fs.writeFileSync(path.join(bin, n), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, n), 0o755); }

    fs.writeFileSync(path.join(bin, 'codex'), `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2); if (a[0] !== 'exec') process.exit(0);
fs.readFileSync(0); fs.writeFileSync(a[a.indexOf('-o') + 1], JSON.stringify({ verdict: 'ĐẠT', grounds: ['g'], findings: [] }));
`, { mode: 0o755 });

    const w1 = path.join(base, 'cand-1'); s.w1 = w1;
    s.sha1 = ensureWorktree({ source: main, dir: w1, ref: 'HEAD' });
    s.fp1 = candidateFingerprint(w1); s.bytes1 = bytes(w1);
    const gate = path.join(base, 'gate');
    const c = verify(w1, gate); // agent C starts verification
    s.running = await until(() => fs.existsSync(`${gate}.started`) && c.file());
    fs.writeFileSync(path.join(main, 'src/a.js'), 'export const a = 2;\n'); // agent A edits source
    fs.writeFileSync(path.join(main, 'tests/a.test.js'), '// b\n'); // agent B edits tests
    const outerPath = process.env.PATH; process.env.PATH = `${bin}${path.delimiter}${outerPath}`; // agent D reviews the candidate
    try {
      sol.writeActivation(w1, { sessionId: 'l2-d', goal: 'review the candidate', details: {} }); sol.bindActivation(w1, { sessionId: 'l2-d', taskInstanceId: 'T1' });
      const rs = path.join(w1, '.ukit/storage/cache/route-state'); fs.mkdirSync(rs, { recursive: true });
      fs.writeFileSync(path.join(rs, 'l2-d.json'), JSON.stringify({ sessionId: 'l2-d', engine: 'claude', taskInstanceId: 'T1' }));
      s.reviewFp = await sol.currentFingerprint(w1);
      s.review = await sol.runReview({ projectRoot: w1, sessionId: 'l2-d', phase: 'final', fingerprint: s.reviewFp });
    } finally { process.env.PATH = outerPath; }
    s.reviewedWhileVerifying = c.child.exitCode === null && c.record().result === 'running';
    fs.writeFileSync(path.join(main, 'src/b.js'), 'export const b = 9;\n'); fs.writeFileSync(path.join(main, 'scratch.txt'), 'x'); // another process
    s.stillRunning = c.child.exitCode === null && c.record().result === 'running';
    git(main, 'add', 'src', 'tests'); git(main, 'commit', '-qm', 'c2');
    const w2 = path.join(base, 'cand-2'); s.w2 = w2; // a second candidate, verified while the first is still open
    s.sha2 = ensureWorktree({ source: main, dir: w2, ref: 'HEAD' }); s.fp2 = candidateFingerprint(w2);
    const second = verify(w2); s.code2 = await second.done; s.rec2 = second.record(); s.file2 = second.file();
    s.firstOpenWhileSecondFinished = c.child.exitCode === null;
    const w3 = path.join(base, 'cand-3'); s.w3 = w3; // a third one is cancelled
    ensureWorktree({ source: main, dir: w3, ref: s.sha1 });
    const gate3 = path.join(base, 'gate3'); const third = verify(w3, gate3);
    await until(() => fs.existsSync(`${gate3}.started`) && third.file());
    third.child.kill('SIGTERM'); s.code3 = await third.done; s.rec3 = third.record(); s.file3 = third.file();
    s.openAfterCancel = c.child.exitCode === null && c.record().result === 'running';
    fs.writeFileSync(gate3, ''); // lets orphaned stand-ins end
    s.mainStatus = git(main, 'status', '--porcelain');
    s.fpEnd = await sol.currentFingerprint(w1); s.fpMain = await sol.currentFingerprint(main);
    fs.writeFileSync(gate, ''); s.code1 = await c.done; s.rec1 = c.record(); s.file1 = c.file();
    const again = verify(w3); s.code3b = await again.done; s.rec3b = again.record(); // same worktree, nothing repaired by hand
  }, 240_000);
  afterAll(() => { for (const c of live) if (c.exitCode === null) c.kill('SIGKILL'); fs.rmSync(base, { recursive: true, force: true }); });

  it('UVE-P2:L288 agent A edits source while the candidate is verified: the candidate keeps its own source', () => {
    expect(s.stillRunning).toBe(true);
    expect(fs.readFileSync(path.join(main, 'src/a.js'), 'utf8')).toContain('a = 2');
    expect(bytes(s.w1)['src/a.js']).toBe(FILES['src/a.js']);
  });
  it('UVE-P2:L289 agent B edits tests while the candidate is verified: the candidate keeps its own tests', () => {
    expect(fs.readFileSync(path.join(main, 'tests/a.test.js'), 'utf8')).toBe('// b\n');
    expect(bytes(s.w1)['tests/a.test.js']).toBe(FILES['tests/a.test.js']);
  });
  it('UVE-P2:L290 agent C verifies through all of it and the PASS names the bytes it started with', () => {
    expect(s.running).toBeTruthy();
    expect([s.code1, s.rec1.result, s.rec1.candidate, s.rec1.invocation.gitHead]).toEqual([0, 'passed', s.fp1, s.sha1]);
    expect(new Set(s.rec1.phases.flatMap((x) => [x.candidateBefore, x.candidateAfter]))).toEqual(new Set([s.fp1]));
  });
  it('UVE-P2:L291 UVE-P2:L354 agent D reviews the same bytes that are being verified, without waiting for the verification', () => {
    expect(s.reviewedWhileVerifying).toBe(true);
    expect(s.review).toMatchObject({ status: 'done', verdict: 'ĐẠT' });
    // The receipt names the candidate's content: still true for the candidate at the end, never true for the edited main worktree.
    expect(sol.readSolState(s.w1, 'l2-d').tasks.T1.final.fingerprint).toBe(s.reviewFp);
    expect([s.reviewFp === s.fpEnd, s.reviewFp === s.fpMain]).toEqual([true, false]);
    expect(s.rec1.candidate).toBe(s.fp1); // and the review did not disturb the candidate under verification
  });
  it('UVE-P2:L292 UVE-P2:L635 UVE-P2:L637 another process changes the main worktree and the active candidate stays byte-identical', () => {
    expect(s.mainStatus).toBe('?? scratch.txt'); // the edit of src/b.js went into c2
    expect(fs.readFileSync(path.join(main, 'src/b.js'), 'utf8')).toContain('b = 9');
    expect(bytes(s.w1)).toEqual(s.bytes1);
    expect([candidateFingerprint(s.w1), git(s.w1, 'status', '--porcelain')]).toEqual([s.fp1, '']);
  });
  it('UVE-P2:L293 a second candidate is created and verified while the first is still open', () => {
    expect(s.firstOpenWhileSecondFinished).toBe(true);
    expect([s.code2, s.rec2.result, s.rec2.candidate]).toEqual([0, 'passed', s.fp2]);
    expect(s.fp2).not.toBe(s.fp1); // same paths, so only the contents tell the two apart
  });
  it('UVE-P2:L294 a cancelled candidate is recorded as refused and can never gate a release', () => {
    expect(s.code3).not.toBe(0);
    expect([s.rec3.result, s.rec3.gate.decision]).toEqual(['failed', 'refuse']);
    expect(guard(s.w3, s.file3)).toMatch(/^1 [\s\S]*result is 'failed'/);
  });
  it('UVE-P2:L295 a superseded candidate’s PASS does not carry over to the new one', () => {
    expect(guard(s.w2, s.file1)).toMatch(/^1 [\s\S]*candidate drift/);
    expect(guard(s.w2, s.file2)).toMatch(/^1 [\s\S]*review receipt not found/); // its own PASS is accepted; only the review is still owed
  });
  it('UVE-P2:L287 all of these happened at the same time: every other operation began and ended while the first verification was running', () => {
    expect([s.stillRunning, s.reviewedWhileVerifying, s.firstOpenWhileSecondFinished, s.openAfterCancel]).toEqual([true, true, true, true]);
    const [a, z] = [s.rec1.phases.map((x) => Date.parse(x.startedAt)), s.rec1.phases.map((x) => Date.parse(x.finishedAt))].map((l, i) => (i ? Math.max(...l) : Math.min(...l)));
    for (const rec of [s.rec2, s.rec3]) for (const x of rec.phases.filter((y) => y.startedAt && y.finishedAt)) { expect(Date.parse(x.startedAt)).toBeGreaterThan(a); expect(Date.parse(x.finishedAt)).toBeLessThan(z); }
    expect(s.rec2.phases.length).toBeGreaterThan(5);
    expect([s.rec1.result, s.rec2.result, s.rec3.result]).toEqual(['passed', 'passed', 'failed']);
  });
  it('UVE-P2:L303 nothing has to be repaired by hand: the cancelled worktree verifies again and the main one keeps its work', () => {
    expect([s.code3b, s.rec3b.result, s.rec3b.candidate]).toEqual([0, 'passed', s.fp1]);
    expect(git(main, 'fsck', '--no-progress', '--connectivity-only')).toBe('');
    expect(git(main, 'worktree', 'list').split('\n')).toHaveLength(4);
  });
});

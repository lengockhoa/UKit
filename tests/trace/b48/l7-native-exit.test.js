// V5-10 final native-exit verification: the six real verifier runs of the 5.2.84 cycle, and the shipped verifier,
// publish guard and mission record driven here. Plan: 9 cases, small temp repositories with stand-in yarn/npm, no network.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { REPO, cleanup, fixture, guardRun, passing, tool, verify } from '../../release/w108VerifierHarness.js';
import { installBase, project, removeTmp } from '../../mission/w81InstalledPathHarness.js';

const rec = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5284-native-exit.json'), 'utf8'));
const final = rec.runs.at(-1); const failed = rec.runs.slice(0, -1);
const git = (...a) => { try { return execFileSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const tagged = git('rev-parse', '--verify', '-q', 'v5.2.84^{commit}'); // a shallow clone has no tags
const failingYarn = (bin, code) => tool(bin, 'yarn', `${fakeCoreLaneShell()}\ncase "$*" in *consistency/docContracts*) echo "doc contract broken"; exit ${code};; esac\nexit 0`);

beforeAll(installBase);
afterAll(() => { cleanup(); removeTmp(); });

describe('V5-10 final native-exit verification', () => {
  it('V5-10:164 the run collected every test file of the tag once, on the machine and settings it names', () => {
    expect(final.core).toMatchObject({ files: 2382, queued: 2382, failed: 0 }); expect(rec.collection.ran).toBe(final.core.files);
    expect(final).toMatchObject({ platform: 'darwin-arm64', node: 'v22.22.1' }); expect(final.argv).toContain('--collect-all');
    if (!tagged) return;
    const files = git('ls-tree', '-r', '--name-only', tagged, 'tests').split('\n').filter((f) => /\.test\.m?js$/.test(f) && !/^tests\/handoff\/|^tests\/integration\/packageArtifact|^tests\/fixtures\/.*\.mjs$/.test(f));
    expect(files).toHaveLength(final.core.files); expect(crypto.createHash('sha256').update(files.sort().join('\n')).digest('hex')).toBe(rec.collection.sha256);
    for (const lane of ['Handoff isolated lane', 'Artifact smoke']) expect(final.phases.find((p) => p.label.startsWith(lane))?.exit, lane).toBe(0);
  });

  it('V5-10:372 the passing run belongs to the published commit, each phase ended by itself with 0, and what it cannot show stays open', () => {
    if (tagged) expect(final.gitHead).toBe(tagged);
    expect(final).toMatchObject({ result: 'passed', exit: 0, expectedPhases: 15 }); expect(final.phases).toHaveLength(15);
    for (const p of final.phases) expect([p.exit, p.signal, p.ended, p.sameCandidate], p.label).toEqual([0, null, 'native-exit', true]);
    expect(rec.platformGates).toMatchObject({ commit: final.gitHead, windows: 'PASS', macos: 'PASS', linux: 'PASS' });
    expect(rec.remains.every((x) => x.what && x.needs)).toBe(true);
    // the dependency is real: the same passing record alone does not open the publish guard
    const { root, bin } = fixture({ commit: true }); passing(bin); const { r, evidence } = verify(root, bin); expect(r.status, r.stderr).toBe(0);
    const g = guardRun(root, path.join(evidence, 'result.json')); expect(g.status).not.toBe(0); expect(g.out).toContain('review');
  }, 60_000);

  it('V5-10:380 a run that cannot pass keeps its exit code, its phase and its cause; none of the five was reported as a pass', () => {
    expect(failed.map((x) => x.exit)).toEqual([1, 1, 1, 1, 130]);
    for (const x of failed) {
      expect(x.result).toBe('failed'); expect(x.gate.decision).toBe('refuse'); expect(x.failedFiles.length).toBeGreaterThan(0);
      expect(x.cause.what).toBeTruthy(); expect(x.candidate).not.toBe(final.candidate); if (tagged) expect(git('merge-base', '--is-ancestor', x.cause.fixedBy, tagged)).toBe('');
    }
    const { root, bin } = fixture({ commit: true }); passing(bin); failingYarn(bin, 7); const { r, evidence, run } = verify(root, bin);
    expect(r.status).toBe(7); expect(run).toMatchObject({ result: 'failed', exitCode: 7 }); const p = run.phases.find((x) => x.label === 'Doc contracts');
    expect(p).toMatchObject({ nativeExitCode: 7, terminationReason: 'native-exit' }); expect(fs.readdirSync(evidence).filter((f) => /^phase-\d+\.log$/.test(f)).some((f) => fs.readFileSync(path.join(evidence, f), 'utf8').includes('doc contract broken'))).toBe(true);
  }, 60_000);

  it('V5-10:360 a passing record stops counting when the candidate changes after it', () => {
    const { root, bin } = fixture({ commit: true }); passing(bin); const { evidence } = verify(root, bin); const file = path.join(evidence, 'result.json');
    const before = guardRun(root, file).out; expect(before).not.toMatch(/drift/i);
    fs.appendFileSync(path.join(root, 'package.json'), '\n'); const after = guardRun(root, file); expect(after.status).not.toBe(0); expect(after.out).toMatch(/candidate|fingerprint/i); expect(after.out).toMatch(/drift|differ|changed|stale/i);
    // in the real cycle every correction made a new candidate, and each one was verified again
    expect(new Set(rec.runs.map((x) => x.candidate)).size).toBe(rec.runs.length); expect(new Set(rec.runs.map((x) => x.gitHead)).size).toBe(rec.runs.length);
  }, 60_000);

  it('V5-10:375 the task record keeps the command, who ran it and the exact result of the release verifier', () => {
    const p = project(); const { root, bin } = fixture({ commit: true }); passing(bin); failingYarn(bin, 7);
    const yarn = path.join(bin, 'yarn'); const steps = fs.readFileSync(yarn, 'utf8').replace(/^#!.*\n/, '');
    const asVerifier = (body) => tool(bin, 'yarn', `if [ "$1" = release:verify ]; then cd '${root}' && UKIT_VERIFY_CONCURRENCY=4 exec '${process.execPath}' '${path.join(REPO, 'scripts/release/verify-release.mjs')}'; fi\n${body}`);
    p.prompt('Fix the total in src/a.js and run the release verification.');
    const old = process.env.PATH; process.env.PATH = `${bin}${path.delimiter}${old}`;
    try {
      const run = () => p.cli('verify', 'all', 'test', 'yarn release:verify', '--run', '--session', 's1'); const seen = () => p.events().filter((e) => e.kind === 'verify.run').map((e) => e.data);
      asVerifier(steps); const bad = run(); expect(bad.code, bad.out).not.toBe(0); expect(seen().at(-1)).toMatchObject({ status: 'failed', command: 'yarn release:verify', observed: { exitCode: 7, timedOut: false } }); expect(seen().at(-1).observed.output).toContain('Doc contracts'); expect(bad.out).toContain('exited 7'); expect(p.cli('close-check', '--session', 's1').out).toMatch(/not-closable/);
      asVerifier(`${fakeCoreLaneShell()}\nexit 0`); const good = run(); expect(good.code, good.out).toBe(0); const last = seen().at(-1);
      expect(last).toMatchObject({ command: 'yarn release:verify', observed: { exitCode: 0 } }); expect(last.evidenceOwner).toMatch(/^[0-9a-f]{12}$/); expect(new Set(seen().map((x) => x.evidenceOwner))).toEqual(new Set([last.evidenceOwner]));
    } finally { process.env.PATH = old; }
  }, 60_000);

  it('V5-10:379 the verifier of 5.2.83 and the current one end the same way on the same three projects', () => {
    const [a, b] = Object.values(rec.sameShapes); expect(a).toEqual(b);
    expect([b.passes.exit, b.fails.exit, b.hangs.exit]).toEqual([0, 7, 1]); expect(b.hangs.doc).toEqual([null, 'SIGKILL', 'phase-deadline']); expect(b.fails.gate).toBe('refuse');
  });

  it('V5-10:174 the change to the verifier in this cycle is the one its contract needs, and nothing else', () => {
    if (!tagged || !git('rev-parse', '--verify', '-q', 'v5.2.83^{commit}')) return expect(rec.change.contract).toContain('exactly once');
    const changed = git('diff', '--name-only', 'v5.2.83', 'v5.2.84', '--', 'scripts/release').split('\n'); for (const f of rec.change.files) expect(changed).toContain(f); for (const f of rec.change.unchanged) expect(changed).not.toContain(f);
    const plan = git('diff', 'v5.2.83', 'v5.2.84', '--', rec.change.files[0]); for (const f of rec.change.adds) expect(plan).toMatch(new RegExp(`^\\+export (function|const) ${f}\\b`, 'm'));
  });

  it('V5-10:166 one defect passed every phase of the published version; the check added for it names that defect', () => {
    const f = 'template_project/.claude/ukit/runtime/skill-router-core.mjs'; const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
    if (tagged) expect(sha(execFileSync('git', ['show', `${tagged}:${f}`], { cwd: REPO, maxBuffer: 1 << 26 }))).toBe(rec.gap.publishedCore);
    expect(sha(fs.readFileSync(path.join(REPO, f)))).not.toBe(rec.gap.publishedCore); expect([rec.gap.publishedOutcome.rejected, rec.gap.candidateOutcome.rejected]).toEqual([1, 0]);
    expect(fs.readFileSync(path.join(REPO, rec.gap.proof), 'utf8')).toMatch(/unhandled/i);
  });

  it('V5-10:370 V5-10:374 V5-10:397 the verifier publishes nothing, a phase has a time limit, and a case that does not apply says when it would', () => {
    const steps = releaseSteps; expect(steps.length).toBeGreaterThan(8);
    for (const s of steps) expect(`${s.command} ${(s.args ?? []).join(' ')}`, s.label).not.toMatch(/publish|dist-tag|git push|gh release/);
    expect(final.phases.filter((p) => p.command.startsWith('npm ')).map((p) => p.command)).toEqual([expect.stringContaining('npm pack --dry-run')]);
    const { root, bin } = fixture({ commit: true }); passing(bin); tool(bin, 'yarn', `${fakeCoreLaneShell()}\ncase "$*" in *consistency/docContracts*) exec sleep 30;; esac\nexit 0`);
    const { run } = verify(root, bin, { UKIT_VERIFY_STEP_TIMEOUT_MS: '1500' }); expect(run.phases.find((x) => x.label === 'Doc contracts')).toMatchObject({ signal: 'SIGKILL', terminationReason: 'phase-deadline' }); expect(run.result).toBe('failed');
    expect(rec.notApplicable).toHaveLength(2); for (const n of rec.notApplicable) expect(n.condition.length).toBeGreaterThan(30);
    const pub = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5284-provenance.json'), 'utf8')); expect(pub.registry).toMatchObject({ latest: '5.2.84', publishedTimes: 1 }); expect(Date.parse(pub.registry.publishedAt)).toBeGreaterThan(Date.parse(final.finishedAt));
  }, 60_000);
});

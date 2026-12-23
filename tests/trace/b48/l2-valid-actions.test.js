// UVE:328, valid independent actions are not run again. After a small change the tests outside the changed region keep their pass and
// only the others start. A release check keeps a phase on the same bytes only: another state is another candidate, and the owner's rule
// asks for both release gates on the exact candidate. Category: integration, one project per case.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { cleanup, fixture, forge, guard, tool, verify } from '../../release/w152VerifierHarness.js';
import { A, openGate, passed, t, texts } from './l1-kit.js';

const open = []; afterAll(cleanup);
afterEach(async () => { for (const p of open.splice(0)) await p.cleanup(); });

it('UVE:328 after a small change the tests of the changed region start again and the others keep their pass, until their own region changes', async () => {
  // What really started: the files in the reports vitest itself wrote for the run.
  const ran = (p, body) => (body.runDir && fs.existsSync(p.runDir(body)) ? texts(p.runDir(body)) : []).filter(([f]) => path.basename(f) === 'report.json').flatMap(([, s]) => JSON.parse(s).testResults.map((r) => path.basename(r.name, '.test.js'))).sort().join();
  const p = await passed({ [A]: t("import { subject } from '../src/subject.js';", 'subject') }, openGate, open);
  const started = async (edits) => { await p.edit(edits); const { body } = await p.json(['run', '--changed']); return [body.verdict, ran(p, body)]; };
  expect(await started({ 'src/subject.js': 'export const subject = 2;\n' })).toEqual(['PASS', 'subject']);
  expect(await started({})).toEqual(['PASS', '']); // both passes are valid now
  expect(await started({ 'src/aside.js': 'export const aside = 2;\n' })).toEqual(['PASS', 'aside']);
  expect(await started({ 'src/subject.js': 'export const subject = 0;\n' })).toEqual(['FAIL', 'subject']);
}, 170_000);

describe.skipIf(process.platform === 'win32')('a release check', () => {
  it('UVE:328 repeats only the failed phase on the same bytes, repeats every phase on other bytes, and refuses a phase kept from other bytes by its name', () => {
    const { root, bin } = fixture(); const asked = path.join(bin, 'asked'); const broken = path.join(bin, 'broken');
    fs.writeFileSync(path.join(root, 'yarn.lock'), 'a@1\n'); fs.mkdirSync(path.join(root, 'node_modules')); fs.writeFileSync(path.join(root, 'node_modules/.yarn-integrity'), 'one\n'); fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules\n');
    const git = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { timeout: 20_000 }); git('add', '-A'); git('commit', '-qm', 'one');
    const body = (head) => `${head}\necho "$*" >> '${asked}'\nif [ -f '${broken}' ]; then case "$*" in *"$(cat '${broken}')"*) exit 7;; esac; fi\nexit 0`; tool(bin, 'yarn', body(fakeCoreLaneShell())); tool(bin, 'npm', body(':'));
    const run = (argv = []) => { fs.writeFileSync(asked, ''); const v = verify(root, bin, { UKIT_VERIFY_NO_TMP_PREFLIGHT: '1', UKIT_VERIFY_NO_LOCK: '1' }, ['--collect-all', ...argv]); return { ...v, asked: fs.readFileSync(asked, 'utf8').split('\n').filter(Boolean), file: path.join(v.evidence, 'result.json') }; };
    const smoke = releaseSteps.find((s) => s.label.startsWith('Artifact smoke')); const smokes = (v) => v.asked.filter((a) => a === smoke.args.join(' ')).length;
    fs.writeFileSync(broken, 'skill:audit:template'); const first = run(); fs.rmSync(broken); expect([first.r.status === 0, smokes(first)]).toEqual([false, 1]);
    const same = run(['--resume', first.file]); expect([same.r.status, smokes(same), same.asked.some((a) => a.includes('skill:audit:template'))]).toEqual([0, 0, true]);
    fs.writeFileSync(path.join(root, 'note.txt'), 'a file no phase reads\n');
    const other = run(['--resume', first.file]); expect([other.r.status, other.asked.length, other.run.resumed.carried]).toEqual([0, releaseSteps.length, []]);
    // The honest record gets past the phases (the review comes next); one phase put in from the earlier bytes does not.
    expect(guard(root, other.file).out).toContain('review receipt not found');
    const old = same.run.phases.find((x) => x.label === smoke.label); expect(old.nativeExitCode).toBe(0);
    const mixed = guard(root, forge(other.evidence, (r) => { r.phases[r.phases.findIndex((x) => x.label === smoke.label)] = old; }));
    expect(mixed.status).not.toBe(0); expect(mixed.out).toContain(`candidate drift: bytes changed during phase '${smoke.label}'`);
  }, 170_000);
});

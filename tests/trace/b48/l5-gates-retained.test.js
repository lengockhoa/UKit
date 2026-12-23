// @test-size heavy — copies the repository, seeds real faults and runs the real gates on them
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { cleanup, fixture, guardRun, passing, tool, verify } from '../../release/w108VerifierHarness.js';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { REPO, mkBase, readJson, repoCopy, write } from './l5-installed.js';
import { dropped, readFrom, readGates } from './l5-gates.js';

const record = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-gates.json'));
let base; let copy;
beforeAll(() => { base = mkBase('gates'); copy = repoCopy(base, 'repo'); }, 240_000);
afterAll(() => { cleanup(); fs.rmSync(base, { recursive: true, force: true }); });

const step = (label) => { const s = releaseSteps.find((x) => x.label.startsWith(label)); if (!s) throw new Error(`no gate ${label}`); return s; };
const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: copy, encoding: 'utf8', timeout: 170_000, maxBuffer: 64 * 1024 * 1024 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
/** Runs one gate's own command clean, then with the fault, then puts the file back. */
function judge(args, rel, fault, cmd = 'yarn') {
  const file = path.join(copy, rel); const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
  const clean = run(cmd, args);
  if (fault === null) fs.rmSync(file); else write(copy, rel, fault(before?.toString()));
  const broken = run(cmd, args);
  if (before) fs.writeFileSync(file, before); else fs.rmSync(file, { force: true });
  return { clean: clean.code, broken: broken.code, out: broken.out, cleanOut: clean.out };
}
const caught = (r, names) => { expect(r.clean, r.cleanOut.slice(-3000)).toBe(0); expect(r.broken).not.toBe(0); expect(r.out).toMatch(names); };

describe('V5-13:207 the clean-up kept every meaningful test and platform gate', () => {
  it('V5-13:207 every release step, platform cell and platform check of 5.2.39 is still there, and a dropped one is named', () => {
    const now = readGates(releaseSteps, readFrom(REPO));
    expect(record.gates.steps).toHaveLength(15);
    expect(record.gates.platforms['cross-platform-ci'].cells).toEqual(['macos-latest', 'ubuntu-24.04-arm', 'ubuntu-latest', 'windows-11-arm', 'windows-latest']);
    expect(record.gates.platforms['native-prebuilds'].cells).toHaveLength(8);
    expect(dropped(record.gates, now)).toEqual([]);
    // The reader itself must notice each kind of loss in the real files.
    const read = readFrom(REPO);
    const without = (w, from, to) => readGates(releaseSteps, (rel) => { const t = read(rel); if (!rel.endsWith(`${w}.yml`)) return t; expect(t).toContain(from); return t.replace(from, to); });
    expect(dropped(record.gates, readGates(releaseSteps.slice(1), read))).toEqual([`step: ${releaseSteps[0].label}`]);
    expect(dropped(record.gates, without('cross-platform-ci', 'windows-latest, ', ''))).toEqual(['cross-platform-ci cells: windows-latest']);
    expect(dropped(record.gates, without('cross-platform-ci', 'run: yarn test:artifact', 'run: echo skipped'))).toEqual(['cross-platform-ci checks: yarn test:artifact']);
    expect(dropped(record.gates, without('native-prebuilds', 'win32-x64, ', ''))).toEqual(['native-prebuilds cells: win32-x64']);
  });

  it('V5-13:207 the real verifier refuses a candidate for each gate that breaks, and publishing refuses a run without one', { timeout: 170_000 }, () => {
    const whole = fixture(); passing(whole.bin);
    const ok = verify(whole.root, whole.bin); expect(ok.r.status, ok.r.stderr).toBe(0);
    const at = path.join(ok.evidence, 'result.json');
    expect(guardRun(whole.root, at).out).toMatch(/review receipt not found/); // the run itself is accepted
    const kinds = releaseSteps.filter((s) => !/lane [2-9]\//.test(s.label));
    for (const s of kinds) {
      const f = fixture(); passing(f.bin);
      const args = s.args.filter((a) => !path.isAbsolute(a)).join(' ');
      tool(f.bin, s.command, `case "$*" in "${args}"*) [ "$*" = "${s.args.join(' ')}" ] && { echo gate-broke; exit 7; };; esac\n${s.command === 'yarn' ? fakeCoreLaneShell() : ''}\nexit 0`);
      const { r, run: res } = verify(f.root, f.bin);
      expect(r.status, s.label).toBe(7);
      expect(res).toMatchObject({ result: 'failed', gate: { decision: 'refuse', reason: `phase failed: ${s.label}` } });
      expect(guardRun(f.root, path.join(roots(r), 'result.json')).out).toMatch(/not 'passed'/);
      const cut = { ...ok.run, phases: ok.run.phases.filter((p) => p.label !== s.label) };
      const file = path.join(base, 'cut.json'); fs.writeFileSync(file, JSON.stringify(cut));
      expect(guardRun(whole.root, file).out, s.label).toContain(`phase evidence incomplete: ${releaseSteps.length - 1} recorded, ${releaseSteps.length} official`);
    }
  });

  it('V5-13:207 the cheap gates catch a real fault of the kind they exist for', { timeout: 175_000 }, () => {
    caught(judge(step('Dead-code check').args, 'src/core/l5Orphan.js', () => 'export const orphan = 1;\n'), /l5Orphan/);
    caught(judge(step('Skill audit').args, 'template_project/.claude/skills/debugging-toolkit/SKILL.md', (t) => t.replace(/^description:.*$/m, 'description:')), /debugging-toolkit.*description/);
    expect(run('yarn', ['docs:render']).code).toBe(0);
    caught(judge(step('Rendered instructions').args, 'CLAUDE.md', (t) => `${t}\nhand edit\n`), /CLAUDE\.md/);
    spawnSync('git', ['tag', 'v0.0.1'], { cwd: copy });
    caught(judge(step('Test design audit').args, 'tests/core/l5Oversize.test.js', () => `import { it } from 'vitest';\n${Array.from({ length: 200 }, (_, i) => `it('case ${i}', () => {});`).join('\n')}\n`), /l5Oversize/);
    fs.cpSync(path.join(copy, 'template_project/.claude'), path.join(copy, '.claude'), { recursive: true, force: true });
    caught(judge(['vitest', 'run', 'tests/consistency/templateParity.test.js'], 'template_project/.claude/ukit/index/route-catalog.mjs', (t) => `${t}\n// drift\n`), /templateParity/);
  });

  it('V5-13:207 the package and platform gates catch a lost platform binary', { timeout: 175_000 }, () => {
    for (const key of record.gates.platforms['native-prebuilds'].cells) {
      const dir = path.join(copy, 'prebuilds', key); expect(fs.existsSync(dir), key).toBe(true);
    }
    caught(judge(['vitest', 'run', 'tests/native/prebuildsPackaging.test.js'], 'package.json', (t) => t.replace(/\n\s*"prebuilds\/",?/, '')), /prebuilds/);
    const bin = fs.readdirSync(path.join(copy, 'prebuilds/win32-x64')).find((f) => f.endsWith('.exe'));
    caught(judge(['vitest', 'run', 'tests/native/w101PrebuildMatrix.test.js', 'tests/native/prebuildsPackaging.test.js'], `prebuilds/win32-x64/${bin}`, null), /win32-x64/);
  });
});
const roots = (r) => r.stdout.match(/run evidence ([^\n]+)/)[1].trim();

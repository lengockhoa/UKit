// @test-size small
// What ran on the six machines of GitHub Actions, test by test: docs/release/evidence/v5-b48-ci-platform-runs.json, collected from the
// finished runs by scripts/release/platform-runs.mjs. A ledger row that needs another system is proved by naming the test that ran there.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { machineOf, platformRecord, testsOf } from '../../../scripts/release/platform-runs.mjs';

const RECORD = 'docs/release/evidence/v5-b48-ci-platform-runs.json';
const record = JSON.parse(fs.readFileSync(RECORD, 'utf8'));
const WINDOWS = ['windows-latest', 'windows-11-arm']; const LINUX = ['ubuntu-latest', 'ubuntu-24.04-arm']; const MAC = ['macos-latest', 'macos-15-intel'];
const ALL = [...WINDOWS, ...LINUX, ...MAC]; const GATES = ALL.filter((m) => m !== 'macos-15-intel'); // the machines of cross-platform-ci
const PLATFORM = { 'windows-latest': 'win32-x64', 'windows-11-arm': 'win32-arm64', 'ubuntu-latest': 'linux-x64', 'ubuntu-24.04-arm': 'linux-arm64', 'macos-latest': 'darwin-arm64', 'macos-15-intel': 'darwin-x64' };
const L2 = 'tests/trace/b48/l2-platform.test.js'; const GRAPH = 'tests/trace/b48/l1-graph-change.test.js'; const BIND = 'tests/trace/b48/l3-binding.test.js';

/** Every test of `file` whose title starts with or contains `title` passed on each machine; none was skipped or failed there. */
function ran(machines, file, title) {
  for (const m of machines) {
    const t = record.machines[m]?.tests[file]; expect(t, `${file} on ${m}`).toBeTruthy();
    expect([m, t.failed], file).toEqual([m, []]);
    expect(t.passed.filter((x) => x.includes(title)).length, `${title} on ${m}`).toBeGreaterThan(0);
    expect([m, t.skipped.filter((x) => x.includes(title))]).toEqual([m, []]);
  }
}

describe('tests on other systems', () => {
  it('the record is of one commit, every machine is the one it claims to be, and no test failed anywhere', () => {
    expect(Object.keys(record.machines).sort()).toEqual([...ALL].sort());
    for (const [m, v] of Object.entries(record.machines)) {
      expect([m, v.platform]).toEqual([m, PLATFORM[m]]);
      expect([m, Object.values(v.jobs).filter((c) => c !== 'success')]).toEqual([m, []]);
      expect([m, Object.entries(v.tests).filter(([, t]) => t.failed.length).map(([f]) => f)]).toEqual([m, []]);
      expect(v.package).toBe(record.machines['ubuntu-latest'].package);
    }
    expect(record.runs.map((r) => r.workflow).sort()).toEqual(['cross-platform-ci', 'registry-consumer']);
  });

  it('while the package still has the recorded version, the shipped files are those of the recorded commit', () => {
    if (JSON.parse(fs.readFileSync('package.json', 'utf8')).version !== record.machines['ubuntu-latest'].package) return;
    const git = (...a) => spawnSync('git', a, { encoding: 'utf8', timeout: 60_000 });
    if (git('cat-file', '-e', `${record.commit}^{commit}`).status !== 0) return; // a shallow clone does not have it
    expect(git('diff', '--name-only', record.commit, 'HEAD', '--', 'src', 'bin', 'manifests', 'template_project', 'native', 'prebuilds').stdout).toBe('');
  });

  it('UVE-P2:L488 UVE-P2:L491 UVE-P2:L492 UVE-P2:L493 UVE-P2:L494 UVE-P2:L495 UVE-P2:L583 UVE:005 the package was installed and its program started on every target', () => {
    ran(ALL, L2, 'UVE-P2:L497'); ran(ALL, L2, 'UVE-P2:L498 UVE-P2:L499');
  });
  it('UVE-P2:L497 UVE-P2:L498 UVE-P2:L499 UVE-P2:L500 UVE-P2:L501 UVE-P2:L502 UVE-P2:L503 UVE-P2:L504 each step of the installed package passed on every target', () => {
    for (const l of [497, 498, 499, 500, 501, 502, 503, 504]) ran(ALL, L2, `UVE-P2:L${l}`);
  });
  it('UVE-P2:L505 UVE-P2:L506 UVE-P2:L507 UVE-P2:L508 UVE-P2:L509 UVE-P2:L510 UVE-P2:L511 paths, restart, cancelling and updating passed on every target', () => {
    for (const l of [505, 506, 507, 508, 509, 510, 511]) ran(ALL, L2, `UVE-P2:L${l}`);
  });
  it('UVE-P2:L615 UVE-P2:L617 on Windows a project nobody indexed before gets a full first verification, and the next one reuses it', () => {
    ran(WINDOWS, L2, 'UVE-P2:L500'); ran(WINDOWS, L2, 'UVE-P2:L501');
  });
  it('UVE-P2:L514 the runs came from the workflows this project already had', () => {
    for (const r of record.runs) { expect(r.url).toMatch(/^https:\/\/github\.com\/lengockhoa\/UKit\/actions\/runs\/\d+$/); expect(fs.existsSync(`.github/workflows/${r.workflow}.yml`)).toBe(true); }
  });

  it('UVE:568 UVE:569 UVE:570 file names: letter case, other spellings and distinct files on Windows, macOS and Linux', () => {
    ran(ALL, GRAPH, 'UVE:568 UVE:569 UVE:571'); ran(ALL, GRAPH, 'letter case: the volume decides');
  });
  it('UVE:267 a real Linux system reported its disk pressure as a percentage', () => { ran(LINUX, 'tests/trace/b48/l1-io-pressure.test.js', 'this Linux system answers with a percentage'); });
  it('UVE:074 UVE:076 the native program, its locks and its processes on Windows and Linux', () => {
    ran(GATES, 'tests/index/uve/uveNativeReal.test.js', 'cold state is uncertain'); ran(GATES, 'tests/index/uve/w59WinCoordinator.test.js', '');
  });
  it('UVE:644 the test adapters ran real projects on Windows, macOS and Linux', () => { ran(GATES, 'tests/scripts/w59WinAdapters.test.js', ''); });
  it('UVE:691 on Windows the native program ends every process of a batch and keeps to its limits', () => {
    for (const t of ['when the calling process is killed, the native program ends every process', 'a passing test that leaves processes behind passes', 'batches run side by side only when the project allows it']) {
      expect(WINDOWS.every((m) => Object.values(record.machines[m].tests).some((f) => f.passed.some((x) => x.includes(t)))), t).toBe(true);
    }
  });

  it('V5-11:127 V5-11:322 V5-16:362 V5-16:223 a clean consumer without a compiler got the candidate and the program of its own system', () => { ran(ALL, L2, 'V5-11:127 V5-11:322'); });
  it('V5-11:194 the registry question was asked for real on Windows, macOS and Linux', () => { ran(ALL, 'tests/mission/registryDestinationUnknown.test.js', 'reconcile never calls an unreachable publish absent'); });
  it('V5-16:379 the shipped program gives the recorded answers on Windows, macOS and Linux', () => { ran(GATES, 'tests/native/nativeRecordedAnswers.test.js', 'V5-16:379'); });
  it('UVE:761 UVE-P2:L489 the packed candidate, not only the checkout, was installed and used on every documented system before the version is published', () => {
    ran(ALL, L2, 'UVE-P2:L497'); ran(ALL, L2, 'UVE-P2:L500'); ran(ALL, L2, 'UVE-P2:L501');
    const run = record.runs.find((r) => r.workflow === 'registry-consumer'); expect(run.url).toContain(String(run.id));
    // the job packs the commit under test; it takes nothing from the npm registry under this package's own name
    expect(fs.readFileSync(L2, 'utf8')).toContain("run('npm pack --ignore-scripts --silent', [], { cwd: REPO");
  });
  it('V5-01:458 the installed package keeps failure, recovery, update and consumer behaviour on Windows as well', () => {
    for (const l of ['L497', 'L501', 'L504', 'L509', 'L511']) ran(WINDOWS, L2, `UVE-P2:${l}`);
  });
  it('V5-02:072 V5-02:458 task ownership, Goal binding and dispatch on Windows, macOS and Linux', () => { ran(ALL, BIND, 'V5-02:072'); });
  it('V5-05:458 V5-06:458 dispatch presets and guidance of the installed package on Windows, macOS and Linux', () => {
    ran(ALL, 'tests/trace/b48/l3-invalid-config-dispatch.test.js', ''); ran(ALL, 'tests/trace/b48/l3-installed-dispatch-guidance.test.js', '');
  });
});

describe('the collector', () => {
  const report = (status) => ({ testResults: [{ name: ['D:', 'a', 'UKit', 'tests', 'x.test.js'].join('\\'), status, assertionResults: [{ title: 'a', status }, { title: 'b', status: 'pending' }] }] });
  const run = (over = {}) => ({ id: 1, workflow: 'w', sha: 'c1', url: 'u', created: 'd', jobs: [{ name: 'gate windows-latest / node 22', conclusion: 'success' }], files: { 'windows-latest': [report('passed')] }, ...over });

  it('keeps passed, skipped and failed apart, and a file that failed without a failed test is a failure', () => {
    expect(testsOf(report('passed'))).toEqual({ 'tests/x.test.js': { passed: ['a'], skipped: ['b'], failed: [] } });
    expect(testsOf({ testResults: [{ name: '/w/tests/y.test.js', status: 'failed', assertionResults: [] }] })['tests/y.test.js'].failed).toHaveLength(1);
    expect(machineOf('windows-11-arm / node 22 / py 3.12')).toBe('windows-11-arm');
    for (const l of ['simple', 'spaced']) expect([machineOf(`registry-consumer-windows-11-arm-${l}`), machineOf(`registry consumer macos-15-intel (${l})`)]).toEqual(['windows-11-arm', 'macos-15-intel']);
  });
  it('refuses runs of different commits, and a failed job stays visible', () => {
    expect(() => platformRecord([run(), run({ sha: 'c2' })])).toThrow('2 commits');
    const r = platformRecord([run({ jobs: [{ name: 'windows-latest (simple)', conclusion: 'failure' }, { name: 'windows-latest (spaced)', conclusion: 'success' }] })]);
    expect(r.machines['windows-latest'].jobs).toEqual({ w: 'failure' });
  });
});

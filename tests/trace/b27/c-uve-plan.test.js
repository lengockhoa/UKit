// @test-size medium
// b27 lane C: the real test-batches CLI on throwaway fixture repos (real vitest): framework detection, empty-inventory refusal,
// onboarding with no UVE metadata, native-unavailable planning, runner-cannot-execute and the runner-config trigger. Cases: 7
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { repo, sh, CLI } from './_uve-fixture.js';

const repos = [];
const mk = async (...a) => { const r = await repo(...a); repos.push(r); return r; };
afterAll(() => { for (const r of repos) r.cleanup(); });
const PYTEST = { 'pytest.ini': '[pytest]\n', 'tests/test_x.py': 'def test_x():\n    pass\n' };

describe('b27 lane C: UVE plan and detection through the CLI', () => {
  it('[UVE:744] detects the framework from project metadata, refuses several frameworks without an override, and the override selects one [V5-15:340]', async () => {
    const only = await mk(undefined, { index: false });
    const single = await only.cli(['plan']);
    expect(single.status).toBe(0);
    expect(single.stdout).toContain('plan vitest 2.1.9: 2 files, 2 tests, 1 batches'); // framework + installed version from the project
    const both = await mk({ ...PYTEST, 'tests/a.test.js': "import { it } from 'vitest';\nit('a', () => {});\n" }, { index: false });
    const refused = await both.cli(['plan']);
    expect(refused.status).toBe(2);
    expect(refused.stdout).toContain('several test frameworks detected (pytest, vitest); pass --framework <name> and run once per framework');
    const chosen = await both.cli(['plan', '--framework', 'vitest']);
    expect(chosen.status).toBe(0);
    expect(chosen.stdout).toContain('plan vitest 2.1.9: 1 files, 1 tests, 1 batches');
    const auto = await only.cli(['plan', '--framework', 'vitest']); // override equals auto-detect on the same fixture
    expect(auto.stdout).toBe(single.stdout);
  });

  it('[UVE:745] a project with no recognisable framework is an explicit error that names --framework, not an assumed default', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27-bare-')));
    repos.push({ cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) });
    fs.writeFileSync(path.join(dir, 'README.md'), 'nothing to test\n');
    const r = await sh([CLI, 'plan', '--root', dir], dir, { HOME: dir });
    expect(r.status).toBe(2);
    expect(r.stdout + r.stderr).toMatch(/--framework/);
    expect(r.stdout + r.stderr).toMatch(/INCOMPLETE/);
  });

  it('[UVE:748] an empty inventory is never a pass: INCOMPLETE exit 2 with the warning that nothing ran', async () => {
    const p = await mk({ 'src/v.js': 'export const v = 1;\n' }, { index: false });
    const r = await p.json(['run', '--framework', 'vitest']);
    expect(r.status).toBe(2);
    expect(r.body.verdict).toBe('INCOMPLETE');
    expect(r.body.inventory.files).toBe(0);
    expect(r.body.warnings.join('\n')).toContain('nothing ran, so this is not a pass');
    const text = await p.cli(['run', '--framework', 'vitest']);
    expect(text.stdout).toContain('warn: inventory is empty: no test files were discovered');
    expect(text.stdout).not.toContain('undefined');
  });

  it('[UVE:747] a repository with no UVE metadata is onboarded by a full, conservative required plan without a crash or a stored record', async () => {
    const p = await mk();
    expect(fs.existsSync(path.join(p.root, '.ukit', 'storage', 'uve'))).toBe(false);
    p.write('src/v.js', 'export const v = 1; // touched\n');
    await p.refresh('src/v.js');
    const r = await p.json(['plan', '--changed'], { UKIT_NATIVE: '0' });
    expect(r.status).toBe(0);
    expect(Object.keys(r.body.plan.files).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    expect(Object.values(r.body.plan.files).every((f) => f.status === 'required')).toBe(true);
    expect(r.body.plan.counts).toEqual({ executed: 0, cached: 0, unaffected: 0, required: 2 });
    expect(r.body.plan.authority).toBe('conservative-fallback');
  });

  it('[UVE:767] with the native engine unavailable the affected tests are required and then executed (never skipped), and a runner that cannot start is INCOMPLETE exit 2', async () => {
    const p = await mk();
    p.write('src/v.js', 'export const v = 1; // touched\n');
    await p.refresh('src/v.js');
    const planned = await p.json(['plan', '--changed'], { UKIT_NATIVE: '0' });
    expect(planned.body.plan.native).toMatchObject({ why: 'native-unavailable', uncertain: true });
    expect(planned.body.plan.counts.unaffected).toBe(0);
    expect(planned.body.plan.counts.required).toBe(2);
    const ran = await p.json(['run', '--changed'], { UKIT_NATIVE: '0' });
    expect(ran.body.verdict).toBe('PASS');
    expect(ran.body.plan.counts).toEqual({ executed: 2, cached: 0, unaffected: 0, required: 0 }); // executed, never skipped
    expect(ran.body.counts.passed).toBe(2);
    // the runner itself cannot execute: python3 is not on PATH for a pytest project
    const py = await mk(PYTEST, { index: false });
    const none = await py.json(['run', '--framework', 'pytest'], { PATH: path.join(py.root, 'no-bin') });
    expect(none.status).toBe(2);
    expect(none.body.verdict).toBe('INCOMPLETE');
    expect(none.body).toMatchObject({ failureClass: 'environment' });
    expect(none.body.error).toMatch(/runner-missing: python3? was not found/);
    // a project that accepts the check still gets the same verdict from the runner itself
    py.write('.ukit/storage/test-batches.json', JSON.stringify({ preflight: { ignore: ['runner-missing'] } }));
    const direct = await py.json(['run', '--framework', 'pytest'], { PATH: path.join(py.root, 'no-bin') });
    expect([direct.status, direct.body.verdict]).toEqual([2, 'INCOMPLETE']);
    expect(direct.body.error).toMatch(/pytest discovery could not start: spawnSync python3? ENOENT/);
  });

  it('[UVE:156] changing the test runner config makes every test required (none unaffected) with a config reason', async () => {
    const p = await mk();
    p.write('vitest.config.js', 'export default { test: { globals: false } };\n');
    await p.refresh('vitest.config.js');
    const r = await p.json(['plan', '--changed'], { UKIT_NATIVE: '0' });
    expect(r.status).toBe(0);
    expect(r.body.plan.counts.unaffected).toBe(0);
    expect(r.body.plan.counts.required).toBe(2);
    expect(JSON.stringify(r.body.plan.forcedAll).toLowerCase()).toMatch(/config/);
  });

  it('[V5-15:243] --root targets the named fixture: the run reads that root and stores its evidence there, not in the caller cwd', async () => {
    const p = await mk();
    const r = await sh([CLI, 'run', '--json', '--root', p.root], os.tmpdir(), p.env);
    const body = JSON.parse(r.stdout);
    expect(body.verdict).toBe('PASS');
    expect(body.inventory.files).toBe(2);
    expect(fs.existsSync(path.join(p.root, '.ukit', 'storage', 'test-batches', 'runs', body.runId))).toBe(true);
  });
});

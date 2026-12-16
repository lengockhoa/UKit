// @test-size medium
// b27 fix lane R2: UVE through the real CLIs on throwaway vitest repos: a declared setup file / plugin / their dependency is detected as
// affecting every test, evidence-based reuse only appears after a trustworthy first run and index, and --explain lists status, file and
// reason per file in plain text. Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { repo } from './_uve-fixture.js';

const repos = [];
const mk = async (...a) => { const r = await repo(...a); repos.push(r); return r; };
afterAll(() => { for (const r of repos) r.cleanup(); });
const NO_NATIVE = { UKIT_NATIVE: '0' };
const SETUP_CFG = "import plugin from './tools/plugin.js';\nexport default { plugins: [plugin()], test: { setupFiles: ['./tests/boot.js'] } };\n";
const SETUP_FILES = {
  'tests/boot.js': "import { seed } from '../src/seed.js';\nglobalThis.BOOT = seed;\n",
  'src/seed.js': 'export const seed = 1;\n',
  'src/other.js': 'export const other = 1;\n',
  'tools/plugin.js': 'export default () => ({ name: "p" });\n',
};

describe('b27 R2: UVE detection and reporting', () => {
  it('[UVE:156 R2] a declared setupFiles entry, its import and a config plugin each force every test required with a reason naming it; an unrelated source does not', async () => {
    const p = await mk(undefined, { extraBase: { 'vitest.config.js': SETUP_CFG, ...SETUP_FILES } });
    const forced = async (file, text) => {
      p.write(file, text);
      await p.refresh(file);
      const r = await p.json(['plan', '--changed'], NO_NATIVE);
      expect(r.status).toBe(0);
      return r.body.plan;
    };
    for (const [file, label] of [['tests/boot.js', 'setupFiles'], ['src/seed.js', 'setupFiles'], ['tools/plugin.js', 'test runner config dependency']]) {
      const plan = await forced(file, `${fs.readFileSync(path.join(p.root, file), 'utf8')}// changed\n`);
      expect(plan.forcedAll.join('\n')).toContain(`shared-input-changed: ${file}`);
      expect(plan.forcedAll.join('\n')).toContain(label);
      expect(plan.counts.required).toBe(2);
      for (const t of Object.values(plan.files)) expect(t.jsHint).toBeUndefined(); // never merely "no path to the change"
      p.git('checkout', '--', '.');
    }
    const quiet = await forced('src/other.js', 'export const other = 2;\n'); // a source no setup file or plugin loads
    expect(quiet.forcedAll).toBeNull();
    for (const t of Object.values(quiet.files)) expect(t.jsHint).toBe('unaffected');
  });

  it('[UVE:748 R2] reuse of stored evidence appears only after a first passing run on a trusted index: not before it, not for a test the index never saw, not once the index is gone', async () => {
    const p = await mk();
    p.write('src/v.js', 'export const v = 1; // touched\n');
    await p.refresh('src/v.js');
    const first = await p.json(['plan', '--changed'], NO_NATIVE);
    expect(first.body.plan.counts.cached).toBe(0); // no first inventory result yet: nothing may be excluded
    expect(p.evidence()).toHaveLength(0);
    const again = await p.json(['plan', '--changed'], NO_NATIVE); // the second plan still has no first-run proof to reuse
    expect(again.body.plan.counts.cached).toBe(0);
    expect(again.body.plan.files['tests/a.test.js'].status).toBe('required');
    expect((await p.json(['run', '--changed'], NO_NATIVE)).body.verdict).toBe('PASS');
    const after = await p.json(['plan', '--changed'], NO_NATIVE);
    expect(after.body.plan.files['tests/a.test.js'].status).toBe('cached'); // trusted result + index: exclusion enabled
    const { T } = await import('./_uve-fixture.js');
    p.write('tests/c.test.js', T('c', 'v')); // discovered by the runner, unknown to the index
    const unseen = await p.json(['plan', '--changed'], NO_NATIVE);
    expect(unseen.body.plan.files['tests/c.test.js'].status).toBe('required');
    expect(unseen.body.plan.files['tests/c.test.js'].reasons.join('\n')).toContain('not-in-index');
    fs.rmSync(path.join(p.root, '.cache', 'index'), { recursive: true, force: true }); // inventory no longer trustworthy
    const gone = await p.json(['plan', '--changed'], NO_NATIVE);
    expect(gone.body.plan.counts.cached).toBe(0);
    expect(gone.body.plan.forcedAll.join('\n')).toContain('index-unavailable');
    await p.refresh();
    expect((await p.json(['plan', '--changed'], NO_NATIVE)).body.plan.files['tests/a.test.js'].status).toBe('cached'); // trusted again
  });

  it('[UVE:478 R2] --explain prints one plain line per file with its status, the file name and the reason, without the user needing UVE internals', async () => {
    const p = await mk();
    p.write('src/v.js', 'export const v = 1; // touched\n');
    await p.refresh('src/v.js');
    const r = await p.cli(['plan', '--changed', '--explain'], NO_NATIVE);
    expect(r.status).toBe(0);
    const lines = r.stdout.split('\n');
    expect(lines).toContain('Per-file reasons (required/cached):');
    const a = lines.find((l) => l.includes('tests/a.test.js'));
    const b = lines.find((l) => l.includes('tests/b.test.js'));
    expect(a).toMatch(/^ {2}required tests\/a\.test\.js: .*src\/v\.js/);
    expect(b).toMatch(/^ {2}required tests\/b\.test\.js: \S/);
    expect(r.stdout).not.toMatch(/undefined|\[object Object\]/);
    const one = await p.cli(['plan', '--changed', '--explain', 'tests/a.test.js'], NO_NATIVE);
    expect(one.stdout).toContain('tests/a.test.js: required\n  - ');
  });

  it('[UVE:478 R2b] a failing run names the failed file and test in plain text and the exit code is non-zero', async () => {
    const p = await mk();
    const { T } = await import('./_uve-fixture.js');
    p.write('tests/b.test.js', T('b', 'w', 2));
    const r = await p.cli(['run']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\bFAIL\b/);
    expect(r.stdout).toContain('tests/b.test.js');
    expect(r.stdout).not.toMatch(/undefined|\[object Object\]/);
  });
});

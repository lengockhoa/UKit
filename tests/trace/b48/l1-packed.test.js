// @test-size medium
// Lane 1: UVE out of the package npm builds: packed, installed into an empty prefix, `ukit install` in a project, and the runner
// started from that project's own files.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanupShared, preparePackedArtifact } from '../../helpers/packageArtifactFixture.mjs';
import { binaryNameFor } from '../../../src/native/prebuilds.js';
import { REPO, repo } from '../b27/_uve-fixture.js';

let p; afterAll(async () => { p?.cleanup(); await cleanupShared(); });

describe('UVE from the packed package', () => {
  it('UVE:760 UVE:079 UVE:061 a clean installation of the packed package gives an ordinary project a working runner with its native program, without any further step', async () => {
    const artifact = await preparePackedArtifact(); expect(fs.realpathSync(artifact).startsWith(fs.realpathSync(REPO) + path.sep)).toBe(false);
    p = await repo(undefined, { index: false }); const env = { ...process.env, ...p.env, UKIT_NATIVE_BIN: '', NODE_PATH: '', UKIT_RELEASE_VERIFY: '', UKIT_VERIFY_PROGRESS_FILE: '' };
    execFileSync(process.execPath, [path.join(artifact, 'bin', 'ukit'), 'install', '--tools=none'], { cwd: p.root, env, stdio: 'pipe' });
    const index = path.join(p.root, '.claude', 'ukit', 'index'); const native = path.join(p.root, '.claude', 'ukit', 'native', binaryNameFor(process.platform));
    const hello = JSON.parse(execFileSync(native, ['--handshake'], { encoding: 'utf8', env })); expect(hello).toMatchObject({ ok: true }); expect(hello.capabilities).toContain('impact');
    p.git('add', '-A'); p.git('commit', '-qm', 'ukit');
    const go = (...args) => { const r = spawnSync(process.execPath, [path.join(index, 'test-batches.mjs'), ...args, '--json'], { cwd: p.root, env, encoding: 'utf8' }); return JSON.parse(r.stdout); };
    execFileSync(process.execPath, [path.join(index, 'refresh-index.mjs')], { cwd: p.root, env, stdio: 'pipe' });
    const first = go('run', '--changed');
    p.write('src/v.js', 'export const v = 2;\n'); execFileSync(process.execPath, [path.join(index, 'refresh-index.mjs'), '--changed', 'src/v.js'], { cwd: p.root, env, stdio: 'pipe' });
    const plan = go('plan', '--changed'); const broken = go('run', '--changed');
    expect([first.verdict, first.counts.passed, Object.keys(first.plan.files)]).toEqual(['PASS', 2, ['tests/a.test.js', 'tests/b.test.js']]);
    // The installed native program decides, on the state the first run left behind.
    expect(plan.plan).toMatchObject({ authority: 'native-impact', native: { backend: 'native', uncertain: false, changes: { modified: ['src/v.js'] } } });
    expect(Object.values(plan.plan.files).map((f) => f.status)).toEqual(['required', 'unaffected']);
    expect([broken.verdict, broken.counts.failed, broken.counts.passed]).toEqual(['FAIL', 1, 1]); // tests/a expects v to be 1
  }, 240_000);
});

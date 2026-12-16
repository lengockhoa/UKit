// @test-size medium
// b25 lane D2 V5-11:032 / V5-13:032 / V5-16:032 - failure injection (UKIT_TEST_FAULT_AT, the update interruption seam in
// src/core/installJournal.js) only fires in a disposable consumer under the OS temp dir; aimed at a project outside it (a real
// setup) the real install pipeline ignores the injection and completes untouched. 1 case. The consumer is created by the test
// inside the repo's gitignored .cache for the refusal half only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { isDisposableConsumer } from '../../../src/core/installJournal.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const dirs = [];
afterEach(() => { delete process.env.UKIT_TEST_FAULT_AT; while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

async function install(base) {
  const project = path.join(base, 'project'); const home = path.join(base, 'home');
  fs.mkdirSync(project, { recursive: true }); fs.mkdirSync(home, { recursive: true });
  const pathConfig = {
    projectRoot: project, templatesRoot: path.join(ROOT, 'template_project'), manifestPath: path.join(ROOT, 'manifests/platform.full.yaml'),
    userManifestPath: path.join(ROOT, 'manifests/platform.user.yaml'),
    installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
  };
  const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {};
  try { return { project, r: await runInstallPipeline({ packageVersion: '0.3.0-test', pathConfig, dryRun: false, homeDir: home }) }; } catch (e) { return { project, error: String(e.message) }; } finally { console.log = l; console.warn = w; }
}

describe('b25 lane D2 failure injection is confined to a disposable consumer', () => {
  it('[b25-032-disposable] an injected update interruption fires in a temp-dir consumer and is ignored for a project outside it, which installs untouched', async () => {
    const disposable = fs.mkdtempSync(path.join(os.tmpdir(), 'b25-d2-fault-')); dirs.push(disposable);
    fs.mkdirSync(path.join(ROOT, '.cache'), { recursive: true });
    const real = fs.mkdtempSync(path.join(ROOT, '.cache', 'b25-d2-real-')); dirs.push(real);
    expect(isDisposableConsumer(path.join(disposable, 'x'))).toBe(false); // nonexistent path never counts
    fs.writeFileSync(path.join(disposable, 'probe'), '');
    expect(isDisposableConsumer(path.join(disposable, 'probe'))).toBe(true);
    expect(isDisposableConsumer(path.join(ROOT, 'package.json'))).toBe(false);

    process.env.UKIT_TEST_FAULT_AT = 'apply';
    const inTmp = await install(disposable);
    expect(inTmp.error).toContain('UKIT_TEST_FAULT: interrupted at apply');
    expect(fs.existsSync(path.join(inTmp.project, '.claude/ukit/.ukit/install.journal.json'))).toBe(true);

    const outside = await install(real);
    expect(outside.error).toBeUndefined();
    expect(outside.r.interruptedRun ?? null).toBeNull();
    expect(fs.existsSync(path.join(outside.project, '.claude/ukit/.ukit/install.json'))).toBe(true);
    expect(fs.existsSync(path.join(outside.project, '.claude/ukit/.ukit/install.journal.json'))).toBe(false);
  });
});

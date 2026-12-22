// Batch 14 follow-ups from the 5.2.57 staged ship:
// 1. a stop recorded by an earlier attempt is not reported as the stopping point after a later attempt succeeds
//    (the 5.2.57 report still printed "Dừng tại publish-next" after the resumed run reached `usable`);
// 2. `yarn release:staged` must not publish through yarn v1's injected registry mirror (ENEEDAUTH on 5.2.57).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatReleaseReportVi, npmRegistryEnv, runStagedRelease } from '../../scripts/release/staged-release-core.mjs';

const PKG = '@x/pkg';
const V = '4.0.0';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const ledgerFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-rerun-')); dirs.push(d); return path.join(d, 'ledger.json'); };

// Registry stub whose `next` dist-tag shows up only after `lagReads` tag reads (the propagation lag seen on 5.2.57).
function laggingRegistry(lagReads) {
  const s = { versions: new Set(), tags: {}, tagReads: 0, publishes: 0 };
  const npm = (args) => {
    if (args[0] === 'view' && args[2] === 'version') { const v = args[1].split('@').pop(); return s.versions.has(v) ? { status: 0, stdout: `${v}\n` } : { status: 1, stdout: '' }; }
    if (args[0] === 'view' && args[2] === 'dist-tags') { s.tagReads += 1; return { status: 0, stdout: JSON.stringify(s.tagReads > lagReads ? s.tags : {}) }; }
    if (args[0] === 'publish') { s.publishes += 1; s.versions.add(V); s.tags[args[2]] = V; return { status: 0, stdout: '' }; }
    if (args[0] === 'dist-tag') { s.tags[args[3]] = V; return { status: 0, stdout: '' }; }
    return { status: 1, stdout: '' };
  };
  return { s, npm };
}
const run = (npm, ledgerPath) => runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, verify: () => ({ ok: true }) });

describe('staged release re-run after a stop', () => {
  it('a stop from an earlier attempt is history, not the current stopping point, once the re-run completes', () => {
    const { s, npm } = laggingRegistry(1);
    const f = ledgerFile();
    const first = run(npm, f);
    expect(first.ok).toBe(false);
    expect(first.summary.failed).toEqual({ stage: 'publish-next', reason: 'dist-tag next is unset, expected 4.0.0' });
    expect(formatReleaseReportVi(first.summary)).toContain('Dừng tại publish-next');

    const second = run(npm, f);
    expect(second.ok).toBe(true);
    expect(s.publishes).toBe(1);
    expect(second.summary.state).toBe('usable');
    expect(second.summary.failed).toBeNull();
    const report = formatReleaseReportVi(second.summary);
    expect(report).not.toContain('Dừng tại');
    expect(report).not.toContain('Điều kiện còn lại');
    // the earlier stop stays in the ledger for the record
    const ledger = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(ledger.steps['publish-next'].priorFailure).toBe('dist-tag next is unset, expected 4.0.0');
    expect(ledger.steps['publish-next'].failed).toBeUndefined();
  });

  it('a re-run that stops again reports only its own stop', () => {
    const { npm } = laggingRegistry(5);
    const f = ledgerFile();
    run(npm, f);
    const again = run(npm, f);
    expect(again.ok).toBe(false);
    expect(again.summary.failed?.stage).toBe('publish-next');
    expect(formatReleaseReportVi(again.summary).match(/Dừng tại/g)).toHaveLength(1);
  });
});

describe('npm registry env for the staged release', () => {
  it("drops yarn v1's injected registry mirror and keeps everything else", () => {
    const env = npmRegistryEnv({ npm_config_registry: 'https://registry.yarnpkg.com', npm_config_cache: '/c', PATH: '/bin' });
    expect(env).toEqual({ npm_config_cache: '/c', PATH: '/bin' });
    expect(npmRegistryEnv({ NPM_CONFIG_REGISTRY: 'https://registry.yarnpkg.com/' })).toEqual({});
  });

  it('keeps an explicitly configured other registry and leaves the input untouched', () => {
    const input = { npm_config_registry: 'https://npm.example.internal/' };
    expect(npmRegistryEnv(input)).toEqual(input);
    expect(npmRegistryEnv({ npm_config_registry: 'https://registry.npmjs.org/' })).toEqual({ npm_config_registry: 'https://registry.npmjs.org/' });
    const yarn = { npm_config_registry: 'https://registry.yarnpkg.com' };
    npmRegistryEnv(yarn);
    expect(yarn.npm_config_registry).toBe('https://registry.yarnpkg.com');
  });
});

describe('V5-11 #212 each release operation keeps the controller that started it', () => {
  const runAs = (controller, npm, ledgerPath) => runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, controller, verify: () => ({ ok: true }) });

  it('a second controller finishing the release never becomes the publisher', () => {
    const { s, npm: real } = laggingRegistry(0);
    // The upload lands but run-A dies before it can record the receipt.
    let lost = true;
    const npm = (args) => { const r = real(args); if (args[0] === 'publish' && lost) { lost = false; throw new Error('controller died'); } return r; };
    const f = ledgerFile();
    expect(() => runAs('run-A', npm, f)).toThrow('controller died');
    const second = runAs('run-B', npm, f);
    expect(second.ok).toBe(true);
    expect(s.publishes).toBe(1);
    const { steps } = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(steps['publish-next']).toMatchObject({ controller: 'run-A', receiptedBy: 'run-B' });
    expect(second.summary.controller).toBe('run-A');
    expect(formatReleaseReportVi(second.summary)).toContain('Lượt phát hành khởi tạo: run-A');
  });

  it('a run without a controller stays unattributed', () => {
    const f = ledgerFile();
    const r = run(laggingRegistry(0).npm, f);
    expect(r.ok).toBe(true);
    expect(r.summary.controller).toBeNull();
    expect(formatReleaseReportVi(r.summary)).not.toContain('Lượt phát hành khởi tạo');
  });
});
